/** Reading values off the figure, zooming and turning, with the pointer and with the keys. */

import type { Geometry } from "../core/figure";
import { errorOf, meanOf } from "../core/bars";
import { valueAt } from "../core/process";
import { canWide, convertX, isAngle, isHeat, isNmr, isPhoton, isTime } from "../core/units";
import type { XUnit } from "../core/types";
import { say } from "./aloud";
import { el, rich } from "./dom";
import { plusMinus } from "../core/sizes";
import type { View } from "./panel";
import { draw, showHow } from "./figure";
import { $, BARS, input, now, on, paper, shown, UNIT_NAME } from "./now";
import { pageNow } from "./pages";
import { openAt } from "./panels";
import { barsNow, ownView, setHeight, waveNow } from "./scale";
import { measure } from "./tools";

/* Browsers don't agree on whether two taps of a finger are a double-click, so here they always are, and only once. */
let tap = { time: 0, x: 0, y: 0 };
let pressed = { ...tap };
const near = (a: typeof tap, e: PointerEvent, room: number) => Math.hypot(a.x - e.clientX, a.y - e.clientY) < room;
addEventListener("dblclick", (e) => e.isTrusted && e.timeStamp - tap.time < 700 && e.stopPropagation(), { capture: true });
paper.addEventListener("pointerdown", (e) => (pressed = { time: e.timeStamp, x: e.clientX, y: e.clientY }));
paper.addEventListener("pointerup", (e) => {
  if (e.pointerType !== "touch" || !near(pressed, e, 12) || e.timeStamp - pressed.time > 400) return;
  const twice = e.timeStamp - tap.time < 400 && near(tap, e, 36);
  tap = { time: e.timeStamp, x: e.clientX, y: e.clientY };
  if (twice) setTimeout(() => paper.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, clientX: e.clientX, clientY: e.clientY })));
});
$("skip").onclick = (e) => {
  // the address names the page, so it has to stay as it is
  e.preventDefault();
  (pageNow() === "chemistry" ? $("page-chemistry") : $("empty").hidden ? paper : $("open2")).focus();
};
// the figure takes the height that the buttons and the messages above it leave
const above = [document.querySelector<HTMLElement>(".bar")!, $("problems")];
const room = new ResizeObserver(() => paper.style.setProperty("--bar", `${above.reduce((sum, e) => sum + e.offsetHeight, 0)}px`));
for (const e of above) room.observe(e);
// and that which the lines below it take. They never give it back while the window stays as it is, or the figure would change its size with every hint
const below = document.querySelector<HTMLElement>(".status")!;
let most = 0;
const measured = () => paper.style.setProperty("--status", `${(most = Math.max(most, below.offsetHeight))}px`);
new ResizeObserver(measured).observe(below);
addEventListener("resize", () => {
  most = 0;
  measured();
});
let cursor: number | null = null;
/** The same up and down, on a map. */
let dragUp = 0;
let cursorUp: number | null = null;
/** A click on a map that may still become a double-click. */
let clicked: ReturnType<typeof setTimeout> | undefined;
/** Is a box being dragged, and not a part of the horizontal axis? */
let boxed = false;
/** Was the first end of a part set with the Enter key? The arrows move the other one then. */
let withKeys = false;

function scale(): number {
  return paper.clientWidth / now.geometry!.width;
}

function pointAt(e: PointerEvent): number {
  const x = (e.clientX - paper.getBoundingClientRect().left) / scale();
  return Math.min(Math.max(x, now.geometry!.left), now.geometry!.right);
}

/** The place of the pointer up and down, on the paper. */
function downAt(e: PointerEvent): number {
  const y = (e.clientY - paper.getBoundingClientRect().top) / scale();
  return Math.min(Math.max(y, now.geometry!.top), now.geometry!.bottom);
}
/** The value there on the vertical axis of a map. */
const upTo = (p: number): number => now.geometry!.yRange[0] + ((now.geometry!.bottom - p) / (now.geometry!.bottom - now.geometry!.top)) * (now.geometry!.yRange[1] - now.geometry!.yRange[0]);

