import { METAL } from "../core/equation";
import type { FigureLabel, Series } from "../core/figure";
import { yLabel } from "../core/labels";
import { nameOf } from "../core/levels";
import { DISTINCT } from "../core/palette";
import { coreOf, countIn, isCounted, isSurvey, pairOf, regionName } from "../core/photo";
import { valueAt } from "../core/process";
import { GROUND_NAME, type Ground } from "../core/shirley";
import { enough, inEv, inPercent, lineNames, ownWidths, stateReport, stretchOf, whyEnough } from "../core/stated";
import { fitStates, MOST, overOthers, type LineShape, type StatesFit, type StatesInput, type StateStart } from "../core/states";
import type { Trace } from "../core/trace";
import { figure } from "../core/working";
import { choice, copyable, el, rich, table } from "./dom";
import { taken, type Parts, type ToolPanel, type View } from "./panel";

/** A state as it was typed. */
interface Row {
  name: string;
  at: string;
  held: boolean;
  tail: boolean;
}

/** How one region is fitted. Every region keeps its own, since those of a sample are fitted one after the other. */
const usual = () => ({
  range: undefined as [number, number] | undefined,
  ground: "shirley" as string,
  shape: "product" as string,
  /** In %, or "fit". */
  mix: "30",
  lines: "pair" as string,
  split: "",
  wider: false,
  /** Undefined lets the program decide. */
  widths: undefined as boolean | undefined,
  /** Lines of a metal, where the program places the states. */
  tail: false,
  n: undefined as number | undefined,
  /** Empty lets the program place the states. */
  rows: [] as Row[],
});
type Way = ReturnType<typeof usual>;

const GROUNDS: [Ground, string][] = [["shirley", "Shirley"], ["tougaard", "Tougaard"], ["line", "A straight line"]];
/** So many states are tried where none are typed. */
const TRIED = 5;

