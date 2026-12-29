import { barsShow, ERROR_NAME } from "../core/bars";
import type { Series } from "../core/figure";
import { list as joined } from "../core/labels";
import { DISTINCT } from "../core/palette";
import { formulaText, sideOf, typedFrom, understand, untyped } from "../core/owned";
import { axisTitle, leftBy, pointsOf, relate, repeats, sidesOf, type Answer, type Asked, type Reading, type Relation } from "../core/relations";
import { across, alike, areaRange, axis, axisName, conditionsFrom, cutIn, describeTaking, doubtOf, FROM_PARTICLES, hereTwice, howTaken, inUnit, isMolar, leftOut, listIn, notAllThere, parse, readingsOf, sortsIn, stemOf, takeFrom, typedIn, UNITS, wanders, whereTheyDiffer, type Sort, type Take, type Taken, type Taking, type What } from "../core/series";
import { likeliest, sameIn, sharedPeaks, type SharedPeak } from "../core/runs";
import type { Kind } from "../core/types";
import { figure } from "../core/working";
import { exampleSeries } from "../example";
import { isCut } from "../readers/byhand";
import { choice, copyable, el, rich, table } from "./dom";
import { formulaBox } from "./ownbox";
import { taken, type Parts, type ToolPanel, type View } from "./panel";
import type { RunsTool } from "./runs";
import type { Trace } from "../core/trace";

const WHAT: [What, string][] = [["concentration", "Concentration"], ["time", "Time"], ["ph", "pH"], ["temperature", "Temperature"], ["other", "Something else"]];
const RELATIONS: Record<Relation, string> = { none: "Only the points", line: "A straight line", quench: "Stern\u2013Volmer quenching", rate: "Reaction rate", bind: "Binding, one to one", pka: "pKa", arrhenius: "Activation energy (Arrhenius)", zero: "Where it crosses zero", own: "A formula of your own" };
const FITS: Record<What, Relation[]> = { concentration: ["none", "line", "quench", "bind", "zero", "own"], time: ["none", "line", "rate", "own"], ph: ["none", "line", "pka", "zero", "own"], temperature: ["none", "line", "arrhenius", "own"], other: ["none", "line", "zero", "own"] };
const TAKES: [Take, string][] = [["at", "The value at one place"], ["top", "The highest value"], ["area", "The area under it"], ["place", "The position of the band"]];
/** And from chromatograms. */
const FROM_RUNS: [Take, string][] = [["peak", "The area of a peak"], ["tall", "The height of a peak"], ["area", "The area between two times"], ["at", "The value at one time"]];
/** And from measurements of particles, or isotherms. */
const FROM_SIZES: Partial<Record<Kind, [Take, string][]>> = { psd: [["mean", "The Z-average"], ["pdi", "The polydispersity index"], ["main", "The size of the largest peak"]], acf: [["mean", "The Z-average"], ["pdi", "The polydispersity index"]], zeta: [["zeta", "The zeta potential"]], iso: [["bet", "The BET surface area"], ["volume", "The total pore volume"], ["at", "The uptake at a pressure"]] };
const KINDS: Partial<Record<Kind, string>> = { absorption: "Absorption", emission: "Emission", excitation: "Excitation", transmittance: "Transmittance", reflectance: "Reflectance", cd: "CD", g: "g-factor", chrom: "Chromatograms", psd: "Particle sizes", acf: "Correlograms", zeta: "Zeta potentials", iso: "Isotherms", other: "Other" };
const flat = (s: string) => s.replace(/[_^]\{([^{}]*)\}/g, "$1");
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** Kinds of samples in a sentence. */
const listed = (sorts: string[]): string => joined([...sorts.slice(0, sorts.length > 6 ? 5 : 6).map((q) => `\u201c${flat(q)}\u201d`), ...(sorts.length > 6 ? [`${sorts.length - 5} more`] : [])]);

const start = () => ({
  /** One number from each trace, or the readings of a single one, which is a table of numbers already. */
  source: "" as "" | "each" | "points",
  trace: undefined as number | undefined,
  /** Take the points of every plotted table together, as repeats of one another. */
  all: false,
  /** Traces of a measurement that was kept, whichever are plotted now. */
  only: [] as number[],
  kind: "",
  /** Where the names tell of several kinds of samples: the one to use, "all" for one series of them all, or empty for each by itself. */
  sort: "",
  /** Empty for what suits the traces. */
  take: "" as Take | "",
  at: "",
  around: "",
  second: "" as "" | "minus" | "over",
  at2: "",
  from: "",
  to: "",
  background: false,
  what: "" as What | "",
  unit: "",
  title: "",
  /** The peaks of chromatograms, by their times: the one that is followed, and the internal standard. */
  peak: "",
  standard: "",
  /** What was typed for each trace, by its id. "?" stands for a sample whose amount is to be found, and "? 5" for one that should have 5. */
  values: {} as Record<string, string>,
  unknown: "",
  /** Repeats of an unknown sample, by their names, are taken as one. */
  pool: false,
  relation: "" as Relation | "",
  form: "",
  origin: false,
  path: "1",
  ratio: false,
  tau: "",
  end: "",
  first: "",
  partner: "",
  straight: false,
  /** Draw repeats of the same condition as their mean. */
  merge: true,
  /** Saved by version 0.34 or before, which had mM, s or °C over the boxes where nothing gave a unit, and took a range as the table has it. */
  old: false,
  /** A formula of the user's own, and its values. */
  own: untyped(),
});
type Settings = ReturnType<typeof start>;

/** Everything a set of traces and settings comes to. */
interface Asking {
  list: Trace[];
  points: boolean;
  taking: Taking;
  what: What;
  unit: string;
  /** The unit that the names or the title of the table give. */
  given: string;
  /** What the box of each trace holds, and the number taken from it. */
  rows: { trace: Trace; text: string; y: number }[];
  /** Names of the kinds of samples, where there are several that aren't taken as one series. */
  apart: string[];
  /** The kind that was chosen among several. */
  sort: string;
  /** Text that should have been a number. */
  wrong: string[];
  /** Why the tables can't be taken together. */
  clash?: string;
  asked: Asked;
}

