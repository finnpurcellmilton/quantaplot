import { list } from "./labels";
import { CORES, nameOf, RATIO, SPINS, type Core } from "./levels";
import { isSurvey, mainOf, regionName, USUAL, type Photo } from "./photo";
import { doneOf, type Prep } from "./prepare";
import type { Points } from "./process";
import { GROUND_NAME, groundTerm, type Ground } from "./shirley";
import { CITE } from "./sources";
import { sizeOf, type StatesFit, type StatesInput } from "./states";
import type { Spectrum } from "./types";
import { figure, type Report } from "./working";

/* Where to fit the states of an element, how many to try, and the working behind the result. */

export type PhotoTrace = Pick<Spectrum, "name" | "x" | "y" | "kind" | "xUnit" | "recorded"> & { photo?: Photo; prep?: Prep };

/** Metals whose 2p levels split into many lines, because their inner and outer electrons act on one another. */
const MULTIPLETS = new Set(["Cr 2p", "Mn 2p", "Fe 2p", "Co 2p", "Ni 2p"]);
const isMultiplet = (c: Pick<Core, "element" | "shell"> | null): boolean => c !== null && MULTIPLETS.has(`${c.element} ${c.shell}`);

const softened = ({ x, y }: Points, half: number): Float64Array =>
  y.map((_, i) => {
    let [sum, n] = [0, 0];
    for (let j = Math.max(0, i - half); j <= Math.min(x.length - 1, i + half); j++) [sum, n] = [sum + y[j], n + 1];
    return sum / n;
  });

/** A line of its own beside a stretch of a spectrum. */
export interface Beside {
  /** Its highest point, in eV. */
  at: number;
  /** Half of its width at half of its height. */
  half: number;
  /** Its height over that of the highest line in the stretch. */
  high: number;
}

/**
 * Lines outside a stretch: places where the spectrum rises clear of its noise and falls again. A rise that goes on to the
 * end of the spectrum isn't one.
 */
export function besides(p: Points, [from, to]: [number, number]): Beside[] {
  const n = p.x.length;
  if (n < 20) return [];
  const step = (p.x[n - 1] - p.x[0]) / (n - 1);
  const reach = Math.max(1, Math.round(0.3 / step));
  const soft = softened(p, reach);
  const inside = [...p.x.keys()].filter((i) => p.x[i] >= from - step / 2 && p.x[i] <= to + step / 2);
  if (inside.length < 5) return [];
  const [a, b] = [inside[0], inside[inside.length - 1]];
  const height = Math.max(...inside.map((i) => soft[i] - soft[a] - ((soft[b] - soft[a]) * (i - a)) / (b - a)));
  if (!(height > 0)) return [];
  // the scatter of these means, from how far each lies off the middle of two others that share no readings with it
  const w = 2 * reach + 1;
  const off = [...p.x.keys()].filter((i) => i >= w && i < n - w && (i < a - w || i > b + w)).map((i) => Math.abs(soft[i - w] - 2 * soft[i] + soft[i + w]) / Math.sqrt(6)).sort((q, r) => q - r);
  // noise alone rises by five times its scatter somewhere in one spectrum of seven, by seven times in one of a hundred
  const least = Math.max((7 * (off[off.length >> 1] ?? 0)) / 0.6745, 0.01 * height);
  const out: Beside[] = [];
  for (const [start, by] of [[b, 1], [a, -1]]) {
    let [low, top] = [start, -1];
    for (let i = start; i >= 0 && i < n; i += by) {
      if (top < 0) {
        if (soft[i] < soft[low]) low = i;
        else if (soft[i] - soft[low] > least) top = i;
      } else if (soft[i] > soft[top]) top = i;
      else if (soft[top] - soft[i] > (soft[top] - soft[low]) / 2) {
        out.push({ at: p.x[top], half: Math.abs(p.x[i] - p.x[top]), high: (soft[top] - soft[low]) / height });
        [low, top] = [i, -1];
      }
    }
  }
  return out;
}

