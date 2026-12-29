import { runPeaks } from "../core/chromatogram";
import { ReadError, tidy, type Integrated, type Recorded, type Spectrum } from "../core/types";
import { pointsIn, type Collection, type Offer } from "./sets";
import { wholeTrace, type Info, type OpenFile, type TraceInfo } from "./openreadout";

/*
 * Runs of liquid and gas chromatographs. Their files hold more than chromatograms: the pressure of the pumps, the
 * temperature of the oven, and with a diode array a whole spectrum for every moment.
 */

/** Up to this many are plotted without asking. */
const FEW = 8;
/** Wavelengths in nm at which most people look first. */
const USUAL = [254, 280, 220, 210, 320, 360, 450];

const isRun = (t: TraceInfo): boolean => t.extra?.axis?.quantity === "retention_time";

/** Where the times of the readings aren't even, they come in a channel of their own. This is a trace without it. */
const readingsOf = (t: TraceInfo): TraceInfo => (t.extra?.axis?.irregular ? { ...t, channels: t.channels.filter((c) => c.index !== (t.extra!.axis!.channel ?? 0)) } : t);

/** What a trace tells of the instrument and not of the sample. */
const isStatus = (t: TraceInfo): boolean => {
  const e = t.extra!;
  return e.detector === "status" || e.quantity !== undefined || /^(bar|psi|[kM]Pa|°C|mL\/min|%|rpm)$/i.test(t.channels[0]?.unit ?? "") || /pressure|temperature|_flow|solvent ratio/i.test(t.name);
};

/** Does this file hold a run of a chromatograph? */
export const hasRuns = (info: Info): boolean => (info.traces ?? []).some(isRun) || (info.spectra ?? []).length > 0 || info.format.id === "openlab-cds";

/** The unit that people write, and what the readings have to be multiplied by to be in it. */
function unitOf(given: string | undefined): [string, number] {
  const u = (given ?? "").trim();
  if (/^v(olts?)?$/i.test(u)) return ["\u03bcV", 1e6];
  if (/arbitrary|counts?|intensity/i.test(u)) return ["counts", 1];
  if (/^m[aA][uU]$/.test(u)) return ["mAU", 1];
  if (/^a\.?u\.?$/i.test(u)) return ["AU", 1];
  return [u.replace(/[u\u00b5](?=V)/, "\u03bc").replace(/^millivolts?$/i, "mV"), 1];
}

const words = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const amount = (v: unknown): number | undefined => (typeof v === "number" && v > 0 && Number.isFinite(v) ? v : undefined);
const short = (v: number) => String(Number(v.toPrecision(4)));

/** The wavelength of a channel, from its settings or its name, such as "DAD1A, Sig=254,4 Ref=360,100". */
function wavelengthOf(t: TraceInfo): number | undefined {
  const said = amount(t.extra?.wavelength_nm);
  if (said) return said;
  const m = /(?:Sig|Wavelength)\s*=\s*(\d{3}(?:\.\d+)?)/i.exec(t.name) ?? /\b(\d{3}(?:\.\d+)?)\s*nm\b/.exec(t.name);
  return m ? Number(m[1]) : undefined;
}

const KNOWN: [RegExp, string][] = [
  [/^FID/i, "FID"],
  [/^TCD/i, "TCD"],
  [/^ECD/i, "ECD"],
  [/^NPD/i, "NPD"],
  [/^FPD/i, "FPD"],
  [/^S?FID\d?$/i, "FID"],
  [/^(DAD|PDA)/i, "diode array"],
  [/^(VWD|MWD|UV)/i, "UV"],
  [/^(RID|RI)\b/i, "refractive index"],
  [/^FLD/i, "fluorescence"],
  [/^ELS/i, "light scattering"],
  [/^TIC|electron multiplier/i, "mass spectrometer"],
];
const ofGas = /^(FID|TCD|ECD|NPD|FPD)$/;

function detectorOf(t: TraceInfo): string | undefined {
  const e = t.extra!;
  for (const s of [words(e.detector_model), words(e.detector), words(e.channel), t.channels[0]?.name ?? "", t.name]) {
    const known = KNOWN.find(([q]) => q.test(s));
    if (known) return known[1];
  }
  return undefined;
}

/** How the channel is told from others of the same run. */
function channelOf(t: TraceInfo): string {
  const wave = wavelengthOf(t);
  if (wave) return `${short(wave)} nm`;
  const own = (t.channels[0]?.name || t.name).split(",")[0].trim();
  return /^value$/i.test(own) ? "" : own.replace(/^Detector /, "").replace(/_/g, " ");
}

