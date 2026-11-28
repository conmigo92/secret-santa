import Peer, { type DataConnection } from "peerjs";
import type { PresenceEvent, RoomLink, RoomTransport } from "./transport";

const BROKER = { host: "0.peerjs.com", port: 443, path: "/", secure: true, debug: 0 } as const;
const OPEN_MS = 15000;

export function peerTransport(): RoomTransport {
  return {
    host(code) {
      return openHost(code);
    },
    join(code) {
      return openGuest(code);
    },
  };
}

function roomPeerId(code: string): string {
  return `xmasbox${code}`;
}

function openHost(code: string): Promise<RoomLink> {
  const peer = new Peer(roomPeerId(code), BROKER);
  const conns = new Map<string, DataConnection>();
  let onData: (from: string, payload: unknown) => void = () => {};
  let onPresence: (event: PresenceEvent) => void = () => {};
  const queued: { from: string; payload: unknown }[] = [];
  const presenceQueued: PresenceEvent[] = [];
  let dataReady = false;
  let presenceReady = false;

  function emitData(from: string, payload: unknown): void {
    if (!dataReady) queued.push({ from, payload });
    else onData(from, payload);
  }

  function emitPresence(event: PresenceEvent): void {
    if (!presenceReady) presenceQueued.push(event);
    else onPresence(event);
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => fail(new Error("The room broker didn't answer.")), OPEN_MS);
    peer.on("open", () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        peerId: peer.id,
        send(to, payload) {
          const conn = conns.get(to);
          if (conn?.open) conn.send(payload);
        },
        onData(handler) {
          onData = handler;
          dataReady = true;
          for (const item of queued.splice(0)) handler(item.from, item.payload);
        },
        onPresence(handler) {
          onPresence = handler;
          presenceReady = true;
          for (const event of presenceQueued.splice(0)) handler(event);
        },
        close() {
          peer.destroy();
        },
      });
    });
    peer.on("connection", (conn) => {
      const adopt = () => {
        conns.set(conn.peer, conn);
        emitPresence({ kind: "up", peerId: conn.peer });
        conn.on("data", (payload) => emitData(conn.peer, payload));
        conn.on("close", () => {
          if (conns.get(conn.peer) !== conn) return;
          conns.delete(conn.peer);
          emitPresence({ kind: "down", peerId: conn.peer });
        });
      };
      if (conn.open) adopt();
      else conn.on("open", adopt);
    });
    peer.on("error", (error) => {
      if (settled) return;
      fail(error.type === "unavailable-id" || error.type === "invalid-id"
        ? new Error("That room code is already in use.")
        : new Error("The room broker didn't answer."));
    });

    function fail(error: Error): void {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      peer.destroy();
      reject(error);
    }
  });
}

function openGuest(code: string): Promise<RoomLink> {
  const peer = new Peer(BROKER);
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => fail(new Error("The room broker didn't answer.")), OPEN_MS);
    peer.on("open", () => {
      const conn = peer.connect(roomPeerId(code), { reliable: true });
      conn.on("open", () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(guestLink(peer, conn));
      });
    });
    peer.on("error", (error) => {
      fail(error.type === "peer-unavailable"
        ? new Error("That room code doesn't have a host.")
        : new Error("The room broker didn't answer."));
    });

    function fail(error: Error): void {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      peer.destroy();
      reject(error);
    }
  });
}

function guestLink(peer: Peer, conn: DataConnection): RoomLink {
  let onData: (from: string, payload: unknown) => void = () => {};
  let onPresence: (event: PresenceEvent) => void = () => {};
  const queued: unknown[] = [];
  const presenceQueued: PresenceEvent[] = [];
  let dataReady = false;
  let presenceReady = false;
  conn.on("data", (payload) => {
    if (!dataReady) queued.push(payload);
    else onData("host", payload);
  });
  conn.on("close", () => {
    const event: PresenceEvent = { kind: "dropped" };
    if (!presenceReady) presenceQueued.push(event);
    else onPresence(event);
  });
  return {
    peerId: peer.id,
    send(_to, payload) {
      if (conn.open) conn.send(payload);
    },
    onData(handler) {
      onData = handler;
      dataReady = true;
      for (const payload of queued.splice(0)) handler("host", payload);
    },
    onPresence(handler) {
      onPresence = handler;
      presenceReady = true;
      for (const event of presenceQueued.splice(0)) handler(event);
    },
    close() {
      conn.close();
      peer.destroy();
    },
  };
}
