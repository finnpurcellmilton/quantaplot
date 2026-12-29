import { meanOf, sdOf } from "./bars";
import { peaksDown, quiet, runPeaks, type Integration, type RunPeak } from "./chromatogram";
import { list } from "./labels";
import { CITE } from "./sources";
import type { Integrated, Spectrum } from "./types";
import { figure, type Report } from "./working";

/* What a table of the peaks of a chromatogram says, and the working behind each number. */

type Trace = Pick<Spectrum, "name" | "x" | "y" | "yUnit" | "integrated" | "recorded">;

export interface RunRow extends RunPeak {
  name?: string;
  /** Not counted among the areas, such as the peak of the solvent. */
  out: boolean;
  /** Of the areas that count, in %. */
  share?: number;
  /** Theoretical plates. */
  plates?: number;
  /** How much further the end of the peak is from the top than its start, as in the pharmacopoeias. */
  tailing?: number;
  /** From the peak before it. */
  resolution?: number;
  /** Against a substance that the column doesn't hold back. */
  k?: number;
  alpha?: number;
  /** Signal over noise, and where the noise was read. */
  noise?: { ratio: number; h: number; from: number; to: number };
  /** The same peak in the results of the instrument. */
  maker?: Integrated;
}

export interface RunOptions extends Integration {
  /** When a substance that isn't held back comes out, in minutes. */
  dead?: number;
  /** Length of the column in mm. */
  column?: number;
  /** Names, with the time at which each is expected. */
  names?: { t: number; name: string }[];
  /** Peaks that don't count, by their times. */
  out?: number[];
}

/** Retention times of one method differ by up to about 1% from run to run. */
export const reach = (t: number): number => Math.max(0.05, 0.01 * t);

/** The peak that somebody means by this time: the nearest one, unless it is further off than runs of one method differ. */
export function peakNear<T extends Pick<RunPeak, "t">>(peaks: T[], t: number, within = reach(t)): T | undefined {
  return peaks.filter((p) => Math.abs(p.t - t) <= within).sort((a, b) => Math.abs(a.t - t) - Math.abs(b.t - t))[0];
}

/** Each name goes to one peak and each peak has one name. Those that lie closest together come first. */
function christen(peaks: RunPeak[], names: { t: number; name: string }[]): Map<RunPeak, string> {
  const given = new Map<RunPeak, string>();
  const pairs = names.flatMap((n) => peaks.map((p) => ({ p, n, off: Math.abs(p.t - n.t) })).filter((q) => q.off <= reach(n.t)));
  const used = new Set<string>();
  for (const { p, n } of pairs.sort((a, b) => a.off - b.off)) {
    if (given.has(p) || used.has(n.name)) continue;
    given.set(p, n.name);
    used.add(n.name);
  }
  return given;
}

const known = new WeakMap<Float64Array, Map<string, RunRow[]>>();

/** The table of a chromatogram. */
export function runRows(t: Trace, o: RunOptions): RunRow[] {
  const had = known.get(t.y) ?? known.set(t.y, new Map()).get(t.y)!;
  const key = JSON.stringify([o, t.x[0]]);
  const rows = had.get(key) ?? tabled(t, o);
  if (had.size > 60) had.clear();
  had.set(key, rows);
  return rows;
}

