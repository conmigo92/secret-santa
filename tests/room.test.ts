import { describe, expect, it, vi } from "vitest";
import { AWARD_BANK } from "../src/domain/awards-bank";
import { awardsRules, type AwardsView } from "../src/room/awards";
import { makeGuestId, makeRoomCode } from "../src/room/ids";
import { memoryTransport, type MemoryTransport } from "../src/room/memory";
import { HOST_LEFT, hostRoom, joinRoom, type GuestSeat, type HostSeat } from "../src/room/session";
import { sweaterRules, type SweaterView } from "../src/room/sweater";
import type { AwardsIntent } from "../src/room/awards";

const prompt = AWARD_BANK[0];
if (!prompt) throw new Error("missing prompt");

describe("party room", () => {
  it("lists everyone who joined and rejects a duplicate name or a missing host", async () => {
    const { transport, host, sam, noor } = await awardsTrio();
    expect(names(host.peers())).toEqual(["Emma", "Sam", "Noor"]);
    expect(names(sam.peers())).toEqual(["Emma", "Sam", "Noor"]);
    expect(names(noor.peers())).toEqual(["Emma", "Sam", "Noor"]);
    await expect(
      joinRoom({ transport, code: host.code, name: "Emma", selfId: makeGuestId(), rules: awardsRules }),
    ).rejects.toThrow("That name is already in the room.");
    await expect(
      joinRoom({ transport, code: makeRoomCode(() => 0.99), name: "Ada", selfId: makeGuestId(), rules: awardsRules }),
    ).rejects.toThrow("That room code doesn't have a host.");
    await expect(
      hostRoom({ transport: memoryTransport(), code: makeRoomCode(() => 0), name: "  ", selfId: makeGuestId(), rules: awardsRules }),
    ).rejects.toThrow("Enter a name.");
    host.close();
  });

  it("counts each vote once, shows the tally on every phone, then the titles", async () => {
    const { host, sam, noor } = await awardsTrio();
    expect(await sam.act({ kind: "start", prompts: [prompt.id] }, "start")).toEqual({
      ok: false,
      reason: "Only the host can start.",
    });
    expect(host.act({ kind: "start", prompts: [prompt.id] }).ok).toBe(true);
    expect((await sam.act({ kind: "cast", choiceId: noor.selfId }, "sam-1")).ok).toBe(true);
    expect((await sam.act({ kind: "cast", choiceId: noor.selfId }, "sam-1")).ok).toBe(true);
    expect(await sam.act({ kind: "cast", choiceId: host.selfId }, "sam-2")).toEqual({
      ok: false,
      reason: "You already voted.",
    });
    expect(await noor.act({ kind: "cast", choiceId: noor.selfId }, "self")).toEqual({
      ok: false,
      reason: "You can't vote for yourself.",
    });

    const live = playing(host.view());
    expect(live.phase).toBe("party");
    expect(live.titles).toEqual([]);
    expect(countFor(live, "Noor")).toBe(1);
    expect(countFor(playing(sam.view()), "Noor")).toBe(1);
    expect(countFor(playing(noor.view()), "Noor")).toBe(1);

    expect((await noor.act({ kind: "cast", choiceId: host.selfId }, "noor-1")).ok).toBe(true);
    expect(host.act({ kind: "cast", choiceId: sam.selfId }).ok).toBe(true);

    const titles = playing(host.view());
    expect(titles.phase).toBe("results");
    expect(titles.titles.map((row) => row.titles)).toEqual([[prompt.text], [prompt.text], [prompt.text]]);
    expect(playing(sam.view()).titles).toEqual(titles.titles);
    expect(playing(noor.view()).titles).toEqual(titles.titles);
    host.close();
  });

  it("reconnects a dropped guest without a second seat or a second vote", async () => {
    const { transport, host, sam } = await awardsTrio();
    expect(host.act({ kind: "start", prompts: [prompt.id] }).ok).toBe(true);
    expect((await sam.act({ kind: "cast", choiceId: host.selfId }, "sam-1")).ok).toBe(true);
    transport.cut(host.code);
    await vi.waitFor(() => {
      expect(host.peers().find((peer) => peer.id === sam.selfId)?.connected).toBe(true);
    });
    expect(host.peers().filter((peer) => peer.name === "Sam")).toHaveLength(1);
    expect(countFor(playing(sam.view()), "Emma")).toBe(1);
    expect(await sam.act({ kind: "cast", choiceId: host.selfId }, "sam-2")).toEqual({
      ok: false,
      reason: "You already voted.",
    });
    host.close();
  });

  it("tells every guest when the host is gone", async () => {
    const { host, sam, noor } = await awardsTrio();
    host.close();
    await vi.waitFor(() => {
      expect(sam.notice()).toBe(HOST_LEFT);
      expect(noor.notice()).toBe(HOST_LEFT);
    });
    expect(await sam.act({ kind: "cast", choiceId: host.selfId }, "late")).toEqual({ ok: false, reason: HOST_LEFT });
  });

  it("will not start Most Likely To with one person", async () => {
    const transport = memoryTransport();
    const host = await hostRoom({
      transport,
      code: makeRoomCode(() => 0),
      name: "Emma",
      selfId: makeGuestId(),
      rules: awardsRules,
    });
    expect(host.act({ kind: "start", prompts: [prompt.id] })).toEqual({
      ok: false,
      reason: "Add at least two people.",
    });
    host.close();
  });
});

