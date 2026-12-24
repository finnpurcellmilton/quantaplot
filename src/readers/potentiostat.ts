import { asElectric } from "../core/currents";
import { cyclesIn, rateIn, sweepsIn } from "../core/sweeps";
import { ReadError, tidy, type Recorded, type Spectrum } from "../core/types";
import { baseName, falling, left, rateText } from "./columns";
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

/** "SCE Saturated Calomel Electrode (0.241 V)" */
function electrode(said: string): string | undefined {
  const s = said.replace(/\s*\([\d.\s-]+V\)/i, "").trim();
  if (!s || /unspecified|none|\?/i.test(s)) return undefined;
  return /\bSCE\b|calomel/i.test(s) ? "SCE" : (/^(\S*Ag\/Ag\S*|Hg\/\S+|N?HE|SHE|RHE)\b/.exec(s)?.[1] ?? s);
}

export async function readPotentiostat(file: OpenFile, info: Info, source: string, how: Recorded | undefined): Promise<Spectrum[]> {
  const base = baseName(source);
  const said = info.experiment?.method?.parameters ?? {};
  const area = said.electrode_area?.value;
  const reference = typeof said.reference_electrode?.value === "string" ? electrode(said.reference_electrode.value) : undefined;
  const { scan: set, ...rest } = how ?? {};
  const recorded: Recorded = {
    ...rest,
    ...(typeof area === "number" && !DEFAULT_AREA.has(area) && { area: `${area} cm\u00b2` }),
    ...(reference && { reference }),
  };
  const out: Spectrum[] = [];
  for (const t of info.traces ?? []) {
    // the last one belongs to the check that Gamry makes while it records an impedance
    if (t.sample_count < 2 || (/^fracurve/i.test(t.name) && info.traces!.length > 1)) continue;
    const read = await channels(file, t);
    const made = plotted(read, `${t.name} ${info.experiment?.method?.name ?? ""}`);
    if (!made) continue;
    const rate = made.swept && (volts(set) ?? (read("time") && rateIn(read("time")!, made.x)));
    const [heldBack, word] = [/open circuit/i.test(t.name) && info.traces!.length > 1, info.traces!.length > 1 ? ` (${t.name.toLowerCase()})` : ""];
    const { x, y } = tidy(made.x, made.y);
    if (x.length < 2) continue;
    const s: Spectrum = {
      name: `${base}${/\bcurves?\b/i.test(word) ? "" : word}`, source, x, y, kind: "other", xUnit: "other", yUnit: "", xTitle: made.xTitle, yTitle: made.yTitle, warnings: [],
      recorded: { ...recorded, ...(rate && { scan: rateText(rate) }) },
      ...(heldBack && { hidden: true }),
    };
    const cycles = made.swept ? cyclesIn(made.x, made.y) : null;
    if (cycles) out.push(asElectric({ ...s, sweeps: cycles.sweeps, warnings: left(cycles.of) }));
    else {
      const sweeps = made.xTitle.startsWith("Z") ? sweepsIn(made.x, made.y) : null;
      out.push(asElectric(sweeps ? { ...s, sweeps } : made.swept ? { ...s, down: falling(made.x) } : s));
    }
  }
  if (!out.length) throw new ReadError(`This is a ${info.format.name} file, but there is no potential or current in it to plot.`);
  return out;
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

/** What to plot against what. */
function plotted(read: Read & { unit(name: string): string }, technique: string): { x: number[]; y: number[]; xTitle: string; yTitle: string; swept?: boolean } | null {
  const first = (names: string[]) => names.find((n) => read(n)?.some(Number.isFinite));
  const [e, i, z] = [first(POTENTIAL), first(CURRENT), first(["z_real"])];
  const frequency = read("frequency");
  if (z && frequency && !/modulo/i.test(technique) && frequency.filter((f) => f > 0).length > frequency.length / 2) {
    const [negative, other] = [read("z_imag_neg"), read("z_imag")];
    const y = negative ?? other?.map((v) => -v);
    if (!y) return null;
    const on = (v: number[]) => v.map((q, k) => (frequency[k] > 0 ? q : NaN));
    return { x: on(read(z)!), y: on(y), xTitle: "Z\u2032 (\u03a9)", yTitle: "\u2212Z\u2033 (\u03a9)" };
  }
  const time = read("time");
  // a time that counts from midnight or from an earlier step says nothing
  const begun = time?.find(Number.isFinite) ?? 0;
  const since = time?.map((v) => v - begun);
  const asTime = (n: string, what: string) => (since ? { x: since, y: read(n)!, xTitle: "Time (s)", yTitle: `${what} (${read.unit(n)})` } : null);
  if (!i) return e ? asTime(e, "Potential") : null;
  if (!e) return asTime(i, "Current");
  const [es, is] = [read(e)!, read(i)!];
  const [holdsI, holdsE] = [/galvano|potentiometry|constant current|battery|modulo|open circuit/i.test(technique), /amperometry|coulometry|potentiostatic/i.test(technique)];
  if (/voltammetry|linear sweep|\b(CV|LSV|CVA)\b/i.test(technique) || (!holdsI && !holdsE && time && isEven(time, es))) {
    return { x: es, y: is, xTitle: `Potential (${read.unit(e)})`, yTitle: `Current (${read.unit(i)})`, swept: true };
  }
  return holdsE || (!holdsI && !isHeld(is, 0.01) && isHeld(es, 0, 0.005)) ? asTime(i, "Current") : asTime(e, "Potential");
}
