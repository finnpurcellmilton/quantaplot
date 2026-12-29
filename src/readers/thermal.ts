import { list } from "../core/labels";
import { exoIn, programmeOf, rateText, rising, stageNames, turnsIn, type Ramp } from "../core/thermal";
import { ReadError, type Recorded, type Spectrum } from "../core/types";
import { KELVIN } from "../core/units";
import { baseName } from "./columns";
import { wholeTrace, type Info, type OpenFile, type TraceInfo } from "./openreadout";
import type { Collection, OfferSet } from "./sets";
import type { Grid } from "./table";
import { plainTables } from "./text";
import { isZip, openZip } from "./zip";

/*
 * Runs of thermal analysers: heat flow (DSC) and mass (TGA) against temperature. A file holds the whole run, with its
 * heating, cooling and holding. A curve is made of each part that was heated or cooled evenly. All makers' files are first
 * brought into one form, and `curvesOf` does the rest.
 */

type Numbers = ArrayLike<number>;
type Way = "up" | "down";

export interface Heat {
  y: Numbers;
  /** "W/g", "mW", "\u03bcV", "\u03bcV/mg", or nothing where the file doesn't say. */
  unit: string;
  /** What tells it from the main one, such as "reversing". */
  part?: string;
}

/** What was recorded in one go. */
export interface Run {
  name: string;
  source: string;
  /** In s. */
  t: Numbers | null;
  /** Of the sample, in \u00b0C. */
  T: Numbers;
  heat: Heat[];
  /** What is left, in %. */
  mass?: Numbers;
  /** Of the sample, in mg. */
  sample?: number;
  /** Which way heat that is set free points in these readings, where the file says it. */
  exo?: Way;
  /** Or how the program of this maker has it. */
  usual?: { way: Way; maker: string };
  /** Or what is likely for this kind of instrument. */
  likely?: Way;
  /** How the program of the instrument draws it, where that is something else. */
  drawn?: Way;
  recorded: Recorded;
  /** The rates in \u00b0C/min that the oven was told to heat and cool at. */
  told?: number[];
  warnings?: string[];
}

/** A temperature that was held for longer than this, in s, can be what the run was made for. */
const LONG = 300;
/** One between two heating runs that takes this long, in s, is worth looking at too. */
const LONGER = 600;
/** And this much, in %, that is lost while it is held says that it was. */
const LOST = 1;
/** Holding for this share of a whole run says so too. */
const MOSTLY = 0.6;
/** Up to this many curves are plotted without asking. */
const FEW = 8;

/** A mass as people write it: "9.96 mg". */
const milligrams = (v: number): string => `${Number(v.toPrecision(5))} mg`;
const isMass = (v: number | undefined): v is number => v !== undefined && Number.isFinite(v) && v > 0;

export function curvesOf(run: Run): Spectrum[] {
  // rows that were never filled hold nothing but zeros
  const empty = (i: number) => run.T[i] === 0 && run.heat.every((h) => !h.y[i]) && !run.mass?.[i];
  const good = Array.from({ length: run.T.length }, (_, i) => i).filter((i) => Number.isFinite(run.T[i]) && (!run.t || Number.isFinite(run.t[i])) && !empty(i));
  if (good.length < 3) return [];
  // some exports of a cooling run begin with its last reading
  if (run.t && run.t[good[0]] > run.t[good[good.length - 1]]) good.reverse();
  const pick = (v: Numbers) => Float64Array.from(good, (i) => v[i] ?? NaN);
  const [T, t] = [pick(run.T), run.t && pick(run.t)];
  const programme = t ? programmeOf(t, T) : turnsIn(T);
  const { holds } = programme;
  // an oven that is left to itself says little about the sample
  const ramps = programme.ramps.some((r) => r.even) ? programme.ramps.filter((r) => r.even) : programme.ramps;
  const heats = run.heat.map((h) => ({ ...h, y: pick(h.y) })).filter((h) => h.y.some((v) => v !== h.y[0] && Number.isFinite(v)));
  const mass = run.mass && pick(run.mass);
  const base: Recorded = { ...run.recorded, ...(isMass(run.sample) && { mass: milligrams(run.sample) }) };
  const both = heats.length > 0 && mass !== undefined;
  const out: Spectrum[] = [];

  const add = (kind: "dsc" | "tga", y: Float64Array, yUnit: string, stage: string, r: Pick<Ramp, "from" | "to" | "down">, rate: number | undefined, more: Partial<Spectrum>, part?: string) => {
    const { x, at } = rising(T, r.from, r.to, r.down);
    const own = [...at.keys()].filter((k) => Number.isFinite(y[at[k]]));
    if (own.length < 3) return;
    const said = [both && (kind === "dsc" ? "DSC" : "TGA"), part, stage].filter(Boolean).join(", ");
    out.push({
      name: said ? `${run.name} (${said})` : run.name,
      source: run.source,
      kind,
      x: Float64Array.from(own, (k) => x[k]),
      y: Float64Array.from(own, (k) => y[at[k]]),
      xUnit: "C",
      yUnit,
      ...(t && { clock: Float64Array.from(own, (k) => t[at[k]]) }),
      down: r.down,
      recorded: { ...base, ...(rate !== undefined && { scan: rateText(asTold(rate, run.told)!) }) },
      warnings: [],
      ...more,
    });
  };

  if (mass) {
    // heating runs that follow one another, also with a hold between them, are one curve
    const groups: Ramp[][] = [];
    programme.ramps.forEach((r, i) => {
      if (r.down) return;
      const before = groups.at(-1);
      if (before && !programme.ramps[i - 1].down) before.push(r);
      else groups.push([r]);
    });
    const told = groups.some((g) => g.some((r) => r.even)) ? groups.filter((g) => g.some((r) => r.even)) : groups;
    const whole = told.map((g) => ({ from: g[0].from, to: g[g.length - 1].to, down: false }));
    const stages = stageNames(whole);
    whole.forEach((r, i) => {
      const rates = new Set(told[i].map((q) => (q.rate === undefined ? undefined : rateText(asTold(q.rate, run.told)!))));
      add("tga", mass, "%", stages[i], r, rates.size === 1 ? told[i][0].rate : undefined, {});
    });
  }

  if (heats.length) {
    const each = heats[0].unit === "mW" && isMass(run.sample) ? heats[0].y.map((v) => v / run.sample!) : heats[0].y;
    const seen = exoIn(each, T, programme, heats[0].unit === "W/g" || each !== heats[0].y);
    // a thermobalance drifts by more than what warming the sample takes up
    const sure = seen !== null && seen.sure && !mass;
    const way = run.exo ?? (sure ? seen.way : (run.usual?.way ?? run.likely ?? seen?.way)) ?? "up";
    const warnings: string[] = [];
    if (!run.exo) {
      const turn = "If that is wrong, invert the heat flow under \u201cPrepare the data\u201d.";
      if (run.usual && sure && seen.way !== run.usual.way) warnings.push(`The file doesn\u2019t say which way exothermic peaks point. In the programs of ${run.usual.maker} they usually point ${run.usual.way}, but here the heat that warms the sample shows that they point ${way}. ${turn}`);
      else if (!run.usual && !sure) warnings.push(`The file doesn\u2019t say which way exothermic peaks point, so this is a guess. ${turn}`);
    }
    const stages = stageNames(ramps);
    heats.forEach((h, k) => {
      const perGram = h.unit === "mW" && isMass(run.sample);
      const by = (way === "up" ? 1 : -1) / (perGram ? run.sample! : 1);
      const y = h.y.map((v) => v * by);
      const unit = perGram ? "W/g" : h.unit;
      ramps.forEach((r, i) => add("dsc", y, unit, stages[i], r, r.rate, { exo: run.drawn ?? way, warnings, ...((k > 0 && h.part) && { hidden: true }) }, h.part));
      if (!t) return;
      const mostly = ramps.length === 0 || holds.reduce((s, q) => s + (t[q.to] - t[q.from] > LONG ? t[q.to] - t[q.from] : 0), 0) > MOSTLY * (t[t.length - 1] - t[0]);
      const left = mostly || k > 0 ? [] : notPlotted(t, T, holds, programme.ramps.filter((r) => !ramps.includes(r)));
      if (!mostly && !left.length) return;
      const whole = againstTime(run, [both && "DSC", !mostly && "whole run, against time"].filter(Boolean).join(", "), { kind: "dsc", y, yUnit: unit, exo: run.drawn ?? way, warnings, recorded: base, ...((!mostly || (k > 0 && h.part)) && { hidden: true }) }, t);
      const first = out.find((s) => s.kind === "dsc");
      if (left.length && whole.length && first) first.warnings = [...first.warnings, `The file also holds ${list(left)}, which ${left.length > 1 ? "aren\u2019t" : "isn\u2019t"} in ${ramps.length > 1 ? "these curves" : "this curve"}. The trace \u201c${whole[0].name}\u201d shows the whole run. It is hidden at first.`];
      out.push(...whole);
    });
  }

  if (t && mass) {
    const lost = holds.filter((h) => t[h.to] - t[h.from] > LONG).reduce((s, h) => s + Math.abs(mass[h.to] - mass[h.from]), 0);
    if (!out.some((s) => s.kind === "tga") || lost > LOST) out.push(...againstTime(run, both ? "TGA" : "", { kind: "tga", y: mass, yUnit: "%", recorded: base, warnings: [] }, t));
  }
  if (t && out.some((s) => s.xUnit === "mins")) out.push(...againstTime(run, "temperature", { kind: "temp", y: T, yUnit: "\u00b0C", recorded: base, warnings: [], ...(out.every((s) => s.xUnit !== "mins" || s.hidden) && { hidden: true }) }, t));
  for (const w of run.warnings ?? []) for (const s of out) s.warnings = [...s.warnings, w];
  return out;
}

