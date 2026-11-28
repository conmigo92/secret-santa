import { christmasCountdown } from "../domain/calendar";
import {
  BINGO_CENTER,
  BINGO_PROMPT_MAX,
  bingoLayout,
  bingoLines,
  cardFromToken,
  cardUrl,
  dealCard,
  editSquare,
  encodeCard,
  encodeLayout,
  freshMarks,
  hasBingo,
  newSeed,
  parsePrompts,
  poolForCard,
  promptBank,
  swapSquare,
  toggleMark,
  type BingoCard,
} from "../domain/bingo";
import { el, hollyMark } from "./dom";
import { mountSiteNav } from "./site-nav";

const HOST_KEY = "secret-santa.bingo.host";

type HostState = {
  tokens: string[];
  prompts: string;
  onlyCustom: boolean;
};

export function mountBingo(root: HTMLElement): void {
  const token = readToken();
  if (!token) {
    mountHost(root);
    return;
  }
  const card = cardFromToken(token);
  if (!card) {
    mountBroken(root);
    return;
  }
  mountCard(root, card);
}

function mountHost(root: HTMLElement): void {
  let state = loadHost();
  draw();

  function draw(): void {
    const prompts = el("textarea", {
      className: "bingo-prompts",
      attrs: {
        rows: "6",
        spellcheck: "true",
        placeholder: "Your prompts, one per line",
        "aria-label": "Your prompts, one per line",
      },
    });
    prompts.value = state.prompts;
    const only = el("input", { attrs: { type: "checkbox" } });
    only.checked = state.onlyCustom;
    const hint = el("p", { className: "quiet bingo-hint", text: hostHint(state) });
    const make = el("button", { className: "primary draw", text: "New card", attrs: { type: "button" } });
    syncMake();

    prompts.addEventListener("input", () => {
      state = { ...state, prompts: prompts.value };
      saveHost(state);
      hint.textContent = hostHint(state);
      syncMake();
    });
    only.addEventListener("change", () => {
      state = { ...state, onlyCustom: only.checked };
      saveHost(state);
      hint.textContent = hostHint(state);
      syncMake();
    });
    make.addEventListener("click", () => {
      const bank = promptBank(parsePrompts(state.prompts), state.onlyCustom);
      if (!bank) return;
      const card = dealCard(newSeed(), bank);
      const token = card ? encodeLayout(card) : null;
      if (!token) return;
      state = { ...state, tokens: [...state.tokens, token] };
      saveHost(state);
      draw();
    });

    const list = el("ul", { className: "rows links" });
    for (const token of state.tokens) {
      const card = cardFromToken(token);
      if (!card) continue;
      const url = cardUrl(token, location.origin, import.meta.env.BASE_URL);
      const name = `Card ${card.seed.slice(0, 4)}`;
      const input = el("input", {
        attrs: { type: "text", readonly: "true", value: url, "aria-label": `Link for ${name}` },
      });
      const status = el("p", { className: "status", attrs: { "aria-live": "polite" } });
      const copy = el("button", { className: "ghost", text: "Copy", attrs: { type: "button" } });
      copy.addEventListener("click", () => {
        void navigator.clipboard.writeText(url).then(
          () => {
            status.textContent = "Copied";
            window.setTimeout(() => {
              status.textContent = "";
            }, 1600);
          },
          () => {
            input.focus();
            input.select();
            status.textContent = "Select the link and copy it.";
          },
        );
      });
      const open = el("a", { className: "primary", text: "Open", attrs: { href: url } });
      list.append(el("li", {}, [el("span", { className: "who", text: name }), input, copy, open, status]));
    }

    const shell = el("main", { className: "shell party" }, [
      header("Make a card for each player. The link is the card."),
      prompts,
      el("label", { className: "bingo-only" }, [only, document.createTextNode("Use only these prompts")]),
      hint,
      make,
      state.tokens.length === 0 ? el("p", { className: "quiet", text: "No cards yet." }) : list,
    ]);
    mountSiteNav(shell);
    root.replaceChildren(shell);

    function syncMake(): void {
      make.disabled = promptBank(parsePrompts(state.prompts), state.onlyCustom) === null;
    }
  }
}

