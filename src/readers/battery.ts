import { halvesIn, passedIn } from "../core/battery";
import type { Recorded, Spectrum } from "../core/types";
import { baseName } from "./columns";
import { numberFrom, surelyIn, type Mark } from "./numbers";
import type { OfferSet } from "./sets";
import type { Grid } from "./table";

/*
 * What battery cyclers write: a row for every reading, with the time, the voltage, the current and the charge so far.
 * Each maker calls them by other names. Together they give one trace, the voltage against the time, that knows its current.
 */

type Numbers = ArrayLike<number>;
type Role = "time" | "step" | "volts" | "amps" | "charge" | "discharge" | "capacity" | "specific" | "state";
interface Column {
  role: Role;
  /** What its values are multiplied by, for hours, V, A and Ah. Times without a unit, and those of a clock, have none. */
  by?: number;
  /** Of two columns for the same, the one with the higher rank is taken. */
  rank?: number;
}

const HOURS: Record<string, number> = { s: 1 / 3600, sec: 1 / 3600, second: 1 / 3600, seconds: 1 / 3600, min: 1 / 60, minutes: 1 / 60, h: 1, hr: 1, hour: 1, hours: 1, ms: 1 / 3.6e6 };
const PARTS: Record<string, number> = { "": 1, m: 1e-3, u: 1e-6, "\u00b5": 1e-6, "\u03bc": 1e-6, n: 1e-9, k: 1e3 };
/** "mA" in A, "mV" in V or "mA.h" in Ah, or nothing where it is another unit. */
function scaleOf(unit: string, of: "A" | "V" | "Ah"): number | undefined {
  const m = /^([mun\u00b5\u03bck]?)(A|V|Ah)$/.exec(unit.replace(/[\s.\u00b7*-]/g, "").replace(/hr?s?$/i, "h"));
  return m?.[2] === of ? PARTS[m[1]] : undefined;
}

/** What a column holds by its title, or null for one that isn't needed. */
export function columnOf(title: string): Column | null {
  const t = title.replace(/^[~\s]+/, "").replace(/_/g, " ").trim();
  const m = /^(.*?)\s*(?:[[(]([^\])]*)[\])]|\/\s*([^/]*))\s*$/.exec(t);
  // "Spec. Cap. / mAh/g" has a stroke in its unit
  const per = /^(.*?)\s*\/\s*(mA\.?h\/g)$/.exec(t);
  const [name, unit] = per ? [per[1], per[2]] : m ? [m[1], (m[2] ?? m[3]).trim()] : [t, ""];
  const n = name.toLowerCase().replace(/[\s.-]+/g, " ").trim();
  // Maccor has the units as names
  const own = /^(m?)amp( ?hrs?|s)$/.exec(n);
  if (own) return own[2] === "s" ? { role: "amps", by: PARTS[own[1]] } : { role: "capacity", by: PARTS[own[1]] };
  if (/^(step type|state|status|md|mode|command|step name)$/.test(n)) return { role: "state" };
  const time = /^((test|total|cumulative|elapsed|run|tot) ?)?time$/.exec(n);
  if (time || /^(step ?time|t step)$/.test(n)) return { role: time ? "time" : "step", by: HOURS[unit.toLowerCase()], rank: time?.[1] ? 1 : 0 };
  const volts = scaleOf(unit, "V") ?? (unit === "" && /^(volts|voltage)$/.test(n) ? 1 : undefined);
  if (volts && /^(e ?cell|cell voltage|volts|voltage|u|v|potential|e ?we|<ewe>|e)$/.test(n)) return { role: "volts", by: volts, rank: /^e ?we|^<ewe|^e$/.test(n) ? 0 : 1 };
  const amps = scaleOf(unit, "A");
  if (amps && /^(<?i>?|current)$/.test(n)) return { role: "amps", by: amps };
  if (/mA\.?h\/g/i.test(unit)) return /^(spec|specific|spe) ?cap(a?city)?$|^specap$/.test(n) ? { role: "specific", by: 1 } : null;
  const ah = scaleOf(unit, "Ah") ?? (unit === "" && /^ah\b/.test(n) ? 1 : undefined);
  if (ah === undefined || /\b(spec|specific|dq|dqm)\b/.test(n)) return null;
  const [out, into] = [/d(is)? ?ch(ar)?g|cap ?d$/.test(n), /(^|[^s])ch(ar)?g|cap ?c$/.test(n.replace(/d(is)? ?ch(ar)?g\w*/g, ""))];
  return { role: out === into ? "capacity" : out ? "discharge" : "charge", by: ah, rank: /step|half|charge discharge|charge\/discharge/.test(n) ? 0 : 1 };
}

