import { bandReport, clearestBands, findBands, infraredText, leftOut, widthOf, type Band } from "../core/bands";
import { tooDark, voltageOf } from "../core/cd";
import type { FigureLabel, Reference, Series, Span, Under } from "../core/figure";
import type { PlaneLayer, PlaneSpot } from "../core/planedraw";
import { countable } from "../core/nmrsignals";
import { clearest, findFeatures } from "../core/peak";
import { isCounted, isSurvey } from "../core/photo";
import type { Points } from "../core/process";
import { canTauc, fitEdge, isGap, tauc, type Transition } from "../core/tauc";
import type { Kind, XUnit } from "../core/types";
import { convertX, COPPER, family, isAngle, isHeat, isInfrared, isPhoton } from "../core/units";
import { condenses, isSorption, isUsual } from "../core/adsorption";
import { isImpedance } from "../core/impedance";
import { isSizing } from "../core/sizing";
import { isThermal } from "../core/thermal";
import { canFit } from "../core/ownreadings";
import { figure, impossible, lastLight, mainFeature, measureOn, minus, NO_TOP, peakReport, peakRows, position, stokesReport, suggestFit, TAUC_LABEL, taucReport, valueRows, type Report, type Row, type Written } from "../core/working";
import { SOLVENTS, STANDARDS } from "../core/yield";
import { ofSample } from "../core/samples";
import { absorptionsIn, emissionsIn, isYield, solutionOf, tidy, yieldFrom, yieldInput, type Dilution } from "../core/yields";
import { valueAt } from "../core/process";
import { curveName } from "../core/sweeps";
import { exampleYield } from "../example";
import { choice, el, field, nameTables, pointing, rich, segments, table } from "./dom";
import { atomsTool } from "./atoms";
import { bandTool } from "./bandfit";
import { batteryTool } from "./battery";
import { diffractionTools } from "./diffraction";
import { crossTool } from "./crosspeaks";
import { diffusionTool } from "./diffusion";
import { dotsTool } from "./dots";
import { elementsTool } from "./elements";
import { ends } from "./ends";
import { gTool } from "./gfactor";
import { heatTool } from "./heat";
import { lifetimeTool } from "./lifetime";
import { mapTool, type Style } from "./map";
import { nmrTools } from "./nmr";
import { formulaTool } from "./ownfit";
import { sayNew } from "./aloud";
import { forPaper, reportBlock, spoken } from "./report";
import { redoxTools } from "./redox";
import { runsTool } from "./runs";
import { gasTools } from "./gas";
import { impedanceTools } from "./circuits";
import { scatterTools } from "./scatter";
import { deviceTool } from "./device";
import { tafelTool } from "./tafel";
import { seriesTool } from "./series";
import { sphereTool } from "./sphere";
import { statesTool } from "./states";
import { transferTool } from "./transfer";
import { weightTool } from "./weight";
import { bandAt, lineOf, nothingNear, taken, type Host, type Kept, type Lost, type Made, type Measured, type Parts, type ToolPanel, type View } from "./panel";
import type { Trace } from "../core/trace";
import { menuNames } from "../core/names";
import { namesApart } from "../core/planetext";
import { areaBoxes, inSight, isSpecial, onAreas } from "./areas";
import { createMany, type ManyPage } from "./many";
import { instead } from "./mistakes";

export type Tool = "peaks" | "states" | "atoms" | "runs" | "redox" | "rates" | "tafel" | "battery" | "device" | "heat" | "weight" | "sizes" | "cumulants" | "zeta" | "bet" | "micro" | "pores" | "uptake" | "check" | "circuit" | "bands" | "formula" | "stokes" | "gap" | "dots" | "yield" | "sphere" | "g" | "life" | "elements" | "xpeaks" | "crystals" | "pattern" | "signals" | "lines" | "amount" | "cross" | "diffusion" | "series" | "transfer" | "map";

/** Each with its name, and with what it is for. */
const TOOLS: [Tool, string, string][] = [
  ["peaks", "Peaks", "Position, height and width (FWHM)"],
  ["elements", "Elements", "Which elements the peaks belong to"],
  ["states", "Fit peaks", "Chemical states of one element"],
  ["atoms", "Composition", "Atomic percent, from the areas of lines"],
  ["runs", "Peaks and areas", "Retention, areas, resolution, purity"],
  ["redox", "Redox peaks", "Potentials, currents, HOMO and LUMO"],
  ["rates", "Scan rates", "Randles\u2013\u0160ev\u010d\u00edk: diffusion or adsorption"],
  ["tafel", "Tafel slope", "Catalysts: overpotential and Tafel plot"],
  ["battery", "Battery cycles", "Capacity, efficiency and retention"],
  ["device", "Solar cell", "Voltage, current, fill factor, efficiency"],
  ["heat", "Transitions", "Glass transition, melting and their heat"],
  ["weight", "Mass losses", "Steps, onset temperatures, residue"],
  ["sizes", "Particle sizes", "Mean size and width of each peak"],
  ["cumulants", "Z-average and PdI", "From the correlogram (cumulants)"],
  ["zeta", "Zeta potential", "Value, width and colloidal stability"],
  ["bet", "Surface area (BET)", "Per gram, from the start of the isotherm"],
  ["micro", "Micropores (t-plot)", "Pores under 2 nm, and the area outside"],
  ["pores", "Pore sizes (BJH)", "Pore volume against diameter"],
  ["uptake", "Uptake", "How much gas is adsorbed at a pressure"],
  ["circuit", "Fit a circuit", "Equivalent circuit: R, C, CPE, Warburg"],
  ["check", "Check the data", "Can they be trusted (Kramers\u2013Kronig)?"],
  ["bands", "Fit bands", "Overlapping bands (peak fitting)"],
  ["stokes", "Stokes shift", "From absorption to emission. Needs both"],
  ["gap", "Band gap", "From where the absorption begins (Tauc)"],
  ["dots", "Dot size", "Diameter and concentration of dots"],
  ["yield", "Quantum yield", "Against a reference dye, or in a sphere"],
  ["sphere", "Quantum yield in a sphere", ""],
  ["g", "g-factor", "Dissymmetry, from CD and absorbance"],
  ["life", "Lifetime", "One to three exponentials, or a spread"],
  ["formula", "Fit a formula", "Your own, or one from a list"],
  ["series", "Series", "Calibration, kinetics, quenching, binding"],
  ["transfer", "Energy transfer", "FRET: overlap and F\u00f6rster distance"],
  ["map", "Map and 3D", "Contour map (EEM) or 3D plot"],
  ["xpeaks", "Peaks and sizes", "Angles, d spacings, Scherrer size"],
  ["crystals", "Identify phases", "Known crystals that fit the lines"],
  ["pattern", "Fit the pattern", "Cell, size and shares (Rietveld)"],
  ["signals", "Signals", "Shifts, integrals, multiplets and J"],
  ["lines", "NMR peaks", "Every line, with its shift and height"],
  ["amount", "Quantitative NMR", "Purity or concentration, with a standard"],
  ["cross", "Cross peaks", "Which shifts belong together"],
  ["diffusion", "Diffusion", "Coefficient and size of each molecule"],
];

/** The tools for X-ray diffraction, which are of no use to other traces. */
const POWDER: ReadonlySet<Tool> = new Set(["xpeaks", "crystals", "pattern"]);

/** And those for NMR spectra. */
const SHIFTS: ReadonlySet<Tool> = new Set(["signals", "lines", "amount"]);

/** Those for two-dimensional spectra and for diffusion. */
const MAPS: ReadonlySet<Tool> = new Set(["cross", "diffusion"]);

/** Those for voltammograms and for the currents of devices. */
const CHARGES: ReadonlySet<Tool> = new Set(["redox", "rates", "tafel", "device"]);

/** The one for batteries, which is of no use to other traces. */
const CYCLED: ReadonlySet<Tool> = new Set(["battery"]);

/** Those for thermal analysis. */
const THERMAL: ReadonlySet<Tool> = new Set(["heat", "weight"]);

/** Those for particles in a liquid, each for one kind of curve. */
const PARTICLES: Partial<Record<Tool, Kind>> = { sizes: "psd", cumulants: "acf", zeta: "zeta" };

/** Those for gas adsorption. The first can draw a plot of its own or leave the isotherms, and what they find is worth telling beside those. */
const SORPTION: ReadonlySet<Tool> = new Set(["bet", "micro", "pores", "uptake"]);

/** Those for impedance spectra. The first draws its fits on the spectra. */
const IMPEDED: ReadonlySet<Tool> = new Set(["circuit", "check"]);

