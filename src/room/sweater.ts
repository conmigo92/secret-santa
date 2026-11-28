import { act, openSweaterParty, results, SWEATER_CATEGORIES, type SweaterCategory, type SweaterGame } from "../domain/sweater";
import type { PartyRules } from "./rules";

export type SweaterRoom = { kind: "lobby" } | { kind: "play"; game: SweaterGame };

export type SweaterIntent =
  | { kind: "start" }
  | { kind: "cast"; picks: Record<SweaterCategory, string> }
  | { kind: "reveal" };

export interface SweaterWinner {
  category: SweaterCategory;
  title: string;
  names: string[];
}

export type SweaterView =
  | { kind: "lobby" }
  | {
      kind: "play";
      phase: "party" | "sealed" | "reveal";
      contestants: { id: string; name: string }[];
      votedIds: string[];
      winners: SweaterWinner[];
    };

export const sweaterRules: PartyRules<SweaterRoom, SweaterIntent, SweaterView> = {
  empty: { kind: "lobby" },
  reduce(state, intent, actor, peers) {
    if (intent.kind === "start") {
      if (actor.role !== "host") return { ok: false, reason: "Only the host can start." };
      if (state.kind !== "lobby") return { ok: false, reason: "Voting already started." };
      const opened = openSweaterParty(peers.filter((peer) => peer.connected).map((peer) => ({ id: peer.id, name: peer.name })));
      if (!opened.ok) return opened;
      return { ok: true, state: { kind: "play", game: opened.game } };
    }
    if (state.kind !== "play") return { ok: false, reason: "Voting has not started." };
    if (intent.kind === "reveal" && actor.role !== "host") return { ok: false, reason: "Only the host can reveal." };
    const result =
      intent.kind === "reveal"
        ? act(state.game, { kind: "reveal" })
        : act(state.game, { kind: "cast", voterId: actor.id, picks: intent.picks });
    if (!result.ok) return result;
    return { ok: true, state: { kind: "play", game: result.game } };
  },
  view(state) {
    if (state.kind === "lobby") return { kind: "lobby" };
    const game = state.game;
    if (game.phase.kind !== "party" && game.phase.kind !== "sealed" && game.phase.kind !== "reveal") return { kind: "lobby" };
    const winners = game.phase.kind === "reveal" ? (results(game) ?? []) : [];
    return {
      kind: "play",
      phase: game.phase.kind,
      contestants: game.contestants.map((person) => ({ id: person.id, name: person.name })),
      votedIds: game.ballots.map((ballot) => ballot.voterId),
      winners: winners.map((row) => ({ category: row.category, title: row.title, names: [...row.names] })),
    };
  },
  parseIntent(value) {
    if (!isRecord(value) || typeof value.kind !== "string") return null;
    if (value.kind === "start" && exactKeys(value, ["kind"])) return { kind: "start" };
    if (value.kind === "reveal" && exactKeys(value, ["kind"])) return { kind: "reveal" };
    if (value.kind !== "cast" || !exactKeys(value, ["kind", "picks"])) return null;
    const picks = parsePicks(value.picks);
    return picks ? { kind: "cast", picks } : null;
  },
  parseView(value) {
    if (!isRecord(value)) return null;
    if (value.kind === "lobby" && exactKeys(value, ["kind"])) return { kind: "lobby" };
    if (value.kind !== "play" || !exactKeys(value, ["kind", "phase", "contestants", "votedIds", "winners"])) return null;
    if (value.phase !== "party" && value.phase !== "sealed" && value.phase !== "reveal") return null;
    const contestants = parsePeople(value.contestants);
    const votedIds = parseIds(value.votedIds);
    const winners = parseWinners(value.winners);
    if (!contestants || !votedIds || !winners) return null;
    return { kind: "play", phase: value.phase, contestants, votedIds, winners };
  },
};

function parsePicks(value: unknown): Record<SweaterCategory, string> | null {
  if (!isRecord(value) || !exactKeys(value, ["ugliest", "creative", "festive"])) return null;
  if (typeof value.ugliest !== "string" || value.ugliest.length === 0) return null;
  if (typeof value.creative !== "string" || value.creative.length === 0) return null;
  if (typeof value.festive !== "string" || value.festive.length === 0) return null;
  return { ugliest: value.ugliest, creative: value.creative, festive: value.festive };
}

function parsePeople(value: unknown): { id: string; name: string }[] | null {
  if (!Array.isArray(value)) return null;
  const people: { id: string; name: string }[] = [];
  for (const item of value) {
    if (!isRecord(item) || !exactKeys(item, ["id", "name"])) return null;
    if (typeof item.id !== "string" || item.id.length === 0) return null;
    if (typeof item.name !== "string" || item.name.length === 0) return null;
    people.push({ id: item.id, name: item.name });
  }
  return people;
}

function parseIds(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.some((id) => typeof id !== "string")) return null;
  return value.slice();
}

function parseWinners(value: unknown): SweaterWinner[] | null {
  if (!Array.isArray(value)) return null;
  const winners: SweaterWinner[] = [];
  for (const item of value) {
    if (!isRecord(item) || !exactKeys(item, ["category", "title", "names"])) return null;
    if (!SWEATER_CATEGORIES.some((category) => category.id === item.category)) return null;
    if (typeof item.title !== "string" || !Array.isArray(item.names)) return null;
    if (item.names.some((name) => typeof name !== "string")) return null;
    const category = SWEATER_CATEGORIES.find((entry) => entry.id === item.category);
    if (!category) return null;
    winners.push({ category: category.id, title: item.title, names: item.names.slice() });
  }
  return winners;
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const present = Object.keys(value);
  if (present.length !== keys.length) return false;
  return keys.every((key) => Object.prototype.hasOwnProperty.call(value, key));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
