import { asElectric, referenceFrom } from "../core/currents";
import { cyclesIn, rateIn } from "../core/sweeps";
import { ReadError, tidy, type Recorded, type Spectrum } from "../core/types";
import { baseName, falling, left, rateText, strictlyMonotonic } from "./columns";
import { batteryTrace } from "./battery";
import { beginnings, impedanceSpectrum } from "./impedance";
import { isEven, isHeld } from "./electrode";
import { wholeTrace, type Info, type OpenFile, type TraceInfo } from "./openreadout";

/*
 * Files of BioLogic and Gamry, as OpenReadout reads them: a channel each for the time, the potential, the current and
 * more. What was done says which of them belong together.
 */

export const isPotentiostat = (info: Info): boolean => (info.traces ?? []).some((t) => t.extra?.kind === "electrochemistry");

const POTENTIAL = ["ewe", "ewe_mean", "potential", "v"];
const CURRENT = ["current_mean", "current", "i"];

/** Areas that the programs fill in when nobody types one. */
const DEFAULT_AREA = new Set([0, 0.001, 1]);

export async function readPotentiostat(file: OpenFile, info: Info, source: string, how: Recorded | undefined): Promise<Spectrum[]> {
  const base = baseName(source);
  const said = info.experiment?.method?.parameters ?? {};
  const area = said.electrode_area?.value;
  const reference = said.reference_electrode?.value;
  const { scan: set, ...rest } = how ?? {};
  const recorded: Recorded = {
    ...rest,
    ...(typeof area === "number" && !DEFAULT_AREA.has(area) && { area: `${area} cm\u00b2` }),
    ...(typeof reference === "string" && referenceFrom(reference)),
  };
  const out: Spectrum[] = [];
  for (const t of info.traces ?? []) {
    // the last one belongs to the check that Gamry makes while it records an impedance
    if (t.sample_count < 2 || (/^fracurve/i.test(t.name) && info.traces!.length > 1)) continue;
    const read = await channels(file, t);
    const technique = `${t.name} ${info.experiment?.method?.name ?? ""}`;
    const cells = impedances(read, technique, `${base}${info.traces!.filter((q) => q.channels.some((c) => c.name === "z_real")).length > 1 ? ` (${t.name.toLowerCase()})` : ""}`, source, recorded);
    if (cells.length) {
      out.push(...cells);
      continue;
    }
    const cell = battery(read, technique, `${base}${info.traces!.length > 1 ? ` (${t.name.toLowerCase()})` : ""}`, source, recorded);
    if (cell) {
      out.push(cell);
      continue;
    }
    const made = plotted(read, technique);
    if (!made) continue;
    const rate = made.swept && (volts(set) ?? (read("time") && rateIn(read("time")!, made.x)));
    const [heldBack, word] = [/open circuit/i.test(t.name) && info.traces!.length > 1, info.traces!.length > 1 ? ` (${t.name.toLowerCase()})` : ""];
    const { x, y } = tidy(made.x, made.y);
    const lost = made.xTitle.startsWith("Z") ? ["The frequencies of this impedance are not in the file, so it can only be drawn. No circuit can be fitted to it."] : [];
    if (x.length < 2) continue;
    const s: Spectrum = {
      name: `${base}${/\bcurves?\b/i.test(word) ? "" : word}`, source, x, y, kind: "other", xUnit: "other", yUnit: "", xTitle: made.xTitle, yTitle: made.yTitle, warnings: lost,
      recorded: { ...recorded, ...(rate && { scan: rateText(rate) }) },
      ...(heldBack && { hidden: true }),
    };
    const cycles = made.swept ? cyclesIn(made.x, made.y) : null;
    if (cycles) out.push(asElectric({ ...s, sweeps: cycles.sweeps, warnings: left(cycles.of) }));
    else {
      out.push(asElectric(made.swept ? { ...s, down: falling(made.x) } : s));
    }
  }
  if (!out.length) throw new ReadError(`This is a ${info.format.name} file, but there is no potential or current in it to plot.`);
  return out;
}

/** The scan rate that was set, which EC-Lab writes at the top of its text files. Where the steps of a method have different ones, the readings have to tell. */
export function rateAtTop(bytes: Uint8Array): Pick<Recorded, "scan"> {
  const top = new TextDecoder("latin1").decode(bytes.subarray(0, 20_000));
  const said = (what: string) => [...new Set([...top.matchAll(new RegExp(`^${what} {2,}(\\S.*)$`, "gm"))].flatMap((m) => m[1].trim().split(/\s+/)))];
  const [rates, units] = [said("dE/dt"), said("dE/dt unit")];
  return top.startsWith("EC-Lab ASCII FILE") && rates.length === 1 && units.length === 1 ? { scan: `${Number(rates[0].replace(",", "."))} ${units[0]}` } : {};
}

/** "0.1 V/s" as a number */
function volts(set: string | undefined): number | undefined {
  const m = /^([\d.eE+-]+) (m?)V\/s$/.exec(set ?? "");
  return m && Number(m[1]) > 0 ? Number(m[1]) * (m[2] ? 1e-3 : 1) : undefined;
}

type Read = (name: string) => number[] | undefined;