/** What the file says of the run that belongs in a methods section. */
function recordedOf(info: Info, t: TraceInfo): Recorded {
  const e = t.extra!;
  const given = info.experiment?.instrument;
  const vendor = given?.vendor?.replace(/\s*\(.*\)/, "");
  const module = words(e.module);
  const model = given?.model && !/chromatograph$/i.test(given.model) ? given.model : undefined;
  const kind = detectorOf(t);
  const wave = wavelengthOf(t);
  const gas = /\bgc\b|gas/i.test(`${words(e.separation)} ${words(e.file_type)} ${words(e.device)} ${module}`) || (kind !== undefined && ofGas.test(kind)) || /\.(gcd|qgd)$/i.test(info.path ?? "");
  const liquid = /\blc\b|liquid/i.test(words(e.separation)) || wave !== undefined || /array|UV|index|fluor|scatter/.test(kind ?? "") || /\.lcd$/i.test(info.path ?? "");
  const volume = amount(e.injection_volume_ul) ?? amount(e.injection_volume);
  const out: Recorded = {
    instrument: module && !/pump|detector/i.test(module) && /thermo|gc/i.test(module) ? module : vendor ? `${vendor} ${model ?? "[model]"}` : model,
    separation: gas ? "GC" : liquid ? "HPLC" : undefined,
    detector: wave ? `${kind ?? "UV"} at ${short(wave)} nm` : kind,
    injection: volume ? `${short(volume)} \u03bcL` : undefined,
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined));
}

/* ---------- the peaks that the maker's program found ---------- */

type Row = Record<string, unknown>;

/** Its tables of peaks, as far as they belong to a trace, by the place or the name of that trace. */
async function integratedIn(file: OpenFile, info: Info): Promise<{ of(t: TraceInfo, by: number): Integrated[] | undefined }> {
  const found: { row: Row; signal?: string; name?: string; seconds: boolean; format: string }[] = [];
  for (const t of info.tables ?? []) {
    if (t.name !== "vendor_peaks" && t.name !== "peaks") continue;
    const d = await file.table(t.index, { maxRows: t.row_count });
    d.rows.forEach((r, i) => {
      const row = Object.fromEntries(d.columns.map((c, k) => [c, r[k]]));
      found.push({ row, signal: d.texts?.signal?.[i], name: d.texts?.component?.[i] ?? d.texts?.compound?.[i] ?? d.texts?.peak_name?.[i], seconds: t.name === "peaks", format: info.format.id });
    });
  }
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  return {
    of(t, by) {
      const mine = found.filter((f) => (f.seconds ? true : f.signal !== undefined ? f.signal === t.name : f.row.trace === t.index));
      const out = mine.flatMap(({ row, name, seconds, format }): Integrated[] => {
        const per = seconds ? 60 : 1;
        const [at, from, to, area, height] = seconds ? [row.peak_retention_time, row.peak_start_time, row.peak_end_time, row.peak_area, row.peak_height].map(n) : [row.rt_min, row.start_min, row.end_min, row.area, row.height].map(n);
        if (at === undefined || area === undefined || !(area > 0)) return [];
        // Chromeleon counts in minutes, and LabSolutions in thousandths of the unit of the trace
        const [a, h] = format === "chromeleon" ? [60 * by, by] : format === "shimadzu" && !/^[\u00b5\u03bcu]V$/.test(t.channels[0]?.unit ?? "") ? [by / 1000, by / 1000] : [1, 1];
        return [{ t: at / per, ...(from !== undefined && to !== undefined && to > from && { from: from / per, to: to / per }), area: area * a, ...(height !== undefined && height > 0 && { height: height * h }), ...(words(name) && { name: words(name) }) }];
      });
      return out.length ? out : undefined;
    },
  };
}

/* ---------- reading ---------- */

type Samples = Awaited<ReturnType<typeof wholeTrace>>;
const samplesOf = (d: Samples, i: number): (number | null)[] => d.channels.find((c) => c.index === i)?.samples ?? [];

/** When each reading was taken, in minutes: on even steps, or at the times that the file gives. */
function timesOf(t: TraceInfo, d: Samples): number[] {
  const { first, step = 1, irregular, channel = 0, unit = "" } = t.extra!.axis!;
  const per = /^s(ec)?/i.test(unit) ? 60 : 1;
  return irregular ? samplesOf(d, channel).map((v) => (v ?? NaN) / per) : Array.from({ length: t.sample_count }, (_, i) => (first + step * i) / per);
}

