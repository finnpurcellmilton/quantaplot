import { list } from "./labels";
import { CITE } from "./sources";
import type { Report } from "./working";
import { hidden, linesOf, peakWidth, XRAYS, type Line, type XrayPeak } from "./xrays";

/* The working behind the elements of an EDX spectrum. */

/** The symbols in what somebody typed: "Cd, Se" or "cd se". */
export function symbolsIn(text: string): { known: string[]; unknown: string[] } {
  const words = text.split(/[^A-Za-z]+/).filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
  const all = [...new Set(words)];
  return { known: all.filter((w) => XRAYS.has(w)), unknown: all.filter((w) => !XRAYS.has(w)) };
}

/** Lines of a family that a detector doesn't separate count as one, which goes from `at` to `to`. */
type Seen = Line & { to?: number };

export interface Explained {
  elements: { element: string; found: { peak: XrayPeak; line: Seen }[]; /** Main lines that should show as well. */ absent: Seen[] }[];
  /** Every peak with the lines of the chosen elements first, and then other elements that would fit it. */
  peaks: { peak: XrayPeak; fits: Seen[]; /** One of the chosen elements accounts for it. */ named: boolean }[];
  /** Rises above chance that may be bends in the background as well. */
  shallow: XrayPeak[];
}

/** Elements that are common in samples, or in the microscope and the grid. */
const COMMON = "C N O F Na Mg Al Si P S Cl K Ca Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Sr Y Zr Nb Mo Ru Rh Pd Ag Cd In Sn Sb Te I Cs Ba La Ce Nd Eu Gd Tb Er Yb Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi".split(" ");

const near = (at: number, line: Seen) => {
  const slack = 0.33 * peakWidth(line.at) + 0.012;
  return at > line.at - slack && at < (line.to ?? line.at) + slack;
};

/** The lines of an element as a detector shows them: the L lines of copper are one peak, those of cadmium are two. */
function shown(element: string, to: number): Seen[] {
  const out: Seen[] = [];
  for (const line of linesOf(element, 0.15, to)) {
    const last = out.at(-1);
    if (last?.main && /^[LM]\u03b1$/.test(last.name) && line.name === `${last.name[0]}\u03b2` && line.at - last.at < 0.8 * peakWidth(line.at)) Object.assign(last, { name: last.name[0], to: line.at });
    else out.push({ ...line });
  }
  return out;
}

/** Which peaks these elements account for. `to` is where the spectrum ends, in keV. */
export function explain(peaks: XrayPeak[], elements: string[], to: number, shallow: XrayPeak[] = []): Explained {
  /** Lines at high energies can be too weak to see, and those at the bottom are taken up by the window of the detector. */
  const missing = (lines: Seen[]) => lines.filter((l) => l.main && l.at > 0.35 && l.at < Math.min(12, 0.6 * to) && !hidden(l, peaks) && !peaks.some((p) => near(p.at, l)));
  const out = elements.map((element) => {
    const lines = shown(element, to);
    const found: { peak: XrayPeak; line: Seen }[] = [];
    // two lines of one element under one peak are named after the stronger one
    for (const line of [...lines].sort((a, b) => Number(b.main) - Number(a.main))) {
      const best = peaks.filter((p) => near(p.at, line)).sort((a, b) => Math.abs(a.at - line.at) - Math.abs(b.at - line.at))[0];
      if (best && !found.some((f) => f.peak === best)) found.push({ peak: best, line });
    }
    found.sort((a, b) => a.line.at - b.line.at);
    return { element, found, absent: missing(lines) };
  });
  // an element whose other lines are nowhere to be seen is no rival
  const rivals = COMMON.filter((e) => !elements.includes(e)).map((e) => shown(e, to)).filter((lines) => !missing(lines).length).flatMap((lines) => lines.filter((l) => l.main));
  return {
    elements: out,
    peaks: peaks.map((peak) => {
      const mine = out.flatMap((e) => e.found.filter((f) => f.peak === peak).map((f) => f.line));
      const others = rivals.filter((l) => near(peak.at, l)).sort((a, b) => Math.abs(a.at - peak.at) - Math.abs(b.at - peak.at));
      return { peak, fits: [...mine, ...others.slice(0, 4)], named: mine.length > 0 };
    }),
    shallow,
  };
}

