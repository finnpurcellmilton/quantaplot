import { augerOf, CORES, nameOf } from "./levels";
import { list } from "./labels";
import { countIn, mainOf, photonOf, tubeOf, USUAL, type Photo } from "./photo";
import type { Points } from "./process";
import { CITE } from "./sources";
import type { Report } from "./working";

/*
 * Which elements the survey of an XPS measurement shows. Every element has several lines whose distances and strengths are
 * known, so one that explains a peak has to show its other lines as well.
 */

export interface SurveyPeak {
  at: number;
  /** How far it stands above the background beside it. */
  net: number;
  /** That, in units of its uncertainty. */
  sure: number;
}

export interface SurveyLine {
  element: string;
  /** "2p", or "KLL" for Auger electrons. */
  name: string;
  at: number;
  /** The line that the element is known by. */
  main: boolean;
  /** How strong it should be, over the others of its element. */
  strength: number;
  /** The weaker one of two, which is never named. */
  second?: boolean;
  auger?: boolean;
  /** This much higher lies a second line that a survey doesn't separate from it. */
  with?: number;
}

type Survey = Points & { photo?: Photo; raw?: Points };

/** From readings to how far they stand above what lies on both sides, at one width and with the uncertainty of that. */
interface Sieve {
  net(at: number): { net: number; error: number };
}

function sieve({ x, y }: Points, half: number, count: number | undefined): Sieve {
  const n = x.length;
  const sums = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) sums[i + 1] = sums[i] + y[i];
  const step = (x[n - 1] - x[0]) / (n - 1);
  const place = (v: number) => Math.min(n, Math.max(0, Math.ceil((v - x[0]) / step - 1e-9)));
  const mean = (a: number, b: number): [number, number] => {
    const [i, j] = [place(a), place(b + 1e-6)];
    return [j > i ? (sums[j] - sums[i]) / (j - i) : NaN, j - i];
  };
  return {
    net(at) {
      const [mid, m] = mean(at - half, at + half);
      const [left, l] = mean(at - 4 * half, at - 2 * half);
      const [right, r] = mean(at + 2 * half, at + 4 * half);
      if (!(m > 0 && l > 0 && r > 0)) return { net: 0, error: Infinity };
      const under = (left + right) / 2;
      // a background isn't quite straight either, which counts as an error of its own
      const bent = 0.003 * under;
      return { net: mid - under, error: Math.sqrt((count ?? 0) * Math.max(mid, 0) * (1 / m + 1 / (4 * l) + 1 / (4 * r)) + bent * bent) || 1e-9 };
    },
  };
}

/** Half of the stretch that is averaged over, in eV, for sharp lines and for those of Auger electrons. */
const HALVES = [1.1, 1.8, 3.2];

function sievesOf(t: Survey): Sieve[] {
  const raw = t.raw ?? t;
  const step = (t.x[t.x.length - 1] - t.x[0]) / (t.x.length - 1);
  const count = countIn(raw.y, t.photo?.count) ?? undefined;
  return HALVES.map((h) => sieve(t, Math.max(h, 1.01 * step), count));
}

const best = (all: Sieve[], at: number): { net: number; sure: number; error: number } =>
  all.map((s) => s.net(at)).map(({ net, error }) => ({ net, error, sure: net / error })).reduce((a, b) => (b.sure > a.sure ? b : a));

/** So many times its uncertainty must a peak stand above the background. */
const SURE = 6;

