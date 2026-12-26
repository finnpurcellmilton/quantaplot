import { circuitDrawing } from "../core/circuitdraw";
import type { Series } from "../core/figure";
import { compareCircuits, DIFFUSIONS, fitCircuit, hasCable, isSound, LAYOUTS, partsOf, sameCircuit, unseenSeries, type Circuit, type CircuitFit, type Compared, type Diffusion, type Impedance, type Layout, type Part, type Weights } from "../core/impedance";
import { capacitance, checkReport, circuitReport, circuitText, DIFFUSE, hertz, isLoose, judge, noiseOf, ohmOf, percent, readings, signOf, verdict, type Cell, type Range } from "../core/impeded";
import { kramersKronig } from "../core/kramers";
import type { Trace } from "../core/trace";
import type { Report } from "../core/working";
import { choice, copyable, el, rich, table } from "./dom";
import type { FittedSpectrum } from "./impedances";
import { taken, type Parts, type ToolPanel, type View } from "./panel";

/* The tools for impedance spectra: whether the readings can be trusted, and which circuit behaves as the cell does. */

const dash = "\u2014";
const flat = (s: string) => s.replace(/[_^]\{([^{}]*)\}/g, "$1");
const parse = (v: string): number | undefined => (typeof v !== "string" || v.trim() === "" || !Number.isFinite(Number(v)) ? undefined : Number(v));
const positive = (v: string): number | undefined => (parse(v)! > 0 ? parse(v) : undefined);
const short = (v: number): string => String(Number(v.toPrecision(3)));
const plain = (v: number): string => (Number.isFinite(v) ? String(Number(v.toPrecision(4))) : dash);

const NONE = "This needs an impedance spectrum with the frequency of every reading. If the columns of a file weren\u2019t recognised, name them in the file, for example \u201cFrequency (Hz)\u201d, \u201cZ\u2032 (\u03a9)\u201d and \u201c\u2212Z\u2033 (\u03a9)\u201d.";

const LAYOUT_NAME: Record<Layout, string> = { line: "A resistance, then a capacitor or diffusion", one: "One arc", two: "Two arcs, one after the other", coat: "Two arcs, one inside the other, as for a coating" };
const DIFFUSION_NAME: Record<Diffusion, string> = { none: "None", deep: `Into a deep liquid (${DIFFUSE.deep})`, open: "Through a layer, out at the far side (Ws)", closed: "Into a layer with a wall at the far side (Wo)" };

export interface ImpedanceTools {
  check: ToolPanel;
  circuit: ToolPanel & {
    /** The fits for every spectrum on the figure, with the readings that they were made with. */
    fits(): FittedSpectrum[];
    part(): [number, number] | undefined;
    /** Leave a reading out of the fit, or take it back. */
    pointed(t: Trace, f: number): void;
  };
}

