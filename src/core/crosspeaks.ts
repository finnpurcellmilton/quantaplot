import { nucleusText } from "./nmr";
import { crossPeaks, developPlane, EDGE, RIPPLES, sameNucleus, signed, tellsGroups, usualLevels, type CrossPeak, type Sheet } from "./plane";
import { sortText } from "./planetext";
import { SOLVENT } from "./shifts";
import type { Spectrum } from "./types";
import type { Report } from "./working";

/* The list of peaks of a two-dimensional spectrum: which shifts belong together. */

export type PlaneTrace = Pick<Spectrum, "name"> & { plane: NonNullable<Spectrum["plane"]> };

export interface PairRow {
  /** Shifts across and up. For two hydrogens the higher one comes first. */
  x: number;
  y: number;
  /** As a share of the highest one in the list, below zero for one that points down. */
  share: number;
  /** Among equal nuclei: is the same pair found on the other side of the diagonal too? */
  both?: boolean;
  /** In an edited spectrum: what the sign says. */
  group?: "CH, CH_{3}" | "CH_{2}";
  /** Its sign says nothing, as a much higher peak of the other sign is right beside it. */
  unclear?: boolean;
  /** The peak lies where that of the solvent belongs. */
  solvent?: boolean;
  /** It is near an end of the upper axis and can be noise, or a signal that belongs to no carbon. */
  edge?: boolean;
  /** It can be a ripple of a much higher peak in its column or row. Of a pair, both halves are. */
  ripple?: boolean;
  /** In an HMBC spectrum: it can be one half of a pair over one bond, which this kind of spectrum shows as one peak. */
  half?: string;
}

/** Peaks that are only reported if somebody asks for them. */
export const setApart = (r: PairRow): boolean => r.solvent === true || r.edge === true || r.ripple === true || r.half !== undefined;

const minus = (s: string) => s.replace(/-(?=\d)/g, "\u2212");
/** Shifts of hydrogen are given to 0.01 ppm, and those of other nuclei to 0.1 ppm. */
export const shiftText = (v: number, nucleus: string): string => minus(v.toFixed(nucleus === "1H" ? 2 : 1));
/** How far two shifts can be apart and still be the same, in ppm. */
export const nearness = (nucleus: string): number => (nucleus === "1H" ? 0.03 : 0.4);

/**
 * How far beside a strong peak its lobes of the other sign can be along the lower axis, in Hz, and how much lower they are.
 * They are of the same carbon, so along the upper axis they differ by a small part of the finest step only.
 */
const LOBE = { far: 40, times: 4, off: 0.15 };
/** The same up the other axis, in the finest steps that the recording tells apart. */
const RIPPLE = { far: 1.5, times: 8 };

/**
 * Peaks that can be a part of a much higher one of the other sign right beside them. Couplings between hydrogens leave
 * lobes at the foot of a strong peak in its own row, and the end of the recording leaves ripples in its column.
 */
function lobes(peaks: CrossPeak[], s: Sheet, p: PlaneTrace["plane"]): Set<CrossPeak> {
  const [a, b] = p.nuclei.map(nearness);
  const beside = LOBE.far / (p.mhz[0] || 400);
  const step = ((s.grain?.[1] ?? 0) * Math.abs(s.y[1] - s.y[0])) / (s.ny - 1);
  const level = Math.min(b, Math.max(b / 4, LOBE.off * step));
  return new Set(peaks.filter((q) => peaks.some((o) => {
    if (Math.sign(o.height) === Math.sign(q.height)) return false;
    const [dx, dy, times] = [Math.abs(o.x - q.x), Math.abs(o.y - q.y), Math.abs(o.height / q.height)];
    return (dy < level && dx < beside && times >= LOBE.times) || (dx < a && dy < RIPPLE.far * step && times >= RIPPLE.times);
  })));
}

/** The kinds of spectra that show pairs over one bond, each as one peak. */
const isDirect = (p: PlaneTrace["plane"]): boolean => p.sort === "HSQC" || p.sort === "HMQC";

