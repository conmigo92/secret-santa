import { samePair } from "./exclusions";
import { normalizeName } from "./participants";
import type { Assignment, Exclusion, Participant } from "./types";

const MAX_NAME_LENGTH = 40;

export interface HostParty {
  participants: Participant[];
  exclusions: Exclusion[];
  budget: string;
  exchangeDate: string;
  assignments: Assignment[];
}

export function parseParty(value: unknown): HostParty | null {
  if (!isRecord(value) || !exactKeys(value, ["participants", "exclusions", "budget", "exchangeDate", "assignments"])) {
    return null;
  }
  const participants = parseParticipants(value.participants);
  if (!participants) return null;
  const exclusions = parseExclusions(value.exclusions, participants);
  if (!exclusions) return null;
  if (typeof value.budget !== "string" || typeof value.exchangeDate !== "string") return null;
  const assignments = parseAssignments(value.assignments, participants, exclusions);
  if (!assignments) return null;
  return {
    participants,
    exclusions,
    budget: value.budget,
    exchangeDate: value.exchangeDate,
    assignments,
  };
}

function parseParticipants(value: unknown): Participant[] | null {
  if (!Array.isArray(value)) return null;
  const people: Participant[] = [];
  const names: string[] = [];
  for (const item of value) {
    if (!isRecord(item) || !exactKeys(item, ["id", "name"])) return null;
    const id = item.id;
    const name = item.name;
    if (typeof id !== "string" || id.length === 0) return null;
    if (typeof name !== "string" || name !== normalizeName(name) || name.length === 0) return null;
    if ([...name].length > MAX_NAME_LENGTH) return null;
    if (names.some((existing) => existing.localeCompare(name, undefined, { sensitivity: "accent" }) === 0)) return null;
    people.push({ id, name });
    names.push(name);
  }
  if (new Set(people.map((person) => person.id)).size !== people.length) return null;
  return people;
}

function parseExclusions(value: unknown, participants: readonly Participant[]): Exclusion[] | null {
  if (!Array.isArray(value)) return null;
  const ids = new Set(participants.map((person) => person.id));
  const exclusions: Exclusion[] = [];
  for (const item of value) {
    if (!isRecord(item) || !exactKeys(item, ["a", "b"])) return null;
    const a = item.a;
    const b = item.b;
    if (typeof a !== "string" || typeof b !== "string") return null;
    if (a === b || !ids.has(a) || !ids.has(b)) return null;
    if (exclusions.some((exclusion) => samePair(exclusion, a, b))) return null;
    exclusions.push({ a, b });
  }
  return exclusions;
}

function parseAssignments(
  value: unknown,
  participants: readonly Participant[],
  exclusions: readonly Exclusion[],
): Assignment[] | null {
  if (!Array.isArray(value)) return null;
  if (value.length === 0) return [];
  if (value.length !== participants.length) return null;
  const ids = new Set(participants.map((person) => person.id));
  const givers = new Set<string>();
  const receivers = new Set<string>();
  const assignments: Assignment[] = [];
  for (const item of value) {
    if (!isRecord(item) || !exactKeys(item, ["giverId", "receiverId"])) return null;
    const giverId = item.giverId;
    const receiverId = item.receiverId;
    if (typeof giverId !== "string" || typeof receiverId !== "string") return null;
    if (!ids.has(giverId) || !ids.has(receiverId)) return null;
    if (giverId === receiverId) return null;
    if (exclusions.some((exclusion) => samePair(exclusion, giverId, receiverId))) return null;
    if (givers.has(giverId) || receivers.has(receiverId)) return null;
    givers.add(giverId);
    receivers.add(receiverId);
    assignments.push({ giverId, receiverId });
  }
  if (givers.size !== ids.size || receivers.size !== ids.size) return null;
  return assignments;
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const present = Object.keys(value);
  if (present.length !== keys.length) return false;
  return keys.every((key) => Object.prototype.hasOwnProperty.call(value, key));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