/** What a run holds besides the curves that are made of it, in words: "25 min at 128 \u00b0C". */
function notPlotted(t: Float64Array, T: Float64Array, holds: { from: number; to: number }[], uneven: Ramp[]): string[] {
  const long = holds.filter((h) => t[h.to] - t[h.from] >= LONGER).map((h) => `${Math.round((t[h.to] - t[h.from]) / 60)} min at ${Math.round(T[(h.from + h.to) >> 1])} \u00b0C`);
  return [...long, ...uneven.map((r) => `${r.down ? "cooling" : "heating"} from ${Math.round(T[r.from])} to ${Math.round(T[r.to])} \u00b0C at an uneven rate`)];
}

/** The whole run against time, in min from its start. */
function againstTime(run: Run, part: string, s: Pick<Spectrum, "kind" | "y" | "yUnit" | "recorded" | "warnings"> & Partial<Spectrum>, t: Float64Array): Spectrum[] {
  const at = [...t.keys()].filter((i) => Number.isFinite(s.y[i]) && (i === 0 || t[i] >= t[i - 1]));
  if (at.length < 3) return [];
  return [{ ...s, name: part ? `${run.name} (${part})` : run.name, source: run.source, x: Float64Array.from(at, (i) => (t[i] - t[0]) / 60), y: Float64Array.from(at, (i) => s.y[i]), xUnit: "mins" }];
}