/**
 * How far apart the two halves of a pair over one bond are in an HMBC spectrum, in Hz: from methyl groups to alkynes. And
 * how far their middle can be from the hydrogen, and how much higher one can be, as it can lie on another peak.
 */
const HALVES = { least: 110, most: 260, off: 5, times: 3 };

/**
 * Peaks at the shift of a carbon that are as far on one side of its hydrogen as on the other. An HSQC spectrum is
 * recorded without the coupling between the two, and an HMBC spectrum with it.
 */
function halvesAround(peaks: CrossPeak[], mhz: number, x: number, y: number, off: number, far: number): CrossPeak[] {
  const near = peaks.filter((q) => Math.abs(q.y - y) < far);
  return near.filter((q) => near.some((o) => {
    const [apart, times] = [Math.abs(o.x - q.x) * mhz, Math.abs(o.height / q.height)];
    return apart > HALVES.least && apart < HALVES.most && Math.abs((o.x + q.x) / 2 - x) < off && times < HALVES.times && times > 1 / HALVES.times;
  }));
}

/** The halves in an HMBC spectrum, with the kind of spectrum among some others that shows their pairs. One in another solvent is of another sample. */
function halvesOf(peaks: CrossPeak[], p: PlaneTrace["plane"], among: PlaneTrace[]): Map<CrossPeak, string> {
  const [mhz, far] = [p.mhz[0] || 400, nearness(p.nuclei[1])];
  const beside = p.sort === "HMBC" ? among.filter(({ plane: o }) => isDirect(o) && o.nuclei.join() === p.nuclei.join() && (!o.solvent || !p.solvent || o.solvent === p.solvent)) : [];
  return new Map(beside.flatMap((o) => pairsOf(o).filter((d) => !d.edge && !d.ripple).flatMap((d) => halvesAround(peaks, mhz, d.x, d.y, HALVES.off / mhz, far).map((q): [CrossPeak, string] => [q, o.plane.sort]))));
}

/** All peaks above a height, with the two halves of a spectrum of equal nuclei put together. An HMBC spectrum is compared with those `among` which are HSQC spectra of the same sample. */
export function pairsOf(t: PlaneTrace, least?: number, most = 400, among: PlaneTrace[] = []): PairRow[] {
  const p = t.plane;
  const { sheet } = developPlane(p);
  const peaks = crossPeaks(sheet, p, least ?? usualLevels(sheet).least, most);
  const edited = tellsGroups(p);
  if (!sameNucleus(p)) {
    const sure = peaks.filter((q) => !q.edge);
    const top = Math.max(...(sure.length ? sure : peaks).map((q) => Math.abs(q.height)));
    // the lists don't say which hydrogens are on which carbon, but nothing else is likely where two of these shifts meet
    const known = (isDirect(p) || p.sort === "HMBC") && p.nuclei[0] === "1H" && p.nuclei[1] === "13C" && p.solvent ? SOLVENT[p.solvent] : undefined;
    const [h0, c0] = [1.5 * nearness("1H"), 1.5 * nearness("13C")];
    const split = new Set(p.sort === "HMBC" && known ? known.H.flatMap((h) => known.C.flatMap((c) => halvesAround(peaks, p.mhz[0] || 400, h.at, c.at, h0, c0))) : []);
    const ofSolvent = (q: CrossPeak) => split.has(q) || (known !== undefined && known.H.some((h) => Math.abs(q.x - h.at) < h0) && known.C.some((c) => Math.abs(q.y - c.at) < c0));
    const halves = halvesOf(peaks, p, among);
    const parts = edited ? lobes(peaks, sheet, p) : undefined;
    const says = (q: CrossPeak): Partial<PairRow> => (parts?.has(q) ? { unclear: true } : { group: q.height > 0 ? "CH, CH_{3}" : "CH_{2}" });
    return peaks.map((q) => ({ x: q.x, y: q.y, share: q.height / top, ...(edited && says(q)), ...(ofSolvent(q) && { solvent: true }), ...(q.edge && { edge: true }), ...(q.ripple && { ripple: true }), ...(halves.has(q) && { half: halves.get(q) }) }));
  }
  // what lies on the diagonal, and the lines of a multiplet beside it, say nothing about pairs
  const wide = Math.max(0.05, 30 / (p.mhz[0] || 400));
  const off = peaks.filter((q) => Math.abs(q.x - q.y) > wide);
  const near = nearness(p.nuclei[0]) * 1.5;
  const out: PairRow[] = [];
  const used = new Set<number>();
  off.forEach((q, i) => {
    if (used.has(i)) return;
    let mate = -1;
    off.forEach((o, k) => {
      if (k === i || used.has(k) || Math.sign(o.height) !== Math.sign(q.height)) return;
      const d = Math.max(Math.abs(o.x - q.y), Math.abs(o.y - q.x));
      if (d < near && (mate < 0 || d < Math.max(Math.abs(off[mate].x - q.y), Math.abs(off[mate].y - q.x)))) mate = k;
    });
    if (mate >= 0) used.add(mate);
    // the lower axis is the sharper one, so both shifts are read there where both peaks are
    const [a, b] = mate >= 0 ? [q.x, off[mate].x] : [q.x, q.y];
    out.push({ x: Math.max(a, b), y: Math.min(a, b), share: Math.max(Math.abs(q.height), mate >= 0 ? Math.abs(off[mate].height) : 0) * Math.sign(q.height), both: mate >= 0, ...(q.ripple && (mate < 0 || off[mate].ripple) && { ripple: true }) });
  });
  const top = Math.max(...out.map((q) => Math.abs(q.share)));
  return out.map((q) => ({ ...q, share: q.share / top }));
}

