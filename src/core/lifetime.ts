import { averages, averagesOf, cleanPrompt, criterion, early, enough, fitDecay, furthest, improves, resolved, suggestWindow, widthOf, type Background, type DecayFit, type DecayOptions, type Spread, type Window } from "./decay";
import { italics } from "./ink";
import { CITE } from "./sources";
import { after, gammaOf, SHAPE_NAME, SHAPES, spreadAverages, SYMBOLS, type Shape } from "./spread";
import type { Spectrum, XUnit } from "./types";
import { convertX } from "./units";
import { figure, type Report } from "./working";

type Trace = Pick<Spectrum, "name" | "x" | "y">;

export interface LifetimeInput {
  decay: Trace;
  prompt?: Trace;
  /** Left out, the program chooses. */
  exponentials?: number;
  /** Show a smooth spread of rates instead. */
  shape?: Shape;
  /** Don't try the other models, which saves time. */
  only?: boolean;
  /** In ns. Left out, the program chooses. */
  range?: [number, number];
  background: "free" | "before" | "zero";
  /** Quantum yield, as a fraction, for the rate constants. */
  phi?: number;
}

export interface Lifetime {
  /** With one, two and three exponentials. */
  fits: (DecayFit | null)[];
  /** With each smooth spread of rates. */
  spreads: Record<Shape, DecayFit | null>;
  /** The one shown: chosen by the user, or the fewest that are enough. */
  n: number;
  /** A smooth spread, shown in place of that. */
  shape?: Shape;
  enough: number;
  /** A model fitted to parts of the range, where its numbers come out clearly different. */
  elsewhere(f: DecayFit): Part[];
  window: Window;
  step: number;
  range: [number, number];
  whole: boolean;
  prompt?: { name: string; y: Float64Array };
}

/** One part of the range, and the same model fitted to it alone. */
export interface Part {
  range: [number, number];
  fit: DecayFit;
}

/** The fit on show. */
export const shown = (r: Lifetime): DecayFit => (r.shape && r.spreads[r.shape]) || r.fits[r.n - 1]!;

/** The numbers that describe the emitters, with their errors. */
const numbers = (f: DecayFit): [number, number][] => (f.spread ? [[f.spread.tau, f.spread.tauError], [f.spread.width, f.spread.widthError]] : f.components.map((c) => [c.tau, c.tauError]));

/**
 * Fit the same model again to the part where the light falls to 30%, and to the part after it has halved. If it
 * describes the emitters the numbers stay as they were, within their errors. If it only follows the curve they move.
 * The part where they move most comes first.
 */
function parts(y: Float64Array, o: DecayOptions, f: DecayFit): Part[] {
  const falls = (to: number) => f.fit.findIndex((v) => v - f.background < to * (f.fit[0] - f.background));
  const [half, third] = [falls(0.5), falls(0.3)];
  const start = f.end.slice(0, f.spread ? 3 : 2 * f.components.length);
  const ranges: [number, number][] = [];
  if (third > 0) ranges.push([o.lo, o.lo + third]);
  if (half > 0) ranges.push([o.lo + half, o.hi]);
  return ranges
    .flatMap(([lo, hi]) => {
      if (hi - lo < 30) return [];
      // the background and the shift belong to the whole measurement
      const fit = fitDecay(y, { ...o, lo, hi, background: f.background, shift: f.shift }, start);
      if (!fit || (fit.spread?.none ?? fit.components.some((c) => c.amplitude <= 0))) return [];
      // what has died away before this part begins can't be measured in it
      if (fit.components.some((c) => 3 * c.tau < (lo - (o.zero ?? lo)) * o.step)) return [];
      const now = numbers(fit);
      const by = Math.max(...numbers(f).map(([was], i) => (Math.abs(now[i][0] - was) > 4 * now[i][1] ? Math.abs(now[i][0] / was - 1) : 0)));
      return by > 0.15 ? [{ range: [lo, hi] as [number, number], fit, by }] : [];
    })
    .sort((a, b) => b.by - a.by);
}

/** Width of a channel, or null when the readings are not evenly spaced. */
function channel(x: Float64Array): number | null {
  const n = x.length;
  if (n < 30) return null;
  const step = (x[n - 1] - x[0]) / (n - 1);
  for (let i = 1; i < n; i++) if (Math.abs(x[i] - x[i - 1] - step) > 0.02 * step + 1e-6 * Math.abs(x[n - 1])) return null;
  return step;
}