/** The usual line of another common element at this energy, such as "K 2p" at 293 eV beside C 1s, or another line of the same one. */
const elseAt = (at: number, core: Pick<Core, "element" | "shell"> | null): string | undefined => {
  const own = (CORES.get(core?.element ?? "") ?? []).filter((c) => c.shell !== core?.shell).find((c) => [c.at, c.at + c.split].some((e) => at > e - 1 && at < e + 5));
  const c = own ?? USUAL.slice(0, 36).filter((e) => e !== core?.element).map((e) => mainOf(e)).find((m) => m && at > m.at - 2 && at < m.at + 1.2);
  return c ? nameOf(c) : undefined;
};

/** What to say about lines outside the range that was taken, or null. */
export function leftBeside(t: PhotoTrace, core: Pick<Core, "element" | "shell"> | null, range: [number, number], counted = "was fitted"): string | null {
  const some = isSurvey(t) ? [] : besides(t, range).filter((q) => q.high > 0.03).sort((a, b) => a.at - b.at);
  if (!some.length) return null;
  const one = some.length === 1;
  const each = some.map((q) => {
    const other = elseAt(q.at, core);
    return `${q.at.toFixed(1)} eV (about ${figure(100 * q.high, q.high < 0.095 ? 1 : 2)}% as high as the main line${other ? `; ${other} lies near there too` : ""})`;
  });
  return `The spectrum also has ${one ? "a line" : "lines"} at ${list(each)}, outside the range that ${counted}. If ${one ? "it is" : "one of them is"} another state${core ? ` or a satellite of ${nameOf(core)}` : ""}, widen the range.`;
}

/**
 * The stretch around a line, or around both lines of a level, up to where the spectrum has come down on each side. The
 * background touches the spectrum there. `near` is where the line should be, if that is known. Lines beside it that can
 * be other states of the same element, such as an oxide beside its metal, are taken in.
 */
export function stretchOf(p: Points, core: Pick<Core, "element" | "shell" | "split"> | null, near?: [number, number]): [number, number] {
  const n = p.x.length;
  const [first, last] = [p.x[0], p.x[n - 1]];
  const step = (last - first) / (n - 1);
  const soft = softened(p, Math.max(1, Math.round(0.3 / step)));
  const inside = [...p.x.keys()].filter((i) => (near ? p.x[i] >= near[0] && p.x[i] <= near[1] : i > 0.03 * n && i < 0.97 * n));
  if (inside.length < 5) return [first, last];
  // above a straight line between the ends, so that a background that rises doesn't count as a line
  const [a, b] = [inside[0], inside[inside.length - 1]];
  const over = (i: number) => soft[i] - soft[a] - ((soft[b] - soft[a]) * (p.x[i] - p.x[a])) / (p.x[b] - p.x[a] || 1);
  const top = inside.reduce((m, i) => (over(i) > over(m) ? i : m), inside[0]);
  let half = top;
  while (half > 0 && over(half) > over(top) / 2) half--;
  const width = Math.min(Math.max(p.x[top] - p.x[half], 0.4), 2.5);
  const reach = isMultiplet(core) || core?.element === "Cu" ? 14 : 9;
  const second = p.x[top] + (core?.split ?? 0);
  /** The nearest place on one side where the spectrum is about as low as it gets there. */
  const down = (from: number, to: number): number => {
    const some = [...p.x.keys()].filter((i) => p.x[i] >= Math.min(from, to) && p.x[i] <= Math.max(from, to));
    if (!some.length) return to < from ? first : last;
    if (to < from) some.reverse();
    const least = Math.min(...some.map((i) => soft[i]));
    return p.x[some.find((i) => soft[i] <= least + 0.02 * over(top))!];
  };
  let lo = down(p.x[top] - 2 * width, p.x[top] - reach);
  let hi = second + 2 * width > last ? down(p.x[top] + 2 * width, p.x[top] + (core?.split ? 0.6 * core.split : reach)) : down(second + 2 * width, second + reach);
  // chemistry moves a line by up to about 9 eV. X-rays that aren't filtered give weak copies about 10 eV lower down
  const split = core?.split ?? 0;
  const [least, most] = [Math.max(p.x[top] - 8.5, near?.[0] ?? first), Math.min(p.x[top] + (split < 3 ? 9.5 : split + 6.5), near?.[1] ?? last)];
  for (const q of besides(p, [lo, hi])) {
    // a weak one far away changes the background more than it adds
    if (q.at < least || q.at > most || q.high < (q.at - second > 5.5 ? 0.08 : p.x[top] - q.at > 5.5 ? 0.25 : 0.01) || elseAt(q.at, core)) continue;
    const past = 2 * Math.max(q.half, width);
    if (q.at > hi) hi = Math.max(hi, down(q.at + past, q.at + past + 4));
    else lo = Math.min(lo, down(q.at - past, q.at - past - 4));
  }
  return [Number(Math.max(lo - 0.5, first).toFixed(2)), Number(Math.min(hi + 0.5, last).toFixed(2))];
}