/** The value at this height on one of the vertical axes of a plot. */
function valueOn(g: Geometry, side: "left" | "right", p: number): number {
  const log = g.logs ? g.logs[side === "right" ? 1 : 0] : (ownView()?.yLog ?? on("log"));
  const [lo, hi] = side === "right" && g.yRight ? g.yRight : g.yRange;
  const share = (g.bottom - p) / (g.bottom - g.top);
  return log && lo > 0 ? lo * (hi / lo) ** share : lo + share * (hi - lo);
}

/** Shade the part between where it began and here, over the whole height or between two places on the paper. */
function shade(p: number, upper = now.geometry!.top, lower = now.geometry!.bottom): void {
  const [k, from] = [scale(), now.dragFrom!];
  Object.assign($("band").style, { left: `${Math.min(p, from) * k}px`, width: `${Math.abs(p - from) * k}px`, top: `${upper * k}px`, height: `${(lower - upper) * k}px` });
  $("band").hidden = Math.max(Math.abs(p - from), boxed ? lower - upper : 0) * k < 4;
}

/** A map is read across and up. */
function readMap(own: View, p: number, q: number): void {
  const g = now.geometry!;
  const k = scale();
  [cursor, cursorUp] = [p, q];
  Object.assign($("cross").style, { left: `${p * k}px`, top: `${g.top * k}px`, height: `${(g.bottom - g.top) * k}px` });
  Object.assign($("across").style, { top: `${q * k}px`, left: `${g.left * k}px`, width: `${(g.right - g.left) * k}px` });
  $("cross").hidden = $("across").hidden = false;
  const tip = $("tip");
  tip.replaceChildren(...own.read!(g.toX(p), upTo(q)).map(([name, value]) => el("div", { className: "pair" }, el("span", {}, name), el("span", {}, value))));
  tip.hidden = false;
  const [w, h] = [tip.offsetWidth, tip.offsetHeight];
  tip.style.transform = `translate(${Math.max(0, p * k + 14 + w > paper.clientWidth ? p * k - 14 - w : p * k + 14)}px, ${q * k + 14 + h > paper.clientHeight ? q * k - 14 - h : q * k + 14}px)`;
}

/** What a bar chart says about the name under the pointer. */
function readName(own: View, p: number, clientY?: number): void {
  const g = now.geometry!;
  const k = scale();
  const i = Math.min(Math.max(Math.round(g.toX(p)), 1), own.names!.length);
  cursor = g.px(i);
  $("cross").hidden = true;
  const tip = $("tip");
  const { options: o } = barsNow();
  const share = o.as === "share";
  tip.replaceChildren(el("b", {}, rich(own.names![i - 1])), ...own.from.flatMap((t, j) => {
    const c = t.cells?.find((q) => q.name === own.names![i - 1]);
    if (!c?.values.length) return [];
    const key = el("i", {});
    key.style.background = own.series[j].tints?.[i - 1] ?? own.series[j].color;
    const error = errorOf(c, o.error, t.given);
    const all = own.from.reduce((sum, q) => sum + Math.abs(meanOf(q.cells?.find((w) => w.name === c.name) ?? { values: [] }) || 0), 0);
    const v = share ? `${((100 * meanOf(c)) / all).toFixed(1)}%` : error !== undefined && error > 0 ? plusMinus(meanOf(c), error) : String(Number(meanOf(c).toPrecision(4)));
    return [el("div", {}, key, el("span", {}, rich(t.name)), el("span", {}, `${v}${c.values.length > 1 ? ` (n = ${c.values.length})` : ""}`))];
  }));
  tip.hidden = false;
  const left = p * k + 12 + tip.offsetWidth > paper.clientWidth ? p * k - 12 - tip.offsetWidth : p * k + 12;
  const y = clientY === undefined ? g.top * k + 8 : clientY - paper.getBoundingClientRect().top + 14;
  tip.style.transform = `translate(${Math.max(0, left)}px, ${Math.min(y, g.bottom * k - tip.offsetHeight - 8)}px)`;
}

