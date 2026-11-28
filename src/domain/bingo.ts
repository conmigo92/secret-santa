export const BINGO_FREE = "Free";
export const BINGO_CENTER = 12;
export const BINGO_PROMPT_MAX = 32;
export const BINGO_WORD_MAX = 9;

export const BINGO_MOMENTS = [
  "Someone spills eggnog",
  "A carol starts",
  "Someone wears a Santa hat",
  "A phone rings during dinner",
  "Someone refuses fruitcake",
  "The lights get tangled",
  "A child shakes a present",
  "Someone stands under mistletoe",
  "The dog steals a snack",
  "A cracker is pulled",
  "Someone sings off key",
  "Hot cocoa is poured",
  "A toast is made",
  "Someone arrives late",
  "A sweater gets praise",
  "Someone checks a phone",
  "The tree is admired",
  "A family story starts",
  "Someone asks for seconds",
  "A gift bow falls off",
  "Someone laughs until they snort",
  "The host looks for tape",
  "A candle is lit",
  "Someone says snow",
  "Someone offers to wash up",
  "A board game begins",
  "Dessert comes out",
  "A group photo is taken",
  "A baby is passed around",
  "Someone asks the plan",
  "A joke is told twice",
  "Gift wrap covers the floor",
  "The remote goes missing",
  "Someone tastes the gravy",
  "A name is missed",
  "Someone says just a small slice",
] as const;

const BUILT_IN = new Set<string>(BINGO_MOMENTS);

export interface BingoCard {
  seed: string;
  squares: readonly string[];
}

const LINES: readonly (readonly number[])[] = [
  [0, 1, 2, 3, 4],
  [5, 6, 7, 8, 9],
  [10, 11, 12, 13, 14],
  [15, 16, 17, 18, 19],
  [20, 21, 22, 23, 24],
  [0, 5, 10, 15, 20],
  [1, 6, 11, 16, 21],
  [2, 7, 12, 17, 22],
  [3, 8, 13, 18, 23],
  [4, 9, 14, 19, 24],
  [0, 6, 12, 18, 24],
  [4, 8, 12, 16, 20],
];

const SALT = "bingo-card-v1";

export function newSeed(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function normalizePrompt(text: string): string | null {
  const cleaned = text.trim().replaceAll(/\s+/gu, " ");
  if (cleaned.length === 0 || cleaned.length > BINGO_PROMPT_MAX || cleaned === BINGO_FREE) return null;
  const words = cleaned.split(" ");
  if (words.some((word) => word.length === 0 || word.length > BINGO_WORD_MAX) || !fitsSquare(words)) return null;
  return cleaned;
}

export function parsePrompts(text: string): string[] {
  return uniquePrompts(text.split(/\r?\n/u));
}

export function promptBank(custom: readonly string[], onlyCustom: boolean): readonly string[] | null {
  const prompts = uniquePrompts(custom);
  if (onlyCustom) return prompts.length >= 24 ? prompts : null;
  return uniquePrompts([...BINGO_MOMENTS, ...prompts]);
}

export function poolForCard(customText: string, onlyCustom: boolean, squares: readonly string[]): readonly string[] {
  const custom = parsePrompts(customText);
  if (onlyCustom || custom.length > 0) {
    const bank = promptBank(custom, onlyCustom);
    if (bank) return bank;
  }
  const layout = bingoLayout(squares);
  if (layout?.some((square, index) => index !== BINGO_CENTER && !BUILT_IN.has(square))) {
    return layout.filter((_, index) => index !== BINGO_CENTER);
  }
  return BINGO_MOMENTS;
}

export function dealCard(seed: string, bank: readonly string[], salt = ""): BingoCard | null {
  if (!isSeed(seed)) return null;
  const prompts = uniquePrompts(bank);
  if (prompts.length < 24) return null;
  const shuffled = shuffle(prompts, mulberry(hashSeed(salt.length > 0 ? `${seed}:${salt}` : seed)));
  const squares: string[] = [];
  let cursor = 0;
  for (let index = 0; index < 25; index += 1) {
    if (index === BINGO_CENTER) squares.push(BINGO_FREE);
    else squares.push(shuffled[cursor++] ?? "");
  }
  return isLayout(squares) ? { seed, squares } : null;
}

export function cardFromSeed(seed: string): BingoCard | null {
  return dealCard(seed, BINGO_MOMENTS);
}

export function bingoLayout(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length !== 25) return null;
  const squares: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") return null;
    squares.push(item);
  }
  return isLayout(squares) ? squares : null;
}

export function editSquare(squares: readonly string[], index: number, text: string): string[] | null {
  if (!isLayout(squares) || !isSquareIndex(index) || index === BINGO_CENTER) return null;
  const prompt = normalizePrompt(text);
  if (!prompt || squares.some((square, item) => item !== index && square === prompt)) return null;
  const next = [...squares];
  next[index] = prompt;
  return next;
}

