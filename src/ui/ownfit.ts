import type { Series } from "../core/figure";
import { symbol } from "../core/expression";
import { fitTyped, formulaText, ownReport, typedFrom, understand, unitsFor, untyped, valuesText, type Owned, type Told, type Understood, type Unsure } from "../core/owned";
import { canCount, canFit, partOf, readable, usualWeigh, type Part, type Readable } from "../core/ownreadings";
import type { Trace } from "../core/trace";
import type { XUnit } from "../core/types";
import { convertX, family, isWide } from "../core/units";
import { pm } from "../core/valued";
import { figure } from "../core/working";
import { choice, copyable, el } from "./dom";
import { formulaBox } from "./ownbox";
import { taken, type Parts, type ToolPanel, type View } from "./panel";

/** A formula that the user typed, fitted to a trace. */
export function formulaTool(p: Parts): ToolPanel {
  const { host, form, answer, field, check, pick, options, say, show, refresh, again } = p;
  const start = () => ({
    ...untyped(),
    trace: undefined as number | undefined,
    range: undefined as [number, number] | undefined,
    /** The unit of the horizontal axis that all of this is in. */
    unit: "" as XUnit | "",
    /** Whether the time is counted from the start of the range. Empty for what is usual. */
    count: "" as "" | "yes" | "no",
    drag: "fit" as "fit" | "zoom",
    /** Show every plotted trace in one table. */
    all: false,
  });
  type Settings = ReturnType<typeof start>;
  let set = start();
  const known = new Map<string, { y: Float64Array; fit: Owned | string }>();

  const list = () => host.traces().filter(canFit);
  const current = () => pick(set.trace, list());
  /** On the page the figure sets the unit, and away from it the settings do. */
  const unitNow = (s: Settings): XUnit => (p.strict && s.unit ? s.unit : host.unit());
  function rangeNow(s: Settings): [number, number] | undefined {
    const u = unitNow(s);
    if (!s.range || !s.unit || s.unit === u) return s.range;
    // it was chosen for traces of another kind
    if (family(s.unit) !== family(u)) return undefined;
    return s.range.map((v) => convertX(v, s.unit as XUnit, u)).sort((a, b) => a - b) as [number, number];
  }
  const counts = (t: Trace, s: Settings) => canCount(t) && (s.count ? s.count === "yes" : t.kind === "decay");

  interface Solved {
    t: Trace;
    r: Readable;
    part: Part | string;
    understood: Understood | Unsure;
    fit?: Owned | string;
  }
  /** Fitting takes a moment, so answers are kept until something they depend on changes. */
  function solve(t: Trace, s = set): Solved {
    const unit = unitNow(s);
    const r = readable(t, unit);
    const part = partOf(t, r, rangeNow(s), counts(t, s));
    const understood = understand(s, typeof part === "string" ? r.xSide : part.xSide);
    if (typeof part === "string" || "problem" in understood) return { t, r, part, understood };
    const mine = <V>(of: Record<string, V>) => Object.fromEntries(understood.names.flatMap((n) => (n in of ? [[n, of[n]]] : [])));
    const key = JSON.stringify([t.id, t.kind, t.xUnit, t.yUnit, t.prep, unit, s.formula, understood.variable, mine(s.start), s.held, s.near, s.weigh, part.range, part.zero]);
    let had = known.get(key);
    if (had?.y !== t.y) {
      if (known.size > 100) known.clear();
      known.set(key, (had = { y: t.y, fit: fitTyped(s, understood, part.x, part.y, !r.apart, usualWeigh(t)) }));
    }
    return { t, r, part, understood, fit: had!.fit };
  }

  const told = (q: Solved, s: Settings): Told => {
    const part = q.part as Part;
    return { x: part.xSide, y: q.r.ySide, units: unitsFor(q.understood as Understood, s.units, part.xSide, q.r.ySide), weigh: s.weigh || usualWeigh(q.t), of: q.r.apart ? "points" : "readings", before: part.before };
  };

  const box = formulaBox(p, {
    now: () => set,
    usual: () => (list().length ? usualWeigh(current()) : "even"),
    changed() {
      refresh();
      host.redraw();
    },
  });

  function build(): void {
    if (!list().length) return;
    const t = current();
    const q = solve(t);
    const range = typeof q.part === "string" ? rangeNow(set) : q.part.range;
    const u = q.r.xSide.unit.replace(/\^\{([^{}]*)\}/g, "^$1");
    const units = u ? ` (${u})` : "";
    const end = (i: 0 | 1, label: string) => {
      const b = el("input", { type: "number", step: "any", value: range ? String(Number(range[i].toPrecision(5))) : "" });
      b.setAttribute("aria-label", label);
      b.onchange = () => {
        const now: [number, number] = [...(range ?? [0, 0])];
        now[i] = Number(b.value);
        if (now[1] > now[0]) Object.assign(set, { range: now, unit: host.unit() });
        again();
      };
      return b;
    };
    const [law, weigh, wide, ...rest] = box.build();
    form.append(
      field("Trace", choice(options(list()), String(t.id), "Trace to fit", (v) => {
        set.trace = Number(v);
        set.range = undefined;
        again();
      })),
      law, weigh, wide, ...rest,
      field(`Fit from${units}`, end(0, "Fit from")),
      field(`to${units}`, end(1, "Fit to")),
      field("Dragging on the plot", choice([["fit", "Sets the range to fit"], ["zoom", "Zooms"]], set.drag, "What dragging does", (v) => {
        set.drag = v as "fit" | "zoom";
        host.redraw();
      })),
    );
    if (canCount(t)) {
      form.append(check("Count the time from the start of the range", counts(t, set), (on) => {
        set.count = on ? "yes" : "no";
        again();
      }));
    }
    if (set.range) form.append(el("button", { type: "button", className: "quiet", onclick: () => ((set.range = undefined), again()) }, t.kind === "decay" ? "Suggest a range" : "Fit all of it"));
  }

  function result(): void {
    if (!list().length) return say("There is nothing here that a formula can be fitted to.");
    const t = current();
    const q = solve(t);
    const { understood: u, fit, part } = q;
    box.follow({ understood: u, x: typeof part === "string" ? q.r.xSide : part.xSide, y: q.r.ySide, ...(fit && typeof fit !== "string" && { fit }) });
    if (typeof part === "string") return say(part);
    if ("problem" in u) {
      // on the page it stands under the box
      if (p.strict) say(u.problem);
      return;
    }
    if (typeof fit === "string") return say(fit);
    // the settings of this moment, with the readings of the moment it is written
    const frozen: Settings = { ...structuredClone(set), unit: unitNow(set) };
    const write = () => {
      const n = solve(t, frozen);
      return !n.fit || typeof n.fit === "string" ? null : ownReport(n.fit, told(n, frozen));
    };
    show(`${t.name}, ${formulaText(u)}`, ownReport(fit!, told(q, set)), { key: `formula ${t.id}`, traces: [t], again: write });
    series(q, fit!);
  }

  /** Every plotted trace fitted the same way, for comparing samples. */
  function series(q: Solved, now: Owned): void {
    const others = list().filter((t) => t.visible && t.kind === q.t.kind && family(t.xUnit) === family(q.t.xUnit));
    if (others.length < 2) return;
    if (!set.all) {
      answer.append(el("button", { type: "button", id: "fit-all", onclick: () => ((set.all = true), again()) }, `Fit all ${others.length} plotted traces this way`));
      return;
    }
    const units = told(q, set).units;
    const head = ["Sample", ...now.fit.names.map((n) => `${symbol(n)}${units[n] ? `, ${units[n]}` : ""}`), "R^{2}"];
    const rows = others.map((t) => {
      const r = t === q.t ? now : solve(t, { ...set, near: now.fit.values }).fit;
      if (!r || typeof r === "string") return [t.name, ...head.slice(1).map(() => "\u2014")];
      return [t.name, ...r.fit.names.map((n) => pm(r.fit.found[n].value, r.fit.found[n].error)), figure(r.fit.r2 < 1 ? Math.min(r.fit.r2, 0.99999) : 1, 4)];
    });
    answer.append(el("h3", {}, "All plotted traces"), ...copyable(head, rows, "all-formula"));
    say(`Each was fitted with the same formula, ${set.range ? "over the same range" : q.t.kind === "decay" ? "over the range suggested for it" : "over all of its readings"}.`);
  }

  function view(): View | null {
    if (!list().length) return null;
    const t = current();
    const q = solve(t);
    const { r, part, fit } = q;
    const marks = r.apart ? ("points" as const) : undefined;
    const series: Series[] = [{ label: t.name, ...host.look(t), x: r.x, y: r.y, marks }];
    const hint = set.drag === "fit" ? "Drag across the part to fit. Double-click to see everything." : undefined;
    const common = { xLabel: r.xLabel, yLabel: r.yLabel, xLog: true, high: !["absorption", "emission", "excitation", "decay"].includes(t.kind), hint, from: [t] };
    const ranged = typeof part !== "string" && (set.range !== undefined || t.kind === "decay") ? part.range : null;
    if (!fit || typeof fit === "string" || typeof part === "string") return { ...common, series, range: ranged, caption: `${r.what}.` };
    const f = fit.fit;
    const n = f.x.length;
    const back = (x: Float64Array) => (part.zero ? x.map((v) => v + part.zero) : x);
    // between a few points the curve has to be worked out
    const [lo, hi] = [f.x[0], f.x[n - 1]];
    const wide = isWide(unitNow(set)) && lo > 0;
    const xs = n < 400 ? Float64Array.from({ length: 501 }, (_, i) => (wide ? lo * (hi / lo) ** (i / 500) : lo + ((hi - lo) * i) / 500)) : f.x;
    series.push({ label: "Fit", color: "#191919", dash: "", x: back(xs), y: n < 400 ? f.at(xs) : f.fit });
    const { units } = told(q, set);
    const values = valuesText(fit, units);
    return {
      ...common,
      series,
      range: ranged,
      residuals: { x: back(f.x), y: f.residuals, sticks: r.apart },
      caption: `${r.what}, fitted with ${formulaText(fit)}${values && `, where ${values}`}${values.endsWith(".") ? "" : "."} The strip below shows the residuals in standard deviations.`,
    };
  }

  return {
    form: build,
    result,
    view,
    dragFits: () => set.drag === "fit",
    dragged(range) {
      Object.assign(set, { range, unit: host.unit() });
      again();
    },
    reset() {
      set = start();
      known.clear();
    },
    state(of) {
      const now: Settings = { ...set, range: rangeNow(set), unit: list().length ? unitNow(set) : set.unit };
      if (!of) return now;
      const { fit } = solve(of[0]);
      return { ...now, trace: of[0].id, ...(fit && typeof fit !== "string" && { near: fit.fit.values }) };
    },
    load(saved) {
      set = typedFrom(taken(start(), saved));
    },
    swap(next) {
      const was = set;
      set = (next as Settings | undefined) ?? start();
      return was;
    },
  };
}