/** The states of an element, from the lines of one region. */
export function statesTool(p: Parts): ToolPanel {
  const { host, form, answer, field, check, pick, options, say, show, again } = p;
  const start = () => ({
    trace: undefined as number | undefined,
    drag: "fit" as "fit" | "zoom",
    all: false,
    ways: [] as { id: number; way: Way }[],
    /** For regions without settings of their own. */
    way: usual(),
  });
  let set = start();
  const known = new Map<string, { x: Float64Array; y: Float64Array; r: StatesFit | string }>();

  const list = () => host.traces().filter(isCounted);
  // a narrow region is what this is for
  const current = () => pick(set.trace ?? list().find((t) => t.visible && !isSurvey(t))?.id ?? list().find((t) => !isSurvey(t))?.id, list());
  const wayOf = (t: Trace): Way => set.ways.find((w) => w.id === t.id)?.way ?? set.way;
  /** The settings of a region, to be changed. */
  const own = (t: Trace): Way => {
    let had = set.ways.find((w) => w.id === t.id);
    if (!had) set.ways.push((had = { id: t.id, way: structuredClone(set.way) }));
    return had.way;
  };

  const rangeOf = (t: Trace, w = wayOf(t)): [number, number] => w.range ?? stretchOf(t, coreOf(t));
  const part = (t: Trace, [a, b]: [number, number]) => {
    const i = [...t.x.keys()].filter((k) => t.x[k] >= a && t.x[k] <= b);
    return { x: Float64Array.from(i, (k) => t.x[k]), y: Float64Array.from(i, (k) => t.y[k]), count: countIn((t.raw ?? t).y, t.photo?.count) };
  };
  const input = (t: Trace, states: StateStart[], w = wayOf(t)): StatesInput => {
    const pair = pairOf(coreOf(t));
    const typed = Number(w.split);
    return {
      ground: w.ground as Ground,
      shape: w.shape as LineShape,
      mix: w.mix === "fit" ? null : Number(w.mix) / 100,
      pair: pair && w.lines !== "one" ? { ...pair, ...(typed > 0 && { split: typed }) } : null,
      freeSplit: w.lines === "split" || w.lines === "ratio",
      freeRatio: w.lines === "ratio",
      wider: w.wider,
      freeWidths: widthsOf(t, w) && states.length > 1,
      states,
    };
  };
  const rowsOf = (w: Way): StateStart[] => w.rows.map((r) => ({ name: r.name.trim(), ...(r.at.trim() !== "" && Number.isFinite(Number(r.at)) && { at: Number(r.at) }), held: r.held, tail: r.tail }));
  const blank = (n: number, w: Way): StateStart[] => Array.from({ length: n }, () => ({ name: "", tail: w.tail }));

  /** A fit takes a moment, so answers are kept until something they depend on changes. */
  function solve(t: Trace, states: StateStart[], w = wayOf(t)): StatesFit | string {
    const [range, o] = [rangeOf(t, w), input(t, states, w)];
    const key = JSON.stringify([t.id, range, o]);
    let had = known.get(key);
    if (had?.x !== t.x || had.y !== t.y) {
      if (known.size > 300) known.clear();
      known.set(key, (had = { x: t.x, y: t.y, r: fitStates(part(t, range), o) }));
    }
    return had.r;
  }
  /** One, two, three \u2026 states, for the user to choose from. */
  function models(t: Trace, w = wayOf(t)): StatesFit[] {
    const out: StatesFit[] = [];
    for (let n = 1; n <= TRIED; n++) {
      const r = solve(t, blank(n, w), w);
      if (typeof r === "string") break;
      out.push(r);
    }
    return out;
  }
  /** So many states do with widths of their own, if that takes fewer of them or comes much closer, and otherwise null. */
  const withOwn = (t: Trace, w: Way): number | null => {
    const all = models(t, { ...w, widths: false });
    return all.length ? ownWidths(all, (n) => solve(t, blank(n, w), { ...w, widths: true })) : null;
  };
  function widthsOf(t: Trace, w: Way): boolean {
    return w.widths ?? withOwn(t, w) !== null;
  }
  function chosen(t: Trace, w = wayOf(t)): StatesFit | string {
    if (w.rows.length) return solve(t, rowsOf(w), w);
    const n = w.n ?? (w.widths === undefined ? withOwn(t, w) : null);
    if (n) return solve(t, blank(n, w), w);
    const all = models(t, w);
    return all.length ? all[enough(all)] : solve(t, blank(1, w), w);
  }
  const statesOf = (f: StatesFit, w: Way): StateStart[] => (w.rows.length ? rowsOf(w) : blank(f.states.length, w));

  function build(): void {
    if (!list().length) return;
    const t = current();
    const w = wayOf(t);
    const core = coreOf(t);
    const pair = pairOf(core);
    const range = rangeOf(t);
    const change = <K extends keyof Way>(key: K, v: Way[K]) => {
      own(t)[key] = v;
      again();
    };
    const end = (i: 0 | 1, label: string) => {
      const box = el("input", { type: "number", step: "any", value: String(range[i]) });
      box.setAttribute("aria-label", label);
      box.onchange = () => {
        const now: [number, number] = [...range];
        now[i] = Number(box.value);
        if (now[1] > now[0]) change("range", now);
        else again();
      };
      return box;
    };
    const split = el("input", { type: "number", step: "any", min: "0", value: w.split, placeholder: pair ? pair.split.toFixed(2) : "" });
    split.setAttribute("aria-label", "Distance of the two lines in eV");
    split.onchange = () => change("split", split.value);
    const [a, b] = { p: [2, 1], d: [3, 2], f: [4, 3] }[core?.shell[1] ?? ""] ?? [1, 1];
    form.append(
      field("Region", choice(options(list()), String(t.id), "Region to fit", (v) => {
        set.trace = Number(v);
        host.whole();
        again();
      })),
      field("Background", choice(GROUNDS, w.ground, "Background", (v) => change("ground", v))),
      field("Lines", choice([["product", "Gaussian \u00d7 Lorentzian"], ["sum", "Gaussian + Lorentzian"]], w.shape, "Shape of the lines", (v) => change("shape", v))),
      field("Share of Lorentzian", choice([...["0", "10", "20", "30", "40", "50", "70", "90"].map((v): [string, string] => [v, v === "30" ? "30%, as is usual" : `${v}%`]), ["fit", "Fitted"]], w.mix, "Share of Lorentzian", (v) => change("mix", v))),
      ...(pair && core
        ? [
            field(`Lines of each state`, choice([["pair", `Two, with areas ${a} : ${b}`], ["split", `Two, ${a} : ${b}, distance fitted`], ["ratio", "Two, distance and areas fitted"], ["one", "One"]], w.lines, "Lines of each state", (v) => change("lines", v))),
            ...(w.lines === "one" ? [] : [field("Distance of the two (eV)", split)]),
          ]
        : []),
      field("Fit from (eV)", end(0, "Fit from")),
      field("to (eV)", end(1, "Fit to")),
      field("Dragging on the plot", choice([["fit", "Sets the range to fit"], ["zoom", "Zooms"]], set.drag, "What dragging does", (v) => {
        set.drag = v as typeof set.drag;
        host.redraw();
      })),
      ...(pair && w.lines !== "one" ? [check(`${core!.element} ${core!.shell} lines at higher energies may be broader`, w.wider, (on) => change("wider", on))] : []),
      check("Each state has a width of its own", widthsOf(t, w), (on) => change("widths", on)),
      ...(w.rows.length ? [] : [check("Lines have the tail of a metal", w.tail, (on) => change("tail", on))]),
    );
    if (w.range) form.append(el("button", { type: "button", className: "quiet", onclick: () => change("range", undefined) }, "Suggest a range"));
    if (w.rows.length) form.append(rowTable(t, w));
  }

  /** The states to fit, as rows to type in. */
  function rowTable(t: Trace, w: Way): HTMLElement {
    const edit = (i: number, more: Partial<Row>) => {
      Object.assign(own(t).rows[i], more);
      again();
    };
    const body = w.rows.map((r, i) => {
      const name = el("input", { type: "text", value: r.name, placeholder: `State ${i + 1}`, spellcheck: false });
      name.setAttribute("aria-label", `Name of state ${i + 1}`);
      name.onchange = () => edit(i, { name: name.value });
      const at = el("input", { type: "number", step: "any", value: r.at, placeholder: "found" });
      at.setAttribute("aria-label", `Binding energy of state ${i + 1}`);
      at.onchange = () => edit(i, { at: at.value });
      const box = (key: "held" | "tail", label: string) => {
        const c = el("input", { type: "checkbox", checked: r[key] });
        c.setAttribute("aria-label", `${label} state ${i + 1}`);
        c.onchange = () => edit(i, { [key]: c.checked });
        return c;
      };
      const off = el("button", { type: "button", className: "quiet", title: "Take this state out" }, "\u00d7");
      off.setAttribute("aria-label", `Take out state ${i + 1}`);
      off.onclick = () => {
        own(t).rows.splice(i, 1);
        again();
      };
      return el("tr", {}, ...[name, at, box("held", "Hold"), box("tail", "Tail for"), off].map((c) => el("td", {}, c)));
    });
    const more = el("button", { type: "button", className: "quiet", id: "add-state", onclick: () => (own(t).rows.push({ name: "", at: "", held: false, tail: false }), again()) }, "Add a state");
    const back = el("button", { type: "button", className: "quiet", onclick: () => ((own(t).rows = []), again()) }, "Let the program place them");
    return el("div", { className: "wide" }, table(["State", "Starts at (eV)", "Held there", "Tail of a metal", ""], body, "state-rows"), el("div", { className: "row" }, ...(w.rows.length < MOST ? [more] : []), back));
  }

  function result(): void {
    if (!list().length) return say("This needs a photoelectron spectrum.");
    const t = current();
    const w = wayOf(t);
    const f = chosen(t);
    if (typeof f === "string") return say(f);
    if (!w.rows.length) {
      const all = models(t);
      if (all.length > 1) {
        const taken = f.states.length === 1 ? "one state" : `${f.states.length} states`;
        const apart = w.n || w.widths !== undefined ? null : withOwn(t, w);
        const shared = apart ? models(t, { ...w, widths: false }) : [];
        const like = apart ? enough(shared) + 1 : 0;
        const why = apart ? `${taken}, each with a width of its own, because ${like > apart ? `with one width for all it would take ${like} of them` : "that brings the fit much closer than one width for all"}` : `${taken}, ${whyEnough(all)}`;
        say(`${w.n ? "" : `The program takes ${why}. `}More states always fit better. Take those that the chemistry explains.`);
        answer.append(modelTable(t, all, f.states.length));
      }
      answer.append(el("button", {
        type: "button",
        id: "name-states",
        onclick: () => {
          own(t).rows = f.states.map((s) => ({ name: "", at: s.x.v.toFixed(2), held: false, tail: s.tail }));
          again();
        },
      }, f.states.length === 1 ? "Name it and add others" : "Name them and set their energies"));
    }
    const metal = coreOf(t);
    if (!w.tail && !w.rows.length && f.alike > 0.5 && metal && METAL.test(metal.element) && Math.abs(f.states[0].x.v - metal.at) < 1.2) {
      // lines of metals lean to one side, which more states would only imitate
      const tailed = solve(t, blank(f.states.length, { ...w, tail: true }), { ...w, tail: true });
      if (typeof tailed !== "string" && tailed.chi < 0.5 * f.chi) {
        answer.append(el("p", { className: "small" }, "With the tail that lines of metals have, the fit comes much closer. ", el("button", { type: "button", className: "quiet", id: "use-tail", onclick: () => ((own(t).tail = true), again()) }, "Use it for this region")));
      }
    }
    const others = overOthers(part(t, rangeOf(t)), input(t, statesOf(f, w)), f);
    // the settings of this moment, with the readings of the moment it is written
    const kept = structuredClone(w);
    const report = () => {
      const now = chosen(t, kept);
      return typeof now === "string" ? null : stateReport({ trace: t, core: coreOf(t), range: rangeOf(t, kept), input: input(t, statesOf(now, kept), kept), fit: now, others });
    };
    const r = report();
    if (r) show(`${t.name}, fitted states`, r, { key: `states ${t.id}`, traces: [t], again: report });
    if (!p.strict) alike(t, f, w);
  }

  function modelTable(t: Trace, all: StatesFit[], n: number): HTMLElement {
    const body = all.map((f, i) => {
      const radio = el("input", { type: "radio", name: "states", checked: i + 1 === n });
      radio.setAttribute("aria-label", `Use ${i + 1} ${i ? "states" : "state"}`);
      radio.onchange = () => {
        own(t).n = i + 1;
        again();
        answer.querySelector<HTMLInputElement>("input[type=radio]:checked")?.focus();
      };
      const left = f.alike > 0.8 ? "Run in waves" : f.alike > 0.4 ? "Slight waves" : "Like noise";
      return el("tr", {}, el("td", {}, radio), ...[String(i + 1), f.states.map((s) => s.x.v.toFixed(1)).join(", "), [...new Set(f.states.map((s) => s.width.v.toFixed(2)))].join(", "), f.even ? "\u2014" : figure(f.chi, 3), left].map((c) => el("td", {}, rich(c))));
    });
    return table(["", "States", "Energies, eV", "FWHM, eV", all[0].even ? "" : "\u03c7^{2} per reading", "Residuals"], body, "state-models");
  }

  /** The same region of other samples, fitted the same way. */
  function alike(t: Trace, f: StatesFit, w: Way): void {
    const region = regionName(t);
    const others = list().filter((q) => q.visible && !isSurvey(q) && regionName(q) === region);
    if (others.length < 2) return;
    if (!set.all) {
      answer.append(el("button", { type: "button", id: "fit-all", onclick: () => ((set.all = true), again()) }, `Fit all ${others.length} plotted ${region} regions this way`));
      return;
    }
    const states = statesOf(f, w).map((s, i) => ({ ...s, at: s.held && s.at !== undefined ? s.at : f.states[i].x.v }));
    const name = (i: number) => f.states[i].name || (states.length > 1 ? `State ${i + 1}` : "State");
    const head = ["Sample", ...f.states.flatMap((_, i) => [`${name(i)}, eV`, "FWHM, eV", ...(states.length > 1 ? ["Share, %"] : [])]), ...(f.even ? [] : ["\u03c7^{2} per reading"])];
    const rows = others.map((q) => {
      const r = q === t ? f : solve(q, states, { ...w, rows: [], widths: widthsOf(t, w) });
      if (typeof r === "string") return [q.name, ...head.slice(1).map(() => "\u2014")];
      return [q.name, ...r.states.flatMap((s) => [inEv(s.x.v), s.width.v.toFixed(2), ...(states.length > 1 ? [inPercent(s.share)] : [])]), ...(f.even ? [] : [figure(r.chi, 3)])];
    });
    answer.append(el("h3", {}, `All plotted ${region} regions`), ...copyable(head, rows, "all-states"));
    say(`Each was fitted with the same states and settings, starting from the energies found for ${t.name}${w.range ? "" : ", over a range that suits it"}.`);
  }

  function view(): View | null {
    if (!list().length) return null;
    const t = current();
    const w = wayOf(t);
    const f = chosen(t);
    const range = rangeOf(t);
    const core = coreOf(t);
    const region = core && !isSurvey(t) ? nameOf(core) : regionName(t);
    const label = yLabel(["xps"], "none", false, [t.yUnit]);
    const hint = set.drag === "fit" ? "Drag across the lines to fit. Double-click to see everything." : undefined;
    const what = `${region.charAt(0).toUpperCase()}${region.slice(1)} region of the X-ray photoelectron spectrum of ${t.recorded?.simulated ? "simulated " : ""}${t.photo?.sample || "[sample]"}`;
    const { color } = host.look(t);
    const margin = 0.12 * (range[1] - range[0]);
    const seen: [number, number] = [Math.max(t.x[0], range[0] - margin), Math.min(t.x[t.x.length - 1], range[1] + margin)];
    const data: Series = { label: t.name, color: typeof f === "string" ? color : "#6b7280", dash: "", x: t.x, y: t.y, marks: typeof f === "string" ? undefined : "points", hollow: true };
    const common = { yLabel: label, range, view: seen, ownUnit: true, high: true, hint, from: [t] };
    if (typeof f === "string") return { ...common, series: [data], caption: `${what}.` };
    const series: Series[] = [data, { label: `${GROUND_NAME[w.ground as Ground].replace(" background", "")} background`, color: "#6b7280", dash: "4 2", x: f.x, y: f.under.y }];
    const [main] = lineNames(core);
    const labels = f.states.map((s, i): FigureLabel => {
      const y = f.parts[i].map((v, k) => v + f.under.y[k]);
      const name = s.name || (f.states.length > 1 ? `State ${i + 1}` : "Fitted line");
      series.push({ label: `${name}, ${s.x.v.toFixed(1)} eV`, color: DISTINCT[i % DISTINCT.length], dash: "", x: f.x, y: y.map((v, k) => (f.parts[i][k] < 0.004 * s.height.v ? NaN : v)), over: f.under.y, shade: true, unnamed: true });
      return { x: s.x.v, y: valueAt({ x: f.x, y }, s.x.v), text: s.name || s.x.v.toFixed(1), weight: s.height.v };
    });
    series.push({ label: "Fit", color: "#191919", dash: "", x: f.x, y: f.total });
    const with_ = f.states.length > 1 ? `${f.states.length} states${f.states.every((s) => s.name) ? `: ${f.states.map((s) => s.name).join(", ")}` : ""}` : "one state";
    return {
      ...common,
      series,
      residuals: { x: f.x, y: f.residuals },
      labels,
      caption: `${what}, fitted with ${with_}. Circles are the readings, and the black line is the sum of the coloured lines and the ${GROUND_NAME[w.ground as Ground]} (dashed).${f.pair ? ` Each state has two lines, and its energy is that of ${main}.` : ""} ${f.even ? "The residuals are in units of the noise." : "The residuals are in units of the uncertainty that comes from the number of counts."}`,
    };
  }

  /** Settings from saved work, as far as they are what they should be. */
  const wayFrom = (saved: unknown): Way => {
    const w = taken(usual(), saved);
    const widths = (saved as { widths?: unknown } | null | undefined)?.widths;
    w.widths = typeof widths === "boolean" ? widths : undefined;
    if (!GROUNDS.some(([g]) => g === w.ground)) w.ground = "shirley";
    if (w.shape !== "sum") w.shape = "product";
    if (w.mix !== "fit" && !(Number(w.mix) >= 0 && Number(w.mix) <= 100)) w.mix = "30";
    if (!["pair", "split", "ratio", "one"].includes(w.lines)) w.lines = "pair";
    if (w.n !== undefined && !(Number.isInteger(w.n) && w.n > 0 && w.n <= MOST)) w.n = undefined;
    w.rows = (w.rows as unknown[]).filter((r) => typeof r === "object" && r !== null).slice(0, MOST).map((r) => taken({ name: "", at: "", held: false, tail: false }, r));
    return w;
  };

  return {
    form: build,
    result,
    view,
    dragFits: () => set.drag === "fit",
    dragged(range) {
      own(current()).range = [Number(range[0].toFixed(2)), Number(range[1].toFixed(2))];
      again();
    },
    reset() {
      set = start();
      known.clear();
    },
    state(of) {
      if (!of) return structuredClone(set);
      const t = of[0] as Trace;
      const [w, f] = [wayOf(t), chosen(t)];
      // on other spectra the same number of states is placed anew, unless energies were typed
      return structuredClone({ ...set, trace: t.id, ways: [], way: { ...w, widths: widthsOf(t, w), ...(typeof f !== "string" && !w.rows.length && { n: f.states.length }) } });
    },
    load(saved) {
      set = taken(start(), saved);
      set.way = wayFrom(set.way);
      set.ways = (set.ways as unknown[]).flatMap((q) => {
        const { id, way } = (q ?? {}) as { id?: unknown; way?: unknown };
        return typeof id === "number" ? [{ id, way: wayFrom(way) }] : [];
      });
      if (set.drag !== "zoom") set.drag = "fit";
    },
    swap(next) {
      const was = set;
      set = (next as typeof set | undefined) ?? start();
      return was;
    },
  };
}