/** The peaks of a survey, from low to high energies. */
export function surveyPeaks(t: Survey): SurveyPeak[] {
  const all = sievesOf(t);
  const n = t.x.length;
  const seen = Array.from(t.x, (at) => best(all, at));
  const tops: SurveyPeak[] = [];
  const step = (t.x[n - 1] - t.x[0]) / (n - 1);
  const reach = Math.max(1, Math.round(1.5 / step));
  const stride = Math.max(1, Math.round(0.8 / step));
  const soft = Array.from(t.y, (_, i) => {
    let [sum, all] = [0, 0];
    for (let k = Math.max(0, i - stride); k <= Math.min(n - 1, i + stride); k++) {
      const w = stride + 1 - Math.abs(k - i);
      [sum, all] = [sum + w * t.y[k], all + w];
    }
    return sum / all;
  });
  for (let i = 1; i < n - 1; i++) {
    if (seen[i].sure < SURE) continue;
    let top = true;
    for (let j = Math.max(0, i - reach); j <= Math.min(n - 1, i + reach) && top; j++) top = seen[j].net < seen[i].net || j === i || (seen[j].net === seen[i].net && j > i);
    if (!top) continue;
    // uphill from there to the top of the line, which the wide averages miss where two lines lie close together
    let at = i;
    for (;;) {
      let next = at;
      for (let k = Math.max(0, at - stride); k <= Math.min(n - 1, at + stride); k++) if (soft[k] > soft[next]) next = k;
      if (next === at || Math.abs(t.x[next] - t.x[i]) > 3.6) break;
      at = next;
    }
    const same = tops.find((p) => p.at === t.x[at]);
    if (!same) tops.push({ at: t.x[at], net: seen[i].net, sure: seen[i].sure });
    else if (seen[i].net > same.net) Object.assign(same, { net: seen[i].net, sure: seen[i].sure });
  }
  return tops.sort((a, b) => a.at - b.at);
}

/** The escape of electrons from deeper down grows with their energy to about this power. */
export const DEEPER = 0.75;

/** The lines of an element that fall into a survey, the main one first. */
export function linesIn(element: string, t: Pick<Survey, "x" | "photo">): SurveyLine[] {
  const photon = photonOf(t);
  const tube = tubeOf(t) ?? "Al";
  const [from, to] = [t.x[0], t.x[t.x.length - 1]];
  const main = mainOf(element, tube);
  const out: SurveyLine[] = [];
  for (const c of CORES.get(element) ?? []) {
    const energy = photon - c.at;
    if (!(energy > 20)) continue;
    const seen = energy ** DEEPER;
    const [a, b] = c.strength[tube];
    // two lines that a survey doesn't separate are one
    const apart = c.split > 3.5;
    out.push({ element, name: c.shell, at: c.at, main: c.shell === main?.shell, strength: (apart ? a : a + b) * seen, ...(!apart && c.split > 1.5 && { with: c.split }) });
    if (apart) out.push({ element, name: c.shell, at: c.at + c.split, main: false, strength: b * seen, second: true });
  }
  const auger = augerOf(element);
  if (auger) out.push({ element, name: auger.name, at: photon - auger.energy, main: false, strength: 0, auger: true });
  const seen = out.filter((l) => l.at > from + 2 && l.at < to - 2).sort((a, b) => Number(b.main) - Number(a.main) || b.strength - a.strength);
  // where the usual line lies outside, the strongest one takes its place
  if (seen.length && !seen[0].auger) seen[0].main = true;
  return seen;
}

/**
 * Where the weaker groups of an element's Auger electrons lie besides the main one, by the levels that take part: they say
 * nothing new, but they do explain peaks.
 */
function moreAuger(element: string, t: Pick<Survey, "x" | "photo">): number[] {
  const auger = augerOf(element);
  if (!auger) return [];
  const main = photonOf(t) - auger.energy;
  const level = (shell: string) => CORES.get(element)?.find((c) => c.shell === shell);
  if (auger.name === "KLL") {
    const gap = (level("2s")?.at ?? 0) - (level("2p")?.at ?? level("2s")?.at ?? 0);
    // oxygen and fluorine have their 2p electrons in the valence band
    const step = gap > 25 ? 1.05 * gap + 4 : 22;
    return [main + step, main + 1.75 * step];
  }
  const [holes, outer] = auger.name === "LMM" ? [level("2p"), level("3p")] : [level("3d"), undefined];
  const split = holes?.split ?? 0;
  const groups = outer && outer.at < 95 ? [main, main + outer.at + 4, main + 2 * outer.at + 6] : [main];
  return groups.flatMap((g) => [g, g - split]);
}