const globalUnit = () => now.unit;
function readout(p: number, clientY?: number): void {
  if (!now.geometry || !now.drawn.length) return;
  const bars = ownView();
  if (bars?.names) return readName(bars, p, clientY);
  const unit = bars?.unit ?? globalUnit();
  cursor = p;
  const g = now.geometry;
  const k = scale();
  const x = g.toX(p);
  const cross = $("cross");
  Object.assign(cross.style, { left: `${p * k}px`, top: `${g.top * k}px`, height: `${(g.bottom - g.top) * k}px` });
  cross.hidden = false;

  const tip = $("tip");
  const head = document.createElement("b");
  const other = isPhoton(unit) ? ` (${now.group === "infrared" && unit !== "nm" ? `${(convertX(x, unit, "nm") / 1000).toFixed(2)} \u03bcm` : unit === "eV" ? `${convertX(x, unit, "nm").toFixed(1)} nm` : `${convertX(x, unit, "eV").toFixed(3)} eV`})` : "";
  const angle = isAngle(unit);
  if (angle) {
    const q = convertX(x, unit, "q", waveNow());
    const d = `d = ${((2 * Math.PI) / q).toFixed(3)} \u00c5`;
    head.textContent = unit === "q" ? `q = ${x.toFixed(3)} \u00c5\u207b\u00b9 (${d})` : `2\u03b8 = ${x.toFixed(2)}\u00b0 (${d})`;
  } else head.textContent = `${unit === "eV" ? x.toFixed(3) : isTime(unit) || canWide(unit) || unit === "other" ? Number(x.toPrecision(4)) : unit === "ppm" ? x.toFixed(now.group === "nmr 1H" ? 3 : 2) : unit === "V" || unit === "min" ? x.toFixed(3) : unit === "mins" ? x.toFixed(2) : x.toFixed(1)} ${unit === "other" ? "" : unit === "mins" ? "min" : unit === "raman" ? "cm\u207b\u00b9" : unit === "size" ? "nm" : unit === "lag" ? "\u03bcs" : unit === "Hz" ? "Hz" : UNIT_NAME[unit]}${other}`;
  // the distance between two lines is a coupling constant
  const mhz = unit === "ppm" ? shown().find((t) => t.nmr?.mhz)?.nmr!.mhz : undefined;
  if (mhz && now.dragFrom !== null) head.textContent += `, ${(Math.abs(x - g.toX(now.dragFrom)) * mhz).toFixed(1)} Hz wide`;
  const rows = now.drawn.slice(0, 12).flatMap((s) => {
    // between two points there is nothing to read, so take the one under the pointer
    const near = s.marks === "points" ? s.x.reduce((best, q, i) => (Math.abs(g.px(q) - p) < Math.abs(g.px(s.x[best]) - p) ? i : best), 0) : -1;
    if (near >= 0 && Math.abs(g.px(s.x[near]) - p) > 8) return [];
    const v = (near < 0 ? valueAt(s, x) : s.y[near]) - (s.shift ?? 0);
    if (!Number.isFinite(v)) return [];
    const row = document.createElement("div");
    const key = document.createElement("i");
    key.style.background = s.color;
    const name = document.createElement("span");
    name.textContent = (s.names?.[near] ?? s.label).replace(/[_^]\{([^{}]*)\}/g, "$1");
    const value = document.createElement("span");
    value.textContent = Math.abs(v) >= 1e5 || (v !== 0 && Math.abs(v) < 1e-3) ? v.toExponential(2) : String(Number(v.toPrecision(4)));
    row.append(key, name, value);
    return [row];
  });
  // the nearest line of each crystal, when the pointer is on it
  for (const r of now.under) {
    const near = r.lines.filter((l) => l.height > 0.01 && Math.abs(g.px(l.x) - p) < 3).sort((a, b) => b.height - a.height)[0];
    if (!near) continue;
    const row = document.createElement("div");
    const key = document.createElement("i");
    key.style.background = r.color;
    const name = document.createElement("span");
    name.textContent = r.name.replace(/[_^]\{([^{}]*)\}/g, "$1");
    row.append(key, name, near.text);
    rows.push(row);
  }
  tip.replaceChildren(head, ...rows);
  tip.hidden = false;
  const left = p * k + 12 + tip.offsetWidth > paper.clientWidth ? p * k - 12 - tip.offsetWidth : p * k + 12;
  // beside the pointer, but never below the plot area
  const y = clientY === undefined ? g.top * k + 8 : clientY - paper.getBoundingClientRect().top + 14;
  tip.style.transform = `translate(${Math.max(0, left)}px, ${Math.min(y, g.bottom * k - tip.offsetHeight - 8)}px)`;
}