/** Why no more states are taken after some of them. */
type Halt = "noise" | "gain" | "small" | "last";
function halt(a: StatesFit, b: StatesFit | undefined, c?: StatesFit): Halt | null {
  if (!b) return "last";
  if (a.chi < 1.5) return "noise";
  // a small state counts if the spectrum shows it plainly
  const small = (f: StatesFit) => f.states.some((s) => s.share.v < 0.03 && !(a.chi / f.chi > 3 && s.share.v > 0.005 && s.share.v > 8 * s.share.error));
  if (a.chi / b.chi >= 1.6) return small(b) ? "small" : null;
  // with a state missing on each side, one more helps little, and two more a lot
  return c && a.chi / c.chi > 2.56 && !small(c) ? null : "gain";
}

/** The first number of states after which another one doesn't improve the fit by much, counted from 0. */
export function enough(fits: StatesFit[]): number {
  const i = fits.findIndex((f, k) => halt(f, fits[k + 1], fits[k + 2]));
  return Math.max(0, i);
}

/** Why `enough` stops where it does, to follow "The program takes 2 states". */
export function whyEnough(fits: StatesFit[]): string {
  const i = enough(fits);
  const [a, b] = [fits[i], fits[i + 1]];
  // without counts, the misfit has no size of its own
  const from = (f: StatesFit) => figure(f.chi, 3);
  const why = halt(a, b, fits[i + 2]);
  if (why === "noise") return a.even ? "because the fit is close already" : "because the fit is about as close as the scatter of the counts allows";
  if (why === "gain" && b!.chi >= a.chi) return "because one more brings the fit no closer";
  if (why === "gain") return a.even ? "because one more would bring the fit only a little closer" : `because one more would bring \u03c7^{2} per reading only from ${from(a)} to ${from(b!)}`;
  if (why === "small") return "because one more would add a state with less than 3% of the area";
  return `the most that it tries by itself${i > 0 && a.chi > 1.5 ? ", and the last one still brought the fit much closer" : ""}`;
}

/**
 * How many states, if each one may have a width of its own, do as well as `shared`, the fits with one width for all, or
 * null if that doesn't help. An oxide is broader than its metal, and with one width it takes several states to make it.
 */
export function ownWidths(shared: StatesFit[], own: (n: number) => StatesFit | string): number | null {
  const k = enough(shared);
  const least = shared[k].chi;
  if (k < 1 && least < 1.5) return null;
  for (let n = 2; n <= Math.min(k + 1, 4); n++) {
    const f = own(n);
    if (typeof f === "string") return null;
    const widths = f.states.map((s) => s.width.v);
    const at = [...f.states].sort((a, b) => a.x.v - b.x.v);
    // where lines lie over one another, widths of their own can stand for anything: a tail, a third state or the background
    const apart = at.every((s, i) => !i || s.x.v - at[i - 1].x.v > 0.65 * (s.width.v + at[i - 1].width.v));
    const sound = apart && !f.ended.includes("widths") && Math.max(...widths) < 2.6 && f.states.every((s) => s.share.v > 0.03 && s.share.error < 0.3 * s.share.v);
    if (sound && (n === k + 1 ? f.chi < least / 1.6 : f.chi < Math.max(1.5, 1.15 * least))) return n;
  }
  return null;
}

