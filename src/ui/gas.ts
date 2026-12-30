import { areaOf, betReport, HEIGHTS, layersOf, modeOf, moleculeOf, poreCurve, poreReport, poresOf, pressureText, RELATIVE, signed, tReport, uptakeAt, uptakeReport, type Given, type Heights } from "../core/adsorbed";
import { amountOf, condenses, gasName, isUsual, THICKNESS, USUAL, type Curve } from "../core/adsorption";
import type { Series } from "../core/figure";
import { italics } from "../core/ink";
import { menuNames } from "../core/names";
import { list as words } from "../core/labels";
import { curveName } from "../core/sweeps";
import type { Trace } from "../core/trace";
import { figure, full, type Report } from "../core/working";
import { choice, copyable, el } from "./dom";
import { taken, type Parts, type ToolPanel, type View } from "./panel";

/* The tools for gas adsorption: the surface area, the micropores, the sizes of wider pores, and how much is taken up at a pressure. */

const dash = "\u2014";
const PM = "\u00b1 is the error of the fit alone.";
const flat = (s: string) => s.replace(/[_^]\{([^{}]*)\}/g, "$1");
// saved work may hold anything
const parse = (v: string): number | undefined => (typeof v !== "string" || v.trim() === "" || !Number.isFinite(Number(v)) ? undefined : Number(v));
const positive = (v: string): number | undefined => (parse(v)! > 0 ? parse(v) : undefined);
const short = (v: number): string => String(Number(v.toPrecision(3)));
const share = (v: number): string => (v < 0.01 ? figure(v, 2) : full(v, 3));
/** "nitrogen at 77 K", as far as the file says. */
const gasOf = (t: Trace, start: string): string => (t.gas?.gas ? `${start}${gasName(t.gas.gas)}${t.gas.temperature ? ` at ${Math.round(t.gas.temperature)} K` : ""}` : "");

/** The two ways of one isotherm. Most have both, and some only one. */
interface Sample {
  name: string;
  /** While the pressure rose, or the only way there is. */
  main: Trace;
  up?: Trace;
  down?: Trace;
}

export interface GasTools {
  bet: ToolPanel;
  micro: ToolPanel;
  pores: ToolPanel;
  uptake: ToolPanel;
}

/** What a file can lack is typed once, and every tool takes it over. `mass` is replaced and never changed, as settings that were stored can hold the same object. */
interface Typed {
  p0: string;
  mass: Record<string, string>;
}
const nothing = (): Typed => ({ p0: "", mass: {} });