export function swapSquare(
  squares: readonly string[],
  index: number,
  bank: readonly string[],
  pick: number,
): string[] | null {
  if (!isLayout(squares) || !isSquareIndex(index) || index === BINGO_CENTER || !Number.isInteger(pick)) return null;
  const used = new Set(squares);
  const open = uniquePrompts(bank).filter((prompt) => !used.has(prompt));
  if (open.length === 0) return null;
  const next = [...squares];
  next[index] = open[mod(pick, open.length)] ?? "";
  if (!isLayout(next)) return null;
  return next;
}

export function freshMarks(): boolean[] {
  return Array.from({ length: 25 }, (_, index) => index === BINGO_CENTER);
}

export function toggleMark(marked: readonly boolean[], index: number): boolean[] | null {
  if (marked.length !== 25 || index < 0 || index > 24 || index === BINGO_CENTER) return null;
  return marked.map((value, item) => (item === index ? !value : value));
}

export function bingoLines(marked: readonly boolean[]): number[][] {
  if (marked.length !== 25) return [];
  return LINES.filter((line) => line.every((index) => marked[index])).map((line) => [...line]);
}

export function hasBingo(marked: readonly boolean[]): boolean {
  return bingoLines(marked).length > 0;
}

export function encodeCard(seed: string): string | null {
  if (!cardFromSeed(seed)) return null;
  return toBase64Url(mask(new TextEncoder().encode(seed)));
}

export function encodeLayout(card: BingoCard): string | null {
  if (!isSeed(card.seed) || !isLayout(card.squares)) return null;
  const standard = cardFromSeed(card.seed);
  if (standard?.squares.every((square, index) => square === card.squares[index])) return encodeCard(card.seed);
  return `b2.${toBase64Url(new TextEncoder().encode(JSON.stringify({ s: card.seed, q: card.squares })))}`;
}

export function cardFromToken(token: string): BingoCard | null {
  if (token.length === 0 || token.length > 4096) return null;
  if (token.startsWith("b2.")) return layoutFromToken(token.slice(3));
  const seed = decodeCard(token);
  return seed ? cardFromSeed(seed) : null;
}

export function decodeCard(token: string): string | null {
  try {
    const seed = new TextDecoder().decode(mask(fromBase64Url(token)));
    return cardFromSeed(seed) ? seed : null;
  } catch {
    return null;
  }
}

export function cardUrl(token: string, origin: string, base: string): string {
  const prefix = base.endsWith("/") ? base : `${base}/`;
  const url = new URL(`${prefix}bingo/`, origin.endsWith("/") ? origin : `${origin}/`);
  url.hash = token;
  return url.toString();
}

function fitsSquare(words: readonly string[]): boolean {
  const charsPerLine = 10;
  const linesOnSquare = 4;
  let lines = 1;
  let column = 0;
  for (const word of words) {
    const next = column === 0 ? word.length : column + 1 + word.length;
    if (next <= charsPerLine) {
      column = next;
      continue;
    }
    lines += 1;
    column = word.length;
    if (lines > linesOnSquare) return false;
  }
  return true;
}

function uniquePrompts(items: readonly string[]): string[] {
  const prompts: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const prompt = normalizePrompt(item);
    if (!prompt || seen.has(prompt)) continue;
    seen.add(prompt);
    prompts.push(prompt);
  }
  return prompts;
}

function isSeed(seed: string): boolean {
  return /^[a-z0-9]{8,32}$/u.test(seed);
}

function isSquareIndex(index: number): boolean {
  return Number.isInteger(index) && index >= 0 && index <= 24;
}

function isLayout(squares: readonly string[]): boolean {
  if (squares.length !== 25 || squares[BINGO_CENTER] !== BINGO_FREE) return false;
  const seen = new Set<string>();
  for (let index = 0; index < squares.length; index += 1) {
    if (index === BINGO_CENTER) continue;
    const square = squares[index] ?? "";
    if (normalizePrompt(square) !== square || seen.has(square)) return false;
    seen.add(square);
  }
  return seen.size === 24;
}

function layoutFromToken(payload: string): BingoCard | null {
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(fromBase64Url(payload)));
    if (!isRecord(parsed) || typeof parsed.s !== "string") return null;
    const squares = bingoLayout(parsed.q);
    if (!squares || !isSeed(parsed.s)) return null;
    return { seed: parsed.s, squares };
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function mod(value: number, size: number): number {
  return ((value % size) + size) % size;
}

function hashSeed(seed: string): number {
  let hash = 2166136261;
  for (const char of seed) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.min(0.999999, Math.max(0, rng())) * (i + 1));
    const current = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = current;
  }
  return copy;
}

function mask(bytes: Uint8Array): Uint8Array {
  const salt = new TextEncoder().encode(SALT);
  const out = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i += 1) {
    out[i] = bytes[i]! ^ salt[i % salt.length]! ^ ((i * 31 + 7) & 0xff);
  }
  return out;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}

function fromBase64Url(token: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/u.test(token)) throw new Error("bad token");
  const padded = token + "=".repeat((4 - (token.length % 4)) % 4);
  const binary = atob(padded.replaceAll("-", "+").replaceAll("_", "/"));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}