/** `runs` gives the peaks of a chromatogram as the tool for them finds them, and says how that was done. */
export function seriesTool(p: Parts, runs: Pick<RunsTool, "rows" | "how" | "state" | "load">): ToolPanel {
  const rowsOf = runs.rows;
  const { host, form, answer, field, check, pick, options, say, show, refresh, again } = p;
  let set = start();
  let listOpen = false;

  /** Reading many spectra and fitting them takes a moment, so answers are kept until the readings change. */
  const known = new Map<string, { of: Float64Array[]; v: unknown }>();
  function once<T>(key: string, of: Float64Array[], make: () => T): T {
    const had = known.get(key);
    if (had && had.of.length === of.length && had.of.every((y, i) => y === of[i])) return had.v as T;
    if (known.size > 400) known.clear();
    const v = make();
    known.set(key, { of, v });
    return v;
  }

  const tables = () => host.traces().filter((t) => t.xUnit === "other");
  const inPoints = (s: Settings) => host.group() === "other" && s.source !== "each" && tables().length > 0;

  function plotted(s: Settings): Trace[] {
    return host.traces().filter((t) => (s.only.length ? s.only.includes(t.id) : t.visible) && t.kind !== "ht" && t.kind !== "irf" && !t.calculated);
  }
  /** Traces that measure different things don't make one series. */
  function kinds(s: Settings): [Kind, number][] {
    const count = new Map<Kind, number>();
    for (const t of plotted(s)) count.set(t.kind, (count.get(t.kind) ?? 0) + 1);
    return [...count].sort((a, b) => b[1] - a[1]);
  }
  /** What was changed between these traces, what stands in the box of each, and the kinds of samples that their names tell of. */
  function amounts(list: Trace[], s: Settings): { what: What; unit: string; named: string; texts: string[]; kinds: string[]; sorts: Sort[] } {
    const names = list.map((t) => t.name);
    const said = conditionsFrom(names);
    const what = s.what || said?.what || "concentration";
    const named = said?.what === what ? said.unit : "";
    const unit = UNITS[what].includes(s.unit) ? s.unit : named || (s.old ? (what === "concentration" ? "mM" : UNITS[what][0]) : "");
    const fits = said && (said.what === what || said.what === "other") ? said : null;
    const texts = list.map((t, i) => {
      const suggested = fits?.values[i];
      return s.values[t.id] ?? (suggested === undefined ? "" : String(fits!.unit && alike(fits!.unit, unit) ? inUnit(suggested, fits!.unit, unit) : suggested));
    });
    const kinds = (fits?.stems ?? names.map((n) => stemOf(n))).map((v, i) => v || names[i]);
    return { what, unit, named, texts, kinds, sorts: sortsIn(names, kinds, texts.map(parse)) };
  }

  /** The kind of samples that was chosen, with blanks and those of no kind that have no amount yet, which can belong to every kind. */
  function chosen(list: Trace[], s: Settings): Trace[] {
    const { sorts, kinds } = amounts(list, s);
    const others = sorts.some((q) => q.name === s.sort) ? sorts.filter((q) => q.name !== s.sort) : [];
    return list.filter((_, i) => !others.some((q) => q.of.includes(i) || q.name === kinds[i]));
  }

  const members = (s: Settings): Trace[] => (inPoints(s) ? family(s) : chosen(family(s), s));

  /** All traces that can be in the series, whichever kind of samples is chosen. */
  function family(s: Settings): Trace[] {
    if (inPoints(s)) {
      const every = plotted(s).filter((t) => t.xUnit === "other");
      return s.all && every.length > 1 ? every : [pick(s.trace, tables())];
    }
    const all = kinds(s);
    const kind = (all.find(([k]) => k === s.kind) ?? all[0])?.[0];
    const mine = plotted(s).filter((t) => t.kind === kind);
    // one number for each isotherm, from the way up where there is one
    if (kind === "iso") return mine.filter((t) => !t.down || !mine.some((o) => o !== t && o.loop !== undefined && o.loop === t.loop && !o.down));
    // areas from two detectors can't be compared
    return kind === "chrom" ? mine.filter((t) => t.yUnit === mine[0].yUnit && t.channel === mine[0].channel) : mine;
  }

  const eluted = (list: Trace[]) => list.length > 0 && list[0].kind === "chrom";
  /** What can be taken from measurements of particles. Not every file has a Z-average. */
  const sized = (list: Trace[]) => (list.length ? FROM_SIZES[list[0].kind] : undefined);
  function sizeTake(list: Trace[], s: Settings): Take {
    const all = sized(list)!;
    return all.find(([k]) => k === s.take)?.[0] ?? all.find(([k]) => list.some((t) => Number.isFinite(takeFrom(t, { take: k }))))?.[0] ?? all[0][0];
  }
  const usedTake = (list: Trace[], s: Settings): Take => (sized(list) ? sizeTake(list, s) : FROM_RUNS.some(([k]) => k === s.take) && (eluted(list) || (s.take !== "peak" && s.take !== "tall")) ? (s.take as Take) : eluted(list) ? "peak" : TAKES.some(([k]) => k === s.take) ? (s.take as Take) : "at");
  /** The peaks that can be followed, and which of them are. */
  function peaksIn(list: Trace[], s: Settings): { all: SharedPeak[]; one?: SharedPeak; standard?: SharedPeak } {
    const all = sharedPeaks(list.map(rowsOf));
    const near = (v: string) => (parse(v) === undefined ? undefined : [...all].sort((a, b) => Math.abs(a.t - parse(v)!) - Math.abs(b.t - parse(v)!))[0]);
    const one = near(s.peak) ?? likeliest(all, list.length);
    const standard = near(s.standard);
    return { all, one, standard: standard === one ? undefined : standard };
  }

  function takingOf(list: Trace[], s: Settings): Taking {
    const take = usedTake(list, s);
    if (take === "peak" || take === "tall") {
      const { one, standard } = peaksIn(list, s);
      return { take, at: one?.t, called: one?.name, ...(standard && { second: { at: standard.t, how: "over" as const, called: standard.name } }) };
    }
    if (FROM_PARTICLES.has(take)) return { take };
    const [from, to] = [parse(s.from), parse(s.to)];
    const range: [number, number] | undefined = from === undefined && to === undefined ? undefined : [Math.min(from ?? -Infinity, to ?? Infinity), Math.max(from ?? -Infinity, to ?? Infinity)];
    const second = parse(s.at2);
    if (take !== "at") return { take, range: take === "area" ? once(`reach ${list.map((t) => t.id)} ${range}`, list.map((t) => t.y), () => areaRange(list, range)) : range, background: s.background };
    const at = parse(s.at) ?? once(`differ ${list.map((t) => t.id)}`, list.map((t) => t.y), () => whereTheyDiffer(list));
    return { take: "at", at, around: parse(s.around), second: s.second && second !== undefined ? { at: second, how: s.second } : undefined };
  }

  /** What the values of a table are, from its titles. */
  function takenPoints(t: Trace): Taken {
    if (t.kind === "absorption") return { label: "Absorbance", words: "the absorbance", absorbance: true };
    if (t.kind === "emission") return { label: t.yTitle || "Emission (a.u.)", words: "the emission", light: true };
    const title = t.yTitle?.trim();
    if (!title) return { label: "Value", words: "the values" };
    return { label: title, ...(/\bzeta\b|\u03b6/i.test(title) && { zeta: true, place: true }), words: sideOf(title).words };
  }

  /** The area or height of the peak that is followed, or NaN in a run that doesn't have it. */
  function ofPeak(t: Trace, o: Taking): number {
    const rows = rowsOf(t);
    const get = (at: number | undefined, called?: string) => {
      const r = at === undefined ? undefined : sameIn(rows, at, called);
      return r ? (o.take === "peak" ? r.area : r.height) : NaN;
    };
    return o.second ? get(o.at, o.called) / get(o.second.at, o.second.called) : get(o.at, o.called);
  }

  function work(list: Trace[], s: Settings, points: boolean): Asking {
    const taking = takingOf(list, s);
    const common = { origin: s.origin, form: s.form || undefined, path: parse(s.path), ratio: s.ratio && points, tau: parse(s.tau), end: parse(s.end), straight: s.straight };
    const wrong: string[] = [];
    let [what, unit]: [What, string] = ["other", ""];
    let title: string | undefined = s.title;
    let given: Taken;
    const rows: Asking["rows"] = [];
    const readings: Asked["readings"] = [];
    const unknown: NonNullable<Asked["unknown"]> = [];
    /** Samples and points that aren't in the fit, and where such points lie. */
    const out: { name: string; x?: number; y: number }[] = [];
    let which: string | undefined;
    /** Lines that were cut from a table when it was read. */
    const cut = points ? [...new Set(list.flatMap((t) => t.warnings.filter(isCut)))] : [];
    let [before, apart]: string[][] = [[], []];
    let [sort, own] = ["", ""];
    const doubts: string[] = [];
    let clash: string | undefined;
    if (points) {
      const over = across(list, s);
      const read = readingsOf(list);
      clash = over.clash ?? read.clash;
      if (read.doubt) doubts.push(read.doubt);
      ({ what, unit, given: own, title, steps: before } = over);
      doubts.push(...over.doubts);
      given = takenPoints(list[0]);
      const [lo, hi] = [parse(s.from) ?? -Infinity, parse(s.to) ?? Infinity];
      const at = (v: number) => `${what === "ph" ? "pH " : ""}${figure(v)}${unit && ` ${unit}`}`;
      const [low, high] = [lo, hi].map((v) => at(s.old && own ? inUnit(v, own, unit) : v));
      which = lo === -Infinity ? `above ${high}` : hi === Infinity ? `below ${low}` : `outside ${low} to ${high}`;
      list.forEach(({ name, x: as, y, errors, given, called }, k) => {
        const x = over.x[k];
        for (let i = 0; i < x.length; i++) {
          const v = s.old ? as[i] : x[i];
          const error = errors?.[i] ?? NaN;
          (v >= lo && v <= hi ? readings : out).push({ name: `${list.length > 1 ? `${name}, ` : ""}${called?.[i] || at(x[i])}`, x: x[i], y: y[i], ...(error >= 0 && { error, given }) });
        }
      });
      const sought = listIn(s.unknown);
      for (const q of sought) {
        const same = sought.filter((v) => v.name === q.name);
        if (q.y === undefined) wrong.push(q.text);
        else unknown.push({ name: `${q.name || "Unknown"}${same.length > 1 ? ` ${same.indexOf(q) + 1}` : ""}`, y: q.y });
      }
    } else {
      const got = amounts(list, s);
      ({ what, unit, named: own } = got);
      const doubt = doubtOf(what, unit, "the names", own);
      if (doubt) doubts.push(doubt);
      if (got.sorts.length > 1) {
        const all = got.sorts.map((q) => q.name);
        if (s.sort === "all") before.push(`By their names, samples of ${all.length} kinds are taken as one series: ${listed(all)}.`);
        else apart = all;
      } else if (got.kinds.includes(s.sort)) sort = s.sort;
      given = describeTaking(list, taking);
      const key = JSON.stringify(taking);
      list.forEach((t, i) => {
        const text = got.texts[i];
        const y = taking.take === "peak" || taking.take === "tall" ? ofPeak(t, taking) : once(`take ${t.id} ${key}`, [t.y], () => takeFrom(t, taking));
        rows.push({ trace: t, text, y });
        const x = parse(text);
        const sought = /^\s*\?\s*(.*)$/.exec(text);
        if (sought && (!sought[1] || parse(sought[1]) !== undefined)) return void unknown.push({ name: t.name, y, expected: parse(sought[1]) });
        if (x !== undefined && Number.isFinite(y)) readings.push({ name: t.name, x, y, ...(apart.length && { of: got.sorts.find((q) => q.of.includes(i))?.name ?? t.name }) });
        else out.push({ name: t.name, y });
        if (x === undefined && text.trim()) wrong.push(text.trim());
      });
      const missing = once(`whole ${list.map((t) => t.id)} ${key}`, list.map((t) => t.y), () => notAllThere(list, taking));
      if (missing) doubts.push(missing);
      const used = rows.filter((r) => parse(r.text) !== undefined).map((r) => r.trace);
      const copied = once(`twice ${used.map((t) => t.id)}`, used.map((t) => t.y), () => hereTwice(used));
      if (copied) doubts.push(copied);
    }
    const asked: Asked = { readings, unknown: s.pool ? pooled(unknown) : unknown, what, unit, title, taken: given, relation: "none", ...common, amount: undefined, before, left: [...cut, ...(out.length ? [leftOut(out, which, given.absorbance ? "" : sideOf(given.label).unit)] : [])].join(" ") || undefined, doubts };
    asked.relation = apart.length ? "none" : FITS[what].includes(s.relation as Relation) ? (s.relation as Relation) : usual(asked, points);
    asked.amount = parse(asked.relation === "bind" ? s.partner : s.first);
    if (asked.relation === "own") asked.own = s.own;
    if (sort) asked.sample = sort;
    // where one form turns into another, as an acid does, one place is right although the band seems to move
    if (!points && taking.at !== undefined && taking.take === "at" && taking.second?.how !== "over" && !apart.length && what !== "ph" && asked.relation !== "bind") {
      const { at } = taking;
      const moves = once(`moves ${list.map((t) => t.id)} ${at}`, list.map((t) => t.y), () => wanders(list, at));
      if (moves) doubts.push(`The band moves between ${moves.map((v) => v.toFixed(0)).join(" and ")} nm in these spectra, so what is read at ${figure(at)} nm changes with its place, and not only with its height. To follow the band, take \u201cThe highest value\u201d in a range around it. One place is right only where one substance turns into another and all spectra cross in the same point.`);
    }
    return { list, points, taking, what, unit, given: own, rows, apart, sort, wrong, clash, asked };
  }

  /** Repeats of an unknown sample as their mean, by their names without the last letter or number. */
  function pooled(list: NonNullable<Asked["unknown"]>): NonNullable<Asked["unknown"]> {
    const all = new Map<string, typeof list>();
    for (const q of list.filter((v) => Number.isFinite(v.y))) all.set(stemOf(q.name), [...(all.get(stemOf(q.name)) ?? []), q]);
    return [...all].map(([name, l]) => (l.length > 1 ? { name: name || "Unknown", y: l.reduce((t, q) => t + q.y, 0) / l.length, of: l.map((q) => q.y), expected: l.every((q) => q.expected === l[0].expected) ? l[0].expected : undefined } : l[0]));
  }

  /** What these numbers most often follow. */
  function usual(o: Asked, points: boolean): Relation {
    if (o.what === "time") return "rate";
    // sizes of particles change with the pH too, but not along the curve of an acid
    if (o.what === "ph") return o.taken.zeta ? "zero" : FROM_PARTICLES.has(set.take as Take) || sized(members(set)) ? "none" : "pka";
    if (o.what === "temperature") return points && !o.taken.light && !o.taken.absorbance && o.readings.every((r) => r.y > 0) ? "arrhenius" : "none";
    if (o.what === "other" || o.taken.place) return "none";
    const mean = o.readings.reduce((t, r) => t + r.x, 0) / o.readings.length;
    return o.taken.light && o.readings.reduce((t, r) => t + (r.x - mean) * r.y, 0) < 0 ? "quench" : "line";
  }

  const solve = (a: Asking): Answer | string => once(`fit ${JSON.stringify(a.asked)}`, [], () => relate(a.asked));

  function now(): Asking | null {
    const list = members(set);
    return list.length > (inPoints(set) ? 0 : 1) ? work(list, set, inPoints(set)) : null;
  }

  /* ---------- the form ---------- */

  const box = formulaBox(p, {
    now: () => set.own,
    usual: () => "even",
    changed() {
      refresh();
      host.redraw();
    },
  });

  /** Parts of the form that follow what is typed, so that the boxes themselves can stay. */
  let follow: { which: HTMLElement; extras: HTMLElement; head: HTMLElement; amount: HTMLElement; cells: Map<number, HTMLElement>; made: string; pool?: HTMLElement } | null = null;

  /** A box whose value changes the answer and the plot, and that keeps its focus. */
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

  function build(): void {
    follow = null;
    const a = now();
    if (!a) return;
    const u = axisName(axis(a.list[0]));
    const unit = u ? ` (${flat(u.replace("^{\u22121}", "\u207b\u00b9"))})` : "";
    const which = el("div", { className: "fields", hidden: true });
    if (host.group() === "other" && tables().length) {
      form.append(field("Take the numbers from", choice([["points", "A table: each point is a sample"], ["each", "Each plotted trace is a sample"]], a.points ? "points" : "each", "Where the numbers come from", (v) => {
        set.source = v as "points" | "each";
        again();
      })));
    }
    if (a.points) {
      const several = plotted(set).filter((t) => t.xUnit === "other").length;
      const every: [string, string][] = several > 1 ? [["all", `${several === 2 ? "Both" : `All ${several}`} that are plotted, as repeats`]] : [];
      form.append(field("Trace", choice([...options(tables()), ...every], a.list.length > 1 ? "all" : String(a.list[0].id), "Trace whose points to use", (v) => {
        Object.assign(set, { all: v === "all", trace: v === "all" ? set.trace : Number(v), from: "", to: "", old: false, what: "", unit: "", title: "" });
        again();
      })));
    } else {
      const all = kinds(set);
      if (all.length > 1) {
        form.append(field("Which spectra", choice(all.map(([k, n]) => [k, `${KINDS[k] ?? k} (${n})`]), a.list[0].kind, "Which spectra to use", (v) => {
          set.kind = v;
          set.at = "";
          again();
        })));
      }
      form.append(which);
      const { take } = a.taking;
      form.append(field("Take from each", choice(sized(a.list) ?? (eluted(a.list) ? FROM_RUNS : TAKES), take, "What to take from each spectrum", (v) => {
        set.take = v as Take;
        again();
      })));
      if (take === "peak" || take === "tall") {
        const { all, one, standard } = peaksIn(a.list, set);
        const names = all.map((c): [string, string] => [c.t.toFixed(3), `${c.name ? `${c.name}, ` : ""}${c.t.toFixed(2)} min${c.runs < a.list.length ? ` (in ${c.runs} of ${a.list.length})` : ""}`]);
        form.append(
          field("Which peak", choice(names, one?.t.toFixed(3) ?? "", "Which peak to follow", (v) => {
            set.peak = v;
            again();
          })),
          field("Internal standard", choice([["", "None"], ...names.filter(([v]) => v !== one?.t.toFixed(3))], standard?.t.toFixed(3) ?? "", "Peak of the internal standard, to divide by", (v) => {
            set.standard = v;
            again();
          })),
        );
      } else if (take === "at") {
        form.append(
          field(`At${unit}`, typed(set.at || String(a.taking.at ?? ""), `Read each spectrum at${unit}`, (v) => (set.at = v))),
          field(`Mean over \u00b1${unit}`, typed(set.around, `Take the mean of the readings this far to either side${unit}`, (v) => (set.around = v), "one reading")),
          field("With a second place", choice([["", "No"], ["minus", "Subtract its value"], ["over", "Divide by its value"]], set.second, "What to do with a second place", (v) => {
            set.second = v as Settings["second"];
            again();
          })),
        );
        if (set.second) form.append(field(`Second place${unit}`, typed(set.at2, `Second place${unit}`, (v) => (set.at2 = v))));
      } else if (!FROM_PARTICLES.has(take)) {
        form.append(field(`From${unit}`, typed(set.from, `From${unit}`, (v) => (set.from = v), "start")), field(`to${unit}`, typed(set.to, `To${unit}`, (v) => (set.to = v), "end")));
        if (take === "area") {
          form.append(check("Subtract a straight line between the ends", set.background, (on) => {
            set.background = on;
            again();
          }));
        }
      }
    }
    form.append(field(a.points ? "The horizontal axis is" : "What was changed", choice(WHAT, a.what, "What was changed", (v) => {
      Object.assign(set, { what: v, unit: "", old: false, relation: "", form: "" });
      again();
    })));
    if (UNITS[a.what].length > 1) {
      form.append(field("Unit", choice([...(a.unit ? [] : [""]), ...UNITS[a.what]].map((v) => [v, v || "Choose\u2026"]), a.unit, "Unit", (v) => {
        // where the names or the table give a unit, what was typed is in it too; where nothing does, the new unit only corrects the old one
        if (a.given) {
          const turn = (text: string, from = a.unit) => typedIn(text, from, v);
          const had = set.old ? a.given : a.unit;
          Object.assign(set, { partner: turn(set.partner) }, a.points ? { from: turn(set.from, had), to: turn(set.to, had), old: false } : { values: Object.fromEntries(Object.entries(set.values).map(([id, text]) => [id, turn(text)])) });
        }
        set.unit = v;
        again();
      })));
    }
    if (a.what === "other") form.append(field("Its name", typed(set.title, "Name of what was changed", (v) => (set.title = v), a.asked.title || "for the axis", "text")));
    if (a.points) form.append(field("Use from", typed(set.from, "Use the points from", (v) => (set.from = v), "start")), field("to", typed(set.to, "Use the points up to", (v) => (set.to = v), "end")));
    const extras = el("div", { className: "fields" });
    const cells = new Map<number, HTMLElement>();
    const [amount, head] = [el("span"), el("span")];
    if (!a.points) {
      const body = a.rows.map((r) => {
        const cell = el("td");
        cells.set(r.trace.id, cell);
        const box = typed(r.text, `Value for ${flat(r.trace.name)}`, (v) => (set.values[r.trace.id] = v), "", "text");
        box.inputMode = "decimal";
        box.onpaste = (e) => fill(e, a.rows.map((q) => q.trace.id), r.trace.id);
        return el("tr", {}, el("td", {}, rich(r.trace.name)), el("td", {}, box), cell);
      });
      form.append(
        el("fieldset", {}, el("legend", {}, "Samples"), el("p", { className: "small" }, "Values are taken from the names where they have them. A column copied from Excel can be pasted into the first box. Type ? for a sample whose amount you want to find, or ? 5 if it should be 5, which gives the recovery too. Leave a box empty to leave that sample out."), table(["", amount, head], body, "samples")),
      );
    }
    form.append(el("fieldset", {}, el("legend", {}, "Fit"), extras));
    follow = { which, extras, head, amount, cells, made: "" };
  }

  /** Paste a column of values: one for each sample from this one down. */
  function fill(e: ClipboardEvent, ids: number[], from: number): void {
    const lines = (e.clipboardData?.getData("text/plain") ?? "").replace(/\s+$/, "").split(/\r?\n/);
    if (lines.length < 2) return;
    e.preventDefault();
    const at = ids.indexOf(from);
    lines.forEach((line, i) => {
      if (ids[at + i] !== undefined) set.values[ids[at + i]] = line.split("\t")[0].trim();
    });
    again();
  }

  /** The settings of a fit. They are only made again when another fit needs others. */
  function extras(a: Asking): void {
    if (!follow) return;
    const { relation } = a.asked;
    const molar = isMolar(a.unit);
    const beer = a.asked.taken.absorbance && a.what === "concentration" && molar;
    const twice = repeats(a.asked.readings).some((g) => g.n > 1);
    const sorts = a.points ? [] : amounts(family(set), set).sorts;
    const made = JSON.stringify([relation, a.what, a.unit, beer, twice, a.sort, a.apart, sorts]);
    // the box for unknown samples is one of these parts, so what is typed there must not make them anew
    if (made !== follow.made) make(a, relation, made, sorts, { molar, beer, twice });
    if (follow.pool) follow.pool.hidden = !set.pool && (a.asked.unknown?.length ?? 0) < 2;
  }

  function make(a: Asking, relation: Relation, made: string, sorts: Sort[], { molar, beer, twice }: { molar: boolean; beer: boolean | undefined; twice: boolean }): void {
    if (!follow) return;
    follow.made = made;
    follow.which.hidden = !sorts.length;
    const kinds = sorts.map((q): [string, string] => [q.name, `${flat(q.name)} (${q.of.length})`]);
    follow.which.replaceChildren(field("Which samples", choice([["", `${sorts.length === 2 ? "Both" : `All ${sorts.length}`} kinds, each by itself`], ...kinds, ["all", "All, as one series"]], a.sort || (a.apart.length ? "" : "all"), "Which kind of samples to use", (v) => {
      set.sort = v;
      again();
    })));
    const tick = (label: string, key: "origin" | "ratio" | "straight" | "merge" | "pool") => check(label, set[key], (on) => {
      set[key] = on;
      again();
    });
    const number = (label: string, key: "path" | "tau" | "end" | "first" | "partner", hint: string) => field(label, typed(set[key], label, (v) => (set[key] = v), hint));
    const parts: HTMLElement[] = a.apart.length ? [] : [field("The points follow", choice(FITS[a.what].map((r) => [r, RELATIONS[r]]), relation, "What the points follow", (v) => {
      set.relation = v as Relation;
      set.form = "";
      again();
    }))];
    if (relation === "line") {
      if (beer) parts.push(number("Path length (cm)", "path", "1"));
      if (a.points && a.what === "concentration") parts.push(field("Values of unknown samples", typed(set.unknown, "Values of unknown samples, with commas or spaces between them. A name can stand before them, as in River: 0.42", (v) => (set.unknown = v), "0.42, or River: 0.42", "text")));
      parts.push(tick("Through zero", "origin"), (follow.pool = tick("Take repeats of an unknown sample together", "pool")));
    }
    if (relation === "quench") {
      if (molar) parts.push(number("Lifetime without quencher (ns)", "tau", "optional"));
      if (a.points) parts.push(tick("The values are F\u2080/F already", "ratio"));
    }
    if (relation === "rate") parts.push(number("Value at the end", "end", "fitted"), number("Concentration at the start (M)", "first", "optional"), tick("Draw it as a straight line", "straight"));
    if (relation === "bind") parts.push(number(`Concentration of the partner${a.unit && ` (${a.unit})`}`, "partner", "far below Kd"));
    if (relation === "own") parts.push(...box.build());
    if (twice) parts.push(tick("Draw repeats as their mean", "merge"));
    follow.extras.replaceChildren(...parts);
    follow.extras.parentElement!.hidden = !parts.length;
  }

  /* ---------- the answer ---------- */

  function result(): void {
    const a = now();
    if (!a) {
      const many = host.traces().some((t) => FROM_SIZES[t.kind]) ? host.traces().some((t) => t.kind === "iso") ? "This takes one number from each of several isotherms, such as the surface area after activation at different temperatures, and follows it." : "This takes one number from each of several measurements, such as the size over time or the zeta potential at each pH, and follows it." : "This takes one number from each of several spectra, such as those of a dilution series or a titration, and follows it.";
      say(inPoints(set) ? "This needs a table of numbers." : `${many} Plot at least two of the same kind.`);
      if (host.group() === "photon") answer.append(el("button", { type: "button", id: "example-series", onclick: example }, "Try simulated data"));
      return;
    }
    if (follow) {
      follow.amount.replaceChildren(rich(a.what === "other" ? a.asked.title || "Value" : a.what === "ph" ? "pH" : `${WHAT.find(([w]) => w === a.what)![1]}${a.unit && `, ${a.unit}`}`));
      follow.head.replaceChildren(rich(a.asked.taken.label));
      for (const r of a.rows) follow.cells.get(r.trace.id)?.replaceChildren(Number.isFinite(r.y) ? rich(figure(r.y)) : "\u2014");
      extras(a);
    }
    if (a.clash) return say(a.clash);
    if (a.wrong.length) say(`${a.wrong.map((w) => `\u201c${w}\u201d`).join(", ")} ${a.wrong.length > 1 ? "aren\u2019t numbers" : "isn\u2019t a number"}.`);
    const lost = a.rows.filter((r) => r.text.trim() && !Number.isFinite(r.y)).map((r) => flat(r.trace.name));
    const peaks = a.taking.take === "peak" || a.taking.take === "tall";
    if (lost.length) say(a.taking.take === "area" ? `No area for ${lost.join(", ")}, which ${lost.length > 1 ? "don\u2019t" : "doesn\u2019t"} reach over the whole range. Choose a range that all of them cover.` : peaks ? `No such peak was found in ${lost.join(", ")}.` : `There is nothing to read there in ${lost.join(", ")}.`);
    const doubts = cutOff(a);
    answer.append(...doubts.map((v) => el("p", { className: "warn" }, v)));
    const sought = a.points || a.apart.length || a.asked.relation === "line" ? 0 : a.asked.unknown!.length;
    if (sought) say(`Amounts are only read from a straight line, so the ${sought > 1 ? "samples with a ? aren\u2019t" : "sample with a ? isn\u2019t"} used here.`);
    if (a.apart.length) say(`By their names, these are samples of ${a.apart.length} kinds: ${listed(a.apart)}. Each is drawn by itself and nothing is fitted, as a mean or a fit of different kinds means little. Choose one under \u201cWhich samples\u201d, or all as one series if they are repeats of each other.`);
    const r = solve(a);
    if (a.asked.relation === "own") {
      const { x, y } = sidesOf(a.asked);
      const understood = understand(set.own, x);
      box.follow({ understood, x, y, ...(typeof r !== "string" && { fit: r.own }) });
      // what is wrong with it stands under the box
      if ("problem" in understood) return void answer.append(...values(a, null));
    }
    if (typeof r === "string") return say(r);
    if (r.choices.length > 1) answer.append(forms(r));
    if (r.left.length) say(`Not on this plot, because the logarithm or the reciprocal of what is left there isn\u2019t a usable number: ${r.left.map(flat).join(", ")}.`);
    // with nothing fitted there are no remarks to put these among
    if (!r.report) answer.append(...a.asked.doubts!.map((v) => el("p", { className: "warn" }, v)));
    if (r.report) {
      const { written } = r.report;
      // the text on areas starts with how they were found
      const told = peaks ? { ...written, method: [{ text: runs.how(a.list) }, ...written.method] } : written;
      show(titleOf(a), { ...r.report, cautions: [...doubts, ...r.report.cautions], written: told }, { key: `series ${a.asked.relation} ${a.list.map((t) => t.id).join(" ")}`, traces: [...a.list], above: doubts });
    }
    answer.append(...values(a, r));
  }

  /** What is wrong with the numbers of spectra and peaks whose tops are missing. */
  function cutOff(a: Asking): string[] {
    const tops = (cut: (t: Trace) => boolean) => a.rows.filter((r) => r.text.trim() && cut(r.trace)).map((r) => flat(r.trace.name));
    const peaks = a.taking.take === "peak" || a.taking.take === "tall";
    const over = peaks ? tops((t) => [a.taking, a.taking.second].some((q) => q?.at !== undefined && sameIn(rowsOf(t), q.at, q.called)?.flat)) : [];
    const full = tops((t) => cutIn(t, a.taking));
    return [
      ...(over.length ? [`The top of the peak is cut off in ${over.join(", ")}, because the detector had reached its limit. Leave ${over.length > 1 ? "them" : "it"} out, or dilute and measure again.`] : []),
      ...(full.length ? [`The top of ${full.join(", ")} is flat, with several readings of the same value, so the detector was probably saturated. ${a.taking.take === "place" ? "The band can be anywhere in the flat part." : `${full.length > 1 ? "Their values are" : "Its value is"} too low.`} Leave ${full.length > 1 ? "them" : "it"} out, or measure again with narrower slits.`] : []),
    ];
  }

  function ownTitle(a: Asking): string {
    const u = understand(set.own, sidesOf(a.asked).x);
    return "problem" in u ? "" : formulaText(u);
  }
  const titleOf = (a: Asking) => `${a.sort && `${flat(a.sort)}, `}${a.points ? (a.list.length > 1 ? `${a.list.length} tables` : flat(a.list[0].name)) : a.asked.taken.words.replace(/^the /, "").replace(/^./, (c) => c.toUpperCase())}, ${a.asked.relation === "own" ? ownTitle(a) : RELATIONS[a.asked.relation].replace(/^./, (c) => (a.asked.relation === "quench" ? c : c.toLowerCase()))}`;

  /** The settings with every choice of the program written out. */
  function settled(a: Asking): Settings {
    return { ...structuredClone(set), source: a.points ? "points" : "each", trace: a.list[0].id, all: a.points && a.list.length > 1, only: a.list.map((t) => t.id), kind: a.list[0].kind, take: a.taking.take, ...(a.taking.take === "peak" || a.taking.take === "tall" ? { peak: String(a.taking.at ?? ""), standard: String(a.taking.second?.at ?? "") } : { at: a.taking.at === undefined ? set.at : String(a.taking.at) }), what: a.what, unit: a.unit, relation: a.asked.relation, values: Object.fromEntries(a.rows.map((r) => [r.trace.id, r.text])) };
  }

  function forms(r: Answer): HTMLElement {
    const body = r.choices.map((c) => {
      const radio = el("input", { type: "radio", name: "form", checked: c.form === r.form });
      radio.setAttribute("aria-label", `Use ${c.name.toLowerCase()}`);
      radio.onchange = () => {
        set.form = c.form;
        again();
        answer.querySelector<HTMLInputElement>("input[type=radio]:checked")?.focus();
      };
      return el("tr", {}, el("td", {}, radio), ...[c.name, ...c.cells, c.verdict].map((v) => el("td", {}, rich(v))));
    });
    return table(["", ...r.heads, ""], body, "forms");
  }

  /** The numbers behind the plot, to copy, and a way to keep them. */
  function values(a: Asking, r: Answer | null): HTMLElement[] {
    const sorted = [...a.asked.readings].filter((q) => Number.isFinite(q.x) && Number.isFinite(q.y)).sort((p, q) => a.apart.indexOf(p.of ?? "") - a.apart.indexOf(q.of ?? "") || p.x - q.x);
    if (sorted.length < 2 || sorted.length > 400) return [];
    const x = a.what === "ph" ? "pH" : a.what === "other" ? a.asked.title || "x" : `${WHAT.find(([w]) => w === a.what)![1]}${a.unit && `, ${a.unit}`}`;
    const fitted = r?.fitted.length === sorted.length;
    const named = !a.points || a.list.some((t) => t.called);
    const { errors, given } = pointsOf(sorted, false);
    const head = [...(named ? ["Sample"] : []), x, a.asked.taken.label, ...(errors ? [given ? capital(ERROR_NAME[given]) : "Error"] : []), ...(fitted ? ["Fit", "Difference"] : [])];
    const rows = sorted.map((q, i) => [...(named ? [q.name] : []), figure(q.x, 6), figure(q.y, 5), ...(errors ? [q.error === undefined ? "" : figure(q.error, 3)] : []), ...(fitted ? [figure(r!.fitted[i], 5), figure(leftBy(q.y, r!.fitted[i]), 2)] : [])]);
    const box = el("details", { open: listOpen }, el("summary", {}, "The numbers"), ...copyable(head, rows, "numbers"));
    box.ontoggle = () => (listOpen = box.open);
    const merge = merges(sorted);
    // the points of a table are a trace already, but not their means
    if (a.points && !merge) return [box];
    const keep = el("button", { type: "button", id: "keep-series" }, `Keep the ${merge ? "means" : "points"} as a trace`);
    keep.onclick = () =>
      host.add([...new Set(sorted.map((q) => q.of))].map((of) => {
        const [mine, sort, label] = [sorted.filter((q) => q.of === of), of ?? a.sort, a.asked.taken.label.replace(/ \([^()]*\)$/, "")];
        const [from] = a.list;
        const name = a.points ? (a.list.length > 1 ? `Means of ${a.list.length} tables` : `${from.name}, means`) : sort ? `${sort}, ${label.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())}` : label;
        return {
          name, source: "Series", kind: a.points ? from.kind : "other", ...pointsOf(mine, merge), ...(!named && { called: undefined }), xUnit: "other", yUnit: "", xTitle: axisText(a), yTitle: a.asked.taken.label,
          taken: howTaken(a.asked.taken, (a.points ? a.list : mine).map((q) => q.name), a.asked.left, merge ? repeats(mine).map((q) => q.n) : []),
          ...(a.list.every((t) => t.recorded?.simulated) && { recorded: { simulated: true } }), warnings: [...cutOff(a), ...a.asked.before!, ...a.asked.doubts!],
        };
      }));
    return [box, keep];
  }
  const axisText = (a: Asking) => (a.what === "other" && !a.asked.title ? "" : axisTitle(a.asked));
  /** Whether there are repeats among these points, and they are to be drawn as their mean. */
  const merges = (points: Reading[]) => set.merge && repeats(points).some((g) => g.n > 1);

  /* ---------- the plot ---------- */

  function view(): View | null {
    const a = now();
    if (!a || a.clash) return null;
    const fit = solve(a);
    // points that can't be fitted are still worth seeing
    const r = typeof fit === "string" ? relate({ ...a.asked, relation: "none" }) : fit;
    if (typeof r === "string") return null;
    const { color } = host.look(a.list[0]);
    const merge = merges(r.points);
    const { errors, given = "given" } = pointsOf(r.points, merge);
    const bars = errors ? barsShow([given]) : "";
    const of = (list: { x: number; y: number }[]) => ({ x: Float64Array.from(list, (q) => q.x), y: Float64Array.from(list, (q) => q.y) });
    const drawn = (mine: Reading[], label: string, color: string): Series => {
      const { x, y, errors, called } = pointsOf(mine, merge);
      return { label, color, dash: "", x, y, names: called!.map(flat), ...(errors && { spread: errors, shows: given }), marks: x.length > 400 ? undefined : "points" };
    };
    const series = a.apart.length ? [...new Set(r.points.map((q) => q.of!))].map((v, i) => drawn(r.points.filter((q) => q.of === v), v, DISTINCT[i % DISTINCT.length])) : [drawn(r.points, merge ? (given === "sd" ? "Mean \u00b1 SD" : "Mean") : "Measured", color)];
    if (r.curve) series.push({ label: r.curveName, color: "#191919", dash: "", ...r.curve });
    const wanted = (a.asked.unknown ?? []).filter((q) => Number.isFinite(q.y));
    if (a.asked.relation === "line" && r.found.length && wanted.length) {
      const at = wanted.map((q) => ({ x: (q.y - (r.found[1]?.value ?? 0)) / r.found[0].value, y: q.y }));
      series.push({ label: wanted.length > 1 ? "Unknown samples" : wanted[0].name, color: DISTINCT[1] === color ? DISTINCT[0] : DISTINCT[1], dash: "", ...of(at), names: wanted.map((q) => flat(q.name)), marks: "points" });
    }
    return { series, xLabel: r.xLabel, yLabel: r.yLabel, high: r.high, ownUnit: true, caption: `${r.caption}${merge ? ` Points are means of repeats, and the ${bars}.` : bars && ` ${capital(bars)}.`}`, from: a.list };
  }

  /** A made-up titration of quantum dots with a quencher. */
  function example(): void {
    set = start();
    set.kind = "emission";
    host.add(exampleSeries());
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
      if (!of) return set;
      const a = now();
      // areas are those that the tool for chromatograms finds with its own settings
      return a ? { ...settled(a), ...(eluted(a.list) && { runs: runs.state() }) } : set;
    },
    load(saved) {
      set = taken(start(), saved);
      const { runs: found } = (saved ?? {}) as { runs?: unknown };
      if (found) runs.load(found);
      set.only = set.only.filter((v) => typeof v === "number");
      set.own = typedFrom(taken(untyped(), set.own));
      set.values = Object.fromEntries(Object.entries(set.values).filter(([, v]) => typeof v === "string"));
      set.old ||= typeof saved === "object" && saved !== null && !("old" in saved) && [...Object.values(set.values), set.from, set.to].some((v) => v.trim());
    },
    swap(next) {
      const was = set;
      set = (next as Settings | undefined) ?? start();
      return was;
    },
  };
}