/** Those for photoelectron spectra. */
const ELECTRONS: ReadonlySet<Tool> = new Set(["states", "atoms"]);

/** What these find is worth telling beside another plot of the same traces, so it can be kept in the methods. */
const TOLD: ReadonlySet<Tool> = new Set([...SORPTION, ...IMPEDED, ...CYCLED, "tafel"] as Tool[]);

/** Tools that only write on the figure. Their text goes into the methods when it is asked for. */
const ASIDE: ReadonlySet<Tool> = new Set([...POWDER, ...SHIFTS, ...MAPS, ...THERMAL, "sizes", "zeta", "uptake", "dots", "runs", "redox", "device", "elements"].filter((t) => t !== "pattern") as Tool[]);

/** Tools that measure one trace, or one sample, so that they can do the same with many. */
const ONE: ReadonlySet<Tool> = new Set(["peaks", "runs", "redox", "tafel", "battery", "device", "heat", "weight", "sizes", "cumulants", "zeta", "bet", "micro", "pores", "uptake", "check", "circuit", "bands", "formula", "gap", "dots", "life", "xpeaks", "pattern", "states", "yield"]);
/** The unit of the positions of peaks, where a tool finds them. */
const PLACES: Partial<Record<Tool, (at: number) => string>> = { runs: (at) => `${at.toFixed(2)} min`, heat: (at) => `${at.toFixed(0)} \u00b0C`, weight: (at) => `${at.toFixed(0)} \u00b0C`, redox: (at) => `${at.toFixed(2).replace("-", "\u2212")} V`, xpeaks: (at) => `${at.toFixed(1)}\u00b0` };
const UNITS: Partial<Record<XUnit, string>> = { nm: "nm", eV: "eV", "cm-1": "cm\u207b\u00b9", raman: "cm\u207b\u00b9", ns: "ns", us: "\u03bcs", ms: "ms", min: "min", keV: "keV", "2theta": "\u00b0", V: "V", C: "\u00b0C", K: "K", mins: "min", size: "nm", lag: "\u03bcs", mV: "mV", kPa: "kPa", Hz: "Hz", BE: "eV", h: "h" };
/** So far from the place that was asked for may a band be, when others are looked at for the same one. */
const NEAR: Partial<Record<XUnit, number>> = { nm: 25, eV: 0.1, "cm-1": 25, raman: 25 };
const GONE = "The trace that it was made from is gone, or is set to something else in the list of traces.";

/** The tools that are kept in files of their own. */
type Own = "states" | "atoms" | "sphere" | "redox" | "rates" | "tafel" | "battery" | "device" | "heat" | "weight" | "sizes" | "cumulants" | "zeta" | "bet" | "micro" | "pores" | "uptake" | "check" | "circuit" | "runs" | "bands" | "formula" | "dots" | "g" | "life" | "elements" | "xpeaks" | "crystals" | "pattern" | "signals" | "lines" | "amount" | "cross" | "diffusion" | "series" | "transfer" | "map";

/** Everything that belongs to one panel of the figure. */
const blank = () => ({
  tool: null as Tool | null,
  /** The measurement on screen. */
  current: null as Measured | null,
  /** Bands named on the figure: trace id and position in the trace's own unit. */
  named: [] as { id: number; at: number }[],
  peaks: { trace: undefined as number | undefined, background: false, at: undefined as number | undefined, least: "2" },
  stokes: {
    abs: undefined as number | undefined,
    absAt: undefined as number | undefined,
    em: undefined as number | undefined,
    emAt: undefined as number | undefined,
    /** The two of one sample that were taken because nothing was chosen. */
    pair: undefined as number[] | undefined,
  },
  gap: { trace: undefined as number | undefined, transition: "direct" as Transition, base: false, range: undefined as [number, number] | undefined, drag: "fit" as "fit" | "zoom" },
  qy: {
    excitation: "",
    from: "",
    to: "",
    background: false,
    solvent: "",
    n: "",
    standard: "",
    phi: "",
    nRef: "",
    sample: [{ typed: "" }] as Dilution[],
    reference: [{ typed: "" }] as Dilution[],
  },
  own: {} as Partial<Record<Own, unknown>>,
  /** The tables over many traces. */
  many: undefined as unknown,
});
export type MeasureState = ReturnType<typeof blank>;