const isMore = (element: string, t: Survey, p: SurveyPeak, moved: number): boolean => moreAuger(element, t).some((at) => Math.abs(p.at - at - moved) < 7);

/** Energies of oxidised atoms lie up to this much higher than those of the element, and those of anions lower. */
const CHEMISTRY: [number, number] = [-2.5, 6.5];

export interface ElementSeen {
  element: string;
  found: { peak: SurveyPeak; line: SurveyLine }[];
  /** Lines that should show as well. */
  absent: SurveyLine[];
  /** By how much its lines lie higher than those of the pure element, in eV. */
  shift: number;
  /** How much it explains, above 1 for one that is probably there. */
  weight: number;
}

/** Whether a peak may be the electrons of a much stronger one that lost some energy on their way out, by plasmons for example. */
const lossOf = (p: SurveyPeak, peaks: SurveyPeak[]): SurveyPeak | undefined => peaks.find((q) => p.at - q.at > 9 && p.at - q.at < 29 && p.net < 0.3 * q.net);

/** How well an element fits the peaks: all of its lines are moved alike, and strong ones have to be there. */
function match(element: string, t: Survey, peaks: SurveyPeak[], all: Sieve[], moved: number, taken: ReadonlySet<SurveyPeak>): ElementSeen | null {
  const lines = linesIn(element, t);
  const main = lines.find((l) => l.main) ?? lines[0];
  if (!main || main.auger) return null;
  let winner: ElementSeen | null = null;
  // the top of two lines in one is the first of them, or the second where another state adds to it
  for (const [start, beyond] of peaks.flatMap((p) => (main.with ? [0, main.with] : [0]).map((b) => [p, b] as const))) {
    const shift = start.at - main.at - moved - beyond;
    if (shift < CHEMISTRY[0] || shift > CHEMISTRY[1]) continue;
    const found: ElementSeen["found"] = [];
    const absent: SurveyLine[] = [];
    for (const line of lines) {
      const at = line.at + moved + shift + (line === main ? beyond : 0);
      // lines of the outer s shells are broad, and what is around them is not flat
      const slack = line.auger ? 9 : line === main ? 0.01 : 1.6 + (line.at > 600 || /s|3p|4[pd]|5/.test(line.name) ? 1.2 : 0);
      const near = peaks.filter((p) => Math.abs(p.at - at) <= slack && !found.some((f) => f.peak === p)).sort((a, b) => (line.auger ? b.sure - a.sure : Math.abs(a.at - at) - Math.abs(b.at - at)))[0];
      // the weaker one of two lines can't be there alone
      if (near && !(line.second && !found.some((f) => f.line.name === line.name))) {
        found.push({ peak: near, line });
        continue;
      }
      // the outermost levels are broad and weak, and mix with those that hold the atoms together
      if (line.auger || !main.strength || line.at < 30) continue;
      const here = best(all, at);
      const should = (start.net * line.strength) / main.strength;
      if (should > 0.05 * start.net && should > 5 * here.error && here.net < 0.35 * should) absent.push(line);
    }
    // a peak that another element explains already says little, and so does one that stands where electrons of a stronger peak lost energy
    const worth = (p: SurveyPeak) => Math.min(Math.log2(p.sure / SURE + 1), 5) * (taken.has(p) ? 0.12 : lossOf(p, peaks) ? 0.35 : 1);
    const weight = found.reduce((sum, f) => sum + worth(f.peak) * (f.line.auger ? 0.6 : 1), 0) - absent.reduce((sum, l) => sum + 2.5 * Math.min(1, (3 * l.strength) / main.strength), 0) - 0.12 * Math.max(0, Math.abs(shift - 1) - 1) - (beyond ? 0.5 : 0);
    if (!winner || weight > winner.weight) winner = { element, found, absent, shift, weight };
  }
  return winner;
}

/** Whether a peak comes from other X-rays that a source without a monochromator gives besides: about 10 eV lower and a tenth as strong. */
const isSide = (p: SurveyPeak, peaks: SurveyPeak[], t: Survey): boolean => !t.photo?.mono && peaks.some((q) => q.at - p.at > 8 && q.at - p.at < 11.5 && p.net < 0.16 * q.net);

