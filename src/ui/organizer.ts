import { christmasCountdown } from "../domain/calendar";
import { drawAssignments } from "../domain/draw";
import { addExclusion, removeExclusion, removeParticipant } from "../domain/exclusions";
import { encodeLink, pageUrl } from "../domain/link";
import { parseParty, type HostParty } from "../domain/party";
import { addParticipant } from "../domain/participants";
import type { Assignment, Exclusion, LinkPayload, Participant } from "../domain/types";
import { el, hollyMark } from "./dom";
import { mountSiteNav } from "./site-nav";

const PARTY_KEY = "secret-santa.host";

export function mountOrganizer(root: HTMLElement): void {
  const saved = loadParty();
  let participants: Participant[] = saved?.participants ?? [];
  let exclusions: Exclusion[] = saved?.exclusions ?? [];
  let assignments: Assignment[] = saved?.assignments ?? [];

  const peopleList = el("ul", { className: "rows" });
  const peopleEmpty = el("p", { className: "quiet", text: "No one yet." });
  const nameError = alert();
  const nameInput = el("input", {
    attrs: {
      id: "person-name",
      name: "person-name",
      type: "text",
      maxlength: "40",
      autocomplete: "name",
      placeholder: "Name",
    },
  });

  const personForm = el("form", { className: "stack" }, [
    el("label", { className: "heading", text: "People", attrs: { for: "person-name" } }),
    el("p", { className: "quiet", text: "Everyone who is exchanging gifts." }),
    el("div", { className: "inline" }, [
      nameInput,
      el("button", { className: "primary", text: "Add", attrs: { type: "submit" } }),
    ]),
    nameError,
    peopleEmpty,
    peopleList,
  ]);

  const selectA = el("select", { attrs: { id: "exclude-a" } });
  const selectB = el("select", { attrs: { id: "exclude-b" } });
  const excludeButton = el("button", {
    className: "primary",
    text: "Exclude",
    attrs: { type: "submit" },
  });
  const exclusionError = alert();
  const pairList = el("ul", { className: "rows" });
  const pairEmpty = el("p", { className: "quiet", text: "No exclusions yet." });

  const excludeForm = el("form", { className: "stack" }, [
    el("h2", { text: "Exclusions" }),
    el("p", {
      className: "quiet",
      text: "Two people who must not draw each other. An exclusion goes both ways.",
    }),
    el("div", { className: "exclude-row" }, [
      field("First person", "exclude-a", selectA),
      field("Second person", "exclude-b", selectB),
      excludeButton,
    ]),
    exclusionError,
    pairEmpty,
    pairList,
  ]);

  const budgetInput = el("input", {
    attrs: { id: "budget", name: "budget", type: "text", autocomplete: "off" },
  });
  budgetInput.value = saved?.budget ?? "";
  const dateInput = el("input", {
    attrs: {
      id: "exchange-date",
      name: "exchange-date",
      type: "text",
      autocomplete: "off",
    },
  });
  dateInput.value = saved?.exchangeDate ?? "";

  const notes = el("div", { className: "stack" }, [
    el("h2", { text: "Note" }),
    el("p", { className: "quiet", text: "Optional. Copied onto every private link." }),
    field("Budget", "budget", budgetInput, "e.g. $25"),
    field("Exchange", "exchange-date", dateInput, "e.g. Christmas Eve, after dinner"),
  ]);

  const drawError = alert();
  const drawButton = el("button", {
    className: "primary draw",
    text: "Draw names",
    attrs: { type: "button" },
  });
  const linkList = el("ul", { className: "rows links" });
  const results = el("section", { className: "stack", attrs: { id: "results" } }, [
    el("h2", { text: "Private links" }),
    el("p", {
      className: "quiet",
      text: "Send each person only their own link. Drawing again makes new links. A link you already sent still shows the old match.",
    }),
    linkList,
  ]);
  results.hidden = true;

  const newParty = el("button", {
    className: "ghost",
    text: "New party",
    attrs: { type: "button" },
  });
  const shell = el("main", { className: "shell" }, [
    el("header", { className: "mast" }, [
      hollyMark(),
      el("h1", {}, [text("Secret"), el("span", { text: "Santa" })]),
      el("p", {
        className: "lede",
        text: "Add the people exchanging gifts, mark anyone who must not draw each other, then draw. Copy each private link to the person it names.",
      }),
      el("p", { className: "countdown", text: christmasCountdown(new Date()) }),
      newParty,
    ]),
    personForm,
    excludeForm,
    notes,
    drawButton,
    drawError,
    results,
  ]);

  mountSiteNav(shell);
  root.replaceChildren(shell);

  personForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const added = addParticipant(participants, nameInput.value);
    if ("error" in added) {
      show(nameError, added.error);
      nameInput.setAttribute("aria-invalid", "true");
      return;
    }
    hide(nameError);
    nameInput.removeAttribute("aria-invalid");
    participants = added.participants;
    nameInput.value = "";
    assignments = [];
    clearResults();
    persist();
    sync();
    nameInput.focus();
  });

  excludeForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const added = addExclusion(participants, exclusions, selectA.value, selectB.value);
    if ("error" in added) {
      show(exclusionError, added.error);
      return;
    }
    hide(exclusionError);
    exclusions = added.exclusions;
    assignments = [];
    clearResults();
    persist();
    sync();
  });

  for (const input of [budgetInput, dateInput]) {
    input.addEventListener("input", () => {
      if (!results.hidden) {
        assignments = [];
        clearResults();
      }
      persist();
    });
  }

  newParty.addEventListener("click", () => {
    if (!hasParty()) return;
    if (!window.confirm("Start a new party? This erases the people and the links on this phone.")) return;
    participants = [];
    exclusions = [];
    assignments = [];
    budgetInput.value = "";
    dateInput.value = "";
    nameInput.value = "";
    hide(nameError);
    hide(exclusionError);
    clearResults();
    localStorage.removeItem(PARTY_KEY);
    sync();
  });

  drawButton.addEventListener("click", () => {
    assignments = [];
    clearResults();
    const drawn = drawAssignments(participants, exclusions);
    if (!drawn.ok) {
      persist();
      show(drawError, drawn.reason);
      return;
    }
    assignments = drawn.assignments;
    showLinks();
    persist();
    results.scrollIntoView({ behavior: "smooth", block: "nearest" });
  });

  if (assignments.length > 0) showLinks();
  sync();

  function sync(): void {
    renderPeople();
    renderPairs();
    renderSelects();
    const ready = participants.length >= 2;
    drawButton.disabled = !ready;
    excludeButton.disabled = !ready;
    selectA.disabled = !ready;
    selectB.disabled = !ready;
    newParty.hidden = !hasParty();
  }

  function hasParty(): boolean {
    return (
      participants.length > 0 ||
      exclusions.length > 0 ||
      budgetInput.value !== "" ||
      dateInput.value !== "" ||
      assignments.length > 0
    );
  }

  function showLinks(): void {
    const receiverByGiver = new Map(assignments.map((assignment) => [assignment.giverId, assignment.receiverId]));
    const budget = budgetInput.value.trim();
    const exchangeDate = dateInput.value.trim();
    linkList.replaceChildren();
    for (const person of participants) {
      const receiver = participants.find((candidate) => candidate.id === receiverByGiver.get(person.id));
      if (!receiver) {
        assignments = [];
        show(drawError, "The draw didn't include everyone. Try again.");
        results.hidden = true;
        linkList.replaceChildren();
        return;
      }
      const payload: LinkPayload = {
        giverName: person.name,
        receiverName: receiver.name,
      };
      if (budget) payload.budget = budget;
      if (exchangeDate) payload.exchangeDate = exchangeDate;
      const url = pageUrl(encodeLink(payload), location.origin, import.meta.env.BASE_URL);
      linkList.append(linkRow(person.name, url));
    }
    hide(drawError);
    results.hidden = false;
  }

  function persist(): void {
    const party: HostParty = {
      participants,
      exclusions,
      budget: budgetInput.value,
      exchangeDate: dateInput.value,
      assignments,
    };
    if (!hasParty()) {
      localStorage.removeItem(PARTY_KEY);
      return;
    }
    localStorage.setItem(PARTY_KEY, JSON.stringify(party));
  }

  function renderPeople(): void {
    peopleEmpty.hidden = participants.length > 0;
    peopleList.replaceChildren(
      ...participants.map((person) => {
        const remove = el("button", {
          className: "ghost",
          text: "Remove",
          attrs: { type: "button" },
        });
        remove.addEventListener("click", () => {
          const next = removeParticipant(participants, exclusions, person.id);
          participants = next.participants;
          exclusions = next.exclusions;
          assignments = [];
          hide(nameError);
          hide(exclusionError);
          clearResults();
          persist();
          sync();
        });
        return el("li", {}, [el("span", { text: person.name }), remove]);
      }),
    );
  }

  function renderPairs(): void {
    pairEmpty.hidden = exclusions.length > 0;
    pairList.replaceChildren(
      ...exclusions.map((exclusion) => {
        const remove = el("button", {
          className: "ghost",
          text: "Remove",
          attrs: { type: "button" },
        });
        remove.addEventListener("click", () => {
          exclusions = removeExclusion(exclusions, exclusion.a, exclusion.b);
          assignments = [];
          hide(exclusionError);
          clearResults();
          persist();
          sync();
        });
        return el("li", {}, [
          el("span", { text: `${labelOf(exclusion.a)} and ${labelOf(exclusion.b)}` }),
          remove,
        ]);
      }),
    );
  }

  function renderSelects(): void {
    const previousA = selectA.value;
    const previousB = selectB.value;
    fillSelect(selectA);
    fillSelect(selectB);
    const ids = participants.map((person) => person.id);
    selectA.value = ids.includes(previousA) ? previousA : (ids[0] ?? "");
    const other = ids.find((id) => id !== selectA.value) ?? ids[0] ?? "";
    selectB.value = ids.includes(previousB) && previousB !== selectA.value ? previousB : other;
  }

  function fillSelect(select: HTMLSelectElement): void {
    select.replaceChildren(
      ...participants.map((person) => {
        const option = document.createElement("option");
        option.value = person.id;
        option.textContent = person.name;
        return option;
      }),
    );
  }

  function labelOf(id: string): string {
    return participants.find((person) => person.id === id)?.name ?? "Removed";
  }

  function clearResults(): void {
    results.hidden = true;
    linkList.replaceChildren();
    hide(drawError);
  }
}