function mountCard(root: HTMLElement, card: BingoCard): void {
  let squares = loadSquares(card.seed, card.squares);
  let marked = loadMarks(card.seed);
  let editing = false;
  let picked: number | null = null;
  let draft = "";
  let note = "";
  draw();

  function draw(): void {
    const host = loadHost();
    const bank = poolForCard(host.prompts, host.onlyCustom, squares);
    const wins = new Set(bingoLines(marked).flat());
    const grid = el("div", { className: "bingo-grid" });
    squares.forEach((square, index) => {
      const button = el("button", {
        className: cellClass(Boolean(marked[index]), wins.has(index), picked === index),
        text: square,
        attrs: { type: "button" },
      });
      if (!editing) button.setAttribute("aria-pressed", marked[index] ? "true" : "false");
      if (index === BINGO_CENTER) button.disabled = true;
      button.addEventListener("click", () => onSquare(index));
      grid.append(button);
    });

    const tools = el("div", { className: "bingo-tools no-print" });
    if (!editing) {
      tools.append(
        action("Edit card", "ghost", () => {
          editing = true;
          picked = null;
          note = "";
          draw();
        }),
        printButton(),
      );
    } else {
      const field = el("input", {
        attrs: {
          type: "text",
          maxlength: String(BINGO_PROMPT_MAX),
          placeholder: "New line",
          "aria-label": "Square text",
        },
      });
      field.value = draft;
      field.disabled = picked === null;
      field.addEventListener("input", () => {
        draft = field.value;
      });
      const save = action("Save", "primary", () => {
        if (picked === null) return;
        draft = field.value;
        const next = editSquare(squares, picked, draft);
        if (!next) {
          note = "Use a short new line that is not already on the card.";
          draw();
          return;
        }
        squares = next;
        note = "";
        saveSquares(card.seed, squares);
        draw();
      });
      const swap = action("Swap", "ghost", () => {
        if (picked === null) return;
        const pick = crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
        const next = swapSquare(squares, picked, bank, pick);
        if (!next) {
          note = "No other prompt is left.";
          draw();
          return;
        }
        squares = next;
        marked = marked.map((value, index) => (index === BINGO_CENTER ? true : index === picked ? false : value));
        draft = squares[picked] ?? "";
        note = "";
        saveSquares(card.seed, squares);
        saveMarks(card.seed, marked);
        draw();
      });
      save.disabled = picked === null;
      swap.disabled = picked === null || swapSquare(squares, picked, bank, 0) === null;
      tools.append(
        field,
        save,
        swap,
        action("Reshuffle", "ghost", reshuffle),
        action("Done", "ghost", () => {
          editing = false;
          picked = null;
          note = "";
          draw();
        }),
      );
      if (note) tools.append(el("p", { className: "quiet", text: note }));
    }

    const shell = el("main", { className: "shell party" }, [
      header(editing ? "Tap a square, then save the new line." : "Tap a square when it happens."),
      hasBingo(marked) ? el("p", { className: "bingo-call", text: "Bingo" }) : el("p", { className: "quiet", text: "Five in a row." }),
      grid,
      tools,
    ]);
    mountSiteNav(shell);
    root.replaceChildren(shell);
    if (editing && picked !== null) {
      const active = shell.querySelector(".bingo-tools input");
      if (active instanceof HTMLInputElement) active.focus();
    }
  }

  function onSquare(index: number): void {
    if (editing) {
      if (index === BINGO_CENTER) return;
      picked = index;
      draft = squares[index] ?? "";
      note = "";
      draw();
      return;
    }
    const next = toggleMark(marked, index);
    if (!next) return;
    marked = next;
    saveMarks(card.seed, marked);
    draw();
  }

  function reshuffle(): void {
    const host = loadHost();
    const next = dealCard(card.seed, poolForCard(host.prompts, host.onlyCustom, squares), newSeed());
    if (!next) return;
    squares = [...next.squares];
    marked = freshMarks();
    picked = null;
    draft = "";
    note = "";
    saveSquares(card.seed, squares);
    saveMarks(card.seed, marked);
    draw();
  }
}

function mountBroken(root: HTMLElement): void {
  const shell = el("main", { className: "shell party" }, [
    header("This card link doesn't open."),
    el("a", { className: "primary", text: "Make a card", attrs: { href: import.meta.env.BASE_URL + "bingo/" } }),
  ]);
  mountSiteNav(shell);
  root.replaceChildren(shell);
}

