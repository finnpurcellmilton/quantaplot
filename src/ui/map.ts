import { darkness, lit } from "../core/dark";
import type { Grid } from "../core/grid";
import { heightAt } from "../core/grid";
import { axisTitle, DIFFERS, labelOf, landscapeCaption, landscapeReport, layOut, mainTop, unitsOf, type Asked, type Differs, type Landscape } from "../core/landscape";
import { yLabel } from "../core/labels";
import { levelsFor, type Heights } from "../core/map";
import { savitzkyGolay, WINDOWS } from "../core/prepare";
import { asRecorded, careFor } from "../core/peak";
import { toUnit } from "../core/process";
import { SCALES, type ScaleName } from "../core/scales";
import { conditionsFrom } from "../core/series";
import { isPercent } from "../core/tauc";
import type { Kind, Spectrum, XUnit } from "../core/types";
import { convertX, isInfrared, isPhoton, X_LABEL } from "../core/units";
import { figure, position, type Report } from "../core/working";
import type { Trace } from "../core/trace";
import { exampleScan } from "../example";
import { choice, copyable, el } from "./dom";
import { taken, type Parts, type ToolPanel, type View } from "./panel";

export type Style = "map" | "surface" | "lines";
export const STYLES: [Style, string][] = [["map", "Contour map"], ["surface", "3D surface"], ["lines", "3D lines"]];

const VIEW = { turn: 30, tilt: 32, tall: 0.6 };

const start = () => ({
  /** A 3D scan, by one of its spectra. */
  scan: undefined as number | undefined,
  /** The plotted spectra, whichever they are, and not those of a scan. */
  plotted: false,
  /** Traces of a measurement that was kept, whichever are plotted now. */
  only: [] as number[],
  style: "map" as Style,
  what: "" as Differs | "",
  unit: "",
  title: "",
  first: "",
  step: "",
  scale: "" as ScaleName | "",
  steps: "20",
  contours: true,
  light: "" as Asked["light"] | "",
  half: "",
  raman: "",
  heights: "" as Asked["heights"] | "",
  label: "",
  log: false,
  top: "",
  smooth: "",
  /** The part of the vertical axis to show, in the unit that it had when that was set. */
  low: "",
  high: "",
  within: "nm" as XUnit,
  swap: false,
  ...VIEW,
  mesh: true,
  under: false,
  bar: "" as "" | "yes" | "no",
  names: true,
  ex: "",
  em: "",
  /** The part of the figure that was on screen, for a measurement on its own. */
  seen: undefined as [number, number] | undefined,
});
type Settings = ReturnType<typeof start>;

const parse = (v: string): number | undefined => (v.trim() === "" || !Number.isFinite(Number(v.trim().replace(",", ".").replace("\u2212", "-"))) ? undefined : Number(v.trim().replace(",", ".").replace("\u2212", "-")));
const flat = (s: string) => s.replace(/[_^]\{([^{}]*)\}/g, "$1");

/** The spectra of each scan among these traces, by the name of the scan. */
export function scansIn(list: Trace[]): Map<string, Trace[]> {
  const out = new Map<string, Trace[]>();
  for (const t of list) if (t.scan !== undefined) out.set(t.scan, [...(out.get(t.scan) ?? []), t]);
  return out;
}

/** Everything a set of traces and settings comes to. */
interface Now {
  list: Trace[];
  name: string;
  what: Differs;
  unit: string;
  /** The names or the file say what differs, or the user typed it. */
  known: boolean;
  asked: Asked;
  land: Landscape | string;
}

