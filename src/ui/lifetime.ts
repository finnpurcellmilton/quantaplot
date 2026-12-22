import { averages, cleanPrompt, early, improves } from "../core/decay";
import type { Series } from "../core/figure";
import { lifetime, lifetimeReport, timeUnit, withError, type Lifetime, type LifetimeInput } from "../core/lifetime";
import { convertX } from "../core/units";
import { figure } from "../core/working";
import { choice, el, rich } from "./dom";
import { taken, type Parts, type ToolPanel, type View } from "./panel";
import type { Trace } from "../core/trace";

const percent = (v: number, decimals: number) => `${(100 * v).toFixed(decimals)}%`.replace("-", "\u2212");

export function lifetimeTool(p: Parts): ToolPanel {
  const { host, form, answer, field, number, pick, options, say, show, again } = p;
  const start = () => ({
    trace: undefined as number | undefined,
    /** `null` is none; undefined lets the program choose. */
    prompt: undefined as number | null | undefined,
    n: undefined as number | undefined,
    range: undefined as [number, number] | undefined,
    background: "free" as LifetimeInput["background"],
    drag: "fit" as "fit" | "zoom",
    phi: "",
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

  const input = (t: Trace, own = true): LifetimeInput => ({ decay: t, prompt: promptFor(t), background: set.background, range: own ? set.range : undefined, phi: set.phi.trim() === "" ? undefined : Number(set.phi) / 100 });

  /** Fitting takes a moment, so answers are kept until something they depend on changes. */
  function fitted(t: Trace, o: LifetimeInput): Lifetime | string {
    const key = JSON.stringify([t.id, promptFor(t)?.id, o.background, o.range, o.only && o.exponentials]);
    const had = known.get(key);
    if (had && had.y === o.decay.y && had.prompt === o.prompt?.y) return had.r;
    if (known.size > 100) known.clear();
    const r = lifetime(o);
    known.set(key, { y: o.decay.y, prompt: o.prompt?.y, r });
    return r;
  }

  function solve(t: Trace): Lifetime | string {
    const r = fitted(t, input(t));
    return typeof r === "string" || !set.n || !r.fits[set.n - 1] ? r : { ...r, n: set.n };
  }

  const unit = () => host.unit();
  const to = (ns: number) => convertX(ns, "ns", unit());

  function build(): void {
    if (!decays().length) return;
    const t = current();
    const r = solve(t);
    const range = typeof r === "string" ? set.range : r.range;
    const end = (i: 0 | 1, label: string) => {
      const box = el("input", { type: "number", step: "any", value: range ? String(Number(to(range[i]).toPrecision(5))) : "" });
      box.setAttribute("aria-label", label);
      box.onchange = () => {
        const now: [number, number] = [...(range ?? [0, 0])];
        now[i] = convertX(Number(box.value), unit(), "ns");
        if (now[1] > now[0]) set.range = now;
        again();
      };
      return box;
    };
    const u = timeUnit(convertX(1, unit(), "ns")).name;
    form.append(
      field("Decay", choice(options(decays()), String(t.id), "Decay to fit", (v) => {
        set.trace = Number(v);
        set.range = undefined;
        set.n = undefined;
        again();
      })),
      field("Instrument response", choice([["none", "None: fit the tail"], ...options(prompts())], String(promptFor(t)?.id ?? "none"), "Instrument response", (v) => {
        set.prompt = v === "none" ? null : Number(v);
        set.range = undefined;
        again();
      })),
      field("Background", choice([["free", "Fitted"], ["before", "The level before the pulse"], ["zero", "None"]], set.background, "Background", (v) => {
        set.background = v as LifetimeInput["background"];
        again();
      })),
      field("Dragging on the plot", choice([["fit", "Sets the range to fit"], ["zoom", "Zooms"]], set.drag, "What dragging does", (v) => {
        set.drag = v as "fit" | "zoom";
        host.redraw();
      })),
      field(`Fit from (${u})`, end(0, "Fit from")),
      field(`to (${u})`, end(1, "Fit to")),
      field("Quantum yield (%)", number(set.phi, "Quantum yield in percent, for the rate constants", (v) => (set.phi = v), "optional")),
    );
    if (set.range) form.append(el("button", { type: "button", className: "quiet", onclick: () => ((set.range = undefined), again()) }, "Suggest a range"));
  }

  function result(): void {
    if (!decays().length) return say("This needs a decay trace: counts against time.");
    const t = current();
    const r = solve(t);
    if (typeof r === "string") return say(r);
    if (!prompts().length) say("Fitting the tail only. If you recorded the instrument response (the prompt), open that file too and set it to “Instrument response” in the list of traces.");
    else if (set.prompt !== null && !promptFor(t)) say("Fitting the tail only, because no instrument response here has the same time per channel as this decay and lines up with it.");
    answer.append(models(r), components(r));
    const o = input(t);
    show(`${t.name}, fluorescence lifetime`, lifetimeReport(o, r), { key: `life ${t.id}`, traces: [t, ...(r.prompt ? [o.prompt as Trace] : [])], again: () => lifetimeReport(o, r) });
    series();
  }

  /** One, two and three exponentials side by side, to choose from. */
  function models(r: Lifetime): HTMLElement {
    const long = Math.max(...r.fits.flatMap((f) => f?.components.map((c) => c.tau) ?? []));
    const { unit: u, name } = timeUnit(r.fits[r.n - 1]!.components.at(-1)!.tau || long);
    const body = r.fits.flatMap((f, i) => {
      if (!f) return [];
      const radio = el("input", { type: "radio", name: "model", checked: i + 1 === r.n });
      radio.setAttribute("aria-label", `Use ${i + 1} exponential${i ? "s" : ""}`);
      radio.onchange = () => {
        set.n = i + 1;
        again();
        answer.querySelector<HTMLInputElement>("input[type=radio]:checked")?.focus();
      };
      const share = averages(f.components).light;
      const text = f.components.map((c, k) => `${figure(convertX(c.tau, "ns", u), 3)}${i ? ` (${percent(share[k], 0)})` : ""}`).join(", ");
      const verdict = !r.whole ? "" : i + 1 < r.enough ? "Too few" : i + 1 === r.enough ? "Enough" : improves(r.fits[r.enough - 1]!, f) ? "Can't be told apart" : "No real gain";
      return [el("tr", {}, el("td", {}, radio), ...[String(i + 1), text, f.chi < 100 ? f.chi.toFixed(3) : figure(f.chi, 3), f.durbinWatson.toFixed(2), verdict].map((c) => el("td", {}, c)))];
    });
    return table(["", "Exponentials", `Lifetimes, ${name} (share of the light)`, "\u03c7^{2}", "Durbin\u2013Watson", ""], body, "models");
  }

  function components(r: Lifetime): HTMLElement {
    const f = r.fits[r.n - 1]!;
    const a = averages(f.components);
    const { unit: u, name } = timeUnit(f.components.at(-1)!.tau);
    const body = f.components.map((c, i) =>
      el("tr", {}, ...[String(i + 1), withError(convertX(c.tau, "ns", u), convertX(c.tauError, "ns", u)), figure(c.amplitude), `${percent(a.amplitude[i], 1)}`, `${percent(a.light[i], 1)}`].map((v) => el("td", {}, rich(v)))),
    );
    return table(["", `\u03c4, ${name}`, "Height B", "Share of the amplitude", "Share of the light"], body, "components");
  }

  const table = (head: string[], body: HTMLElement[], id: string) =>
    el("div", { className: "scroll" }, el("table", { id }, el("thead", {}, el("tr", {}, ...head.map((h) => el("th", {}, rich(h))))), el("tbody", {}, ...body)));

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
    const { unit: u, name } = timeUnit(now.fits[now.n - 1]!.components.at(-1)!.tau);
    const t = (ns: number, digits = 4) => figure(convertX(ns, "ns", u), digits);
    const head = ["Sample", ...Array.from({ length: now.n }, (_, i) => `\u03c4_{${i + 1}}, ${name} (share of the light)`), `Amplitude average, ${name}`, `Intensity average, ${name}`, "\u03c7^{2}"];
    const rows = list.map((d) => {
      const r = d.id === current().id ? now : fitted(d, { ...input(d, false), exponentials: now.n, only: true });
      const f = typeof r === "string" ? null : r.fits[now.n - 1];
      if (!f) return [d.name, ...head.slice(1).map(() => "\u2014")];
      const a = averages(f.components);
      return [d.name, ...f.components.map((c, i) => `${t(c.tau)} (${percent(a.light[i], 1)})`), t(a.byAmplitude), t(a.byLight), f.chi.toFixed(3)];
    });
    const copied = el("span", { className: "small" });
    copied.setAttribute("role", "status");
    const flat = (s: string) => s.replace(/[_^]\{([^{}]*)\}/g, "$1");
    const copy = el("button", { type: "button", className: "quiet" }, "Copy the table");
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText([head, ...rows].map((r) => r.map(flat).join("\t")).join("\n"));
        copied.textContent = "Copied. Paste it into Excel or Word.";
      } catch (e) {
        copied.textContent = `That didn't work: ${(e as Error).message}`;
      }
    };
    answer.append(el("h3", {}, "All plotted decays"), table(head, rows.map((r) => el("tr", {}, ...r.map((c) => el("td", {}, rich(c))))), "all-decays"), el("div", { className: "row" }, copy, copied));
    say("Each was fitted with the same number of exponentials, over the range suggested for it.");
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
    if (prompt) series.push({ label: "Instrument response", color: "#9aa3b0", dash: "", x: x(prompt.x), y: prompt.y });
    const { lo, hi } = r.window;
    const times = x(t.x.subarray(lo, hi + 1));
    const f = r.fits[r.n - 1]!;
    series.push({ label: `Fit, ${r.n === 1 ? "one lifetime" : `${["two", "three"][r.n - 2]} lifetimes`}`, color: "#191919", dash: "", x: times, y: f.fit });
    return { series, yLabel: "Counts", range: [to(r.range[0]), to(r.range[1])], residuals: { x: times, y: f.residuals }, hint, caption: `${what}, with ${prompt ? "the instrument response and " : ""}a fit of ${["one exponential", "two exponentials", "three exponentials"][r.n - 1]}. The lower panel shows the residuals in standard deviations.`, from: prompt ? [t, prompt] : [t] };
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
      known.clear();
    },
  };
}