/** A signal of a one-dimensional spectrum, with the name that was typed for it, or an empty one. */
export interface NamedSignal {
  from: number;
  to: number;
  text: string;
}

/** The name of the one signal at a shift. Between two of them it is anybody's guess, so there is none. */
function nameAt(v: number, signals: NamedSignal[], near: number): string {
  const within = (room: number) => signals.filter((s) => v > s.from - room && v < s.to + room);
  const at = within(0).length ? within(0) : within(near);
  return at.length === 1 ? at[0].text : "";
}

/**
 * What a pair of a list is called by the names of the signals at its two shifts: "H-3/C-3". One name will do for a pair
 * over one bond. Any other needs both, as one alone would look like the name of the pair.
 */
export function nameFrom(r: PairRow, rows: PairRow[], p: PlaneTrace["plane"], signals: [NamedSignal[], NamedSignal[]]): string {
  if (r.unclear || setApart(r)) return "";
  const near = p.nuclei.map(nearness);
  const [a, b] = [r.x, r.y].map((v, k) => nameAt(v, signals[k], near[k]));
  if (a && b) return a === b && !sameNucleus(p) ? a : `${a}/${b}`;
  // a hydrogen is on one carbon, so a lower peak at the same shift is something else
  return isDirect(p) && (b || rows.every((o) => Math.abs(o.x - r.x) >= near[0] || Math.abs(o.share) <= Math.abs(r.share))) ? a || b : "";
}

/** The rows in the order of a report: by the shift of the other nucleus, or by the higher shift among equal ones. */
export const inOrder = (rows: PairRow[], same: boolean): PairRow[] => [...rows].sort((a, b) => (same ? b.x - a.x || b.y - a.y : b.y - a.y || b.x - a.x));

/** What the shifts of a list are called: "δ_{H}/δ_{C}". */
export function pairName(nuclei: [string, string]): string {
  const symbol = (n: string) => `\u03b4_{${n.replace(/^\d+/, "")}}`;
  return `${symbol(nuclei[0])}${nuclei[0] === nuclei[1] ? "\u2013" : "/"}${symbol(nuclei[1])}`;
}

/** One pair as it is written in a paper. */
export function pairText(r: Pick<PairRow, "x" | "y">, nuclei: [string, string]): string {
  return `${shiftText(r.x, nuclei[0])}${nuclei[0] === nuclei[1] ? "\u2013" : "/"}${shiftText(r.y, nuclei[1])}`;
}