/** A time such as "0d 00:01:30.00", "27:46:40" or 90, in hours or in the unit of the column. */
function timeOf(c: string | number | undefined, by: number, mark: Mark): number {
  if (typeof c === "number") return c * by;
  const m = /^\s*(?:(\d+)\s*d\s*)?(\d+):(\d{1,2}):(\d{1,2}(?:[.,]\d*)?)\s*$/.exec(c ?? "");
  return m ? 24 * Number(m[1] ?? 0) + Number(m[2]) + Number(m[3]) / 60 + Number(m[4].replace(",", ".")) / 3600 : valueOf(c, mark) * by;
}
function valueOf(c: string | number | undefined, mark: Mark): number {
  if (typeof c === "number") return c;
  if (!c?.trim()) return NaN;
  const v = Number(c);
  return Number.isNaN(v) ? numberFrom(c, mark) : v;
}

/** Time goes on where the clock of a step or of another run begins again. A clock that was put back by a few seconds stands still instead. */
function unbroken(t: Float64Array): Float64Array {
  let [gone, last] = [0, t[0]];
  return t.map((v) => {
    if (v < last / 2) [gone, last] = [gone + last, v];
    else last = Math.max(last, v);
    return last + gone;
  });
}

/** What a step was for, by its name: "CC DChg", "D" or "Discharge". */
const wayOf = (s: unknown): number => (typeof s !== "string" ? 0 : /^\s*d\s*$|d(is)?[-\s]?ch(ar)?g/i.test(s) ? -1 : /^\s*c\s*$|ch(ar)?g/i.test(s) ? 1 : 0);

/**
 * Does a current above zero discharge this battery? It takes a higher voltage to charge one than it gives with the same
 * charge in it. Where it was never charged and discharged over the same range, its voltage rises while it is charged.
 */
function isTurned(x: Numbers, y: Numbers, amps: Numbers): boolean {
  const { passed } = passedIn(x, amps);
  const [low, high] = [passed.reduce((a, b) => Math.min(a, b)), passed.reduce((a, b) => Math.max(a, b))];
  const bins = Array.from({ length: 50 }, () => ({ up: [0, 0], down: [0, 0] }));
  let rise = 0;
  for (let i = 1; i < y.length; i++) {
    if (!amps[i] || Math.sign(amps[i]) !== Math.sign(amps[i - 1])) continue;
    rise += Math.sign(amps[i]) * (y[i] - y[i - 1]);
    const q = bins[Math.min(49, Math.floor((50 * (passed[i] - low)) / (high - low || 1)))][amps[i] > 0 ? "up" : "down"];
    q[0] += y[i];
    q[1]++;
  }
  const both = bins.filter((b) => b.up[1] && b.down[1]);
  return (both.length ? both.reduce((s, b) => s + b.up[0] / b.up[1] - b.down[0] / b.down[1], 0) : rise) < 0;
}

/** Most of the charge flows at the current that was set, as no sweep of the potential has it. */
const HELD = 0.4;
function isHeldIn(x: Float64Array, y: Float64Array, amps: Float64Array, passed: Float64Array): { held: boolean; ways: number } {
  const { halves } = halvesIn({ x, y, cycling: { amps, passed, counted: false } });
  let [steady, whole] = [0, 0];
  for (const h of halves) for (let i = Math.max(1, h.from); i <= h.to; i++) {
    const d = Math.abs(passed[i] - passed[i - 1]);
    whole += d;
    if (Math.abs(Math.abs(amps[i]) - h.amps) < 0.02 * h.amps) steady += d;
  }
  return { held: whole > 0 && steady > HELD * whole, ways: new Set(halves.map((h) => h.up)).size };
}

/** No battery that is tested in a laboratory has a voltage as high as this. */
const PACK = 1000;

/** What a cycler recorded, with a value for each of its readings. */
export interface Recording {
  name: string;
  source: string;
  /** In h, unless `loose` says that its unit isn't known. */
  t: Float64Array;
  loose?: boolean;
  volts: Float64Array;
  /** In A. */
  amps: Float64Array;
  /** Which way the current went, 1 for a charge, where the steps say it. */
  ways?: number[];
  /** What counts the charge, in Ah: one column, or what went in and what came out. The best comes first. */
  counts: ([Float64Array] | [Float64Array, Float64Array])[];
  /** It is a battery's only if it was charged and discharged, as the current is held for other reasons too. */
  both?: boolean;
  recorded?: Recorded;
}

