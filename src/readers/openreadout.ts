import { ReadError, tidy, type Kind, type Recorded, type Spectrum } from "../core/types";
import { doubtsOfTimes } from "./chemstation";
import { eclipseSettings, isEclipse } from "./cary";
import { guessUnit, isOtherQuantity, positionOf, timeScale } from "./columns";
import { fromDatamax } from "./datamax";
import { fromPerkin, fromPerkinBlocks, isLuminescence, type Block } from "./perkin";
import { isPotentiostat, rateAtTop, readPotentiostat } from "./potentiostat";
import { hasRuns, readRuns } from "./chromatography";
import type { Collection, OfferSet } from "./sets";
import { readDts } from "./sizer";
import { isThermalFile, readThermal, vendorOf } from "./thermal";
import { missing, shortTables } from "./trouble";

/* The parts of OpenReadout's JSON that are used here. */
interface Axis {
  quantity?: string;
  unit?: string;
  irregular?: boolean;
  channel?: number;
  first: number;
  step?: number;
}
export interface TraceInfo {
  index: number;
  name: string;
  sample_count: number;
  sweep_count: number;
  channels: { index: number; name: string; unit?: string; extra?: { wavelength_nm?: number } }[];
  extra?: { axis?: Axis; axis_labels?: string[]; x_mode?: string; data_type?: string; y_quantity?: string; spectrum_names?: string[]; spectrum_titles?: string[]; title?: string; [more: string]: unknown };
}
export interface Info {
  path?: string;
  format: { id: string; name: string };
  traces?: TraceInfo[];
  tables?: { index: number; name: string; row_count: number }[];
  /** Readings with more than one dimension. */
  images?: { name: string }[];
  /** Runs of a mass spectrometer. */
  spectra?: { scan_count: number; instrument?: { manufacturer?: string; model?: string }; extra?: Record<string, unknown> }[];
  experiment?: {
    sample?: { id?: string };
    instrument?: { vendor?: string; model?: string };
    method?: { name?: string; parameters?: Record<string, { value?: string | number; unit?: string } | undefined> };
  };
}
interface TraceData {
  truncated: boolean;
  channels: { index: number; samples: (number | null)[] }[];
}
interface TableData {
  columns: string[];
  rows: unknown[][];
  /** Columns that hold words. */
  texts?: Record<string, (string | undefined)[]>;
}
interface Scans {
  scans: { ms_level?: number; rt_s?: number; total_ion_current?: number }[];
}
export interface OpenFile {
  info(o?: { view?: "full"; provenance?: boolean }): Promise<Info>;
  trace(i: number, o: { sweep: number; maxSamples: number; firstSample?: number }): Promise<TraceData>;
  table(i: number, o: { maxRows: number }): Promise<TableData>;
  scans(o: { run: number; offset: number; limit: number }): Promise<Scans>;
  close(): void;
}
export interface Engine {
  open(bytes: Uint8Array, o: { name: string }): Promise<OpenFile>;
}

/** All readings of a trace. Those of a long recording come in several parts. */
export async function wholeTrace(file: OpenFile, t: Pick<TraceInfo, "index" | "sample_count">, sweep = 0): Promise<TraceData> {
  const d = await file.trace(t.index, { sweep, maxSamples: t.sample_count });
  let n = d.channels[0]?.samples.length ?? 0;
  while (d.truncated && n > 0 && n < t.sample_count) {
    const more = await file.trace(t.index, { sweep, firstSample: n, maxSamples: t.sample_count - n });
    const got = more.channels[0]?.samples.length ?? 0;
    if (!got) break;
    d.channels = d.channels.map((c) => ({ ...c, samples: c.samples.concat(more.channels.find((q) => q.index === c.index)?.samples ?? []) }));
    n += got;
  }
  return { ...d, truncated: d.truncated && n < t.sample_count };
}

let engine: Promise<Engine> | null = null;

/** OpenReadout is 17 MB, so it is fetched only when a file needs it. */
export function loadEngine(): Promise<Engine> {
  engine ??= (async () => {
    const url = new URL("vendor/openreadout/index.js", document.baseURI).href;
    const m = await import(/* @vite-ignore */ url);
    await m.load();
    return m as Engine;
  })();
  engine.catch(() => (engine = null));
  return engine;
}

/** More spectra than this in one file, such as those of a map, are too many to plot. */
const MOST = 500;