export function gasTools(p: Parts): GasTools {
  const { host, form, answer, field, number, pick, say, show, again } = p;

  function samples(): Sample[] {
    const all = new Map<number | string | Trace, Trace[]>();
    for (const t of host.traces()) if (t.kind === "iso") all.set(t.loop ?? t, [...(all.get(t.loop ?? t) ?? []), t]);
    return [...all.values()].map((ways) => {
      const [up, down] = [ways.find((t) => !t.down), ways.find((t) => t.down)];
      return { name: ways.length > 1 ? curveName(ways[0].name) : ways[0].name, main: up ?? down!, up, down };
    });
  }
  const chosen = (id: number | undefined, all: Sample[]): Sample => {
    const t = pick(id, all.map((s) => s.main));
    return all.find((s) => s.main === t)!;
  };
  const plotted = (all: Sample[], one: Sample) => all.filter((s) => s === one || s.up?.visible || s.down?.visible);
  const chooser = (all: Sample[], one: Sample, change: (id: number) => void) => field("Isotherm", choice(menuNames(all.map((s) => s.name)).map((name, i) => [String(all[i].main.id), flat(name)]), String(one.main.id), "Isotherm", (v) => {
    change(Number(v));
    again();
  }));

  /** What another tool was told. */
  function adopt(set: Typed): void {
    for (const o of [bet, micro, pores, up]) {
      if (o === set) continue;
      set.p0 ||= o.p0;
      set.mass = { ...o.mass, ...set.mass };
    }
  }
  const givenFor = (set: Typed, t: Trace, molecule?: string): Given => ({ mass: positive(set.mass[t.id] ?? ""), p0: positive(set.p0), ...(molecule !== undefined && { molecule: positive(molecule) }) });
  const box = (label: string, hint: string, value: string, change: (v: string) => void, placeholder: string) =>
    field(label, number(value, hint, (v) => {
      change(v);
      host.redraw();
    }, placeholder));
  /** Fields for what this file lacks. */
  function lacking(set: Typed, t: Trace): void {
    adopt(set);
    if (t.xUnit === "kPa") form.append(box("Saturation pressure (kPa)", "Saturation pressure of the gas in kPa", set.p0, (v) => (set.p0 = v), "101.325"));
    if (t.yUnit === "cm3") form.append(box("Mass of the sample (g)", "Mass of the dry sample in g", set.mass[t.id] ?? "", (v) => (set.mass = { ...set.mass, [t.id]: v }), "needed"));
  }
  const NONE = "This needs an isotherm: how much gas a solid takes up at each pressure. If you have one, check what it is set to in the list of traces.";
  /** The report of a tool, or what is missing for one. */
  function told(s: Sample, key: string, r: Report | string, traces = [s.main]): boolean {
    if (typeof r === "string") say(r);
    else show(s.name, r, { key, traces });
    return typeof r !== "string";
  }
  const rangeOf = (s: { from: string; to: string }): [number, number] | undefined => {
    const [a, b] = [parse(s.from), parse(s.to)];
    return a === undefined && b === undefined ? undefined : [Math.min(a ?? 0, b ?? Infinity), Math.max(a ?? 0, b ?? Infinity)];
  };
  const dragging = (now: "fit" | "zoom", change: (v: "fit" | "zoom") => void) => field("Dragging on the figure", choice([["fit", "Sets the range of the fit"], ["zoom", "Zooms"]], now, "What dragging does", (v) => {
    change(v as "fit" | "zoom");
    host.redraw();
  }));
  /** Readings of the fit are filled, and the others hollow. */
  function fitted(t: Trace, x: ArrayLike<number>, y: ArrayLike<number>, used: (i: number) => boolean): Series[] {
    const { color } = host.look(t);
    const of = (keep: (i: number) => boolean) => {
      const at = Array.from({ length: x.length }, (_, i) => i).filter((i) => keep(i) && Number.isFinite(x[i]) && Number.isFinite(y[i]));
      return { x: Float64Array.from(at, (i) => x[i]), y: Float64Array.from(at, (i) => y[i]) };
    };
    return [
      { label: "Readings of the fit", color, dash: "", ...of(used), marks: "points", shape: 0 },
      { label: "Other readings", color, dash: "", ...of((i) => !used(i)), marks: "points", shape: 0, hollow: true },
    ].filter((s) => s.x.length > 0) as Series[];
  }
  const inside = (v: number, from: number, to: number) => v >= from * 0.99999 && v <= to * 1.00001;

  /* ---------- surface area ---------- */

  const betStart = () => ({ trace: undefined as number | undefined, from: "", to: "", molecule: "", show: "line" as "line" | "rise" | "none", drag: "fit" as "fit" | "zoom", ...nothing() });
  let bet = betStart();
  const wet = () => samples().filter((s) => s.main.xUnit === "p/p0" || condenses(s.main.gas) !== false);

  const betPanel: ToolPanel = {
    form() {
      const all = wet();
      if (!all.length) return;
      const one = chosen(bet.trace, all);
      const { main: t } = one;
      form.append(chooser(all, one, (id) => (bet.trace = id)));
      lacking(bet, t);
      const usual = moleculeOf(t);
      const now = areaOf(t, givenFor(bet, t, bet.molecule));
      const found = typeof now === "string" ? undefined : now.fit;
      form.append(
        box("Fit from p/p\u2080", "The relative pressure at which the fit begins", bet.from, (v) => (bet.from = v), found ? share(found.from) : "found"),
        box("to p/p\u2080", "The relative pressure at which the fit ends", bet.to, (v) => (bet.to = v), found ? share(found.to) : "found"),
        box("Area of a molecule (nm\u00b2)", "The area that one molecule of the gas covers, in nm\u00b2", bet.molecule, (v) => (bet.molecule = v), usual === undefined ? "needed" : String(usual)),
        field("On the figure", choice([["line", "The BET plot"], ["rise", "The Rouquerol plot"], ["none", "The isotherms"]], bet.show, "What the figure shows", (v) => {
          bet.show = v as typeof bet.show;
          again();
        })),
      );
      if (bet.show !== "none") form.append(dragging(bet.drag, (v) => (bet.drag = v)));
      if (bet.from || bet.to) form.append(el("button", { type: "button", className: "quiet", onclick: () => {
        [bet.from, bet.to] = ["", ""];
        again();
      } }, "Suggest a range"));
    },
    result() {
      const all = wet();
      if (!all.length) return say(NONE);
      const one = chosen(bet.trace, all);
      const [use, range] = [givenFor(bet, one.main, bet.molecule), rangeOf(bet)];
      told(one, `bet ${one.main.id}`, betReport(one.main, use, range));
      const mine = plotted(all, one);
      if (mine.length < 2) return;
      const body = mine.map((s) => {
        const a = areaOf(s.main, givenFor(bet, s.main, bet.molecule), range);
        if (typeof a === "string") return [s.name, dash, dash, dash, dash, dash, dash];
        const { fit: f, pores: v } = a;
        return [s.name, signed(f.area, f.error), figure(f.c, 3), `${share(f.from)}\u2013${share(f.to)}`, v ? full(v.volume, 3) : dash, v ? full((4000 * v.volume) / f.area, 3) : dash, s.main.gas?.bet === undefined ? dash : figure(s.main.gas.bet)];
      });
      answer.append(el("h3", {}, "Every isotherm on the figure"), ...copyable(["Sample", "BET area (m\u00b2/g)", "C", "Range (p/p\u2080)", "Pore volume (cm\u00b3/g)", "4V/A (nm)", "Area in the file (m\u00b2/g)"], body, "bet-all"));
      answer.append(el("p", { className: "small" }, `${range ? "All of them are fitted over the range that you set." : "Each is fitted over the range that suits it by the rules of Rouquerol."} ${PM}`));
    },
    view(): View | null {
      const all = wet();
      if (!all.length || bet.show === "none") return null;
      const { main: t } = chosen(bet.trace, all);
      const a = areaOf(t, givenFor(bet, t, bet.molecule), rangeOf(bet));
      if (typeof a === "string") return null;
      const { fit: f, points: { x, y } } = a;
      const from: [number, number] = [f.from, f.to];
      const near = `${RELATIVE} = ${share(f.from)}\u2013${share(f.to)}`;
      const top = Math.min(0.6, Math.max(1.5 * f.to, 0.02));
      if (bet.show === "rise") {
        const rise = Float64Array.from(x, (v, i) => (v <= 0.6 ? y[i] * (1 - v) : NaN));
        return { series: fitted(t, x, rise, (i) => inside(x[i], f.from, f.to)), yLabel: "n(1 \u2212 p/p_{0}) (cm^{3}(STP) g^{\u22121})", range: from, view: [0, top], ownUnit: true, xLog: true, from: [t], hint: "The fit has to end where this stops rising, or before.", caption: `Rouquerol plot of [sample]${gasOf(t, " for ")}: ${italics("n(1 \u2212 p/p_{0})")} against the relative pressure, where ~{n} is the amount adsorbed. The BET equation was fitted over ${near} (filled symbols).` };
      }
      const line = Float64Array.from(x, (v, i) => (v > 0 && v <= 0.6 && y[i] > 0 ? v / (y[i] * (1 - v)) : NaN));
      const end = Math.min(top, 1.25 * f.to);
      return {
        series: [...fitted(t, x, line, (i) => inside(x[i], f.from, f.to)), { label: "Fit (BET)", color: "#191919", dash: "4 2", x: Float64Array.from([0, end]), y: Float64Array.from([f.line.intercept, f.line.intercept + f.line.slope * end]) }],
        yLabel: "(p/p_{0})/[n(1 \u2212 p/p_{0})] (g cm^{\u22123})",
        range: from,
        view: [0, top],
        ownUnit: true,
        from: [t],
        hint: "Filled symbols are the readings of the fit.",
        caption: `BET plot of [sample]${gasOf(t, " for ")}. The dashed line is a linear fit over ${near} (filled symbols), which gives a BET surface area of ${figure(f.area)} m^{2}/g and ~{C} = ${figure(f.c, 3)}.`,
      };
    },
    dragFits: () => bet.drag === "fit" && bet.show !== "none" && wet().length > 0,
    dragged([a, b]) {
      [bet.from, bet.to] = [short(Math.max(0, a)), short(b)];
      again();
    },
    reset: () => void (bet = betStart()),
    state: (of) => ({ ...bet, ...(of && { trace: of[0].id }) }),
    load: (saved) => void (bet = taken(betStart(), saved)),
    swap(next) {
      const was = bet;
      bet = (next as typeof bet | undefined) ?? betStart();
      return was;
    },
  };

  /* ---------- micropores ---------- */

  const CURVES = (Object.keys(THICKNESS) as Curve[]).map((k): [Curve, string] => [k, THICKNESS[k].name]);
  const isCurve = (v: string): v is Curve => Object.hasOwn(THICKNESS, v);
  const microStart = () => ({ trace: undefined as number | undefined, by: "harkins" as Curve, from: "", to: "", drag: "fit" as "fit" | "zoom", ...nothing() });
  let micro = microStart();
  const usual = () => wet().filter((s) => s.main.gas?.gas === undefined || isUsual(s.main.gas));
  const ONLY = "This needs an isotherm of nitrogen at 77 K. The thickness of the layer and the sizes of pores are only calculated for that here.";
  const curveField = (now: Curve, change: (v: Curve) => void) => field("Thickness curve (t)", choice(CURVES, now, "Thickness curve: the equation for the layer on the walls", (v) => {
    change(v as Curve);
    again();
  }));

  const microPanel: ToolPanel = {
    form() {
      const all = usual();
      if (!all.length) return;
      const one = chosen(micro.trace, all);
      form.append(chooser(all, one, (id) => (micro.trace = id)));
      lacking(micro, one.main);
      form.append(
        curveField(micro.by, (v) => (micro.by = v)),
        box("Fit from (nm)", "The thickness at which the fit begins, in nm", micro.from, (v) => (micro.from = v), String(USUAL[micro.by][0])),
        box("to (nm)", "The thickness at which the fit ends, in nm", micro.to, (v) => (micro.to = v), String(USUAL[micro.by][1])),
        dragging(micro.drag, (v) => (micro.drag = v)),
      );
    },
    result() {
      const all = usual();
      if (!all.length) return say(samples().length ? ONLY : NONE);
      const one = chosen(micro.trace, all);
      const { by } = micro;
      const range = microRange();
      told(one, `micro ${one.main.id}`, tReport(one.main, by, givenFor(micro, one.main), range));
      const mine = plotted(all, one);
      if (mine.length < 2) return;
      const body = mine.map((s) => {
        const use = givenFor(micro, s.main);
        const [f, a] = [layersOf(s.main, by, use, range), areaOf(s.main, use)];
        const area = typeof a === "string" ? dash : signed(a.fit.area, a.fit.error);
        if (typeof f === "string") return [s.name, dash, dash, area, dash, dash];
        return [s.name, f.micro > 2 * f.microError ? signed(f.micro, f.microError) : "none", signed(f.external, f.externalError), area, s.main.gas?.micro === undefined ? dash : full(s.main.gas.micro, 3), s.main.gas?.external === undefined ? dash : figure(s.main.gas.external)];
      });
      // what the instrument found, where any of the files says it
      const head = ["Sample", "Micropores (cm\u00b3/g)", "External area (m\u00b2/g)", "BET area (m\u00b2/g)", "Micropores in the file (cm\u00b3/g)", "External area in the file (m\u00b2/g)"];
      const said = head.map((_, i) => i < 4 || body.some((row) => row[i] !== dash));
      answer.append(el("h3", {}, "Every isotherm on the figure"), ...copyable(head.filter((_, i) => said[i]), body.map((row) => row.filter((_, i) => said[i])), "micro-all"), el("p", { className: "small" }, PM));
    },
    view(): View | null {
      const all = usual();
      if (!all.length) return null;
      const { main: t } = chosen(micro.trace, all);
      const f = layersOf(t, micro.by, givenFor(micro, t), microRange());
      if (typeof f === "string") return null;
      const top = Math.min(f.x[f.x.length - 1], Math.max(0.8, 1.5 * f.to));
      const end = Math.min(top, 1.3 * f.to);
      return {
        series: [...fitted(t, f.x, f.y, (i) => inside(f.x[i], f.from, f.to)), { label: "Fit", color: "#191919", dash: "4 2", x: Float64Array.from([0, end]), y: Float64Array.from([f.line.intercept, f.line.intercept + f.line.slope * end]) }],
        xLabel: "Thickness of the layer t (nm)",
        yLabel: "Quantity adsorbed (cm^{3}(STP) g^{\u22121})",
        range: [f.from, f.to],
        view: [0, top],
        ownUnit: true,
        from: [t],
        hint: "Filled symbols are the readings of the fit. It belongs where the points lie on a line.",
        caption: `~{t}-plot of [sample]${gasOf(t, " for ")} with the thickness equation of ${THICKNESS[micro.by].name}. The dashed line is a linear fit over ~{t} = ${full(f.from, 2)}\u2013${full(f.to, 2)} nm (filled symbols)${f.micro > 2 * f.microError ? `, which gives a micropore volume of ${full(f.micro, 3)} cm^{3}/g and an external surface area of ${figure(f.external)} m^{2}/g` : `, which gives an external surface area of ${figure(f.external)} m^{2}/g and no micropore volume`}.`,
      };
    },
    dragFits: () => micro.drag === "fit" && usual().length > 0,
    dragged([a, b]) {
      [micro.from, micro.to] = [short(Math.max(0, a)), short(b)];
      again();
    },
    reset: () => void (micro = microStart()),
    state: (of) => ({ ...micro, ...(of && { trace: of[0].id }) }),
    load(saved) {
      micro = taken(microStart(), saved);
      if (!isCurve(micro.by)) micro.by = "harkins";
    },
    swap(next) {
      const was = micro;
      micro = (next as typeof micro | undefined) ?? { ...microStart(), by: was.by };
      return was;
    },
  };
  function microRange(): [number, number] {
    const [a, b] = [parse(micro.from) ?? USUAL[micro.by][0], parse(micro.to) ?? USUAL[micro.by][1]];
    return [Math.min(a, b), Math.max(a, b)];
  }

  /* ---------- pore sizes ---------- */

  const poresStart = () => ({ trace: undefined as number | undefined, branch: "" as "" | "up" | "down", by: "harkins" as Curve, as: "log" as Heights, ...nothing() });
  let pores = poresStart();
  /** The desorption branch is what most reports give, but its peak near 3.8 nm often isn't real, so the other one is the first choice. */
  const branchOf = (s: Sample): Trace => (pores.branch === "down" ? (s.down ?? s.main) : s.main);
  const curves = (all: Sample[], one: Sample) => plotted(all, one).flatMap((s) => {
    const t = branchOf(s);
    const f = poresOf(t, pores.by, givenFor(pores, s.main));
    return typeof f === "string" ? [] : [{ s, t, f }];
  });

  const poresPanel: ToolPanel = {
    form() {
      const all = usual();
      if (!all.length) return;
      const one = chosen(pores.trace, all);
      form.append(chooser(all, one, (id) => (pores.trace = id)));
      lacking(pores, one.main);
      if (all.some((s) => s.up && s.down)) form.append(field("Branch", choice([["up", "Adsorption"], ["down", "Desorption"]], pores.branch || "up", "Branch of the isotherm", (v) => {
        pores.branch = v as typeof pores.branch;
        again();
      })));
      form.append(
        field("Draw", choice([["log", "dV/dlog D"], ["width", "dV/dD"], ["sum", "Cumulative volume"]], pores.as, "What is drawn against the diameter", (v) => {
          pores.as = v as Heights;
          again();
        })),
        curveField(pores.by, (v) => (pores.by = v)),
      );
    },
    result() {
      const all = usual();
      if (!all.length) return say(samples().length ? ONLY : NONE);
      const one = chosen(pores.trace, all);
      const [t, use, { by, as }] = [branchOf(one), givenFor(pores, one.main), pores];
      told(one, `pores ${t.id}`, poreReport(t, by, as, use), [t]);
      const mine = curves(all, one);
      if (mine.length < 2) return;
      const body = mine.map(({ s, t: o, f }) => [s.name, o.down ? "desorption" : "adsorption", full(modeOf(f, as), 3), full(f.volume, 3), figure(f.area), full((4000 * f.volume) / f.area, 3)]);
      answer.append(el("h3", {}, "Every isotherm on the figure"), ...copyable(["Sample", "Branch", "Modal pore diameter (nm)", "Pore volume (cm\u00b3/g)", "Pore surface area (m\u00b2/g)", "4V/A (nm)"], body, "pores-all"));
    },
    view(): View | null {
      const all = usual();
      if (!all.length) return null;
      const mine = curves(all, chosen(pores.trace, all));
      if (!mine.length) return null;
      const { as, by } = pores;
      const branches = new Set(mine.map(({ t }) => (t.down ? "desorption" : "adsorption")));
      return {
        series: mine.map(({ s, t, f }): Series => ({ label: s.name, ...host.look(s.main), ...poreCurve(f, as), marks: "both", shape: s.main.style?.shape ?? plotted(all, s).indexOf(s), hollow: t.down ? !s.main.style?.hollow : s.main.style?.hollow })),
        xLabel: "Pore diameter (nm)",
        yLabel: HEIGHTS[as].label,
        ownUnit: true,
        xLog: true,
        scale: as,
        view: [Math.min(...mine.map(({ f }) => f.pores[f.pores.length - 1].from)), Math.min(200, Math.max(...mine.map(({ f }) => f.pores[0].to)))],
        from: mine.map(({ t }) => t),
        caption: `Pore size distribution${mine.length > 1 ? "s" : ""} of [sample] from the ${words([...branches])} branch${branches.size > 1 ? "es" : ""}${gasOf(mine[0].t, " of isotherms of ")} by the method of Barrett, Joyner and Halenda (BJH), as ${HEIGHTS[as].written} against the pore diameter. The thickness equation is that of ${THICKNESS[by].name}.`,
      };
    },
    dragFits: () => false,
    dragged() {},
    reset: () => void (pores = poresStart()),
    state: (of) => ({ ...pores, ...(of && { trace: samples().find((s) => s.up === of[0] || s.down === of[0])?.main.id ?? of[0].id }) }),
    load(saved) {
      pores = taken(poresStart(), saved);
      if (!isCurve(pores.by)) pores.by = "harkins";
      if (!Object.hasOwn(HEIGHTS, pores.as)) pores.as = "log";
    },
    swap(next) {
      const was = pores;
      const { trace: _t, p0: _p, mass: _m, ...same } = was;
      pores = (next as typeof pores | undefined) ?? { ...poresStart(), ...same };
      return was;
    },
  };

  /* ---------- uptake ---------- */

  const upStart = () => ({ trace: undefined as number | undefined, at: "", ...nothing() });
  let up = upStart();
  /** Amounts for each gram, where the mass was typed. */
  const perGram = (t: Trace, set: Typed): Trace => {
    const mass = positive(set.mass[t.id] ?? "");
    return t.yUnit === "cm3" && mass ? { ...t, y: t.y.map((v) => v / mass), yUnit: "cm3/g" } : t;
  };

  const uptakePanel: ToolPanel = {
    form() {
      const all = samples();
      if (!all.length) return;
      const one = chosen(up.trace, all);
      const { main: t } = one;
      form.append(chooser(all, one, (id) => (up.trace = id)));
      adopt(up);
      if (t.yUnit === "cm3") form.append(box("Mass of the sample (g)", "Mass of the dry sample in g", up.mass[t.id] ?? "", (v) => (up.mass = { ...up.mass, [t.id]: v }), "not in the file"));
      form.append(box(t.xUnit === "p/p0" ? "At p/p\u2080" : "At (kPa)", "The pressure at which the amount is read", up.at, (v) => (up.at = v), t.x.length ? short(t.x[t.x.length - 1]) : ""));
    },
    result() {
      const all = samples();
      if (!all.length) return say(NONE);
      const one = chosen(up.trace, all);
      const at = parse(up.at);
      const t = perGram(one.main, up);
      told(one, `uptake ${one.main.id} ${at ?? ""}`, uptakeReport(t, at));
      const mine = plotted(all, one);
      const body = mine.flatMap((s) => [s.up, s.down].flatMap((way) => {
        if (!way) return [];
        const v = uptakeAt(perGram(way, { p0: "", mass: { [way.id]: up.mass[s.main.id] ?? "" } }), at);
        const mg = amountOf("mg/g", way.gas?.gas);
        return [[s.name, way.down ? "desorption" : "adsorption", v ? flat(pressureText(way, v.at)) : dash, v ? full(v.amount * amountOf("mmol/g", undefined)!, 3) : dash, v ? full(v.amount, 4) : dash, v && mg ? full(v.amount * mg, 3) : dash]];
      }));
      if (body.length < 2) return;
      answer.append(el("h3", {}, "Every isotherm on the figure"), ...copyable(["Sample", "Branch", "At", "Uptake (mmol/g)", "cm\u00b3(STP)/g", "mg/g"], body, "uptake-all"));
    },
    view: () => null,
    dragFits: () => false,
    dragged() {},
    reset: () => void (up = upStart()),
    state: (of) => ({ ...up, ...(of && { trace: of[0].id }) }),
    load: (saved) => void (up = taken(upStart(), saved)),
    swap(next) {
      const was = up;
      up = (next as typeof up | undefined) ?? upStart();
      return was;
    },
  };

  return { bet: betPanel, micro: microPanel, pores: poresPanel, uptake: uptakePanel };
}