/** A battery's voltage against the time, or null where this is no such recording. */
export function batteryTrace(r: Recording): Spectrum | null {
  const good = Array.from(r.t.keys()).filter((i) => Number.isFinite(r.t[i]) && Number.isFinite(r.volts[i]) && Number.isFinite(r.amps[i]));
  if (good.length < 5) return null;
  const pick = (v: Numbers) => Float64Array.from(good, (i) => v[i]);
  let t = unbroken(pick(r.t));
  let [y, raw] = [pick(r.volts), pick(r.amps)];
  const counts = r.counts.map((c) => c.map((v) => pick(v).map((q) => (Number.isFinite(q) ? q : 0))) as [Float64Array] | [Float64Array, Float64Array]);
  const warnings: string[] = [];
  const highest = y.reduce((a, b) => Math.max(a, b));
  if (highest > PACK) {
    y = y.map((v) => v / 1000);
    warnings.push(`The file calls its voltages volts, but the highest is ${Math.round(highest)}, which no battery has. They were read as millivolts.`);
  }
  // some programs write every current above zero, and say what it did in another column, or count both ways apart
  const pair = counts.find((c) => c.length === 2);
  const grew = pair && Array.from(raw, (_, i) => (i ? Math.sign(Math.max(0, pair[0][i] - pair[0][i - 1]) - Math.max(0, pair[1]![i] - pair[1]![i - 1])) : 0));
  const named = r.ways ? pick(r.ways) : grew?.includes(1) && grew.includes(-1) ? grew : undefined;
  const amps = raw.map((v, i) => (named?.[i] ? named[i] * Math.abs(v) : v));
  if (r.loose) {
    // the charge that was counted tells the unit of the time
    const c = counts[0];
    const unit = c && [1 / 3600, 1 / 60, 1].find((by) => passedIn(t.map((v) => v * by), amps, c).counted);
    if (!unit) return null;
    t = t.map((v) => v * unit);
  }
  const x = t.map((v) => v - t[0]);
  if (!named && isTurned(x, y, amps)) {
    for (let i = 0; i < amps.length; i++) amps[i] = -amps[i] || 0;
    warnings.push("The file gives a current above zero while the battery is discharged. Here it is above zero while the battery is charged.");
  }
  const tried = counts.map((c) => passedIn(x, amps, c));
  const { passed, counted } = tried.find((c) => c.counted) ?? passedIn(x, amps);
  if (!counted && tried.length) warnings.push("The capacities in this file don\u2019t agree with its currents and times, so they were calculated from these.");
  const { held, ways } = isHeldIn(x, y, amps, passed);
  if (!(named?.some((w) => w !== 0) || held) || !(ways === 2 || (ways === 1 && !r.both && (counts.length > 0 || named)))) return null;
  return { name: r.name, source: r.source, kind: "bat", x, y, xUnit: "h", yUnit: "V", cycling: { amps, passed, counted }, ...(r.recorded && { recorded: r.recorded }), warnings };
}

/* ---------- tables ---------- */

type Cell = string | number | undefined;
/** The places of what is needed, or null where something is missing. */
function placesOf(titles: string[]): (Partial<Record<Role, number>> & { columns: (Column | null)[] }) | null {
  const columns = titles.map((t) => (t.length < 60 ? columnOf(t) : null));
  const at = (role: Role) => {
    let best = -1;
    columns.forEach((c, i) => c?.role === role && (best < 0 || (c.rank ?? 0) > (columns[best]!.rank ?? 0)) && (best = i));
    return best < 0 ? undefined : best;
  };
  const places = Object.fromEntries((["time", "step", "volts", "amps", "charge", "discharge", "capacity", "specific", "state"] as Role[]).map((r) => [r, at(r)])) as Partial<Record<Role, number>>;
  return (places.time ?? places.step) === undefined || places.volts === undefined || places.amps === undefined ? null : { ...places, columns };
}

function fromTable(p: NonNullable<ReturnType<typeof placesOf>>, cells: (c: number) => Cell[], mark: Mark, name: string, source: string, recorded?: Recorded): Spectrum | null {
  const read = (c: number | undefined) => (c === undefined ? undefined : Float64Array.from(cells(c), (v) => valueOf(v, mark) * p.columns[c]!.by!));
  const clock = (p.time ?? p.step)!;
  const times = cells(clock);
  const unit = p.columns[clock]!.by;
  const clocked = times.some((v) => typeof v === "string" && v.includes(":"));
  const t = Float64Array.from(times, (v) => timeOf(v, unit ?? 1, mark));
  const [into, out, one, specific] = [read(p.charge), read(p.discharge), read(p.capacity), read(p.specific)];
  const counts: Recording["counts"] = [...(into && out ? [[into, out] as [Float64Array, Float64Array]] : []), ...(one ? [[one] as [Float64Array]] : [])];
  // the capacity for each gram says how many there are
  const best = one && specific ? one.reduce((m, v, i) => (Math.abs(v) > Math.abs(one[m]) && specific[i] ? i : m), 0) : -1;
  const mass = best >= 0 && specific![best] ? Number(((1e6 * one![best]) / specific![best]).toPrecision(4)) : 0;
  return batteryTrace({
    name, source, t, volts: read(p.volts)!, amps: read(p.amps)!, counts,
    ...(unit === undefined && !clocked && { loose: true }),
    ...(p.state !== undefined && { ways: cells(p.state).map(wayOf) }),
    ...((recorded || mass > 0) && { recorded: { ...recorded, ...(mass > 0 && { mass: `${mass} mg` }) } }),
  });
}