/** What a file says of an axis, written like the title of a column: "Time (s)". Empty where it says nothing. */
function titleOf(a: Axis): string {
  // JCAMP files write in capitals, and have words in the place of the unit: "MICRONS", "TEMPERATURE"
  const u = (a.unit ?? "").trim().replace(/^arbitrary units$/i, "").replace(/[A-Z]{4,}/g, (w) => w.toLowerCase());
  const q = (a.quantity ?? "x").replace(/_/g, " ");
  if (q === "mass to charge") return "m/z";
  // a path in cm, as that of an interferogram, is no wavelength
  const long = /^[cm]?m$/.test(u) && /^(x|wavelength)$/.test(q);
  const what = long ? "length" : q !== "x" ? q : /^(micro|ang)/.test(u) ? "wavelength" : /^(s|min|h)$/.test(u) ? "time" : u === "CM" ? "wavenumber" : "";
  return (what && u ? `${what} (${u})` : what || u).replace(/^[a-z](?=[a-z]{3})/, (c) => c.toUpperCase());
}

type Across = Pick<Spectrum, "xUnit" | "xTitle" | "xUnitGuessed"> & { by: number };

/** What a trace is drawn against, and how many of that one unit of the file is. A quantity that the page has no unit for keeps its title. */
function across(t: TraceInfo, a: Axis, kind: Kind, x: number[]): Across {
  const said = titleOf(a);
  // GRAMS files can have titles of their own, and those of a Cary have one for each kind of measurement
  const own = (t.extra?.axis_labels?.[0] ?? t.extra?.x_mode ?? "").trim();
  const raman = /raman/i.test(t.extra?.data_type ?? "");
  const light = [said, own].map(positionOf).find((p) => p && /^(nm|eV|cm-1|raman)$/.test(p.unit));
  if (light) return { by: light.by, xUnit: raman && light.unit === "cm-1" ? "raman" : light.unit };
  // Igor only counts the readings of a wave until somebody gives it a scale. The values of X may lie in another wave
  const counted = t.extra?.wave !== undefined && a.first === 0 && a.step === 1;
  const xTitle = own || said || (counted ? "Number of the reading" : "");
  if (!xTitle) {
    const guess = raman ? "raman" : guessUnit(tidy(x, x).x);
    return { by: 1, xUnit: guess === "ppm" ? "other" : guess, xUnitGuessed: true };
  }
  const ns = timeScale(xTitle);
  // absorbance that changes within milliseconds is a reaction, and no decay
  if (ns !== null && ns < 1e9 && kind !== "absorption") return { by: ns, xUnit: "ns" };
  // the page has units for shifts, angles and voltages, but more goes with them than a unit, so the user chooses them
  const known = ns !== null || (!positionOf(xTitle) && (!["x", "angle"].includes(a.quantity ?? "x") || isOtherQuantity(xTitle)));
  return { by: 1, xUnit: "other", xTitle, ...(!known && { xUnitGuessed: true }) };
}

function kind(t: TraceInfo, c: TraceInfo["channels"][number]): Kind {
  const what = `${c.name} ${c.unit ?? ""} ${t.extra?.y_quantity ?? ""}`.toLowerCase();
  if (/circular_dichroism/.test(what)) return "cd";
  if (/ht_voltage/.test(what)) return "ht";
  if (/absorbance/.test(what)) return "absorption";
  if (/transmittance/.test(what)) return "transmittance";
  if (/reflectance/.test(what)) return "reflectance";
  if (/fluoresc|luminesc/i.test(t.extra?.data_type ?? "")) return "emission";
  return "other";
}

/** What an infrared spectrometer records on the way to a spectrum: interferograms, their phases, and the light with and without the sample. */
const isOnTheWay = (t: TraceInfo): boolean => /^(sample|reference|background) (interferogram|phase|single channel)$/i.test(t.name);

/** The settings worth repeating in a methods section. */
function recorded({ experiment }: Info): Recorded | undefined {
  // some programs put the name of a file with settings there
  const named = experiment?.instrument?.model;
  const model = named && !/\.\w{3}$/.test(named) ? named : undefined;
  // Varian made the Cary range before Agilent did, so only the newest one is certain to be Agilent's
  const given = experiment?.instrument?.vendor;
  const vendor = given === "Agilent (Varian)" ? (model === "Cary 60" ? "Agilent" : undefined) : given?.replace(/\s*\(.*\)/, "");
  const p = experiment?.method?.parameters ?? {};
  const value = (name: string) => (typeof p[name]?.value === "number" && p[name].unit ? `${p[name].value} ${p[name].unit}` : undefined);
  const out: Recorded = {
    instrument: vendor ? (model?.startsWith(vendor) ? model : `${vendor} ${model ?? "[model]"}`) : model,
    scan: value("scan_rate"),
    interval: value("data_interval"),
    averaging: value("averaging_time"),
    baseline: p.baseline_correction?.value === "On" || undefined,
    scans: typeof p.scans?.value === "number" && p.scans.value > 0 ? p.scans.value : undefined,
    resolution: value("resolution"),
  };
  return Object.values(out).some(Boolean) ? out : undefined;
}