/** Two decimals, as energies of electrons are given. */
export const inEv = (v: number, error?: number): string => `${figure(Number(v.toFixed(2)), 6).replace(/^(\u2212?\d+)$/, "$1.00").replace(/(\.\d)$/, "$10")}${error !== undefined && error > 0 && Number.isFinite(error) ? ` \u00b1 ${Math.max(error, 0.01).toFixed(2)}` : ""}`;
/** A share with its error, "45.2 \u00b1 1.3". */
export const inPercent = ({ v, error }: { v: number; error: number }): string => {
  const e = 100 * error;
  const digits = e >= 1.95 || !(e > 0) ? 0 : 1;
  return `${(100 * v).toFixed(digits)}${e > 0 && Number.isFinite(e) ? ` \u00b1 ${Math.max(e, 0.1).toFixed(digits)}` : ""}`;
};

/** "Ti 2p_{3/2}" and "Ti 2p_{1/2}". */
export const lineNames = (c: Pick<Core, "element" | "shell"> | null): [string, string] => {
  const spins = c && SPINS[c.shell[1]];
  return c && spins ? [`${c.element} ${c.shell}_{${spins[0]}}`, `${c.element} ${c.shell}_{${spins[1]}}`] : [c ? `${c.element} ${c.shell}` : "", ""];
};

const SHAPES = { product: "the product of a Gaussian and a Lorentzian curve", sum: "the sum of a Gaussian and a Lorentzian curve" };
const EQUATION = {
  product: "y = h \u00b7 exp(\u22124 ln2 (1 \u2212 m) z^{2}) / (1 + 4 m z^{2})",
  sum: "y = h \u00b7 [m/(1 + 4 z^{2}) + (1 \u2212 m) \u00b7 exp(\u22124 ln2 z^{2})]",
};

export interface Stated {
  trace: PhotoTrace;
  core: Pick<Core, "element" | "shell" | "split"> | null;
  range: [number, number];
  input: StatesInput;
  fit: StatesFit;
  others: { ground: Ground; shares: number[] }[];
}