export function mapTool(p: Parts): ToolPanel & { show(style?: Style, of?: Trace): void; style(): Style; possible(): boolean } {
  const { host, form, answer, field, check, say, show, refresh, again } = p;
  let set = start();
  /** The figure is being turned, so it is drawn in fewer pieces. */
  let moving = false;
  let moreOpen = false;

  /** Laying out a hundred spectra takes a moment, so the last few answers are kept until the readings change. */
  const known = new Map<string, { of: Float64Array[]; v: unknown }>();
  function once<T>(key: string, of: Float64Array[], make: () => T): T {
    const had = known.get(key);
    if (had && had.of.length === of.length && had.of.every((y, i) => y === of[i])) return had.v as T;
    known.delete(key);
    if (known.size > 12) known.delete(known.keys().next().value!);
    const v = make();
    known.set(key, { of, v });
    return v;
  }

  /* ---------- which spectra ---------- */

  const usable = (t: Trace) => t.kind !== "ht" && t.kind !== "irf" && !t.calculated;
  /** Plotted spectra of the kind that most of them have. */
  function loose(s: Settings): Trace[] {
    const all = host.traces().filter((t) => usable(t) && (s.only.length ? s.only.includes(t.id) : t.visible));
    const count = (k: Kind) => all.filter((t) => t.kind === k).length;
    const most = all.reduce<Kind | undefined>((k, t) => (k === undefined || count(t.kind) > count(k) ? t.kind : k), undefined);
    return all.filter((t) => t.kind === most);
  }
  /** The scans to choose from: those that are ticked in the list, or all of them where nothing else could be drawn. */
  function offered(s: Settings): Map<string, Trace[]> {
    const all = scansIn(host.traces().filter(usable));
    const seen = new Map([...all].filter(([, m]) => m.some((t) => t.visible)));
    return seen.size || loose(s).length > 2 ? seen : all;
  }
  function members(s: Settings): Trace[] {
    const all = s.plotted ? [] : [...offered(s).values()];
    return all.find((m) => m.some((t) => t.id === s.scan)) ?? all[0] ?? loose(s);
  }

  const ownUnit = (t: Trace): XUnit => (isInfrared(t) ? "cm-1" : isPhoton(t.xUnit) ? "nm" : t.xUnit);
  const pick = <T extends string>(v: string, from: readonly (readonly [T, string])[], other: T): T => (from.some(([k]) => k === v) ? (v as T) : other);

  function work(plotted: Trace[], s: Settings): Now {
    // readings of 10, where no light came through, would take all of the colours
    const list = plotted.map(lit);
    const t = list[0];
    const native: Differs = t.kind === "excitation" ? "emission" : "excitation";
    const fixed = list.every((q) => q.fixed !== undefined);
    const inNames = fixed ? null : conditionsFrom(list.map((q) => q.name));
    // spectra that came one below the other are only counted in their names
    const said = t.scan !== undefined && inNames?.what === "other" ? null : inNames;
    const [first, step] = [parse(s.first), parse(s.step)];
    const typed = first !== undefined && step !== undefined && step !== 0;
    const light = isPhoton(t.xUnit) && !isInfrared(t);
    const kinds = DIFFERS.filter(([w]) => (w !== "excitation" && w !== "emission") || (light && w === native));
    let what = pick(s.what, kinds, fixed && light ? native : (said?.what ?? (t.scan !== undefined && light ? native : "other")));
    const isKnown = typed || fixed || said !== null;
    // without the wavelengths there is no scan of excitation and emission
    const asWave = what === "excitation" || what === "emission";
    if (asWave && !isKnown) what = "other";
    const unit = unitsOf(what).includes(s.unit) ? s.unit : said?.what === what ? said.unit : unitsOf(what)[0];
    const own = ownUnit(t);
    const shown = isPhoton(own) && isPhoton(host.unit()) ? host.unit() : own;
    const window = WINDOWS.includes(Number(s.smooth)) ? Number(s.smooth) : 0;
    const at = list.map((q, i) => (typed ? first + i * step : fixed ? q.fixed! : (said?.values[i] ?? (said ? NaN : i + 1))));
    const range = s.seen ?? host.range();
    const scan = what === "excitation" || what === "emission";
    // the spectra of an excitation scan go up the map, unless its axes are swapped
    const lying = (what === "emission") === s.swap;
    const inOwn = (v: number | undefined, along: boolean, from: XUnit) => (v !== undefined && (along || scan) && isPhoton(from) && isPhoton(own) ? convertX(v, from, own) : v);
    const part = (pair: [number, number] | undefined, along: boolean) => pair && (pair.map((v) => inOwn(v, along, shown)!).sort((a, b) => a - b) as [number, number]);
    const ends = [parse(s.low), parse(s.high)].map((v) => inOwn(v, !lying, s.within));
    // the lower end in eV is the upper one in nm
    if (ends[0] !== undefined && ends[1] !== undefined ? ends[0] > ends[1] : (inOwn(2, !lying, s.within) ?? 0) > (inOwn(3, !lying, s.within) ?? 1)) ends.reverse();
    const upright: [number, number] | undefined = ends[0] === undefined && ends[1] === undefined ? undefined : [ends[0] ?? -Infinity, ends[1] ?? Infinity];
    const asked: Omit<Asked, "rows"> = {
      kind: t.kind, own, what, unit, shown, swap: s.swap,
      light: s.light || (s.style === "map" ? "cut" : "fill"),
      half: parse(s.half),
      raman: s.raman || undefined,
      heights: s.heights || (["emission", "excitation", "other"].includes(t.kind) ? "max" : "recorded"),
      log: s.log,
      top: parse(s.top),
      signed: t.kind === "cd" || t.kind === "g" || s.scale === "redblue",
      along: lying ? part(range, true) : upright,
      over: lying ? upright : part(range, false),
    };
    const ys = list.map((q) => q.y);
    const rows = once(`rows ${list.map((q) => q.id)} ${own} ${window}`, ys, () => list.map((q) => {
      const r = { ...toUnit(q, own), recorded: asRecorded(q).y, smooth: careFor(q).smoothed };
      return window && r.x.length > window ? { ...r, y: savitzkyGolay(r, window), smooth: Math.max(window, r.smooth ?? 1) } : r;
    })).map((r, i) => ({ ...r, at: at[i] }));
    const full: Asked = { ...asked, rows };
    const land = once(`land ${list.map((q) => q.id)} ${window} ${JSON.stringify([at, asked])}`, ys, () => layOut(full));
    return { list: plotted, name: t.scan ?? (list.length > 1 ? `${list.length} spectra` : t.name), what, unit, known: isKnown, asked: full, land };
  }

  function now(s = set): Now | null {
    const list = members(s);
    return list.length > 2 ? work(list, s) : null;
  }

  const isScan = (n: Now) => n.what === "excitation" || n.what === "emission";
  /** The titles of the two axes as drawn, and of the heights. */
  function titles(n: Now): [string, string, string] {
    const along = isScan(n) ? axisTitle("emission", "", n.asked.shown) : (n.list[0].xUnit === "other" && n.list[0].xTitle) || X_LABEL[n.asked.shown];
    const over = isScan(n) ? axisTitle("excitation", "", n.asked.shown) : axisTitle(n.what, n.unit, n.asked.shown, set.title);
    const recorded = n.asked.heights === "recorded";
    const heights = set.label || (recorded && n.list[0].kind === "other" && n.list[0].yTitle) || yLabel([n.asked.kind], recorded ? "none" : "max", isPercent(n.list[0] as Spectrum));
    return set.swap ? [over, along, heights] : [along, over, heights];
  }

  /* ---------- the form ---------- */

  function typed(value: string, label: string, change: (v: string) => void, placeholder = "", type = "number"): HTMLInputElement {
    const box = el("input", { type, value, placeholder });
    if (type === "number") box.step = "any";
    box.setAttribute("aria-label", label);
    box.oninput = () => {
      change(box.value);
      refresh();
      host.redraw();
    };
    return box;
  }
  const tick = (label: string, on: boolean, change: (on: boolean) => void) => check(label, on, (v) => {
    change(v);
    host.redraw();
    refresh();
  });

  let sliders: Record<"turn" | "tilt" | "tall", HTMLInputElement> | null = null;
  let frame = 0;
  /** Draw it roughly while it moves, once for each picture on the screen. */
  function roughly(): void {
    moving = true;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => host.quick());
  }
  function settle(): void {
    cancelAnimationFrame(frame);
    moving = false;
    host.redraw();
  }

  function build(): void {
    sliders = null;
    const scans = offered(set);
    const n = now();
    if (!n) return;
    const others = loose({ ...set, plotted: true });
    const from: [string, string][] = [...[...scans].map(([name, m]): [string, string] => [String(m[0].id), `${flat(name)} (${m.length})`]), ...(others.length > 2 ? [["plotted", `The plotted spectra (${others.length})`] as [string, string]] : [])];
    if (from.length > 1 && scans.size) {
      form.append(field("Spectra", choice(from, n.list[0].scan === undefined || set.plotted ? "plotted" : String(scans.get(n.list[0].scan)![0].id), "Which spectra to use", (v) => {
        Object.assign(set, { plotted: v === "plotted", scan: v === "plotted" ? set.scan : Number(v), what: "", unit: "", first: "", step: "", low: "", high: "", half: "", ex: "", em: "" });
        host.whole();
        again();
      })));
    }
    form.append(field("Draw it as", choice(STYLES, set.style, "How to draw it", (v) => {
      set.style = v as Style;
      again();
    })));
    form.append(field("Heights", choice([["max", "The highest is 1"], ["each", "Each spectrum\u2019s highest is 1"], ["recorded", "As recorded"]], n.asked.heights, "Heights", (v) => {
      Object.assign(set, { heights: v, top: "" });
      again();
    })));
    form.append(field("Colours", choice(SCALES, scaleOf(n), "Colours", (v) => {
      set.scale = v as ScaleName;
      again();
    })));
    const differs = whatDiffers(n);
    if (!n.known) form.append(...differs);
    if (isScan(n)) {
      form.append(field("Scattered light", choice([["cut", "Remove it"], ["fill", "Remove it and interpolate"], ["show", "Show it"]], n.asked.light, "What to do with scattered light", (v) => {
        set.light = v as Asked["light"];
        again();
      })));
      if (n.asked.light !== "show") {
        const measured = typeof n.land === "string" ? undefined : n.land.scatter.find((q) => q.of !== "raman")?.half;
        form.append(field("Within \u00b1 (nm)", typed(set.half, "Half the width of what is removed, in nm", (v) => (set.half = v), set.half ? "" : measured === undefined ? "none found" : String(Number(measured.toFixed(1))))));
      }
    }
    if (set.style !== "map") {
      const slider = (label: string, key: "turn" | "tilt" | "tall", min: number, max: number, step: number) => {
        const s = el("input", { type: "range", min: String(min), max: String(max), step: String(step), value: String(set[key]) });
        s.setAttribute("aria-label", label);
        s.oninput = () => {
          set[key] = Number(s.value);
          roughly();
        };
        s.onchange = settle;
        return s;
      };
      sliders = { turn: slider("Turn it", "turn", -180, 180, 1), tilt: slider("Tilt it", "tilt", 5, 85, 1), tall: slider("Height of the box", "tall", 0.2, 1.4, 0.05) };
      form.append(el("div", { className: "fields wide" }, field("Turn", sliders.turn), field("Tilt", sliders.tilt), field("Height", sliders.tall)));
    }
    const ticks: HTMLElement[] = [tick("Name the maxima", set.names, (v) => (set.names = v)), tick("Scale of colours beside it", barOf(), (v) => (set.bar = v ? "yes" : "no"))];
    if (set.style === "map" && set.steps !== "smooth") ticks.unshift(tick("Contour lines", set.contours, (v) => (set.contours = v)));
    if (set.style === "surface") ticks.unshift(tick("Lines on the surface", set.mesh, (v) => (set.mesh = v)), tick("A map under it", set.under, (v) => (set.under = v)));
    form.append(el("div", { className: "fields wide" }, ...ticks));

    const more: HTMLElement[] = [];
    if (set.style !== "lines") {
      more.push(field("Steps of colour", choice([["10", "About 10"], ["20", "About 20"], ["smooth", "Smooth"]], set.steps, "Steps of colour", (v) => {
        set.steps = v;
        again();
      })));
    }
    more.push(tick("Logarithmic heights", set.log, (v) => (set.log = v)));
    more.push(field("Highest value of the scale", typed(set.top, "Highest value of the scale", (v) => (set.top = v), "the highest there is")));
    const upright = titles(n)[1];
    const unit = /\(([^()]*)\)$/.exec(flat(upright))?.[1] ?? "";
    const of = (set.swap ? n.what !== "excitation" && n.what !== "emission" ? "Along the spectra" : "Emission" : isScan(n) ? "Excitation" : DIFFERS.find(([w]) => w === n.what)![1]) + (unit ? ` (${unit})` : "");
    // what was typed in another unit is shown in the one of the axis
    if (set.within !== n.asked.shown && unit && isPhoton(set.within) && isPhoton(n.asked.shown)) {
      const moved = [set.low, set.high].map((v) => (parse(v) === undefined ? "" : String(Number(convertX(parse(v)!, set.within, n.asked.shown).toPrecision(5)))));
      if ((set.within === "nm") !== (n.asked.shown === "nm")) moved.reverse();
      [set.low, set.high] = moved;
    }
    set.within = n.asked.shown;
    more.push(field(`${of}, from`, typed(set.low, `${of}, from`, (v) => (set.low = v), "start")), field("to", typed(set.high, `${of}, to`, (v) => (set.high = v), "end")));
    more.push(field("Smooth each spectrum over", choice([["", "Nothing, as recorded"], ...WINDOWS.map((w): [string, string] => [String(w), `${w} readings`])], set.smooth, "Smooth each spectrum over", (v) => {
      set.smooth = v;
      again();
    })));
    if (isScan(n) && n.asked.light !== "show") {
      more.push(field("Raman line of the solvent", choice([["", "Leave it"], ["water", "Remove that of water"], ["organic", "Remove that of an organic solvent"]], set.raman, "Raman line of the solvent", (v) => {
        set.raman = v;
        again();
      })));
    }
    if (n.known) more.push(...differs);
    more.push(field("Title for the heights", typed(set.label, "Title for the heights", (v) => (set.label = v), titles(n)[2], "text")));
    more.push(tick("Swap the two axes", set.swap, (v) => {
      Object.assign(set, { swap: v, low: "", high: "" });
      host.whole();
      again();
    }));
    const box = el("details", { open: moreOpen, className: "wide" }, el("summary", {}, "More settings"), el("div", { className: "fields" }, ...more));
    box.ontoggle = () => (moreOpen = box.open);
    form.append(box);
    if (isScan(n)) form.append(slices(n));
  }

  function whatDiffers(n: Now): HTMLElement[] {
    const t = n.list[0];
    const native: Differs = t.kind === "excitation" ? "emission" : "excitation";
    const light = isPhoton(t.xUnit) && !isInfrared(t);
    const kinds = DIFFERS.filter(([w]) => (w !== "excitation" && w !== "emission") || (light && w === native));
    const chosen = pick(set.what, kinds, n.known || t.scan === undefined || !light ? n.what : native);
    const out = [field("What differs between them", choice(kinds, chosen, "What differs between the spectra", (v) => {
      Object.assign(set, { what: v, unit: "", low: "", high: "" });
      again();
    }))];
    if (unitsOf(chosen).length > 1) {
      out.push(field("Unit", choice(unitsOf(chosen).map((v) => [v, v]), n.unit, "Unit of what differs", (v) => {
        set.unit = v;
        again();
      })));
    }
    if (chosen === "other") out.push(field("Its name", typed(set.title, "Name of what differs", (v) => (set.title = v), "for the axis", "text")));
    const wave = chosen === "excitation" || chosen === "emission" ? " (nm)" : "";
    const later = (label: string, key: "first" | "step", hint: string) => {
      const b = typed(set[key], label, (v) => (set[key] = v), hint);
      // the rest of the form depends on whether both are there
      b.onchange = again;
      return field(label, b);
    };
    out.push(later(`First spectrum at${wave}`, "first", n.known ? "from the names" : "such as 220"), later(`Step to the next${wave}`, "step", n.known ? "from the names" : "such as 5"));
    return out;
  }

  /* ---------- spectra out of the map ---------- */

  function slices(n: Now): HTMLElement {
    const top = typeof n.land === "string" ? undefined : mainTop(n.land);
    const [ex, em] = [set.ex || (top ? top.y.toFixed(0) : ""), set.em || (top ? top.x.toFixed(0) : "")];
    const box = (label: string, value: string, change: (v: string) => void) => {
      const b = el("input", { type: "number", step: "any", value });
      b.setAttribute("aria-label", label);
      b.oninput = () => change(b.value);
      return b;
    };
    const take = (id: string, text: string, along: boolean) => el("button", { type: "button", id, onclick: () => slice(along) }, text);
    return el(
      "fieldset", {}, el("legend", {}, "Extract a spectrum"),
      el("div", { className: "fields" },
        field("Excitation at (nm)", box("Excitation wavelength of the emission spectrum to extract", ex, (v) => (set.ex = v))), take("slice-emission", "Emission spectrum", true),
        field("Emission at (nm)", box("Emission wavelength of the excitation spectrum to extract", em, (v) => (set.em = v))), take("slice-excitation", "Excitation spectrum", false)),
      el("p", { className: "small" }, set.style === "map" ? "A click on the map fills in both wavelengths. The spectrum is added to the traces." : "The spectrum is added to the traces."),
    );
  }

  /** Add the emission spectrum at one excitation wavelength, or the other way round, as a trace. */
  function slice(along: boolean): void {
    const n = now();
    if (!n || typeof n.land === "string") return;
    const g = n.land.recorded;
    const top = mainTop(n.land);
    const at = parse(along ? set.ex : set.em) ?? Number((along ? top?.y : top?.x)?.toFixed(0));
    const [axis, other] = along ? [g.x, g.y] : [g.y, g.x];
    const y = axis.map((v) => (along ? heightAt(g, v, at) : heightAt(g, at, v)));
    const keep = Array.from(axis.keys()).filter((i) => Number.isFinite(y[i]));
    if (keep.length < 3) return answer.prepend(el("p", { className: "warn" }, `Nothing was recorded at ${along ? "an excitation" : "an emission"} wavelength of ${Number.isFinite(at) ? at : "?"} nm.`));
    const exact = other.some((v) => Math.abs(v - at) < 1e-6);
    const i = other.findIndex((v) => v > at);
    const { recorded } = n.list[0];
    host.add([{
      // the wavelength comes first, as long names are cut short in the key of a figure
      name: `${along ? "Excited" : "Emission"} at ${Number(at.toFixed(2))} nm, ${n.name}`,
      source: n.list[0].source,
      kind: along ? "emission" : "excitation",
      x: Float64Array.from(keep, (k) => axis[k]),
      y: Float64Array.from(keep, (k) => y[k]),
      xUnit: "nm", yUnit: "", fixed: at,
      ...(recorded && { recorded }),
      warnings: exact || i < 1 ? [] : [`Taken from the scan by straight lines between ${Number(other[i - 1].toFixed(1))} and ${Number(other[i].toFixed(1))} nm.`],
    }]);
    const done = el("p", { className: "small", id: "sliced" }, `The ${along ? "emission" : "excitation"} spectrum is in the list of traces. Close this tool to plot it.`);
    done.setAttribute("role", "status");
    answer.prepend(done);
  }

  /* ---------- the answer ---------- */

  function result(): void {
    const n = now();
    if (!n) {
      say("This draws many spectra together, as a map or in 3D: an excitation\u2013emission scan, or a series over time or temperature. Open the file of a 3D scan, or plot at least three spectra of the same kind.");
      if (host.group() === "photon") answer.append(el("button", { type: "button", id: "example-map", onclick: example }, "Try simulated data"));
      return;
    }
    if (typeof n.land === "string") return say(n.land);
    if (!n.known) say("The file doesn\u2019t say what differs from one spectrum to the next, so they are only counted. Choose it above, and type the value of the first spectrum and the step to the next.");
    const missing = n.asked.rows.filter((r) => !Number.isFinite(r.at)).length;
    if (missing) say(`Left out, because their names don\u2019t give a value: ${missing} ${missing === 1 ? "spectrum" : "spectra"}.`);
    if (unlit(n)) say(unlit(n));
    const { tops } = n.land;
    if (!tops.length) return say("No clear maximum was found.");
    if (isScan(n) && tops.length > 1) answer.append(...copyable(["Excitation (nm)", "Emission (nm)", "Height", "Difference (eV)"], tops.slice(0, 12).map((t) => [`${t.y.toFixed(1)}${t.edgeY ? "*" : ""}`, `${t.x.toFixed(1)}${t.edgeX ? "*" : ""}`, figure(t.height, 3), t.energy ? (convertX(t.y, "nm", "eV") - t.energy).toFixed(3) : ""]), "maxima"));
    if (isScan(n) && tops.length > 1 && tops.some((t) => t.edgeX || t.edgeY)) say("* At the edge of the map, so the real maximum can lie outside it.");
    const r = report(n, set);
    if (!r) return;
    show(flat(n.name), r, { key: `map ${n.list[0].id} ${n.list.length}`, traces: [...n.list] });
  }

  const report = (n: Now, s: Settings): Report | null => {
    const r = landscapeReport(n.land as Landscape, n.asked, { name: n.name, simulated: n.list.every((t) => t.recorded?.simulated === true), smooth: Number(s.smooth) || undefined });
    const text = unlit(n);
    if (r && text) {
      r.steps.unshift(text);
      r.written.method.push({ text });
    }
    return r;
  };
  /** Says which readings aren't on the map, because no light came through there. */
  function unlit(n: Now): string {
    const dark = darkness(n.list);
    return dark && `Absorbances ${dark}, where almost no light was transmitted, are excluded.`;
  }

  /** The settings with the choice of spectra written out. */
  const settled = (n: Now): Settings => ({ ...structuredClone(set), scan: n.list[0].id, plotted: n.list[0].scan === undefined || set.plotted, only: n.list[0].scan === undefined || set.plotted ? n.list.map((t) => t.id) : [], seen: host.range() });

  /* ---------- the plot ---------- */

  const scaleOf = (n: Now): ScaleName => set.scale || (n.asked.signed && typeof n.land !== "string" && n.land.range[0] < 0 ? "redblue" : "viridis");
  const barOf = () => (set.bar ? set.bar === "yes" : set.style === "map");

  function view(): View | null {
    const n = now();
    if (!n || typeof n.land === "string") return null;
    const { land } = n;
    const [xLabel, yLabel, label] = titles(n);
    const steps = set.steps === "10" ? 10 : set.steps === "smooth" ? 64 : 20;
    const levels = levelsFor(land.range, steps, n.asked.log);
    const spots = set.names ? land.tops.slice(0, 6).map((t) => {
      const [x, y] = land.place(t.x, t.y);
      return { x, y, text: labelOf(t, n.asked) };
    }) : [];
    const cut = n.asked.light === "cut" && land.scatter.length > 0;
    const heights: Heights = { grid: set.style !== "map" && cut ? land.open : land.grid, scale: scaleOf(n), range: land.range, log: n.asked.log, label, typed: !!set.label, bar: barOf(), spots };
    const ends = (v: Float64Array): [number, number] => [v[0], v[v.length - 1]];
    const reverse = !set.swap && n.asked.shown === "cm-1";
    const common = {
      series: [], xLabel, yLabel, from: n.list,
      caption: [landscapeCaption(land, n.asked, set.style, set.names, set.title), unlit(n)].filter(Boolean).join(" "),
      title: `${label} against ${xLabel} and ${yLabel}: ${n.name}`,
      sheet: { grid: land.open, xLabel, yLabel, label },
    };
    if (set.style !== "map") {
      const under = set.style === "surface" && set.under;
      return {
        ...common,
        scene: { ...heights, style: set.style, turn: set.turn, tilt: set.tilt, tall: set.tall, mesh: set.mesh, reverse, quick: moving, ...(under && { under: { levels, blank: land.blank } }) },
        shape: under ? 1.1 : 0.82,
        hint: "Drag to turn it, or use the arrow keys. Double-click to see it from the usual side.",
        turned(turn, tilt, done) {
          set.turn = ((((set.turn + turn + 180) % 360) + 360) % 360) - 180;
          set.tilt = Math.min(Math.max(set.tilt + tilt, 5), 85);
          if (sliders) [sliders.turn.value, sliders.tilt.value] = [String(set.turn), String(set.tilt)];
          if (done) settle();
          else roughly();
        },
        usual() {
          Object.assign(set, VIEW);
          again();
        },
      };
    }
    return {
      ...common,
      map: { ...heights, levels, lines: set.contours && set.steps !== "smooth", blank: land.blank },
      view: ends(land.grid.x),
      yRange: ends(land.grid.y),
      shape: 0.8,
      hint: `Move over the map to read it, and drag across a part to zoom. Double-click to see everything.${isScan(n) ? " A click picks the wavelengths of a spectrum to extract." : ""}`,
      read: (x, y) => reading(n, land, x, y),
      zoomed(part) {
        [set.low, set.high] = part ? part.map((v) => String(Number(v.toPrecision(5)))) : ["", ""];
        set.within = n.asked.shown;
        again();
      },
      ...(isScan(n) && {
        pointed(x: number, y: number) {
          const [em, ex] = land.back(x, y);
          [set.ex, set.em] = [ex.toFixed(0), em.toFixed(0)];
          p.rebuild();
        },
      }),
    };
  }

  /** What the map says at a place on its axes. */
  function reading(n: Now, land: Landscape, x: number, y: number): [string, string][] {
    const [a, b] = land.back(x, y);
    const g: Grid = land.open;
    const v = heightAt(g, x, y);
    const height = Number.isFinite(v) ? figure(v, 3) : heightAt(land.grid, x, y) >= -Infinity ? "left out" : "not recorded";
    const both = (nm: number) => `${nm.toFixed(1)} nm (${convertX(nm, "nm", "eV").toFixed(3)} eV)`;
    if (isScan(n)) return [["Excitation", both(b)], ["Emission", both(a)], ["Height", height]];
    const unit = n.asked.own === "nm" ? " nm" : n.asked.own === "cm-1" || n.asked.own === "raman" ? " cm\u207b\u00b9" : "";
    return [["Spectrum", `${position(a, n.asked.own)}${unit}`], [n.what === "other" ? flat(set.title) || "Number" : DIFFERS.find(([w]) => w === n.what)![1], `${figure(b)}${n.unit && ` ${n.unit}`}`], ["Height", height]];
  }

  /** A made-up scan of quantum dots mixed with a dye. */
  function example(): void {
    const style = set.style;
    set = start();
    set.style = style;
    host.add(exampleScan());
    again();
  }

  return {
    form: build,
    result,
    view,
    dragFits: () => false,
    dragged() {},
    reset() {
      set = start();
      known.clear();
    },
    state(of) {
      const n = of && now();
      return n ? settled(n) : set;
    },
    load(saved) {
      set = taken(start(), saved);
      set.only = set.only.filter((v) => typeof v === "number");
      set.style = pick(set.style, STYLES, "map");
      set.scale = SCALES.some(([s]) => s === set.scale) ? set.scale : "";
      if (!["cut", "fill", "show"].includes(set.light)) set.light = "";
      if (!["recorded", "max", "each"].includes(set.heights)) set.heights = "";
      for (const k of ["turn", "tilt", "tall"] as const) if (!Number.isFinite(set[k])) set[k] = VIEW[k];
      set.tilt = Math.min(Math.max(set.tilt, 5), 85);
      set.tall = Math.min(Math.max(set.tall, 0.2), 1.4);
    },
    swap(next) {
      const was = set;
      set = (next as Settings | undefined) ?? start();
      return was;
    },
    /** Before the tool opens: how to draw, and which scan. */
    show(style, of) {
      if (style) set.style = style;
      if (of) Object.assign(set, { scan: of.id, plotted: false, what: "", unit: "", first: "", step: "", low: "", high: "", half: "", ex: "", em: "" });
    },
    style: () => set.style,
    possible: () => members(set).length > 2,
  };
}