function header(lede: string): HTMLElement {
  return el("header", { className: "mast" }, [
    hollyMark(),
    el("h1", {}, [document.createTextNode("Holiday"), el("span", { text: "Bingo" })]),
    el("p", { className: "lede", text: lede }),
    el("p", { className: "countdown", text: christmasCountdown(new Date()) }),
  ]);
}

function action(label: string, className: string, onClick: () => void): HTMLButtonElement {
  const button = el("button", { className, text: label, attrs: { type: "button" } });
  button.addEventListener("click", onClick);
  return button;
}

function printButton(): HTMLButtonElement {
  return action("Print this card", "ghost", () => window.print());
}

function cellClass(marked: boolean, winning: boolean, picked: boolean): string {
  return [marked ? "marked" : "", winning ? "on-line" : "", picked ? "picked" : ""].filter(Boolean).join(" ");
}

function hostHint(state: HostState): string {
  const ready = parsePrompts(state.prompts);
  const written = state.prompts.split(/\r?\n/u).filter((line) => line.trim().length > 0).length;
  if (state.onlyCustom && ready.length < 24) return `${ready.length} usable lines. A card needs 24.`;
  if (ready.length === 0) return "One prompt per line.";
  if (written !== ready.length) return `${ready.length} lines will be used. Keep each one short and unique.`;
  if (state.onlyCustom) return `${ready.length} lines. New cards use only these.`;
  return `${ready.length} lines join the party list.`;
}

function readToken(): string {
  if (location.hash.length <= 1) return "";
  try {
    return decodeURIComponent(location.hash.slice(1));
  } catch {
    return location.hash.slice(1);
  }
}

function loadHost(): HostState {
  const empty: HostState = { tokens: [], prompts: "", onlyCustom: false };
  try {
    const raw = localStorage.getItem(HOST_KEY);
    if (!raw) return empty;
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) return { ...empty, tokens: seedsToTokens(parsed) };
    if (!isRecord(parsed)) return empty;
    return {
      tokens: Array.isArray(parsed.tokens) ? knownTokens(parsed.tokens) : [],
      prompts: typeof parsed.prompts === "string" ? parsed.prompts : "",
      onlyCustom: parsed.onlyCustom === true,
    };
  } catch {
    return empty;
  }
}

function saveHost(state: HostState): void {
  localStorage.setItem(HOST_KEY, JSON.stringify(state));
}

function seedsToTokens(items: readonly unknown[]): string[] {
  const tokens: string[] = [];
  for (const item of items) {
    if (typeof item !== "string") continue;
    const token = encodeCard(item);
    if (token) tokens.push(token);
  }
  return tokens;
}

function knownTokens(items: readonly unknown[]): string[] {
  const tokens: string[] = [];
  for (const item of items) {
    if (typeof item !== "string") continue;
    if (cardFromToken(item)) tokens.push(item);
  }
  return tokens;
}

function loadSquares(seed: string, fallback: readonly string[]): string[] {
  try {
    const raw = localStorage.getItem(layoutKey(seed));
    if (!raw) return [...fallback];
    const parsed: unknown = JSON.parse(raw);
    return bingoLayout(parsed) ?? [...fallback];
  } catch {
    return [...fallback];
  }
}

function saveSquares(seed: string, squares: readonly string[]): void {
  localStorage.setItem(layoutKey(seed), JSON.stringify(squares));
}

function loadMarks(seed: string): boolean[] {
  const blank = freshMarks();
  try {
    const raw = localStorage.getItem(markKey(seed));
    if (!raw) return blank;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length !== 25 || parsed.some((item) => typeof item !== "boolean")) return blank;
    const marks = parsed.filter((item): item is boolean => typeof item === "boolean");
    marks[BINGO_CENTER] = true;
    return marks;
  } catch {
    return blank;
  }
}

function saveMarks(seed: string, marked: readonly boolean[]): void {
  localStorage.setItem(markKey(seed), JSON.stringify(marked));
}

function layoutKey(seed: string): string {
  return `secret-santa.bingo.layout.${seed}`;
}

function markKey(seed: string): string {
  return `secret-santa.bingo.marks.${seed}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