/** The peaks as one line for a paper. `named` gives the name that was typed for a peak. */
export function pairsText(t: PlaneTrace, rows: PairRow[], named: (r: PairRow) => string = () => ""): string {
  const { nuclei, mhz, solvent } = t.plane;
  const where = [mhz[0] > 0 && `${Math.round(mhz[0])} MHz`, solvent && (SOLVENT[solvent]?.text ?? solvent)].filter(Boolean).join(", ");
  const one = (r: PairRow) => {
    const about = named(r) || (r.group ?? "").replace("CH, CH_{3}", "CH or CH_{3}");
    return `${pairText(r, nuclei)}${about ? ` (${about})` : ""}`;
  };
  return `${sortText(t)}${where ? ` (${where})` : ""}: ${pairName(nuclei)} ${rows.map(one).join(", ")}.`;
}

/** What a hydrogen is on, in words. */
const ELEMENT: Record<string, string> = { "13C": "carbon", "15N": "nitrogen" };

/** Peaks by their shifts, as many as can be read. */
function listOf(rows: PairRow[], nuclei: [string, string], most = 12): string {
  const all = rows.map((r) => pairText(r, nuclei));
  return all.length > most + 1 ? `${all.slice(0, most).join(", ")} and ${all.length - most} more` : all.join(", ");
}