function tabled(t: Trace, o: RunOptions): RunRow[] {
  const peaks = runPeaks(t, o);
  const out = new Set((o.out ?? []).flatMap((at) => peakNear(peaks, at) ?? []));
  const names = christen(peaks, o.names ?? []);
  const total = peaks.reduce((sum, p) => sum + (out.has(p) ? 0 : p.area), 0);
  const calm = quiet(t);
  const dead = o.dead !== undefined && o.dead > 0 ? o.dead : undefined;
  const free = new Set<Integrated>();
  return peaks.map((p, i): RunRow => {
    const before = peaks[i - 1];
    const k = dead !== undefined && p.t > dead ? (p.t - dead) / dead : undefined;
    const kBefore = dead !== undefined && before && before.t > dead ? (before.t - dead) / dead : undefined;
    const h = p.half ? calm(p) : undefined;
    const maker = t.integrated?.filter((q) => !free.has(q) && Math.abs(q.t - p.t) < Math.max(0.5 * (p.half ?? (p.to - p.from) / 3), 0.01)).sort((a, b) => Math.abs(a.t - p.t) - Math.abs(b.t - p.t))[0];
    if (maker) free.add(maker);
    return {
      ...p,
      name: names.get(p) ?? maker?.name,
      out: out.has(p),
      ...(!out.has(p) && total > 0 && { share: (100 * p.area) / total }),
      ...(p.half && !p.flat && { plates: 5.54 * (p.t / p.half) ** 2 }),
      ...(p.low && p.t > p.low[0] && { tailing: (p.low[1] - p.low[0]) / (2 * (p.t - p.low[0])) }),
      ...(before?.half && p.half && !before.flat && !p.flat && { resolution: (1.18 * (p.t - before.t)) / (before.half + p.half) }),
      ...(k !== undefined && { k, ...(kBefore && { alpha: k / kBefore }) }),
      ...(h && h.h > 0 && { noise: { ratio: (2 * p.height) / h.h, ...h } }),
      ...(maker && { maker }),
    };
  });
}

/** The peaks that are too small to be in the table: how many, and what share of all areas they would have. */
export function leftOut(t: Trace, o: RunOptions): { many: number; share: number } {
  const rows = runRows(t, o);
  if (!(o.least > 0) || !rows.length) return { many: 0, share: 0 };
  const small = runRows(t, { ...o, least: 0 }).filter((r) => !r.out && !rows.some((q) => r.t >= q.from && r.t <= q.to));
  const counted = rows.reduce((s, r) => s + (r.out ? 0 : r.area), 0);
  const area = small.reduce((s, r) => s + r.area, 0);
  return { many: small.length, share: area > 0 ? (100 * area) / (counted + area) : 0 };
}

/** What points down and isn't in the table: as high as the smallest peak that is, and no more than three times as wide as the widest. */
export function pointingDown(t: Trace, o: RunOptions): RunPeak[] {
  const all = peaksDown(t);
  const rows = runRows(t, o);
  const [lo, hi] = o.range ?? [-Infinity, Infinity];
  const most = rows.length ? 3 * Math.max(...rows.map((r) => r.half ?? (r.to - r.from) / 3)) : (t.x[t.x.length - 1] - t.x[0]) / 10;
  const slim = all.filter((q) => q.half !== undefined && q.half <= most && q.t >= lo && q.t <= hi);
  const tallest = Math.max(0, ...[...rows, ...slim].map((q) => q.height));
  return slim.filter((q) => q.height >= (o.least / 100) * tallest);
}

/** What to do about them. */
export function saidDown(t: Trace, o: RunOptions): string {
  const at = pointingDown(t, o).map((q) => q.t.toFixed(2));
  if (!at.length) return "";
  const one = at.length === 1;
  return `${one ? "1 peak points" : `${at.length} peaks point`} down, ${at.length > 8 ? `the first at ${at[0]}` : `at ${list(at)}`} min, and ${one ? "isn\u2019t" : "aren\u2019t"} in the table. To measure ${one ? "it" : "them"}, multiply the curve by \u22121 under \u201cPrepare the data\u201d.`;
}

/** Limits so many widths apart, or a line that climbs or falls by this share of the height, show a baseline that drifts. */
const APART = 8;
const STEEP = 0.1;

/** Does the area depend much on where the line under the peak ends, because the baseline drifts there? Limits set by hand are the user's own. */
export const drifting = (r: Pick<RunRow, "from" | "to" | "half" | "base" | "height" | "hand" | "tip">): boolean => !r.hand && (r.tip || (r.half !== undefined && r.to - r.from > APART * r.half) || Math.abs(r.base[1] - r.base[0]) > STEEP * r.height);

