import { isGuestId, type GuestId } from "./ids";
import type { PeerInfo } from "./transport";

export type ClientMessage =
  | { kind: "hello"; guestId: GuestId; name: string }
  | { kind: "intent"; intentId: string; intent: unknown };

export type HostMessage =
  | { kind: "welcome"; revision: number; view: unknown; peers: PeerInfo[] }
  | { kind: "state"; revision: number; view: unknown; peers: PeerInfo[]; ack?: string }
  | { kind: "reject"; intentId: string; reason: string }
  | { kind: "denied"; reason: string };

export function parseClientMessage(value: unknown): ClientMessage | null {
  if (!isRecord(value) || typeof value.kind !== "string") return null;
  if (value.kind === "hello") {
    if (!exactKeys(value, ["kind", "guestId", "name"])) return null;
    if (typeof value.guestId !== "string" || !isGuestId(value.guestId)) return null;
    if (typeof value.name !== "string") return null;
    return { kind: "hello", guestId: value.guestId, name: value.name };
  }
  if (value.kind === "intent") {
    if (!exactKeys(value, ["kind", "intentId", "intent"])) return null;
    if (!isIntentId(value.intentId)) return null;
    return { kind: "intent", intentId: value.intentId, intent: value.intent };
  }
  return null;
}

export function parseHostMessage(value: unknown): HostMessage | null {
  if (!isRecord(value) || typeof value.kind !== "string") return null;
  if (value.kind === "denied") {
    if (!exactKeys(value, ["kind", "reason"]) || typeof value.reason !== "string" || value.reason.length === 0) return null;
    return { kind: "denied", reason: value.reason };
  }
  if (value.kind === "reject") {
    if (!exactKeys(value, ["kind", "intentId", "reason"])) return null;
    if (!isIntentId(value.intentId) || typeof value.reason !== "string" || value.reason.length === 0) return null;
    return { kind: "reject", intentId: value.intentId, reason: value.reason };
  }
  if (value.kind !== "welcome" && value.kind !== "state") return null;
  const keys = Object.keys(value);
  const allowed = value.kind === "state" ? ["kind", "revision", "view", "peers", "ack"] : ["kind", "revision", "view", "peers"];
  if (keys.length < 4 || keys.length > allowed.length || keys.some((key) => !allowed.includes(key))) return null;
  if (typeof value.revision !== "number" || !Number.isInteger(value.revision) || value.revision < 0) return null;
  const peers = parsePeers(value.peers);
  if (!peers) return null;
  if (value.kind === "welcome") return { kind: "welcome", revision: value.revision, view: value.view, peers };
  if ("ack" in value && !isIntentId(value.ack)) return null;
  const message: HostMessage = { kind: "state", revision: value.revision, view: value.view, peers };
  if (typeof value.ack === "string") message.ack = value.ack;
  return message;
}

function parsePeers(value: unknown): PeerInfo[] | null {
  if (!Array.isArray(value)) return null;
  const peers: PeerInfo[] = [];
  for (const item of value) {
    if (!isRecord(item) || !exactKeys(item, ["id", "name", "connected"])) return null;
    if (typeof item.id !== "string" || item.id.length === 0) return null;
    if (typeof item.name !== "string" || item.name.length === 0) return null;
    if (typeof item.connected !== "boolean") return null;
    peers.push({ id: item.id, name: item.name, connected: item.connected });
  }
  return peers;
}

function isIntentId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 80 && !/\s/.test(value);
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const present = Object.keys(value);
  if (present.length !== keys.length) return false;
  return keys.every((key) => Object.prototype.hasOwnProperty.call(value, key));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