/** What the oven was told to do, where a file says it. A sample follows a little more slowly at first. */
const NEAR = 0.15;
function asTold(rate: number | undefined, told: number[] = []): number | undefined {
  const near = rate === undefined ? undefined : [...told].sort((a, b) => Math.abs(a - rate) - Math.abs(b - rate))[0];
  return near !== undefined && Math.abs(near - rate!) < NEAR * near ? near : rate;
}
/** "Ramp 10,00 \u00b0C/min to 150,00 \u00b0C", "Heat from 50.00\u00b0C to 130.00\u00b0C at 5.00\u00b0C/min" and "25\u00b0C/7.0(K/min)/50\u00b0C" */
export const ratesIn = (lines: string[]): number[] => [...new Set(lines.flatMap((l) => [...l.matchAll(/([\d.,]+)\s*\(?(?:\D?C|K)\/min/g)].map((m) => Number(m[1].replace(",", "."))).filter((v) => v > 0)))];

/** The curves of a file. Of very many, the user picks some. */
export function asCurves(runs: Run[]): Spectrum[] | Collection {
  const all = runs.flatMap(curvesOf);
  if (!all.length) throw new ReadError("No heat flow or mass that was recorded at a changing temperature was found in this file.");
  const main = all.filter((s) => !s.hidden);
  if (main.length <= FEW) return all;
  return { sets: [{ kind: "part", title: "Heating and cooling runs", about: "", ask: true, offers: main.map((s, i) => ({ name: s.name, detail: detailOf(s), points: s.x.length, first: i < 3, read: () => s })) }] };
}

const detailOf = (s: Spectrum): string => (s.xUnit === "mins" ? "against time" : `${Math.round(s.x[0])} to ${Math.round(s.x[s.x.length - 1])} \u00b0C${s.recorded?.scan ? `, ${s.recorded.scan}` : ""}`);

/** The mass that is left in %, from one in mg. That of the sample before the run is 100%, unless it can't be. */
function shareLeft(mg: Numbers, sample: number | undefined): { mass: Float64Array; sample?: number; warnings: string[] } {
  const first = Array.from(mg).find((v) => Number.isFinite(v) && v > 0) ?? NaN;
  const fits = isMass(sample) && Math.abs(first / sample - 1) < 0.1;
  const whole = fits ? sample : first;
  const warnings = isMass(sample) && !fits ? [`The file gives a sample mass of ${milligrams(sample)}, but the balance began at ${milligrams(first)}. The first reading was taken as 100%.`] : [];
  return { mass: Float64Array.from(mg, (v) => (100 * v) / whole), sample: whole, warnings };
}

/* ---------- tables, by the titles of their columns ---------- */

/** A column with what stands over it, the nearest first. */
export interface Column {
  heads: string[];
  v: Numbers;
}

const TIMES: [RegExp, number][] = [[/^min(ute)?s?\.?$/i, 60], [/^s(ec(ond)?s?\.?)?$/i, 1], [/^h(ours?|rs?)?$/i, 3600]];
const DEGREES = /^.{0,2}C$|^deg\.? ?C$|^celsius$/i;
const PER_GRAM = /^(m?W)\s*[/\u00b7 ]?\s*(m?g)\s*(\^?\{?[-\u2212\u207b][1\u00b9]\}?)?$/i;

/** The unit behind a title, such as "DSC/(mW/mg)", "Weight [%]" or "Temp./\u00b0C", and the title without it. */
function parted(s: string): [title: string, unit: string] {
  if (isUnit(s)) return ["", s.trim()];
  const m = /^(.*?)\s*\/?\s*[([]([^()[\]]*(?:\([^()]*\)[^()[\]]*)*)[)\]]\s*$/.exec(s) ?? /^(.*[^/\s])\s*\/\s*(\S+)$/.exec(s) ?? /^(.*?)(?:,\s*|\s+in\s+|\s+)(W\/g|mW\/mg|mW|%|mg|min|s|\u00b0C|K)$/.exec(s);
  return m && isUnit(m[2]) ? [m[1].trim(), m[2].trim()] : [s.trim(), ""];
}
const isUnit = (u: string): boolean => {
  const s = u.trim();
  return TIMES.some(([re]) => re.test(s)) || DEGREES.test(s) || /^(K|kelvin)$/i.test(s) || PER_GRAM.test(s) || /^(m|\u00b5|\u03bc|u)?W$|^(m|\u00b5|\u03bc|u|.)?V(\/mg)?$|^(w(t|eight)?\.?\s*-?)?%$|^%\s*\(?w.*$|^(m|\u00b5|\u03bc|u)?g$|^#$/i.test(s);
};

type Role = "time" | "temperature" | "programme" | "heat" | "mass" | "under";
interface Known {
  role: Role;
  unit: string;
  part?: string;
  /** What is left of its titles, which can name the sample. */
  rest: string;
}

/** Other quantities of thermal analysers, which aren't plotted. */
const ASIDE = /deriv|\bd\s*\w+\s*\/\s*d|\bDTG\b|\bDDSC\b|ampl|phase|\brate\b|differ|std|dev\b|set\s*-?point|capacity|\braw\b|balance|flange|heater|junction|refer|uncorrect|uncalib|gradient|purge|gas flow|sensit|pressure|loss|change|power|T4|step time/i;

/** "Exo Up", "Endo Up", "exo \u2191": the way in which a heat flow points, as titles have it. */
const POINTS = /[([,;\s-]*\b(exo|endo)(?:therm\w*)?\.?\s*[-:=]?\s*(up|down|\u2191|\u2193)(?!\w)\s*[)\]]?/i;
function pointsIn(s: string): Way | undefined {
  const m = POINTS.exec(s);
  return m ? (/exo/i.test(m[1]) === /up|\u2191/i.test(m[2]) ? "up" : "down") : undefined;
}

function known(heads: string[]): Known | null {
  const all = heads.map((h) => parted(h.replace(POINTS, "").trim()));
  const unit = all.map(([, u]) => u).find(Boolean) ?? all.map(([s]) => s).find(isUnit) ?? "";
  const titles = all.map(([s]) => s).filter((s) => s && !isUnit(s));
  const title = titles[0] ?? "";
  // the words that say what it is are taken out, and what is left over can be a sample
  const rest = (words: RegExp) => [title.replace(words, " ").replace(/\(?normali[sz]ed\)?|sample|unsubtracted/gi, " ").replace(/[\s_,:;()-]+/g, " ").trim(), ...titles.slice(1)].filter((s) => s && !QUANTITY.test(s)).join(" ");
  const is = (re: RegExp) => re.test(title);
  if (/^baseline (weight|heat flow)$/i.test(title)) return { role: "under", unit, rest: "" };
  if (is(ASIDE) && !/^unsubtracted/i.test(title)) return null;
  if (TIMES.some(([re]) => re.test(unit)) ? is(/^(time|zeit|t)\b/i) || !title : !unit && is(/^time$/i)) return { role: "time", unit, rest: titles.slice(1).filter((s) => !QUANTITY.test(s)).join(" ") };
  const warm = DEGREES.test(unit) || /^K/i.test(unit);
  if (warm || !unit) {
    if (is(/program(me)?\b.*temp|^Tr$/i)) return { role: "programme", unit, rest: "" };
    if (is(/temp|^T(s|_s)?$/i) || (warm && !title)) return { role: "temperature", unit, rest: rest(/(sample\s*)?temp(erature?)?\.?|^T(s|_s)?$/gi) };
  }
  if (warm || TIMES.some(([re]) => re.test(unit))) return null;
  const heat = /(total\s*)?heat\s*-?_?flow|\bDSC\b|\bHF\b|\bDTA\b|w\u00e4rmestrom/gi;
  if (is(new RegExp(heat.source, "i")) || PER_GRAM.test(unit)) {
    const part = /non-?\s?rev/i.test(title) ? "non-reversing" : /\brev/i.test(title) ? "reversing" : undefined;
    return /^(%|m?g)$/.test(unit) ? null : { role: "heat", unit, rest: rest(new RegExp(`${heat.source}|(non-?\\s?)?rev(ersing)?\\b`, "gi")), ...(part && { part }) };
  }
  const mass = /\b(relative|residual|remaining|sample)?\s*(weight|mass|masse|gewicht)\b|\bTGA?\b/gi;
  if (is(new RegExp(mass.source, "i")) && (unit === "" || /%|g$/.test(unit))) return { role: "mass", unit, rest: rest(mass) };
  if (/^(Value|Wert)$/i.test(title) && /^m?W$|%|g$/.test(unit)) return { role: /W$/.test(unit) ? "heat" : "mass", unit, rest: "" };
  return null;
}
const QUANTITY = /^(heat ?flow|dsc|tga?|weight|mass|temperature|time|exo\w*|endo\w*|up|down|\W*)$/i;

/** What a file says around its readings. */
export interface About {
  name?: string;
  sample?: number;
  exo?: Way;
  usual?: Run["usual"];
  recorded?: Recorded;
  told?: number[];
}

/** Is there a temperature here with a heat flow or a mass? */
export function isThermalTable(heads: string[][]): boolean {
  if (heads.some((h) => /magnet|\bmoment\b|\boersted\b|\(Oe\)|\bemu\b|resist/i.test(h[0] ?? ""))) return false;
  const roles = heads.map((h) => known(h)?.role);
  return (roles.includes("temperature") || roles.includes("programme")) && (roles.includes("heat") || roles.includes("mass"));
}

/** Runs in the columns of a table, which can stand beside one another. */
export function runsIn(columns: Column[], source: string, about: About = {}): Run[] {
  const groups: { k: Known; v: Numbers }[][] = [];
  for (const c of columns) {
    const k = known(c.heads);
    if (!k) continue;
    const mine = groups.at(-1);
    const again = mine && (k.role === "time" || k.role === "temperature") && mine.some((q) => q.k.role === k.role) && mine.some((q) => q.k.role === "heat" || q.k.role === "mass");
    if (!mine || again) groups.push([{ k, v: c.v }]);
    else mine.push({ k, v: c.v });
  }
  const exo = about.exo ?? columns.flatMap((c) => c.heads).map(pointsIn).find(Boolean);
  const runs = groups.flatMap((g) => runsOf(g, source, { ...about, ...(exo && { exo }) }));
  return apart(runs);
}

function runsOf(g: { k: Known; v: Numbers }[], source: string, about: About): Run[] {
  const all = (role: Role) => g.filter((q) => q.k.role === role);
  const warm = all("temperature")[0] ?? all("programme")[0];
  if (!warm) return [];
  const kelvin = /^K/i.test(warm.k.unit) || (!warm.k.unit && Math.min(...Array.from(warm.v).filter(Number.isFinite).slice(0, 5)) > 270 && /\(K\)|kelvin/i.test(warm.k.rest));
  const T = kelvin ? Float64Array.from(warm.v, (v) => v - KELVIN) : warm.v;
  // a run that begins at room temperature in kelvin
  const first = Array.from(warm.v).find(Number.isFinite) ?? NaN;
  const doubt = !kelvin && !warm.k.unit && first > 285 && first < 310 ? [`The file doesn\u2019t give the unit of the temperature, so \u00b0C was taken. It begins at ${Number(first.toPrecision(4))}, which would be room temperature in kelvin. If it is, add \u201c(K)\u201d to the title of that column and open the file again.`] : [];
  const clock = all("time")[0];
  const t = clock ? seconds(clock.v, clock.k.unit, T) : null;
  const under = all("under")[0]?.v;
  const base = about.name ?? baseName(source);
  const named = (rest: string) => rest || warm.k.rest || (clock?.k.rest ?? "");
  const samples = new Map<string, { heat: Heat[]; mass: { v: Numbers; unit: string }[] }>();
  for (const q of g) {
    if (q.k.role !== "heat" && q.k.role !== "mass") continue;
    const name = named(q.k.rest);
    if (!samples.has(name)) samples.set(name, { heat: [], mass: [] });
    const mine = samples.get(name)!;
    const v = under ? Float64Array.from(q.v, (y, i) => y - (Number.isFinite(under[i]) ? under[i] : 0)) : q.v;
    if (q.k.role === "mass") mine.mass.push({ v, unit: q.k.unit });
    else mine.heat.push(heatIn(v, q.k.unit, q.k.part));
  }
  const several = samples.size > 1;
  return [...samples].flatMap(([name, { heat, mass }]): Run[] => {
    const run = { name: name && (several || !about.name) ? name : base, source, t, T, recorded: about.recorded ?? {}, ...(about.exo && { exo: about.exo }), ...(about.usual && { usual: about.usual }), ...(about.told && { told: about.told }) };
    // one that is given for each gram already is better than one that isn't
    const main = heat.filter((h) => !h.part);
    const best = main.find((h) => h.unit === "W/g") ?? main[0];
    const heats = [...(best ? [best] : []), ...heat.filter((h) => h.part)];
    const extra = several ? [] : main.filter((h) => h !== best && h.unit === best?.unit && !/^(W\/g|mW)$/.test(h.unit));
    const made = massIn(mass, about.sample);
    const sample = made?.sample ?? about.sample;
    return [{ ...run, heat: heats, warnings: [...doubt, ...(made?.warnings ?? [])], ...(made && { mass: made.mass }), ...(isMass(sample) && { sample }) }, ...extra.map((h, i) => ({ ...run, warnings: doubt, name: `${run.name} ${i + 2}`, heat: [h], ...(isMass(sample) && { sample }) }))];
  });
}

function heatIn(v: Numbers, unit: string, part?: string): Heat {
  const more = part && { part };
  const times = (by: number) => (by === 1 ? v : Float64Array.from(v, (y) => y * by));
  const per = PER_GRAM.exec(unit);
  if (per) return { y: times((/^m/.test(per[1]) ? 1e-3 : 1) / (/^m/.test(per[2]) ? 1e-3 : 1)), unit: "W/g", ...more };
  if (/^mW$/.test(unit)) return { y: v, unit: "mW", ...more };
  if (/^W$/.test(unit)) return { y: times(1000), unit: "mW", ...more };
  if (/^[u\u00b5\u03bc]W$/.test(unit)) return { y: times(1e-3), unit: "mW", ...more };
  if (/^[^m]V(\/mg)?$/.test(unit)) return { y: v, unit: unit.endsWith("mg") ? "\u03bcV/mg" : "\u03bcV", ...more };
  return { y: v, unit: "", ...more };
}

function massIn(all: { v: Numbers; unit: string }[], sample: number | undefined): { mass: Float64Array; sample?: number; warnings: string[] } | null {
  // vapour can add to a sample, but not many times its mass
  all = all.filter(({ v }) => { const own = Array.from(v).filter(Number.isFinite); return Math.max(...own.slice(0, Math.max(3, own.length >> 4))) > 0.2 * own.reduce((a, b) => Math.max(a, b), 0); });
  if (!all.length) return null;
  const share = all.find((m) => m.unit.includes("%"));
  const grams = all.find((m) => /g$/.test(m.unit));
  const factor = grams ? (/^mg$/.test(grams.unit) ? 1 : /^g$/.test(grams.unit) ? 1000 : 1e-3) : 1;
  if (share) {
    // both together say how much 100% is
    const first = Array.from(share.v).find((q) => Number.isFinite(q)) ?? NaN;
    // a spreadsheet can keep 100% as 1
    if (first > 0.9 && first < 1.15) share.v = Float64Array.from(share.v, (q) => q * 100);
    const i = grams ? Array.from(share.v).findIndex((v, k) => v > 50 && grams.v[k] > 0) : -1;
    const whole = sample ?? (i >= 0 ? Number(((100 * factor * grams!.v[i]) / share.v[i]).toPrecision(5)) : undefined);
    return { mass: Float64Array.from(share.v), warnings: [], ...(isMass(whole) && { sample: whole }) };
  }
  if (grams) return shareLeft(Float64Array.from(grams.v, (v) => v * factor), sample);
  const v = Array.from(all[0].v);
  const first = v.find((q) => Number.isFinite(q) && q > 0) ?? NaN;
  // without a unit, what begins near 100 is a share, and what begins at 1 as well
  if (first > 90 && first < 115) return { mass: Float64Array.from(v), warnings: [] };
  return { mass: Float64Array.from(v, (q) => (100 * q) / first), warnings: ["The file doesn\u2019t say what the mass is in. Its first reading was taken as 100%."] };
}

/** Times in s. Without a unit, minutes are taken where the oven would be impossibly slow or fast otherwise. */
function seconds(v: Numbers, unit: string, T: Numbers): Float64Array {
  const by = TIMES.find(([re]) => re.test(unit))?.[1] ?? (() => {
    const n = Math.min(v.length, T.length) - 1;
    const perOne = Math.abs((T[Math.round(0.6 * n)] - T[Math.round(0.4 * n)]) / (v[Math.round(0.6 * n)] - v[Math.round(0.4 * n)]));
    return perOne > 1.5 ? 60 : 1;
  })();
  return Float64Array.from(v, (q) => q * by);
}

function filled(r: Run): Run {
  const good = Array.from({ length: r.T.length }, (_, i) => i).filter((i) => Number.isFinite(r.T[i]) && (!r.t || Number.isFinite(r.t[i])));
  if (good.length === r.T.length) return r;
  const own = (v: Numbers) => Float64Array.from(good, (i) => v[i]);
  return { ...r, T: own(r.T), t: r.t && own(r.t), heat: r.heat.map((h) => ({ ...h, y: own(h.y) })), ...(r.mass && { mass: own(r.mass) }) };
}

/** Tables that go on where the one before ended are parts of one run. */
export function joined(runs: Run[]): Run[] {
  const out: Run[] = [];
  // steps of different lengths that stand beside one another end in empty cells
  for (const r of runs.map(filled)) {
    const last = out.at(-1);
    const [end, start] = [last?.t?.[last.t.length - 1], r.t?.[0]];
    const alike = last && last.heat.length === r.heat.length && last.heat.every((h, i) => h.unit === r.heat[i].unit) && !last.mass === !r.mass;
    if (!last || !alike || end === undefined || start === undefined || !(start >= end - 1) || start - end > 3600) {
      out.push(r);
      continue;
    }
    const both = (a: Numbers, b: Numbers) => Float64Array.from([...Array.from(a), ...Array.from(b)]);
    out[out.length - 1] = { ...last, t: both(last.t!, r.t!), T: both(last.T, r.T), heat: last.heat.map((h, i) => ({ ...h, y: both(h.y, r.heat[i].y) })), ...(last.mass && { mass: both(last.mass, r.mass!) }) };
  }
  return out;
}

/* ---------- workbooks ---------- */

/** Readings that a column needs. */
const READINGS = 8;

/** Where the numbers of a column begin from this row on, or -1. Cells before the first reading of a signal can be empty. */
function beginning(v: Grid["columns"][number], start: number): number {
  for (let r = start; r < v.length; r++) {
    if (typeof v[r] !== "number") continue;
    let n = 0;
    for (let k = r; k < v.length && n < READINGS && typeof v[k] !== "string"; k++) if (typeof v[k] === "number") n++;
    if (n >= READINGS) return r;
  }
  return -1;
}

/** The runs in the sheets of a workbook, with the titles of the sheets that they were found in. */
export function thermalSets(grids: Grid[], source: string): { sets: OfferSet[]; taken: Set<Grid> } {
  const cell = (g: Grid, c: number, r: number) => String(g.columns[c]?.[r] ?? "").trim();
  // TRIOS lists the settings in a sheet of their own, and others put them over the readings
  const said = (key: RegExp): string | undefined => {
    for (const g of grids) for (let r = 0; r < Math.min(200, g.columns[0]?.length ?? 0); r++) if (key.test(cell(g, 0, r))) return cell(g, 1, r) || cell(g, 0, r).split(":").slice(1).join(":").trim();
    return undefined;
  };
  const [mass, exo, model, pan] = [said(/^#?(Sample Mass|SAMPLE MASS \/mg)\b/), said(/^(#?EXO\b|Exotherm Direction$)/), said(/^(#?INSTRUMENT:?|Instrument Type)$/), said(/^(Pan Type|#?TYPE OF CRUCIBLE:?)$/)];
  const ta = said(/^Trios version$/i) !== undefined;
  const about: About = {
    sample: parseFloat((mass ?? "").replace(",", ".")),
    ...(exo && { exo: /^-|down/i.test(exo) ? "down" as const : "up" as const }),
    ...(ta && { usual: { way: "up" as const, maker: "TA Instruments" } }),
    recorded: { ...((ta || model) && { instrument: `${ta ? "TA Instruments " : ""}${model?.replace(/^(DSC|TGA|SDT)(\d)/, "$1 $2") ?? "[model]"}` }), ...(pan && { crucible: pan }) },
  };
  const found: { grid: Grid; runs: Run[] }[] = [];
  /** The runs of one sheet, which can stand one below the other as well. */
  const runsOfSheet = (g: Grid, start: number): Run[] => {
    const at = g.columns.map((v) => beginning(v, start));
    const columns = g.columns.flatMap((v, c): { from: number; heads: string[] }[] => {
      if (at[c] < 0) return [];
      // what stands over the first numbers of the table, wherever this column begins
      const heads: string[] = [];
      // TRIOS writes the name of the step into the first row
      for (let r = at[c] - 1; r >= Math.max(start, ta ? 1 : 0) && heads.length < 3; r--) {
        if (typeof v[r] === "number") break;
        if (v[r] !== undefined && v[r] !== "") heads.push(String(v[r]).trim());
      }
      return [{ from: at[c], heads }];
    });
    if (!isThermalTable(columns.map((c) => c.heads))) return [];
    const from = Math.min(...columns.map((c) => c.from));
    const own = g.columns.filter((_, c) => at[c] >= 0);
    const to = Math.max(...own.map((v) => { const k = v.findIndex((q, r) => r > from + READINGS && typeof q === "string" && q !== ""); return k < 0 ? v.length : k; }));
    const runs = runsIn(own.map((v, c) => ({ heads: columns[c].heads, v: Float64Array.from({ length: to - from }, (_, r) => (typeof v[from + r] === "number" ? (v[from + r] as number) : NaN)) })), source, { ...about, told: ratesIn([g.title, cell(g, 0, 0)]) });
    if (!runs.length) return [];
    const more = runsOfSheet(g, to);
    if (!more.length && g.columns.some((v) => beginning(v, to) >= 0)) runs[0].warnings = [...(runs[0].warnings ?? []), `Another table in this sheet was not read. It is below row ${to}.`];
    // what stands below can go on where the table over it ended
    return more.length ? apart(joined([...runs, ...more])) : runs;
  };
  for (const g of grids) {
    const runs = runsOfSheet(g, 0);
    if (runs.length) found.push({ grid: g, runs });
  }
  if (!ta && !found.some((f) => f.runs.some((r) => r.T.length >= ROWS))) return { sets: [], taken: new Set() };
  const steps = found.length > 1 ? joined(found.flatMap((f) => f.runs)) : [];
  const one = steps.length === 1;
  // the sheet names a curve only where there are others
  const several = found.filter((f) => f.runs.some((r) => curvesOf(r).length)).length > 1;
  const sets = (one ? [{ title: baseName(source), runs: [{ ...steps[0], told: found.flatMap((f) => f.runs[0].told ?? []) }] }] : found.map((f) => ({ title: f.grid.title, runs: f.runs.map((r) => (several && r.name.startsWith(baseName(source)) ? { ...r, name: r.name.replace(baseName(source), () => f.grid.title) } : r)) }))).flatMap(({ title, runs }): OfferSet[] => {
    const curves = runs.flatMap(curvesOf);
    return curves.length ? [{ kind: "sheet", title, about: "", offers: curves.map((s) => ({ name: s.name, detail: detailOf(s), points: s.x.length, read: () => s })) }] : [];
  });
  return { sets, taken: new Set(sets.length ? [...found.map((f) => f.grid), ...(ta ? grids : [])] : []) };
}

/** Runs of one name are told apart by numbers. */
function apart(runs: Run[]): Run[] {
  const same = (r: Run) => runs.filter((q) => q.name === r.name);
  const names = runs.map((r) => (same(r).length > 1 ? `${r.name} ${same(r).indexOf(r) + 1}` : r.name));
  return runs.map((r, i) => ({ ...r, name: names[i] }));
}

/** A table that somebody made has a reading for every few degrees at least. Shorter ones are of something else, such as solubilities. */
const ROWS = 40;

/** A plain table of a temperature with a heat flow or a mass, or nothing where the text holds something else. */
export function plainThermal(text: string, source: string): Spectrum[] | Collection | null {
  if (!/temp|\bT\b|\bTs\b|\u00b0C/i.test(text.slice(0, 20000))) return null;
  const found = plainTables(text);
  if (!found || Math.max(...found.tables.map((t) => t.columns[0].v.length)) < ROWS || !found.tables.every((t) => isThermalTable(t.columns.map((c) => c.heads)))) return null;
  const said = found.around.join("\n");
  const mass = /\b(?:sample|initial)\s*(?:mass|weight|size)\s*(?:[([/]\s*mg\s*[)\]]?)?\s*[:=,;\t]\s*"?(\d+(?:[.,]\d+)?)[ \t]*(\w*)/i.exec(said);
  const exo = pointsIn(said);
  const about = { ...(mass && /^(mg)?$/.test(mass[2]) && { sample: Number(mass[1].replace(",", ".")) }), ...(exo && { exo }) };
  const several = found.tables.length > 1;
  const runs = apart(joined(found.tables.flatMap((t) => runsIn(t.columns, source, { ...about, ...(several && t.name && { name: t.name }) }))));
  if (found.notes.length && runs.length) runs[0].warnings = [...(runs[0].warnings ?? []), ...found.notes];
  const curves = runs.flatMap(curvesOf);
  return curves.length ? asCurves(runs) : null;
}

/* ---------- text exports ---------- */

const NETZSCH = /^#EXPORTTYPE\s*:/m;
const PYRIS = /^\s*\d+\)\s*(TGA|DSC|STA|DTA)\s?\d*\w?\s.*(Isothermal|Scan)/m;
/** "2) TGA Temperature Scan", also with the number of the model. */
const PART = /^\s*\d+\)\s*(TGA|DSC|STA|DTA)\s?\d*\w?\b/;
const UNIVERSAL = /^Nsig\t\s*\d/m;
const TRIOS = /^\[step\]\s*$/m;
/** Units in brackets, each under a title: "[#]  [s]  [mW]  [\u00b0C]". */
const BRACKETS = /^\s*\[#\]\s+(\[[^\]]*\]\s*){2,}$/;
const CURVES = /^Curve:\s*\r?\n\s*Index\s/m;
/** A line of titles that begins with a time, over one with their units. */
const STEPS = /^\s*"?Time"?\s*[;,\t].*(Temperature|Heat Flow).*\r?\n\s*"?(min|s|h)"?\s*[;,\t]/m;

export const isThermalText = (text: string): boolean =>
  NETZSCH.test(text) && /^##.*Temp/m.test(text) ? true : (PYRIS.test(text) && /^Filename:\t/m.test(text)) || (UNIVERSAL.test(text) && /^Sig1\t/m.test(text)) || (TRIOS.test(text) && /trios/i.test(text)) || CURVES.test(text) || STEPS.test(text) || (/\[#\]/.test(text.slice(0, 600)) && text.slice(0, 2000).split(/\r?\n/).some((l, i) => i > 0 && BRACKETS.test(l)) && /\[.{0,2}C\]/.test(text.slice(0, 2000)));

const cellsOf = (l: string, sep: string | RegExp): string[] => l.split(sep).map((c) => c.trim().replace(/^"(.*)"$/, "$1").trim());
const numberIn = (s: string | undefined, comma = false): number => {
  const c = (comma ? (s ?? "").replace(",", ".") : (s ?? "")).trim();
  return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(c) ? Number(c) : NaN;
};
/** The columns of the rows from a line on, as long as they hold numbers. */
function table(lines: string[], from: number, heads: string[][], sep: string | RegExp, comma = false): { columns: Column[]; end: number } {
  const columns: { heads: string[]; v: number[] }[] = heads.map((h) => ({ heads: h, v: [] }));
  let i = from;
  for (; i < lines.length; i++) {
    const cells = cellsOf(sep instanceof RegExp ? lines[i].trim() : lines[i], sep);
    if (!cells.some((c) => c !== "")) {
      if (lines[i + 1]?.trim()) continue;
      break;
    }
    const v = cells.map((c) => numberIn(c, comma));
    if (!v.some(Number.isFinite) || cells.some((c, k) => c !== "" && Number.isNaN(v[k]) && k < heads.length && !/^(-+|n\/?a|nan|inv\w*)$/i.test(c))) break;
    columns.forEach((c, k) => c.v.push(v[k] ?? NaN));
  }
  return { columns, end: i };
}

export function readThermalText(text: string, source: string): Spectrum[] | Collection {
  const lines = text.replace(/^\ufeff/, "").split(/\r\n|\n|\r/);
  const runs = NETZSCH.test(text) ? netzschText(lines, source) : PYRIS.test(text) ? pyris(lines, source) : UNIVERSAL.test(text) ? universal(lines, source) : CURVES.test(text) ? mettler(lines, source) : lines.slice(1, 40).some((l) => BRACKETS.test(l)) ? bracketed(lines, source) : trios(lines, source);
  return asCurves(runs);
}

function netzschText(lines: string[], source: string): Run[] {
  const at = lines.findIndex((l) => l.startsWith("##"));
  const said = new Map(lines.slice(0, at).flatMap((l) => {
    const m = /^#([^:]+):(.*)$/.exec(l);
    return m ? [[m[1].trim(), m[2].trim()] as [string, string]] : [];
  }));
  const sep = { SEMICOLON: ";", COMMA: ",", TAB: "\t", SPACE: /\s+/ }[said.get("SEPARATOR") ?? ""] ?? ";";
  const comma = said.get("DECIMAL") === "COMMA";
  const { columns } = table(lines, at + 1, cellsOf(lines[at].slice(2), sep).map((h) => [h]), sep, comma);
  const [exo, crucible, model] = [said.get("EXO"), said.get("TYPE OF CRUCIBLE"), said.get("INSTRUMENT")];
  return runsIn(columns, source, {
    sample: numberIn(said.get("SAMPLE MASS /mg"), comma),
    ...(exo && { exo: exo.startsWith("-") ? "down" : "up" }),
    usual: { way: "up", maker: "NETZSCH" },
    recorded: { ...(model && { instrument: model.startsWith("NETZSCH") ? model : `NETZSCH ${model}` }), ...(crucible && { crucible }) },
    told: ratesIn(lines.slice(0, at)),
  });
}

/** "nitrogen (45 ml/min)" */
const gasText = (gas: string, flow: string | undefined): string => `${gas.toLowerCase()}${flow && Number(flow) > 0 ? ` (${Number(flow)} mL/min)` : ""}`;

function pyris(lines: string[], source: string): Run[] {
  const first = lines.findIndex((l) => PART.test(l));
  const about = lines.slice(0, first);
  const find = (key: string) => about.find((l) => l.startsWith(`${key}:`))?.slice(key.length + 1).trim();
  // the gas and when it changed
  const gases: string[] = [];
  for (const l of about) {
    const m = /Switch the Gas to (.+?)(?: at ([\d.]+) ml\/min)?\s*$/i.exec(l);
    if (m && gases.at(-1) !== gasText(m[1], m[2])) gases.push(gasText(m[1], m[2]));
  }
  const firmware = lines.slice(first).map((l) => /^Firmware Version\t((?:TGA|DSC|STA)\s?\d+)/.exec(l)?.[1]).find(Boolean) ?? /^\s*\d+\)\s*((?:DSC|STA|TGA)\s?\d{3,4}\w?)\b/.exec(lines[first])?.[1];
  let heads: string[][] = [];
  const parts: Column[][] = [];
  for (let i = first; i < lines.length; i++) {
    if (!PART.test(lines[i])) continue;
    let k = i + 1;
    if (/Time/.test(lines[k] ?? "")) {
      const [a, b] = [cellsOf(lines[k], "\t"), cellsOf(lines[k + 1] ?? "", "\t")];
      heads = a.map((s, c) => {
        const title = `${s} ${b[c] ?? ""}`.replace(/\s+/g, " ").trim();
        return [/^time/i.test(title) ? "Time (min)" : /weight/i.test(title) ? `${title} (mg)` : /heat flow/i.test(title) ? `${title} (mW)` : title];
      });
      k += 2;
    }
    const got = table(lines, k, heads, "\t");
    parts.push(got.columns);
    i = got.end - 1;
  }
  if (!parts.length) throw new ReadError("This export of Pyris holds no readings.");
  const columns = heads.map((h, c) => ({ heads: h, v: parts.flatMap((p) => Array.from(p[c]?.v ?? [])) }));
  return runsIn(columns, source, {
    sample: parseFloat(find("Sample Weight") ?? ""),
    usual: { way: "down", maker: "PerkinElmer" },
    told: ratesIn(about),
    recorded: { instrument: `PerkinElmer ${firmware?.replace(/^(DSC|TGA|STA)\s?/, "$1 ") ?? "[model]"}`, ...(gases.length && { gas: gases.join(", then ") }) },
  });
}

function universal(lines: string[], source: string): Run[] {
  const said = (key: string) => lines.slice(0, 200).filter((l) => l.startsWith(`${key}\t`)).map((l) => l.slice(key.length + 1).trim());
  const n = Number(said("Nsig")[0]);
  const heads = Array.from({ length: n }, (_, i) => [said(`Sig${i + 1}`)[0] ?? ""]);
  let from = lines.findIndex((l) => /^StartOfData/.test(l)) + 1;
  if (!from) from = lines.findIndex((l, i) => i > n && l.trim() !== "" && l.trim().split(/\s+/).length === n && l.trim().split(/\s+/).every((c) => Number.isFinite(numberIn(c))));
  if (from < 1) throw new ReadError("This export of Universal Analysis holds no readings.");
  const { columns } = table(lines, from, heads, /\s+/);
  // rows with a time below zero only mark where a step began
  const clock = columns.find((c) => /^time/i.test(c.heads[0]))?.v ?? [];
  const real = columns.map((c) => ({ ...c, v: Array.from(c.v).filter((_, i) => !(clock[i] < 0)) }));
  return runsIn(real, source, { told: ratesIn(lines.slice(0, from - 1)), ...aboutTa({ instrument: said("Instrument")[0], size: said("Size")[0]?.replace("\t", " "), exotherm: said("Exotherm")[0], notes: said("Xcomment") }) });
}

/** What the header of Universal Analysis says. */
function aboutTa({ instrument, size, exotherm, notes }: { instrument?: string; size?: string; exotherm?: string; notes: string[] }): About {
  const note = (key: RegExp) => notes.map((s) => key.exec(s)?.[1]?.trim()).find(Boolean);
  const gas = /^(\w[\w ]*?)(?:\s+([\d.]+) ml\/min)?$/i.exec(note(/^Sample Gas:\s*(.+)$/i) ?? note(/^Gas1:\s*(.+)$/i) ?? "");
  const pan = note(/^Pan:\s*(.+)$/i);
  const model = instrument?.replace(/\s+V\d.*$/, "");
  return {
    sample: parseFloat(size ?? ""),
    exo: /down/i.test(exotherm ?? "") ? "down" : "up",
    recorded: { instrument: `TA Instruments ${model || "[model]"}`, ...(gas && !/^none$/i.test(gas[1]) && { gas: gasText(gas[1], gas[2]) }), ...(pan && { crucible: pan }) },
  };
}

function mettler(lines: string[], source: string): Run[] {
  const parts: { run: Run; heads: string }[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/^Curve:/.test(lines[i])) continue;
    const titles = lines[i + 1].trim().split(/\s+/);
    const units = lines[i + 2].trim().split(/\s+/);
    // the row counter has no unit
    const heads = titles.map((s, k) => [units[k - (titles.length - units.length)] ?? "", s].filter(Boolean));
    const { columns, end } = table(lines, i + 3, heads, /\s+/);
    const before = lines.slice(Math.max(0, i - 40), i);
    const at = before.findLastIndex((l) => /^SampleID:/.test(l));
    const m = /^\s*(.+?),\s*([\d.]+)\s*mg/.exec(before[at + 1] ?? "");
    const pan = lines.slice(end, end + 12);
    const lid = pan.findIndex((l) => /^LastKeyWD:/.test(l));
    const runs = runsIn(columns, source, { ...(m && { name: m[1], sample: Number(m[2]) }), usual: { way: "up", maker: "Mettler Toledo" }, recorded: { instrument: "Mettler Toledo [model]", ...(lid >= 0 && pan[lid + 1]?.trim() && { crucible: pan[lid + 1].trim() }) } });
    for (const run of runs) {
      // the mass and the heat flow of one run stand in curves of their own
      const mate = parts.find((p) => p.run.name === run.name && p.run.T.length === run.T.length && !!p.run.mass !== !!run.mass && p.run.T[0] === run.T[0]);
      if (mate) mate.run = { ...mate.run, ...(run.mass ? { mass: run.mass } : { heat: run.heat }) };
      else parts.push({ run, heads: titles.join() });
    }
    i = end - 1;
  }
  return parts.map((p) => p.run);
}

/** One table of STARe, whose titles can hold spaces: "Index   t   Heat Flow   Ts   Tr" over "[#]  [s]  [mW]  [\u00b0C]  [\u00b0C]". */
function bracketed(lines: string[], source: string): Run[] {
  const at = lines.findIndex((l) => BRACKETS.test(l));
  const [titles, units] = [lines[at - 1].trim().split(/\s{2,}|\t/), lines[at].trim().split(/\s+/)];
  const { columns } = table(lines, at + 1, titles.map((s, k) => [units[k] ?? "", s]), /\s+/);
  return runsIn(columns, source, { usual: { way: "up", maker: "Mettler Toledo" }, recorded: { instrument: "Mettler Toledo [model]" } });
}

/** Steps with a line of titles and one of units, one below the other, as TRIOS writes them. */
function trios(lines: string[], source: string): Run[] {
  const said = (key: RegExp) => lines.slice(0, 200).map((l) => key.exec(l)?.[1]?.trim()).find(Boolean);
  const runs: Run[] = [];
  const model = said(/^Instrument type[\t;,](.+)$/i) ?? said(/^Instrument name[\t;,]([^(\t;]+)/i);
  const [exo, pan] = [said(/^Exotherm Direction[\t;,](.+)$/i), said(/^Pan Type[\t;,](.+)$/i)];
  const about: About = {
    sample: parseFloat((said(/^Sample (?:Mass|Size)[\t;,](.+)$/i) ?? "").replace(",", ".")),
    ...(exo && { exo: /down/i.test(exo) ? "down" : "up" }),
    usual: { way: "up", maker: "TA Instruments" },
    recorded: { instrument: `TA Instruments ${model || "[model]"}`, ...(pan && { crucible: pan }) },
    told: ratesIn(lines.filter((l) => /\/min/.test(l))),
  };
  for (let i = 0; i + 2 < lines.length; i++) {
    const units = /^\s*"?(min|s|h)"?\s*([;,\t])/.exec(lines[i + 1]);
    if (!units || !/^\s*"?Time/i.test(lines[i])) continue;
    const sep = units[2];
    const [a, b] = [cellsOf(lines[i], sep), cellsOf(lines[i + 1], sep)];
    const comma = sep !== "," && /\d,\d/.test(lines[i + 2]);
    const { columns, end } = table(lines, i + 2, a.map((s, k) => [b[k] ?? "", s].filter(Boolean)), sep, comma);
    runs.push(...runsIn(columns, source, about));
    i = end - 1;
  }
  const whole = joined(runs);
  return whole.length === 1 ? [{ ...whole[0], name: baseName(source) }] : whole;
}

/* ---------- files that OpenReadout reads ---------- */

const HEAT = "heat_flow";
/** TRIOS has no names for these, only numbers: the share of the mass that is left. */
const SHARE_LEFT = "signal_1a29d150";

export function isThermalFile(info: Info): boolean {
  if ((info.traces ?? []).some((t) => t.extra?.kind === "trios_step") && UNNAMED.test(info.experiment?.instrument?.model ?? "") && !(info.traces ?? []).some((t) => t.channels.some((c) => c.name === HEAT || c.name === "weight"))) throw new ReadError(`TRIOS didn\u2019t say which of the signals in this file is the heat flow or the mass. That is so for runs with a modulated temperature. ${instead("TRIOS")}`);
  const names = (t: TraceInfo) => t.channels.map((c) => c.name);
  return (info.traces ?? []).some((t) => (t.extra?.kind === "thermal_analysis" && names(t).some((n) => n === "dsc_signal" || n === "mass" || n === HEAT || n === "weight")) || (t.extra?.kind === "trios_step" && names(t).some((n) => n === HEAT || n === "weight") && !names(t).includes("angular_frequency")));
}

/** What to do with a file whose readings nobody has worked out yet. */
const instead = (program: string): string => `Export the run from ${program} as text or to Excel, and open that instead.`;
/** Runs in which TRIOS wrote the heat flow without saying which signal it is, such as those with a modulated temperature. */
const UNNAMED = /^(Discovery )?(DSC|TGA|SDT)(\d|\b)/i;

/** What to say about files of thermal analysers that can't be read, or nothing for others. */
export function cannotRead(bytes: Uint8Array, message: string): string | undefined {
  if (/^\0*Netzsch TA file/i.test(String.fromCharCode(...bytes.subarray(0, 24)))) return `This file is in an older format of NETZSCH, which can\u2019t be read yet. ${instead("Proteus")}`;
  if (/trios/i.test(message) && /generation/i.test(message)) return `This file was saved by an older version of TRIOS, which can\u2019t be read yet. ${instead("TRIOS")}`;
  return undefined;
}

export async function readThermal(file: OpenFile, info: Info, source: string, bytes: Uint8Array): Promise<Spectrum[] | Collection> {
  const all = info.traces!.filter((t) => t.sample_count > 2);
  const read = async (t: TraceInfo) => {
    const d = await wholeTrace(file, t);
    if (d.truncated) throw new ReadError("The whole run could not be read from this file.");
    return (name: string): Float64Array | undefined => {
      const c = t.channels.find((q) => q.name === name);
      const v = c && d.channels.find((q) => q.index === c.index)?.samples;
      return v && Float64Array.from(v, (q) => q ?? NaN);
    };
  };
  if (!all.length) throw new ReadError("This file holds the settings of a run, but no readings.");
  const run = all[0].extra?.kind === "trios_step" ? await triosFile(file, all, source, info, read) : info.format.id.startsWith("netzsch") ? await netzschFile(file, all, source, info, read, bytes) : await universalFile(file, all[0], source, info, read);
  return asCurves([run]);
}

/** From the steps of the method. */
const toldRates = (info: Info): number[] => {
  const v: unknown = info.experiment?.method?.parameters?.method_steps?.value;
  return ratesIn(texts(v));
};

type Read = (t: TraceInfo) => Promise<(name: string) => Float64Array | undefined>;
const sampleMass = (info: Info): number | undefined => {
  const v = info.experiment?.method?.parameters?.sample_mass?.value;
  return typeof v === "number" ? v : undefined;
};

/** The parts of what the file says that OpenReadout has no names for. */
export async function vendorOf(file: OpenFile, key?: string): Promise<Record<string, unknown>> {
  const { vendor } = (await file.info({ view: "full", provenance: false })) as Info & { vendor?: Record<string, unknown> };
  return ((key ? vendor?.[key] : vendor) ?? {}) as Record<string, unknown>;
}
const texts = (v: unknown): string[] => (Array.isArray(v) ? v : [v]).filter((s): s is string => typeof s === "string");

async function universalFile(file: OpenFile, t: TraceInfo, source: string, info: Info, read: Read): Promise<Run> {
  const get = await read(t);
  const said = await vendorOf(file, "ta");
  const about = aboutTa({ instrument: texts(said.Instrument)[0], size: texts(said.Size)[0], exotherm: texts(said.Exotherm)[0], notes: texts(said.Xcomment) });
  const [clock, T] = [get("time"), get("temperature")];
  if (!clock || !T) throw new ReadError("This run holds no temperatures.");
  const sample = sampleMass(info) ?? about.sample;
  const unit = (name: string) => t.channels.find((c) => c.name === name)?.unit ?? "";
  const heat = ([[HEAT, undefined], ["reversing_heat_flow", "reversing"], ["rev_heat_flow", "reversing"], ["nonreversing_heat_flow", "non-reversing"], ["nonrev_heat_flow", "non-reversing"]] as const).flatMap(([name, part]) => {
    const y = get(name);
    return y ? [heatIn(y, unit(name), part)] : [];
  });
  const grams = get("weight") ?? get("mass");
  // files that the program numbers by itself have the sample inside
  const id = info.experiment?.sample as { name?: string } | undefined;
  const name = /\.\d{3}$/.test(source) && id?.name?.trim() && /^data\b/i.test(baseName(source)) ? `${id.name.trim()} (${source})` : baseName(source);
  const made = grams && massIn([{ v: grams, unit: unit(get("weight") ? "weight" : "mass") }], sample);
  return { name, source, t: clock, T, heat, told: toldRates(info), ...(about.exo && { exo: about.exo }), recorded: about.recorded ?? {}, ...(isMass(sample) && { sample }), ...(made && { mass: made.mass, sample: made.sample, warnings: made.warnings }) };
}

async function triosFile(file: OpenFile, steps: TraceInfo[], source: string, info: Info, read: Read): Promise<Run> {
  const said = await vendorOf(file, "trios");
  // some versions write it in mg, and some in kg
  const given = parseFloat((texts(said.samplesize)[0] ?? "").replace(",", "."));
  const size = given < 1e-3 ? given * 1e6 : given;
  const [t, T, heat, weight, share]: number[][] = [[], [], [], [], []];
  const shareOf = (s: TraceInfo) => s.channels.find((c) => c.name.startsWith(SHARE_LEFT))?.name ?? "";
  for (const s of steps) {
    const get = await read(s);
    const [a, b, h, w, p] = [get("time"), get("temperature"), get(HEAT), get("weight"), get(shareOf(s))];
    if (!a || !b) continue;
    // rows that were never filled lie at the ends of a step
    const filled = (i: number) => b[i] !== 0 || (h?.[i] ?? 0) !== 0 || (w?.[i] ?? 0) !== 0;
    for (let i = 0; i < a.length; i++) {
      if (!filled(i)) continue;
      t.push(a[i]);
      T.push(b[i]);
      // a real reading is never exactly zero
      heat.push(h?.[i] ? h[i] * 1000 : NaN);
      weight.push(w?.[i] ? w[i] * 1e6 : NaN);
      share.push(p ? p[i] : NaN);
    }
  }
  const has = (v: number[]) => v.some((q) => Number.isFinite(q) && q !== 0);
  const made = has(weight) ? shareLeft(weight, isMass(size) ? size : undefined) : has(share) ? { mass: Float64Array.from(share), sample: isMass(size) ? size : undefined, warnings: [] } : null;
  const pan = texts(said.pantype)[0]?.trim();
  const model = info.experiment?.instrument?.model;
  return {
    name: baseName(source), source, t, T, told: toldRates(info),
    heat: has(heat) ? [{ y: heat, unit: "mW" }] : [],
    exo: "up",
    recorded: { instrument: `TA Instruments ${model?.replace(/^(DSC|TGA|SDT)(\d)/, "$1 $2") ?? "[model]"}`, ...(pan && !/^none$/i.test(pan) && { crucible: pan }) },
    ...(isMass(size) && { sample: size }),
    ...(made && { mass: made.mass, warnings: made.warnings, ...(isMass(made.sample) && { sample: made.sample }) }),
  };
}

async function netzschFile(file: OpenFile, all: TraceInfo[], source: string, info: Info, read: Read, bytes: Uint8Array): Promise<Run> {
  const main = all.find((t) => t.extra?.run === "sample") ?? all[0];
  const blank = all.find((t) => t.extra?.run === "correction" && t !== main);
  const [get, under] = [await read(main), blank && (await read(blank))];
  const [clock, T] = [get("time"), get("sample_temperature")];
  if (!clock || !T) throw new ReadError("This run holds no temperatures.");
  /** The run with an empty crucible at the same moment. */
  const lessBlank = (name: string): Float64Array | undefined => {
    const [y, tb, b] = [get(name), under?.("time"), under?.(name)];
    if (!y || !tb || !b) return y;
    let k = 1;
    return y.map((v, i) => {
      while (k < tb.length - 1 && tb[k] < clock[i]) k++;
      return v - (b[k - 1] + ((b[k] - b[k - 1]) * (Math.min(clock[i], tb[tb.length - 1]) - tb[k - 1])) / (tb[k] - tb[k - 1] || 1));
    });
  };
  const sample = sampleMass(info);
  const volts = lessBlank("dsc_signal");
  const { s, drawn, dta } = volts ? await insideOf(bytes) : {};
  // the balance of these is set to zero when the run begins
  const change = lessBlank("mass");
  const warnings: string[] = [];
  if (change && !isMass(sample)) warnings.push("The file doesn\u2019t say how heavy the sample was, so its mass can\u2019t be shown.");
  if (volts && !change) warnings.push("The heat flow is as the sensor gave it. NETZSCH\u2019s Proteus also corrects it for the few seconds that the sensor lags behind, so peaks can lie up to 1 \u00b0C later here at 10 \u00b0C/min. Export the curve as text from Proteus to have that correction.");
  const flow = (["purge_flow_1", "purge_flow_2", "protective_flow"] as const).flatMap((n) => get(n)?.[Math.floor(clock.length / 2)] ?? []).reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);
  const [model, crucible] = [info.experiment?.instrument?.model, texts((await vendorOf(file)).crucible)[0]?.trim()];
  return {
    name: baseName(source), source, t: clock, T,
    heat: volts ? [s ? { y: volts.map((v, i) => v / s(T[i])), unit: "mW" } : { y: volts, unit: "\u03bcV" }] : [],
    ...(change && isMass(sample) && { mass: change.map((v) => (100 * (sample + v)) / sample) }),
    // which way the sensor points is written nowhere. In a DSC and with a DTA sensor it was down so far, and up in a thermobalance with DSC
    likely: dta || !change ? "down" : "up",
    ...(drawn && { drawn }),
    recorded: { instrument: model ? (/^NETZSCH/.test(model) ? model.replace(/_/g, " ") : /^STA/.test(model) ? `NETZSCH ${model.replace(/^(STA)\s?(\d+)\s?(F\d).*$/, "$1 $2 $3")}` : `NETZSCH ${model}`) : "NETZSCH [model]", ...(flow > 0 && { gas: `[gas] (${Math.round(flow)} mL/min)` }), ...(crucible && { crucible }) },
    ...(isMass(sample) && { sample }),
    warnings,
  };
}

/** The numbers of the curve that says how many \u00b5V a mW gives, by their places in the file. */
const CONSTANTS = [0x4f, 0x50, 0x51, 0x52, 0x53, 0xc3];
/** What stands between the number of a constant and its value. */
const BEFORE = [0x04, 0, 0, 1, 0, 0, 0, 0x0c, 0, 0x17, 0xfc, 0xff, 0xff, 0x04, 0x80, 0x01];

/** What OpenReadout leaves out: the sensitivity, and the title of the axis, "DSC /(mW/mg) exo+", with the way in which it is drawn. */
async function insideOf(bytes: Uint8Array): Promise<{ s?: ((T: number) => number) | null; drawn?: Way; dta?: boolean }> {
  if (!isZip(bytes)) return {};
  const zip = openZip(bytes);
  const [settings, view] = [await zip.read("Streams/stream_1.table"), await zip.read("Streams/stream_6.table")];
  return { s: settings && constantsIn(settings), ...(view && titleIn(view)) };
}

export function titleIn(b: Uint8Array): { drawn?: Way; dta?: boolean } {
  const [e, x, o] = [101, 120, 111];
  for (let i = 40; i < b.length - 7; i++) {
    if (b[i] !== e || b[i + 1] || b[i + 2] !== x || b[i + 3] || b[i + 4] !== o || b[i + 5]) continue;
    const sign = b[i + 6];
    if (sign !== 0x2b && sign !== 0x2d) continue;
    const before = String.fromCharCode(...Array.from({ length: 20 }, (_, k) => b[i - 40 + 2 * k]));
    if (/D(SC|TA) /.test(before)) return { drawn: sign === 0x2b ? "up" : "down", dta: /DTA /.test(before) };
  }
  return {};
}

/**
 * The sensitivity of a NETZSCH calorimeter in \u00b5V/mW at a temperature: (P2 + P3 z + P4 z\u00b2 + P5 z\u00b3) exp(\u2212z\u00b2) with
 * z = (T \u2212 P0)/P1. Null where the file has none, or where it wasn't calibrated.
 */
export function constantsIn(b: Uint8Array): ((T: number) => number) | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const find = (id: number, from: number, to: number): number => {
    for (let i = from; i < Math.min(to, b.length - BEFORE.length - 5); i++) if (b[i] === id && BEFORE.every((q, k) => b[i + 1 + k] === q)) return i;
    return -1;
  };
  const p: number[] = [];
  let at = 0;
  for (const [k, id] of CONSTANTS.entries()) {
    const i = find(id, at, k ? at + 2000 : b.length);
    // older files have no cubic term
    if (i < 0) {
      if (k === CONSTANTS.length - 1) p.push(0);
      else return null;
      continue;
    }
    p.push(v.getFloat32(i + 1 + BEFORE.length, true));
    at = i + 1;
  }
  const [p0, p1, p2, p3, p4, p5] = p;
  if (!p.every(Number.isFinite) || p1 === 0 || !(p2 > 0)) return null;
  return (T) => {
    const z = (T - p0) / p1;
    return (p2 + p3 * z + p4 * z ** 2 + p5 * z ** 3) * Math.exp(-(z ** 2));
  };
}