/** Fit a decay, or say why it can't be done. */
export function lifetime(o: LifetimeInput): Lifetime | string {
  const { x, y } = o.decay;
  const step = channel(x);
  if (step === null) return "This trace can't be fitted, because its times are not evenly spaced or there are too few of them.";
  let prompt: Lifetime["prompt"];
  if (o.prompt) {
    const other = channel(o.prompt.x);
    if (other === null || Math.abs(other / step - 1) > 0.002) return "The instrument response was recorded with a different time per channel, so it can't be used for this decay.";
    prompt = { name: o.prompt.name, y: cleanPrompt(o.prompt.y, y.length) };
    const by = early(y, prompt.y);
    if (by) return `This decay rises ${by} channels before the instrument response does, so the two don't belong together. Choose another response, or \u201cNone\u201d to fit the tail.`;
  }
  const window = suggestWindow(y, prompt !== undefined);
  if (!window) return "No decay was found in this trace.";
  const at = (t: number) => Math.min(Math.max(Math.round((t - x[0]) / step), 0), y.length - 1);
  const [lo, hi] = o.range ? [at(o.range[0]), at(o.range[1])] : [window.lo, window.hi];
  if (hi - lo < 12) return "The range to fit holds too few channels.";
  if (!prompt && lo < window.peak) return "Start the range after the peak, or choose an instrument response. The rise can't be fitted without one.";
  const background: Background = o.background === "free" ? "free" : o.background === "zero" ? 0 : (window.before ?? "free");
  const base = { step, lo, hi, background, prompt: prompt?.y, zero: window.peak };
  const fits = [1, 2, 3].map((exponentials) => (o.only && (o.shape || exponentials !== o.exponentials) ? null : fitDecay(y, { ...base, exponentials })));
  const spreads = Object.fromEntries(SHAPES.map((shape) => [shape, o.only && shape !== o.shape ? null : fitDecay(y, { ...base, exponentials: 1, shape })])) as Lifetime["spreads"];
  if (!fits.some(Boolean) && !(o.shape && spreads[o.shape])) return "This trace couldn't be fitted.";
  const whole = y.every((v) => Number.isInteger(v));
  const best = enough(fits);
  const n = o.exponentials && fits[o.exponentials - 1] ? o.exponentials : best;
  const known = new Map<DecayFit, Part[]>();
  const elsewhere = (f: DecayFit) => {
    const got = known.get(f) ?? parts(y, { ...base, exponentials: f.components.length || 1, shape: f.spread?.shape }, f).map((v) => ({ ...v, range: [x[v.range[0]], x[v.range[1]]] as [number, number] }));
    known.set(f, got);
    return got;
  };
  return { fits, spreads, n, shape: o.shape && spreads[o.shape] ? o.shape : undefined, enough: best, elsewhere, window: { ...window, lo, hi }, step, range: [x[lo], x[hi]], whole, prompt };
}

/* ---------- one model against another ---------- */

/** Less than this between two criteria doesn't tell them apart. */
const CLEAR = 10;

/**
 * How much worse one model is than another, counting the numbers it uses. Electronics are never perfect, so scatter that
 * no model describes is taken for noise.
 */
export function worse(r: Lifetime, a: DecayFit, b: DecayFit): number {
  const noise = Math.max(1, Math.min(...[...r.fits, ...Object.values(r.spreads)].flatMap((f) => (f ? [f.chi] : []))));
  return criterion(a, noise) - criterion(b, noise);
}

/** How a smooth spread does against the fewest exponentials that are enough. */
export function verdict(r: Lifetime, f: DecayFit): "none" | "better" | "same" | "worse" {
  const by = worse(r, f, r.fits[r.enough - 1]!);
  return f.spread!.none || (r.enough === 1 && by > -CLEAR) ? "none" : by < -CLEAR ? "better" : by > CLEAR ? "worse" : "same";
}

/** The smooth spread that describes the counts best. */
function smoothest(r: Lifetime): DecayFit | undefined {
  const all = Object.values(r.spreads).filter((f): f is DecayFit => f !== null && !f.spread!.none);
  return all.length ? all.reduce((a, b) => (worse(r, b, a) < 0 ? b : a)) : undefined;
}

/** The width of a spread as the literature writes it. */
export const widthText = ({ shape, width }: Pick<Spread, "shape" | "width">): string => `${SYMBOLS[shape].width} = ${figure(SYMBOLS[shape].value(width), 2)}`;

/** What a model is called in a sentence. */
export const modelName = (f: DecayFit): string => (f.spread ? `a ${SHAPE_NAME[f.spread.shape]}${f.spread.shape === "stretched" ? "" : " of rates"}` : ["one exponential", "two exponentials", "three exponentials"][f.components.length - 1]);

/** ns, μs or ms, whichever suits. */
export function timeUnit(ns: number): { unit: XUnit; name: string; power: number } {
  return ns < 2000 ? { unit: "ns", name: "ns", power: -9 } : ns < 2e6 ? { unit: "us", name: "\u03bcs", power: -6 } : { unit: "ms", name: "ms", power: -3 };
}

const SUB = ["_{1}", "_{2}", "_{3}"];
const WORD = ["one lifetime", "two lifetimes", "three lifetimes"];

