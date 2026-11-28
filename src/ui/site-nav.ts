import { el } from "./dom";
import type { GameLink } from "./game-link";
import { gameLinks } from "./game-catalog";
import "./site-nav.css";

const DRAWER_ID = "site-drawer";

export interface NavLink {
  href: string;
  label: string;
}

export function pageFromPath(pathname: string, baseUrl: string): string {
  const base = baseUrl.replace(/\/$/, "");
  let path = pathname;
  if (path.startsWith(base)) path = path.slice(base.length);
  path = path.replace(/^\//, "").replace(/index\.html$/, "");
  if (path.endsWith("/")) path = path.slice(0, -1);
  return path === "" ? "" : `${path}/`;
}

export function navLinks(games: readonly Pick<GameLink, "href" | "label">[], homeLabel: string): NavLink[] {
  return [{ href: "", label: homeLabel }, ...games.map((game) => ({ href: game.href, label: game.label }))];
}

export function mountSiteNav(parent: HTMLElement): void {
  const base = import.meta.env.BASE_URL;
  const page = pageFromPath(location.pathname, base);
  const toggle = el(
    "button",
    {
      className: "site-nav site-nav-toggle",
      attrs: {
        type: "button",
        "aria-expanded": "false",
        "aria-controls": DRAWER_ID,
        "aria-label": "Menu",
      },
    },
    [el("span", { attrs: { "aria-hidden": "true" } })],
  );
  const close = el("button", {
    className: "site-drawer-close",
    text: "Close",
    attrs: { type: "button" },
  });
  const menu = el("nav", { attrs: { "aria-label": "Games" } });
  for (const link of navLinks(gameLinks(), "Home")) {
    const anchor = el("a", { text: link.label, attrs: { href: `${base}${link.href}` } });
    if (link.href === page) anchor.setAttribute("aria-current", "page");
    menu.append(anchor);
  }
  const drawer = el(
    "dialog",
    { className: "site-nav site-drawer", attrs: { id: DRAWER_ID, "aria-label": "Games" } },
    [close, menu],
  );

  toggle.addEventListener("click", () => {
    toggle.setAttribute("aria-expanded", "true");
    drawer.showModal();
    close.focus();
  });
  close.addEventListener("click", () => drawer.close());
  drawer.addEventListener("click", (event) => {
    if (event.target === drawer || event.target instanceof HTMLAnchorElement) drawer.close();
  });
  drawer.addEventListener("close", () => {
    toggle.setAttribute("aria-expanded", "false");
    toggle.focus();
  });

  parent.prepend(toggle, drawer);
}