/** JCAMP-DX files say how many readings they have. One that was cut off has fewer. */
function shortOf(bytes: Uint8Array, [s, ...more]: Spectrum[]): string[] {
  const top = new TextDecoder("latin1").decode(bytes.subarray(0, 20_000));
  if (more.length || !/^\s*##\s*TITLE\s*=/i.test(top)) return [];
  return missing(Number(/^##\s*NPOINTS\s*=\s*(\d+)/im.exec(top)?.[1]), s.x.length);
}

/** What the settings of a fluorescence spectrum say, where OpenReadout has no names for them. `x` are its wavelengths. */
async function settingsOf(file: OpenFile, info: Info, bytes: Uint8Array, source: string): Promise<(t: TraceInfo, sweep: number, x: Float64Array) => Partial<Spectrum> | null> {
  const model = info.experiment?.instrument?.model;
  if (isEclipse(model)) {
    const find = eclipseSettings(await vendorOf(file, "cary"));
    return (t, sweep, x) => find(t.extra?.spectrum_names?.[sweep]?.trim() ?? "", x);
  }
  const [only, ...more] = info.traces ?? [];
  if (more.length || only?.channels.length !== 1 || only.sweep_count !== 1) return () => null;
  if (/\.spc$/i.test(source)) return () => fromDatamax(bytes, source);
  if (!/\.sp$/i.test(source)) return () => null;
  const text = fromPerkin(bytes);
  if (text || !isLuminescence(model) || !only.extra?.axis || positionOf(titleOf(only.extra.axis))?.unit !== "nm") return () => text;
  const { blocks } = (await vendorOf(file)) as { blocks?: Block[] };
  return (_t, _sweep, x) => fromPerkinBlocks(blocks ?? [], model!, x[0], x[x.length - 1]);
}

/** The waves of an Igor experiment are named with the folders they lie in, "root:day 1:dots", and are offered by these. */
function byFolder(waves: Spectrum[], file: string): OfferSet[] {
  const at = waves.map((w) => ({ w, own: w.name.replace(/^.*:/, ""), folder: w.name.replace(/:?[^:]*$/, "") || "root" }));
  return [...new Set(at.map((a) => a.folder))].map((title) => {
    const offers = at.filter((a) => a.folder === title).map(({ w, own }) => {
      // the only curve of a file is best known by the name of the file, and two folders can have waves of one name
      const name = waves.length < 2 ? file : at.filter((a) => a.own === own).length > 1 ? `${own} (${title.replace(/^root:/, "")})` : own;
      return { name, detail: "", points: w.x.length, read: () => ({ ...w, name }) };
    });
    return { kind: "part", title, about: "", offers };
  });
}

/** Maps and pictures in an Igor experiment aren't opened here, and somebody may be looking for one. */
function mapsIn({ images = [] }: Info): string | null {
  const names = images.map((i) => i.name.replace(/^.*:/, ""));
  const more = names.length > 6 ? ` and ${names.length - 6} more` : "";
  return names.length ? `Waves with more than one dimension, such as maps, aren't opened here: ${names.slice(0, 6).join(", ")}${more}. In Igor, save them as text with their x values in the first column, and open that.` : null;
}

/** Why there is no curve: pictures, and readings without an axis, are there but can't be drawn, and otherwise something is missing. */
function nothingDrawn({ format, traces = [], tables = [], images = [] }: Info): string {
  const other = (traces.length || tables.length || images.length) && !traces.some((t) => t.extra?.axis);
  return other
    ? `This kind of file (${format.name}) can't be plotted here. If it holds a measurement, export that as text or CSV from the program that wrote it, and open that.`
    : `No curve was found in this file (${format.name}). It may have broken off early, or hold only the settings of a measurement.`;
}

/** The traces of a file, or the sets to choose from for the runs of a chromatograph and the waves of an experiment. */
export async function readWithOpenReadout(bytes: Uint8Array, source: string, get: () => Promise<Engine> = loadEngine): Promise<Spectrum[] | Collection> {
  const reader = await get().catch((e: Error) => {
    throw Object.assign(new Error(e.message), { code: "not_loaded" });
  });
  const file = await reader.open(bytes, { name: source });
  try {
    const info = await file.info();
    if (hasRuns(info)) {
      const [run] = info.traces ?? [];
      const { step = 0, unit: per = "" } = run?.extra?.axis ?? {};
      const n = run?.sample_count ?? info.spectra?.[0]?.scan_count ?? 0;
      return await readRuns(file, info, source, info.format.id === "chemstation" ? doubtsOfTimes(bytes, n, step * (/^s/i.test(per) ? 1e3 : 6e4)) : []);
    }
    if (isPotentiostat(info)) {
      const all = await readPotentiostat(file, info, source, { ...recorded(info), ...rateAtTop(bytes) });
      return all.map((s, i) => (i === all.length - 1 ? { ...s, warnings: [...s.warnings, ...shortTables(bytes)] } : s));
    }
    if (info.format.id === "malvern-zetasizer-dts") return await readDts(bytes, file, info, source);
    if (isThermalFile(info)) return await readThermal(file, info, source, bytes);
    const base = source.replace(/\.[^.]+$/, "");
    const how = recorded(info);
    const said = await settingsOf(file, info, bytes, source);
    const named = new Set((info.traces ?? []).map((t) => t.name)).size > 1;
    const igor = info.format.id === "igor";
    const finished = (info.traces ?? []).some((t) => t.extra?.axis && !isOnTheWay(t));
    const out: Spectrum[] = [];
    let of = 0;
    for (const t of info.traces ?? []) {
      const axis = t.extra?.axis;
      if (!axis || t.sample_count < 2) continue;
      of = Math.max(of, t.sweep_count);
      for (let sweep = 0; sweep < Math.min(t.sweep_count, MOST); sweep++) {
        const d = await wholeTrace(file, t, sweep);
        const col = (i: number) => (d.channels.find((c) => c.index === i)?.samples ?? []).map((v) => v ?? NaN);
        const x = axis.irregular ? col(axis.channel ?? 0) : Array.from({ length: t.sample_count }, (_, i) => axis.first + (axis.step ?? 1) * i);
        for (const c of t.channels) {
          if (axis.irregular && c.index === (axis.channel ?? 0)) continue;
          const y = col(c.index);
          if (d.truncated || y.length !== x.length) throw new ReadError("The whole trace could not be read from this file.");
          // the one that an instrument keeps beside its spectra. In Igor, people call their waves what they like
          const baseline = !igor && /baseline/i.test(t.name);
          const given = (t.extra?.spectrum_names ?? t.extra?.spectrum_titles)?.[sweep]?.trim() || t.extra?.title?.trim();
          // files with one trace are best known by their file name; the stored title is often stale
          const many = (info.traces!.length > 1 || t.sweep_count > 1) && given;
          const what = kind(t, c);
          const { by, ...along } = across(t, axis, what, x);
          const points = tidy(by === 1 ? x : x.map((v) => Number((v * by).toPrecision(12))), y);
          out.push({
            ...points,
            name: baseline ? `${base} (baseline)` : many ? given : igor ? t.name.replace(/[^:]*$/, () => c.name) : named ? `${base} (${t.name})` : base,
            source,
            kind: what,
            ...along,
            yUnit: c.unit ?? "",
            ...(what === "other" && { yTitle: t.extra?.axis_labels?.[1]?.trim() || undefined }),
            hidden: baseline || what === "ht" || (finished && isOnTheWay(t)),
            recorded: how,
            warnings: [],
            ...said(t, sweep, points.x),
          });
        }
      }
    }
    const good = out.filter((s) => s.x.length > 1);
    const maps = igor ? mapsIn(info) : null;
    if (!good.length) throw new ReadError(maps ?? nothingDrawn(info));
    if (of > MOST) good[0].warnings = [...good[0].warnings, `This file has ${of} spectra. The first ${MOST} are here.`];
    good[0].warnings = [...good[0].warnings, ...shortOf(bytes, good)];
    return igor ? { sets: byFolder(good, base), ...(maps && { left: [maps] }) } : good;
  } finally {
    try {
      file.close();
    } catch {
      // it can't be closed after it broke down on a damaged file, and the reason for that says more
    }
  }
}
