import { describe, expect, it } from "vitest";
import { encodeLink } from "../src/domain/link";
import { rootHasRevealHash, secretSantaRevealUrl } from "../src/domain/root-route";
import { gameLinks } from "../src/ui/game-catalog";
import { navLinks, pageFromPath } from "../src/ui/site-nav";

describe("game list", () => {
  it("lists each game once, with a play path and a how-to path", () => {
    const games = gameLinks();
    expect(games.map((game) => game.label)).toEqual([
      "Secret Santa",
      "White Elephant",
      "Dirty Santa",
      "Christmas Trivia",
      "Charades",
      "Ugly Sweater",
      "Holiday Bingo",
      "Would You Rather",
      "Most Likely To",
    ]);
    expect(games.map((game) => game.href)).toEqual([
      "secret-santa/",
      "white-elephant/",
      "dirty-santa/",
      "trivia/",
      "charades/",
      "sweater/",
      "bingo/",
      "rather/",
      "awards/",
    ]);
    expect(games.map((game) => game.guide)).toEqual([
      "how-to/secret-santa/",
      "how-to/white-elephant/",
      "how-to/dirty-santa/",
      "how-to/trivia/",
      "how-to/charades/",
      "how-to/sweater/",
      "how-to/bingo/",
      "how-to/rather/",
      "how-to/awards/",
    ]);
    expect(games.map((game) => game.order)).toEqual(games.map((_, index) => index));
    expect(games.every((game) => game.pitch.length > 0)).toBe(true);
  });

  it("builds the menu from Home plus each game, without how-to links", () => {
    const games = gameLinks();
    expect(navLinks(games, "Home")).toEqual([
      { href: "", label: "Home" },
      ...games.map((game) => ({ href: game.href, label: game.label })),
    ]);
  });
});

describe("current page", () => {
  const base = "/secret-santa/";

  it("treats the site root as Home", () => {
    expect(pageFromPath("/secret-santa/", base)).toBe("");
    expect(pageFromPath("/secret-santa/index.html", base)).toBe("");
  });

  it("keeps a game path and a how-to path", () => {
    expect(pageFromPath("/secret-santa/trivia/", base)).toBe("trivia/");
    expect(pageFromPath("/secret-santa/how-to/trivia/", base)).toBe("how-to/trivia/");
    expect(pageFromPath("/secret-santa/how-to/trivia/index.html", base)).toBe("how-to/trivia/");
  });
});

describe("old Secret Santa links", () => {
  it("keeps an empty fragment on the hub", () => {
    expect(rootHasRevealHash("")).toBe(false);
    expect(rootHasRevealHash("#")).toBe(false);
  });

  it("sends a root fragment to the Secret Santa reveal", () => {
    const token = encodeLink({ giverName: "Ada", receiverName: "Grace", budget: "$20" });
    const hash = `#${token}`;
    expect(rootHasRevealHash(hash)).toBe(true);
    expect(secretSantaRevealUrl("https://conmigo92.github.io", "/secret-santa/", hash)).toBe(
      `https://conmigo92.github.io/secret-santa/secret-santa/#${token}`,
    );
  });
});
