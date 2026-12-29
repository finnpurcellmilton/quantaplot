import { averages, averagesOf, cleanPrompt, early, improves, type DecayFit, type Spread } from "../core/decay";
import type { Series } from "../core/figure";
import { lifetime, lifetimeReport, modelName, shown, timeUnit, verdict, widthText, withError, type Lifetime, type LifetimeInput } from "../core/lifetime";
import { GREY, hasOldColours } from "../core/palette";
import { SHAPE_NAME, SHAPES, SYMBOLS, type Shape } from "../core/spread";
import { convertX } from "../core/units";
import { figure } from "../core/working";
import { choice, copyable, el, rich, table } from "./dom";
import { ends } from "./ends";
import { taken, type Parts, type ToolPanel, type View } from "./panel";
import type { Trace } from "../core/trace";

const NUMBER = ["one", "two", "three"];
const VERDICT = { none: () => "No spread seen", better: (n: string) => `Better than ${n}`, same: (n: string) => `As good as ${n}`, worse: (n: string) => `Worse than ${n}` };
/** With this many digits that count, zeros at the end too, so that the numbers in a column look alike. */
const fixed = (v: number, digits: number) => (Number.isFinite(v) ? v.toFixed(v ? Math.min(12, Math.max(0, digits - 1 - Math.floor(Math.log10(Math.abs(v))))) : 0) : "none");
const percent = (v: number, decimals: number) => `${(100 * v).toFixed(decimals)}%`.replace("-", "\u2212");

