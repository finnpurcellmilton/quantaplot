import { el } from "./dom";

/*
 * On a laptop there is room for one column beside the figure, so the tools, the settings and saving take turns in it, and
 * the figure stays in view. A wide window shows all of them, and a narrow one has them below each other.
 */

type Side = "tools" | "settings" | "save";
const SIDES: [side: Side, name: string, title: string, icon: string][] = [
  ["tools", "Tools", "Prepare the data and measure", "tools"],
  ["settings", "Settings", "Axes, colours, size and text of the figure", "sliders"],
  ["save", "Save", "Save or copy the figure, and get its caption and methods text", "save"],
];

export interface Sides {
  /** Turn to the side that this part of the page is on. */
  bring(part: HTMLElement): void;
}

export function createSides(nav: HTMLElement, page: HTMLElement): Sides {
  let chosen: Side = "tools";
  /** How far down each side was left. */
  const left = new Map<Side, number>();
  const now = () => page.dataset.side as Side;
  const settings = page.querySelector<HTMLElement>(".settings")!;
  /** What moves when a side is scrolled: in half a window the side by itself, and else the page. */
  const scroller = () => [settings, page.querySelector<HTMLElement>(".desk")!].find((e) => e.offsetHeight && getComputedStyle(e).overflowY === "auto") ?? document.scrollingElement!;
  const tools = [...page.querySelectorAll<HTMLElement>(".desk > :not(#writeup)")];

  const buttons = SIDES.map(([side, name, title, icon]) => {
    const b = el("button", { type: "button", title, onclick: () => turn(side) }, name);
    b.dataset.icon = icon;
    return b;
  });
  nav.replaceChildren(...buttons);

  function update(): void {
    nav.hidden = settings.hidden;
    // a figure of several panels, and some kinds of data, have nothing to prepare or to measure
    const some = tools.some((e) => !e.hidden && !(page.matches(".whole") && e.matches("#prepare, .measure")));
    buttons[0].hidden = !some;
    page.dataset.side = chosen === "tools" && !some ? "settings" : chosen;
    SIDES.forEach(([side], i) => (side === now() ? buttons[i].setAttribute("aria-current", "true") : buttons[i].removeAttribute("aria-current")));
  }
  function turn(side: Side): void {
    // without the column, there is nothing to turn
    const seen = nav.offsetHeight > 0;
    if (seen) left.set(now(), scroller().scrollTop);
    const other = side !== now();
    chosen = side;
    update();
    // a second press leads to its start
    if (seen) scroller().scrollTo(0, other ? (left.get(side) ?? 0) : 0);
  }
  const watch = new MutationObserver(update);
  for (const e of [settings, ...tools]) watch.observe(e, { attributeFilter: ["hidden"] });
  watch.observe(page, { attributeFilter: ["class"] });
  update();
  return {
    bring(part) {
      const side = part.closest("#save, #writeup") ? "save" : part.closest(".settings") ? "settings" : "tools";
      if (side !== now()) turn(side);
    },
  };
}