const bare = (c: string): string => c.trim().replace(/^"(.*)"$/, "$1").trim();
/** The first line can name the maker. */
const MAKERS: [RegExp, string][] = [[/Basytec Battery Test System/i, "BaSyTec battery test system"], [/^.{0,40}\bNovonix\b/is, "Novonix battery cycler"], [/^BT-Lab ASCII/, "BioLogic [model] battery cycler"], [/\bMaccor\b/, "Maccor [model] battery cycler"]];

/** The recording of a battery cycler in a text, or null where it is something else. */
export function readBatteryText(all: string, source: string): Spectrum[] | null {
  const top = all.slice(0, 60_000);
  // OpenReadout knows these better
  if (/^\s*EC-Lab ASCII FILE|^EXPLAIN\s/i.test(top) || !/volt|potential|ecell|ewe|\bU\s*[[(]/i.test(top)) return null;
  const heads = top.split(/\r\n|\n|\r/).slice(0, 400);
  for (let i = 0; i < heads.length; i++) {
    for (const sep of ["\t", ";", ","]) {
      const titles = heads[i].split(sep).map(bare);
      if (titles.length < 3) continue;
      const p = placesOf(titles);
      if (!p) continue;
      const needed = (["time", "step", "volts", "amps", "charge", "discharge", "capacity", "specific", "state"] as Role[]).flatMap((r) => p[r] ?? []);
      const columns = new Map<number, string[]>(needed.map((c) => [c, []]));
      // in old files of Neware, the rows of a step and of a cycle stand between those of its readings, further to the left
      const lines = all.split(/\r\n|\n|\r/);
      const empty = (lines[i + 1] ?? "").split(sep).slice(0, titles.findIndex(Boolean)).some((c) => c.trim()) ? 0 : titles.findIndex(Boolean);
      for (let k = i + 1; k < lines.length; k++) {
        const cells = lines[k].split(sep);
        if (cells.length <= Math.max(p.volts!, p.amps!) || cells.slice(0, empty).some((c) => c.trim())) continue;
        for (const c of needed) columns.get(c)!.push(bare(cells[c] ?? ""));
      }
      const mark: Mark = sep === "," ? "." : (surelyIn([p.volts!, p.amps!].flatMap((c) => columns.get(c)!.slice(0, 2000))) ?? ".");
      const maker = MAKERS.find(([q]) => q.test(top.slice(0, 2000)))?.[1];
      const t = fromTable(p, (c) => columns.get(c)!, mark, baseName(source), source, maker ? { instrument: maker } : undefined);
      return t && [t];
    }
  }
  return null;
}

/** The recordings in the sheets of a workbook. Arbin goes on in another sheet where one is full. */
export function batterySets(grids: Grid[], source: string): { sets: OfferSet[]; taken: Set<Grid> } {
  const taken = new Set<Grid>();
  const found: { title: string; titles: string[]; p: NonNullable<ReturnType<typeof placesOf>>; parts: { grid: Grid; from: number }[] }[] = [];
  for (const grid of grids) {
    for (let r = 0; r < 30; r++) {
      const titles = grid.columns.map((c) => (typeof c[r] === "string" ? (c[r] as string).trim() : ""));
      const p = placesOf(titles);
      if (!p) continue;
      const title = grid.title.replace(/_\d+$/, "");
      const before = found.find((f) => f.title === title && f.titles.join() === titles.join());
      if (before) before.parts.push({ grid, from: r + 1 });
      else found.push({ title, titles, p, parts: [{ grid, from: r + 1 }] });
      break;
    }
  }
  const sets = found.flatMap(({ title, p, parts }): OfferSet[] => {
    const cells = (c: number) => parts.flatMap(({ grid, from }) => {
      const long = Math.max(...grid.columns.map((q) => q.length));
      return Array.from({ length: Math.max(0, long - from) }, (_, i) => grid.columns[c][from + i] as Cell);
    });
    const t = fromTable(p, cells, ".", found.length > 1 ? `${baseName(source)} (${title})` : baseName(source), source);
    if (!t) return [];
    for (const { grid } of parts) taken.add(grid);
    return [{ kind: "sheet", title, about: "Battery cycling", offers: [{ name: t.name, detail: "", points: t.x.length, first: true, read: () => t }] }];
  });
  return { sets, taken };
}