export function impedanceTools(p: Parts): ImpedanceTools {
  const { host, form, answer, field, pick, options, say, show, again } = p;

  const spectra = () => host.traces().filter((t) => t.kind === "eis" && t.hertz !== undefined);
  const plotted = (t: Trace) => spectra().filter((o) => o === t || o.visible);
  const chooser = (all: Trace[], one: Trace, change: (id: number) => void) => field("Spectrum", choice(options(all), String(one.id), "Spectrum", (v) => {
    change(Number(v));
    again();
  }));
  /** A box that waits until a number is complete, since every change of it takes a fit. */
  const box = (label: string, said: string, value: string, change: (v: string) => void, placeholder: string) => {
    const b = el("input", { type: "number", step: "any", min: "0", value, placeholder });
    b.setAttribute("aria-label", said);
    b.onchange = () => {
      change(b.value);
      again();
    };
    return field(label, b);
  };
  const rangeOf = (s: { from: string; to: string }): Range => {
    const [a, b] = [positive(s.from), positive(s.to)];
    return a !== undefined && b !== undefined && a > b ? { from: b, to: a } : { ...(a !== undefined && { from: a }), ...(b !== undefined && { to: b }) };
  };
  const ends = (t: Trace): [string, string] => {
    const z = readings(t);
    return z?.f.length ? [short(z.f[z.f.length - 1]), short(z.f[0])] : ["", ""];
  };
  const bounds = (s: { from: string; to: string }, t: Trace, what: string): HTMLElement[] => {
    const [lo, hi] = ends(t);
    return [box(`${what} from (Hz)`, `${what} from this frequency, in Hz`, s.from, (v) => (s.from = v), lo), box("to (Hz)", `${what} up to this frequency, in Hz`, s.to, (v) => (s.to = v), hi)];
  };
  const dragging = (now: "fit" | "zoom", what: string, change: (v: "fit" | "zoom") => void) => field("Dragging on the plot", choice([["fit", what], ["zoom", "Zooms"]], now, "What dragging does", (v) => {
    change(v as "fit" | "zoom");
    host.redraw();
  }));
  function told(t: Trace, key: string, make: () => Report | string): void {
    const r = make();
    if (typeof r === "string") return say(r);
    show(t.name, r, { key, traces: [t], again: () => {
      const v = make();
      return typeof v === "string" ? null : v;
    } });
  }

  /** Differences in % of the impedance, against the frequency. */
  function apart(t: Trace, z: Impedance, off: { re: Float64Array; im: Float64Array }, limit?: number): Series[] {
    const { color } = host.look(t);
    const up = (v: Float64Array) => v.slice().reverse();
    const x = up(z.f);
    const level = (y: number, dash: string): Series => ({ label: y ? `${y > 0 ? "+" : "\u2212"}${Math.abs(y)}%` : "Zero", color: "#8a8f98", dash, x: Float64Array.of(x[0], x[x.length - 1]), y: Float64Array.of(y, y), unnamed: true, width: 0.6 });
    return [
      level(0, ""),
      ...(limit ? [level(limit, "3 2"), level(-limit, "3 2")] : []),
      { label: "Real part", color, dash: "", x, y: up(off.re.map((v) => 100 * v)), marks: "both", shape: 0 },
      { label: "Imaginary part", color, dash: "3 2", x, y: up(off.im.map((v) => 100 * v)), marks: "both", shape: 0, hollow: true },
    ];
  }
  const partOf = (r: Range, t: Trace): [number, number] | undefined => {
    if (r.from === undefined && r.to === undefined) return undefined;
    const z = readings(t);
    return z?.f.length ? [r.from ?? z.f[z.f.length - 1], r.to ?? z.f[0]] : undefined;
  };
  const everyone = (id: string, head: string[], body: string[][]) => answer.append(el("h3", {}, "Every spectrum on the figure"), ...copyable(head, body, id));

  /* ---------- can the readings be trusted? ---------- */

  const checkStart = () => ({ trace: undefined as number | undefined, limit: "1", from: "", to: "", show: "off" as "off" | "none", drag: "zoom" as "fit" | "zoom" });
  let test = checkStart();
  const limitNow = () => (positive(test.limit) ?? 1) / 100;

  const check: ToolPanel = {
    form() {
      const all = spectra();
      if (!all.length) return;
      const t = pick(test.trace, all);
      form.append(
        chooser(all, t, (id) => (test.trace = id)),
        box("Readings may be off by (%)", "How far a reading may be off, in percent of the impedance", test.limit, (v) => (test.limit = v), "1"),
        ...bounds(test, t, "Check"),
        field("On the figure", choice([["off", "The differences"], ["none", "The spectra"]], test.show, "What the figure shows", (v) => {
          test.show = v as typeof test.show;
          again();
        })),
      );
      if (test.show === "off") form.append(dragging(test.drag, "Sets the range to check", (v) => (test.drag = v)));
      if (test.from || test.to) form.append(el("button", { type: "button", className: "quiet", onclick: () => {
        [test.from, test.to] = ["", ""];
        again();
      } }, "Check all readings"));
    },
    result() {
      const all = spectra();
      if (!all.length) return say(NONE);
      const t = pick(test.trace, all);
      const [range, limit] = [rangeOf(test), limitNow()];
      told(t, `kk ${t.id}`, () => {
        const z = readings(t, range);
        return z ? checkReport(t, z, limit) : NONE;
      });
      const mine = plotted(t);
      if (mine.length < 2) return;
      everyone("kk-all", ["Spectrum", "Check", "Typical difference (%)", "Largest difference (%)", "Readings that are off", "Range that passes (Hz)"], mine.map((o) => {
        const z = readings(o, range);
        const v = z && verdict(z, limit);
        if (!v) return [o.name, dash, dash, dash, dash, dash];
        const passed = { good: "passed", single: "but for single readings", noisy: "noisy", bent: "not passed" }[v.kind];
        return [o.name, passed, plain(100 * v.check.miss), plain(100 * v.check.most), String(v.off.length), v.kind === "bent" ? (v.sound ? `${short(v.sound[0])}\u2013${short(v.sound[1])}` : "none") : `${short(z.f[z.f.length - 1])}\u2013${short(z.f[0])}`];
      }));
    },
    view(): View | null {
      const all = spectra();
      if (!all.length || test.show === "none") return null;
      const t = pick(test.trace, all);
      const z = readings(t, rangeOf(test));
      const c = z && kramersKronig(z);
      if (!c) return null;
      const limit = 100 * limitNow();
      return {
        series: apart(t, z, c, limit),
        yLabel: "Difference (% of |Z|)",
        ownUnit: true,
        xLog: true,
        yLog: false,
        range: partOf(rangeOf(test), t),
        from: [t],
        hint: "Differences that go in waves and leave the dashed lines come from a cell that changed, or from the instrument.",
        title: `Differences between the impedance of ${flat(t.name)} and the Kramers\u2013Kronig relations`,
        caption: `Kramers\u2013Kronig check of the impedance of [sample]: the difference between the readings and a row of resistors with parallel capacitors, which obeys the relations, as a share of |Z|. The dashed lines are at \u00b1${short(limit)}%.`,
      };
    },
    dragFits: () => test.drag === "fit" && test.show === "off" && spectra().length > 0,
    dragged([a, b]) {
      [test.from, test.to] = [short(a), short(b)];
      again();
    },
    reset: () => void (test = checkStart()),
    state: (of) => ({ ...test, ...(of && { trace: of[0].id }) }),
    load(saved) {
      test = taken(checkStart(), saved);
    },
    swap(next) {
      const was = test;
      test = (next as typeof test | undefined) ?? { ...checkStart(), limit: was.limit };
      return was;
    },
  };

  /* ---------- circuits ---------- */

  const circuitStart = () => ({
    trace: undefined as number | undefined,
    /** Empty for the one that is suggested. */
    layout: "" as "" | Layout,
    cpe: true,
    diffusion: "none" as Diffusion,
    cable: "" as "" | "yes" | "no",
    weights: "size" as Weights,
    from: "",
    to: "",
    /** Frequencies of readings that are left out, by the number of the trace. */
    skip: {} as Record<string, number[]>,
    show: "fit" as "fit" | "off",
    drag: "zoom" as "fit" | "zoom",
    concentration: "",
    electrons: "1",
    area: "",
    thickness: "",
  });
  let set = circuitStart();

  const usedOf = (t: Trace): Impedance | null => readings(t, { ...rangeOf(set), ...(set.skip[t.id]?.length && { skip: set.skip[t.id] }) });
  const cableFor = (z: Impedance): boolean => (set.cable ? set.cable === "yes" : hasCable(z));
  const compared = (z: Impedance): Compared | null => compareCircuits(z, noiseOf(z), set.weights, cableFor(z));
  /** The circuit for all spectra: the one that the user chose, or that suits the spectrum at hand. */
  function circuitNow(z: Impedance): Circuit | null {
    if (set.layout) return { layout: set.layout, cpe: set.cpe, diffusion: set.diffusion, cable: cableFor(z) };
    return compared(z)?.best.circuit ?? null;
  }
  function use(c: Circuit): void {
    [set.layout, set.cpe, set.diffusion] = [c.layout, c.cpe, c.diffusion];
    again();
  }
  const chosen = () => {
    const all = spectra();
    if (!all.length) return null;
    const t = pick(set.trace, all);
    const z = usedOf(t);
    const c = z && circuitNow(z);
    return { all, t, z, c, fit: z && c ? fitCircuit(z, c, set.weights) : null };
  };
  const areaIn = (t: Trace) => positive((t.recorded?.area ?? "").replace(/[^\d.eE+-].*$/s, ""));
  const cellFor = (t: Trace): Cell => ({ concentration: positive(set.concentration), electrons: positive(set.electrons) ?? 1, area: positive(set.area) ?? areaIn(t), thickness: positive(set.thickness) });

  const circuit: ImpedanceTools["circuit"] = {
    form() {
      const now = chosen();
      if (!now) return;
      const { all, t, z, c, fit } = now;
      form.append(chooser(all, t, (id) => (set.trace = id)));
      if (z && c) {
        const change = (to: Partial<Circuit>) => use({ ...c, ...to });
        form.append(
          field("Circuit", choice(LAYOUTS.map((l) => [l, LAYOUT_NAME[l]]), c.layout, "How the parts of the circuit are connected", (v) => change({ layout: v as Layout }))),
          field("Diffusion", choice(DIFFUSIONS.map((d) => [d, DIFFUSION_NAME[d]]), c.diffusion, "Diffusion in the circuit", (v) => change({ diffusion: v as Diffusion }))),
          field("Capacitors", choice([["cpe", "Constant phase elements, for uneven surfaces"], ["ideal", "Ideal capacitors"]], c.cpe ? "cpe" : "ideal", "What stands for the capacitors", (v) => change({ cpe: v === "cpe" }))),
          field("Inductance of the cables", choice([["yes", "Fitted"], ["no", "Left out"]], c.cable ? "yes" : "no", "Whether the inductance of the cables is fitted", (v) => {
            set.cable = v as "yes" | "no";
            again();
          })),
          field("Each reading counts", choice([["size", "By its own size"], ["same", "The same, so that large impedances decide"]], set.weights, "How much each reading counts", (v) => {
            set.weights = v as Weights;
            again();
          })),
        );
      }
      form.append(
        ...bounds(set, t, "Fit"),
        field("On the figure", choice([["fit", "The spectra with the fits"], ["off", "What the fit leaves over"]], set.show, "What the figure shows", (v) => {
          set.show = v as typeof set.show;
          again();
        })),
      );
      if (set.show === "off" || host.unit() === "Hz") form.append(dragging(set.drag, "Sets the range to fit", (v) => (set.drag = v)));
      const { diffusion } = c ?? { diffusion: "none" };
      if (diffusion === "deep") {
        form.append(
          box("Concentration of each form (mM)", "Concentration of the oxidised and of the reduced form, in millimoles per litre", set.concentration, (v) => (set.concentration = v), "for D"),
          box("Electrons", "Electrons that one molecule takes or gives", set.electrons, (v) => (set.electrons = v), "1"),
          ...(ohmOf(t).includes("cm") ? [] : [box("Area of the electrode (cm\u00b2)", "Area of the electrode in square centimetres", set.area, (v) => (set.area = v), areaIn(t) ? `file: ${areaIn(t)}` : "for D")]),
        );
      } else if (diffusion !== "none") form.append(box("Thickness of the layer (\u03bcm)", "Thickness of the layer in micrometres", set.thickness, (v) => (set.thickness = v), "for D"));
      const judged = z && fit ? judge(z, fit, limitNow(), compared(z)) : null;
      const sound = judged?.verdict?.kind === "bent" ? judged.verdict.sound : null;
      if (sound) form.append(el("button", { type: "button", id: "fit-sound", onclick: () => {
        [set.from, set.to] = [short(sound[0]), short(sound[1])];
        again();
      } }, `Fit only what passes the check, ${hertz(sound[0])} to ${hertz(sound[1])}`));
      const best = z && set.layout ? compared(z)?.best : undefined;
      if (best && c && !sameCircuit(best.circuit, c)) form.append(el("button", { type: "button", className: "quiet", id: "suggested", onclick: () => {
        set.layout = "";
        again();
      } }, "Use the circuit that is suggested"));
      if (set.from || set.to || set.skip[t.id]?.length) form.append(el("button", { type: "button", className: "quiet", id: "fit-all", onclick: () => {
        [set.from, set.to] = ["", ""];
        delete set.skip[t.id];
        again();
      } }, "Fit all readings"));
    },
    result() {
      const now = chosen();
      if (!now) return say(NONE);
      const { t, z, c, fit } = now;
      if (!z || !c || !fit) return say("There are too few readings in this range for a circuit. Take more of them, or a simpler circuit.");
      const tried = compared(z);
      const bent = verdict(z, limitNow())?.kind === "bent";
      if (!set.layout) say(bent ? "These readings don\u2019t pass the Kramers\u2013Kronig check, so no circuit can suit all of them. This one comes as near as the check does." : tried?.good.length ? "This is the simplest circuit that comes down to the noise. Whether it suits the cell is for you to judge." : "None of the circuits comes down to the noise. This one comes nearest.");
      const left = set.skip[t.id] ?? [];
      if (left.length) say(`Left out: ${left.slice().sort((a, b) => b - a).map(hertz).join(", ")}.`);
      const drawing = el("div", { className: "circuit", id: "circuit-drawing" });
      drawing.innerHTML = circuitDrawing(c, `Circuit: ${flat(circuitText(c))}`); // made of numbers and of names that are in the program
      answer.append(drawing);
      const [cell, limit] = [cellFor(t), limitNow()];
      told(t, `circuit ${t.id}`, () => circuitReport(t, fit, judge(z, fit, limit, compared(z)), cell));
      if (tried) answer.append(el("h3", {}, "Other circuits"), others(tried, c), el("p", { className: "small" }, bent ? `The Kramers\u2013Kronig check, which suits any cell that doesn\u2019t change, leaves about ${percent(tried.floor)} as well.` : `The readings scatter by about ${percent(tried.floor)}, so circuits that come down to that fit equally well.`));
      const mine = plotted(t);
      if (mine.length > 1) every(mine, c);
    },
    view(): View | null {
      if (set.show !== "off") return null;
      const now = chosen();
      if (!now?.fit || !now.z) return null;
      const { t, z, fit } = now;
      return {
        series: apart(t, z, fit.off),
        yLabel: "Difference (% of |Z|)",
        ownUnit: true,
        xLog: true,
        yLog: false,
        range: partOf(rangeOf(set), t),
        from: [t],
        hint: "A circuit that suits the cell leaves only noise. Waves say that something is missing.",
        title: `What a fit of ${flat(circuitText(fit.circuit))} leaves over of the impedance of ${flat(t.name)}`,
        caption: `Difference between the impedance of [sample] and a fit with the circuit ${circuitText(fit.circuit)}, as a share of |Z|.`,
      };
    },
    fits() {
      const now = chosen();
      const c = now?.c;
      if (!c) return [];
      return spectra().filter((t) => t.visible).flatMap((t) => {
        const used = usedOf(t);
        const fit = used && fitCircuit(used, { ...c, cable: cableFor(used) }, set.weights);
        return fit ? [{ t, fit, used }] : [];
      });
    },
    part() {
      const t = chosen()?.t;
      return t && partOf(rangeOf(set), t);
    },
    pointed(t, f) {
      const had = set.skip[t.id] ?? [];
      const same = (v: number) => Math.abs(v / f - 1) < 1e-6;
      const next = had.some(same) ? had.filter((v) => !same(v)) : [...had, f];
      const { [t.id]: _, ...rest } = set.skip;
      set.skip = next.length ? { ...rest, [t.id]: next } : rest;
      again();
    },
    dragFits: () => set.drag === "fit" && (set.show === "off" || host.unit() === "Hz") && spectra().length > 0,
    dragged([a, b]) {
      [set.from, set.to] = [short(a), short(b)];
      again();
    },
    reset: () => void (set = circuitStart()),
    state(of) {
      if (!of) return { ...set };
      // what was suggested when it was measured has to stay what it was
      const z = usedOf(of[0]);
      const c = z && circuitNow(z);
      return { ...set, trace: of[0].id, ...(c && { layout: c.layout, cpe: c.cpe, diffusion: c.diffusion }) };
    },
    load(saved) {
      set = taken(circuitStart(), saved);
      if (set.layout && !LAYOUTS.includes(set.layout)) set.layout = "";
      if (!DIFFUSIONS.includes(set.diffusion)) set.diffusion = "none";
      if (!["", "yes", "no"].includes(set.cable)) set.cable = "";
      if (set.weights !== "same") set.weights = "size";
      set.skip = Object.fromEntries(Object.entries(set.skip).flatMap(([id, v]) => (Array.isArray(v) && v.every((f) => Number.isFinite(f) && f > 0) ? [[id, [...v]]] : [])));
    },
    swap(next) {
      const was = set;
      set = (next as typeof set | undefined) ?? circuitStart();
      return was;
    },
  };

  /** The circuits that were tried, to choose from. */
  function others(tried: Compared, now: Circuit): HTMLElement {
    const rows = [...tried.fits].sort((a, b) => partsOf(a.circuit).length - partsOf(b.circuit).length || a.miss - b.miss);
    const own = rows.some((f) => sameCircuit(f.circuit, now));
    const extra = own ? null : fitCircuit(tried.best.z, now, set.weights);
    return table(["", "Circuit", "Values", "Misfit", ""], (extra ? [extra, ...rows] : rows).map((f) => {
      const text = circuitText(f.circuit);
      const radio = el("input", { type: "radio", name: "circuit", checked: sameCircuit(f.circuit, now), onchange: () => use(f.circuit) });
      radio.setAttribute("aria-label", `Fit ${flat(text)}`);
      const said = f === tried.best ? "suggested" : tried.good.includes(f) ? "fits as well" : isSound(f) ? "" : "has values that the readings don\u2019t fix";
      return el("tr", {}, el("td", {}, radio), el("td", {}, rich(text)), el("td", {}, String(partsOf(f.circuit).length)), el("td", {}, percent(f.miss)), el("td", {}, said));
    }), "circuits");
  }

  /** The values for every spectrum in one table, in units that a spreadsheet can count with. */
  function every(mine: Trace[], c: Circuit): void {
    const all = mine.map((t) => {
      const used = usedOf(t);
      return { t, fit: used && fitCircuit(used, { ...c, cable: cableFor(used) }, set.weights) };
    });
    const parts = partsOf({ ...c, cable: all.some(({ fit }) => fit?.circuit.cable) });
    const dense = all.every(({ t }) => ohmOf(t).includes("cm"));
    const mixed = !dense && all.some(({ t }) => ohmOf(t).includes("cm"));
    const [per, by] = dense ? [" cm^{\u22122}", " cm^{2}"] : ["", ""];
    const unit = (k: Part): string => (k[0] === "n" ? "" : k[0] === "Q" ? (c.cpe ? ` (\u03bcS s^{n}${per})` : ` (\u03bcF${per})`) : k === "s" ? ` (\u03a9${by} s^{\u2212\u00bd})` : k === "tw" ? " (s)" : k === "L" ? ` (\u03bcH${by})` : ` (\u03a9${by})`);
    const times = (k: Part): number => (k[0] === "Q" || k === "L" ? 1e6 : 1);
    const behind = (c.cpe && c.layout !== "line" ? (c.layout === "one" ? [1] : [1, 2]) : []) as (1 | 2)[];
    const value = (f: CircuitFit, k: Part) => (f.values[k] === undefined ? dash : k === "R0" && unseenSeries(f) !== null ? `< ${plain(Number(unseenSeries(f)!.toPrecision(1)))}` : isLoose(f, k) ? "not fixed" : plain(f.values[k]! * times(k)));
    everyone("circuit-all", ["Spectrum", ...parts.map((k) => `${signOf(k, c.cpe)}${unit(k)}`), ...behind.map((i) => `Capacitance ${i} (\u03bcF${per})`), "Misfit (%)"], all.map(({ t, fit }) =>
      fit ? [t.name, ...parts.map((k) => value(fit, k)), ...behind.map((i) => (isLoose(fit, `R${i}`) || !(fit.values.R0! > 0) ? dash : plain(1e6 * capacitance(fit, i).value))), plain(100 * fit.miss)] : [t.name, ...parts.map(() => dash), ...behind.map(() => dash), dash]));
    if (mixed) say("Some of these spectra are for each cm\u00b2 of the electrode and others aren\u2019t, so their values can\u2019t be compared.");
  }

  return { check, circuit };
}