export function lifetimeTool(p: Parts): ToolPanel {
  const { host, form, answer, field, number, pick, options, say, show, again } = p;
  const start = () => ({
    trace: undefined as number | undefined,
    /** `null` is none; undefined lets the program choose. */
    prompt: undefined as number | null | undefined,
    n: undefined as number | undefined,
    /** A smooth spread of rates, shown in place of that many exponentials. */
    shape: "" as Shape | "",
    range: undefined as [number, number] | undefined,
    background: "free" as LifetimeInput["background"],
    drag: "fit" as "fit" | "zoom",
    /** The quantum yield that was typed for each decay, by the number of its trace. */
    phi: {} as Record<string, string>,
    /** Show every plotted decay in one table. */
    all: false,
  });
  let set = start();
  const known = new Map<string, { y: Float64Array; prompt?: Float64Array; r: Lifetime | string }>();

  const decays = () => host.traces().filter((t) => t.kind !== "irf");
  const prompts = () => host.traces().filter((t) => t.kind === "irf");
  const current = () => pick(set.trace, decays());
  const spacing = (t: Trace) => (t.x[t.x.length - 1] - t.x[0]) / (t.x.length - 1);
  /** The chosen instrument response, or the first one that was recorded on the same time scale and lines up. */
  const promptFor = (t: Trace): Trace | undefined =>
    set.prompt === null ? undefined : (prompts().find((q) => q.id === set.prompt) ?? prompts().find((q) => Math.abs(spacing(q) / spacing(t) - 1) < 0.002 && !early(t.y, cleanPrompt(q.y, t.y.length))));

  const phiOf = (t: Trace) => (set.phi[t.id]?.trim() ? Number(set.phi[t.id]) / 100 : undefined);
  const input = (t: Trace, own = true): LifetimeInput => ({ decay: t, prompt: promptFor(t), background: set.background, range: own ? set.range : undefined, phi: phiOf(t) });

  /** Fitting takes a moment, so answers are kept until something they depend on changes. */
  function fitted(t: Trace, o: LifetimeInput): Lifetime | string {
    const key = JSON.stringify([t.id, promptFor(t)?.id, o.background, o.range, o.only && (o.shape ?? o.exponentials)]);
    const had = known.get(key);
    if (had && had.y === o.decay.y && had.prompt === o.prompt?.y) return had.r;
    if (known.size > 100) known.clear();
    const r = lifetime(o);
    known.set(key, { y: o.decay.y, prompt: o.prompt?.y, r });
    return r;
  }

  function solve(t: Trace): Lifetime | string {
    const r = fitted(t, input(t));
    if (typeof r === "string") return r;
    return { ...r, n: set.n && r.fits[set.n - 1] ? set.n : r.n, shape: SHAPES.find((s) => s === set.shape && r.spreads[s]) };
  }

  /** The longest lifetime decides the unit. */
  const unitOf = (f: DecayFit) => timeUnit(f.spread?.tau ?? f.components.at(-1)!.tau);

  const unit = () => host.unit();
  const to = (ns: number) => convertX(ns, "ns", unit());

  function build(): void {
    if (!decays().length) return;
    const t = current();
    const r = solve(t);
    const range = typeof r === "string" ? set.range : r.range;
    const [first, last] = ends(["Fit from", "Fit to"], range, (v) => String(Number(to(v).toPrecision(5))), (now) => {
      set.range = now;
      again();
    }, { read: (typed) => convertX(Number(typed), unit(), "ns") });
    const u = timeUnit(convertX(1, unit(), "ns")).name;
    form.append(
      field("Decay", choice(options(decays()), String(t.id), "Decay to fit", (v) => {
        set.trace = Number(v);
        set.range = undefined;
        set.n = undefined;
        set.shape = "";
        again();
      })),
      field("Instrument response (IRF)", choice([["none", "None: fit the tail"], ...options(prompts())], String(promptFor(t)?.id ?? "none"), "Instrument response", (v) => {
        set.prompt = v === "none" ? null : Number(v);
        set.range = undefined;
        again();
      })),
      field("Background", choice([["free", "Fitted"], ["before", "The level before the pulse"], ["zero", "None"]], set.background, "Background", (v) => {
        set.background = v as LifetimeInput["background"];
        again();
      })),
      field("Dragging on the figure", choice([["fit", "Sets the range to fit"], ["zoom", "Zooms"]], set.drag, "What dragging does", (v) => {
        set.drag = v as "fit" | "zoom";
        host.redraw();
      })),
      field(`Fit from (${u})`, first),
      field(`to (${u})`, last),
      field("Quantum yield (%)", number(set.phi[t.id] ?? "", "Quantum yield in percent, for the rate constants", (v) => (set.phi = { ...set.phi, [t.id]: v }), "optional")),
    );
    if (set.range) form.append(el("button", { type: "button", className: "quiet", onclick: () => ((set.range = undefined), again()) }, "Suggest a range"));
  }

  function result(): void {
    if (!decays().length) return say("This needs a decay trace: counts against time.");
    const t = current();
    const r = solve(t);
    if (typeof r === "string") return say(r);
    if (!prompts().length) say("Fitting the tail only. If you recorded the instrument response (the prompt), open that file too and set it to “Instrument response (IRF)” in the list of traces.");
    else if (set.prompt !== null && !promptFor(t)) say("Fitting the tail only, because no instrument response here has the same time per channel as this decay and lines up with it.");
    answer.append(models(r));
    if (!shown(r).spread) answer.append(components(r));
    const o = input(t);
    show(`${t.name}, fluorescence lifetime`, lifetimeReport(o, r), { key: `life ${t.id}`, traces: [t, ...(r.prompt ? [o.prompt as Trace] : [])] });
    series();
  }

  /** One, two and three exponentials and the smooth spreads side by side, to choose from. */
  function models(r: Lifetime): HTMLElement {
    const { unit: u, name } = unitOf(shown(r));
    const row = (f: DecayFit, label: string, text: string, verdict: string, choose: () => void) => {
      const radio = el("input", { type: "radio", name: "model", checked: f === shown(r) });
      radio.setAttribute("aria-label", `Use ${modelName(f)}`);
      radio.onchange = () => {
        choose();
        again();
        answer.querySelector<HTMLInputElement>("input[type=radio]:checked")?.focus();
      };
      return el("tr", {}, el("td", {}, radio), ...[label, r.whole ? verdict : "", text, f.chi < 100 ? f.chi.toFixed(3) : figure(f.chi, 3), f.squares > 0 ? f.durbinWatson.toFixed(2) : ""].map((c) => el("td", {}, c)));
    };
    const few = r.fits.flatMap((f, i) => {
      if (!f) return [];
      const share = averages(f.components).light;
      const text = f.components.map((c, k) => `${figure(convertX(c.tau, "ns", u), 3)}${i ? ` (${percent(share[k], 0)})` : ""}`).join(", ");
      const word = i + 1 < r.enough ? "Too few" : i + 1 === r.enough ? "Enough" : improves(r.fits[r.enough - 1]!, f) ? "Can't be told apart" : "No real gain";
      return [row(f, `${i + 1} exponential${i ? "s" : ""}`, text, word, () => ((set.n = i + 1), (set.shape = "")))];
    });
    const smooth = SHAPES.flatMap((s) => {
      const f = r.spreads[s];
      if (!f?.spread) return [];
      const text = `${figure(convertX(f.spread.tau, "ns", u), 3)}, ${widthText(f.spread)}`;
      return [row(f, `${SHAPE_NAME[s][0].toUpperCase()}${SHAPE_NAME[s].slice(1)}`, text, r.fits[r.enough - 1] ? VERDICT[verdict(r, f)](NUMBER[r.enough - 1]) : "", () => (set.shape = s))];
    });
    // the verdict stands where a narrow window shows it
    return table(["", "Model", r.whole ? "Verdict" : "", `Lifetimes, ${name} (intensity fraction)`, "\u03c7^{2}", "Durbin\u2013Watson"], [...few, ...smooth], "models");
  }

  function components(r: Lifetime): HTMLElement {
    const f = shown(r);
    const a = averages(f.components);
    const { unit: u, name } = unitOf(f);
    const body = f.components.map((c, i) =>
      el("tr", {}, ...[String(i + 1), withError(convertX(c.tau, "ns", u), r.whole ? convertX(c.tauError, "ns", u) : NaN), figure(c.amplitude), `${percent(a.amplitude[i], 1)}`, `${percent(a.light[i], 1)}`].map((v) => el("td", {}, rich(v)))),
    );
    return table(["", `\u03c4, ${name}`, "Amplitude B", "Amplitude fraction", "Intensity fraction"], body, "components");
  }

  /** Every plotted decay fitted the same way, for comparing samples. */
  function series(): void {
    const list = decays().filter((t) => t.visible);
    if (list.length < 2) return;
    if (!set.all) {
      const b = el("button", { type: "button", id: "fit-all", onclick: () => ((set.all = true), again()) }, `Fit all ${list.length} plotted decays this way`);
      answer.append(b);
      return;
    }
    const now = solve(current());
    if (typeof now === "string") return;
    const { unit: u, name } = unitOf(shown(now));
    const t = (ns: number) => convertX(ns, "ns", u);
    const symbols = now.shape && SYMBOLS[now.shape];
    const mixed = symbols || now.n > 1;
    const each = (i: number) => (now.n > 1 ? [`\u03c4_{${i + 1}}, ${name}`, "Amplitude fraction", "Intensity fraction"] : [`\u03c4, ${name}`]);
    const what = symbols ? [`${symbols.tau}, ${name}`, symbols.width] : Array.from({ length: now.n }, (_, i) => each(i)).flat();
    // a radiative rate needs a yield, and those belong to one decay each
    const yieldOf = (d: Trace) => {
      const phi = phiOf(d);
      return phi !== undefined && phi > 0 && phi <= 1 ? phi : undefined;
    };
    const rates = list.some((d) => yieldOf(d) !== undefined);
    const head = ["Sample", ...what, ...(mixed ? [`Amplitude average, ${name}`, `Intensity average, ${name}`] : []), "\u03c7^{2}", ...(rates ? ["Quantum yield, %", "k_{r}, \u03bcs^{\u22121}", "k_{nr}, \u03bcs^{\u22121}"] : [])];
    const rows = list.map((d) => {
      const r = d.id === current().id ? now : fitted(d, { ...input(d, false), exponentials: now.n, shape: now.shape, only: true });
      const f = typeof r === "string" ? null : now.shape ? r.spreads[now.shape] : r.fits[now.n - 1];
      if (typeof r === "string" || !f) return [d.name, ...head.slice(1).map(() => "\u2014")];
      const mean = averagesOf(f);
      const share = averages(f.components);
      const error = (v: number) => (r.whole ? v : NaN);
      const width = (s: Spread) => {
        const v = SYMBOLS[s.shape].value(s.width);
        return withError(v, error(s.shape === "stretched" ? v * v * s.widthError : s.widthError));
      };
      const own =
        f.spread
          ? [withError(t(f.spread.tau), error(t(f.spread.tauError))), width(f.spread)]
          : f.components.flatMap((c, i) => [withError(t(c.tau), error(t(c.tauError))), ...(now.n > 1 ? [percent(share.amplitude[i], 1), percent(share.light[i], 1)] : [])]);
      const phi = yieldOf(d);
      const rate = (part: number) => fixed(Number.isFinite(mean.byAmplitude) ? (1000 * part) / mean.byAmplitude : NaN, 3);
      const last = phi === undefined ? ["\u2014", "\u2014", "\u2014"] : [figure(100 * phi), rate(phi), rate(1 - phi)];
      return [d.name, ...own, ...(mixed ? [fixed(t(mean.byAmplitude), 4), fixed(t(mean.byLight), 4)] : []), f.chi.toFixed(3), ...(rates ? last : [])];
    });
    answer.append(el("h3", {}, "All plotted decays"), ...copyable(head, rows, "all-decays"));
    say(`Each was fitted with ${modelName(shown(now))}, over the range suggested for it. The \u00b1 is one standard error of the fit.${rates ? " The rates are \u03a6/\u03c4 and (1 \u2212 \u03a6)/\u03c4, with the quantum yield that you typed for that decay." : ""}`);
  }

  function view(): View | null {
    if (!decays().length) return null;
    const t = current();
    const r = solve(t);
    const x = (a: Float64Array) => a.map(to);
    const series: Series[] = [{ label: t.name, ...host.look(t), x: x(t.x), y: t.y }];
    const hint = set.drag === "fit" ? "Drag across the part to fit. Double-click to see everything." : undefined;
    const what = "Photoluminescence decay of [sample] in [solvent]";
    if (typeof r === "string") return { series, yLabel: "Counts", range: null, hint, caption: `${what}.`, from: [t] };
    const prompt = promptFor(t);
    if (prompt) series.push({ label: "Instrument response", color: hasOldColours() ? "#9aa3b0" : GREY, dash: "", x: x(prompt.x), y: prompt.y });
    const { lo, hi } = r.window;
    const times = x(t.x.subarray(lo, hi + 1));
    const f = shown(r);
    series.push({ label: `Fit, ${f.spread ? SHAPE_NAME[f.spread.shape].replace("exponential", "exp.") : `${NUMBER[r.n - 1]} lifetime${r.n > 1 ? "s" : ""}`}`, color: "#191919", dash: "", x: times, y: f.fit });
    return { series, yLabel: "Counts", range: [to(r.range[0]), to(r.range[1])], residuals: { x: times, y: f.residuals }, hint, caption: `${what}, with ${prompt ? "the instrument response function (IRF) and " : ""}a fit ${f.spread ? "with" : "of"} ${modelName(f)}. Residuals are shown below the plot, in standard deviations.`, from: prompt ? [t, prompt] : [t] };
  }

  return {
    form: build,
    result,
    view,
    dragFits: () => set.drag === "fit",
    dragged(range) {
      set.range = [convertX(range[0], unit(), "ns"), convertX(range[1], unit(), "ns")];
      again();
    },
    reset() {
      set = start();
      known.clear();
    },
    state: (of) => ({ ...set, ...(of && { trace: of[0].id, prompt: of[1]?.id ?? null }) }),
    load(saved) {
      set = taken(start(), saved);
      set.phi = Object.fromEntries(Object.entries(set.phi).filter(([, v]) => typeof v === "string"));
      // up to 0.34.0 there was one for all decays, typed for the one on show
      const { phi } = (saved ?? {}) as { phi?: unknown };
      const t = pick(set.trace, host.all().filter((q) => q.kind === "decay")) as Trace | undefined;
      if (typeof phi === "string" && t) set.phi = { [t.id]: phi };
    },
    swap(next) {
      const was = set;
      set = (next as typeof set | undefined) ?? start();
      return was;
    },
  };
}