/** `more` is the card for many files, and what the page does for it. "strict" makes a panel that repeats what was measured in another one. */
export function createMeasure(root: HTMLElement, host: Host, more: { card: HTMLDetailsElement; page: ManyPage } | "strict" = "strict") {
  let { tool, current, named, peaks, stokes, gap, qy } = blank();
  /** Measurements to describe in the methods text. */
  let kept: Kept[] = [];

  const photon = () => host.traces().filter((t) => isPhoton(t.xUnit));
  const emissions = () => emissionsIn(host.traces());
  const absorptions = () => absorptionsIn(host.traces());
  /** Keep the chosen trace while it exists; otherwise take a plotted one. */
  const pick = (id: number | undefined, from: Trace[]) => from.find((t) => t.id === id) ?? from.find((t) => t.visible) ?? from[0];
  const unscripted = (name: string): string => name.replace(/[_^]\{([^{}]*)\}/g, "$1");
  const wholeNames = (list: Trace[]): string[] => namesApart(list).map(unscripted);
  /** What stands for a trace in the menus of the tool that is open. */
  const inMenus = new Map<string, Trace>();
  const options = (list: Trace[]): [string, string][] => {
    const names = menuNames(namesApart(list));
    return list.map((t, i) => {
      const o: [string, string] = [String(t.id), unscripted(names[i])];
      inMenus.set(o.join(), t);
      return o;
    });
  };

  const buttons = el("div", { className: "segments", id: "tools" });
  buttons.setAttribute("role", "group");
  buttons.setAttribute("aria-label", "What to measure");
  const form = el("div", { className: "form" });
  const answer = el("div", { className: "answer" });
  /** The working of the answer comes last, below the table of all traces that many tools add to their answer. */
  const working = el("div", { className: "answer" });
  const whole = el("div", { id: "answer" }, answer, working);
  /** The tools for other fields than those that were ticked, and the boxes to tick them. */
  const others = el("div", { className: "segments tools" });
  const summary = el("summary");
  const further = el("details", { id: "more-tools", hidden: true }, summary, others);
  /** Those that were opened stay in sight until the page is loaded again. */
  const used = new Set<Tool>();
  if (more !== "strict") {
    others.setAttribute("role", "group");
    others.setAttribute("aria-label", "More tools");
    further.append(areaBoxes("What do you work on?", el("p", { className: "small" }, "Its tools then stand with the others, also on your next visit.")));
    onAreas(() => render());
  }
  root.append(el("div", { className: "row head" }, el("h2", {}, "Measure"), buttons, further), form, whole);
  // simulated data fill in the form, and what comes out would begin below the window
  answer.addEventListener("click", (e) => {
    if ((e.target as HTMLElement).id.startsWith("example-")) answer.querySelector(".results")?.scrollIntoView({ block: "nearest" });
  });

  const check = (label: string, on: boolean, change: (on: boolean) => void) => {
    const box = el("input", { type: "checkbox", checked: on, onchange: () => change(box.checked) });
    return el("label", { className: "check" }, box, ` ${label}`);
  };
  /** A number box. Typing refreshes only the answer, so the box keeps its focus. */
  const number = (value: string, label: string, change: (v: string) => void, placeholder = "") => {
    const box = el("input", { type: "number", step: "any", value, placeholder });
    box.setAttribute("aria-label", label);
    box.oninput = () => {
      change(box.value);
      result();
    };
    return box;
  };

  function open(next: Tool | null, pressed = true): void {
    tool = next === tool ? null : next;
    host.opened(tool);
    render();
    host.redraw();
    // an answer that begins outside the window looks like none, but whoever has just opened a file looks for the figure
    const { top } = answer.getBoundingClientRect();
    if (tool && pressed && (top > innerHeight - 40 || top < 50)) root.scrollIntoView({ block: "start" });
  }

  /** Build the panel again, after the traces or a choice changed. */
  function render(): void {
    many?.render();
    const list = host.traces();
    named = named.filter((q) => list.some((t) => t.id === q.id));
    root.hidden = !list.length || list[0].xUnit === "name" || list[0].xUnit === "mins";
    if (root.hidden) return;
    const time = list.some((t) => family(t.xUnit) === "ns");
    const xrays = list.some((t) => t.xUnit === "keV");
    const powder = list.some((t) => t.kind === "xrd");
    const maps = list.some((t) => t.plane) ? "cross" : list.some((t) => t.dosy) ? "diffusion" : null;
    const shifts = !maps && list.some((t) => t.kind === "nmr");
    const charged = list.some((t) => t.xUnit === "V");
    const eluted = list.some((t) => t.kind === "chrom");
    const heated = list.some((t) => isThermal(t.kind));
    // both ways to a quantum yield are behind one button
    const particles = list.some((t) => isSizing(t.kind));
    const gases = list.filter((t) => isSorption(t.kind));
    const impeded = list.some((t) => isImpedance(t.kind));
    const electrons = list.filter(isCounted);
    const cycled = list.some((t) => t.kind === "bat");
    // a surface area needs a gas that can turn into a liquid, and the sizes of pores one for which the equations are known
    const wet = gases.filter((t) => t.xUnit === "p/p0" || condenses(t.gas) !== false);
    const usable = TOOLS.filter(([t]) => t !== "sphere" && (t === "formula" ? list.some(canFit) : ELECTRONS.has(t) || list.some((q) => q.xUnit === "BE") ? (t === "elements" ? electrons.some(isSurvey) : ELECTRONS.has(t) ? electrons.length > 0 && list[0].xUnit === "BE" : t === "series" || t === "map") : CYCLED.has(t) || cycled ? cycled && CYCLED.has(t) : IMPEDED.has(t) || impeded ? impeded && IMPEDED.has(t) : SORPTION.has(t) || gases.length ? gases.length > 0 && (t === "uptake" || t === "series" || (t === "bet" && wet.length > 0) || ((t === "micro" || t === "pores") && wet.some((q) => q.gas?.gas === undefined || isUsual(q.gas)))) : PARTICLES[t] || particles ? particles && (t === "series" || list.some((q) => q.kind === PARTICLES[t])) : maps || MAPS.has(t) ? t === maps : SHIFTS.has(t) || shifts ? SHIFTS.has(t) && shifts && (t !== "amount" || list.some((q) => q.nmr && countable(q.nmr.nucleus))) : CHARGES.has(t) || charged ? (t === "device" ? list.some((q) => q.kind === "iv") : CHARGES.has(t) && list.some((q) => q.kind === "cv")) : THERMAL.has(t) || heated ? list.some((q) => isHeat(q.xUnit) && ((t === "heat" && q.kind === "dsc") || (t === "weight" && q.kind === "tga"))) : POWDER.has(t) || powder ? POWDER.has(t) && powder : t === "runs" || eluted ? eluted && (t === "runs" || t === "series") : xrays ? t === "elements" : time ? t === "life" : t === "elements" ? false : t === "peaks" || t === "bands" || t === "series" || t === "map" ? true : !list.every(isInfrared) && t !== "life" && photon().length > 0));
    const now = tool === "sphere" ? "yield" : tool;
    if (now) used.add(now);
    const press = (t: Tool) => open(t === "yield" ? (tool === "sphere" ? tool : yields) : t);
    const rest = usable.filter(([t]) => !used.has(t) && !inSight(t, list));
    segments(buttons, usable.filter((t) => !rest.includes(t)), now, press);
    segments(others, rest, null, (t) => {
      further.open = false;
      press(t);
    });
    others.hidden = !rest.length;
    further.hidden = !usable.some(([t]) => isSpecial(t));
    summary.textContent = rest.length ? `More tools (${rest.map(([, name]) => name).join(", ")})` : "Tools for your field";
    form.replaceChildren();
    inMenus.clear();
    result(() => {
      if (tool === "peaks") peaksForm();
      else if (tool === "stokes") stokesForm();
      else if (tool === "gap") gapForm();
      else if (tool === "yield") yieldForm();
      else if (tool) own[tool].form();
    });
    colours();
  }

  /** The colour that a trace has on the figure, in the menu that it is chosen with. */
  function colours(): void {
    if (more === "strict" || host.traces().length < 2) return;
    for (const menu of form.querySelectorAll("select")) {
      const t = inMenus.get(`${menu.value},${menu.selectedOptions[0]?.text}`);
      menu.classList.toggle("of-trace", !!t);
      if (t) menu.style.setProperty("--trace", host.look(t).color);
    }
  }

  const again = () => {
    render();
    host.redraw();
  };

  /** Fill in the answer below the form. */
  function result(form?: () => void): void {
    work(form);
    host.measured();
  }

  /** Work the answer out, after its form was built if that is needed. A mistake in either stands in place of the answer, and the figure is drawn all the same. */
  function work(form?: () => void): void {
    answer.replaceChildren();
    working.replaceChildren();
    whole.hidden = !tool;
    current = null;
    try {
      form?.();
      if (tool === "peaks") peaksResult();
      else if (tool === "stokes") stokesResult();
      else if (tool === "gap") gapResult();
      else if (tool === "yield") yieldResult();
      else if (tool) own[tool].result();
      // a table of all traces, with an answer for one of them
      const [now, all] = [current as Measured | null, answer.querySelector("[id$='-all'], [id^='all-'], #sizes")];
      const doubts = many && now && all && tool && ONE.has(tool) ? [many.mates(tool, rawOf(tool), { ...stateOf(tool, now.traces) }, now.traces[0], found!.cautions)] : [];
      whole.replaceChildren(answer, ...doubts, working);
      if (tool) nameTables(answer, TOOLS.find(([t]) => t === tool)![1]);
    } catch (e) {
      [current, found] = [null, null];
      whole.replaceChildren(answer);
      answer.replaceChildren(instead(e));
    }
    if (more !== "strict") sayNew(tool ? spoken(answer) : "", "answer");
  }

  const say = (text: string) => answer.append(el("p", { className: "small" }, rich(text)));

  function cut(after: Element): void {
    while (after.nextSibling) after.nextSibling.remove();
    working.replaceChildren();
  }

  /** The plot itself shows this measurement, so its text has to describe it. */
  const plotted = () => tool === "gap" || (tool !== null && !ASIDE.has(tool) && other() !== null && (!TOLD.has(tool) || tool === "circuit" || other()!.view() !== null));

  /** What the last measurement came to, for the panel that only repeats them. */
  let found: Report | null = null;

  function show(title: string, r: Report, m: Measured): void {
    [current, found] = [{ ...m, title }, r];
    const t = tool;
    if (more === "strict" || !t) return;
    const now: Kept = { tool: t, group: host.group(), state: structuredClone(stateOf(t, m.traces)), of: m.traces.map((q) => q.id), key: m.key };
    known.set(signOf(now), { ...m, title, report: r });
    // what is in the text already goes on with the settings as they are now
    const at = whereKept(now);
    if (at >= 0) kept[at] = now;
    const offers = many && ONE.has(t) ? [many.offer(t, rawOf(t), () => stateOf(t, m.traces), m.traces[0])] : [];
    const [came, how] = reportBlock(title, r, [plotted() && !TOLD.has(t) ? el("span", { className: "small" }, "It is in the text for Word as long as this tool is open.") : keep(now), ...offers], m.above);
    // these doubts are also copied with the table of all samples, and there they have to say whose they are
    for (const e of came) if (e.matches(".warn")) e.dataset.of = whose({ title, traces: m.traces });
    answer.append(...came);
    working.replaceChildren(...how);
  }

  /** Adds a measurement to the methods text, or takes it out. */
  function keep(m: Kept): HTMLElement {
    const b = el("button", { type: "button", className: "quiet", id: "keep-measurement" });
    const tell = () => (b.textContent = whereKept(m) >= 0 ? "Remove it from the methods text" : plotted() ? "Keep it in the methods text" : "Add it to the methods text");
    tell();
    b.onclick = () => {
      const at = whereKept(m);
      if (at >= 0) kept.splice(at, 1);
      else kept.push(m);
      tell();
      if (more !== "strict") more.page.changed();
      host.measured();
    };
    return b;
  }

  /* ---------- peaks ---------- */

  function peaksForm(): void {
    const t = pick(peaks.trace, host.traces());
    form.append(
      field("Trace", choice(options(host.traces()), String(t.id), "Trace to measure", (v) => {
        peaks.trace = Number(v);
        peaks.at = undefined;
        render();
      })),
    );
    if (isInfrared(t)) {
      form.append(field("How far a band must stand out (% of the strongest)", number(peaks.least, "How far a band must stand out from the dips beside it, in percent of the strongest band", (v) => {
        peaks.least = v;
        host.redraw();
      })));
    } else if (t.kind !== "cd" && t.kind !== "g") {
      form.append(check("Subtract a flat background", peaks.background, (on) => {
        peaks.background = on;
        render();
      }));
    }
  }

  function peaksResult(): void {
    const t = pick(peaks.trace, host.traces());
    if (isInfrared(t)) return bandsResult(t);
    const background = peaks.background && t.kind !== "cd" && t.kind !== "g";
    const rows = peakRows(t, background);
    if (!rows.length) {
      say("No clear peak was found in this trace.");
      for (const c of [...impossible(t), ...lastLight(t)]) answer.append(el("p", { className: "warn" }, c));
      return;
    }
    const chosen = chosenIn(t, rows, peaks.at, mainFeature(t, rows));
    if (!chosen) return say(nothingNear("peak", peaks.at!, rows.map((r) => r.feature.at), (v) => placeOf("peaks", v, t)));
    if (rows.length > 1 || chosen.feature.type !== "shoulder") answer.append(peakTable(t, rows, chosen));
    if (rows.some((r) => r !== chosen && r.feature.type !== "shoulder" && (r.own.fwhm === undefined || (r.energy && r.energy.fwhm === undefined)))) say("A peak without a width doesn't fall to half of its height on both sides before the trace ends or meets a taller band.");
    const { more: left } = clearest(t);
    if (left) say(`${left} less clear peak${left > 1 ? "s are" : " is"} not in this list. Cut the trace to the part you need under \u201cPrepare the data\u201d to see ${left > 1 ? "them" : "it"}.`);
    const r = peakReport(t, chosen.feature, background);
    if (t.kind === "cd") r?.cautions.unshift(...tooDark(voltageOf(t, host.traces()), chosen.own.x, chosen.feature.type));
    if (r) show(`${t.name}`, r, { key: `peaks ${t.id} ${chosen.feature.at}`, traces: [t] });
  }

  /** The band that was chosen, or the main one. Where a measurement is repeated it can stand a little elsewhere, but it has to be there. */
  function chosenIn<T extends Row | Band>(t: Trace, rows: T[], at: number | undefined, main: T | undefined): T | undefined {
    const place = (r: T) => ("feature" in r ? r.feature.at : r.at);
    if (at === undefined || more !== "strict") return rows.find((r) => place(r) === at) ?? main;
    return bandAt(rows, at, place, NEAR[t.xUnit] ?? 0.03 * Math.abs(t.x[t.x.length - 1] - t.x[0]));
  }

  /* ---------- infrared bands ---------- */

  const least = () => Math.max(0.1, Number(peaks.least) || 0) / 100;
  const bandsOf = (t: Trace) => findBands(t, least());
  const strongest = (bands: Band[]) => bands.reduce((a, b) => (b.height > a.height ? b : a));
  const isNamed = (t: Trace, at: number) => named.some((q) => q.id === t.id && q.at === at);
  /** The bands to report: those ticked, or all but the ones that come from the air or the diamond. */
  function listed(t: Trace): Band[] {
    const all = bandsOf(t);
    const ticked = all.filter((b) => isNamed(t, b.at));
    if (ticked.length) return ticked;
    const own = all.filter((b) => !b.stray);
    return own.length ? own : all;
  }

  function bandsResult(t: Trace): void {
    const bands = bandsOf(t);
    if (!bands.length) return say("No clear band was found in this trace.");
    const chosen = chosenIn(t, bands, peaks.at, strongest(bands));
    if (!chosen) return say(nothingNear("band", peaks.at!, bands.map((b) => b.at), (v) => placeOf("peaks", v, t)));
    answer.append(bandTable(t, bands, chosen), el("p", { className: "small" }, `Tick the bands to name on the figure and to list in a report. With none ticked, the list has them all${bands.some((b) => b.stray) && bands.some((b) => !b.stray) ? " but those of the air or the diamond" : ""}.`));
    const { more: left } = clearestBands(t, least());
    if (left) say(`${left} weaker band${left > 1 ? "s are" : " is"} not in this list.`);
    const faint = leftOut(t, least());
    if (faint) say(faint);
    answer.append(...forPaper(el("p", { id: "infrared-text" }, rich(infraredText(listed(t)))), "copy-infrared"));
    show(t.name, bandReport(t, bands, chosen, listed(t)), { key: `bands ${t.id}`, traces: [t] });
  }

  function bandTable(t: Trace, bands: Band[], chosen: Band): HTMLElement {
    const tick = (which: Band[], on: boolean, focus: string) => {
      named = named.filter((q) => q.id !== t.id || !which.some((b) => b.at === q.at));
      if (on) named.push(...which.map((b) => ({ id: t.id, at: b.at })));
      result();
      host.redraw();
      answer.querySelector<HTMLInputElement>(`[data-band="${focus}"]`)?.focus();
    };
    const box = (which: Band[], label: string, key: string) => {
      const b = el("input", { type: "checkbox", checked: which.length > 0 && which.every((q) => isNamed(t, q.at)) });
      b.setAttribute("aria-label", label);
      b.dataset.band = key;
      b.onchange = () => tick(which, b.checked, key);
      return b;
    };
    const own = bands.filter((b) => !b.stray);
    const everyone = el("label", { className: "check" }, box(own, "Name every band on the figure", "all"), " On the figure");
    const head = ["", "cm\u207b\u00b9", "FWHM, cm\u207b\u00b9", t.kind === "other" ? "Height" : "Absorbance", "Strength", everyone];
    const body = bands.map((b) => {
      const where = b.x.toFixed(0);
      const radio = el("input", { type: "radio", name: "band", checked: b === chosen });
      radio.setAttribute("aria-label", `Show the working for ${where}`);
      radio.onchange = () => {
        peaks.at = b.at;
        result();
        answer.querySelector<HTMLInputElement>("input[type=radio]:checked")?.focus();
      };
      const cells = [`${where}${b.stray ? ` (${b.stray}?)` : ""}`, widthOf(b) ?? "\u2014", b.cut ? "cut off" : String(Number(b.height.toPrecision(3))), { s: "strong", m: "medium", w: "weak" }[b.strength]];
      return pointing(el("tr", {}, el("td", {}, radio), ...cells.map((c) => el("td", {}, c)), el("td", {}, box([b], `Name ${where} on the figure`, String(b.at)))), "cm-1", b.x);
    });
    return table(head, body, "band-rows");
  }

  function peakTable(t: Trace, rows: Row[], chosen: Row): HTMLElement {
    const ph = isPhoton(t.xUnit);
    const head = ["", ph ? "nm" : t.xUnit === "raman" ? "cm\u207b\u00b9" : "x", ...(ph ? ["eV", "FWHM, nm", "FWHM, meV"] : ["FWHM"]), "Height", "On the figure"];
    const body = rows.map((r) => {
      const where = `${position(r.own.x, ph ? "nm" : t.xUnit)}${ph ? " nm" : ""}`;
      const radio = el("input", { type: "radio", name: "band", checked: r === chosen });
      radio.setAttribute("aria-label", `Show the working for ${where}`);
      radio.onchange = () => {
        peaks.at = r.feature.at;
        result();
        answer.querySelector<HTMLInputElement>("input[type=radio]:checked")?.focus();
      };
      const on = named.some((q) => q.id === t.id && q.at === r.feature.at);
      const box = el("input", { type: "checkbox", checked: on });
      box.setAttribute("aria-label", `Name ${where} on the figure`);
      box.onchange = () => {
        named = named.filter((q) => q.id !== t.id || q.at !== r.feature.at);
        if (box.checked) named.push({ id: t.id, at: r.feature.at });
        host.redraw();
      };
      const cells = [
        position(r.own.x, ph ? "nm" : t.xUnit),
        ...(ph ? [r.energy ? r.energy.x.toFixed(3) : "\u2014", r.own.fwhm?.toFixed(1) ?? "\u2014", r.energy?.fwhm === undefined ? "\u2014" : (1000 * r.energy.fwhm).toFixed(0)] : [r.own.fwhm?.toFixed(1) ?? "\u2014"]),
        r.height === undefined ? "\u2014" : figure(r.height),
      ];
      return pointing(el("tr", {}, el("td", {}, radio), ...cells.map((c, i) => el("td", {}, rich(minus(c)), ...(i || r.feature.type === "peak" ? [] : [" ", el("small", {}, `(${r.feature.type})`)]))), el("td", {}, box)), ph ? "nm" : t.xUnit, r.own.x);
    });
    return table(head, body, "peak-rows");
  }

  /** Names for the ticked bands, placed on the curves as drawn. */
  function labels(plotted: { trace: Trace; as: Kind; points: Points & { shift?: number } }[], unit: XUnit, scaleEmission: boolean, wavelength = COPPER): FigureLabel[] {
    if (unit === "min") return runs.labels(plotted);
    if (unit === "V") return redox.peaks.labels(plotted);
    if (unit === "size" || unit === "mV") return scatter.labels(plotted);
    if (plotted.some((q) => isThermal(q.trace.kind)) && isHeat(unit)) return [...heat.labels(plotted), ...weight.labels(plotted)];
    if (unit === "keV" || unit === "BE") return elements.labels(plotted);
    if (isAngle(unit)) return powder.labels(plotted, unit, wavelength);
    if (unit === "ppm") return shifts.labels(plotted);
    return named.flatMap(({ id, at }): FigureLabel[] => {
      const of = plotted.findIndex((q) => q.trace.id === id);
      const p = plotted[of];
      if (!p) return [];
      const t = p.trace;
      if (isInfrared(t)) {
        const b = bandsOf(t).find((q) => q.at === at);
        if (!b) return [];
        const x = convertX(b.x, "cm-1", unit);
        const y = valueAt(p.points, x);
        return Number.isFinite(y) ? [{ x, y, text: position(x, unit), upright: true, below: p.as === "transmittance" || p.as === "reflectance", of, weight: b.prominence }] : [];
      }
      const f = findFeatures(t).find((q) => q.at === at);
      if (!f) return [];
      const x = measureOn(t, f, unit, false, scaleEmission)?.x ?? (isPhoton(t.xUnit) ? convertX(f.at, t.xUnit, unit) : f.at);
      const y = valueAt(p.points, x);
      const name = unit === "eV" ? `${x.toFixed(2)} eV` : unit === "nm" ? `${x.toFixed(0)} nm` : x.toFixed(0);
      return Number.isFinite(y) ? [{ x, y, text: name, below: f.type === "trough", of }] : [];
    });
  }

  /* ---------- Stokes shift ---------- */

  const bandOptions = (rows: Row[]): [string, string][] => rows.map((r) => [String(r.feature.at), `${r.own.x.toFixed(1)} nm${r.feature.type === "shoulder" ? " (shoulder)" : ""}`]);

  /**
   * The absorption and the emission that were chosen. Until then those of one sample, as far as their names tell. A new
   * name for one of them doesn't part them again.
   */
  function stokesPair(abs: Trace[], em: Trace[]): [Trace, Trace] {
    const mate = (t: Trace, from: Trace[]): Trace | undefined => pick(undefined, ofSample(t.name, from));
    const [a, e] = [abs.find((t) => t.id === stokes.abs), em.find((t) => t.id === stokes.em)];
    if (!a && !e) {
      const [p, q] = [abs, em].map((list, i) => list.find((t) => t.visible && t.id === stokes.pair?.[i]));
      if (p && q) return [p, q];
    }
    const first = a ?? (e ? mate(e, abs) : [...abs.filter((t) => t.visible), ...abs].find((t) => mate(t, em))) ?? pick(undefined, abs);
    const second = e ?? mate(first, em);
    if (!a && !e) stokes.pair = second && [first.id, second.id];
    return [first, second ?? pick(undefined, em)];
  }

  function stokesForm(): void {
    const [abs, em] = [absorptions(), emissions()];
    if (!abs.length || !em.length) return;
    const [a, e] = stokesPair(abs, em);
    const [ra, re] = [peakRows(a, false), peakRows(e, false)];
    form.append(
      el("div", { className: "fields" }, field("Absorption", choice(options(abs), String(a.id), "Absorption trace", (v) => {
        stokes.abs = Number(v);
        stokes.absAt = undefined;
        render();
      })),
      field("Absorption band", choice(bandOptions(ra), String((ra.find((r) => r.feature.at === stokes.absAt) ?? mainFeature(a, ra))?.feature.at), "Absorption band", (v) => {
        Object.assign(stokes, { abs: a.id, absAt: Number(v) });
        render();
      }))),
      el("div", { className: "fields" }, field("Emission", choice(options(em), String(e.id), "Emission trace", (v) => {
        stokes.em = Number(v);
        stokes.emAt = undefined;
        render();
      })),
      field("Emission band", choice(bandOptions(re), String((re.find((r) => r.feature.at === stokes.emAt) ?? mainFeature(e, re))?.feature.at), "Emission band", (v) => {
        Object.assign(stokes, { em: e.id, emAt: Number(v) });
        render();
      }))),
    );
  }

  function stokesResult(): void {
    const [abs, em] = [absorptions(), emissions()];
    if (!abs.length || !em.length) return say("This needs one absorption and one emission trace. If you have both, check what each is set to in the list of traces.");
    const [a, e] = stokesPair(abs, em);
    const [ra, re] = [peakRows(a, false), peakRows(e, false)];
    const fa = chosenIn(a, ra, stokes.absAt, mainFeature(a, ra))?.feature;
    const fe = chosenIn(e, re, stokes.emAt, mainFeature(e, re))?.feature;
    if (!fa || !fe) {
      const [t, at] = fa ? [e, stokes.emAt] : [a, stokes.absAt];
      return say(`No clear band was found in ${t.name}${at === undefined ? "" : ` near ${placeOf("peaks", at, t)}`}.`);
    }
    const r = stokesReport(a, fa, e, fe);
    if (!r) return say(`The emission is rescaled for energy first (each reading \u00d7 \u03bb^{2}/hc). ${NO_TOP} So no Stokes shift is given.`);
    show(`${a.name} and ${e.name}`, r, { key: `stokes ${a.id} ${e.id}`, traces: [a, e] });
  }

  /* ---------- band gap ---------- */

  const gapTraces = () => photon().filter(canTauc);

  function gapRange(t: Trace): [number, number] | null {
    return gap.range ?? suggestFit(t, gap.transition);
  }

  function gapForm(): void {
    const list = gapTraces();
    if (!list.length) return;
    const t = pick(gap.trace, list);
    const range = gapRange(t);
    const fresh = () => {
      gap.range = undefined;
      again();
    };
    const [from, to] = ends(["Fit from, in eV", "Fit to, in eV"], range, (v) => v.toFixed(3), (now) => {
      gap.range = now;
      again();
    }, { step: "0.01", above: 0 });
    form.append(
      field("Trace", choice(options(list), String(t.id), "Trace for the Tauc plot", (v) => {
        gap.trace = Number(v);
        fresh();
      })),
      field("Transition", choice([["direct", "Direct, allowed: (\u03b1h\u03bd)\u00b2"], ["indirect", "Indirect, allowed: (\u03b1h\u03bd)^\u00bd"]], gap.transition, "Kind of transition", (v) => {
        gap.transition = v as Transition;
        fresh();
      })),
      field("Take the line to", choice([["zero", "Zero"], ["base", "The baseline below the edge"]], gap.base ? "base" : "zero", "Where the line is taken to", (v) => {
        gap.base = v === "base";
        again();
      })),
      field("Dragging on the figure", choice([["fit", "Sets the range to fit"], ["zoom", "Zooms"]], gap.drag, "What dragging does", (v) => {
        gap.drag = v as "fit" | "zoom";
        host.redraw();
      })),
      field("Fit from (eV)", from),
      field("to (eV)", to),
    );
    if (gap.range) form.append(el("button", { type: "button", className: "quiet", onclick: fresh }, "Suggest a range"));
  }

  function gapResult(): void {
    const list = gapTraces();
    if (!list.length) return say("This needs an absorption, transmittance or reflectance trace.");
    const t = pick(gap.trace, list);
    const range = gapRange(t);
    const { transition, base } = gap;
    const r = taucReport(t, transition, range, base);
    if (!r) return say("The plot doesn\u2019t rise in this range. Drag across a straight, rising part, or type another range.");
    if (range && !gap.range) say("The range was suggested by the program. Look at the plot, then drag across the part you judge to be straight.");
    show(`${t.name}, Tauc plot (${transition}, allowed)`, r, { key: `gap ${t.id}`, traces: [t] });
  }

  /** The Tauc plot. */
  function taucView(): View | null {
    if (!gapTraces().length) return null;
    const t = pick(gap.trace, gapTraces());
    const p = tauc(t, gap.transition);
    const range = gapRange(t);
    const series: Series[] = [{ label: t.name, ...host.look(t), ...p }];
    const edge = range && fitEdge(p, range, gap.base);
    const real = edge !== null && isGap(edge, gap.transition);
    if (edge) {
      const line = (from: number, to: number, m: number, c: number) => ({ x: Float64Array.of(from, to), y: Float64Array.of(m * from + c, m * to + c) });
      const over = range[1] + 0.25 * (range[1] - range[0]);
      series.push({ label: real ? `Fit, E_{g} = ${edge.gap.toFixed(2)} eV` : "Fit", color: "#191919", dash: "3 2", ...line(edge.gap, over, edge.line.slope, edge.line.intercept) });
      if (edge.base) series.push({ label: "Baseline", color: "#6b7280", dash: "1 2", ...line(edge.base.range[0], edge.gap, edge.base.line.slope, edge.base.line.intercept) });
    }
    // without a gap the whole plot is shown, to see where the absorption begins
    const view: [number, number] | undefined = real && range ? [Math.max(p.x[0], edge.gap - 0.4), Math.min(p.x[p.x.length - 1], range[1] + Math.max(0.35, 0.5 * (range[1] - range[0])))] : undefined;
    return { series, yLabel: TAUC_LABEL[gap.transition], range, view, ownUnit: true, from: [t], caption: `Tauc plot of [sample] in [solvent] for a ${gap.transition}, allowed transition.${real && range ? ` The dashed line is a linear fit from ${range[0].toFixed(2)} to ${range[1].toFixed(2)} eV, extrapolated to ${edge.base ? "the baseline" : "zero"} at ~{E}_{g} = ${edge.gap.toFixed(2)} eV.` : ""}`, hint: gap.drag === "fit" ? "Drag across the straight part of the edge to fit it. Double-click to see the whole plot." : undefined };
  }

  /* ---------- quantum yield ---------- */

  /** The way that was used last. */
  let yields: "yield" | "sphere" = "yield";
  const way = () =>
    field("Measured", choice([["yield", "Against a reference dye"], ["sphere", "In an integrating sphere"]], tool === "sphere" ? "sphere" : "yield", "How the quantum yield was measured", (v) => {
      yields = v as typeof yields;
      if (tool !== yields) open(yields);
    }));

  function yieldForm(): void {
    form.append(way());
    const em = emissions();
    if (em.length < 2) return;
    // the files often say at which wavelength they were excited
    const said = new Set(em.map((t) => t.fixed));
    if (qy.excitation === "" && said.size === 1 && em[0].fixed !== undefined) qy.excitation = String(em[0].fixed);
    const abs = absorptions();
    const rows = (list: Dilution[], role: string) =>
      list.map((d, i) => {
        const which = list.length > 1 ? `${role} ${i + 1}` : role;
        const value = el("span", { className: "small" });
        // one that was set to something else since is no choice any more
        const [light, dark] = [em.some((t) => t.id === d.emission), abs.some((t) => t.id === d.absorption)];
        const source = choice([["", "Type a value"], ...options(abs)], dark ? String(d.absorption) : "", `Absorbance of ${which}`, (v) => {
          d.absorption = v ? Number(v) : undefined;
          render();
        });
        const row = el(
          "div",
          { className: "dilution" },
          field("Emission", choice([["", "Choose\u2026"], ...options(em)], light ? String(d.emission) : "", `Emission of ${which}`, (v) => {
            const e = em.find((t) => String(t.id) === v);
            // with the absorbance of the sample before, the yield would be wrong and look right
            const next = e && solutionOf(e, abs);
            list[i] = { emission: e?.id, absorption: next?.absorption ?? (d.emission === undefined ? d.absorption : undefined), typed: d.typed };
            render();
          })),
          field("Absorbance", source),
        );
        if (!dark) row.append(field("Value", number(d.typed, `Absorbance value of ${which}`, (v) => (d.typed = v))));
        else row.append(value);
        if (list.length > 1) {
          const remove = el("button", { type: "button", className: "remove", onclick: () => (list.splice(i, 1), render()) }, "\u00d7");
          remove.setAttribute("aria-label", `Remove ${which}`);
          row.append(remove);
        }
        return row;
      });
    const more = (list: Dilution[]) => el("button", { type: "button", className: "quiet", onclick: () => (list.push({ typed: "" }), render()) }, "Add another dilution");
    const nSample = number(qy.n, "Refractive index of the sample's solvent", (v) => (qy.n = v));
    const nRef = number(qy.nRef, "Refractive index of the reference's solvent", (v) => (qy.nRef = v));
    const phi = number(qy.phi, "Quantum yield of the reference", (v) => (qy.phi = v));
    const solvent = choice([["", "Choose\u2026"], ...SOLVENTS.map(([s]): [string, string] => [s, s])], qy.solvent, "Solvent of the sample", (v) => {
      qy.solvent = v;
      nSample.value = qy.n = String(SOLVENTS.find(([s]) => s === v)?.[1] ?? "");
      result();
    });
    const standard = choice([["", "Choose\u2026"], ...STANDARDS.map((s): [string, string] => [s.name, `${s.name} in ${s.solvent}`]), ["other", "Another reference"]], qy.standard, "Reference", (v) => {
      qy.standard = v;
      const s = STANDARDS.find((q) => q.name === v);
      phi.value = qy.phi = s ? String(s.phi) : "";
      nRef.value = qy.nRef = s ? String(s.n) : "";
      result();
    });
    form.append(
      el(
        "div",
        { className: "fields" },
        field("Excitation (nm)", number(qy.excitation, "Excitation wavelength in nm", (v) => (qy.excitation = v))),
        field("Integrate from (nm)", number(qy.from, "Integrate from, in nm", (v) => (qy.from = v), "start")),
        field("to (nm)", number(qy.to, "Integrate to, in nm", (v) => (qy.to = v), "end")),
        check("Subtract a straight line between the ends of the range", qy.background, (on) => {
          qy.background = on;
          result();
        }),
      ),
      el("fieldset", {}, el("legend", {}, "Sample"), el("div", { className: "fields" }, field("Solvent", solvent), field("Refractive index", nSample)), ...rows(qy.sample, "sample"), more(qy.sample)),
      el("fieldset", {}, el("legend", {}, "Reference"), el("div", { className: "fields" }, field("Reference", standard), field("Its quantum yield", phi), field("Refractive index", nRef)), ...rows(qy.reference, "reference"), more(qy.reference), openReference()),
    );
  }

  /** The files of a reference dye are needed for the number, and have no place on the figure. */
  function openReference(): HTMLElement {
    const picker = el("input", { type: "file", multiple: true, hidden: true, id: "reference-files", onchange: () => void host.openAside([...picker.files!]) });
    return el("div", { className: "row" }, el("button", { type: "button", className: "quiet", id: "open-reference", onclick: () => picker.click() }, "Open files of a reference"), picker, el("span", { className: "small" }, "They stay off the figure, as traces do that you untick in the list."));
  }

  function yieldResult(): void {
    if (emissions().length < 2) {
      say("This needs an emission trace of your sample and one of a reference dye, with the absorbance of both at the excitation wavelength.");
      if (emissions().length) answer.append(openReference());
      const b = el("button", { type: "button", id: "example-yield" }, "Try simulated data");
      b.onclick = () => {
        const first = Math.max(0, ...host.traces().map((t) => t.id));
        host.add(exampleYield());
        const [a, e, ar, er] = host.traces().filter((t) => t.id > first).map((t) => t.id);
        Object.assign(qy, { excitation: "480", solvent: "Toluene", n: "1.4969", standard: "Rhodamine 6G", phi: "0.95", nRef: "1.3614", sample: [{ emission: e, absorption: a, typed: "" }], reference: [{ emission: er, absorption: ar, typed: "" }] });
        render();
      };
      answer.append(b);
      return;
    }
    const o = yieldInput(qy, host.traces());
    if (typeof o === "string") return say(o);
    show(`Relative quantum yield of ${o.sample[0].emission.name}`, yieldFrom(o), { key: `yield ${qy.sample[0].emission}`, traces: o.behind });
  }

  /** Where a peak is, in words. */
  const placeOf = (tool: Tool, at: number, t: Trace): string => PLACES[tool]?.(at) ?? (tool === "peaks" ? `${t.xUnit === "nm" || t.xUnit === "cm-1" || t.xUnit === "raman" ? at.toFixed(0) : String(Number(at.toPrecision(4)))}${UNITS[t.xUnit] ? ` ${UNITS[t.xUnit]}` : ""}` : "");

  /** The settings of a tool as the user left them. Those for diffraction are kept in one of its three tools. */
  const rawOf = (t: Tool): object => stateOf(t === "xpeaks" || t === "pattern" ? "crystals" : t);

  /** The traces that are being measured away from the page. */
  let subject: Trace[] = [];
  let second: ReturnType<typeof createMeasure> | undefined;
  const aside = () => (second ??= createMeasure(el("section"), { ...host, traces: () => subject, all: () => subject, range: () => undefined, view: () => null, tool: () => null, redraw() {}, opened() {}, measured() {}, whole() {}, quick() {}, placed() {}, add() {} }));

  /** Make a measurement of these traces away from the page: what came of it, or why nothing did. */
  function measured(t: Tool, state: object, of: Trace[]): Made | string {
    subject = of;
    try {
      return aside().measure(t, state);
    } finally {
      subject = [];
    }
  }

  /** What came of the measurements that are kept, so that a long fit isn't done again each time the text is written. */
  const known = new Map<string, Made | string>();
  /** All that an answer depends on. The looks of a trace don't count, but its name is told. The lowest contour is set on the figure. */
  const signOf = (k: Kept) => lineOf([k.tool, k.group, k.state, host.unit(), host.traces().map((t) => [{ ...t, color: 0, slot: 0, style: 0 }, t.plane && host.least(t)])]);

  /** Make a measurement again of the same traces, as they are now, or say why that can't be done any more. */
  function remade(k: Kept): Made | string {
    let made: Made | string = GONE;
    host.within(k.group, () => {
      const all = host.traces();
      if (k.of ? !all.some((t) => t.id === k.of![0]) : !all.length) return;
      const sign = signOf(k);
      made = known.get(sign) ?? measured(k.tool as Tool, structuredClone(k.state) as object, all);
      if (known.size > 200) known.clear();
      known.set(sign, made);
    });
    // let to itself, TypeScript doesn't see that it was changed in there
    const m = made as Made | string;
    if (typeof m === "string") return m;
    const now = m.traces.map((t) => t.id);
    // some of its traces may have come or gone, such as repeats, but no other one may have taken the place of one
    if (k.of?.some((id) => !now.includes(id)) && now.some((id) => !k.of!.includes(id))) return GONE;
    k.of ??= now;
    return m;
  }

  /** Where this measurement is among those that are kept. A band can have moved since, and what can't be made again is known by what it was. */
  const whereKept = (m: Kept): number => kept.findIndex((k) => {
    if (k.tool !== m.tool || k.group !== m.group) return false;
    const now = remade(k);
    return (typeof now === "string" ? k.key : now.key) === m.key;
  });
  /** Whose numbers these are: those of the sample that the title names, or else what it says was compared. */
  const whose = ({ title = "", traces }: Pick<Made, "title" | "traces">): string => {
    const names = [...new Set(traces.map((t) => (t.loop === undefined ? t.name : curveName(t.name))))].filter((n) => title.includes(n));
    return names.length === 1 ? names[0] : title;
  };
  /** Results go with their trace. */
  const stillThere = (k: Kept) => !k.of || host.all().some((t) => t.id === k.of![0]);

  const many = more === "strict" ? null : createMany(more.card, {
    traces: host.traces,
    beside: () => host.traces().filter((t) => t.kind === "irf"),
    attempt(t, state, of) {
      const m = measured(t as Tool, state, of);
      return typeof m === "string" ? { results: [], doubts: [], failed: m } : { results: m.report.table ?? m.report.results, doubts: m.report.cautions, method: m.report.written.method, excited: m.report.written.excited };
    },
    show(t, state) {
      setState(t as Tool, structuredClone(state));
      if (tool !== t) open(t as Tool);
      else again();
      root.scrollIntoView({ block: "start" });
    },
    compares: (t) => isPhoton(t.xUnit) || t.xUnit === "raman" || t.kind === "chrom" || isSorption(t.kind) || isSizing(t.kind) || isCounted(t),
    compare(counting, others) {
      const set = own.series.state() as { values: Record<number, string> };
      // an empty box leaves a sample out, and can be filled in again
      const values = Object.entries(set.values).filter(([id, v]) => v !== "" || !counting.some((t) => t.id === Number(id)));
      this.show("series", { ...set, kind: counting[0].kind, values: Object.fromEntries([...values, ...others.map((t) => [t.id, ""])]) });
    },
    add: host.add,
    name: (t) => TOOLS.find(([k]) => k === t)?.[1] ?? t,
    where: (t, at, of) => placeOf(t as Tool, at, of),
    unitName: (u) => UNITS[u] ?? "",
    told: () => host.measured(),
    page: more.page,
  });

  const parts: Parts = { host, strict: more === "strict", form, answer, field, check, number, pick, options, wholeNames, say, show, cut, refresh: result, again, rebuild: render };
  const map = mapTool(parts);
  const elements = elementsTool(parts);
  const runs = runsTool(parts);
  const redox = redoxTools(parts);
  const heat = heatTool(parts);
  const weight = weightTool(parts);
  const scatter = scatterTools(parts);
  const gases = gasTools(parts);
  const impeded = impedanceTools(parts);
  const powder = diffractionTools(parts);
  const shifts = nmrTools(parts);
  const cross = crossTool(parts, shifts.names);
  const diffusion = diffusionTool(parts);
  const own: Record<Own, ToolPanel> = { sphere: sphereTool(parts, way), cross, diffusion, runs, redox: redox.peaks, rates: redox.rates, tafel: tafelTool(parts), battery: batteryTool(parts), device: deviceTool(parts), heat, weight, sizes: scatter.sizes, cumulants: scatter.cumulants, zeta: scatter.zeta, ...gases, ...impeded, bands: bandTool(parts), formula: formulaTool(parts), dots: dotsTool(parts), g: gTool(parts), life: lifetimeTool(parts), elements, states: statesTool(parts), atoms: atomsTool(parts), xpeaks: powder.peaks, crystals: powder.crystals, pattern: powder.pattern, signals: shifts.signals, lines: shifts.lines, amount: shifts.amount, series: seriesTool(parts, runs), transfer: transferTool(parts), map };
  const isOwn = (t: Tool | null): t is Own => t !== null && t in own;
  const other = () => (isOwn(tool) ? own[tool] : null);

  /** Where a band of this trace is now that was at a place before, if it is still there. */
  function nowAt(t: Trace): (at: number) => number | undefined {
    // looked for once a band was chosen, as that takes a while in a long trace
    let now: number[] | undefined;
    return (at) => bandAt((now ??= isInfrared(t) ? bandsOf(t).map((b) => b.at) : findFeatures(t).map((f) => f.at)), at, (v) => v, 0.02 * (t.x[t.x.length - 1] - t.x[0]));
  }

  /** The numbers of these traces changed, so bands that were chosen on them are now the nearest ones that are left. */
  function moved(which: Trace[]): void {
    for (const t of which) {
      const nearest = nowAt(t);
      const mine = named.filter((q) => q.id === t.id).flatMap((q) => nearest(q.at) ?? []);
      named = [...named.filter((q) => q.id !== t.id), ...[...new Set(mine)].map((at) => ({ id: t.id, at }))];
      const again = <T extends object, K extends keyof T>(o: T, trace: K, at: K) => {
        if ((o[trace] as unknown) === t.id && o[at] !== undefined) (o[at] as unknown) = nearest(o[at] as unknown as number);
      };
      again(peaks, "trace", "at");
      again(stokes, "abs", "absAt");
      again(stokes, "em", "emAt");
    }
  }

  /* ---------- saved work ---------- */

  const isTool = (t: unknown): t is Tool => TOOLS.some(([k]) => k === t);

  /** The settings of a tool. For a measurement of these traces, they say which ones, and don't leave it to be chosen. */
  function stateOf(t: Tool, of?: Trace[]): object {
    if (t === "peaks") return { ...peaks, ...(of && { trace: of[0].id, at: peaks.at ?? mainBand(of[0]), named: named.filter((q) => q.id === of[0].id).map((q) => q.at) }) };
    if (t === "stokes") return { ...stokes, ...(of && { abs: of[0].id, em: of[1].id }) };
    if (t === "gap") return { ...gap, ...(of && { trace: of[0].id }) };
    return t === "yield" ? tidy(qy) : own[t].state(of);
  }

  const mainBand = (t: Trace): number | undefined => (isInfrared(t) ? strongest(bandsOf(t)).at : mainFeature(t, peakRows(t, peaks.background))?.feature.at);

  function setState(t: Tool, saved: unknown): void {
    if (isOwn(t)) return own[t].load(saved);
    if (t === "peaks") Object.assign(peaks, { trace: undefined, at: undefined });
    if (t === "stokes") Object.assign(stokes, blank().stokes);
    if (t === "gap") Object.assign(gap, { trace: undefined, range: undefined });
    taken({ peaks, stokes, gap, yield: qy }[t], t === "yield" && !isYield(saved ?? {}) ? undefined : saved);
    // the bands that are ticked belong to the figure, except for a measurement on its own
    const ticked = (saved as { named?: unknown } | undefined)?.named;
    if (t === "peaks" && more === "strict") named = host.traces().filter((q) => q.id === peaks.trace && Array.isArray(ticked)).flatMap((q) => (ticked as number[]).flatMap((v) => nowAt(q)(v) ?? []).map((at) => ({ id: q.id, at })));
  }

  /** `shared` adds what belongs to the whole figure: the measurements in the methods text. */
  function save(shared = true): object {
    return { tool, named, many: many?.save(), ...(shared && { kept: kept.filter(stillThere) }), state: Object.fromEntries(TOOLS.map(([t]) => [t, stateOf(t)])) };
  }

  /** Put saved settings back, and the measurements that had been added to the methods text. */
  function load(saved: unknown): void {
    const s = (saved ?? {}) as { tool?: unknown; named?: unknown; kept?: unknown; many?: unknown; state?: Record<string, unknown> };
    many?.load(s.many, (t) => isTool(t) && ONE.has(t));
    const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((q) => typeof q === "object" && q !== null) : []);
    named = list(s.named).filter((q): q is { id: number; at: number } => typeof q.id === "number" && typeof q.at === "number");
    const ids = (v: unknown) => Array.isArray(v) && v.length > 0 && v.every((id) => typeof id === "number");
    kept.push(...list(s.kept).flatMap((m): Kept[] => (isTool(m.tool) ? [{ tool: m.tool, group: String(m.group), state: m.state, ...(ids(m.of) && { of: m.of as number[] }), ...(typeof m.key === "string" && { key: m.key }) }] : [])));
    // older versions didn't say of which traces they are, which has to be known before one of these is removed
    for (const k of kept) if (!k.of) remade(k);
    for (const [t] of TOOLS) setState(t, s.state?.[t]);
    tool = isTool(s.tool) ? s.tool : null;
    // the figure can need the text of this measurement before its panel is on screen
    if (plotted() && host.traces().length) work();
  }

  /** Go over to another panel of the figure, or to a new one, and hand back the state of this one. */
  function swap(next: MeasureState = blank()): MeasureState {
    const was = { tool, current, named, peaks, stokes, gap, qy, many: many?.swap(next.many), own: Object.fromEntries(Object.entries(own).map(([k, t]) => [k, t.swap(next.own[k as Own])])) };
    ({ tool, current, named, peaks, stokes, gap, qy } = next);
    return was;
  }

  return {
    render,
    colours,
    /** Make a measurement with these settings: what came of it, or why nothing did. */
    measure(t: Tool, state: object): Made | string {
      [tool, found] = [t, null];
      try {
        setState(t, state);
        work();
      } catch (e) {
        return `This went wrong: ${(e as Error).message}`;
      }
      const r = found as Report | null;
      return r ? { ...current!, report: r } : answer.querySelector("p")?.textContent || "Nothing was found.";
    },
    labels,
    references: (unit: XUnit, wavelength: number): Reference[] => powder.references(unit, wavelength),
    spans: (plotted: { trace: Trace; points: Points }[]): Span[] => shifts.spans(plotted),
    /** The lines behind what was measured on chromatograms, voltammograms and curves of thermal analysis. */
    unders: (plotted: { trace: Trace; points: Points & { shift?: number } }[]): Under[] => (plotted.some((q) => isHeat(q.trace.xUnit)) ? [...heat.unders(plotted), ...weight.unders(plotted)] : (plotted[0]?.trace.xUnit === "V" ? redox.peaks : runs).unders(plotted)),
    /** What is written on curves of thermal analysis or on those of particles, "temperatures in \u00b0C". */
    labelling: (plotted: Trace[]): string => [heat.says(plotted), weight.says(plotted), scatter.says(plotted)].filter(Boolean).join(", and "),
    nmrMarked: () => shifts.marked(),
    /** Names of cross peaks, and lines at coefficients of diffusion. */
    spots: (): PlaneSpot[] => cross.spots(),
    kinds: (): NonNullable<PlaneLayer["marks"]> => diffusion.kinds(),
    /** A place on a map was clicked, which means something while its tool is open. */
    pointed(x: number, y: number): void {
      if (tool === "cross") cross.pointed(x, y);
      if (tool === "diffusion") diffusion.pointed(x, y);
    },
    /** The circuits fitted to the impedance spectra on the figure, while that tool is open, and the part that is fitted. */
    fits: () => (tool === "circuit" ? impeded.circuit.fits() : []),
    fitted: () => (tool === "circuit" ? impeded.circuit.part() : undefined),
    readingAt(t: Trace, f: number): void {
      if (tool === "circuit") impeded.circuit.pointed(t, f);
    },
    /** The crystals whose lines are under the plot. */
    chosen: () => powder.chosen(),
    chooseCrystals: (names: string[]) => powder.choose(names),
    moved,
    /** The settings of all tools, for another panel that takes over traces of these kinds. Of the tables it gets those that are about them. */
    along(kinds: Set<string>): { many: unknown[] } {
      return { ...structuredClone(save(false)), tool: null, many: (many?.save() ?? []).filter((k) => kinds.has(k.kind)) } as { many: unknown[] };
    },
    save,
    load,
    swap,
    /** The plot that takes the figure's place while the tool is open, if it has one. */
    view: () => (tool === "gap" ? taucView() : (other()?.view() ?? null)),
    tool: () => tool,
    /** The name of the open tool, if its own plot takes the place of the figure. A map is a way to draw the traces, and is chosen as such. */
    instead: () => (tool && tool !== "map" && (tool === "gap" ? taucView() : other()?.view()) ? TOOLS.find(([t]) => t === tool)![1] : undefined),
    dragFits: () => (tool === "gap" ? gap.drag === "fit" : (other()?.dragFits() ?? false)),
    /** What dragging does now, in the words of the menu in the form. */
    dragDoes: () => form.querySelector<HTMLSelectElement>('[aria-label="What dragging does"]')?.selectedOptions[0]?.text ?? "",
    close: () => tool && open(tool),
    /** Open the map or the surface, of the scan that this trace belongs to where one is given. It can open by itself, without a press on a button. */
    showMap(style?: Style, of?: Trace, pressed = true): void {
      map.show(style, of);
      if (tool === "map") again();
      else open("map", pressed);
    },
    /** How spectra are drawn together, while that is open, and whether they can be. */
    mapStyle: () => (tool === "map" ? map.style() : null),
    canMap: () => map.possible(),
    /** The measurement that the figure itself shows. Its traces can have changed while another panel was on screen. */
    onFigure(): Made[] {
      const of = (current?.traces ?? []).flatMap((t) => host.traces().find((o) => o.id === t.id) ?? []);
      if (!tool || !current || !plotted() || of.length < current.traces.length) return [];
      const m = remade({ tool, group: host.group(), state: stateOf(tool, of) });
      return typeof m === "string" ? [] : [m];
    },
    /** Measurements to describe: the ones that were added, and those that the figure itself shows. `lost` are those that can't be made any more. */
    written(shown: Made[]): { written: Written[]; traces: Trace[]; lost: Lost[] } {
      const all = host.all();
      kept = kept.filter(stillThere);
      const lost: Lost[] = [];
      const list = new Map<string, Made>();
      for (const k of kept) {
        const m = remade(k);
        if (typeof m !== "string") list.set(m.key, m);
        else lost.push({ what: `${TOOLS.find(([t]) => t === k.tool)![1]}, ${all.find((t) => t.id === k.of?.[0])?.name ?? "?"}`, why: m, forget: () => void (kept = kept.filter((o) => o !== k)) });
      }
      for (const m of shown) if (!list.has(m.key)) list.set(m.key, m);
      const tables = many?.written();
      // an answer from before an undo knows the traces as they were then
      const now = (traces: Trace[]) => traces.flatMap((t) => all.find((o) => o.id === t.id) ?? []);
      const told = (m: Made): Written => {
        const { report: { written: w, cautions }, traces } = m;
        // the text lists all infrared bands and NMR signals, and the numbers on the page are those of the one that was looked at last
        const values = /^(bands|nmr) /.test(m.key) ? [] : valueRows(whose(m), m.report);
        return { ...w, doubts: cautions, values, from: now(traces), ...(w.excited && { excited: { ...w.excited, of: now(traces.filter((t) => w.excited!.of.includes(t))) } }) };
      };
      return { written: [...[...list.values()].map(told), ...(tables?.written ?? [])], traces: [...[...list.values()].flatMap((m) => now(m.traces)), ...(tables?.traces ?? [])], lost };
    },
    /** Fit a range that was dragged across the plot. */
    dragged(range: [number, number]): void {
      if (other()) return other()!.dragged(range);
      gap.range = range;
      again();
    },
    reset(): void {
      for (const t of Object.values(own)) t.reset();
      many?.reset();
      kept = [];
      if (tool) open(tool);
      // the light and the solvent of these samples say nothing about the next ones
      ({ named, peaks, stokes, gap, qy } = blank());
    },
  };
}