/** The list with the way it was made. `apart` are peaks that aren't in it, as they are near the ends of the upper axis, or can be ripples or halves. */
export function pairsReport(t: PlaneTrace, rows: PairRow[], named: (r: PairRow) => string = () => "", apart: PairRow[] = []): Report {
  const p = t.plane;
  const same = sameNucleus(p);
  const [a, b] = p.nuclei.map(nucleusText);
  const { sheet } = developPlane(p);
  const lone = rows.filter((r) => r.both === false).length;
  // somebody who names a peak knows what it is
  const unclear = rows.filter((r) => r.unclear && !named(r));
  const [ripples, halves, without] = [apart.filter((r) => r.ripple), apart.filter((r) => r.half && !r.ripple), apart.filter((r) => r.edge && !r.ripple)];
  const direct = [...halves, ...rows].find((r) => r.half)?.half;
  const atEdge = without.length > 0 || rows.some((r) => r.edge);
  const element = ELEMENT[p.nuclei[1]] ?? b;
  return {
    results: [
      { name: same ? "Pairs" : "Peaks", value: String(rows.length), ...(tellsGroups(p) && { note: `${rows.filter((r) => r.group === "CH_{2}").length} of CH_{2} groups` }) },
    ],
    steps: [
      `A peak is a point higher than all others within the width of a multiplet around it, above the lowest contour, and at least 6 times as high as the scatter of its own column and row.`,
      `Its shifts are the middle of the part of it that is higher than 40% of its top.`,
      ...(atEdge ? [`Hydrogens that aren\u2019t on a ${element} can leave signals at the ends of the vertical axis, with more noise beside them. A peak right at an end, or less than ${EDGE.times} times as high as the scatter beside such a signal, is only reported if somebody ticked it.`] : []),
      ...(ripples.length || rows.some((r) => r.ripple) ? [`The end of the recording leaves ripples on both sides of a high peak, in its column and row. A peak less than 1/${RIPPLES.times} as high as another one near it there, with something similar at the same distance on the other side, is only reported if somebody ticked it.${sheet.rough && signed(p) ? ` So is one in the same column that points the other way and is less than 1/${RIPPLES.rough} as high.` : ""}`] : []),
      ...(direct ? [`An HMBC spectrum can also show a pair over one bond, as two peaks ${HALVES.least} to ${HALVES.most} Hz apart. Where the ${direct} spectrum has a pair in the middle between two peaks (within ${HALVES.off} Hz and ${nearness(p.nuclei[1])} ppm), and neither is ${HALVES.times} times as high as the other, they are only reported if somebody ticked them.`] : []),
      ...(same ? [`A peak at (${a}, ${b}) and its mirror image on the other side of the diagonal are one pair. Peaks on the diagonal are left out.`] : []),
      ...(tellsGroups(p) ? [
        "In this edited spectrum, CH and CH_{3} groups point up and CH_{2} groups point down.",
        ...(unclear.length ? [`A weak peak gets no group where one of the opposite sign is right beside it: one at least ${LOBE.times} times as high at the same shift of ${b} and within ${LOBE.far} Hz, or one at least ${RIPPLE.times} times as high at the same shift of ${a} and hardly further off than the recording tells apart.`] : []),
      ] : []),
    ],
    cautions: [
      ...(p.edited && signed(p) && !tellsGroups(p) ? ["All peaks have the same sign, so this edited spectrum doesn\u2019t tell CH_{2} groups from CH and CH_{3} groups."] : []),
      ...(tellsGroups(p) && !p.how.flip ? ["Which sign is that of CH_{2} groups was judged from where such groups usually are. Check it with a peak that you know. You can invert the signs under \u201cProcess the 2D spectrum\u201d."] : []),
      ...(unclear.length ? [`${unclear.length > 1 ? `${unclear.length} weak peaks have` : "1 weak peak has"} no group: ${unclear.map((r) => pairText(r, p.nuclei)).join(", ")}. A much stronger peak of the opposite sign is right beside ${unclear.length > 1 ? "each of them" : "it"}, and strong peaks often leave such a trace. Leave out what isn\u2019t real.`] : []),
      ...(without.length ? [`${without.length > 1 ? `${without.length} peaks` : "1 peak"} near the ends of the vertical axis ${without.length > 1 ? "aren\u2019t" : "isn\u2019t"} reported: ${listOf(without, p.nuclei)}. ${without.length > 1 ? "They" : "It"} can be noise, or belong to hydrogens that aren\u2019t on a ${element}. Look at ${without.length > 1 ? "them" : "it"} on the map, and tick what is real.`] : []),
      ...(ripples.length ? [`${ripples.length > 1 ? `${ripples.length} weak ${same ? "pairs" : "peaks"} that can be ripples of a much higher peak aren\u2019t` : `1 weak ${same ? "pair" : "peak"} that can be a ripple of a much higher peak isn\u2019t`} reported: ${listOf(ripples, p.nuclei)}. Tick what is real.`] : []),
      ...(halves.length ? [`${halves.length > 1 ? `${halves.length} peaks that can be halves of pairs over one bond aren\u2019t` : "1 peak that can be half of a pair over one bond isn\u2019t"} reported: ${listOf(halves, p.nuclei)}. The ${direct} spectrum has a pair in the middle between two such peaks. Tick what is real.`] : []),
      ...(lone ? [`${lone} ${lone > 1 ? "pairs were" : "pair was"} found on one side of the diagonal only, which can be noise.`] : []),
      ...(p.how.from === "signal" && p.fid && p.fid.mode === "size" && !same ? ["The experiment was recorded without a phase along the vertical axis, so shifts there are less certain."] : []),
      ...(p.sort === "HMBC" ? ["An HMBC spectrum can also show pairs over one bond, as two peaks about 120 to 170 Hz apart around the hydrogen shift. The page finds them only if the HSQC spectrum of the sample is on the same tab, and no other signal lies on one of the two."] : []),
      ...(p.sort === "HSQC-TOCSY" || p.sort === "HMQC-TOCSY" ? ["Besides the hydrogens on a carbon, this spectrum shows those that are coupled to them, so a pair needn\u2019t be one CH group."] : []),
      ...(p.sort === "H2BC" ? ["An H2BC spectrum shows pairs over two bonds, and only for carbons that carry a hydrogen themselves."] : []),
      ...(p.sort === "NOESY" || p.sort === "ROESY" ? ["Pairs can also come from exchange, and in short experiments from couplings. Compare their signs with that of the diagonal."] : []),
    ],
    sources: [],
    written: {
      result: pairsText(t, rows, named),
      method: [{ text: "The chemical shifts of cross peaks were taken at the centres of the peaks above the lowest contour level." }],
    },
  };
}