/** Where on the figure is what this row of a table is about? */
function pointFrom(row: HTMLElement | null | undefined): void {
  if (!row || !now.geometry || now.geometry.solid || now.whole || now.dragFrom !== null) return void (pointed && leave());
  const own = ownView();
  const [from, to] = [row.dataset.unit as XUnit, own?.unit ?? now.unit];
  const alike = from === to || [isPhoton, isAngle, isHeat].some((is) => is(from) && is(to));
  const g = now.geometry;
  const p = alike && !own?.names ? g.px(convertX(Number(row.dataset.x), from, to, waveNow())) : NaN;
  leave();
  if (!(p >= g.left - 0.5 && p <= g.right + 0.5)) return;
  const k = scale();
  const mark = (id: string, at: Partial<CSSStyleDeclaration>) => {
    Object.assign($(id).style, at);
    $(id).classList.add("from-table");
    $(id).hidden = false;
  };
  pointed = true;
  mark("cross", { left: `${p * k}px`, top: `${g.top * k}px`, height: `${(g.bottom - g.top) * k}px` });
  if (row.dataset.y === undefined || !own?.read) return;
  const q = g.bottom - ((Number(row.dataset.y) - g.yRange[0]) / (g.yRange[1] - g.yRange[0])) * (g.bottom - g.top);
  if (q >= g.top && q <= g.bottom) mark("across", { top: `${q * k}px`, left: `${g.left * k}px`, width: `${(g.right - g.left) * k}px` });
}
let pointed = false;
const desk = document.querySelector<HTMLElement>(".desk")!;
for (const type of ["pointerover", "focusin"]) desk.addEventListener(type, (e) => pointFrom((e.target as HTMLElement).closest<HTMLElement>("tr[data-x]")));
for (const type of ["pointerleave", "focusout"]) desk.addEventListener(type, () => pointFrom(null));

export function leave(): void {
  pointed = false;
  for (const id of ["cross", "across"]) $(id).classList.remove("from-table");
  cursor = cursorUp = null;
  for (const id of ["cross", "across", "tip", "band"]) $(id).hidden = true;
}

/** Show this part of the horizontal axis. What a map says goes with the part that is shown. */
export function zoomTo(part: [number, number] | undefined): void {
  now.range = part;
  if (measure.mapStyle()) measure.render();
  draw();
}

