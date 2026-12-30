/** The two pages, figures and chemistry, and the messages on them. */

import { version } from "../../package.json";
import { guideFor } from "./guide";
import { $, now, paper } from "./now";
import { anything } from "./scale";
import { chemistry, jump } from "./tools";

type Page = "figure" | "chemistry";
export const pageNow = (): Page => (location.hash === "#chemistry" ? "chemistry" : "figure");

/** What to do with a mouse, said for a finger where that is all there is. */
export function forFingers(hint: string): string {
  if (!matchMedia("(pointer: coarse)").matches) return hint;
  // a finger has no Shift, no Ctrl and no wheel
  const without = hint.replace(", or hold Shift for a box", "").replace(/ Shift and drag to move the picture(, Ctrl and the wheel to zoom)?\./, (_, tool) => (tool && !hint.includes("Drag to zoom.") ? " Close the tool to zoom." : ""));
  return without.replace(/\bclick/g, "tap").replace(/\bClick/g, "Tap");
}

/** Show the page that the address names. */
export function turned(): void {
  const page = pageNow();
  $("page-figure").hidden = page !== "figure";
  $("page-chemistry").hidden = page !== "chemistry";
  for (const a of $("pages").querySelectorAll("a")) {
    if (a.hash === (page === "figure" ? "#spectra" : "#chemistry")) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  if (page === "chemistry") chemistry.show();
  jump.shown(page === "figure" && !$("settings").hidden);
  help();
}
/** "Help" leads to the page of the guide that fits what is on screen. */
export function help(): void {
  $<HTMLAnchorElement>("help").href = guideFor(pageNow() === "chemistry" ? "chemistry" : anything() ? now.group : "");
}
export function turn(to: Page): void {
  if (to === pageNow()) return;
  location.hash = to === "figure" ? "#spectra" : "#chemistry";
  turned();
}
addEventListener("hashchange", turned);
$("version").textContent = `Version ${version}`;

/** Where to say something: on the page that is on screen. */
const messages = () => (pageNow() === "figure" ? $("problems") : chemistry.problems);

/**
 * Put something among the messages, or take it away. Where the page is scrolled past them, as on a phone, what is read or typed
 * further down stays in its place. The browser doesn't see to that, as the tools are drawn anew at the same time.
 */
export function above(change: () => void): void {
  const hand = (busyThere() && document.activeElement) || document.elementFromPoint(innerWidth / 2, innerHeight / 2);
  const tops = () => [messages(), hand].map((e) => e?.getBoundingClientRect().top ?? 0);
  const [was, from] = tops();
  change();
  const [is, to] = tops();
  if (hand?.isConnected && Math.min(was, is) < 0) scrollBy({ top: to - from, behavior: "instant" });
}
/** What was said so far has nothing to do with what comes now. */
export const clearMessages = () => above(() => $("problems").replaceChildren());
/** A line that stands among the messages while something goes on. */
export function busyLine(text: string): HTMLElement {
  const p = document.createElement("p");
  p.className = "small";
  p.textContent = text;
  above(() => messages().append(p));
  return p;
}

export function offer(text: string, label: string, undo: () => Promise<void>): HTMLElement {
  const p = problem(text);
  const b = document.createElement("button");
  b.type = "button";
  b.className = "undo";
  b.textContent = label;
  b.onclick = async () => {
    above(() => p.remove());
    await undo();
    now.unsaved = true;
  };
  above(() => p.querySelector("span")!.append(" ", b));
  return p;
}

/** One that says something about the program and not about what was just pressed can be quiet: the page stays where it is. */
export function problem(text: string, { quiet = false } = {}): HTMLElement {
  const p = document.createElement("p");
  p.className = "warn";
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "\u00d7";
  close.setAttribute("aria-label", "Dismiss");
  close.onclick = () => above(() => p.remove());
  const span = document.createElement("span");
  span.textContent = text;
  p.append(span, close);
  above(() => messages().append(p));
  if (quiet) return p;
  fresh.push(p);
  clearTimeout(waiting);
  waiting = window.setTimeout(() => {
    // some are gone again by now
    const first = fresh.find((m) => m.isConnected);
    fresh = [];
    if (!busyThere()) first?.scrollIntoView({ block: "nearest" });
  }, 200);
  return p;
}
/** Whoever pressed something further down the page wouldn't see what is said above it. So the first of the new messages is brought into view, once all are there. */
let fresh: HTMLElement[] = [];
let waiting = 0;
/** The figure and the box that someone is busy with stay where they are. */
function busyThere(): boolean {
  return document.activeElement === paper || !!document.activeElement?.matches("textarea, input:not([type=checkbox], [type=radio], [type=file])");
}