export function stateReport({ trace: t, core, range, input: o, fit: f, others }: Stated): Report {
  const out: Report = { results: [], steps: [], cautions: [], sources: [], written: { result: "", method: [] } };
  const n = f.states.length;
  const { way: ground } = f.under;
  const [main, second] = lineNames(core);
  const paired = f.pair !== null;
  const region = regionName(t);
  const name = (i: number) => f.states[i].name || (n === 1 ? "The line" : `State ${i + 1}`);
  const tails = f.states.filter((s) => s.tail).length;
  const single = (v: number) => (v < 0.995 ? `${v.toFixed(2)}` : "1");

  f.states.forEach((s, i) => {
    out.results.push({ name: s.name || (n === 1 ? "Line" : `State ${i + 1}`), value: `${inEv(s.x.v, s.held ? undefined : s.x.error)} eV`, note: [`${s.width.v.toFixed(2)} eV wide`, n > 1 && `${inPercent(s.share)}% of the area`, s.held && "held there"].filter(Boolean).join(", ") });
  });
  if (f.pair && o.freeSplit) out.results.push({ name: "Spin\u2013orbit splitting", value: `${inEv(f.pair.split.v, f.pair.split.error)} eV` });
  if (f.pair && o.freeRatio) out.results.push({ name: "Area ratio of the doublet", value: `${figure(f.pair.ratio.v, 3)} \u00b1 ${figure(f.pair.ratio.error, 2)}` });

  /* working */
  const step = (s: string) => out.steps.push(s);
  const span = `${inEv(range[0])} to ${inEv(range[1])} eV`;
  if (ground === "shirley") step(`The background is that of Shirley: at each energy it has gone up by a share of the area of the lines at lower binding energies, since electrons that lost energy are counted higher up. It touches the spectrum at ${span}${f.under.rounds ? `, and was calculated ${f.under.rounds} times until it no longer changed` : ""}.`);
  if (ground === "tougaard") step(`The background is that of Tougaard: every electron can lose the energy T on its way out with a chance that goes as T/(1643 + T^{2})^{2}, T in eV. The sum over all losses is scaled so that it meets the spectrum at ${span}.`);
  if (ground === "line") step(`The background is a straight line between ${span.replace(" to ", " and ")}.`);
  // in a product, each of the two curves makes the other one narrower
  const plain = sizeOf(o.shape, f.mix.v).width;
  const narrower = Math.abs(plain - 1) > 0.0005;
  step(`Each state is ${SHAPES[o.shape]}, ${EQUATION[o.shape]} with z = (E \u2212 E_{0})/w. Here h is the height, E_{0} the binding energy, w ${narrower ? "sets the width" : "the full width at half maximum"} and m ${narrower ? "is " : ""}the Lorentzian share${o.mix === null ? `, which was fitted as ${figure(f.mix.v, 2)}${f.mix.error > 0 && Number.isFinite(f.mix.error) ? ` \u00b1 ${figure(f.mix.error, 1)}` : ""}` : `, held at ${figure(o.mix, 2)}`}.${narrower ? ` The full width at half maximum is ${plain.toFixed(3)} w.` : ""}`);
  if (f.tail) step(`Metals can take up any small amount of energy, so their lines are asymmetric, with a tail to higher binding energies. It is made by a width that grows across the line, from w to 2w/(1 + exp(\u2212a(z \u2212 b))), with a = ${figure(f.tail.steep.v, 2)} and b = ${figure(f.tail.off.v, 2)} from the fit. The full width at half maximum is then ${sizeOf(o.shape, f.mix.v, f.tail.steep.v, f.tail.off.v).width.toFixed(3)} w.`);
  if (f.pair && core) {
    const letter = core.shell[1];
    const [a, b] = { p: [4, 2], d: [6, 4], f: [8, 6] }[letter] ?? [2, 1];
    step(`Spin\u2013orbit splitting gives every state two lines, ${main} and ${second}. ${o.freeRatio ? `Their areas should be as ${a} to ${b}, the numbers of electrons in the two levels, and the fit gives ${figure(f.pair.ratio.v, 3)} for the second over the first.` : `Their areas are as ${a} to ${b}, the numbers of electrons in the two levels.`} ${o.freeSplit ? `The splitting was fitted.` : `They are held ${inEv(f.pair.split.v)} eV apart.`}${o.wider ? ` The second line came out ${figure(f.pair.wider.v, 3)} times as broad as the first.` : ""}`);
  }
  step(`Least squares over ${f.readings} readings finds the ${f.values} values that bring the model as close to the spectrum as it gets. ${f.even ? "All readings count alike." : "Each reading counts by how sure it is: electrons that are counted scatter by the square root of their number."}`);
  const size = (tail: boolean) => sizeOf(o.shape, f.mix.v, tail ? f.tail?.steep.v : 0, tail ? f.tail?.off.v : 0).area;
  f.states.forEach((s, i) => {
    const w = s.width.v / sizeOf(o.shape, f.mix.v, s.tail ? f.tail?.steep.v : 0, s.tail ? f.tail?.off.v : 0).width;
    step(`${name(i)}: E_{0} = ${inEv(s.x.v)} eV, h = ${figure(s.height.v)}, w = ${figure(w, 3)} eV. Area = ${figure(size(s.tail), 4)} \u00d7 h \u00d7 w${f.pair ? ` \u00d7 (1 + ${figure(f.pair.ratio.v, 3)})` : ""} = ${figure(s.area.v)}.`);
  });
  if (n > 1) step(`Shares of the area: ${f.states.map((s, i) => `${name(i)} ${(100 * s.share.v).toFixed(1)}%`).join(", ")}. They are the shares of the atoms in each state, as long as all of them lie equally deep.`);
  if (others.length && n > 1) step(`With other backgrounds the shares would be ${others.map((q) => `${list(q.shares.map((v) => `${(100 * v).toFixed(0)}%`))} (${GROUND_NAME[q.ground]})`).join(" and ")}.`);
  step(`${f.even ? "" : `The misfit is ${figure(f.chi, 3)} times what the scatter of the counts allows (\u03c7^{2} over the ${f.readings - f.values} readings that are left over). `}Errors are one standard error, widened where the misfit is larger than the scatter and where neighbouring residuals are alike (r = ${f.alike.toFixed(2)}). They don\u2019t cover the choice of background, shape and number of states, or the error of the energy scale, which is seldom better than 0.1 eV.`);
  step("More states always fit better, so a good fit doesn\u2019t prove that they are there. Take only those that the chemistry of the sample explains, and check that they agree with other regions, such as O 1s and C 1s.");

  /* reasons for doubt */
  const doubt = (s: string) => out.cautions.push(s);
  if (isSurvey(t)) doubt("This is a survey, whose lines are too coarse for states. Fit a narrow region instead.");
  const beside = leftBeside(t, core, range);
  if (beside) doubt(beside);
  if (!t.prep?.charge && t.recorded?.simulated !== true) doubt("The energies are as they were measured. If the sample held a charge, all of them are off by the same amount. Correct the charge under \u201cPrepare the data\u201d.");
  if (doneOf(t).smooth) doubt("The spectrum was smoothed before the fit. That makes its lines broader, and the errors too small. Fit the spectrum as it was recorded.");
  if (isMultiplet(core) && core) doubt(`The 2p level of ${core.element} splits into several lines for a single state, with satellites besides, when the metal has unpaired electrons. One doublet for each state is then too simple. Compare with whole spectra of pure compounds.`);
  if (paired && f.states.some((s) => s.x.v + f.pair!.split.v > f.x[f.x.length - 1] - 0.5 * s.width.v)) doubt(`${second || "The second line"} of ${n === 1 ? "this state" : "at least one state"} lies outside the range, or at its end. Widen the range, or fit one line only.`);
  if (core?.split && !paired) doubt(`${core.element} ${core.shell} has two lines for every state. With single lines, the second one of a state can look like a state of its own.`);
  if (f.under.falls && ground !== "line") doubt(`The spectrum is lower at the end with high binding energies, where a ${GROUND_NAME[ground]} can only be higher. Another line may lie nearby. Try a straight line.`);
  if (f.under.open) doubt("The Shirley background didn\u2019t settle, as happens where the lines are weak beside the rise of the background, so a straight line was taken. Move the ends of the range to places where the spectrum is flat.");
  f.states.forEach((s, i) => {
    if (!(s.height.v > 0) || s.share.v < 0.005) doubt(`${name(i)} came out with almost no area. The spectrum doesn\u2019t need it.`);
    else if (s.clear < 6) doubt(`${name(i)} hardly stands out from the noise. It may be nothing but noise.`);
    else if (s.stopped) doubt(`${name(i)} ran away from where it was put, as far as it may. It may not be there.`);
    else if (!(s.share.error < 0.3 * s.share.v) && n > 1) doubt(`${name(i)} is poorly fixed by the spectrum, because it can trade places with the others. Hold its energy at a value from a pure compound, or leave it out.`);
  });
  const widths = f.states.map((s) => s.width.v);
  if (Math.max(...widths) > 2.6) doubt(`A line ${Math.max(...widths).toFixed(1)} eV wide is broader than one state usually gives. Several states may lie under it.`);
  const close = f.states.flatMap((s, i) => f.states.slice(i + 1).filter((q) => Math.abs(q.x.v - s.x.v) < 0.45 * Math.min(q.width.v, s.width.v)).map((q) => [i, f.states.indexOf(q)]));
  if (close.length) doubt(`${name(close[0][0])} and ${name(close[0][1])} lie closer together than half of their width, so nothing in the spectrum shows that they are two.`);
  if (o.mix === null && f.ended.includes("mix")) doubt(`The best fit has ${f.mix.v < 0.5 ? "no Lorentzian at all" : "nothing but Lorentzian"}, which no spectrometer gives. The number of states or the background may be wrong. Hold the share at 30%.`);
  if (f.ended.includes("widths")) doubt("A width ended at the limit of what it may be, so the fit is off somewhere.");
  if (f.alike > 0.6 && (f.even || f.chi > 2)) doubt("The residuals run in waves, so the model misses something: another state, an asymmetric line, or the background.");
  const moved = others.flatMap((q) => q.shares.map((v, i) => ({ by: Math.abs(v - f.states[i].share.v), i, v, ground: q.ground }))).sort((a, b) => b.by - a.by)[0];
  if (n > 1 && moved && moved.by > 0.05) doubt(`The share of ${name(moved.i)} hangs on the background: it is ${(100 * f.states[moved.i].share.v).toFixed(0)}% here and ${(100 * moved.v).toFixed(0)}% with a ${GROUND_NAME[moved.ground]}.`);
  if (o.pair && o.freeRatio && core && Math.abs(f.pair!.ratio.v / RATIO[core.shell[1]] - 1) > 0.12) doubt(`The areas of the two lines should be as 1 to ${single(RATIO[core.shell[1]])}, and the fit gives ${figure(f.pair!.ratio.v, 2)}. Something else lies under one of them, or the background is wrong.`);

  /* for a paper */
  const places = f.states.map((s) => inEv(s.x.v, s.held ? undefined : s.x.error));
  const named = f.states.filter((s) => s.name).length;
  const names = list(f.states.map((s, i) => s.name || `component ${i + 1}`));
  const what = named === n ? `the component${n > 1 ? "s" : ""} ${names}` : named ? names : n > 1 ? `${n} components` : "one component";
  const sample = t.photo?.sample && !t.name.includes(t.photo.sample) ? ` of ${t.photo.sample}` : "";
  out.written.result = `${t.name}${sample}: the ${region} region was fitted from ${range[0].toFixed(1)} to ${range[1].toFixed(1)} eV with ${what}, with ${n > 1 ? `${main || "peaks"} at ${list(places)} eV and ${list(f.states.map((s) => `${inPercent(s.share)}%`))} of the area, respectively` : `${main || "a peak"} at ${places[0]} eV (FWHM ${f.states[0].width.v.toFixed(2)} eV)`}.`;
  out.written.method.push({
    text: `XPS peaks were fitted by least squares${ground === "none" ? "" : ` above a ${groundTerm(ground)}`} with Gaussian\u2013Lorentzian ${o.shape === "product" ? "product" : "sum"} functions${o.mix === null ? "" : ` (${Math.round(100 * o.mix)}% Lorentzian)`}${o.freeWidths || n === 1 ? "" : " of the same FWHM in each region"}${o.mix === null ? ", with the Lorentzian fraction as a free parameter" : ""}.`,
    cites: [...(ground === "shirley" ? [CITE.shirley] : ground === "tougaard" ? [CITE.tougaard] : []), CITE.major],
  });
  // an energy that was held has no error
  const free = f.states.some((s) => !s.held);
  if (free || n > 1) out.written.method.push({ text: `Uncertainties (\u00b1) are standard errors of the fit.${free ? " Binding energies also have the uncertainty of the charge reference, [0.1 eV]." : ""}` });
  if (tails) out.written.method.push({ text: "For metallic components, an asymmetric line shape was used, with a peak width that varies sigmoidally with energy.", cites: [CITE.schmid] });
  const bound = [!o.freeSplit && `a spin\u2013orbit splitting of ${figure(f.pair?.split.v ?? 0, 3)} eV`, !o.freeRatio && core && `an area ratio of ${{ p: "2:1", d: "3:2", f: "4:3" }[core.shell[1]]}`].filter(Boolean) as string[];
  if (f.pair && core && bound.length) out.written.method.push({ text: `The ${core.element} ${core.shell} doublet was constrained to ${list(bound)}.` });
  out.sources.push(...(ground === "shirley" ? [CITE.shirley, CITE.engelhard] : ground === "tougaard" ? [CITE.tougaard, CITE.engelhard] : []), CITE.major, ...(tails ? [CITE.schmid] : []), ...(isMultiplet(core) ? [CITE.biesinger] : []));
  return out;
}
