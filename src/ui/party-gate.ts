import { isGuestId, makeGuestId, type GuestId } from "../room/ids";
import type { PeerInfo } from "../room/transport";
import { el } from "./dom";
import { mountSiteNav } from "./site-nav";

export function partyPage(nodes: Node[]): HTMLElement {
  const shell = el("main", { className: "shell party" }, nodes);
  mountSiteNav(shell);
  return shell;
}

export function partyJoinUrl(code: string): string {
  const url = new URL(window.location.href);
  url.search = "";
  url.hash = "";
  url.searchParams.set("room", code);
  return url.toString();
}

export function rememberedGuest(game: string, code: string): GuestId {
  const key = `secret-santa.party.${game}.${code}`;
  const existing = sessionStorage.getItem(key);
  if (existing && isGuestId(existing)) return existing;
  const id = makeGuestId();
  sessionStorage.setItem(key, id);
  return id;
}

export function partyGate(options: {
  header: HTMLElement;
  error: string;
  name: string;
  code: string;
  busy: boolean;
  onName: (value: string) => void;
  onCode: (value: string) => void;
  onHost: () => void;
  onJoin: () => void;
  onBack: () => void;
}): HTMLElement {
  const name = el("input", {
    attrs: { id: "party-name", name: "party-name", type: "text", maxlength: "40", autocomplete: "name", placeholder: "Name" },
  });
  name.value = options.name;
  name.addEventListener("input", () => options.onName(name.value));
  const code = el("input", {
    attrs: { id: "party-code", name: "party-code", type: "text", maxlength: "4", autocapitalize: "characters", placeholder: "Code" },
  });
  code.value = options.code;
  code.addEventListener("input", () => options.onCode(code.value));
  const host = el("button", { className: "primary", text: "Host a room", attrs: { type: "button" } });
  const join = el("button", { className: "primary", text: "Join room", attrs: { type: "button" } });
  host.disabled = options.busy;
  join.disabled = options.busy;
  host.addEventListener("click", options.onHost);
  join.addEventListener("click", options.onJoin);
  return partyPage([
    options.header,
    alert(options.error),
    el("div", { className: "field" }, [el("label", { text: "Your name", attrs: { for: "party-name" } }), name]),
    el("div", { className: "field" }, [el("label", { text: "Room code", attrs: { for: "party-code" } }), code]),
    host,
    join,
    backButton(options.onBack),
  ]);
}

export function partyFrame(options: {
  header: HTMLElement;
  code: string;
  peers: readonly PeerInfo[];
  notice: string;
  error: string;
  onBack: () => void;
  body: Node[];
}): HTMLElement {
  const link = el("input", { attrs: { id: "join-link", type: "text", readonly: "true", "data-testid": "join-link" } });
  link.value = partyJoinUrl(options.code);
  const copy = el("button", { className: "ghost", text: "Copy link", attrs: { type: "button" } });
  copy.addEventListener("click", () => {
    const clipboard = navigator.clipboard;
    if (!clipboard) return;
    void clipboard.writeText(link.value).catch(() => undefined);
  });
  const people = el("ul", { className: "rows", attrs: { "data-testid": "peers" } });
  for (const peer of options.peers) {
    const label = peer.connected ? peer.name : `${peer.name} (reconnecting)`;
    people.append(el("li", {}, [el("span", { text: label, attrs: { "data-peer": peer.id } })]));
  }
  return partyPage([
    options.header,
    el("p", { className: "quiet", text: "Room code" }),
    el("p", { className: "room-code", text: options.code, attrs: { "data-testid": "room-code" } }),
    el("div", { className: "inline" }, [link, copy]),
    el("h2", { text: "In this room" }),
    people,
    alert(options.notice || options.error),
    ...options.body,
    backButton(options.onBack),
  ]);
}

function backButton(onBack: () => void): HTMLButtonElement {
  const button = el("button", { className: "ghost", text: "Stay on one phone", attrs: { type: "button" } });
  button.addEventListener("click", onBack);
  return button;
}

function alert(text: string): HTMLParagraphElement {
  const node = el("p", { className: "alert", text, attrs: { role: "alert" } });
  node.hidden = text.length === 0;
  return node;
}