/** What to say of a file with gaps, as of a diode array that was set to keep its readings only where it sees a peak. */
function gapsIn(t: TraceInfo, times: number[]): string[] {
  if (!t.extra!.axis!.irregular) return [];
  const steps = times.slice(1).map((v, i) => v - times[i]);
  const usual = [...steps].sort((a, b) => a - b)[steps.length >> 1];
  const gaps = steps.filter((s) => s > 3 * usual);
  const [none, all] = [gaps.reduce((a, s) => a + s, 0), times[times.length - 1] - times[0]];
  return none > 0.02 * all ? [`The detector kept no readings for ${none.toFixed(2)} of the ${all.toFixed(2)} min, in ${gaps.length} gap${gaps.length > 1 ? "s" : ""} where it saw no peak. A small one could be missing there.`] : [];
}

/** A trace against its times. Readings that are missing are left out. */
const pointsOf = (times: number[], samples: ArrayLike<number | null>, by: number) => tidy(times, Array.from(samples, (v) => (v === null ? NaN : v * by)));

const offerOf = (s: Spectrum, detail: string, first = false): Offer => ({ name: s.name, detail, points: s.x.length, read: () => s, ...(first && { first }) });

/** The chromatograms of a file, in sets when there are too many of them to plot at once. `doubts` is what to say of each. */
export async function readRuns(file: OpenFile, info: Info, source: string, doubts: string[] = []): Promise<Collection> {
  const base = source.replace(/\.[^.]+$/, "");
  const all = (info.traces ?? []).filter((t) => isRun(t) && t.sample_count > 9).map(readingsOf);
  const plain = all.filter((t) => t.channels.length <= 3 && !isStatus(t));
  const arrays = all.filter((t) => t.channels.length > 3 && t.channels.every((c) => amount(c.extra?.wavelength_nm)));
  const vendor = await integratedIn(file, info);

  /** The sample, or else the file. Each file of a ChemStation folder has the name of its detector. */
  const sampleOf = (t: TraceInfo) => words(t.extra?.injection) || words(t.extra?.sample_name) || words(info.experiment?.sample?.id) || base;
  const channels = new Map<string, Spectrum[]>();
  const put = (channel: string, s: Spectrum) => (channels.get(channel) ?? channels.set(channel, []).get(channel)!).push({ ...s, ...(channel && { channel }) });

  for (const t of plain) {
    const d = await wholeTrace(file, t);
    if (d.truncated) throw new ReadError("The whole chromatogram could not be read from this file.");
    const [yUnit, by] = unitOf(t.channels[0].unit);
    const times = timesOf(t, d);
    const p = pointsOf(times, samplesOf(d, t.channels[0].index), by);
    if (!pointsIn(p.x, p.y)) continue;
    const integrated = vendor.of(t, by);
    put(channelOf(t), { ...p, name: sampleOf(t), source, kind: "chrom", xUnit: "min", yUnit, recorded: recordedOf(info, t), ...(integrated && { integrated }), warnings: [...doubts, ...gapsIn(t, times)] });
  }
  for (const [i, r] of (info.spectra ?? []).entries()) {
    if (plain.some((t) => /^TIC/i.test(t.name))) break;
    const s = await ionsOf(file, i, r);
    if (!s || !pointsIn(s.x, s.y)) continue;
    const run = words(r.extra?.sample_name) || words(info.experiment?.sample?.id) || base;
    const { manufacturer: maker, model } = r.instrument ?? {};
    const about = `${words(r.extra?.file_type)} ${words(r.extra?.separation)} ${model ?? ""} ${source}`;
    const by = /\bgc|gas chrom|\.qgd$/i.test(about) || /electron impact|\bEI\b/i.test(words(r.extra?.ionization)) ? "GC" : /\blc|liquid/i.test(about) ? "HPLC" : undefined;
    put("TIC", { ...s, name: run, source, kind: "chrom", xUnit: "min", yUnit: "counts", recorded: { ...(maker && { instrument: `${maker} ${model && !/instrum|^[GL]CMS/i.test(model) ? model : "[model]"}` }), ...(by && { separation: by }), detector: "mass spectrometer" }, warnings: [...doubts] });
  }

  const several = channels.size > 1;
  const count = [...channels.values()].reduce((n, list) => n + list.length, 0);
  const named = [...channels].map(([channel, list]) => [channel, list.map((s) => {
    // the same sample injected again
    const same = list.filter((q) => q.name === s.name);
    const again = same.length > 1 ? ` (${same.indexOf(s) + 1})` : "";
    return { ...s, name: `${s.name}${again}${several && channel ? `, ${channel}` : ""}` };
  })] as const);

  const sets: Collection["sets"] = [];
  if (count && count <= FEW) sets.push({ kind: "part", title: "Chromatograms", about: "", offers: named.flatMap(([channel, list]) => list.map((s) => offerOf(s, channel, arrays.length > 0))) });
  else for (const [channel, list] of named) sets.push({ kind: "part", title: channel || "Chromatograms", about: "", offers: list.map((s) => offerOf(s, s.yUnit)) });
  for (const t of arrays) sets.push(...(await fromArray(file, info, t, sampleOf(t), source, !count, doubts)));
  if (!sets.some((s) => s.offers.length)) throw new ReadError((info.tables ?? []).length && !all.length ? "This file holds only the results of a run. Open the file with its readings, which is beside it (.dx)." : "There is no chromatogram in this file. If the run was made with a mass spectrometer that only watched chosen ions, export those traces as text and open that.");
  return { sets: sets.filter((s) => s.offers.length) };
}

