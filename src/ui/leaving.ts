/*
 * Nearly every change draws a part of the page anew: the list, the form of a tool, a table. Two things would go with the
 * old controls, and are looked after here for the whole page.
 *
 * A box tells that it was changed while the next control is being pressed, or reached with the Tab key. If that control
 * were replaced there and then, the click on it and what is typed next would go nowhere. So a changed box is only heard
 * once the next control has the keyboard, but before that control does anything of its own.
 *
 * And the keyboard: where the control that had it is gone, the one in its place gets it.
 */

const CONTROLS = "a[href], button, input, select, textarea, summary";
const isBox = (e: EventTarget | null): e is HTMLInputElement | HTMLTextAreaElement => e instanceof HTMLTextAreaElement || (e instanceof HTMLInputElement && ["text", "number", "search"].includes(e.type));

/** What the mouse is pressed on. */
let down: Element | null = null;
/** The key that was used last, and nothing once the mouse was. */
let key = "";
/** The box whose change nobody has heard of yet. */
let changed: HTMLElement | undefined;

/** The part of the page that a control belongs to. One of another part does something else, even if it looks the same. */
const partOf = (e: Element) => `${e.parentElement?.closest("[id]")?.id} ${e.tagName}`;
/** What a control is called, or else what it looks like. The rows of a list have controls that look alike. */
const SIGNS: ((e: Element) => string)[] = [
  (e) => `${partOf(e)} ${(e as HTMLElement).dataset.key ?? (e as HTMLElement).dataset.at ?? ((!e.id.startsWith("named-") && e.id) || e.getAttribute("aria-label") || (e.closest("label") ?? e).textContent)}`,
  (e) => `${partOf(e)} ${e.getAttribute("type")} ${e.className} ${e.textContent}`,
];

interface Place {
  control: Element;
  signs: string[];
  /** Each part of the page around it, and how many controls with the same sign come before it there. */
  around: { part: HTMLElement; before: number[] }[];
}

/** Where the keyboard is. */
function place(): Place | undefined {
  const control = document.activeElement;
  if (!control?.matches(CONTROLS)) return undefined;
  const all = [...document.querySelectorAll(CONTROLS)];
  all.length = all.indexOf(control);
  const signs = SIGNS.map((sign) => sign(control));
  const alike = signs.map((sign, k) => all.filter((e) => SIGNS[k](e) === sign));
  const around: Place["around"] = [];
  for (let part = control.parentElement; part; part = part.parentElement) around.push({ part, before: alike.map((list) => list.filter((e) => part!.contains(e)).length) });
  return { control, signs, around };
}

// Safari has no checkVisibility before 17.4
const seen = (e: Element): boolean => e.isConnected && (e.checkVisibility?.() ?? true);

/** If the control that had the keyboard is gone, give it to the one that was drawn instead, or to that of the next row. */
function back(at: Place | undefined): void {
  // the page can have put it somewhere itself
  if (!at || seen(at.control) || ![at.control, document.body, null].includes(document.activeElement)) return;
  const left = at.around.find(({ part }) => seen(part));
  if (!left) return;
  const here = [...left.part.querySelectorAll<HTMLElement>(CONTROLS)].filter((e) => !e.matches(":disabled") && seen(e));
  for (const [k, sign] of at.signs.entries()) {
    const alike = here.filter((e) => SIGNS[k](e) === sign);
    const next = alike[left.before[k]] ?? alike.at(-1);
    if (!next) continue;
    next.focus({ preventScroll: !key });
    // as the browser does, so that typing takes the place of what is in the box
    if (key === "Tab" && isBox(next)) next.select();
    return;
  }
  // nothing like it is left, so the next Tab goes on from this part of the page
  const { part } = left;
  if (!part.hasAttribute("tabindex")) {
    part.tabIndex = -1;
    part.addEventListener("blur", () => part.removeAttribute("tabindex"), { once: true });
  }
  part.focus({ preventScroll: true });
}

/** Draw a part of the page again, and leave the keyboard where it was. */
export function keeping(work: () => void): void {
  const at = place();
  work();
  back(at);
}

/** The tools for NMR draw a table again with this. */
export const afterLeaving = (_table: HTMLElement, work: () => void): void => keeping(work);

/** Let the box that was left last be heard now. */
export function heard(): void {
  const box = changed;
  changed = undefined;
  if (box) keeping(() => box.dispatchEvent(new Event("change", { bubbles: true })));
}

addEventListener("pointerdown", (e) => ([down, key] = [e.target as Element, ""]), { capture: true });
for (const type of ["pointerup", "pointercancel"]) {
  addEventListener(type, () => {
    down = null;
    // the click comes first
    setTimeout(heard);
  }, { capture: true });
}
addEventListener("keydown", (e) => {
  heard();
  [down, key] = [null, e.key];
}, { capture: true });

let at: Place | undefined;
addEventListener("change", (e) => {
  if (!e.isTrusted) return;
  heard();
  // a press on the figure or beside the controls has nothing to lose, and may need the number that was typed. Enter stays in the box
  if (isBox(e.target) && key !== "Enter" && !(down && !down.closest(`${CONTROLS}, label`))) {
    e.stopImmediatePropagation();
    changed = e.target;
    if (!down) setTimeout(heard);
  } else at = place();
}, { capture: true });
addEventListener("click", (e) => {
  if (!e.isTrusted) return;
  // a tick box does nothing once it is gone from the page, but it tells of its own change right after this
  if ((e.target as Element).closest("button")) heard();
  at = place();
}, { capture: true });
for (const type of ["change", "click"]) {
  addEventListener(type, (e) => {
    if (!e.isTrusted) return;
    back(at);
    at = undefined;
  });
}
