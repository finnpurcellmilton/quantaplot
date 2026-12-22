import { averages, cleanPrompt, early, enough, fitDecay, furthest, improves, resolved, suggestWindow, widthOf, type Background, type DecayFit, type Window } from "./decay";
import { CITE } from "./sources";
import type { Spectrum, XUnit } from "./types";
import { convertX } from "./units";
import { figure, type Report } from "./working";

type Trace = Pick<Spectrum, "name" | "x" | "y">;

export interface LifetimeInput {
  decay: Trace;
  prompt?: Trace;
  /** Left out, the program chooses. */
  exponentials?: number;
  /** Don't try the other numbers of exponentials, which saves time. */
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
  /** The one shown: chosen by the user, or the fewest that are enough. */
  n: number;
  enough: number;
  window: Window;
  step: number;
  range: [number, number];
  whole: boolean;
  prompt?: { name: string; y: Float64Array };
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
  const fits = [1, 2, 3].map((exponentials) => o.only && exponentials !== o.exponentials ? null : fitDecay(y, { step, lo, hi, exponentials, background, prompt: prompt?.y, zero: window.peak }));
  if (!fits.some(Boolean)) return "This trace couldn't be fitted.";
  const whole = y.every((v) => Number.isInteger(v));
  const best = enough(fits);
  const n = o.exponentials && fits[o.exponentials - 1] ? o.exponentials : best;
  return { fits, n, enough: best, window: { ...window, lo, hi }, step, range: [x[lo], x[hi]], whole, prompt };
}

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
  return `${v.toFixed(decimals)} \u00b1 ${error.toFixed(decimals)}`;
}