/** By how much the charge of the sample moved everything, from the two lines that nearly every sample has: C 1s and O 1s. */
function charged(peaks: SurveyPeak[]): number {
  let [by, least] = [0, 0];
  for (const c of peaks) {
    const shift = c.at - 284.8;
    if (Math.abs(shift) > 15) continue;
    for (const o of peaks) {
      const gap = o.at - c.at;
      if (gap < 243.5 || gap > 249.5) continue;
      const weight = Math.min(c.sure, 60) + Math.min(o.sure, 60) - 4 * Math.abs(shift);
      if (weight > least) [by, least] = [shift, weight];
    }
  }
  return Math.abs(by) < 1 ? 0 : by;
}

/** The elements that explain the peaks of a survey, one after the other, each where it explains most of what is left. */
export function suggestInSurvey(t: Survey, peaks: SurveyPeak[]): ElementSeen[] {
  const all = sievesOf(t);
  const moved = charged(peaks);
  const taken = new Set<SurveyPeak>();
  const out: ElementSeen[] = [];
  const left = new Set(USUAL);
  for (const p of peaks) if (isSide(p, peaks, t)) taken.add(p);
  for (let round = 0; round < 20; round++) {
    let winner: ElementSeen | null = null;
    // carbon and oxygen are on nearly every sample
    (round < 2 ? (["C", "O"] as const) : [...left]).forEach((e) => {
      if (!left.has(e)) return;
      const m = match(e, t, peaks, all, moved, taken);
      // the main line of any but the most usual elements has to be clear
      if (!m || (USUAL.indexOf(e) > 3 && !m.found.some((f) => f.line.main && f.peak.sure > 8))) return;
      // what is usual comes first where the peaks can't tell
      m.weight -= 0.03 * USUAL.indexOf(e);
      if (!winner || m.weight > winner.weight) winner = m;
    });
    const w = winner as ElementSeen | null;
    if (!w || w.weight < 1.2) {
      if (round < 2) continue;
      break;
    }
    out.push(w);
    left.delete(w.element);
    for (const f of w.found) taken.add(f.peak);
    for (const p of peaks) if (isMore(w.element, t, p, moved)) taken.add(p);
  }
  return out;
}

export interface SurveyExplained {
  /** By how much the charge of the sample moves its lines, as it looks from C 1s and O 1s. */
  moved: number;
  elements: ElementSeen[];
  peaks: {
    peak: SurveyPeak;
    /** Lines of the chosen elements. */
    fits: SurveyLine[];
    named: boolean;
    /** Lines of other elements that would fit as well. */
    others: SurveyLine[];
    /** What else explains it. */
    why?: string;
  }[];
}

/** Which peaks these elements account for, and which others would fit each peak. */
export function explainSurvey(t: Survey, peaks: SurveyPeak[], elements: string[]): SurveyExplained {
  const all = sievesOf(t);
  const moved = charged(peaks);
  const none = new Set<SurveyPeak>();
  const seen = elements.map((e): ElementSeen => match(e, t, peaks, all, moved, none) ?? { element: e, found: [], absent: linesIn(e, t).filter((l) => l.main), shift: 0, weight: 0 });
  const rivals = USUAL.filter((e) => !elements.includes(e)).flatMap((e) => match(e, t, peaks, all, moved, none) ?? []).filter((m) => !m.absent.length && m.weight > 0);
  const rival = (peak: SurveyPeak) => rivals.flatMap((m) => m.found.filter((f) => f.peak === peak && f.line.main).map((f) => f.line)).slice(0, 3);
  return {
    moved,
    elements: seen,
    peaks: peaks.map((peak) => {
      const mine = seen.flatMap((e) => e.found.filter((f) => f.peak === peak).map((f) => f.line));
      if (mine.length) return { peak, fits: mine, named: true, others: rival(peak) };
      const auger = elements.find((e) => isMore(e, t, peak, moved));
      const loss = lossOf(peak, peaks);
      const why = auger ? `more Auger electrons of ${auger}` : isSide(peak, peaks, t) ? "other lines of the X-ray source" : loss ? `probably electrons of the peak at ${loss.at.toFixed(0)} eV that lost energy` : peak.at < 15 ? "valence electrons" : undefined;
      if (why) return { peak, fits: [], named: false, others: [], why };
      return { peak, fits: [], named: false, others: rival(peak) };
    }),
  };
}