/** "4.21 min", with as many digits as the sharpness of the peak deserves. */
export const minutes = (t: number, digits = 3): string => `${t.toFixed(digits)} min`;
export const areaUnit = (yUnit: string): string => (yUnit ? `${yUnit}\u00b7s` : "");
/** A height or an area, which is only the least that it can be where the top was cut off. */
export const atLeast = (r: Pick<RunRow, "flat">, v: number): string => `${r.flat ? "> " : ""}${figure(v)}`;
const withUnit = (v: number, unit: string): string => `${figure(v)}${unit && ` ${unit}`}`;
export const nameOf = (r: Pick<RunRow, "name" | "t">): string => r.name ?? `${r.t.toFixed(2)} min`;

const PARTED: Record<Integration["parting"], string> = {
  suit: "Overlapping peaks were separated by a perpendicular drop at the valley, above a common baseline. Small peaks on the tail of a peak more than ten times higher were integrated above a line of their own (tangent skim).",
  drop: "Overlapping peaks were separated by a perpendicular drop at the valley, above a common baseline.",
  valley: "Overlapping peaks were integrated from valley to valley, each above a baseline of its own.",
};

/** How areas were found, for the methods section. */
export const integrated = (parting: Integration["parting"], byHand: boolean): string => `Peaks were integrated above straight baselines, drawn between the points where the chromatogram becomes level. ${PARTED[parting]}${byHand ? " Some integration limits were set by hand." : ""}`;