/** Every channel by its name. Gamry writes each cycle as a table of its own, and they follow one another. */
async function channels(file: OpenFile, t: TraceInfo): Promise<Read & { unit(name: string): string }> {
  const all = new Map<string, number[]>(t.channels.map((c) => [c.name, []]));
  const counts = t.extra?.sweep_sample_counts as number[] | undefined;
  for (let sweep = 0; sweep < t.sweep_count; sweep++) {
    const d = await wholeTrace(file, t, sweep);
    if (d.truncated) throw new ReadError("The whole recording could not be read from this file.");
    const n = counts?.[sweep] ?? t.sample_count;
    for (const c of t.channels) {
      const v = d.channels.find((q) => q.index === c.index)?.samples ?? [];
      const mine = all.get(c.name)!;
      for (let i = 0; i < n; i++) mine.push(v[i] ?? NaN);
    }
  }
  const read = ((name: string) => all.get(name)) as Read & { unit(name: string): string };
  read.unit = (name) => t.channels.find((c) => c.name === name)?.unit ?? "";
  return read;
}

/** The impedance spectra in a recording, one for each time that the frequencies were gone through. */
function impedances(read: Read & { unit(name: string): string }, technique: string, name: string, source: string, recorded: Recorded): Spectrum[] {
  const [f, re, neg, im] = ["frequency", "z_real", "z_imag_neg", "z_imag"].map(read);
  if (!f || !re?.some(Number.isFinite) || !(neg ?? im) || /modulo/i.test(technique) || f.filter((v) => v > 0).length <= f.length / 2) return [];
  const at = f.flatMap((v, i) => (v > 0 && Number.isFinite(re[i]) && (re[i] !== 0 || (neg ?? im)![i] !== 0) ? [i] : []));
  const volts = POTENTIAL.map(read).find((v) => v?.some((q) => Number.isFinite(q) && q !== 0));
  const from = beginnings(at.map((i) => f[i]));
  const parts = from.map((a, k) => at.slice(a, from[k + 1])).filter((p) => p.length > 3);
  const means = parts.map((p) => (volts ? (p.reduce((a, i) => a + volts[i], 0) / p.length).toFixed(2) : "NaN"));
  const byVolts = means.every((v) => v !== "NaN") && new Set(means).size === parts.length;
  return parts.map((p, k) => impedanceSpectrum({ name: parts.length < 2 ? name : byVolts ? `${name}, ${means[k].replace("-", "\u2212")} V` : `${name} (${k + 1})`, f: p.map((i) => f[i]), re: p.map((i) => re[i]), im: p.map((i) => (neg ? neg[i] : -im![i])) }, source, recorded));
}

/** A battery that was charged and discharged. Some files give the charge of each reading in place of the current. */
function battery(read: Read & { unit(name: string): string }, technique: string, name: string, source: string, recorded: Recorded): Spectrum | null {
  const [time, dq] = [read("time"), read("dq")];
  const volts = POTENTIAL.map(read).find((v) => v?.some(Number.isFinite));
  const i = CURRENT.find((n) => read(n)?.some(Number.isFinite));
  if (SWEPT.test(technique) || !time || !volts || !(i || (dq && read.unit("dq") === "mA\u00b7h"))) return null;
  const t = Float64Array.from(time, (v) => v / 3600);
  const by = i ? (read.unit(i) === "mA" ? 1e-3 : 1) : 1e-3;
  const amps = i ? Float64Array.from(read(i)!, (v) => v * by) : Float64Array.from(dq!, (v, k) => (k && t[k] > t[k - 1] ? (v * by) / (t[k] - t[k - 1]) : 0));
  const charge = read.unit("charge") === "mA\u00b7h" && read("charge");
  return batteryTrace({ name, source, t, volts: Float64Array.from(volts), amps, counts: charge ? [[Float64Array.from(charge, (v) => v / 1000)]] : [], both: !/battery|limitation|modulo bat/i.test(technique), ...(Object.keys(recorded).length && { recorded }) });
}

const SWEPT = /voltammetry|linear sweep|\b(CV|LSV|CVA)\b/i;

/** What to plot against what. */
function plotted(read: Read & { unit(name: string): string }, technique: string): { x: number[]; y: number[]; xTitle: string; yTitle: string; swept?: boolean } | null {
  const first = (names: string[]) => names.find((n) => read(n)?.some(Number.isFinite));
  const [e, i, z] = [first(POTENTIAL), first(CURRENT), first(["z_real"])];
  const [neg, im] = [read("z_imag_neg"), read("z_imag")];
  // an impedance that lost its frequencies can still be drawn, unless they are what stands in the first of its columns
  if (z && !read("frequency") && (neg ?? im) && !strictlyMonotonic(read(z)!)) return { x: read(z)!, y: neg ?? im!.map((v) => -v), xTitle: "Z\u2032 (\u03a9)", yTitle: "\u2212Z\u2033 (\u03a9)" };
  const time = read("time");
  // a time that counts from midnight or from an earlier step says nothing
  const begun = time?.find(Number.isFinite) ?? 0;
  const since = time?.map((v) => v - begun);
  const asTime = (n: string, what: string) => (since ? { x: since, y: read(n)!, xTitle: "Time (s)", yTitle: `${what} (${read.unit(n)})` } : null);
  if (!i) return e ? asTime(e, "Potential") : null;
  if (!e) return asTime(i, "Current");
  const [es, is] = [read(e)!, read(i)!];
  const [holdsI, holdsE] = [/galvano|potentiometry|constant current|battery|modulo|open circuit/i.test(technique), /amperometry|coulometry|potentiostatic/i.test(technique)];
  if (SWEPT.test(technique) || (!holdsI && !holdsE && time && isEven(time, es))) {
    return { x: es, y: is, xTitle: `Potential (${read.unit(e)})`, yTitle: `Current (${read.unit(i)})`, swept: true };
  }
  return holdsE || (!holdsI && !isHeld(is, 0.01) && isHeld(es, 0, 0.005)) ? asTime(i, "Current") : asTime(e, "Potential");
}
