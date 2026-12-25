/** The two pages, figures and chemistry, and the messages on them. */

import { version } from "../../package.json";
import { guideFor } from "./guide";
import { $, now } from "./now";
import { anything } from "./scale";
import { chemistry, jump } from "./tools";

type Page = "figure" | "chemistry";
export const pageNow = (): Page => (location.hash === "#chemistry" ? "chemistry" : "figure");

/** What to do with a mouse, said for a finger where that is all there is. */
export const forFingers = (hint: string): string => (matchMedia("(pointer: coarse)").matches ? hint.replace(", or hold Shift to zoom to a box", "").replaceAll("Double-click", "Double-tap") : hint);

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
export const messages = () => (pageNow() === "figure" ? $("problems") : chemistry.problems);

export function offer(text: string, label: string, undo: () => Promise<void>): HTMLElement {
  const p = problem(text);
  const b = document.createElement("button");
  b.type = "button";
  b.className = "undo";
  b.textContent = label;
  b.onclick = async () => {
    p.remove();
    await undo();
    now.unsaved = true;
  };
  p.querySelector("span")!.append(" ", b);
  return p;
}

export function problem(text: string): HTMLElement {
  const p = document.createElement("p");
  p.className = "warn";
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "\u00d7";
  close.setAttribute("aria-label", "Dismiss");
  close.onclick = () => p.remove();
  const span = document.createElement("span");
  span.textContent = text;
  p.append(span, close);
  messages().append(p);
  return p;
}