/** Everything that reached a mass spectrometer, against time. */
async function ionsOf(file: OpenFile, run: number, r: NonNullable<Info["spectra"]>[number]): Promise<{ x: Float64Array; y: Float64Array } | null> {
  const [x, y]: number[][] = [[], []];
  for (let offset = 0; offset < r.scan_count; ) {
    const some = await file.scans({ run, offset, limit: 5000 });
    if (!some.scans.length) break;
    for (const s of some.scans) {
      if ((s.ms_level ?? 1) !== 1 || typeof s.total_ion_current !== "number" || typeof s.rt_s !== "number") continue;
      if (x.length && s.rt_s / 60 <= x[x.length - 1]) continue;
      x.push(s.rt_s / 60);
      y.push(s.total_ion_current);
    }
    offset += some.scans.length;
  }
  return x.length > 9 ? { x: Float64Array.from(x), y: Float64Array.from(y) } : null;
}

/** Spectra at more places than this are of no use to anybody. */
const TOPS = 30;

/** A diode array: chromatograms at any wavelength, and the spectrum of what came out at each peak. */
async function fromArray(file: OpenFile, info: Info, t: TraceInfo, run: string, source: string, alone: boolean, doubts: string[]): Promise<Collection["sets"]> {
  const waves = t.channels.map((c) => c.extra!.wavelength_nm!);
  const [yUnit, by] = unitOf(t.channels[0].unit);
  const d = await wholeTrace(file, t);
  if (d.truncated) throw new ReadError("The whole recording could not be read from this file.");
  const times = timesOf(t, d);
  const columns = t.channels.map((c) => Float64Array.from(samplesOf(d, c.index), (v) => (v === null ? NaN : v * by)));
  const recorded = recordedOf(info, t);
  const warnings = gapsIn(t, times);
  const nearest = (w: number) => waves.reduce((best, v, i) => (Math.abs(v - w) < Math.abs(waves[best] - w) ? i : best), 0);
  const at = (i: number): Spectrum => {
    const p = pointsOf(times, columns[i], 1);
    return { ...p, name: `${run}, ${Math.round(waves[i])} nm`, channel: `${Math.round(waves[i])} nm`, source, kind: "chrom", xUnit: "min", yUnit, recorded: { ...recorded, separation: "HPLC", detector: `diode array at ${Math.round(waves[i])} nm` }, warnings: [...doubts, ...warnings] };
  };
  // steps of 10 nm, and the wavelengths that people ask for
  const steps = [...new Set([...USUAL, ...Array.from({ length: 80 }, (_, i) => 190 + 10 * i)].filter((w) => w >= waves[0] - 1 && w <= waves[waves.length - 1] + 1).map(nearest))].sort((a, b) => a - b);
  const usual = nearest(254);
  const runs: Offer[] = steps.map((i) => ({ name: `${Math.round(waves[i])} nm`, detail: yUnit, points: t.sample_count, read: () => at(i), ...(alone && i === usual && { first: true }) }));

  // where any wavelength peaks: the highest reading at each moment above 210 nm, below which solvents absorb
  const above = waves.map((w, i) => (w >= 210 ? i : -1)).filter((i) => i >= 0);
  const high = Float64Array.from({ length: t.sample_count }, (_, k) => above.reduce((m, i) => Math.max(m, columns[i][k] - columns[i][0]), -Infinity));
  const x = pointsOf(times, high, 1).x;
  const tops = times.every((v, i) => v === x[i]) ? runPeaks({ x, y: high }, { parting: "suit", least: 2 }) : [];
  const tallest = [...tops].sort((a, b) => b.height - a.height).slice(0, TOPS);
  /** The reading nearest to a time. */
  const place = (v: number) => {
    const next = x.findIndex((t) => t >= v);
    return next < 0 ? x.length - 1 : next > 0 && v - x[next - 1] < x[next] - v ? next - 1 : next;
  };
  const spectra = tops.filter((q) => tallest.includes(q)).map((q): Offer => {
    const [i, a, b] = [q.t, q.from, q.to].map(place);
    const share = (x[i] - x[a]) / (x[b] - x[a] || 1);
    const name = `${run}, spectrum at ${q.t.toFixed(2)} min`;
    return {
      name: `At ${q.t.toFixed(2)} min`,
      detail: "less what is under the peak",
      points: waves.length,
      read: () => ({ name, source, kind: "absorption", x: Float64Array.from(waves), y: Float64Array.from(waves, (_, k) => (columns[k][i] - columns[k][a] - share * (columns[k][b] - columns[k][a])) / (yUnit === "mAU" ? 1000 : 1)), xUnit: "nm", yUnit: "", recorded: { ...(recorded.instrument && { instrument: recorded.instrument }) }, warnings: [...doubts] }),
    };
  });
  return [
    { kind: "part", title: "Chromatograms at one wavelength", about: "", ask: true, offers: runs },
    { kind: "part", title: "Spectra of the peaks", about: "", ask: true, offers: spectra },
  ];
}