function field(label: string, id: string, control: HTMLElement, example?: string): HTMLDivElement {
  const nodes: HTMLElement[] = [el("label", { text: label, attrs: { for: id } })];
  if (example) {
    nodes.push(el("p", { className: "example", text: example, attrs: { id: `${id}-hint` } }));
    control.setAttribute("aria-describedby", `${id}-hint`);
  }
  nodes.push(control);
  return el("div", { className: "field" }, nodes);
}

function alert(): HTMLParagraphElement {
  const node = el("p", { className: "alert", attrs: { role: "alert" } });
  node.hidden = true;
  return node;
}

function show(node: HTMLElement, message: string): void {
  node.textContent = message;
  node.hidden = false;
}

function hide(node: HTMLElement): void {
  node.hidden = true;
  node.textContent = "";
}

function linkRow(name: string, url: string): HTMLLIElement {
  const input = el("input", {
    attrs: { type: "text", readonly: "", value: url, "aria-label": `Private link for ${name}` },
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
  return el("li", {}, [el("span", { className: "who", text: name }), input, copy, status]);
}

function text(value: string): Text {
  return document.createTextNode(value);
}

function loadParty(): HostParty | null {
  try {
    const raw = localStorage.getItem(PARTY_KEY);
    if (!raw) return null;
    const party = parseParty(JSON.parse(raw));
    if (!party) localStorage.removeItem(PARTY_KEY);
    return party;
  } catch {
    localStorage.removeItem(PARTY_KEY);
    return null;
  }
}