/** The working for one peak of the table. */
export function runReport(t: Trace, rows: RunRow[], row: RunRow, o: RunOptions): Report {
  const i = rows.indexOf(row);
  const before = rows[i - 1];
  const unit = areaUnit(t.yUnit);
  const at = row.t.toFixed(3);
  const w = row.half?.toFixed(4);
  const counted = rows.filter((r) => !r.out);
  const results: Report["results"] = [
    { name: "Retention time", value: minutes(row.t) },
    { name: "Area", value: withUnit(row.area, unit), ...(row.share === undefined && { note: "not counted with the others" }) },
    ...(row.share === undefined ? [] : [{ name: "Share of all areas", value: `${row.share.toFixed(2)}%`, note: counted.length > 1 ? `of all ${counted.length} peaks that count` : "the only peak that counts" }]),
    { name: "Height", value: withUnit(row.height, t.yUnit) },
  ];
  const line = `The straight line under it runs from ${withUnit(row.base[0], t.yUnit)} at ${minutes(row.from)} to ${withUnit(row.base[1], t.yUnit)} at ${minutes(row.to)}.`;
  const steps = [
    `The top is at t_{R} = ${minutes(row.t)}${row.flat ? ", the middle of the part that was cut off" : ", where a curve through the highest readings has its maximum"}.`,
    `${row.hand ? "You set where the peak begins and ends. " : ""}${line} The height above it is ${withUnit(row.height, t.yUnit)}.`,
    `The area between the readings and that line, by trapezia, with times in seconds: A = ${withUnit(row.area, unit)}.`,
  ];
  if (row.share !== undefined && counted.length > 1) steps.push(`Share of all areas: 100 \u00d7 ${figure(row.area)} / ${figure(counted.reduce((s, r) => s + r.area, 0))} = ${row.share.toFixed(2)}%.`);
  if (row.half) steps.push(`Width at half height: W_{\u00bd} = ${w} min.`);
  if (row.plates) {
    results.push({ name: "Plates", value: figure(row.plates), ...(o.column && { note: `a plate height of ${figure((1000 * o.column) / row.plates, 3)} \u03bcm` }) });
    steps.push(`Plate number: N = 5.54 (t_{R}/W_{\u00bd})^{2} = 5.54 \u00d7 (${at} / ${w})^{2} = ${figure(row.plates)}. It describes the column only where the mobile phase and the temperature stayed the same.`);
    if (o.column) steps.push(`Plate height: H = L/N = ${figure(o.column)} mm / ${figure(row.plates)} = ${figure((1000 * o.column) / row.plates, 3)} \u03bcm.`);
  }
  if (row.tailing && row.low) {
    results.push({ name: "Symmetry factor", value: row.tailing.toFixed(2), note: row.tailing > 1.05 ? "tailing" : row.tailing < 0.95 ? "fronting" : "symmetrical" });
    steps.push(`Symmetry (tailing) factor at a twentieth of the height: A_{s} = W_{0.05}/2d = ${(row.low[1] - row.low[0]).toFixed(4)} / (2 \u00d7 ${(row.t - row.low[0]).toFixed(4)}) = ${row.tailing.toFixed(2)}.`);
  }
  if (row.resolution && before?.half) {
    results.push({ name: "Resolution", value: row.resolution.toFixed(2), note: `from ${nameOf(before)}` });
    steps.push(`Resolution from the peak before it: R_{s} = 1.18 (t_{2} \u2212 t_{1})/(W_{\u00bd,1} + W_{\u00bd,2}) = 1.18 \u00d7 (${at} \u2212 ${before.t.toFixed(3)}) / (${before.half.toFixed(4)} + ${w}) = ${row.resolution.toFixed(2)}.`);
  }
  if (row.k !== undefined) {
    results.push({ name: "Retention factor", value: figure(row.k, 3) });
    steps.push(`Retention factor: k = (t_{R} \u2212 t_{0})/t_{0} = (${at} \u2212 ${figure(o.dead!)}) / ${figure(o.dead!)} = ${figure(row.k, 3)}.`);
    if (row.alpha) steps.push(`Separation factor from the peak before it: \u03b1 = k_{2}/k_{1} = ${row.alpha.toFixed(3)}.`);
  }
  if (row.noise) {
    results.push({ name: "Signal to noise", value: figure(row.noise.ratio, 3) });
    steps.push(`Signal to noise: S/N = 2H/h = 2 \u00d7 ${figure(row.height)} / ${figure(row.noise.h, 3)} = ${figure(row.noise.ratio, 3)}. The noise h is the distance from the lowest to the highest reading between ${row.noise.from.toFixed(2)} and ${minutes(row.noise.to, 2)}, once a straight drift is subtracted.`);
  } else if (row.half) steps.push("There is no signal-to-noise ratio, because no stretch without peaks is at least five times as long as this peak is wide.");
  if (row.maker) steps.push(`The program of the instrument gave this peak an area of ${withUnit(row.maker.area, unit)}${row.maker.from !== undefined ? `, from ${minutes(row.maker.from)} to ${minutes(row.maker.to!)}` : ""}. That is ${figure((100 * row.maker.area) / row.area, 3)}% of the area above.`);

  const cautions: string[] = [];
  if (row.flat) cautions.push("The top is cut off, because the detector had reached its limit. The true area and height are larger. Dilute the sample or inject less.");
  /** A peak and its neighbour that share a line under them. Where the lower one has no width of its own, there is no resolution either. */
  const mixed = (q: RunRow | undefined) => (q === undefined ? "" : q.resolution === undefined ? "overlap so much that no resolution can be given" : q.resolution < 1.5 ? "are not fully separated (R_{s} is below 1.5)" : "");
  const [first, next] = [row.joined[0] ? mixed(row) : "", row.joined[1] ? mixed(rows[i + 1]) : ""];
  for (const [who, how] of first === next ? [["both of its neighbours", first]] : [["the one before it", first], ["the one after it", next]]) if (how) cautions.push(`This peak and ${who} ${how}, so where one area ends and the other begins is a choice.`);
  if (row.beside) cautions.push(`This peak runs into ${row.beside.length > 1 ? "peaks that point" : "one that points"} down, at ${list(row.beside.map((q) => q.toFixed(2)))} min. Where they overlap, they take something off each other, so its area may be a little too small.`);
  if (row.joined.some(Boolean) && !row.half) cautions.push("A neighbour is in the way of this peak at half of its height, so it has no width, plates or resolution.");
  else if (row.tailing && (row.tailing > 1.3 || row.tailing < 0.77)) cautions.push(`This peak isn\u2019t symmetrical (A_{s} = ${row.tailing.toFixed(2)}). The column can do that, or a second substance hidden at its foot, which its area then includes.`);
  const small = leftOut(t, o);
  if (row.share !== undefined && small.share >= 0.1) cautions.push(`${small.many === 1 ? "A smaller peak is" : `${small.many} smaller peaks are`} not in the table, as ${small.many === 1 ? "it is" : "they are"} less than ${figure(o.least)}% as high as the tallest. With ${small.many === 1 ? "it" : "them"}, this peak has ${(row.share * (1 - small.share / 100)).toFixed(2)}% of all areas. Set the smallest peak to 0 to list ${small.many === 1 ? "it" : "them"}.`);
  if (drifting(row)) cautions.push(`${row.tip ? "The trace dips at an end of this peak" : "The baseline drifts under this peak"}, so its area depends on where the line under it ends. Look at both ends on the plot. Drag across the peak to set them yourself, or first subtract a run without a sample, under \u201cPrepare the data\u201d.`);
  const across = t.x.filter((x) => x >= row.from && x <= row.to).length;
  if (across < 15) cautions.push(`Only ${across} readings lie across this peak. About 20 are needed for a reliable area, so record more of them each second.`);
  if (row.noise && row.noise.ratio < 10) cautions.push(row.noise.ratio < 3 ? "The signal is less than three times the noise, which is below the usual limit of detection." : "The signal is less than ten times the noise, which is below the usual limit for measuring an amount.");
  if (row.maker && !row.hand && Math.abs(row.maker.area / row.area - 1) > 0.1) cautions.push("The program of the instrument put the line under this peak elsewhere, and its area differs by more than 10%. Look at both ends of the line on the plot. Drag across the peak to set them yourself.");

  const said = [`${row.name ? `${row.name} at ${minutes(row.t, 2)}` : `The peak at ${minutes(row.t, 2)}`} has an area of ${withUnit(row.area, unit)}${row.share !== undefined && counted.length > 1 ? ` (${row.share.toFixed(1)}% of the total peak area)` : ""}`, row.plates && `${figure(row.plates, 3)} theoretical plates`, row.tailing && `a symmetry factor of ${row.tailing.toFixed(2)}`, row.resolution && `a resolution of ${row.resolution.toFixed(1)} from the preceding peak`].filter(Boolean) as string[];
  const measured = [row.plates && "plate numbers", row.resolution && "resolution"].filter(Boolean) as string[];
  return {
    results,
    steps,
    cautions,
    sources: [CITE.pharmacopoeia, CITE.ettre],
    written: {
      result: `${t.name}: ${list(said)}.`,
      method: [
        { text: integrated(o.parting, rows.some((r) => r.hand)) },
        ...(measured.length || row.tailing ? [{ text: `${[measured.length && `${list(measured).replace(/^./, (c) => c.toUpperCase())} ${measured.length > 1 || row.plates ? "were" : "was"} calculated from the peak widths at half height`, row.tailing && `symmetry factors${measured.length ? "" : " were calculated"} from the widths at 5% of the peak height`].filter(Boolean).join(", and ").replace(/^./, (c) => c.toUpperCase())}.`, cites: [CITE.pharmacopoeia] }] : []),
      ],
    },
  };
}

