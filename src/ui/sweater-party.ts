import { christmasCountdown } from "../domain/calendar";
import { SWEATER_CATEGORIES } from "../domain/sweater";
import { makeGuestId, makeRoomCode, parseRoomCode } from "../room/ids";
import { peerTransport } from "../room/peer";
import { hostRoom, joinRoom, type GuestSeat, type HostSeat } from "../room/session";
import { sweaterRules, type SweaterIntent, type SweaterView } from "../room/sweater";
import { el, hollyMark } from "./dom";
import { partyFrame, partyGate, rememberedGuest } from "./party-gate";

type Seat = HostSeat<SweaterIntent, SweaterView> | GuestSeat<SweaterIntent, SweaterView>;

export function mountSweaterParty(root: HTMLElement, options: { initialCode: string; onExit: () => void }): void {
  const transport = peerTransport();
  let seat: Seat | null = null;
  let error = "";
  let name = "";
  let code = options.initialCode.trim().toUpperCase();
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
    if (view.kind === "lobby") {
      if (current.role !== "host") return [el("p", { className: "quiet", text: "Waiting for the host to start." })];
      const start = el("button", { className: "primary", text: "Start voting", attrs: { type: "button" } });
      start.addEventListener("click", () => void send(current, { kind: "start" }));
      return [el("p", { className: "quiet", text: "Start when everyone in a sweater is here." }), start];
    }
    if (view.phase === "reveal") return [winners(view)];
    const nodes: Node[] = [el("p", { className: "quiet", text: votedLine(view) })];
    if (view.phase === "sealed") {
      nodes.push(el("h2", { text: "Votes are in" }));
      if (current.role === "host") {
        const reveal = el("button", { className: "primary", text: "Reveal winners", attrs: { type: "button" } });
        reveal.addEventListener("click", () => void send(current, { kind: "reveal" }));
        nodes.push(reveal);
      } else {
        nodes.push(el("p", { className: "quiet", text: "Waiting for the host to reveal." }));
      }
      return nodes;
    }
    if (view.votedIds.includes(current.selfId)) {
      nodes.push(el("h2", { text: "Your vote is locked" }));
      nodes.push(el("p", { className: "quiet", text: "Nobody sees the picks until the host reveals." }));
      return nodes;
    }
    nodes.push(ballot(current, view));
    return nodes;
  }

  function ballot(current: Seat, view: Extract<SweaterView, { kind: "play" }>): HTMLElement {
    const choices = view.contestants.filter((person) => person.id !== current.selfId);
    const selects = new Map<string, HTMLSelectElement>();
    const fields: HTMLElement[] = [];
    for (const category of SWEATER_CATEGORIES) {
      const select = el("select", { attrs: { id: `pick-${category.id}` } });
      select.append(el("option", { text: "Choose", attrs: { value: "" } }));
      for (const person of choices) {
        select.append(el("option", { text: person.name, attrs: { value: person.id } }));
      }
      selects.set(category.id, select);
      fields.push(el("div", { className: "field" }, [el("label", { text: category.title, attrs: { for: `pick-${category.id}` } }), select]));
    }
    const form = el("form", { className: "stack" }, [
      el("h2", { text: "Your vote" }),
      el("p", { className: "quiet", text: "You can't vote for yourself. Nobody sees this until the reveal." }),
      ...fields,
      el("button", { className: "primary", text: "Lock vote", attrs: { type: "submit" } }),
    ]);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const picks = {
        ugliest: selects.get("ugliest")?.value ?? "",
        creative: selects.get("creative")?.value ?? "",
        festive: selects.get("festive")?.value ?? "",
      };
      if (!picks.ugliest || !picks.creative || !picks.festive) {
        error = "Pick someone in every category.";
        draw();
        return;
      }
      void send(current, { kind: "cast", picks });
    });
    return form;
  }

  function winners(view: Extract<SweaterView, { kind: "play" }>): HTMLElement {
    const list = el("div", { className: "stack", attrs: { "data-testid": "winners" } });
    for (const row of view.winners) {
      list.append(
        el("section", {}, [
          el("h2", { text: row.title }),
          el("p", { className: "winner", text: row.names.join(", ") }),
        ]),
      );
    }
    return list;
  }

  async function beginHost(): Promise<void> {
    if (busy) return;
    busy = true;
    error = "";
    draw();
    try {
      let hosted: HostSeat<SweaterIntent, SweaterView> | null = null;
      let last = "The room broker didn't answer.";
      for (let attempt = 0; attempt < 3 && !hosted; attempt += 1) {
        const roomCode = makeRoomCode();
        try {
          hosted = await hostRoom({
            transport,
            code: roomCode,
            name,
            selfId: makeGuestId(),
            rules: sweaterRules,
          });
          code = roomCode;
        } catch (caught) {
          last = caught instanceof Error ? caught.message : last;
        }
      }
      if (!hosted) error = last;
      else {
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
        selfId: rememberedGuest("sweater", roomCode),
        rules: sweaterRules,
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

  async function send(current: Seat, intent: SweaterIntent): Promise<void> {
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

function votedLine(view: Extract<SweaterView, { kind: "play" }>): string {
  const names = view.contestants.filter((person) => view.votedIds.includes(person.id)).map((person) => person.name);
  if (names.length === 0) return "Nobody has voted yet.";
  return `Voted: ${names.join(", ")}.`;
}

function mast(): HTMLElement {
  return el("header", { className: "mast" }, [
    hollyMark(),
    el("h1", {}, [document.createTextNode("Ugly"), el("span", { text: "Sweater" })]),
    el("p", { className: "lede", text: "Each phone votes. The picks stay on the host's phone until the reveal." }),
    el("p", { className: "countdown", text: christmasCountdown(new Date()) }),
  ]);
}