export function lifetimeReport(o: LifetimeInput, r: Lifetime): Report {
  const f = r.fits[r.n - 1]!;
  const c = f.components;
  const n = c.length;
  const { unit, name: u, power } = timeUnit(Math.max(...c.map((v) => v.tau)));
  const t = (ns: number) => convertX(ns, "ns", unit);
  const five = (v: number) => figure(v, 5);
  const out: Report = { results: [], steps: [], cautions: [], sources: [], written: { result: "", method: [] } };
  const a = averages(c);
  const chi = f.chi < 100 ? f.chi.toFixed(2) : figure(f.chi, 3);
  const [taus, heights] = [c.map((v) => five(t(v.tau))), c.map((v) => five(v.amplitude))];
  const sum = (parts: string[]) => parts.join(" + ");
  const products = c.map((_, i) => `${heights[i]} \u00d7 ${taus[i]}`);

  /* results */
  if (n === 1) out.results.push({ name: "Lifetime", value: `${withError(t(c[0].tau), t(c[0].tauError))} ${u}` });
  else {
    out.results.push({ name: "Amplitude average", value: `${figure(t(a.byAmplitude))} ${u}`, note: "for quantum yields and rate constants" });
    out.results.push({ name: "Intensity average", value: `${figure(t(a.byLight))} ${u}`, note: "mean arrival time of a photon" });
  }
  out.results.push({ name: "Reduced \u03c7^{2}", value: chi, note: "1 is ideal" });

  /* working */
  const terms = c.map((_, i) => (n === 1 ? "B e^{\u2212t/\u03c4}" : `B${SUB[i]} e^{\u2212t/\u03c4${"\u2081\u2082\u2083"[i]}}`));
  const span = `${figure(t(r.range[0]))} to ${figure(t(r.range[1]))} ${u}, which is ${r.window.hi - r.window.lo + 1} channels of ${figure(t(r.step))} ${u}`;
  out.steps.push(
    r.prompt
      ? `The model is I(t) = ${sum(terms)}, convolved with the instrument response${/^instrument response/i.test(r.prompt.name) ? "" : ` (${r.prompt.name})`}, plus a background A. It is fitted from ${span}.`
      : `The model is I(t) = ${sum(terms)} + A, with t counted from the peak at ${figure(t(o.decay.x[r.window.peak]))} ${u}. It is fitted from ${span}. The first part is left out, because the pulse of light is still on.`,
  );
  if (r.prompt && f.shift !== undefined) out.steps.push(`The response is moved by ${figure(f.shift, 2)} channels to line up, because the detector's timing changes slightly with colour.`);
  out.steps.push("A channel with y counts scatters by about \u221ay. The fit finds the curve that makes the recorded counts most likely (maximum likelihood for Poisson counts), which stays correct where counts are few.");
  const list = c.map((v, i) => `\u03c4${n > 1 ? SUB[i] : ""} = ${withError(t(v.tau), t(v.tauError))} ${u} with B${n > 1 ? SUB[i] : ""} = ${heights[i]}`);
  out.steps.push(`Best fit: ${list.join("; ")}. ${o.background === "free" ? "The fitted background is" : "The background is held at"} A = ${f.backgroundError === undefined ? figure(f.background, 4) : withError(f.background, f.backgroundError)} counts.`);
  if (n > 1) {
    out.steps.push(
      `Share of the amplitude, B/\u03a3B: ${c.map((_, i) => `${heights[i]} / (${sum(heights)}) = ${a.amplitude[i].toFixed(3)}`).join("; ")}.`,
      `Share of the light, B\u03c4/\u03a3B\u03c4: ${c.map((_, i) => `${products[i]} / (${sum(products)}) = ${a.light[i].toFixed(3)}`).join("; ")}.`,
      `Amplitude average = \u03a3B\u03c4/\u03a3B = (${sum(products)}) / (${sum(heights)}) = ${figure(t(a.byAmplitude))} ${u}.`,
      `Intensity average = \u03a3B\u03c4^{2}/\u03a3B\u03c4 = (${sum(c.map((_, i) => `${heights[i]} \u00d7 ${taus[i]}^{2}`))}) / (${sum(products)}) = ${figure(t(a.byLight))} ${u}.`,
      "The two answer different questions, so say which one you quote. The amplitude average is the area under the decay divided by its height, so it is the one that goes with a quantum yield. Some instrument software prints the share of the light as \u201crelative amplitude\u201d; averaging with that gives the intensity average.",
    );
    out.sources.push(LI);
  }
  if (o.phi !== undefined && o.phi > 0 && o.phi <= 1) {
    const mean = t(n === 1 ? c[0].tau : a.byAmplitude);
    const tau = figure(mean);
    const seconds = Number(mean.toPrecision(4)) * 10 ** power;
    const which = n === 1 ? "\u03c4" : "\u27e8\u03c4\u27e9";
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
      `Durbin\u2013Watson = ${f.durbinWatson.toFixed(2)}. It is near 2 when neighbouring residuals are unrelated, and lower when they wander together. Look at the residuals under the plot too.`,
    );
  }
  if (n > 1) out.steps.push("Several lifetimes don't prove several kinds of emitter. A spread of surroundings gives a very similar curve.");
  out.sources.push(LAURENCE);

  /* for a paper */
  const parts = c.map((v, i) => (n === 1 ? `${withError(t(v.tau), t(v.tauError))} ${u}` : `\u03c4${SUB[i]} = ${withError(t(v.tau), t(v.tauError))} ${u} (${(100 * a.amplitude[i]).toFixed(0)}% of the amplitude)`));
  const rates = out.results.filter((v) => v.name.endsWith("rate")).map((v) => `${v.name.toLowerCase()} constant ${v.value}`);
  out.written = {
    result: `${o.decay.name}: ${n === 1 ? `lifetime of ${parts[0]}` : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}, giving average lifetimes of ${figure(t(a.byAmplitude))} ${u} weighted by amplitude and ${figure(t(a.byLight))} ${u} weighted by intensity`}. The fit runs from ${figure(t(r.range[0]))} to ${figure(t(r.range[1]))} ${u}${r.whole ? `, with reduced \u03c7^{2} = ${chi}` : ""}.${rates.length ? ` With \u03a6 = ${o.phi}: ${rates.join(" and ")}.` : ""}`,
    method: [
      {
        text: `Decays were fitted with ${n === 1 ? "one exponential" : `the sum of ${["two", "three"][n - 2]} exponentials`}${o.background === "zero" ? "" : " and a constant background"}${r.prompt ? ", convolved with the instrument response," : ", starting after the excitation pulse,"} by maximum likelihood for Poisson-distributed counts.`,
        cites: [CITE.laurence],
      },
      ...(r.n === r.enough && r.whole ? [{ text: "The number of exponentials is the smallest that the Bayesian information criterion supports." }] : []),
      ...(n > 1 ? [{ text: "With amplitudes B, the average lifetimes are \u03a3B\u03c4/\u03a3B (weighted by amplitude) and \u03a3B\u03c4^{2}/\u03a3B\u03c4 (weighted by intensity).", cites: [CITE.li] }] : []),
      ...(rates.length ? [{ text: `Rate constants are k_{r} = \u03a6/\u03c4 and k_{nr} = (1 \u2212 \u03a6)/\u03c4${n > 1 ? ", where \u03c4 is the average weighted by amplitude" : ""}.` }] : []),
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
  if (!r.whole) say("These values are not whole counts, so they were changed after they were recorded, for example normalised. The error bars and \u03c7^{2} then mean nothing. Fit the raw counts if you have them.");
  else {
    if (n > 1 && top < 5000) say(`The peak has only ${figure(top)} counts. Separating ${WORD[n - 1]} usually takes 10,000 or more.`);
    if (f.chi > 1.25) say(`Reduced \u03c7^{2} is ${chi}, so the curve misses the data by more than counting scatter.${stuck ? "" : n < 3 ? " Try another lifetime, or start a little later." : ` Start a little later${r.prompt ? ", or check the instrument response" : ""}.`}`);
    if (f.chi < 0.8) say(`Reduced \u03c7^{2} is ${chi}. Photon counts can't scatter that little, so these were probably smoothed, averaged or scaled after they were recorded.`);
    if (r.n < r.enough) say(`Going to ${WORD[r.enough - 1]} improves this fit by much more than chance would.`);
    if (r.n > r.enough && !improves(r.fits[r.enough - 1]!, f)) say(`${r.n === 3 ? "The third lifetime isn't" : "More than one lifetime isn't"} supported by the data: it improves the fit no more than chance would.`);
  }
  if (!r.prompt && n > 1) say("There is no instrument response, so anything that decays during the pulse is missed. The lifetimes are little affected, but the averages come out too long.");
  if (stuck) say("The instrument response had to move as far as is allowed. Check that it belongs to this measurement, or start the range earlier, on the rise.");
  if (c.some((v) => v.amplitude < 0)) say("A height is negative, which means the signal rises with that lifetime before it falls. If you don't expect a rise, use fewer lifetimes.");
  else if (n > 1 && !short) {
    const small = c.findIndex((_, i) => a.light[i] < 0.01);
    if (small >= 0) say(`The ${figure(t(c[small].tau), 3)} ${u} part gives only ${(100 * a.light[small]).toFixed(1)}% of the light. It may only be making up for scattered light or a small mismatch in the pulse, and it still changes the amplitude average.`);
  }
  if (!resolved(f)) say("Two of these lifetimes can't be told apart reliably. Use one fewer.");
  if (short) {
    const rest = n > 1 ? averages(c.slice(1)).byAmplitude : a.byAmplitude;
    const why = c[0].tau < gap ? `had mostly died away before the fit starts, ${figure(t(gap), 2)} ${u} after the peak, so its height is a guess` : `is too short for this measurement: ${pulse * 0.1 > r.step ? `the instrument response is ${figure(t(pulse), 2)} ${u} wide` : `one channel is ${figure(t(r.step), 2)} ${u}`}`;
    say(`The ${figure(t(c[0].tau), 2)} ${u} part ${why}.${rest > 1.03 * a.byAmplitude ? ` It is often scattered light, and it changes the amplitude average. Without it that average would be ${figure(t(rest))} ${u}.` : ""}`);
  }
  const long = c[n - 1].tau;
  const open = r.range[1] - o.decay.x[w.peak];
  if (o.background === "free" && open < 3 * long) say(`Only ${figure(t(open), 3)} ${u} were recorded after the peak, less than three times the longest lifetime. The background and that lifetime can't be separated well. Record for longer.`);
  else if (o.background === "free" && w.before !== undefined && r.whole) {
    const light = c.reduce((s, v) => s + (v.amplitude * v.tau) / r.step, 0) * (r.prompt ? r.prompt.y.reduce((s, v) => s + v, 0) : 1);
    const extra = (f.background - w.before) * (w.hi - w.lo + 1);
    if (f.background > 2 * w.before && extra > 0.05 * light) say(`The fitted background is ${figure(f.background, 3)} counts, but there were only ${figure(w.before, 3)} before the pulse. The rest is probably slow emission that these lifetimes don't describe.`);
  }
  if (n > 1 && out.results.some((v) => v.name === "Radiative rate")) say("The rate constants are averages over emitters that differ. Any that never emit lower the quantum yield without changing the decay, which makes the radiative rate look slower than it is.");
  return out;
}

const LI = { ...CITE.li, text: "The two averages: Li, Natakorn, Chen and others, Front. Phys. 2020, 8, 576862" };
const LAURENCE = { ...CITE.laurence, text: "Fitting counts: Laurence and Chromy, Nat. Methods 2010, 7, 338" };
