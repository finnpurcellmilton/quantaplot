import type { Sheet } from "../core/csv";
import type { FigureLabel, Series } from "../core/figure";
import { heightLook, isHeight, percentiles, type Look, type Rect } from "../core/micrograph";
import { alike, areaReport, asMeasured, closed, levelNotes, lineReport, measured, periodReport, pictureFrom, probed, relevel, sampleOf, stepReport, valueLabel, valueName, type Picture } from "../core/microscopy";
import { slot } from "../core/palette";
import { valueAt } from "../core/process";
import { lineProfile, periodOf, type Curve, type Period } from "../core/profile";
import type { ScaleName } from "../core/scales";
import { advised, heightsOf, roughness, stepOf, type Heights, type Levelling, type Step } from "../core/surface";
import type { Report } from "../core/working";
import { choice, el } from "./dom";
import type { View } from "./panel";

/* What the page offers for pictures of an atomic force microscope, whose pixels are measured heights and not brightness. */

/* ---------- answers, which are asked for on every drawing ---------- */

const known = new WeakMap<ArrayLike<number>, Map<string, unknown>>();
/** Work something out once for the same values and the same question. */
function once<T>(p: Picture, question: string, work: () => T): T {
  let mine = known.get(p.data);
  if (!mine) known.set(p.data, (mine = new Map()));
  if (!mine.has(question)) {
    if (mine.size > 12) mine.clear();
    mine.set(question, work());
  }
  return mine.get(question) as T;
}

export const levelsOf = (p: Picture): Heights => once(p, `heights ${JSON.stringify(p.area)}`, () => heightsOf(p.data, p.width, p.height, p.area));
export const areaOf = (p: Picture): Report => once(p, `area ${JSON.stringify([p.area, p.pixel, p.level, p.channel])}`, () => areaReport(p, levelsOf(p)));

/** What lies along the line: a step, something that repeats, or neither. */
export function alongLine(p: Picture): { curve: Curve; step: Step | null; period: Period | null } {
  const l = p.profile!;
  return once(p, `line ${JSON.stringify([l, p.level])}`, () => {
    const curve = lineProfile(p, l.a, l.b, l.wide);
    const period = periodOf(curve);
    // a grating has many steps, and one or two of them would say nothing
    const repeats = period && period.fringes >= 3 && period.clear > 0.5;
    const step = repeats ? null : stepOf(curve, p.level !== undefined && (p.level.surface !== "none" || p.level.lines !== "none"));
    return { curve, step, period: step ? null : repeats ? period : null };
  });
}

export function lineAnswer(p: Picture): Report {
  const { curve, step, period } = alongLine(p);
  return step ? stepReport(p, step, curve) : period && p.pixel ? periodReport(p, period) : lineReport(p, curve);
}

/* ---------- plots ---------- */

const base = { ownUnit: true, from: [] };

