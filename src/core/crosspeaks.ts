import { nucleusText } from "./nmr";
import { crossPeaks, developPlane, sameNucleus, signed, tellsGroups, usualLevels } from "./plane";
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
  /** The peak lies where that of the solvent belongs. */
  solvent?: boolean;
}

const minus = (s: string) => s.replace(/-(?=\d)/g, "\u2212");
/** Shifts of hydrogen are given to 0.01 ppm, and those of other nuclei to 0.1 ppm. */
export const shiftText = (v: number, nucleus: string): string => minus(v.toFixed(nucleus === "1H" ? 2 : 1));
/** How far two shifts can be apart and still be the same, in ppm. */
export const nearness = (nucleus: string): number => (nucleus === "1H" ? 0.03 : 0.4);

/** All peaks above a height, with the two halves of a spectrum of equal nuclei put together. */
export function pairsOf(t: PlaneTrace, least?: number, most = 400): PairRow[] {
  const p = t.plane;
  const { sheet } = developPlane(p);
  const peaks = crossPeaks(sheet, p, least ?? usualLevels(sheet).least, most);
  const edited = tellsGroups(p);
  if (!sameNucleus(p)) {
    const top = Math.max(...peaks.map((q) => Math.abs(q.height)));
    // the lists don't say which hydrogens are on which carbon, but nothing else is likely where two of these shifts meet
    const known = (p.sort === "HSQC" || p.sort === "HMQC") && p.nuclei[0] === "1H" && p.nuclei[1] === "13C" && p.solvent ? SOLVENT[p.solvent] : undefined;
    const ofSolvent = (q: { x: number; y: number }) => known !== undefined && known.H.some((h) => Math.abs(q.x - h.at) < 1.5 * nearness("1H")) && known.C.some((c) => Math.abs(q.y - c.at) < 1.5 * nearness("13C"));
    return peaks.map((q) => ({ x: q.x, y: q.y, share: q.height / top, ...(edited && { group: q.height > 0 ? "CH, CH_{3}" as const : "CH_{2}" as const }), ...(ofSolvent(q) && { solvent: true }) }));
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
    out.push({ x: Math.max(a, b), y: Math.min(a, b), share: Math.max(Math.abs(q.height), mate >= 0 ? Math.abs(off[mate].height) : 0) * Math.sign(q.height), both: mate >= 0 });
  });
  const top = Math.max(...out.map((q) => Math.abs(q.share)));
  return out.map((q) => ({ ...q, share: q.share / top }));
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

/** The list with the way it was made. */
export function pairsReport(t: PlaneTrace, rows: PairRow[], named: (r: PairRow) => string = () => ""): Report {
  const p = t.plane;
  const same = sameNucleus(p);
  const [a, b] = p.nuclei.map(nucleusText);
  const lone = rows.filter((r) => r.both === false).length;
  return {
    results: [
      { name: same ? "Pairs" : "Peaks", value: String(rows.length), ...(tellsGroups(p) && { note: `${rows.filter((r) => r.group === "CH_{2}").length} of CH_{2} groups` }) },
    ],
    steps: [
      `A peak is a point higher than all others within the width of a multiplet around it, above the lowest contour, and at least 6 times as high as the scatter of its own column and row.`,
      `Its shifts are the middle of the part of it that is higher than 40% of its top.`,
      ...(same ? [`A peak at (${a}, ${b}) and its mirror image on the other side of the diagonal are one pair. Peaks on the diagonal are left out.`] : []),
      ...(tellsGroups(p) ? ["In this edited spectrum, CH and CH_{3} groups point up and CH_{2} groups point down."] : []),
    ],
    cautions: [
      ...(p.edited && signed(p) && !tellsGroups(p) ? ["All peaks have the same sign, so this edited spectrum doesn\u2019t tell CH_{2} groups from CH and CH_{3} groups."] : []),
      ...(tellsGroups(p) && !p.how.flip ? ["Which sign is that of CH_{2} groups was judged from where such groups usually are. Check it with a peak that you know. You can turn the signs round under \u201cFrom signals to the map\u201d."] : []),
      ...(lone ? [`${lone} ${lone > 1 ? "pairs were" : "pair was"} found on one side of the diagonal only, which can be noise.`] : []),
      ...(p.how.from === "signal" && p.fid && p.fid.mode === "size" && !same ? ["The experiment was recorded without a phase along the vertical axis, so shifts there are less certain."] : []),
      ...(p.sort === "HMBC" ? ["An HMBC spectrum can also show pairs over one bond, as two peaks about 120 to 170 Hz apart around the hydrogen shift."] : []),
      ...(p.sort === "HSQC-TOCSY" || p.sort === "HMQC-TOCSY" ? ["Besides the hydrogens on a carbon, this spectrum shows those that are coupled to them, so a pair needn\u2019t be one CH group."] : []),
      ...(p.sort === "H2BC" ? ["An H2BC spectrum shows pairs over two bonds, and only for carbons that carry a hydrogen themselves."] : []),
      ...(p.sort === "NOESY" || p.sort === "ROESY" ? ["Pairs can also come from exchange, and in short experiments from couplings. Compare their signs with that of the diagonal."] : []),
    ],
    sources: [],
    written: {
      result: pairsText(t, rows, named),
      method: [{ text: `Shifts of cross peaks are the centres of the peaks above the lowest contour.` }],
    },
  };
}