export const surveyName = (l: Pick<SurveyLine, "element" | "name">): string => nameOf({ element: l.element, shell: l.name });

const at0 = (v: number) => v.toFixed(0);

/** `e` holds the elements that were chosen. */
export function surveyReport(name: string, e: SurveyExplained): Report {
  const there = e.elements.filter((q) => q.found.length);
  const not = e.elements.filter((q) => !q.found.length);
  const firsts = (q: ElementSeen) => q.found.filter((f) => !f.line.second);
  const cautions: string[] = [];
  if (not.length) cautions.push(`No clear peak lies at the lines of ${list(not.map((q) => q.element))}.`);
  for (const q of there) if (q.absent.length) cautions.push(`${q.element} should also show ${list(q.absent.map((l) => `${l.name} near ${at0(l.at + e.moved + q.shift)} eV`))}, where no clear peak was found.`);
  const doubtful = there.flatMap((q) => {
    const main = q.found.find((f) => f.line.main);
    const others = main ? e.peaks.find((p) => p.peak === main.peak)!.others : [];
    return others.length ? [`${surveyName(main!.line)} at ${at0(main!.peak.at)} eV could be ${others.map(surveyName).join(" or ")}`] : [];
  });
  if (doubtful.length) cautions.push(`${doubtful.join(". ")}. A narrow region shows the shape of the line, which often decides it.`);
  const left = e.peaks.filter((p) => !p.named && !p.why);
  if (left.length) cautions.push(`${left.length === 1 ? "One peak isn\u2019t" : `${left.length} peaks aren\u2019t`} accounted for: ${list(left.slice(0, 6).map((p) => `${at0(p.peak.at)} eV${p.others.length ? ` (${p.others.map(surveyName).join(" or ")}?)` : ""}`))}${left.length > 6 ? " and more" : ""}.`);
  if (e.moved) cautions.push(`All lines lie about ${Math.abs(e.moved).toFixed(0)} eV too ${e.moved > 0 ? "high" : "low"}, by the look of C 1s and O 1s, so the sample held a charge. \u201cPrepare\u201d in the list of traces corrects that.`);
  return {
    results: [{ name: "Elements", value: there.length ? list(there.map((q) => q.element)) : "none" }],
    steps: [
      `Peaks are places where the counts stand above the background on both sides by more than ${SURE} times their uncertainty. ${e.peaks.length} ${e.peaks.length === 1 ? "peak was" : "peaks were"} found.`,
      "An element has several lines, whose distances and strengths are known from tables. All of them move together by what the chemistry of the element does, up to a few eV, and the strong ones have to be there.",
      ...there.map((q) => `${q.element}: ${q.found.map((f) => `peak at ${at0(f.peak.at)} eV, ${f.line.name}${f.line.second ? " (its second line)" : ""} expected at ${at0(f.line.at)} eV${f.line.auger ? " (Auger electrons)" : ""}`).join("; ")}.`),
      ...e.peaks.filter((p) => p.why).map((p) => `The peak at ${at0(p.peak.at)} eV: ${p.why}.`),
      "Hydrogen and helium have no line in XPS. Elements below about 0.1 to 1% of the atoms don\u2019t show.",
    ],
    cautions,
    sources: [CITE.elam, CITE.xraylib, CITE.chung],
    written: {
      result: there.length ? `The XPS survey of ${name} shows ${list(there.map((q) => `${q.element} (${firsts(q).slice(0, 2).map((f) => f.line.name).join(", ")})`))}.` : "",
      method: [{ text: "Lines in the XPS surveys were assigned with tabulated binding energies.", cites: [CITE.elam] }],
    },
  };
}