/** What to say about rises that aren\u2019t counted as peaks. */
export function shallowText(shallow: XrayPeak[]): string {
  if (!shallow.length) return "";
  const at = shallow.slice(0, 6).map((p) => `${keV(p.at)} keV (${p.net.toFixed(0)} counts, ${p.sure.toFixed(0)} times their uncertainty)`);
  return `The counts also rise a little at ${list(at)}${shallow.length > 6 ? " and more" : ""}. That is more than chance, but less than a tenth of the background there, so it can be a small amount of an element or a bend in the background. ${shallow.length === 1 ? "It isn\u2019t" : "They aren\u2019t"} counted as ${shallow.length === 1 ? "a peak" : "peaks"}.`;
}

const keV = (v: number) => v.toFixed(2);
const said = (l: Seen) => `${l.element} ${l.name.replace("\u2082", "_{2}")}`;

/** `e` holds the elements that were chosen. */
export function elementsReport(name: string, e: Explained, simulated = false): Report {
  const there = e.elements.filter((q) => q.found.length);
  const not = e.elements.filter((q) => !q.found.length);
  const lines = (q: Explained["elements"][number]) => q.found.map((f) => `${f.line.name.replace("\u2082", "_{2}")} ${keV(f.line.at)}`).join(", ");
  const cautions: string[] = [];
  if (not.length) cautions.push(`No clear peak lies at the lines of ${list(not.map((q) => q.element))}.`);
  if (e.shallow.length) cautions.push(shallowText(e.shallow));
  for (const q of there) if (q.absent.length) cautions.push(`${q.element} should also show ${list(q.absent.map((l) => `${l.name} at ${keV(l.at)} keV`))}, where no clear peak was found.`);
  // elements that are known only by peaks that others could have made
  const doubtful = there.flatMap((q) => {
    const rivals = q.found.map((f) => e.peaks.find((p) => p.peak === f.peak)!.fits.filter((l) => l.element !== q.element && l.main));
    return rivals.every((r) => r.length) ? [`${q.element} (${q.found.map((f, i) => `${keV(f.line.at)} keV also fits ${list(rivals[i].slice(0, 3).map(said))}`).join("; ")})`] : [];
  });
  if (doubtful.length) cautions.push(`Other elements would fit the peaks of ${list(doubtful)}.`);
  const unnamed = e.peaks.filter((p) => !p.named);
  if (unnamed.length) cautions.push(`${unnamed.length === 1 ? "One peak isn\u2019t" : `${unnamed.length} peaks aren\u2019t`} accounted for: ${list(unnamed.slice(0, 6).map((p) => `${keV(p.peak.at)} keV`))}${unnamed.length > 6 ? " and more" : ""}.`);
  if (!simulated && there.some((q) => q.element === "C" || q.element === "Cu" || q.element === "Ni" || q.element === "Au")) cautions.push("Carbon, copper, nickel and gold can come from the grid, its film and the holder, so a spectrum of an empty part of the grid tells you whether they belong to the sample.");
  const all = there.map((q) => `${q.element} (${lines(q)} keV)`);
  return {
    results: [{ name: "Elements", value: there.length ? list(there.map((q) => q.element)) : "none" }],
    steps: [
      `Peaks are places where the counts stand above the background by more than 6 times their uncertainty, which comes from the number of counts, and by a tenth of the background or more. The background is what is left after narrow features are cut off. ${e.peaks.length} ${e.peaks.length === 1 ? "peak was" : "peaks were"} found.`,
      `A line belongs to a peak when the two lie within about a third of the width that a detector gives, 0.13 keV at 5.9 keV and less below.`,
      ...there.map((q) => `${q.element}: ${q.found.map((f) => `peak at ${f.peak.at.toFixed(3)} keV with ${f.peak.net.toFixed(0)} counts above the background, ${f.line.name.replace("\u2082", "_{2}")} expected at ${f.line.at.toFixed(3)}${f.line.to ? ` to ${f.line.to.toFixed(3)}` : ""} keV`).join("; ")}.`),
      "Counts aren\u2019t amounts. A ratio of elements needs the sensitivity of the detector for each line, which the program of the microscope applies.",
    ],
    cautions,
    sources: [CITE.elam],
    written: {
      result: there.length ? `The EDX spectrum of ${name} shows the lines of ${list(all)}.` : "",
      method: [{ text: "Peaks in the EDX spectra were assigned with tabulated energies of the X-ray lines.", cites: [CITE.elam] }],
    },
  };
}
