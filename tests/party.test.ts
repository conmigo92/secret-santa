import { describe, expect, it } from "vitest";
import { parseParty, type HostParty } from "../src/domain/party";

const ada = { id: "a", name: "Ada" };
const grace = { id: "b", name: "Grace" };

function party(overrides: Partial<HostParty> = {}): HostParty {
  return {
    participants: [ada, grace],
    exclusions: [],
    budget: "$20",
    exchangeDate: "Christmas Eve",
    assignments: [
      { giverId: "a", receiverId: "b" },
      { giverId: "b", receiverId: "a" },
    ],
    ...overrides,
  };
}

describe("saved Secret Santa party", () => {
  it("brings back the same people, exclusions, notes, and matches", () => {
    const saved = party({ exclusions: [{ a: "a", b: "b" }], assignments: [] });
    expect(parseParty(saved)).toEqual(saved);
    const drawn = party();
    expect(parseParty(drawn)).toEqual(drawn);
    expect(parseParty(drawn)?.assignments).toEqual([
      { giverId: "a", receiverId: "b" },
      { giverId: "b", receiverId: "a" },
    ]);
  });

  it("keeps a list that has not been drawn", () => {
    const saved = party({
      participants: [ada],
      budget: "",
      exchangeDate: "",
      assignments: [],
    });
    expect(parseParty(saved)).toEqual(saved);
  });

  it("rejects a save that is not a party the host could have made", () => {
    expect(parseParty(null)).toBeNull();
    expect(parseParty({ ...party(), surprise: true })).toBeNull();
    expect(parseParty({ ...party(), budget: 20 })).toBeNull();
    expect(parseParty(party({ participants: [{ id: "a", name: "  Ada  " }] }))).toBeNull();
    expect(parseParty(party({ participants: [ada, { id: "a", name: "Grace" }] }))).toBeNull();
    expect(parseParty(party({ exclusions: [{ a: "a", b: "missing" }] }))).toBeNull();
    expect(
      parseParty(
        party({
          assignments: [
            { giverId: "a", receiverId: "a" },
            { giverId: "b", receiverId: "b" },
          ],
        }),
      ),
    ).toBeNull();
    expect(
      parseParty(
        party({
          exclusions: [{ a: "a", b: "b" }],
          assignments: [
            { giverId: "a", receiverId: "b" },
            { giverId: "b", receiverId: "a" },
          ],
        }),
      ),
    ).toBeNull();
    expect(parseParty(party({ assignments: [{ giverId: "a", receiverId: "b" }] }))).toBeNull();
  });
});