paper.addEventListener("pointermove", (e) => {
  if (!now.geometry) return;
  if (now.geometry.solid) {
    if (!now.turning) return;
    const [dx, dy] = [e.clientX - now.turning.x, e.clientY - now.turning.y];
    if (!now.turning.moved && Math.hypot(dx, dy) < 3) return;
    now.turning = { x: e.clientX, y: e.clientY, moved: true };
    return ownView()?.turned?.(dx * 0.4, dy * 0.4, false);
  }
  const p = pointAt(e);
  const own = ownView();
  if (own?.read) {
    const q = downAt(e);
    readMap(own, p, q);
    if (now.dragFrom === null) return;
    const k = scale();
    Object.assign($("band").style, { left: `${Math.min(p, now.dragFrom) * k}px`, width: `${Math.abs(p - now.dragFrom) * k}px`, top: `${Math.min(q, dragUp) * k}px`, height: `${Math.abs(q - dragUp) * k}px` });
    $("band").hidden = Math.max(Math.abs(p - now.dragFrom), Math.abs(q - dragUp)) * k < 4;
    return;
  }
  readout(p, e.clientY);
  if (now.dragFrom === null) return;
  if (boxed) shade(p, ...([dragUp, downAt(e)].sort((a, b) => a - b) as [number, number]));
  else shade(p);
});
// a panel is opened by a whole click, so that a slip can be taken back before the button goes up
paper.addEventListener("click", (e) => now.whole && openAt(e));
/** There is nothing between two names to zoom in on. */
export const hasParts = (): boolean => now.group !== BARS && !ownView()?.unit;
paper.addEventListener("pointerdown", (e) => {
  withKeys = false;
  if (!now.geometry || e.button !== 0 || !hasParts()) return;
  if (now.geometry.solid) now.turning = { x: e.clientX, y: e.clientY };
  else [now.dragFrom, dragUp, boxed] = [pointAt(e), downAt(e), e.shiftKey && !measure.dragFits()];
  paper.setPointerCapture(e.pointerId);
});
/** The figure stays where it was turned to. */
function stopTurning(): void {
  const moved = now.turning?.moved;
  now.turning = null;
  // a click on it isn't a turn. Drawing it again between two clicks would also keep a double-click from being one
  if (!moved) return;
  now.unsaved = true;
  ownView()?.turned?.(0, 0, true);
}
paper.addEventListener("pointerup", (e) => {
  stopTurning();
  if (now.dragFrom === null || !now.geometry) return;
  const [a, b] = [now.dragFrom, pointAt(e)];
  now.dragFrom = null;
  $("band").hidden = true;
  const own = ownView();
  if (own?.read) {
    const [c, d] = [dragUp, downAt(e)];
    const [across, up] = [Math.abs(a - b) * scale() >= 6, Math.abs(c - d) * scale() >= 6];
    if (!across && !up) {
      const at = [now.geometry.toX(b), upTo(d)] as const;
      if (!own.plane) return own.pointed?.(...at);
      // naming a peak draws the map again, so wait whether this is the first half of a double-click
      clearTimeout(clicked);
      clicked = setTimeout(() => ownView()?.pointed?.(...at), 280);
      return;
    }
    const [x, y] = [[a, b].map(now.geometry.toX), [c, d].map(upTo)].map((v) => v.sort((p, q) => p - q) as [number, number]);
    leave();
    now.unsaved = true;
    if (across) now.range = x;
    if (up) own.zoomed?.(y);
    else zoomTo(now.range);
    return;
  }
  if (boxed) {
    const [upper, lower] = [dragUp, downAt(e)].sort((p, q) => p - q);
    const g = now.geometry;
    const [across, up] = [Math.abs(a - b) * scale() >= 6, (lower - upper) * scale() >= 6];
    if (!across && !up) return;
    leave();
    now.unsaved = true;
    // a box as wide as a line only sets the heights
    if (up && !own?.yRange) for (const side of ["left", "right"] as const) if (side === "left" || g.yRight) setHeight(side, [lower, upper].map((p) => valueOn(g, side, p)) as [number, number]);
    if (across) now.range = [g.toX(a), g.toX(b)].sort((p, q) => p - q) as [number, number];
    return draw();
  }
  if (!choose(a, b) && e.pointerType === "touch") readout(b, e.clientY);
});
/** Both ends of a part are set: the open tool takes it, or the figure shows it. Returns whether they are far enough apart, which a hand on the mouse isn't when it only clicks. */
function choose(a: number, b: number, least = 6): boolean {
  if (Math.abs(a - b) * scale() < least) return false;
  const part = [a, b].map(now.geometry!.toX).sort((p, q) => p - q) as [number, number];
  leave();
  if (measure.dragFits()) {
    now.range ??= now.geometry!.xRange; // keep the view still while the fit changes
    measure.dragged(part);
    return true;
  }
  now.range = part;
  draw();
  return true;
}
paper.addEventListener("pointercancel", () => {
  stopTurning();
  now.dragFrom = null;
  leave();
});
// what a tap with a finger shows stays until the next one, as the finger can't rest on the figure without hiding it
paper.addEventListener("pointerleave", (e) => now.dragFrom === null && e.pointerType !== "touch" && leave());
addEventListener("pointerdown", (e) => e.pointerType === "touch" && !paper.contains(e.target as Node) && leave());
paper.addEventListener("dblclick", seeAll);
/** Show everything again. */
function seeAll(): void {
  clearTimeout(clicked);
  if (!now.geometry) return;
  const own = ownView();
  if (own?.unit) return void (setHeight("left", undefined), draw());
  if (own?.usual) return own.usual();
  if (own?.zoomed) {
    now.range = undefined;
    return own.zoomed();
  }
  setHeight("left", undefined);
  setHeight("right", undefined);
  if (now.group === BARS) return draw();
  if (!own && isNmr(now.group)) {
    // first the part with peaks in it, and then all that was recorded
    if (!now.range && input("tall").value === "1") now.range = shown().reduce<[number, number] | undefined>((r, t) => [Math.min(r?.[0] ?? Infinity, t.x[0]), Math.max(r?.[1] ?? -Infinity, t.x[t.x.length - 1])], undefined);
    else [now.range, input("tall").value] = [undefined, "1"];
    return draw();
  }
  now.range = own?.view && !now.range && !own.series[0].marks ? [own.series[0].x[0], own.series[0].x[own.series[0].x.length - 1]] : undefined;
  draw();
}
/** Tell a screen reader what stands under the readout, once the keys have come to rest. */
function sayReadout(): void {
  const lines = [...$("tip").children].map((row) => [...row.children].map((c) => c.textContent).filter(Boolean).join(" ") || row.textContent);
  say($("tip").hidden ? "" : lines.join(", "), "readout");
}
/** Set one end of a part where the readout stands, and with the next Enter the other. */
function setEnd(): void {
  const p = cursor ?? (now.geometry!.left + now.geometry!.right) / 2;
  readout(p);
  if (now.dragFrom === null) {
    [now.dragFrom, boxed, withKeys] = [p, false, true];
    return say("One end is set. Move with the arrow keys and press Enter again, or Escape to leave it.", "readout");
  }
  const from = now.dragFrom;
  [now.dragFrom, withKeys] = [null, false];
  $("band").hidden = true;
  say("", "readout");
  if (!choose(from, p, 1)) say("The two ends are in the same place.", "readout");
}
paper.addEventListener("keydown", (e) => {
  if (!now.geometry || e.ctrlKey || e.altKey || e.metaKey) return;
  const own = ownView();
  const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (own?.turned && way) {
    const by = e.shiftKey ? 15 : 3;
    own.turned(way[0] * by, way[1] * by, true);
    now.unsaved = true;
    return e.preventDefault();
  }
  const step = own?.names ? (now.geometry.right - now.geometry.left) / own.names.length : ((now.geometry.right - now.geometry.left) / 400) * (e.shiftKey ? 20 : 1);
  if (own?.read && (way || e.key === "Enter")) {
    const [p, q] = [cursor ?? (now.geometry.left + now.geometry.right) / 2, cursorUp ?? (now.geometry.top + now.geometry.bottom) / 2];
    if (way) {
      readMap(own, Math.min(Math.max(p + way[0] * step, now.geometry.left), now.geometry.right), Math.min(Math.max(q + way[1] * step, now.geometry.top), now.geometry.bottom));
      sayReadout();
    } else own.pointed?.(now.geometry.toX(p), upTo(q));
    return e.preventDefault();
  }
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
    const from = cursor ?? (now.geometry.left + now.geometry.right) / 2;
    const to = Math.min(Math.max(from + (e.key === "ArrowLeft" ? -step : step), now.geometry.left), now.geometry.right);
    readout(to);
    if (withKeys) shade(to);
    sayReadout();
  } else if (e.key === "Enter" && !now.geometry.solid && hasParts()) setEnd();
  else if (e.key === "0") seeAll();
  else if (e.key === "Escape") stopKeys();
  else return;
  e.preventDefault();
});
function stopKeys(): void {
  if (withKeys) [now.dragFrom, withKeys] = [null, false];
  leave();
}
paper.addEventListener("blur", stopKeys);
for (const type of ["focus", "blur"]) paper.addEventListener(type, showHow);