export function lineView(p: Picture): View {
  const { curve: c, step } = alongLine(p);
  const k = p.pixel ?? 1;
  const x = Float64Array.from(c.at, (v) => v * k);
  const series: Series[] = [{ label: `${valueName(p)[0].toUpperCase()}${valueName(p).slice(1)}`, ...slot(0), x, y: Float64Array.from(c.value) }];
  if (step) {
    const line = (at: number[], up: number) => Float64Array.from(at, (t) => step.base + step.slope * (t - c.at[0]) + up);
    const ends = [c.at[0], c.at[c.at.length - 1]];
    const [first, second] = [Math.min(...step.edges), step.edges.length === 2 ? step.edges[1] : ends[1]];
    const ground = step.edges.length === 2 ? ends : [ends[0], first];
    const top = [first, second];
    const gap = closed(`${measured(Math.abs(step.height))} ${p.zUnit}`);
    series.push({ label: step.edges.length === 2 ? "Level on both sides" : "Level before the edge", color: slot(1).color, dash: "4 3", x: Float64Array.from(ground, (v) => v * k), y: line(ground, 0) }, { label: `${gap} ${step.height > 0 ? "higher" : "lower"}`, color: slot(2).color, dash: "4 3", x: Float64Array.from(top, (v) => v * k), y: line(top, step.height) });
  }
  const value = step ? ` The dashed lines are the levels on either side of the edge${step.edges.length > 1 ? "s" : ""}, ${measured(Math.abs(step.height))} ${p.zUnit} apart.` : "";
  return { ...base, series, high: true, xLabel: p.pixel ? "Distance (nm)" : "Distance (pixels)", yLabel: valueLabel(p), caption: `${cap(valueName(p))} profile along a line across an ${probed(p)} of ${sampleOf(p)}.${value}` };
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export function heightsView(p: Picture): View | null {
  const h = levelsOf(p);
  if (!h.at.length) return null;
  const same = alike(h.levels.map((l) => l.at));
  const labels = h.levels.length > 1 ? h.levels.map((l): FigureLabel => ({ x: l.at, y: valueAt({ x: h.at, y: h.share }, l.at), text: closed(`${same(l.at)} ${p.zUnit}`), weight: l.area })) : [];
  return { ...base, series: [{ label: cap(valueName(p)), ...slot(0), x: h.at, y: h.share }], labels, xLabel: valueLabel(p), yLabel: `Share of the area (% per ${p.zUnit || "unit"})`, hint: "Drag across the figure to zoom. Double-click to see everything.", caption: `${isHeight(p) ? "Height distribution" : `Distribution of the ${valueName(p)} values`} in ${p.area ? "a part of " : ""}an ${probed(p)} of ${sampleOf(p)}.${labels.length ? " The labels give the main levels." : ""}` };
}

/* ---------- numbers for a spreadsheet ---------- */

/** The roughness of each picture as a table, over the whole of it or over its box. */
export function roughnessSheet(pictures: Picture[], letter?: string): Sheet {
  const seen = new Map<string, number>();
  const order = pictures.map((p) => {
    const n = (seen.get(p.name) ?? 0) + 1;
    seen.set(p.name, n);
    return n > 1 ? `${p.name} (${n})` : p.name;
  });
  const of = pictures.map((p) => roughness(p.data, p.width, p.height, p.area));
  const column = (label: "Sq" | "Sa" | "Sz") => ({ label, cells: order.map((name, i) => ({ name, values: [of[i][label]] })) });
  return { series: [], xLabel: "Picture", yLabel: pictures[0]?.zUnit ?? "", named: [column("Sq"), column("Sa"), column("Sz")], order, letter };
}

/** The levelled values of a part of the picture, with places counted from its bottom left corner. */
export function valuesSheet(p: Picture, part: Rect, letter?: string): Sheet {
  const [x0, y0] = [Math.max(0, Math.round(part.x)), Math.max(0, Math.round(part.y))];
  const [w, h] = [Math.min(p.width - x0, Math.max(1, Math.round(part.width))), Math.min(p.height - y0, Math.max(1, Math.round(part.height)))];
  const k = p.pixel ?? 1;
  const z = new Float64Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) z[j * w + i] = p.data[(y0 + h - 1 - j) * p.width + x0 + i];
  const unit = p.pixel ? "nm" : "pixels";
  return { series: [], xLabel: `x (${unit})`, yLabel: "", table: { grid: { x: Float64Array.from({ length: w }, (_, i) => i * k), y: Float64Array.from({ length: h }, (_, j) => j * k), z }, xLabel: `x (${unit})`, yLabel: `y (${unit})`, label: valueLabel(p) }, letter };
}

/* ---------- levelling ---------- */

const plain = (how: Levelling | undefined) => how?.surface === "plane" && how.lines === "none" && !how.flat?.length;
const advice = new WeakMap<ArrayLike<number>, Levelling | null>();

/** What would level the picture better than taking off its tilt. Undefined until that has been worked out. */
export function adviceFor(p: Picture): Levelling | null | undefined {
  if (!isHeight(p) || !p.raw || !plain(p.level)) return null;
  return advice.get(p.raw);
}
export function thinkAbout(p: Picture): void {
  if (p.raw && !advice.has(p.raw)) advice.set(p.raw, advised(p.raw, p.width, p.height));
}
export const adviceText = (how: Levelling): [string, string] => (how.lines === "none" ? ["The background is still bent.", "Subtract the bow too"] : how.surface === "bow" ? ["The background is still bent, and the scan lines jump.", "Correct both"] : ["The scan lines jump against each other.", "Level the lines too"]);

/** Level a picture in another way. The colours start at the new ground, and stay the same ones. */
export function levelAs(p: Picture, how: Levelling): void {
  relevel(p, how);
  const { gamma, invert, colors } = p.look;
  p.look = { ...heightLook(p), gamma, invert, colors };
}

interface Form {
  field(label: string, control: HTMLElement): HTMLElement;
  button(text: string, click: () => void, className?: string): HTMLButtonElement;
  /** Show what changed. */
  done(): void;
  pictures: Picture[];
}

export function levelForm(p: Picture, f: Form): HTMLElement[] {
  const how = p.level ?? { surface: "none", lines: "none" };
  const set = (change: Partial<Levelling>) => {
    levelAs(p, { ...how, ...change });
    f.done();
  };
  const flat = how.flat ?? [];
  const others = f.pictures.filter((q) => q !== p && isHeight(q) && isHeight(p));
  return [
    f.field("Subtract", choice([["none", "Nothing"], ["plane", "A plane (tilt)"], ["bow", "2nd order (tilt and bow)"], ["wave", "3rd order (and a wave)"]], how.surface, "What to subtract from the whole picture", (v) => set({ surface: v as Levelling["surface"] }))),
    f.field("Scan lines", choice([["none", "As recorded"], ["match", "Match each to the last"], ["level", "Flatten, order 0 (height)"], ["slope", "Flatten, order 1 (slope)"], ["bow", "Flatten, order 2 (bow)"]], how.lines, "What to do to each scan line", (v) => set({ lines: v as Levelling["lines"] }))),
    ...(flat.length ? [f.button("Find the background automatically", () => set({ flat: undefined }))] : []),
    ...(others.length ? [f.button(others.length === 1 ? "Do the same to the other height picture" : `Do the same to all ${others.length + 1} height pictures`, () => {
      for (const q of others) levelAs(q, { surface: how.surface, lines: how.lines });
      f.done();
    })] : []),
  ];
}