/** The table of peaks as text, to be copied. What the marks on the page say has a column of its own there, so that numbers stay numbers. */
export function peakTable(t: Pick<Trace, "yUnit">, rows: RunRow[]): { head: string[]; body: string[][] } {
  const unit = areaUnit(t.yUnit);
  const remarks = (r: RunRow) => [r.out && "not counted", r.flat && "cut off at the top, so area and height are the least that they can be", r.hand && "ends set by hand", drifting(r) && "baseline not clear"].filter(Boolean).join(", ");
  const columns: [string, (r: RunRow) => string | undefined][] = [
    ["Name", (r) => r.name],
    ["t_{R} (min)", (r) => r.t.toFixed(3)],
    [`Area${unit && ` (${unit})`}`, (r) => figure(r.area)],
    ["Area %", (r) => r.share?.toFixed(2)],
    [`Height${t.yUnit && ` (${t.yUnit})`}`, (r) => figure(r.height)],
    ["W_{\u00bd} (min)", (r) => r.half?.toFixed(3)],
    ["N", (r) => (r.plates ? figure(r.plates, 3) : undefined)],
    ["A_{s}", (r) => r.tailing?.toFixed(2)],
    ["R_{s}", (r) => r.resolution?.toFixed(2)],
    ["k", (r) => r.k?.toFixed(2)],
    ["S/N", (r) => (r.noise ? figure(r.noise.ratio, 3) : undefined)],
    ["Instrument\u2019s area", (r) => (r.maker ? figure(r.maker.area) : undefined)],
    ["Remarks", remarks],
  ];
  const kept = columns.filter(([name, of], i) => i < 5 || (name !== "Remarks" ? rows.some((r) => of(r) !== undefined) : rows.some(of)));
  return { head: kept.map(([name]) => name), body: rows.map((r) => kept.map(([, of]) => of(r) ?? "")) };
}

