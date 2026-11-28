import {
  act,
  AWARD_SETTINGS,
  parseAwards,
  promptText,
  startAwards,
  titles,
  type AwardsAction,
  type AwardsGame,
} from "../domain/awards";
import { christmasCountdown } from "../domain/calendar";
import { normalizeName } from "../domain/participants";
import { el, hollyMark } from "./dom";
import { mountAwardsParty } from "./awards-party";
import { mountSiteNav } from "./site-nav";

const KEY = "secret-santa.awards";

export function mountAwards(root: HTMLElement): void {
  const partyCode = new URLSearchParams(window.location.search).get("room");
  if (partyCode !== null) {
    mountAwardsParty(root, {
      initialCode: partyCode,
      onExit() {
        const url = new URL(window.location.href);
        url.searchParams.delete("room");
        window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
        mountAwards(root);
      },
    });
    return;
  }
  let game = load();
  let names: string[] = [];
  let nameDraft = "";
  let countDraft = String(AWARD_SETTINGS.count.default);
  let error = "";

  draw();

  function draw(): void {
    if (game) drawPlay(game);
    else drawSetup();
  }

  function drawSetup(): void {
    const nameInput = el("input", {
      attrs: { id: "person-name", name: "person-name", type: "text", maxlength: "40", autocomplete: "name", placeholder: "Name" },
    });
    nameInput.value = nameDraft;
    nameInput.addEventListener("input", () => {
      nameDraft = nameInput.value;
    });
    const list = el("ul", { className: "rows" });
    for (const [index, name] of names.entries()) {
      const remove = el("button", { className: "ghost", text: "Remove", attrs: { type: "button" } });
      remove.addEventListener("click", () => {
        names = names.filter((_, item) => item !== index);
        error = "";
        draw();
      });
      list.append(el("li", {}, [el("span", { text: name }), remove]));
    }
    const form = el("form", { className: "stack" }, [
      el("label", { className: "heading", text: "People", attrs: { for: "person-name" } }),
      el("div", { className: "inline" }, [
        nameInput,
        el("button", { className: "primary", text: "Add", attrs: { type: "submit" } }),
      ]),
      message(error),
      list,
    ]);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const name = normalizeName(nameInput.value);
      if (!name) {
        error = "Enter a name.";
        draw();
        return;
      }
      if ([...name].length > AWARD_SETTINGS.nameMax) {
        error = "Use a shorter name (40 characters or fewer).";
        draw();
        return;
      }
      if (names.some((existing) => existing.localeCompare(name, undefined, { sensitivity: "accent" }) === 0)) {
        error = "That name is already on the list.";
        draw();
        return;
      }
      names = [...names, name];
      nameDraft = "";
      error = "";
      draw();
    });
    const count = el("input", {
      attrs: { id: "count", name: "count", type: "number", min: "1", max: "12", step: "1", inputmode: "numeric" },
    });
    count.value = countDraft;
    count.addEventListener("input", () => {
      countDraft = count.value;
    });
    const party = el("button", { className: "ghost draw", text: "Play on everyone's phone", attrs: { type: "button" } });
    party.addEventListener("click", () => {
      mountAwardsParty(root, { initialCode: "", onExit: () => mountAwards(root) });
    });
    const start = el("button", { className: "primary draw", text: "Start awards", attrs: { type: "button" } });
    start.addEventListener("click", () => {
      if (!/^\d+$/.test(countDraft.trim())) {
        error = "Set the award count from 1 to 12.";
        draw();
        return;
      }
      const started = startAwards(names, Number(countDraft), Math.random);
      if (!started.ok) {
        error = started.reason;
        draw();
        return;
      }
      error = "";
      game = started.game;
      store(game);
      draw();
    });
    const shell = el("main", { className: "shell party" }, [
      header(),
      form,
      el("div", { className: "field" }, [el("label", { text: "Awards", attrs: { for: "count" } }), count]),
      start,
      party,
    ]);
    mountSiteNav(shell);
    root.replaceChildren(shell);
  }

  function drawPlay(current: AwardsGame): void {
    const body: HTMLElement[] = [header(resetButton()), message(error)];
    if (current.phase.kind === "results") body.push(board(current));
    else body.push(turn(current));
    const shell = el("main", { className: "shell party" }, body);
    mountSiteNav(shell);
    root.replaceChildren(shell);
  }

  function turn(current: AwardsGame): HTMLElement {
    const phase = current.phase;
    if (phase.kind === "results" || phase.kind === "party") {
      return el("p", { className: "quiet", text: "This round is on everyone's phone." });
    }
    const name = current.people[phase.voterIndex]?.name ?? "";
    const text = promptText(current.prompts[phase.promptIndex] ?? "");
    const block = el("div", { className: "stack" }, [
      el("p", { className: "quiet", text: `Award ${phase.promptIndex + 1} of ${current.prompts.length}` }),
      el("h2", { text: `Most likely to ${text}` }),
    ]);
    if (phase.kind === "cover") {
      const ready = el("button", { className: "primary", text: `I'm ${name}`, attrs: { type: "button" } });
      ready.addEventListener("click", () => apply({ kind: "ready" }));
      block.append(el("p", { className: "quiet", text: `Pass the phone to ${name}.` }), ready);
      return block;
    }
    const voterId = current.people[phase.voterIndex]?.id;
    const picks = el("div", { className: "point-row" });
    for (const person of current.people) {
      if (person.id === voterId) continue;
      const button = el("button", { className: "primary", text: person.name, attrs: { type: "button" } });
      button.addEventListener("click", () => apply({ kind: "vote", choiceId: person.id }));
      picks.append(button);
    }
    block.append(el("p", { className: "quiet", text: `${name}, pick someone else.` }), picks);
    return block;
  }

  function board(current: AwardsGame): HTMLElement {
    const rows = titles(current) ?? [];
    const list = el("div", { className: "stack" });
    for (const row of rows) {
      const lines = row.titles.length === 0 ? [el("p", { className: "quiet", text: "None this round." })] : row.titles.map((title) => el("p", { className: "winner", text: `Most likely to ${title}` }));
      list.append(el("section", {}, [el("h2", { text: row.name }), ...lines]));
    }
    return list;
  }

  function resetButton(): HTMLButtonElement {
    const button = el("button", {
      className: "ghost",
      text: "New awards",
      attrs: { type: "button" },
    });
    button.addEventListener("click", () => {
      if (!window.confirm("Start new awards? This erases the votes on this phone.")) return;
      localStorage.removeItem(KEY);
      game = null;
      names = [];
      error = "";
      draw();
    });
    return button;
  }

  function apply(action: AwardsAction): void {
    if (!game) return;
    const result = act(game, action);
    if (!result.ok) {
      error = result.reason;
      draw();
      return;
    }
    error = "";
    game = result.game;
    store(game);
    draw();
  }
}

function header(extra?: HTMLElement): HTMLElement {
  const nodes: Node[] = [
    hollyMark(),
    el("h1", {}, [document.createTextNode("Most likely"), el("span", { text: "to" })]),
    el("p", { className: "lede", text: "Pass the phone. Each vote is one tap. The titles wait until the end." }),
    el("p", { className: "countdown", text: christmasCountdown(new Date()) }),
  ];
  if (extra) nodes.push(extra);
  return el("header", { className: "mast" }, nodes);
}

function message(text: string): HTMLParagraphElement {
  const node = el("p", { className: "alert", text, attrs: { role: "alert" } });
  node.hidden = text.length === 0;
  return node;
}

function load(): AwardsGame | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const game = parseAwards(JSON.parse(raw));
    if (!game) localStorage.removeItem(KEY);
    return game;
  } catch {
    localStorage.removeItem(KEY);
    return null;
  }
}

function store(game: AwardsGame): void {
  localStorage.setItem(KEY, JSON.stringify(game));
}
