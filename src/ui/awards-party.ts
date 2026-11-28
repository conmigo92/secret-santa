import { AWARD_BANK } from "../domain/awards-bank";
import { AWARD_SETTINGS } from "../domain/awards";
import { christmasCountdown } from "../domain/calendar";
import { awardsRules, type AwardsIntent, type AwardsView } from "../room/awards";
import { makeGuestId, makeRoomCode, parseRoomCode } from "../room/ids";
import { peerTransport } from "../room/peer";
import { hostRoom, joinRoom, type GuestSeat, type HostSeat } from "../room/session";
import { el, hollyMark } from "./dom";
import { partyFrame, partyGate, rememberedGuest } from "./party-gate";

type Seat = HostSeat<AwardsIntent, AwardsView> | GuestSeat<AwardsIntent, AwardsView>;

export function mountAwardsParty(root: HTMLElement, options: { initialCode: string; onExit: () => void }): void {
  const transport = peerTransport();
  let seat: Seat | null = null;
  let error = "";
  let name = "";
  let code = options.initialCode.trim().toUpperCase();
  let countDraft = String(AWARD_SETTINGS.count.default);
  let busy = false;

  draw();

  function draw(): void {
    if (!seat) {
      root.replaceChildren(
        partyGate({
          header: mast(),
          error,
          name,
          code,
          busy,
          onName: (value) => {
            name = value;
          },
          onCode: (value) => {
            code = value;
          },
          onHost: () => void beginHost(),
          onJoin: () => void beginJoin(),
          onBack: leave,
        }),
      );
      return;
    }
    const notice = seat.role === "guest" ? seat.notice() : "";
    root.replaceChildren(
      partyFrame({
        header: mast(),
        code: seat.role === "host" ? seat.code : code,
        peers: seat.peers(),
        notice,
        error: notice ? "" : error,
        onBack: leave,
        body: notice ? [] : body(seat),
      }),
    );
  }

  function body(current: Seat): Node[] {
    const view = current.view();
    if (view.kind === "lobby") return lobby(current);
    if (view.phase === "results") return [board(view)];
    return round(current, view);
  }

  function lobby(current: Seat): Node[] {
    if (current.role !== "host") return [el("p", { className: "quiet", text: "Waiting for the host to start." })];
    const count = el("input", {
      attrs: { id: "party-count", name: "party-count", type: "number", min: "1", max: "12", step: "1", inputmode: "numeric" },
    });
    count.value = countDraft;
    count.addEventListener("input", () => {
      countDraft = count.value;
    });
    const start = el("button", { className: "primary", text: "Start awards", attrs: { type: "button" } });
    start.addEventListener("click", () => {
      if (!/^\d+$/.test(countDraft.trim())) {
        error = "Set the award count from 1 to 12.";
        draw();
        return;
      }
      const total = Number(countDraft);
      if (total < AWARD_SETTINGS.count.min || total > AWARD_SETTINGS.count.max) {
        error = "Set the award count from 1 to 12.";
        draw();
        return;
      }
      void send(current, { kind: "start", prompts: pickPrompts(total) });
    });
    return [
      el("p", { className: "quiet", text: "Start when everyone is here." }),
      el("div", { className: "field" }, [el("label", { text: "Awards", attrs: { for: "party-count" } }), count]),
      start,
    ];
  }

  function round(current: Seat, view: Extract<AwardsView, { kind: "play" }>): Node[] {
    const mine = view.ballots.find((ballot) => ballot.voterId === current.selfId);
    const nodes: Node[] = [
      el("p", { className: "quiet", text: `Award ${view.promptIndex + 1} of ${view.promptCount}` }),
      el("h2", { text: `Most likely to ${view.prompt}` }),
      scores(view),
    ];
    if (mine) {
      const picked = view.people.find((person) => person.id === mine.choiceId)?.name ?? "someone";
      nodes.push(el("p", { className: "quiet", text: `You picked ${picked}.` }));
      return nodes;
    }
    const picks = el("div", { className: "point-row" });
    for (const person of view.people) {
      if (person.id === current.selfId) continue;
      const button = el("button", {
        className: "primary",
        text: person.name,
        attrs: { type: "button", "data-choice": person.id },
      });
      button.addEventListener("click", () => void send(current, { kind: "cast", choiceId: person.id }));
      picks.append(button);
    }
    nodes.push(el("p", { className: "quiet", text: "Pick someone else." }), picks);
    return nodes;
  }

  function scores(view: Extract<AwardsView, { kind: "play" }>): HTMLElement {
    const list = el("ul", { className: "rows", attrs: { "data-testid": "live" } });
    for (const person of view.people) {
      const count = view.ballots.filter((ballot) => ballot.choiceId === person.id).length;
      list.append(
        el("li", { className: "score-row" }, [
          el("span", { text: person.name }),
          el("span", { text: String(count), attrs: { "data-score": person.name } }),
        ]),
      );
    }
    return list;
  }

  function board(view: Extract<AwardsView, { kind: "play" }>): HTMLElement {
    const list = el("div", { className: "stack", attrs: { "data-testid": "award-board" } });
    for (const row of view.titles) {
      const lines = row.titles.length === 0
        ? [el("p", { className: "quiet", text: "None this round." })]
        : row.titles.map((title) => el("p", { className: "winner", text: `Most likely to ${title}`, attrs: { "data-winner": row.name } }));
      list.append(el("section", {}, [el("h2", { text: row.name }), ...lines]));
    }
    return list;
  }

  async function beginHost(): Promise<void> {
    if (busy) return;
    busy = true;
    error = "";
    draw();
    try {
      let hosted: HostSeat<AwardsIntent, AwardsView> | null = null;
      let last = "The room broker didn't answer.";
      for (let attempt = 0; attempt < 3 && !hosted; attempt += 1) {
        const roomCode = makeRoomCode();
        try {
          hosted = await hostRoom({
            transport,
            code: roomCode,
            name,
            selfId: makeGuestId(),
            rules: awardsRules,
          });
          code = roomCode;
        } catch (caught) {
          last = caught instanceof Error ? caught.message : last;
        }
      }
      if (!hosted) {
        error = last;
      } else {
        seat = hosted;
        hosted.listen(draw);
        error = "";
      }
    } finally {
      busy = false;
      draw();
    }
  }

  async function beginJoin(): Promise<void> {
    if (busy) return;
    const roomCode = parseRoomCode(code);
    if (!roomCode) {
      error = "Enter a four-character room code.";
      draw();
      return;
    }
    busy = true;
    error = "";
    draw();
    try {
      const next = await joinRoom({
        transport,
        code: roomCode,
        name,
        selfId: rememberedGuest("awards", roomCode),
        rules: awardsRules,
      });
      code = roomCode;
      seat = next;
      next.listen(draw);
      error = "";
    } catch (caught) {
      error = caught instanceof Error ? caught.message : "The room broker didn't answer.";
    } finally {
      busy = false;
      draw();
    }
  }

  async function send(current: Seat, intent: AwardsIntent): Promise<void> {
    const result = current.role === "host" ? current.act(intent) : await current.act(intent);
    error = result.ok ? "" : result.reason;
    draw();
  }

  function leave(): void {
    seat?.close();
    seat = null;
    options.onExit();
  }
}

function mast(): HTMLElement {
  return el("header", { className: "mast" }, [
    hollyMark(),
    el("h1", {}, [document.createTextNode("Most likely"), el("span", { text: "to" })]),
    el("p", { className: "lede", text: "Each phone votes. The host's phone keeps the count." }),
    el("p", { className: "countdown", text: christmasCountdown(new Date()) }),
  ]);
}

function pickPrompts(count: number): string[] {
  const ids = AWARD_BANK.map((prompt) => prompt.id);
  for (let i = ids.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const current = ids[i]!;
    ids[i] = ids[j]!;
    ids[j] = current;
  }
  return ids.slice(0, count);
}
