import { normalizeName } from "../domain/participants";
import type { GuestId, RoomCode } from "./ids";
import { parseClientMessage, parseHostMessage } from "./messages";
import type { PartyRules } from "./rules";
import type { PeerInfo, RoomLink, RoomTransport } from "./transport";

export const HOST_LEFT = "The host left. This room is closed.";

const ROOM_LIMIT = 16;

export interface HostSeat<I, V> {
  readonly role: "host";
  readonly selfId: GuestId;
  readonly code: RoomCode;
  view(): V;
  peers(): PeerInfo[];
  act(intent: I): { ok: true } | { ok: false; reason: string };
  listen(listener: () => void): () => void;
  close(): void;
}

export interface GuestSeat<I, V> {
  readonly role: "guest";
  readonly selfId: GuestId;
  view(): V;
  peers(): PeerInfo[];
  notice(): string;
  act(intent: I, intentId?: string): Promise<{ ok: true } | { ok: false; reason: string }>;
  listen(listener: () => void): () => void;
  close(): void;
}

type Member = { id: GuestId; name: string; peerId: string | null; connected: boolean };

export async function hostRoom<S, I, V>(options: {
  transport: RoomTransport;
  code: RoomCode;
  name: string;
  selfId: GuestId;
  rules: PartyRules<S, I, V>;
}): Promise<HostSeat<I, V>> {
  const named = acceptName(options.name);
  if (!named.ok) throw new Error(named.reason);
  const link = await options.transport.host(options.code);
  let state = options.rules.empty;
  let revision = 0;
  const members: Member[] = [{ id: options.selfId, name: named.name, peerId: null, connected: true }];
  const seen = new Set<string>();
  const listeners = new Set<() => void>();
  let closed = false;

  const seat: HostSeat<I, V> = {
    role: "host",
    selfId: options.selfId,
    code: options.code,
    view: () => options.rules.view(state),
    peers: () => peerList(),
    act(intent) {
      const result = options.rules.reduce(state, intent, { id: options.selfId, role: "host" }, peerList());
      if (!result.ok) return result;
      state = result.state;
      revision += 1;
      publish();
      return { ok: true };
    },
    listen(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close() {
      if (closed) return;
      closed = true;
      link.close();
    },
  };

  link.onData((from, payload) => {
    if (closed) return;
    const message = parseClientMessage(payload);
    if (!message) return;
    if (message.kind === "hello") onHello(from, message.guestId, message.name);
    else onIntent(from, message.intentId, message.intent);
  });
  link.onPresence((event) => {
    if (closed || event.kind === "dropped") return;
    if (event.kind === "up") return;
    const member = members.find((item) => item.peerId === event.peerId);
    if (!member) return;
    member.connected = false;
    member.peerId = null;
    publish();
  });

  return seat;

  function onHello(from: string, guestId: GuestId, rawName: string): void {
    const existing = members.find((member) => member.id === guestId);
    if (existing) {
      existing.peerId = from;
      existing.connected = true;
      welcome(from);
      publish();
      return;
    }
    const next = acceptName(rawName);
    if (!next.ok) {
      link.send(from, { kind: "denied", reason: next.reason });
      return;
    }
    if (members.some((member) => member.name.localeCompare(next.name, undefined, { sensitivity: "accent" }) === 0)) {
      link.send(from, { kind: "denied", reason: "That name is already in the room." });
      return;
    }
    if (members.length >= ROOM_LIMIT) {
      link.send(from, { kind: "denied", reason: "The room is full." });
      return;
    }
    members.push({ id: guestId, name: next.name, peerId: from, connected: true });
    welcome(from);
    publish();
  }

  function onIntent(from: string, intentId: string, raw: unknown): void {
    const member = members.find((item) => item.peerId === from && item.connected);
    if (!member) return;
    if (seen.has(intentId)) {
      send(from, intentId);
      return;
    }
    const intent = options.rules.parseIntent(raw);
    if (!intent) {
      link.send(from, { kind: "reject", intentId, reason: "That vote didn't make sense." });
      return;
    }
    const result = options.rules.reduce(state, intent, { id: member.id, role: "guest" }, peerList());
    if (!result.ok) {
      link.send(from, { kind: "reject", intentId, reason: result.reason });
      return;
    }
    seen.add(intentId);
    state = result.state;
    revision += 1;
    publish(from, intentId);
  }

  function publish(ackPeer?: string, intentId?: string): void {
    for (const member of members) {
      if (!member.connected || !member.peerId) continue;
      send(member.peerId, ackPeer === member.peerId ? intentId : undefined);
    }
    notify();
  }

  function send(to: string, ack?: string): void {
    const message: { kind: "state"; revision: number; view: V; peers: PeerInfo[]; ack?: string } = {
      kind: "state",
      revision,
      view: options.rules.view(state),
      peers: peerList(),
    };
    if (ack) message.ack = ack;
    link.send(to, message);
  }

  function welcome(to: string): void {
    link.send(to, { kind: "welcome", revision, view: options.rules.view(state), peers: peerList() });
  }

  function peerList(): PeerInfo[] {
    return members.map((member) => ({ id: member.id, name: member.name, connected: member.connected }));
  }

  function notify(): void {
    for (const listener of [...listeners]) listener();
  }
}

export async function joinRoom<S, I, V>(options: {
  transport: RoomTransport;
  code: RoomCode;
  name: string;
  selfId: GuestId;
  rules: PartyRules<S, I, V>;
}): Promise<GuestSeat<I, V>> {
  const named = acceptName(options.name);
  if (!named.ok) throw new Error(named.reason);
  const guestName = named.name;
  const first = await options.transport.join(options.code);
  let link: RoomLink = first;
  let view = options.rules.view(options.rules.empty);
  let peers: PeerInfo[] = [];
  let revision = -1;
  let notice = "";
  let settled = false;
  let closedByUs = false;
  let restoring = false;
  const waiters = new Map<string, (result: { ok: true } | { ok: false; reason: string }) => void>();
  const listeners = new Set<() => void>();

  let resolveJoin: (seat: GuestSeat<I, V>) => void = () => {};
  let rejectJoin: (error: Error) => void = () => {};
  const gate = new Promise<GuestSeat<I, V>>((resolve, reject) => {
    resolveJoin = resolve;
    rejectJoin = reject;
  });

  const seat: GuestSeat<I, V> = {
    role: "guest",
    selfId: options.selfId,
    view: () => view,
    peers: () => peers,
    notice: () => notice,
    act(intent, intentId = crypto.randomUUID()) {
      if (notice === HOST_LEFT) return Promise.resolve({ ok: false, reason: HOST_LEFT });
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          waiters.delete(intentId);
          resolve({ ok: false, reason: "The room didn't answer." });
        }, 8000);
        waiters.set(intentId, (result) => {
          clearTimeout(timer);
          resolve(result);
        });
        link.send("host", { kind: "intent", intentId, intent });
      });
    },
    listen(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close() {
      closedByUs = true;
      clearTimeout(helloTimer);
      link.close();
    },
  };

  const helloTimer = setTimeout(() => failJoin(new Error("The room didn't answer.")), 12000);
  bind(link);
  link.send("host", { kind: "hello", guestId: options.selfId, name: guestName });
  return gate;

  function bind(next: RoomLink): void {
    link = next;
    next.onData((_from, payload) => receive(payload));
    next.onPresence((event) => {
      if (event.kind === "dropped") void reconnect();
    });
  }

  function receive(payload: unknown): void {
    const message = parseHostMessage(payload);
    if (!message) return;
    if (message.kind === "denied") {
      failJoin(new Error(message.reason));
      return;
    }
    if (message.kind === "reject") {
      const waiter = waiters.get(message.intentId);
      if (!waiter) return;
      waiters.delete(message.intentId);
      waiter({ ok: false, reason: message.reason });
      return;
    }
    const parsed = options.rules.parseView(message.view);
    if (!parsed) {
      failJoin(new Error("The room didn't answer."));
      return;
    }
    if (message.kind === "state" && message.revision < revision) return;
    revision = message.revision;
    view = parsed;
    peers = message.peers;
    notice = "";
    if (message.kind === "welcome") finishJoin();
    if (message.kind === "state" && message.ack) {
      const waiter = waiters.get(message.ack);
      if (waiter) {
        waiters.delete(message.ack);
        waiter({ ok: true });
      }
    }
    notify();
  }

  async function reconnect(): Promise<void> {
    if (closedByUs || restoring) return;
    restoring = true;
    try {
      const next = await options.transport.join(options.code);
      if (closedByUs) {
        next.close();
        return;
      }
      bind(next);
      next.send("host", { kind: "hello", guestId: options.selfId, name: guestName });
    } catch (error) {
      if (!closedByUs) {
        notice = error instanceof Error && error.message === "That room code doesn't have a host."
          ? HOST_LEFT
          : "The room broker didn't answer. Try the link again.";
        notify();
      }
    } finally {
      restoring = false;
    }
  }

  function finishJoin(): void {
    if (settled) return;
    settled = true;
    clearTimeout(helloTimer);
    resolveJoin(seat);
  }

  function failJoin(error: Error): void {
    if (settled) return;
    settled = true;
    clearTimeout(helloTimer);
    rejectJoin(error);
  }

  function notify(): void {
    for (const listener of [...listeners]) listener();
  }
}

function acceptName(name: string): { ok: true; name: string } | { ok: false; reason: string } {
  const cleaned = normalizeName(name);
  if (!cleaned) return { ok: false, reason: "Enter a name." };
  if ([...cleaned].length > 40) return { ok: false, reason: "Use a shorter name (40 characters or fewer)." };
  return { ok: true, name: cleaned };
}