export function levelTold(p: Picture): string[] {
  const how = p.level;
  if (!how || (how.surface === "none" && how.lines === "none")) return ["These are the values as they were recorded."];
  return [...levelNotes(p), how.flat?.length ? "The background was fitted to the parts in the blue boxes. Click on one to remove it, or drag to add another." : "The most common height counts as the background, so particles and flakes don\u2019t pull on it. If it is wrong, drag boxes over parts that you know to be flat.", ...(how.lines !== "none" && !how.flat?.length ? ["Look for streaks beside tall or wide things. Where a line has hardly any ground, it may be put at the wrong height."] : [])];
}

/** Add a flat part, or take off the one at this place. */
export function markFlat(p: Picture, at: Rect | [number, number]): boolean {
  const how = p.level ?? { surface: "plane", lines: "none" };
  const flat = how.flat ?? [];
  const next = Array.isArray(at) ? flat.filter((r) => at[0] < r.x || at[1] < r.y || at[0] > r.x + r.width || at[1] > r.y + r.height) : [...flat, at];
  if (next.length === flat.length) return false;
  levelAs(p, { surface: how.surface === "none" ? "plane" : how.surface, lines: how.lines, ...(next.length && { flat: next }) });
  return true;
}

/* ---------- channels ---------- */

/** Another channel of the same scan, as a picture of its own. */
export function channelOf(p: Picture, k: number, id: number): Picture {
  const l = p.others![k];
  const { name, source, unit, recorded, scaleFrom } = p;
  const look: Look = { black: 0, white: 1, gamma: 1, invert: false };
  return asMeasured(pictureFrom({ name: `${name}, ${l.channel.toLowerCase() === l.channel.toUpperCase() ? l.channel : l.channel[0].toLowerCase() + l.channel.slice(1)}`, source, unit, recorded: { ...recorded }, scaleFrom, warnings: [], ...l }, id, look));
}

/* ---------- colours ---------- */

const COLORS: [ScaleName, string][] = [["gold", "Gold"], ["grey", "Black to white"], ["viridis", "Purple to yellow (viridis)"], ["inferno", "Black to yellow (inferno)"], ["cividis", "Blue to yellow (cividis)"], ["redblue", "Blue, white, red"]];

/** Which colours stand for which values. */
export function colourForm(p: Picture, f: Form & { change(): void }): HTMLElement[] {
  const set = (change: Partial<Look>) => {
    p.look = { ...p.look, ...change };
    f.change();
  };
  const end = (which: "black" | "white", label: string) => {
    const box = el("input", { type: "number", step: "any", value: String(Number(p.look[which].toPrecision(5))) });
    box.setAttribute("aria-label", `${label} value of the colours${p.zUnit ? ` in ${p.zUnit}` : ""}`);
    box.oninput = () => {
      const v = box.value.trim() === "" ? NaN : Number(box.value);
      if (Number.isFinite(v) && v !== p.look[which === "black" ? "white" : "black"]) set({ [which]: v });
    };
    return f.field(`${label}${p.zUnit ? ` (${p.zUnit})` : ""}`, box);
  };
  const others = f.pictures.filter((q) => q !== p && isHeight(q) && isHeight(p));
  const [low, high] = percentiles(p.data, [0, 100]);
  const both = alike([low, high]);
  return [
    f.field("Colours", choice(COLORS, p.look.colors ?? "grey", "Colours of the picture", (v) => set({ colors: v as ScaleName }))),
    el("div", { className: "pair" }, end("black", "From"), end("white", "To")),
    el("p", { className: "small" }, closed(`The values go from ${both(low)} to ${both(high)}${p.zUnit ? ` ${p.zUnit}` : ""}.`)),
    f.button("Back to a range that suits it", () => {
      p.look = { ...heightLook(p), colors: p.look.colors, gamma: p.look.gamma, invert: p.look.invert };
      f.done();
    }, "quiet"),
    ...(others.length ? [f.button(others.length === 1 ? "Same colours on the other height picture" : "Same colours on all height pictures", () => {
      for (const q of others) q.look = { ...p.look };
      f.done();
    }, "quiet")] : []),
  ];
}