describe("sweater party", () => {
  it("hides picks until the host reveals, and the reveal shows on the guest phone", async () => {
    const transport = memoryTransport();
    const host = await hostRoom({
      transport,
      code: makeRoomCode(() => 0),
      name: "Emma",
      selfId: makeGuestId(),
      rules: sweaterRules,
    });
    const sam = await joinRoom({
      transport,
      code: host.code,
      name: "Sam",
      selfId: makeGuestId(),
      rules: sweaterRules,
    });
    expect(await sam.act({ kind: "start" }, "start")).toEqual({ ok: false, reason: "Only the host can start." });
    expect(host.act({ kind: "start" }).ok).toBe(true);
    expect(host.act({ kind: "reveal" })).toEqual({ ok: false, reason: "Finish voting before the reveal." });

    expect((await sam.act({ kind: "cast", picks: all(host.selfId) }, "sam-ballot")).ok).toBe(true);
    const hidden = sweater(sam.view());
    expect(hidden.phase).toBe("party");
    expect(hidden.votedIds).toEqual([sam.selfId]);
    expect(hidden.winners).toEqual([]);
    expect(JSON.stringify(hidden)).not.toContain("ugliest");

    expect(host.act({ kind: "cast", picks: all(host.selfId) })).toEqual({
      ok: false,
      reason: "You can't vote for yourself.",
    });
    expect(host.act({ kind: "cast", picks: all(sam.selfId) }).ok).toBe(true);
    expect(sweater(host.view()).phase).toBe("sealed");
    expect(sweater(sam.view()).winners).toEqual([]);
    expect(await sam.act({ kind: "reveal" }, "reveal")).toEqual({ ok: false, reason: "Only the host can reveal." });

    expect(host.act({ kind: "reveal" }).ok).toBe(true);
    expect(sweater(sam.view()).winners.map((row) => row.names)).toEqual([
      ["Emma", "Sam"],
      ["Emma", "Sam"],
      ["Emma", "Sam"],
    ]);
    expect(sweater(host.view()).winners).toEqual(sweater(sam.view()).winners);
    host.close();
  });
});

async function awardsTrio(): Promise<{
  transport: MemoryTransport;
  host: HostSeat<AwardsIntent, AwardsView>;
  sam: GuestSeat<AwardsIntent, AwardsView>;
  noor: GuestSeat<AwardsIntent, AwardsView>;
}> {
  const transport = memoryTransport();
  const host = await hostRoom({
    transport,
    code: makeRoomCode(() => 0),
    name: "Emma",
    selfId: makeGuestId(),
    rules: awardsRules,
  });
  const sam = await joinRoom({ transport, code: host.code, name: "Sam", selfId: makeGuestId(), rules: awardsRules });
  const noor = await joinRoom({ transport, code: host.code, name: "Noor", selfId: makeGuestId(), rules: awardsRules });
  return { transport, host, sam, noor };
}

function names(peers: { name: string }[]): string[] {
  return peers.map((peer) => peer.name);
}

function playing(view: AwardsView): Extract<AwardsView, { kind: "play" }> {
  if (view.kind !== "play") throw new Error("expected the awards to be running");
  return view;
}

function countFor(view: Extract<AwardsView, { kind: "play" }>, name: string): number {
  const person = view.people.find((item) => item.name === name);
  return view.ballots.filter((ballot) => ballot.choiceId === person?.id).length;
}

function sweater(view: SweaterView): Extract<SweaterView, { kind: "play" }> {
  if (view.kind !== "play") throw new Error("expected the contest to be running");
  return view;
}

function all(id: string): { ugliest: string; creative: string; festive: string } {
  return { ugliest: id, creative: id, festive: id };
}