/* ---------- the same peak in several runs ---------- */

export interface Across {
  name: string;
  rows: { run: string; row?: RunRow }[];
  /** Of the runs that have it. */
  mean: { t: number; area: number; height: number };
  /** Relative standard deviations in %, where there are at least two. */
  rsd?: { t: number; area: number; height: number };
}

/** The same peak in another run: the one of that name, or else the one that comes out at that time. */
export const sameIn = (rows: RunRow[], t: number, name?: string): RunRow | undefined => (name && rows.find((q) => q.name === name)) || peakNear(rows.filter((q) => !name || !q.name), t);

/** A peak that several runs have. */
export interface SharedPeak {
  t: number;
  name?: string;
  /** In how many runs, and the smallest and largest area. */
  runs: number;
  areas: [number, number];
  flat: boolean;
}

/** Every peak that at least one of these runs has, by the time at which it comes out. */
export function sharedPeaks(runs: RunRow[][]): SharedPeak[] {
  const all = runs.flatMap((rows, run) => rows.filter((r) => !r.out).map((r) => ({ r, run }))).sort((a, b) => b.r.area - a.r.area);
  const found: (SharedPeak & { in: Set<number> })[] = [];
  for (const { r, run } of all) {
    const near = found.filter((c) => !c.in.has(run) && (r.name && c.name ? r.name === c.name : Math.abs(c.t - r.t) <= reach(r.t))).sort((a, b) => Math.abs(a.t - r.t) - Math.abs(b.t - r.t))[0];
    if (!near) found.push({ t: r.t, name: r.name, runs: 1, areas: [r.area, r.area], flat: r.flat, in: new Set([run]) });
    else {
      near.in.add(run);
      Object.assign(near, { name: near.name ?? r.name, runs: near.runs + 1, areas: [Math.min(near.areas[0], r.area), Math.max(near.areas[1], r.area)], flat: near.flat || r.flat });
    }
  }
  return found.map(({ in: _, ...c }) => c).sort((a, b) => a.t - b.t);
}

/** The one of these that a series is most likely about: in most of the runs, with a name if any has one, and the one that changes most. */
export function likeliest(peaks: SharedPeak[], runs: number): SharedPeak | undefined {
  const rank = (c: SharedPeak) => (c.runs >= 0.6 * runs ? 4 : 0) + (c.flat ? 0 : 2) + (c.name ? 1 : 0);
  return [...peaks].sort((a, b) => rank(b) - rank(a) || b.areas[1] - b.areas[0] - (a.areas[1] - a.areas[0]))[0];
}

/** One peak in every run, with the mean and how much the runs differ. */
export function across(runs: { name: string; rows: RunRow[] }[], t: number, name?: string): Across | null {
  const rows = runs.map((r) => ({ run: r.name, row: sameIn(r.rows, t, name) }));
  const found = rows.flatMap((r) => r.row ?? []);
  if (!found.length) return null;
  const [at, area, height] = [found.map((r) => r.t), found.map((r) => r.area), found.map((r) => r.height)];
  const mean = (values: number[]) => meanOf({ values });
  const rel = (values: number[]) => (100 * sdOf(values)!) / Math.abs(mean(values));
  return { name: name ?? `${mean(at).toFixed(2)} min`, rows, mean: { t: mean(at), area: mean(area), height: mean(height) }, ...(found.length > 1 && { rsd: { t: rel(at), area: rel(area), height: rel(height) } }) };
}