/** A value to the figure its error allows, with the error to one or two. */
export function withError(v: number, error: number): string {
  if (!(error > 0) || !Number.isFinite(error)) return figure(v, 3);
  const last = Math.floor(Math.log10(error));
  const decimals = Math.min(Math.max(0, error / 10 ** last < 2 ? 1 - last : -last), 6);
  const value = v.toFixed(decimals);
  return `${Number(value) === 0 ? value.replace("-", "") : value} \u00b1 ${error.toFixed(decimals)}`.replace("-", "\u2212");
}

export function lifetimeReport(o: LifetimeInput, r: Lifetime): Report {
  const f = shown(r);
  /** Values that aren't counts have no scatter that is known, so there are no errors to give. */
  const sure = <T extends { tauError: number }>(v: T): T => (r.whole ? v : { ...v, tauError: NaN, widthError: NaN });
  const spread = f.spread && sure(f.spread);
  const c = spread ? [spread] : f.components.map(sure);
  const n = c.length;
  /** Whether emitters differ, so that there are averages. */
  const mixed = n > 1 || spread !== undefined;
  const { unit, name: u, power } = timeUnit(Math.max(...c.map((v) => v.tau)));
  const t = (ns: number) => convertX(ns, "ns", unit);
  const five = (v: number) => figure(v, 5);
  const out: Report = { results: [], steps: [], cautions: [], sources: [], written: { result: "", method: [] } };
  const mean = averagesOf(f);
  const chiOf = (v: number) => (v < 100 ? v.toFixed(2) : figure(v, 3));
  const chi = chiOf(f.chi);
  const span = `${figure(t(r.range[0]))} to ${figure(t(r.range[1]))} ${u}, which is ${r.window.hi - r.window.lo + 1} channels of ${figure(t(r.step))} ${u}`;
  const told = spread ? describe(spread, t, u) : undefined;
  const shares = averages(f.components);
  const average = (v: number) => (Number.isFinite(v) ? `${figure(t(v))} ${u}` : "No finite value");

  /* results */
  if (told) out.results.push(...told.results);
  if (!mixed) out.results.push({ name: "Lifetime", value: `${withError(t(c[0].tau), t(c[0].tauError))} ${u}` });
  else {
    out.results.push({ name: "Amplitude average", value: average(mean.byAmplitude), note: "for quantum yields and rate constants" });
    out.results.push({ name: "Intensity average", value: average(mean.byLight), note: "mean arrival time of a photon" });
  }
  out.results.push({ name: "Reduced \u03c7^{2}", value: chi, note: "1 is ideal" });

  /* working */
  const model = told ? told.model : c.map((_, i) => (n === 1 ? "B e^{\u2212t/\u03c4}" : `B${SUB[i]} e^{\u2212t/\u03c4${"\u2081\u2082\u2083"[i]}}`)).join(" + ");
  const where = told ? ` ${told.where}` : "";
  out.steps.push(
    r.prompt
      ? `The model is I(t) = ${model}, convolved with the instrument response${/^instrument response/i.test(r.prompt.name) ? "" : ` (${r.prompt.name})`}, plus a background A.${where} It is fitted from ${span}.`
      : `The model is I(t) = ${model} + A, with t counted from the peak at ${figure(t(o.decay.x[r.window.peak]))} ${u}.${where} It is fitted from ${span}. The first part is left out, because the pulse of light is still on.`,
  );
  if (r.prompt && f.shift !== undefined) out.steps.push(`The response is moved by ${figure(f.shift, 2)} channels to line up, because the detector's timing changes slightly with colour.`);
  out.steps.push("A channel with y counts scatters by about \u221ay. The fit finds the curve that makes the recorded counts most likely (maximum likelihood for Poisson counts), which stays correct where counts are few.");
  const heights = c.map((v) => five(v.amplitude));
  const list = told ? [told.fitted] : c.map((v, i) => `\u03c4${n > 1 ? SUB[i] : ""} = ${withError(t(v.tau), t(v.tauError))} ${u} with B${n > 1 ? SUB[i] : ""} = ${heights[i]}`);
  /** Empty channels before the pulse can be a quiet detector or a part that wasn't recorded, so they give no level, and it was fitted. */
  const instead = o.background === "before" && r.window.before === undefined;
  const loose = o.background === "free" || instead;
  if (instead) out.steps.push("Before the pulse, nothing was counted or hardly anything was recorded, so there is no level to take the background from. It was fitted with the decay.");
  out.steps.push(`Best fit: ${list.join("; ")}. ${loose ? "The fitted background is" : "The background is held at"} A = ${f.backgroundError === undefined || !r.whole ? figure(f.background, 4) : withError(f.background, f.backgroundError)} counts.${r.whole ? " Each \u00b1 is one standard error: how well these counts fix the number. It doesn't cover the choice of the model, the range or the background." : ""}`);
  if (told) out.steps.push(...told.steps);
  else if (n > 1) {
    const taus = c.map((v) => five(t(v.tau)));
    const sum = (v: string[]) => v.join(" + ");
    const products = c.map((_, i) => `${heights[i]} \u00d7 ${taus[i]}`);
    out.steps.push(
      `Amplitude fraction, B/\u03a3B: ${c.map((_, i) => `${heights[i]} / (${sum(heights)}) = ${shares.amplitude[i].toFixed(3)}`).join("; ")}.`,
      `Intensity fraction, B\u03c4/\u03a3B\u03c4: ${c.map((_, i) => `${products[i]} / (${sum(products)}) = ${shares.light[i].toFixed(3)}`).join("; ")}.`,
      `Amplitude average = \u03a3B\u03c4/\u03a3B = (${sum(products)}) / (${sum(heights)}) = ${figure(t(mean.byAmplitude))} ${u}.`,
      `Intensity average = \u03a3B\u03c4^{2}/\u03a3B\u03c4 = (${sum(c.map((_, i) => `${heights[i]} \u00d7 ${taus[i]}^{2}`))}) / (${sum(products)}) = ${figure(t(mean.byLight))} ${u}.`,
    );
  }
  if (mixed) {
    out.steps.push(`The two answer different questions, so say which one you quote. The amplitude average is the area under the decay divided by its height, so it is the one that goes with a quantum yield.${n > 1 ? " Some instrument software prints the intensity fraction as \u201crelative amplitude\u201d; averaging with that gives the intensity average." : ""}`);
    if (told) out.sources.push(told.source);
    out.sources.push(LI);
  }
  if (o.phi !== undefined && o.phi > 0 && o.phi <= 1 && Number.isFinite(mean.byAmplitude)) {
    const middle = t(mean.byAmplitude);
    const tau = figure(middle);
    const seconds = Number(middle.toPrecision(4)) * 10 ** power;
    const which = mixed ? "\u27e8\u03c4\u27e9" : "\u03c4";
    const [kr, kn] = [o.phi / seconds, (1 - o.phi) / seconds];
    out.results.push({ name: "Radiative rate", value: `${figure(kr, 3)} s^{\u22121}` }, { name: "Non-radiative rate", value: `${figure(kn, 3)} s^{\u22121}` });
    out.steps.push(
      `Radiative rate k_{r} = \u03a6/${which} = ${o.phi} / (${tau} \u00d7 10^{\u2212${-power}} s) = ${figure(kr)} s^{\u22121}.`,
      `Non-radiative rate k_{nr} = (1 \u2212 \u03a6)/${which} = (1 \u2212 ${o.phi}) / (${tau} \u00d7 10^{\u2212${-power}} s) = ${figure(kn)} s^{\u22121}.`,
    );
  }
  if (r.whole) {
    out.steps.push(
      `Reduced \u03c7^{2} = \u03a3(y \u2212 fit)^{2}/fit divided by the degrees of freedom (channels less fitted numbers) = ${five(f.squares)} / ${f.freedom} = ${figure(f.chi)}. Near 1, the curve misses the counts by no more than they scatter.`,
      ...(f.squares > 0 ? [`Durbin\u2013Watson = ${f.durbinWatson.toFixed(2)}. It is near 2 when neighbouring residuals are unrelated, and lower when they wander together. Look at the residuals under the plot too.`] : []),
    );
  }
  if (n > 1) out.steps.push("Several lifetimes don't prove several kinds of emitter. A smooth spread of rates, from emitters that all differ a little, gives a very similar curve.");
  if (told) out.steps.push("A good fit doesn't prove this shape either. Different spreads give curves that are hard to tell apart.");
  out.sources.push(LAURENCE);

  /* for a paper */
  const found = told ? told.written : c.map((v, i) => (n === 1 ? `${withError(t(v.tau), t(v.tauError))} ${u}` : `~{\u03c4}${SUB[i]} = ${withError(t(v.tau), t(v.tauError))} ${u} (${(100 * shares.amplitude[i]).toFixed(0)}% of the amplitude)`));
  const rates = out.results.filter((v) => v.name.endsWith("rate") && v.name.startsWith("Rad") || v.name.startsWith("Non-rad")).map((v) => `${v.name.toLowerCase()} constant ${v.value}`);
  const both = [mean.byAmplitude, mean.byLight].map((v, i) => (Number.isFinite(v) ? `${figure(t(v))} ${u} (${["amplitude", "intensity"][i]}-weighted)` : "")).filter(Boolean);
  out.written = {
    result: `${o.decay.name}: ${mixed ? `${found.slice(0, -1).join(", ")} and ${found.at(-1)}${both.length ? `, giving ${both.length > 1 ? "average lifetimes" : "an average lifetime"} of ${both.join(" and ")}` : ""}` : `lifetime of ${found[0]}`}. The fit runs from ${figure(t(r.range[0]))} to ${figure(t(r.range[1]))} ${u}${r.whole ? `, with reduced ~{\u03c7}^{2} = ${chi}` : ""}.${rates.length ? ` With ~{\u03a6} = ${o.phi}: ${rates.join(" and ")}.` : ""}`,
    method: [
      {
        text: `Decays were fitted with ${told ? told.method : n === 1 ? "a single exponential" : `the sum of ${["two", "three"][n - 2]} exponentials`}${o.background === "zero" ? "" : " and a constant background"}${r.prompt ? ", convolved with the instrument response function (IRF)," : ", starting after the excitation pulse (tail fit),"} by maximum likelihood for Poisson-distributed counts.`,
        cites: told ? [told.cite, CITE.laurence] : [CITE.laurence],
      },
      ...(!spread && r.n === r.enough && r.whole ? [{ text: "The number of exponentials is the smallest that the Bayesian information criterion supports." }] : []),
      ...(told ? [{ text: told.averages, cites: [CITE.li] }] : []),
      ...(n > 1 ? [{ text: `With amplitudes ~{B}, the average lifetimes are ${italics("\u03a3B\u03c4/\u03a3B")} (amplitude-weighted) and ${italics("\u03a3B\u03c4^{2}/\u03a3B\u03c4")} (intensity-weighted).`, cites: [CITE.li] }] : []),
      ...(r.whole ? [{ text: "The uncertainties (\u00b1) are standard errors of the fit and do not include the choice of the model." }] : []),
      ...(rates.length ? [{ text: `Rate constants are ${italics("k_{r} = \u03a6/\u03c4")} and ${italics("k_{nr} = (1 \u2212 \u03a6)/\u03c4")}${mixed ? ", where ~{\u03c4} is the amplitude-weighted average" : ""}.` }] : []),
    ],
  };

  /* reasons for doubt */
  const say = (text: string) => out.cautions.push(text);
  const [y, w] = [o.decay.y, r.window];
  const top = y[w.peak];
  const pulse = r.prompt ? widthOf(r.prompt.y) * r.step : 0;
  const gap = r.prompt ? 0 : (w.lo - w.peak) * r.step;
  const stuck = r.prompt !== undefined && Math.abs(f.shift ?? 0) > 0.98 * furthest(r.prompt.y);
  /** Over too quickly for its height to mean much. */
  const short = c[0].tau < Math.max(r.step, 0.1 * pulse, gap);
  /** Another model is clearly better, which is reason enough not to use a smooth spread. */
  let beaten = false;
  const held = o.background === "before" && !instead ? " First set the background to Fitted: light from the pulse before may still be there when the next one comes." : o.background === "zero" ? " First set the background to Fitted." : "";
  if (!r.whole) say("These values are not whole counts, so they were changed after they were recorded, for example normalised. There are no error bars then, and \u03c7^{2} means nothing. Fit the raw counts if you have them.");
  else {
    if (mixed && top < 5000) say(`The peak has only ${figure(top)} counts. ${told ? "Telling a spread of rates from a few lifetimes" : `Separating ${WORD[n - 1]}`} usually takes 10,000 or more.`);
    if (f.chi > 1.25) say(`Reduced \u03c7^{2} is ${chi}, so the curve misses the data by more than counting scatter.${held}${stuck ? "" : told ? " Compare the other models, or start a little later." : n < 3 ? " Try another lifetime, or start a little later." : ` Start a little later${r.prompt ? ", or check the instrument response" : ""}.`}`);
    if (f.chi < 0.8) say(`Reduced \u03c7^{2} is ${chi}. Photon counts can't scatter that little, so these were probably smoothed, averaged or scaled after they were recorded.`);
    if (told) {
      const others = [r.fits[r.enough - 1], smoothest(r)].filter((v): v is DecayFit => !!v && v !== f);
      const best = others.length ? others.reduce((a, b) => (worse(r, b, a) < 0 ? b : a)) : undefined;
      beaten = best !== undefined && worse(r, f, best) > CLEAR;
      if (r.fits[r.enough - 1] && verdict(r, f) === "none") say("One lifetime describes this decay, so there is no spread to measure.");
      else if (best && beaten) say(`${capital(modelName(best))} fit${best.components.length > 1 ? "" : "s"} these counts clearly better (reduced \u03c7^{2} = ${best.chi.toFixed(3)} against ${f.chi.toFixed(3)}).`);
    } else {
      if (r.n < r.enough) say(`Going to ${WORD[r.enough - 1]} improves this fit by much more than chance would.`);
      if (r.n > r.enough && !improves(r.fits[r.enough - 1]!, f)) say(`${r.n === 3 ? "The third lifetime isn't" : "More than one lifetime isn't"} supported by the data: it improves the fit no more than chance would.`);
      const smooth = n > 1 ? smoothest(r) : undefined;
      if (smooth && worse(r, smooth, f) < CLEAR) say(`${capital(modelName(smooth))} fits these counts ${worse(r, smooth, f) < -CLEAR ? "better" : "as well"}, with three numbers in place of ${["four", "six"][n - 2]} (reduced \u03c7^{2} = ${smooth.chi.toFixed(3)} against ${f.chi.toFixed(3)}). So these data don't show ${["two", "three"][n - 2]} separate kinds of emitter.`);
    }
  }
  if (mixed && !spread?.none) {
    const [part] = beaten ? [] : r.elsewhere(f);
    if (part) {
      const list = (v: DecayFit) => (v.spread ? `${figure(t(v.spread.tau), 3)} ${u} with ${widthText(v.spread)}` : `${v.components.map((q) => figure(t(q.tau), 3)).join(" and ").replace(/ and (?=.* and )/, ", ")} ${u}`);
      const now = averagesOf(part.fit).byAmplitude;
      const steady = Math.abs(now / mean.byAmplitude - 1) < 0.05;
      say(`${told ? "The spread depends" : "The lifetimes depend"} on the range that is fitted: ${list(f)} over all of it, but ${list(part.fit)} from ${figure(t(part.range[0]), 3)} to ${figure(t(part.range[1]), 3)} ${u}. ${told ? "A true spread" : "True lifetimes"} would be the same from any part, so ${told ? "this describes" : "these describe"} the curve and not the emitters, unless the background or the start is off.${Number.isFinite(now) && Number.isFinite(mean.byAmplitude) ? ` The amplitude average ${steady ? "holds better" : "moves too"}: ${figure(t(mean.byAmplitude), 3)} and ${figure(t(now), 3)} ${u}.` : ""}`);
    }
    // models that can't be told apart by eye should give the same average, if the decay was followed to its end
    const all = [...r.fits.slice(1, r.enough), ...Object.values(r.spreads)].filter((v): v is DecayFit => v !== null && !v.spread?.none);
    const least = Math.min(...all.map((v) => v.chi));
    const means = [f, ...all.filter((v) => v.chi < 1.05 * least)].map((v) => averagesOf(v).byAmplitude);
    const [low, high] = [Math.min(...means), Math.max(...means)];
    if (r.whole && f.chi < 1.05 * least && high > 1.1 * low) say(`The averages depend on the model. Those that fit about as well give an amplitude average from ${figure(t(low), 3)} ${u} ${Number.isFinite(high) ? `to ${figure(t(high), 3)} ${u}` : "up, without limit"}. Follow the decay for longer to settle it.`);
  }
  if (!r.prompt && mixed) say("There is no instrument response, so anything that decays during the pulse is missed. The lifetimes are little affected, but the averages come out too long.");
  if (stuck && !beaten) say("The instrument response had to move as far as is allowed. Check that it belongs to this measurement, or start the range earlier, on the rise.");
  if (c.some((v) => v.amplitude < 0)) say("A height is negative, which means the signal rises with that lifetime before it falls. If you don't expect a rise, use fewer lifetimes.");
  else if (n > 1 && !short) {
    const small = c.findIndex((_, i) => shares.light[i] < 0.01);
    if (small >= 0) say(`The ${figure(t(c[small].tau), 3)} ${u} part gives only ${(100 * shares.light[small]).toFixed(1)}% of the light. It may only be making up for scattered light or a small mismatch in the pulse, and it still changes the amplitude average.`);
  }
  if (!spread && !resolved(f)) say("Two of these lifetimes can't be told apart reliably. Use one fewer.");
  if (short && !spread) {
    const rest = n > 1 ? averages(c.slice(1)).byAmplitude : mean.byAmplitude;
    const why = c[0].tau < gap ? `had mostly died away before the fit starts, ${figure(t(gap), 2)} ${u} after the peak, so its height is a guess` : `is too short for this measurement: ${pulse * 0.1 > r.step ? `the instrument response is ${figure(t(pulse), 2)} ${u} wide` : `one channel is ${figure(t(r.step), 2)} ${u}`}`;
    say(`The ${figure(t(c[0].tau), 2)} ${u} part ${why}.${rest > 1.03 * mean.byAmplitude ? ` It is often scattered light, and it changes the amplitude average. Without it that average would be ${figure(t(rest))} ${u}.` : ""}`);
  }
  if (r.whole && !beaten && f.backgroundError !== undefined && f.background < -3 * f.backgroundError) say(`The fitted background is ${figure(f.background, 3)} counts, and there can't be fewer than none. ${spread ? "This curve falls more slowly than the decay does. Try another model" : "Try another number of lifetimes"}, or ${r.window.before === undefined ? "set the background to none" : "hold the background at the level before the pulse"}.`);
  const long = c[n - 1].tau;
  const open = r.range[1] - o.decay.x[w.peak];
  if (spread && !spread.none) {
    const late = after(spread.shape, spread.tau, spread.width, open);
    if (!Number.isFinite(mean.byAmplitude)) say("The spread is so wide that this curve never dies away, so it has no average lifetime. The log-normal spread and the stretched exponential always have one.");
    else if (late > 0.1) say(`${(100 * late).toFixed(0)}% of the area under this curve comes after the last channel fitted, where nothing was measured. The averages rest on that part, so record for longer.`);
  }
  if (loose && open < 3 * long) say(`${instead ? "There are no counts before the pulse to take the background from, so it was fitted. If the detector really counted nothing there, set the background to none. " : ""}Only ${figure(t(open), 3)} ${u} were recorded after the peak, less than three times the longest lifetime. The background and that lifetime can't be separated well. Record for longer.`);
  else if (loose && w.before !== undefined && r.whole) {
    const area = spread ? (spread.amplitude * Math.min(mean.byAmplitude, open)) / r.step : c.reduce((s, v) => s + (v.amplitude * v.tau) / r.step, 0);
    const light = area * (r.prompt ? r.prompt.y.reduce((s, v) => s + v, 0) : 1);
    const extra = (f.background - w.before) * (w.hi - w.lo + 1);
    if (f.background > 2 * w.before && extra > 0.05 * light) say(`The fitted background is ${figure(f.background, 3)} counts, but there were only ${figure(w.before, 3)} before the pulse. The rest is probably slow emission that ${spread ? "this curve doesn't" : "these lifetimes don't"} describe.`);
  }
  if (mixed && out.results.some((v) => v.name === "Radiative rate")) say("The rate constants are averages over emitters that differ. Any that never emit lower the quantum yield without changing the decay, which makes the radiative rate look slower than it is.");
  return out;
}

