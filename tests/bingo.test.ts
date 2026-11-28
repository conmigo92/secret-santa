import { describe, expect, it } from "vitest";
import {
  BINGO_CENTER,
  BINGO_FREE,
  BINGO_MOMENTS,
  BINGO_PROMPT_MAX,
  bingoLayout,
  bingoLines,
  cardFromSeed,
  cardFromToken,
  cardUrl,
  dealCard,
  decodeCard,
  editSquare,
  encodeCard,
  encodeLayout,
  freshMarks,
  hasBingo,
  normalizePrompt,
  parsePrompts,
  poolForCard,
  promptBank,
  swapSquare,
  toggleMark,
} from "../src/domain/bingo";

describe("holiday bingo", () => {
  it("builds a 5 by 5 card with a free center from the party list", () => {
    expect(BINGO_MOMENTS.length).toBeGreaterThanOrEqual(24);
    expect(new Set(BINGO_MOMENTS).size).toBe(BINGO_MOMENTS.length);
    const card = cardFromSeed("a1b2c3d4e5f60718");
    expect(card?.squares).toHaveLength(25);
    expect(card?.squares[BINGO_CENTER]).toBe(BINGO_FREE);
    const moments = card?.squares.filter((square) => square !== BINGO_FREE) ?? [];
    expect(new Set(moments).size).toBe(24);
    expect(moments.every((square) => (BINGO_MOMENTS as readonly string[]).includes(square))).toBe(true);
    expect(cardFromSeed("a1b2c3d4e5f60718")).toEqual(card);
    expect(cardFromSeed("a1b2c3d4e5f60719")?.squares).not.toEqual(card?.squares);
  });

  it("spots a bingo line and ignores a card that is not a line", () => {
    const marked = freshMarks();
    expect(hasBingo(marked)).toBe(false);
    for (let index = 0; index < 5; index += 1) marked[index] = true;
    expect(bingoLines(marked)).toEqual([[0, 1, 2, 3, 4]]);
    expect(hasBingo(marked)).toBe(true);
    const toggled = toggleMark(marked, 0);
    expect(toggled?.[0]).toBe(false);
    expect(toggleMark(freshMarks(), BINGO_CENTER)).toBeNull();
  });

  it("puts the seed in a bingo page fragment", () => {
    const seed = "abc123def456";
    const token = encodeCard(seed);
    expect(token).toBeTruthy();
    if (!token) return;
    expect(decodeCard(token)).toBe(seed);
    expect(decodeCard("nope")).toBeNull();
    expect(cardUrl(token, "https://conmigo92.github.io", "/secret-santa/")).toBe(
      `https://conmigo92.github.io/secret-santa/bingo/#${token}`,
    );
  });

  it("keeps a rewritten square on the card and leaves the free center fixed", () => {
    const card = cardFromSeed("a1b2c3d4e5f60718");
    expect(card).not.toBeNull();
    if (!card) return;
    for (const moment of BINGO_MOMENTS) expect(normalizePrompt(moment)).toBe(moment);
    const edited = editSquare(card.squares, 0, "  cocoa   spill ");
    expect(edited?.[0]).toBe("cocoa spill");
    expect(edited?.[BINGO_CENTER]).toBe(BINGO_FREE);
    expect(edited?.slice(1)).toEqual(card.squares.slice(1));
    expect(editSquare(card.squares, 0, card.squares[0] ?? "")).toEqual(card.squares);
    expect(editSquare(card.squares, BINGO_CENTER, "Nope")).toBeNull();
    expect(editSquare(card.squares, 1, "   ")).toBeNull();
    expect(editSquare(card.squares, 1, "Free")).toBeNull();
    expect(editSquare(card.squares, 1, "y".repeat(BINGO_PROMPT_MAX + 1))).toBeNull();
    expect(editSquare(card.squares, 1, "gingerbread")).toBeNull();
    expect(editSquare(card.squares, 1, "apple berry candy daisy eagle")).toBeNull();
    expect(editSquare(card.squares, 1, card.squares[2] ?? "")).toBeNull();
  });

  it("swaps one square for a bank prompt that is not already on the card", () => {
    const card = cardFromSeed("a1b2c3d4e5f60718");
    expect(card).not.toBeNull();
    if (!card) return;
    const missing = BINGO_MOMENTS.filter((moment) => !card.squares.includes(moment));
    const swapped = swapSquare(card.squares, 3, BINGO_MOMENTS, 1);
    expect(swapped?.[3]).toBe(missing[1]);
    expect(swapped?.filter((_, index) => index !== 3)).toEqual(card.squares.filter((_, index) => index !== 3));
    expect(new Set(swapped).size).toBe(25);
    expect(swapSquare(card.squares, BINGO_CENTER, BINGO_MOMENTS, 0)).toBeNull();
    expect(swapSquare(card.squares, 3, card.squares.filter((square) => square !== BINGO_FREE), 0)).toBeNull();
  });

  it("mixes host lines into the bank and can deal from those lines alone", () => {
    const lines = Array.from({ length: 24 }, (_, index) => `Cup ${index + 1}`);
    expect(parsePrompts(`  ${lines[0]}  \n\n${lines[0]}\n${lines[1]}\n${"y".repeat(40)}`)).toEqual([
      lines[0],
      lines[1],
    ]);
    expect(promptBank(lines.slice(0, 23), true)).toBeNull();
    expect(promptBank(lines, true)).toEqual(lines);
    expect(promptBank(["A carol starts", "Brand new mug"], false)).toEqual([...BINGO_MOMENTS, "Brand new mug"]);
    const dealt = dealCard("a1b2c3d4e5f60718", lines);
    const again = dealCard("a1b2c3d4e5f60718", lines, "extra");
    expect(dealt?.squares[BINGO_CENTER]).toBe(BINGO_FREE);
    expect(dealt?.squares.filter((square) => square !== BINGO_FREE).every((square) => lines.includes(square))).toBe(true);
    expect(new Set(dealt?.squares).size).toBe(25);
    expect(dealCard("a1b2c3d4e5f60718", lines)).toEqual(dealt);
    expect(again?.squares).not.toEqual(dealt?.squares);
    expect(dealCard("a1b2c3d4e5f60718", lines.slice(0, 10))).toBeNull();
    const standard = cardFromSeed("a1b2c3d4e5f60718");
    expect(poolForCard("", false, standard?.squares ?? [])).toEqual([...BINGO_MOMENTS]);
    const customCard = dealt?.squares ?? [];
    expect(poolForCard("", false, customCard)).toEqual(customCard.filter((square) => square !== BINGO_FREE));
    expect(poolForCard(lines.join("\n"), true, customCard)).toEqual(lines);
    expect(poolForCard(lines.slice(0, 4).join("\n"), true, standard?.squares ?? [])).toEqual([...BINGO_MOMENTS]);
  });

  it("round-trips a custom card and still opens a seed link", () => {
    const seed = "a1b2c3d4e5f60718";
    const standard = cardFromSeed(seed);
    const custom = dealCard(
      seed,
      Array.from({ length: 24 }, (_, index) => `Mug ${index + 1}`),
    );
    expect(standard).not.toBeNull();
    expect(custom).not.toBeNull();
    if (!standard || !custom) return;
    const seedToken = encodeCard(seed);
    expect(encodeLayout(standard)).toBe(seedToken);
    expect(cardFromToken(seedToken ?? "")).toEqual(standard);
    const layoutToken = encodeLayout(custom);
    expect(layoutToken).toBeTruthy();
    expect(layoutToken).not.toBe(seedToken);
    expect(cardFromToken(layoutToken ?? "")).toEqual(custom);
    expect(cardFromToken("b2.nope")).toBeNull();
    expect(bingoLayout([...custom.squares.slice(0, 24), custom.squares[0] ?? ""])).toBeNull();
  });
});
