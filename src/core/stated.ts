import { list } from "./labels";
import { RATIO, SPINS, type Core } from "./levels";
import { isSurvey, regionName, type Photo } from "./photo";
import type { Prep } from "./prepare";
import type { Points } from "./process";
import { GROUND_NAME, type Ground } from "./shirley";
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

/**
 * The stretch around a line, or around both lines of a level, up to where the spectrum has come down on each side. The
 * background touches the spectrum there. `near` is where the line should be, if that is known.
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
  const lo = down(p.x[top] - 2 * width, p.x[top] - reach);
  const hi = second + 2 * width > last ? down(p.x[top] + 2 * width, p.x[top] + (core?.split ? 0.6 * core.split : reach)) : down(second + 2 * width, second + reach);
  return [Number(Math.max(lo - 0.5, first).toFixed(2)), Number(Math.min(hi + 0.5, last).toFixed(2))];
}

/** The first number of states after which another one doesn't improve the fit by much, counted from 0. */
export function enough(fits: StatesFit[]): number {
  for (let i = 0; i + 1 < fits.length; i++) {
    const [a, b] = [fits[i], fits[i + 1]];
    if (a.chi < 1.5 || a.chi / b.chi < 1.6 || b.states.some((s) => s.share.v < 0.03)) return i;
  }
  return Math.max(0, fits.length - 1);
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
  const [main, second] = lineNames(core);
  const paired = f.pair !== null;
  const region = regionName(t);
  const name = (i: number) => f.states[i].name || (n === 1 ? "The line" : `State ${i + 1}`);
  const tails = f.states.filter((s) => s.tail).length;
  const single = (v: number) => (v < 0.995 ? `${v.toFixed(2)}` : "1");

  f.states.forEach((s, i) => {
    out.results.push({ name: s.name || (n === 1 ? "Line" : `State ${i + 1}`), value: `${inEv(s.x.v, s.held ? undefined : s.x.error)} eV`, note: [`${s.width.v.toFixed(2)} eV wide`, n > 1 && `${inPercent(s.share)}% of the area`, s.held && "held there"].filter(Boolean).join(", ") });
  });
  if (f.pair && o.freeSplit) out.results.push({ name: "Distance of the two lines", value: `${inEv(f.pair.split.v, f.pair.split.error)} eV` });
  if (f.pair && o.freeRatio) out.results.push({ name: "Ratio of their areas", value: `${figure(f.pair.ratio.v, 3)} \u00b1 ${figure(f.pair.ratio.error, 2)}` });

  /* working */
  const step = (s: string) => out.steps.push(s);
  const span = `${inEv(range[0])} to ${inEv(range[1])} eV`;
  if (o.ground === "shirley") step(`The background is that of Shirley: at each energy it has gone up by a share of the area of the lines at lower binding energies, since electrons that lost energy are counted higher up. It touches the spectrum at ${span}${f.under.rounds ? `, and was worked out ${f.under.rounds} times until it no longer changed` : ""}.`);
  if (o.ground === "tougaard") step(`The background is that of Tougaard: every electron can lose the energy T on its way out with a chance that goes as T/(1643 + T^{2})^{2}, T in eV. The sum over all losses is scaled so that it meets the spectrum at ${span}.`);
  if (o.ground === "line") step(`The background is a straight line between ${span.replace(" to ", " and ")}.`);
  // in a product, each of the two curves makes the other one narrower
  const plain = sizeOf(o.shape, f.mix.v).width;
  const narrower = Math.abs(plain - 1) > 0.0005;
  step(`Each state is ${SHAPES[o.shape]}, ${EQUATION[o.shape]} with z = (E \u2212 E_{0})/w. Here h is the height, E_{0} the binding energy, w ${narrower ? "sets the width" : "the full width at half maximum"} and m ${narrower ? "is " : ""}the share of Lorentzian${o.mix === null ? `, which was fitted as ${figure(f.mix.v, 2)}${f.mix.error > 0 && Number.isFinite(f.mix.error) ? ` \u00b1 ${figure(f.mix.error, 1)}` : ""}` : `, held at ${figure(o.mix, 2)}`}.${narrower ? ` The full width at half maximum is ${plain.toFixed(3)} w.` : ""}`);
  if (f.tail) step(`Metals can take up any small amount of energy, so their lines have a tail to higher binding energies. It is made by a width that grows across the line, from w to 2w/(1 + exp(\u2212a(z \u2212 b))), with a = ${figure(f.tail.steep.v, 2)} and b = ${figure(f.tail.off.v, 2)} from the fit. The full width at half maximum is then ${sizeOf(o.shape, f.mix.v, f.tail.steep.v, f.tail.off.v).width.toFixed(3)} w.`);
  if (f.pair && core) {
    const letter = core.shell[1];
    const [a, b] = { p: [4, 2], d: [6, 4], f: [8, 6] }[letter] ?? [2, 1];
    step(`Every state gives two lines, ${main} and ${second}. ${o.freeRatio ? `Their areas should be as ${a} to ${b}, the numbers of electrons in the two levels, and the fit gives ${figure(f.pair.ratio.v, 3)} for the second over the first.` : `Their areas are as ${a} to ${b}, the numbers of electrons in the two levels.`} ${o.freeSplit ? `The distance between them was fitted.` : `They are held ${inEv(f.pair.split.v)} eV apart.`}${o.wider ? ` The second line came out ${figure(f.pair.wider.v, 3)} times as broad as the first.` : ""}`);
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
  if (!t.prep?.charge && t.recorded?.simulated !== true) doubt("The energies are as they were measured. If the sample held a charge, all of them are off by the same amount. \u201cPrepare\u201d in the list of traces corrects that.");
  if (t.prep?.smooth) doubt("The spectrum was smoothed before the fit. That makes its lines broader, and the errors too small. Fit the spectrum as it was recorded.");
  if (isMultiplet(core) && core) doubt(`The 2p level of ${core.element} splits into several lines for a single state, with satellites besides, when the metal has unpaired electrons. One doublet for each state is then too simple. Compare with whole spectra of pure compounds.`);
  if (paired && f.states.some((s) => s.x.v + f.pair!.split.v > f.x[f.x.length - 1] - 0.5 * s.width.v)) doubt(`${second || "The second line"} of ${n === 1 ? "this state" : "at least one state"} lies outside the range, or at its end. Widen the range, or fit one line only.`);
  if (core?.split && !paired) doubt(`${core.element} ${core.shell} has two lines for every state. With single lines, the second one of a state can look like a state of its own.`);
  if (f.under.falls && o.ground !== "line") doubt(`The spectrum is lower at the end with high binding energies, where a ${GROUND_NAME[o.ground]} can only be higher. Another line may lie nearby. Try a straight line.`);
  if (f.under.open) doubt("The background didn\u2019t settle. Move the ends of the range to places where the spectrum is flat.");
  f.states.forEach((s, i) => {
    if (!(s.height.v > 0) || s.share.v < 0.005) doubt(`${name(i)} came out with almost no area. The spectrum doesn\u2019t need it.`);
    else if (s.stopped) doubt(`${name(i)} ran away from where it was put, as far as it may. It may not be there.`);
    else if (!(s.share.error < 0.3 * s.share.v) && n > 1) doubt(`${name(i)} is poorly fixed by the spectrum, because it can trade places with the others. Hold its energy at a value from a pure compound, or leave it out.`);
  });
  const widths = f.states.map((s) => s.width.v);
  if (Math.max(...widths) > 2.6) doubt(`A line ${Math.max(...widths).toFixed(1)} eV wide is broader than one state usually gives. Several states may lie under it.`);
  const close = f.states.flatMap((s, i) => f.states.slice(i + 1).filter((q) => Math.abs(q.x.v - s.x.v) < 0.45 * Math.min(q.width.v, s.width.v)).map((q) => [i, f.states.indexOf(q)]));
  if (close.length) doubt(`${name(close[0][0])} and ${name(close[0][1])} lie closer together than half of their width, so nothing in the spectrum shows that they are two.`);
  if (o.mix === null && f.ended.includes("mix")) doubt(`The best fit has ${f.mix.v < 0.5 ? "no Lorentzian at all" : "nothing but Lorentzian"}, which no spectrometer gives. The number of states or the background may be wrong. Hold the share at 30%.`);
  if (f.ended.includes("widths")) doubt("A width ended at the limit of what it may be, so the fit is off somewhere.");
  if (f.alike > 0.6 && (f.even || f.chi > 2)) doubt("The residuals run in waves, so the model misses something: another state, a tail, or the background.");
  const moved = others.flatMap((q) => q.shares.map((v, i) => ({ by: Math.abs(v - f.states[i].share.v), i, v, ground: q.ground }))).sort((a, b) => b.by - a.by)[0];
  if (n > 1 && moved && moved.by > 0.05) doubt(`The share of ${name(moved.i)} hangs on the background: it is ${(100 * f.states[moved.i].share.v).toFixed(0)}% here and ${(100 * moved.v).toFixed(0)}% with a ${GROUND_NAME[moved.ground]}.`);
  if (o.pair && o.freeRatio && core && Math.abs(f.pair!.ratio.v / RATIO[core.shell[1]] - 1) > 0.12) doubt(`The areas of the two lines should be as 1 to ${single(RATIO[core.shell[1]])}, and the fit gives ${figure(f.pair!.ratio.v, 2)}. Something else lies under one of them, or the background is wrong.`);

  /* for a paper */
  const places = f.states.map((s) => s.x.v.toFixed(1));
  const each = n > 1 ? ", respectively" : "";
  const what = f.states.map((s, i) => s.name || (n === 1 ? "one state" : `state ${i + 1}`));
  const sample = t.photo?.sample && !t.name.includes(t.photo.sample) ? ` of ${t.photo.sample}` : "";
  out.written.result = `${t.name}${sample}: the ${region} region was fitted from ${range[0].toFixed(1)} to ${range[1].toFixed(1)} eV with ${n > 1 ? `${list(what)}, with ${main || "lines"} at ${list(places)} eV and ${list(f.states.map((s) => `${(100 * s.share.v).toFixed(0)}%`))} of the area${each}` : `${what[0]}${f.states[0].name ? "" : ","} with ${main || "the line"} at ${places[0]} eV, ${f.states[0].width.v.toFixed(2)} eV wide`}.`;
  out.written.method.push({
    text: `XPS lines were fitted by least squares${o.ground === "none" ? "" : ` over a ${o.ground === "line" ? "straight background" : GROUND_NAME[o.ground]}`} with ${o.shape === "product" ? "products" : "sums"} of Gaussian and Lorentzian functions${o.mix === null ? "" : ` (${Math.round(100 * o.mix)}% Lorentzian)`}${o.freeWidths ? "" : n > 1 ? " of one width in each region" : ""}.`,
    cites: [...(o.ground === "shirley" ? [CITE.shirley] : o.ground === "tougaard" ? [CITE.tougaard] : []), CITE.major],
  });
  if (tails) out.written.method.push({ text: "Lines of metals were given a tail to higher binding energies by a width that varies across the line as a sigmoid.", cites: [CITE.schmid] });
  if (f.pair && core && !o.freeRatio) out.written.method.push({ text: `The ${core.element} ${core.shell} doublet was ${o.freeSplit ? "" : `held at a splitting of ${figure(f.pair.split.v, 3)} eV and `}${o.freeSplit ? "held at " : "at "}an area ratio of ${{ p: "2:1", d: "3:2", f: "4:3" }[core.shell[1]]}.` });
  out.sources.push(...(o.ground === "shirley" ? [CITE.shirley, CITE.engelhard] : o.ground === "tougaard" ? [CITE.tougaard, CITE.engelhard] : []), CITE.major, ...(tails ? [CITE.schmid] : []), ...(isMultiplet(core) ? [CITE.biesinger] : []));
  return out;
}