const capital = (s: string) => s[0].toUpperCase() + s.slice(1);
const LI = { ...CITE.li, text: "The two averages: Li, Natakorn, Chen and others, Front. Phys. 2020, 8, 576862" };
const LAURENCE = { ...CITE.laurence, text: "Fitting counts: Laurence and Chromy, Nat. Methods 2010, 7, 338" };

/** What the working says about a smooth spread. */
function describe(s: Spread, t: (ns: number) => number, u: string) {
  const five = (v: number) => figure(v, 5);
  const tau = `${withError(t(s.tau), t(s.tauError))} ${u}`;
  const T = five(t(s.tau));
  const width = withError(s.width, s.widthError);
  const W = five(s.width);
  /** The width as it is written, so that the next line follows from it. */
  const w = Number(s.width.toPrecision(5));
  const W2 = five(w ** 2);
  const height = `B = ${five(s.amplitude)}`;
  const mean = spreadAverages(s.shape, s.tau, s.width);
  const [a, l] = [`${figure(t(mean.byAmplitude))} ${u}`, `${figure(t(mean.byLight))} ${u}`];
  if (s.shape === "lognormal") {
    const [half, more] = [w ** 2 / 2, 1.5 * w ** 2];
    const [low, high] = [Math.exp(-w), Math.exp(w)];
    return {
      model: "B \u222b \u03c1(k) e^{\u2212kt} dk",
      where: "The rates k follow a log-normal distribution \u03c1: ln k is spread as a normal distribution with standard deviation \u03c3, and the middle rate is 1/\u03c4_{m}.",
      fitted: `\u03c4_{m} = ${tau} and \u03c3 = ${width}, with ${height}`,
      results: [{ name: "Middle lifetime", value: tau, note: "half the emission at time zero comes from faster emitters" }, { name: "Spread of ln k", value: width, note: "standard deviation; 0 is a single exponential" }],
      steps: [
        `Two thirds of the emission at time zero has a lifetime between \u03c4_{m} e^{\u2212\u03c3} = ${T} \u00d7 ${five(low)} = ${figure(t(s.tau) * low)} ${u} and \u03c4_{m} e^{\u03c3} = ${T} \u00d7 ${five(high)} = ${figure(t(s.tau) * high)} ${u}.`,
        `Amplitude average = \u03c4_{m} e^{(\u03c3\u00b2/2)}, with \u03c3^{2}/2 = ${W}^{2} / 2 = ${five(half)}, so ${T} \u00d7 e^{${five(half)}} = ${a}.`,
        `Intensity average = \u03c4_{m} e^{(3\u03c3\u00b2/2)}, with 3\u03c3^{2}/2 = 3 \u00d7 ${W}^{2} / 2 = ${five(more)}, so ${T} \u00d7 e^{${five(more)}} = ${l}.`,
      ],
      written: [`log-normal distribution of decay rates with a median lifetime of ${tau}`, `a standard deviation of ln ~{k} of ${width}`],
      method: "a log-normal distribution of decay rates",
      averages: `With the median lifetime ~{\u03c4}_{m} and the standard deviation ~{\u03c3} of ln ~{k}, the average lifetimes are ${italics("\u03c4_{m}e^{\u03c3\u00b2/2}")} (amplitude-weighted) and ${italics("\u03c4_{m}e^{3\u03c3\u00b2/2}")} (intensity-weighted).`,
      cite: CITE.vanDriel,
      source: { ...CITE.vanDriel, text: "Log-normal spread of rates: van Driel and others, Phys. Rev. B 2007, 75, 035329. Their \u03b3 is \u221a2 times this \u03c3" },
    };
  }
  if (s.shape === "gamma") {
    const [one, two] = [1 - s.width ** 2, 1 - 2 * s.width ** 2];
    return {
      model: "B (1 + r^{2}t/\u03c4)^{(\u22121/r\u00b2)}",
      where: "It is the decay of emitters whose rates k follow a gamma distribution, with mean 1/\u03c4 and a standard deviation r times the mean.",
      fitted: `\u03c4 = ${tau} and r = ${width}, with ${height}`,
      results: [{ name: "1 / mean rate", value: tau }, { name: "Spread of k", value: width, note: "standard deviation over the mean; 0 is a single exponential" }],
      steps: [
        `r^{2} = ${W}^{2} = ${W2}.`,
        one > 0 ? `Amplitude average = \u03c4/(1 \u2212 r^{2}) = ${T} / (1 \u2212 ${W2}) = ${a}.` : "The amplitude average is \u03c4/(1 \u2212 r^{2}), which has no finite value once r reaches 1.",
        two > 0 ? `Intensity average = \u03c4/(1 \u2212 2r^{2}) = ${T} / (1 \u2212 2 \u00d7 ${W2}) = ${l}.` : "The intensity average is \u03c4/(1 \u2212 2r^{2}), which has no finite value once r^{2} reaches 0.5.",
      ],
      written: [`gamma distribution of decay rates with a mean rate of 1/(${tau})`, `a relative standard deviation of ${width}`],
      method: "a gamma distribution of decay rates",
      averages: `With a mean rate 1/~{\u03c4} and a relative standard deviation ~{r}, the average lifetimes are ${italics("\u03c4/(1 \u2212 r^{2})")} (amplitude-weighted) and ${italics("\u03c4/(1 \u2212 2r^{2})")} (intensity-weighted).`,
      cite: CITE.becquerel,
      source: { ...CITE.becquerel, text: "Gamma spread of rates: Berberan-Santos, Bodunov and Valeur, Chem. Phys. 2005, 317, 57" },
    };
  }
  const beta = Number((1 / (1 + s.width)).toPrecision(5));
  const b = withError(beta, beta * beta * s.widthError);
  const [B, turn, twice] = [five(beta), five(1 / beta), five(2 / beta)];
  return {
    model: "B e^{\u2212(t/\u03c4)^\u03b2}",
    where: "\u03b2 is 1 for a single exponential and falls as the rates spread.",
    fitted: `\u03c4 = ${tau} and \u03b2 = ${b}, with ${height}`,
    results: [{ name: "\u03c4", value: tau, note: "time to fall to 1/e" }, { name: "\u03b2", value: b, note: "1 is a single exponential" }],
    steps: [
      `1/\u03b2 = 1 / ${B} = ${turn}, and 2/\u03b2 = 2 / ${B} = ${twice}.`,
      `Amplitude average = (\u03c4/\u03b2)\u0393(1/\u03b2) = ${T} \u00d7 ${turn} \u00d7 \u0393(${turn}) = ${a}. \u0393 is the gamma function, here ${five(gammaOf(1 / beta))}.`,
      `Intensity average = \u03c4\u0393(2/\u03b2)/\u0393(1/\u03b2) = ${T} \u00d7 \u0393(${twice}) / \u0393(${turn}) = ${l}.`,
      "This curve starts infinitely steep, which no emitter does. Use it to describe the decay, not the emitters.",
    ],
    written: [`stretched exponential with ~{\u03c4} = ${tau}`, `~{\u03b2} = ${b}`],
    method: "a stretched exponential",
    averages: `With ~{\u03c4} and the exponent ~{\u03b2}, the average lifetimes are ${italics("(\u03c4/\u03b2)\u0393(1/\u03b2)")} (amplitude-weighted) and ${italics("\u03c4\u0393(2/\u03b2)/\u0393(1/\u03b2)")} (intensity-weighted).`,
    cite: CITE.kohlrausch,
    source: { ...CITE.kohlrausch, text: "Stretched exponential: Berberan-Santos, Bodunov and Valeur, Chem. Phys. 2005, 315, 171" },
  };
}
