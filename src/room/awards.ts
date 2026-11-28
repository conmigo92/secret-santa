import { act, openAwardsParty, promptText, titles, type AwardsGame } from "../domain/awards";
import type { PartyRules } from "./rules";

export type AwardsRoom = { kind: "lobby" } | { kind: "play"; game: AwardsGame };

export type AwardsIntent = { kind: "start"; prompts: string[] } | { kind: "cast"; choiceId: string };

export interface AwardsScore {
  name: string;
  titles: string[];
}

export type AwardsView =
  | { kind: "lobby" }
  | {
      kind: "play";
      phase: "party" | "results";
      prompt: string;
      promptIndex: number;
      promptCount: number;
      people: { id: string; name: string }[];
      ballots: { voterId: string; choiceId: string }[];
      titles: AwardsScore[];
    };

export const awardsRules: PartyRules<AwardsRoom, AwardsIntent, AwardsView> = {
  empty: { kind: "lobby" },
  reduce(state, intent, actor, peers) {
    if (intent.kind === "start") {
      if (actor.role !== "host") return { ok: false, reason: "Only the host can start." };
      if (state.kind !== "lobby") return { ok: false, reason: "The awards already started." };
      const opened = openAwardsParty(
        peers.filter((peer) => peer.connected).map((peer) => ({ id: peer.id, name: peer.name })),
        intent.prompts,
      );
      if (!opened.ok) return opened;
      return { ok: true, state: { kind: "play", game: opened.game } };
    }
    if (state.kind !== "play") return { ok: false, reason: "The awards have not started." };
    const result = act(state.game, { kind: "cast", voterId: actor.id, choiceId: intent.choiceId });
    if (!result.ok) return result;
    return { ok: true, state: { kind: "play", game: result.game } };
  },
  view(state) {
    if (state.kind === "lobby") return { kind: "lobby" };
    const game = state.game;
    const people = game.people.map((person) => ({ id: person.id, name: person.name }));
    if (game.phase.kind === "results") {
      return {
        kind: "play",
        phase: "results",
        prompt: "",
        promptIndex: game.prompts.length,
        promptCount: game.prompts.length,
        people,
        ballots: [],
        titles: titles(game) ?? [],
      };
    }
    if (game.phase.kind !== "party") return { kind: "lobby" };
    const promptId = game.prompts[game.phase.promptIndex] ?? "";
    return {
      kind: "play",
      phase: "party",
      prompt: promptText(promptId),
      promptIndex: game.phase.promptIndex,
      promptCount: game.prompts.length,
      people,
      ballots: game.votes
        .filter((vote) => vote.promptId === promptId)
        .map((vote) => ({ voterId: vote.voterId, choiceId: vote.choiceId })),
      titles: [],
    };
  },
  parseIntent(value) {
    if (!isRecord(value) || typeof value.kind !== "string") return null;
    if (value.kind === "start" && exactKeys(value, ["kind", "prompts"]) && Array.isArray(value.prompts)) {
      if (value.prompts.some((id) => typeof id !== "string")) return null;
      return { kind: "start", prompts: value.prompts.slice() };
    }
    if (value.kind === "cast" && exactKeys(value, ["kind", "choiceId"]) && typeof value.choiceId === "string") {
      return { kind: "cast", choiceId: value.choiceId };
    }
    return null;
  },
  parseView(value) {
    if (!isRecord(value) || value.kind === "lobby") {
      if (isRecord(value) && value.kind === "lobby" && exactKeys(value, ["kind"])) return { kind: "lobby" };
      return null;
    }
    if (value.kind !== "play" || !exactKeys(value, ["kind", "phase", "prompt", "promptIndex", "promptCount", "people", "ballots", "titles"])) {
      return null;
    }
    if (value.phase !== "party" && value.phase !== "results") return null;
    if (typeof value.prompt !== "string") return null;
    if (!whole(value.promptIndex) || !whole(value.promptCount)) return null;
    const people = parsePeople(value.people);
    const ballots = parseBallots(value.ballots);
    const scores = parseScores(value.titles);
    if (!people || !ballots || !scores) return null;
    return {
      kind: "play",
      phase: value.phase,
      prompt: value.prompt,
      promptIndex: value.promptIndex,
      promptCount: value.promptCount,
      people,
      ballots,
      titles: scores,
    };
  },
};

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

function parseBallots(value: unknown): { voterId: string; choiceId: string }[] | null {
  if (!Array.isArray(value)) return null;
  const ballots: { voterId: string; choiceId: string }[] = [];
  for (const item of value) {
    if (!isRecord(item) || !exactKeys(item, ["voterId", "choiceId"])) return null;
    if (typeof item.voterId !== "string" || typeof item.choiceId !== "string") return null;
    ballots.push({ voterId: item.voterId, choiceId: item.choiceId });
  }
  return ballots;
}

function parseScores(value: unknown): AwardsScore[] | null {
  if (!Array.isArray(value)) return null;
  const scores: AwardsScore[] = [];
  for (const item of value) {
    if (!isRecord(item) || !exactKeys(item, ["name", "titles"])) return null;
    if (typeof item.name !== "string" || !Array.isArray(item.titles)) return null;
    if (item.titles.some((title) => typeof title !== "string")) return null;
    scores.push({ name: item.name, titles: item.titles.slice() });
  }
  return scores;
}

function whole(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const present = Object.keys(value);
  if (present.length !== keys.length) return false;
  return keys.every((key) => Object.prototype.hasOwnProperty.call(value, key));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
