import type { GuestId } from "./ids";
import type { PeerInfo } from "./transport";

export type Actor = { id: GuestId; role: "host" | "guest" };

export type ReduceResult<S> = { ok: true; state: S } | { ok: false; reason: string };

export interface PartyRules<S, I, V> {
  empty: S;
  reduce(state: S, intent: I, actor: Actor, peers: readonly PeerInfo[]): ReduceResult<S>;
  view(state: S): V;
  parseIntent(value: unknown): I | null;
  parseView(value: unknown): V | null;
}