/** Give chromatograms that share a name something to tell them apart by: the detector, or the folder that each came from. */
export function toldApart<T extends Pick<Spectrum, "name" | "channel" | "kind">>(list: { t: T; folder?: string }[]): Map<T, string> {
  const out = new Map<T, string>();
  for (const name of new Set(list.map(({ t }) => t.name))) {
    const same = list.filter(({ t }) => t.name === name && t.kind === "chrom");
    if (same.length < 2) continue;
    const by = (of: (q: (typeof same)[number]) => string | undefined) => new Set(same.map(of)).size > 1;
    const [channels, folders] = [by((q) => q.t.channel), by((q) => q.folder)];
    same.forEach((q, i) => {
      const said = [folders && q.folder, channels && q.t.channel].filter(Boolean);
      out.set(q.t, [name, ...(said.length ? said : [String(i + 1)])].join(", "));
    });
  }
  return out;
}

/** The folder that a chromatograph wrote for one run, such as "Caffeine 1.D", in the path of a file. */
const runFolder = (path: string): string | undefined => /(?:^|\/)([^/]+)\.d\/[^/]+$/i.exec(path)?.[1];

/**
 * A folder of one run holds a file for each detector, and a dozen others with the method, reports and results. These are
 * the ones to read. Spectra of a diode array are left out when there are several runs, which are there to be compared.
 */
export function runFiles(paths: string[]): { wanted: Set<string>; empty: string[] } {
  const wanted = new Set(paths.filter((p) => runFolder(p) === undefined));
  const folders = new Map<string, string[]>();
  for (const p of paths) {
    if (runFolder(p) === undefined) continue;
    const at = p.slice(0, p.lastIndexOf("/"));
    folders.set(at, [...(folders.get(at) ?? []), p]);
  }
  const empty: string[] = [];
  for (const [at, files] of folders) {
    const runs = files.filter((p) => /\.(ch|cdf|ms)$/i.test(p));
    const spectra = files.filter((p) => /\.uv$/i.test(p));
    const mine = folders.size > 1 && runs.length ? runs : [...runs, ...spectra];
    if (!mine.length) empty.push(at.slice(at.lastIndexOf("/") + 1));
    for (const p of mine) wanted.add(p);
  }
  return { wanted, empty };
}

/** What to tell a run by when its name isn't enough: its own folder, or the one that it lies in. */
export const folderOf = (path: string): string | undefined => runFolder(path) ?? path.split("/").slice(-2, -1)[0];
