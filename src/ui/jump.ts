import { el } from "./dom";

/*
 * Where the page is one long column, as on a phone, buttons at the bottom lead to its parts. Each part is found again
 * where it was left, so that somebody who changes a setting can look at the figure and go straight back to it.
 */

const PARTS: [name: string, selector: string, icon: string][] = [
  ["Figure", ".view", "figure"],
  ["Tools", ".desk", "tools"],
  // on a tablet, what can be added stands beside the figure, and only the lists are below it
  ["Traces", ".traces, .lists", "traces"],
  ["Save", "#save", "save"],
  ["Settings", ".settings > #styling, .settings > .set", "sliders"],
];
/** A part counts as the one on screen once it is this close to the top. */
const NEAR = 80;
/** Room left above a part, in px, so that it doesn't touch the edge. */
const ROOM = 10;

export function createJump(nav: HTMLElement): { shown(on: boolean): void } {
  const top = document.querySelector<HTMLElement>(".top")!;
  /** What stays over the page at the top, if anything. */
  const cover = () => (getComputedStyle(top).position === "sticky" ? top.offsetHeight : 0);
  /** The part itself, or the first piece of it that is there, and how far down the page it starts. */
  const placeOf = (selector: string): { part: HTMLElement; y: number } | null => {
    const part = [...document.querySelectorAll<HTMLElement>(selector)].find((e) => e.offsetHeight > 0);
    return part ? { part, y: part.getBoundingClientRect().top + scrollY - cover() - ROOM } : null;
  };
  /** How far below its start each part was left. */
  const left = new Map<string, number>();
  /** Where a jump ended. A short part at the end of the page can't come up to the top, but it is what was asked for. */
  let landed: { name: string; y: number } | null = null;

  function now(): string {
    if (landed && Math.abs(landed.y - scrollY) < 2) return landed.name;
    landed = null;
    let [found, best] = [PARTS[0][0], -Infinity];
    for (const [name, selector] of PARTS) {
      const y = placeOf(selector)?.y;
      if (y !== undefined && y <= scrollY + NEAR && y > best) [found, best] = [name, y];
    }
    return found;
  }
  function mark(): void {
    if (!nav.offsetHeight) return;
    const here = now();
    for (const b of nav.children) {
      if (b.textContent === here) b.setAttribute("aria-current", "true");
      else b.removeAttribute("aria-current");
    }
  }
  function go(name: string, selector: string): void {
    const from = now();
    const was = placeOf(PARTS.find(([n]) => n === from)![1]);
    if (was) left.set(from, Math.max(0, scrollY - was.y));
    const to = placeOf(selector);
    if (!to) return;
    // a second press leads to the start
    scrollTo(0, to.y + (from === name ? 0 : (left.get(name) ?? 0)));
    landed = { name, y: scrollY };
    // the keyboard, and what reads the page aloud, go on from there
    to.part.tabIndex = -1;
    to.part.focus({ preventScroll: true });
    mark();
  }

  nav.replaceChildren(...PARTS.map(([name, selector, icon]) => {
    const b = el("button", { type: "button", onclick: () => go(name, selector) }, name);
    b.dataset.icon = icon;
    return b;
  }));
  /** In a low window this bar would cover the axis of the first figure, so the page goes as far down as "Figure" leads. */
  function firstLook(): void {
    const figure = document.querySelector("#figure svg");
    const to = placeOf(PARTS[0][1]);
    if (figure && to && nav.offsetHeight && scrollY < 2 && figure.getBoundingClientRect().bottom > nav.getBoundingClientRect().top) scrollTo(0, to.y);
  }
  let waiting = false;
  const later = () => {
    if (waiting) return;
    waiting = true;
    requestAnimationFrame(() => {
      waiting = false;
      mark();
    });
  };
  addEventListener("scroll", later, { passive: true });
  addEventListener("resize", later);
  return {
    shown(on) {
      if (nav.hidden === !on) return;
      nav.hidden = !on;
      left.clear();
      // the figure is drawn after this, in the same turn
      if (on) requestAnimationFrame(() => requestAnimationFrame(firstLook));
      later();
    },
  };
}
