import { toCsv, type Sheet } from "../core/csv";
import { renderFigure, wrap, type FigureOptions, type FrameStyle, type Geometry, type LegendPlace, type Reference, type Series } from "../core/figure";
import { barCaption, errorOf, quantityIn, isStack, layBars, meanOf, type BarOptions, type BarStyle, type BarTrace, type ErrorBars } from "../core/bars";
import { againstPotential, KIND_NAME, list as words, measures, unitNow, mixed, ramanLabel, unlike, yLabel } from "../core/labels";
import { LINES, ordered, rampOf, slot } from "../core/palette";
import { hostsOf, insetFont, insetSize, letterOf, letterOn, panelSize, placeOf, renderPanels, type Figure, type Inset, type Layout, type Letters } from "../core/panels";
import { withScans } from "../core/scan";
import { packPicture, packSpectrum, unpackPicture, unpackSpectrum } from "../core/pack";
import type { Board } from "../core/notes";
import { renderPlate, type Plate } from "../core/plate";
import { setDpi } from "../core/png";
import { writeTiff } from "../core/tiffout";
import { treated, trusted, type ShowAs } from "../core/infrared";
import { asNmr, nucleusText } from "../core/nmr";
import { hasNmr, windowOf, without } from "../core/nmrsignals";
import { inShort, setPrep } from "../core/prepare";
import { divide, normaliser, stackStep, toUnit, valueAt, type Normalise } from "../core/process";
import { calculated, RADIATION, radiationOf } from "../core/powder";
import { TUBES } from "../core/scattering";
import { isPercent } from "../core/tauc";
import type { Crystal } from "../core/lattice";
import { curveName, firstWays, sweepsApart } from "../core/sweeps";
import type { Kind, Spectrum, XUnit } from "../core/types";
import { canWide, convertX, COPPER, family, groupOf, isAngle, isHeat, isNmr, isOhm, isPhoton, isTime, isWide, X_LABEL } from "../core/units";
import { axisName } from "../core/series";
import { isSizing, partWith } from "../core/sizing";
import { AMOUNTS, inAmounts, isSorption, type Amount } from "../core/adsorption";
import { heatLabel, isThermal } from "../core/thermal";
import { readWork, writeWork, type Aside, type Parked, type Plot, type Work } from "../core/work";
import { AMPERES, ampsLabel, asElectric, fittingUnit, GIVEN, isDensity, isElectric, isMeasured, voltsLabel } from "../core/currents";
import { exampleCv } from "../example-cv";
import { exampleDsc, exampleTga } from "../example-heat";
import { exampleGas } from "../example-gas";
import { exampleImpedance } from "../example-eis";
import { exampleSizes } from "../example-sizes";
import { example, exampleCd, exampleDecay, exampleInfrared, exampleRuns, exampleScan } from "../example";
import type { Micrograph } from "../core/micrograph";
import { exampleAfm } from "../example-afm";
import { exampleMicrographs, exampleXrays } from "../example-micrographs";
import { exampleXrd } from "../example-xrd";
import { exampleNmr } from "../example-nmr";
import { exampleNmr2d } from "../example-nmr2d";
import { openFile, openFolders, readPasted, type About, type Opened } from "../readers";
import { leafOfText, leavesOf, readBy, wayFor, type Leaf } from "../readers/byhand";
import { folderOf, runFiles, toldApart } from "../readers/chromatography";
import { nmrFolders } from "../readers/nmr";
import { looksLikeMolfile } from "../readers/molecule";
import { asIsotherm } from "../readers/isotherm";
import { asParticles } from "../readers/particles";
import { chosenAgain, type Choice } from "../readers/sets";
import { timeUnit } from "../core/lifetime";
import { xrdPeaks } from "../core/xrdpeaks";
import { piecesInPng } from "../core/pieces";
import { version } from "../../package.json";
import { guideFor } from "./guide";
import { createJump } from "./jump";
import { addCrystals, ownCrystals, setCrystals } from "./book";
import { createChemistry } from "./chemistry";
import { chooseTraces } from "./choose";
import { barTables, choice, el, nameBox, rich, segment, segments } from "./dom";
import { createBars, emptyBars } from "./bars";
import { barsIn } from "../readers/table";
import { plusMinus } from "../core/sizes";
import { createDrafts } from "./drafts";
import { createHistory } from "./history";
import { createInsets, SIZES } from "./insets";
import { createLooks, type Look } from "./looks";
import { scansIn, STYLES, type Style } from "./map";
import { createMeasure, type MeasureState } from "./measure";
import { createMicrographs, type MicrographState } from "./micrographs";
import { sayUnit } from "./charges";
import { createPrepare } from "./prepare";
import { PRINTING, printDrawing } from "./print";
import { filesIn } from "./folders";
import { createNmrSteps, nmrInShort, place } from "./nmrsteps";
import { createImpedances } from "./impedances";
import { askHow, forgetFor, keptWays } from "./reading";
import { createPlanes, isPlane, planeGroupName } from "./planes";
import { planeInShort } from "../core/planetext";
import { createNotes, type NoteItem } from "./notes";
import type { Remember, View } from "./panel";
import { createPlaneSteps } from "./planesteps";
import { isRaster, readRaster } from "./raster";
import { createStructures, type Item } from "./structures";
import { styleOf } from "./style-of";
import { symbols } from "./symbols";
import type { Trace } from "../core/trace";
import { createWriteup } from "./writeup";
import type { Shown } from "../core/writeup";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const input = (id: string) => $<HTMLInputElement>(id);
const select = (id: string) => $<HTMLSelectElement>(id);

let traces: Trace[] = [];
let nextId = 1;
/** Which group of traces is plotted; spectra and decays cannot share an axis. */
let group = "photon";
let unit: XUnit = "nm";
let range: [number, number] | undefined;
/** Where the data began and ended when somebody typed only the other end of the axis. */
let untyped: [number?, number?] = [];
let normalise: Normalise = "none";
/** Once the user has chosen how to normalise, the program stops choosing for them. */
let normaliseChosen = false;
let geometry: Geometry | null = null;
/** What notes can stand on: the plot, or the picture. */
let board: Board | null = null;
let drawn: Series[] = [];
/** The rows of lines under the plot. */
let under: Reference[] = [];
/** The parts of the vertical axes that the user chose, by how the traces were scaled then: the numbers mean nothing in another scale. */
let heights: Record<string, [number, number]> = {};
/** Ids of the traces that are measured on an axis of their own on the right. */
let onRight = new Set<number>();
/** The part of the horizontal axis that is left out. */
let gap: { unit: XUnit; part: [number, number] } | undefined;
/** What was typed for it so far, while one end is missing. */
let halfGap = ["", ""];
/** How the other tabs were left. */
let parked: Record<string, Parked> = {};
/** The traces whose look is being changed in the list. */
const styling = new Set<number>();
/** A figure at its printed size. */
type Paper = Pick<Figure, "svg" | "widthCm" | "heightCm">;

/** Controls that each panel of a figure has for itself. The others hold for the whole figure. */
const BAR_CONTROLS = ["bars-as", "bars-error", "bars-order", "bars-dots", "bars-values", "bars-each"];
const PLANE_CONTROLS = ["plane-low", "plane-down", "plane-diagonal", "plane-over", "plane-beside"];
const OHM_CONTROLS = ["ohms", "equal", "decades"];
const OWN_CONTROLS = [...BAR_CONTROLS, ...PLANE_CONTROLS, ...OHM_CONTROLS, "as", "amps", "exo", "flat", "stack", "spacing", "log", "jacobian", "marks", "colors", "legend", "strip", "xlabel", "ylabel", "at", "rlabel", "tint", "above", "xstep", "ystep", "tall", "xlog", "taken"];
const SHARED_CONTROLS = ["size", "ratio", "font", "line", "dpi", "columns", "letters", "frame", "grid"];
/** What controls stand at that are missing from work saved before they were there. */
const NEWER: Controls = { exo: "auto", amps: "auto", "plane-low": "0", "plane-down": true, "plane-diagonal": true, "plane-over": "auto", "plane-beside": "auto", ohms: "auto", equal: true, decades: false, "bars-as": "group", "bars-error": "auto", "bars-order": "given", "bars-dots": true, "bars-values": false, "bars-each": false, marks: "auto", rlabel: "", tint: true, above: "", xstep: "", ystep: "", frame: "box", grid: false, tall: "1", xlog: true, taken: "auto" };
type Controls = Record<string, string | boolean>;

/** Settings of a panel that isn't on screen, while something is worked out for it. */
let borrowed: Controls | null = null;

/** The panels of the figure, once there are two. The one at hand has its state in the variables above and on the page. */
let panels: { wide: boolean; state: PanelState | null; /** Drawn small inside the panel before it. */ inset?: Inset }[] = [];
let active = 0;
/** Is the panel at hand as wide as the figure? */
let wideNow = false;
/** Show all panels together, instead of the one at hand. */
let whole = false;
const several = () => panels.length > 1;
/** Panels that stand beside each other, and not in one another. */
const beside = () => panels.filter((p, i) => !p.inset || !i).length;
/** The letter of a panel in the text. An inset has that of the panel around it. */
const letterAt = (i: number) => letterOf(placeOf(panels, i), layout().letters);

/** Something was typed or chosen since the last save. Only opening files doesn't count: that is quickly done again. */
let unsaved = false;
const val = (id: string): string => (borrowed ? String(borrowed[id] ?? "") : input(id).value);
const on = (id: string): boolean => (borrowed ? borrowed[id] === true : input(id).checked);

const GROUP_NAME: Record<string, string> = { photon: "Spectra", infrared: "Infrared", raman: "Raman", ns: "Decays", keV: "EDX", xrd: "XRD", min: "Chromatograms", V: "Voltammetry", heat: "Thermal analysis", mins: "Against time", size: "Particle sizes", lag: "Correlograms", mV: "Zeta potential", "p/p0": "Gas adsorption", kPa: "Gas uptake", ohm: "Impedance", name: "Bar charts", image: "Micrographs", other: "Other" };
const UNIT_NAME: Record<XUnit, string> = { nm: "nm", eV: "eV", "cm-1": "cm\u207b\u00b9", raman: "Raman shift", ns: "ns", us: "\u03bcs", ms: "ms", min: "min", keV: "keV", "2theta": "2\u03b8", q: "q", ppm: "ppm", V: "V", C: "\u00b0C", K: "K", mins: "min (oven)", size: "diameter, nm", lag: "delay, \u03bcs", mV: "mV", "p/p0": "p/p\u2080", kPa: "kPa", ohm: "Nyquist", Hz: "Bode", name: "names", other: "unknown" };
/** NMR spectra are grouped by their nucleus. */
const groupName = (g: string): string => (g === VOLTS && traces.filter((t) => t.xUnit === "V").every((t) => t.kind === "iv") ? "Current and voltage" : isNmr(g) ? `${g.slice(4)} NMR` : isPlane(g) ? planeGroupName(g) : GROUP_NAME[g]);

const inGroup = () => traces.filter((t) => groupOf(t) === group);
const shown = () => inGroup().filter((t) => t.visible);
/** Micrographs are a group of their own beside the kinds of traces. */
const IMAGE = "image";
/** So are values that belong to names. */
const BARS = "name";
/** Voltammograms, and the currents of devices against their voltage. */
const VOLTS = "V";
/** Impedance spectra, in their plane or against the frequency. */
const OHM = "ohm";
const anything = () => traces.length > 0 || micrographs.count() > 0;
/** Is there anything of the kind that the panel at hand shows? */
const filled = () => (group === IMAGE ? micrographs.count() > 0 : inGroup().length > 0);
const firstGroup = () => (traces.length ? groupOf(traces[0]) : IMAGE);
/** The plot of a tool that takes the place of the figure. */
const ownView = (): View | null => (group === IMAGE ? micrographs.view() : group === BARS ? barsView() : (measure.view() ?? (isPlane(group) ? planes.view() : group === OHM ? impedances.view() : null)));

/** Maps of shifts against shifts, or against how fast molecules move. */
const planes = createPlanes({
  shown: () => shown(),
  all: () => traces,
  color: (t) => look(t).color,
  value: (id) => val(id),
  on: (id) => on(id),
  range: () => range,
  height: () => heights[`left|${group}`],
  zoom(x, y) {
    range = x;
    const { [`left|${group}`]: _, ...rest } = heights;
    heights = y ? { ...rest, [`left|${group}`]: y } : rest;
    unsaved = true;
    draw();
  },
  spots: () => measure.spots(),
  marks: () => measure.kinds(),
  pointed: (x, y) => measure.pointed(x, y),
});

const impedances = createImpedances({
  shown: () => shown(),
  look: (t) => look(t),
  value: (id) => val(id),
  on: (id) => on(id),
  unit: () => unit,
  range: () => range,
  height: () => heightOf("left"),
  zoom(x, y) {
    range = x;
    setHeight("left", y);
    unsaved = true;
    draw();
  },
  span: () => geometry && { x: Math.abs(geometry.xRange[1] - geometry.xRange[0]), y: Math.abs(geometry.yRange[1] - geometry.yRange[0]) },
  fits: () => measure.fits(),
  part: () => measure.fitted(),
  fitting: () => measure.dragFits(),
  pointed: (t, f) => measure.readingAt(t, f),
});
/** What the numbers on the axes are divided by, and so those in the boxes for their ends, as for k\u03a9. */
const perNow = (): number => (group === OHM && !measure.view() ? impedances.per() : 1);

/** The series of a bar chart as they are to be drawn, with the settings for all of them. */
function barsNow(): { traces: BarTrace[]; options: BarOptions } {
  const list = shown();
  const ramp = rampOf(val("colors"));
  return {
    traces: list.map((t) => ({ label: t.name, color: look(t).color, cells: t.cells ?? [], given: t.given, right: rightOf(t), style: t.style })),
    options: {
      as: val("bars-as") as BarStyle,
      error: val("bars-error") as ErrorBars,
      order: val("bars-order") as BarOptions["order"],
      dots: on("bars-dots"),
      values: on("bars-values"),
      ...(on("bars-each") && list.length === 1 && { colors: (i, n) => (val("colors") === "distinct" ? slot(i).color : ordered(i, n, ramp)) }),
    },
  };
}

/** A bar chart takes the place of the usual plot, as the plots of the tools do. */
function barsView(): View | null {
  const list = shown();
  const { traces: of, options: o } = barsNow();
  const { names, series } = layBars(of, o);
  if (!names.length) return null;
  const titleOf = (right: boolean) => {
    const mine = list.filter((t) => rightOf(t) === right);
    return shared(mine.map((t) => t.yTitle)) || (mine.length === 1 ? mine[0].name : "");
  };
  const two = list.some(rightOf) && !isStack(o.as);
  const across = shared(list.map((t) => t.xTitle));
  const [yLabel, right] = [titleOf(false), two ? titleOf(true) : undefined];
  const cut = (heightOf("left")?.[0] ?? 0) > 0 || (two && (heightOf("right")?.[0] ?? 0) > 0);
  const bars = o.as !== "points" && o.as !== "line";
  return {
    series,
    names,
    xLabel: across,
    yLabel: o.as === "share" ? "Share (%)" : yLabel || "Value",
    right,
    ownUnit: true,
    ...(o.as === "share" && series.every((s) => s.y.every((v) => !(v < 0))) && { yRange: [0, 100] as [number, number] }),
    view: [0.5, names.length + 0.5],
    from: list,
    title: `${val("ylabel") || yLabel || "Values"} of ${names.slice(0, 12).join(", ")}${names.length > 12 ? " and others" : ""}${series.length > 1 ? `, for ${series.map((s) => s.label).join(", ")}` : ""}`,
    hint: "The numbers are in the table below, where you can change them.",
    warning: !bars ? undefined : on("log") ? "Bars on a logarithmic axis have no natural beginning, so only their ends can be compared. Points show the same without that." : cut ? "The axis doesn\u2019t start at zero, so the lengths of the bars can\u2019t be compared. Points show the same without that." : undefined,
    caption: barCaption(of, o, { across: val("xlabel") || across, up: val("ylabel") || yLabel, right: right && (val("rlabel") || right) }) + (two ? ` The axis on the right is for ${words(list.filter(rightOf).map((t) => (t.name === t.yTitle ? `the ${quantityIn(t.name)}` : t.name)))}.` : ""),
  };
}

/** What infrared traces are drawn as. Files in absorbance and in transmittance can only be compared in absorbance. */
function showAs(): ShowAs {
  const chosen = val("as") as ShowAs;
  return chosen === "recorded" && mixed(shown().map((t) => t.kind)) ? "absorbance" : chosen;
}

/** A trace as it is drawn, before its units and scale change. */
function drawnAs(t: Trace): Trace {
  if (isSorption(t.kind)) return { ...t, ...inAmounts(t, takenNow()) };
  if (t.kind === "dsc") return exoNow() === "down" ? { ...t, y: t.y.map((v) => -v) } : t;
  if (group === "infrared") return treated(t, showAs(), on("flat"));
  if (group !== "xrd" || !on("flat") || t.calculated) return t;
  const { under } = xrdPeaks(t);
  return { ...t, y: t.y.map((v, i) => v - under[i]) };
}
/** Angles are for the X-rays of the first pattern on the figure, in Å. */
const waveNow = (): number => (group === "xrd" ? radiationOf(shown().find((t) => !t.calculated) ?? shown()[0] ?? {}).first : COPPER);
/** The unit that amounts of gas are given in: cm\u00b3 for a surface, by custom, and mmol for what a gas is stored or parted with. */
const takenNow = (): Amount => {
  const chosen = val("taken");
  return AMOUNTS.includes(chosen as Amount) ? (chosen as Amount) : group === "kPa" ? "mmol/g" : "cm3/g";
};
/** Points for a small table, whose readings are measurements of their own, and lines for scans. */
function marksOf(t: Trace): Series["marks"] {
  const chosen = val("marks");
  if (chosen === "points" || chosen === "both") return chosen;
  // each reading of an isotherm took some minutes to settle
  if (chosen !== "line" && isSorption(t.kind) && t.x.length <= 150) return "both";
  return chosen !== "line" && t.xUnit === "other" && t.x.length <= 40 ? "points" : undefined;
}
const stacked = () => on("stack") && !on("log") && !ownView() && shown().length > 1 && !split();

/** Sizes and delays run over many powers of ten, so their axis is logarithmic unless the user wants it otherwise. That of an isotherm can be. */
const acrossLog = () => canWide(unit) && on("xlog");

/** Curves of thermal analysis, against temperature or against time. */
const thermal = () => group === "heat" || group === "mins";
const heats = () => (thermal() && !ownView() ? shown().filter((t) => t.kind === "dsc") : []);
/** Which way heat that is set free points: as the user wants it, or as the program of the instrument draws it. */
function exoNow(): "up" | "down" {
  const chosen = val("exo");
  const all = heats();
  return chosen === "up" || chosen === "down" ? chosen : all.length && all.every((t) => t.exo === "down") ? "down" : "up";
}
/** The title of a vertical axis for curves of thermal analysis, or nothing where they are of several kinds. */
function thermalTitle(mine: Trace[]): string | undefined {
  if (!mine.length || !mine.every((t) => t.kind === mine[0].kind)) return undefined;
  const [{ kind }] = mine;
  if (kind === "dsc") return normalise === "none" && !unlike(mine) ? heatLabel(unitNow(mine[0]), exoNow()) : `${yLabel(["dsc"], normalise)}, exo ${exoNow()}`;
  return kind === "dtg" && unit === "K" ? yLabel(["dtg"], normalise).replace("\u00b0C", "K") : undefined;
}
/** Mass is on the left and what else a thermobalance gives on the right, until the user chooses. */
function toSides(fresh: Trace[]): void {
  if (!thermal()) return;
  const slopes = fresh.filter((t) => t.kind === "dtg" && shown().includes(t));
  if (slopes.length && shown().some((t) => t.kind === "tga")) {
    // a figure has two vertical axes, so the slope takes the place of the heat flow
    for (const t of shown()) if (t.kind !== "tga" && t.kind !== "dtg") t.visible = false;
    for (const t of slopes) onRight.add(t.id);
  }
  if (shown().some((t) => onRight.has(t.id))) return;
  const first = (["tga", "dsc", "temp"] as const).find((k) => shown().some((t) => t.kind === k));
  const other = (["dsc", "dtg", "temp"] as const).find((k) => k !== first && shown().some((t) => t.kind === k));
  if (other && fresh.some((t) => shown().includes(t))) for (const t of shown()) if (t.kind === other) onRight.add(t.id);
}

/** Is this trace measured on the right? That takes others on the left. */
function rightOf(t: Trace): boolean {
  return onRight.has(t.id) && (group === BARS || !ownView()) && shown().some((o) => !onRight.has(o.id));
}
/** Are there two vertical axes? */
const split = () => shown().some(rightOf);
/** Do traces on one axis measure different things? */
const clash = () => (group === BARS ? differ() : [false, true].some((side) => unlike(shown().filter((t) => rightOf(t) === side))));
/** Do the series of a bar chart on one axis have different titles, such as a yield and a lifetime? */
const differ = () => !isStack(val("bars-as") as BarStyle) && [false, true].some((side) => new Set(shown().filter((t) => rightOf(t) === side).map((t) => t.yTitle ?? "")).size > 1);

/** The unit that the currents of these traces are drawn in, or null where they have none, or are scaled. */
function ampsOf(mine: Trace[]): string | null {
  if (normalise !== "none" || !mine.length || !mine.every(isMeasured) || unlike(mine)) return null;
  const chosen = val("amps");
  if (Object.hasOwn(AMPERES, chosen)) return chosen;
  let highest = 0;
  for (const t of mine) for (const v of t.y) if (Math.abs(v) > highest) highest = Math.abs(v);
  return fittingUnit(highest, isDensity(mine[0]));
}
/** On a logarithmic axis a current is drawn without its sign. */
const unsigned = () => group === VOLTS && on("log");
/** The title of a vertical axis for currents. */
function currentTitle(mine: Trace[]): string {
  const [u, dense] = [ampsOf(mine), mine.length > 0 && mine.every(isDensity)];
  const title = normalise !== "none" || unlike(mine) ? yLabel(mine.map((t) => t.kind), normalise, false, mine.map(unitNow)) : ampsLabel(u, dense);
  return unsigned() ? `Absolute ${lower(title)}` : title;
}

/** Says how the vertical axis is scaled now. */
function scaleNow(): string {
  if (isPlane(group)) return ownView()?.scale ?? group;
  // the plane and the frequencies have nothing in common, and an axis in k\u03a9 is the same as one in \u03a9
  if (group === OHM && !measure.view()) return `${OHM} ${unit}`;
  if (group === BARS) return [BARS, isStack(val("bars-as") as BarStyle) ? val("bars-as") : "", on("log") ? "log" : ""].join("|");
  const own = ownView();
  const rescaled = isPhoton(unit) && on("jacobian") && shown().some((t) => t.kind === "emission");
  return [own ? (measure.tool() ?? "own") : group, normalise, normalise === "at" ? val("at") : "", group === "infrared" ? showAs() : "", on("flat") ? "flat" : "", stacked() ? `apart ${val("spacing")}` : "", on("log") ? "log" : "", rescaled || own ? unit : "", Number(val("tall")) !== 1 && isNmr(group) ? `tall ${val("tall")}` : "", group === VOLTS && !own ? [false, true].map((side) => ampsOf(shown().filter((t) => rightOf(t) === side))).join("/") : "", heats().length ? `exo ${exoNow()}` : "", !own && shown().some((t) => isSorption(t.kind)) ? takenNow() : ""].filter((q, i) => i < 8 || q).join("|");
}
const heightOf = (side: "left" | "right"): [number, number] | undefined => heights[`${side}|${scaleNow()}`];
function setHeight(side: "left" | "right", part: [number, number] | undefined): void {
  const { [`${side}|${scaleNow()}`]: _, ...rest } = heights;
  heights = part ? { ...rest, [`${side}|${scaleNow()}`]: part } : rest;
}
/** The part that is left out of what is in view. */
function goneNow(): [number, number] | undefined {
  const part = gapNow();
  return part && !(range && (part[1] <= range[0] || part[0] >= range[1])) ? part : undefined;
}
/** The part that the user left out, in the unit of the figure. Plots of the tools show all. */
function gapNow(): [number, number] | undefined {
  if (!gap || ownView() || group === IMAGE) return;
  const { unit: of, part } = gap;
  if (of === unit) return part;
  if (groupOf({ x: Float64Array.of(1), xUnit: of, kind: "emission" }) !== groupOf({ x: Float64Array.of(1), xUnit: unit, kind: "emission" })) return;
  return part.map((v) => convertX(v, of, unit, waveNow())).sort((a, b) => a - b) as [number, number];
}

/** Scale traces that measure different things, until the user chooses. Infrared traces are converted instead. */
function chooseScale(): void {
  const both = shown().some((t) => t.calculated) && shown().some((t) => !t.calculated);
  if (group === BARS) normalise = "none";
  // how tall NMR peaks are says nothing from one spectrum to the next
  else if (!normaliseChosen) normalise = both || (isNmr(group) && shown().length > 1) || (group !== "infrared" && clash()) ? "max" : "none";
}

/** Tools with a plot of their own. */
const OWN_PLOT: ReadonlySet<string> = new Set(["gap", "bands", "g", "life", "pattern", "series", "transfer", "map", "rates", "bet", "micro", "pores", "check", "circuit"]);
/** The horizontal axis of those for gas adsorption and impedance, where the usual one is something else. */
const AXIS_OF: Record<string, XUnit> = { bet: "p/p0", micro: "other", pores: "size", check: "Hz", circuit: "Hz" };

/** The settings of the ordinary figure, kept while a tool's own plot takes its place. */
let kept: Aside | null = null;

function restore(): void {
  if (!kept) return;
  putAside(kept);
  kept = null;
}

/** The settings of the ordinary figure that a tool's own plot, or another tab, has differently. */
const asideNow = (): Aside => ({ unit, range, log: input("log").checked, xlabel: input("xlabel").value, ylabel: input("ylabel").value, marks: isStyle(select("marks").value) ? "auto" : select("marks").value, xstep: input("xstep").value, ystep: input("ystep").value, xlog: input("xlog").checked });

function putAside(a: Aside): void {
  ({ unit, range } = a);
  input("log").checked = a.log;
  input("xlog").checked = a.xlog ?? isWide(a.unit);
  input("xlabel").value = a.xlabel;
  input("ylabel").value = a.ylabel;
  if ([...select("marks").options].some((o) => o.value === a.marks)) select("marks").value = a.marks!;
  input("xstep").value = a.xstep ?? "";
  input("ystep").value = a.ystep ?? "";
}

/** Make way for a tool's own plot, once it has something to plot. Until then the figure stays as it is. */
function makeWay(): void {
  const tool = measure.tool();
  if (kept || tool === null || !OWN_PLOT.has(tool) || !measure.view()) return;
  kept = asideNow();
  // the unit of `axisOf`: the shapes of bands are simple against energy
  if (tool === "gap" || (tool === "bands" && group === "photon")) unit = "eV";
  if (tool === "bands" && group === "infrared") unit = "cm-1";
  if (tool === "pattern") unit = "2theta";
  if (tool === "transfer") unit = "nm";
  if (AXIS_OF[tool]) [unit, input("xlog").checked] = [AXIS_OF[tool], isWide(AXIS_OF[tool])];
  range = undefined;
  input("log").checked = tool === "life";
  input("xlabel").value = input("ylabel").value = input("xstep").value = input("ystep").value = "";
}

const measure = createMeasure($("measure"), {
  traces: inGroup,
  all: () => traces,
  measured() {
    writeup.render();
    // what is told in the text can be undone too, although the figure stays the same
    past.note();
    drafts.note();
  },
  look: (t) => look(t as Trace),
  redraw: () => {
    controls();
    draw();
  },
  placed: (t, by, name, should) => {
    place(t, by, name, should);
    treatedAgain([t]);
  },
  opened: restore,
  unit: () => unit,
  group: () => group,
  within(g, work) {
    const before = group;
    group = g;
    try {
      work();
    } finally {
      group = before;
    }
  },
  add: (spectra) => {
    add(spectra);
    update();
  },
  range: () => range,
  least: (t) => planes.least(t),
  view: () => geometry && { x: Math.abs(geometry.xRange[1] - geometry.xRange[0]), y: Math.abs(geometry.yRange[1] - geometry.yRange[0]) },
  tool: () => measure.tool(),
  whole: () => (range = undefined),
  quick,
}, {
  card: $<HTMLDetailsElement>("many"),
  page: {
    async open(files, like) {
      const from: { name: string; traces: Trace[] }[] = [];
      const same: typeof following = { choice: choices.get(like.source) };
      following = same;
      await open(files, (fresh, name) => {
        prepare.like(like, fresh.filter((t) => sameKind(t, like)));
        if (fresh.length) from.push({ name, traces: fresh });
        else if (!lost.some((l) => l.name === name)) lost.push({ name, why: "No trace was taken from it" });
      }).finally(() => (following = undefined));
      return { lost, from, after: same.used };
    },
    prepare(like, which) {
      prepare.like(like, which.flatMap(waysOf));
      measure.moved(which);
      unsaved = true;
      update();
    },
    changed: () => (unsaved = true),
    save: (name, text) => download(new Blob(["\ufeff", text], { type: "text/csv" }), name),
    reveal(t) {
      const ways = waysOf(t);
      if (ways.some((o) => o.visible)) return;
      for (const o of ways) o.visible = true;
      chooseScale();
      update();
    },
  },
});

/** Draw nothing but the figure again, while something on it moves. */
function quick(): void {
  if (whole || !board) return;
  const { series, options, plate } = build();
  if (plate) {
    const { body, geometry: g } = renderPlate(plate, options);
    $("figure").innerHTML = wrap(body, { ...options, background: false }, g.width, g.height, plate.title); // every piece of text in it is escaped by renderPlate
    board = g;
    return;
  }
  const r = renderFigure(series, options);
  geometry = board = r.geometry;
  $("figure").innerHTML = r.svg; // every piece of text in it is escaped by renderFigure
}

/** What was chosen from files that hold many traces, by the names of the files. */
const choices = new Map<string, Choice>();
/** While files are added to a table, the same is chosen from each. */
let following: { choice?: Choice; used?: string } | undefined;

/** Files that were opened last and gave nothing, with the reason. */
let lost: { name: string; why: string }[] = [];

/** Is this trace like another one, or can it be, where the file only made the program guess? */
function sameKind(t: Trace, like: Trace): boolean {
  // a table without headings can only be the same thing if it covers about the same range
  const [a, b] = [t, like].map(({ x }) => [Math.min(x[0], x[x.length - 1]), Math.max(x[0], x[x.length - 1])]);
  const both = Math.min(a[1], b[1]) - Math.max(a[0], b[0]);
  if (t.kind !== like.kind && t.kind === "other" && both > 0.5 * Math.max(a[1] - a[0], b[1] - b[0]) && kindsFor(t).some(([k]) => k === like.kind)) asKind(t, like.kind);
  if (t.kind === like.kind && t.xUnitGuessed && t.xUnit !== like.xUnit && family(t.xUnit) === family(like.xUnit)) t.xUnit = like.xUnit;
  return t.kind === like.kind && family(t.xUnit) === family(like.xUnit);
}

/** NMR spectra were taken from their signals again, so their numbers are new ones. */
function treatedAgain(which: Trace[]): void {
  unsaved = true;
  if (which.some((t) => t.visible) && !shown().length) setGroup(groupOf(which[0]));
  update();
}
const planeSteps = createPlaneSteps($<HTMLDetailsElement>("plane-steps"), { traces: inGroup, changed: treatedAgain, quick, beside: () => planes.beside() });
const nmrSteps = createNmrSteps($<HTMLDetailsElement>("nmr-steps"), { traces: inGroup, changed: treatedAgain, quick });

/** Is this a way of drawing many spectra together, and not one by one? */
const isStyle = (v: string): v is Style => STYLES.some(([s]) => s === v);

const prepare = createPrepare($<HTMLDetailsElement>("prepare"), {
  traces: inGroup,
  all: () => traces,
  changed(which) {
    measure.moved(which);
    update();
  },
  add(...s) {
    add(s);
    update();
  },
});

const structures = createStructures({
  redraw: () => draw(),
  changed: () => {
    unsaved = true;
    update();
  },
  quiet: () => leave(),
  plot: () => plotNamed(),
  letterPt: () => letterPt() * 0.92,
});

/** What stands on the figure, for what belongs only to that: a kind of traces, or the plot of a tool. */
function plotNamed(): string {
  return measure.view() ? measure.tool()! : group === OHM && !impedances.inPlane() ? `${OHM} Hz` : group;
}

/** Size of the letters in the panel at hand. */
const letterPt = () => {
  const f = Number(input("font").value) || 8;
  return panels[active]?.inset && active ? insetFont(f) : f;
};

const notes = createNotes({
  redraw() {
    unsaved = true;
    draw();
  },
  quick() {
    quick();
    notes.overlay(board);
  },
  changed() {
    unsaved = true;
    notes.list();
    draw();
  },
  quiet: () => leave(),
  plot: () => (group === IMAGE ? micrographs.stand() : plotNamed()),
  picture: () => group === IMAGE && !micrographs.view(),
  unit: () => unit,
  wave: () => waveNow(),
  scale: () => (group === IMAGE ? "picture" : scaleNow()),
  letterPt: () => letterPt() * 0.92,
  free(width, height) {
    if (!geometry) return null;
    const { series, options } = build();
    const b = renderFigure(series, { ...options, drawings: [...(options.drawings ?? []), { svg: "", width, height }] }).geometry;
    const at = b.drawings.at(-1);
    // the plot may have grown to make space, so the place is one on the plot and not on the paper
    return at && geometry ? [at.x + width / 2, geometry.top + ((at.y + height / 2 - b.top) / (b.bottom - b.top)) * (geometry.bottom - geometry.top)] : null;
  },
  summit() {
    const g = geometry;
    const s = drawn.find((q) => !q.right);
    if (!g || !s) return null;
    let best = -1;
    for (let i = 0; i < s.x.length; i++) if (s.x[i] >= g.xRange[0] && s.x[i] <= g.xRange[1] && !(g.gone && s.x[i] > g.gone[0] && s.x[i] < g.gone[1]) && Number.isFinite(s.y[i]) && (best < 0 || s.y[i] > s.y[best])) best = i;
    return best < 0 ? null : [g.px(s.x[best]), g.py(s.y[best])];
  },
});

const micrographs = createMicrographs($("pictures"), $("analyse"), $("styling"), $<HTMLCanvasElement>("plate"), $("sketch"), $("tip"), {
  paper: $("paper"),
  redraw() {
    unsaved = true;
    draw();
  },
  update(changed = true) {
    unsaved ||= changed;
    update();
  },
  measured: () => writeup.render(),
  front() {
    whole = false;
    if (group !== IMAGE) setGroup(IMAGE);
  },
  switched: () => (range = undefined),
  others: () => panels.flatMap((p, i) => (i !== active && p.state?.view.group === IMAGE ? [p.state.micrographs] : [])),
  beside: (fill) => addPanel(fill),
  problem,
  offer: (text, label, undo) => offer(text, label, async () => undo()),
});

/** What the caption and the methods need to know about the panel at hand. */
function told(i: number): Shown {
  const { options, own, plate, series } = build();
  const list = own ? own.from : shown();
  const rights = own ? [] : shown().filter(rightOf);
  return {
    letter: letterAt(i),
    inset: several() && i > 0 && panels[i].inset !== undefined,
    part: own || group === IMAGE ? undefined : range,
    right: rights.length ? rights : undefined,
    gone: goneNow(),
    shaded: notes.unnamed("part"),
    boxes: notes.unnamed("box"),
    circles: notes.unnamed("ring"),
    // on a plot they often stand beside a text that says it
    arrows: plate ? notes.unnamed("arrow") : 0,
    ...(plate && { plate: { crop: plate.crop, part: plate.part } }),
    traces: list,
    unit,
    normalise: own ? "none" : normalise,
    at: val("at") === "" ? undefined : Number(val("at")),
    rescaled: !own && on("jacobian") && list.some((t) => t.kind === "emission" && t.xUnit !== unit),
    strip: options.strip,
    labelled: !own && options.labels!.length > 0,
    structures: plate ? [] : structures.names(),
    own: group === IMAGE ? micrographs.caption(plate) : own?.caption,
    together: own?.map !== undefined || own?.scene !== undefined,
    xrays: !own && group === "keV",
    powder: group === "xrd" ? { references: own ? [] : measure.chosen(), wavelength: waveNow() } : undefined,
    infrared: !own && group === "infrared",
    converted: own ? undefined : (["absorption", "transmittance"] as const).find((k) => list.some((t) => t.kind !== k && drawnAs(t).kind === k)),
    thermal: !own && thermal() ? { ...(heats().length && { exo: exoNow() }), labels: measure.labelling(list) } : undefined,
    particles: !own && list.some((t) => isSizing(t.kind)) ? { labels: measure.labelling(list) } : undefined,
    gas: !own && list.some((t) => isSorption(t.kind)) ? { hollow: list.some((t) => t.down) && series.some((s) => s.marks) } : undefined,
    flat: !own && (group === "infrared" || group === "xrd") && on("flat"),
    nmr: !own && isNmr(group) ? { ...measure.nmrMarked(), ...(Number(val("tall")) > 1 && { cut: true }) } : undefined,
    stacked: stacked(),
  };
}

const writeup = createWriteup($<HTMLDetailsElement>("writeup"), {
  shown: () => (several() ? each(told) : told(0)),
  measured() {
    const behind: Trace[] = [];
    const onFigure: Remember[] = [];
    const plotted: ReturnType<typeof micrographs.onFigure> = [];
    const pictures: NonNullable<ReturnType<typeof micrographs.current>>[] = [];
    each(() => {
      behind.push(...(measure.view()?.from ?? shown()));
      // the spectra drawn along the edges of a map were measured too
      if (!measure.view() && isPlane(group)) behind.push(...planes.beside().filter((t) => t !== undefined));
      onFigure.push(...measure.onFigure());
      const picture = group === IMAGE ? micrographs.current() : undefined;
      if (!picture) return;
      plotted.push(...micrographs.onFigure());
      pictures.push(picture);
    });
    const { written, traces: used } = measure.written(onFigure);
    const more = micrographs.written(plotted, pictures);
    return { written: [...written, ...more.written], traces: [...new Set([...behind, ...used])], about: more.about };
  },
  async figure() {
    const f = figureNow(Number(select("dpi").value), several());
    const alt = new DOMParser().parseFromString(f.svg, "image/svg+xml").querySelector("title")?.textContent ?? "Figure";
    return { png: new Uint8Array(await (await png(Number(select("dpi").value), f)).arrayBuffer()), widthCm: f.widthCm, heightCm: f.heightCm, alt };
  },
  save(blob, ext) {
    download(blob, `figure.${ext}`);
    unsaved = false;
  },
});

const chemistry = createChemistry($("page-chemistry"), $<HTMLDialogElement>("draw"), {
  changed() {
    unsaved = true;
    drafts.note();
  },
  png,
  download,
  onFigure(s, name) {
    turn("figure");
    structures.put(s, name);
  },
  figure: () => traces.length > 0,
  offer: (text, label, undo) => offer(text, label, async () => undo()),
  save: async () => {
    await saveWork();
    unsaved = false;
    return workName;
  },
  open: () => input("file").click(),
});

/* ---------- the two pages ---------- */

type Page = "figure" | "chemistry";
const jump = createJump($("jump"));
const pageNow = (): Page => (location.hash === "#chemistry" ? "chemistry" : "figure");

/** What to do with a mouse, said for a finger where that is all there is. */
const forFingers = (hint: string): string => (matchMedia("(pointer: coarse)").matches ? hint.replace(", or hold Shift to zoom to a box", "").replaceAll("Double-click", "Double-tap") : hint);

/** Show the page that the address names. */
function turned(): void {
  const page = pageNow();
  $("page-figure").hidden = page !== "figure";
  $("page-chemistry").hidden = page !== "chemistry";
  for (const a of $("pages").querySelectorAll("a")) {
    if (a.hash === (page === "figure" ? "#spectra" : "#chemistry")) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  if (page === "chemistry") chemistry.show();
  jump.shown(page === "figure" && !$("settings").hidden);
  help();
}
/** "Help" leads to the page of the guide that fits what is on screen. */
function help(): void {
  $<HTMLAnchorElement>("help").href = guideFor(pageNow() === "chemistry" ? "chemistry" : anything() ? group : "");
}
function turn(to: Page): void {
  if (to === pageNow()) return;
  location.hash = to === "figure" ? "#spectra" : "#chemistry";
  turned();
}
addEventListener("hashchange", turned);

/** Where to say something: on the page that is on screen. */
const messages = () => (pageNow() === "figure" ? $("problems") : chemistry.problems);

/* ---------- opening files ---------- */

/** Files that hold a molecule and not a spectrum. */
const MOLECULE = /\.(mol|sdf|mdl|smi)$/i;
const DRAWN = /\.(mol|sdf|mdl|smi|cdx|cdxml)$/i;
/** Structures go on the figure, if there is one, and otherwise on the page of equations and structures. */
const toChemistry = () => pageNow() === "chemistry" || !traces.length;

/** Kinds of maps of which one was shown since files were last opened. */
let mapped = new Set<string>();
function add(found: Spectrum[]): void {
  whole = false;
  const first = !inGroup().length;
  // two curves of one name in what was opened are still two
  const spectra = found.flatMap((s, i) => sweepsApart(s).map((q) => (q.loop === undefined ? q : { ...q, loop: `${q.loop} ${nextId + (s.sweeps ? i : 0)}` })));
  const names = new Map([...new Set(spectra.flatMap((s) => s.scan ?? []))].map((n) => [n, freeName(n)]));
  const from = traces.length;
  /** Kinds that have the axis on the right to themselves. What is opened now joins them. */
  const there = new Set(traces.filter((t) => onRight.has(t.id)).map((t) => measures(t.kind, unitNow(t))));
  for (const t of traces) if (!onRight.has(t.id) && t.visible) there.delete(measures(t.kind, unitNow(t)));
  for (const s of spectra) if (s.xUnit !== "name" && there.has(measures(s.kind, s.yUnit))) onRight.add(nextId + spectra.indexOf(s));
  // maps on top of one another are hard to read, so the first of the new ones is shown alone
  for (const s of following ? [] : spectra) {
    if (!s.plane && !s.dosy) continue;
    const g = groupOf(s);
    if (mapped.has(g)) s.hidden = true;
    else for (const t of traces) if (groupOf(t) === g) t.visible = false;
    mapped.add(g);
  }
  for (const s of spectra) traces.push({ ...s, ...(s.scan !== undefined && { scan: names.get(s.scan) }), id: nextId++, visible: !s.hidden && !following });
  // what goes into a table leaves the figure as it is
  if (following) return;
  if (first || spectra.every((s) => groupOf(s) !== group)) setGroup(groupOf(spectra[0]));
  toSides(traces.slice(from));
  chooseScale();
  spread(traces.slice(from));
}

/** Draws traces that were just put on the plot so that they can be told apart. */
function spread(fresh: Trace[]): void {
  // NMR spectra on top of one another can't be read
  if (isNmr(group) && shown().length > 1 && fresh.some((t) => groupOf(t) === group)) input("stack").checked = true;
  // nobody wants to see a hundred lines on top of one another
  const scan = fresh.find((t) => t.scan !== undefined && t.visible && groupOf(t) === group);
  if (scan) measure.showMap(undefined, scan);
}

/** A name that no other scan has. */
function freeName(name: string, own: Trace[] = []): string {
  const used = new Set(traces.filter((t) => !own.includes(t)).map((t) => t.scan));
  let free = name;
  for (let n = 2; used.has(free); n++) free = `${name} (${n})`;
  return free;
}

const bareName = (file: string) => file.replace(/\.[^.]+$/, "");
/** Files with the settings of a picture that is in another file. */
let asides: { file: string; about: About }[] = [];
/** The first picture that came from the files being opened. Saved work says itself which ones it shows. */
let newest: number | undefined;

/** `taken` hears of the traces of each file, before they are drawn. */
async function open(given: Iterable<File>, taken?: (fresh: Trace[], name: string) => void): Promise<void> {
  // the files of an NMR experiment are only of use together
  const all = [...given].map((file) => ({ path: file.webkitRelativePath || file.name, file, read: async () => new Uint8Array(await file.arrayBuffer()) }));
  const { folders } = nmrFolders(all);
  const inFolders = new Set(folders.flatMap((f) => f.files.map((q) => q.path)));
  // what else lies in such a folder are notes and pictures of the same spectra
  const others = all.filter((f) => !inFolders.has(f.path) && !(folders.length && f.path.includes("/") && !/\.(jdf|jdx|dx)$/i.test(f.path)));
  const { wanted, empty } = runFiles(others.map((f) => f.path));
  // structures last, so that they find the figure that was opened with them
  const list = others.filter((f) => wanted.has(f.path)).sort((a, b) => Number(DRAWN.test(a.file.name)) - Number(DRAWN.test(b.file.name)));
  /** Where each chromatogram came from. */
  const runs = new Map<Trace, string | undefined>();
  const had = micrographs.count();
  const busyPanel = several() && group === IMAGE && had > 0 ? micrographs.current() : undefined;
  asides = [];
  newest = undefined;
  mapped = new Set();
  $("problems").replaceChildren();
  chemistry.problems.replaceChildren();
  lost = [];
  const busy = document.createElement("p");
  busy.className = "small";
  messages().append(busy);
  if (folders.length) {
    busy.textContent = folders.length > 1 ? `Reading ${folders.length} NMR experiments\u2026` : "Reading\u2026";
    const from = folders.length > 1 ? "these folders" : folders[0].path.split("/").slice(-2).join("/") || "The NMR files";
    try {
      const o = await openFolders(folders);
      await take(o, from);
      for (const w of ("left" in o && o.left) || []) problem(w);
    } catch (e) {
      problem(`${from.charAt(0).toUpperCase()}${from.slice(1)}: ${(e as Error).message}`);
    }
    update();
  }
  for (const name of empty) problem(`${name}: there is no chromatogram in this folder that can be read here (.ch, .uv, .ms or .cdf). Export it from the program of the instrument as AIA (.cdf) or as text.`);
  let drawn = performance.now();
  for (const [i, { file: f, path }] of list.entries()) {
    const was = new Set(traces);
    busy.textContent = list.length > 1 ? `Reading ${i + 1} of ${list.length}\u2026` : "Reading\u2026";
    try {
      const kept = /\.png$/i.test(f.name) ? piecesInPng(new Uint8Array(await f.arrayBuffer())) : null;
      if (kept) await take({ pieces: kept }, f.name);
      else if (MOLECULE.test(f.name)) {
        if (!toChemistry()) await structures.read(await f.text(), bareName(f.name));
        else {
          await chemistry.addText(await f.text(), bareName(f.name));
          turn("chemistry");
        }
      } else if (isRaster(f)) await take({ pictures: [await readRaster(f)] }, f.name);
      else await takeFile({ name: f.name, bytes: async () => new Uint8Array(await f.arrayBuffer()) });
    } catch (e) {
      problem(`${f.name}: ${(e as Error).message}`);
      lost.push({ name: f.name, why: (e as Error).message });
    }
    taken?.(traces.filter((t) => !was.has(t)), f.name);
    for (const t of traces) if (t.kind === "chrom" && !was.has(t)) runs.set(t, folderOf(path));
    // the list can't have two of one name, and there is no use in drawing it before all are there
    if (i === list.length - 1) for (const [t, name] of toldApart([...runs].map(([t, folder]) => ({ t, folder })))) t.name = name;
    // with many files, most of the time would go into drawing those that came before
    if (i < list.length - 1 && performance.now() - drawn < 500) continue;
    update();
    drawn = performance.now();
  }
  busy.remove();
  // the first of several, unless this panel of the figure has its picture already
  if (newest !== undefined) micrographs.showing(busyPanel && micrographs.all().includes(busyPanel) ? busyPanel.id : newest);
  for (const { file, about } of asides) {
    const bare = bareName(file).toLowerCase();
    const belongs = (source: string) => bareName(source).toLowerCase() === bare || (/\.emi$/i.test(file) && bareName(source).toLowerCase().startsWith(`${bare}_`));
    const mine = micrographs.all().filter((p) => belongs(p.source));
    for (const p of mine) micrographs.tellAbout(p, about);
    if (!mine.length && !traces.some((t) => belongs(t.source))) problem(`${file} holds the settings of a picture. Open it together with the picture, which has the same name.`);
  }
  if (asides.length || newest !== undefined) update();
}

/* ---------- how a table was read ---------- */

/** A file that is open, to be read again. */
interface Source {
  name: string;
  bytes(): Promise<Uint8Array>;
  /** Does it hold lines or sheets that can be read by hand? */
  table?: boolean;
}
/** They stay as long as the page does. */
const files = new Map<number, Source>();
let nextFile = 1;
const leavesFrom = async (f: Source, bytes: Uint8Array): Promise<Leaf[] | null> => (f.name === PASTED ? [leafOfText(new TextDecoder().decode(bytes))] : leavesOf(bytes, f.name).catch(() => null));
const PASTED = "what you pasted";
const sourceOf = (f: Source): string => (f.name === PASTED ? "Pasted" : f.name);

/** Read a file, the way that the user said for an earlier one like it if there is one, and remember where the traces came from. */
async function takeFile(f: Source): Promise<void> {
  const bytes = await f.bytes();
  const was = new Set(traces);
  const kept = keptWays.all();
  const leaves = kept.length ? await leavesFrom(f, bytes) : null;
  const ways = leaves && wayFor(leaves, f.name, kept);
  const known = ways?.flatMap((w) => readBy(leaves!, w, sourceOf(f))) ?? [];
  let o: Opened;
  try {
    o = known.length ? { traces: known } : f.name === PASTED ? readPasted(new TextDecoder().decode(bytes)) : await openFile(bytes, f.name);
  } catch (e) {
    // a table that wasn't recognised can still be read with some help
    if (!(await leavesFrom(f, bytes))) throw e;
    f.table = true;
    files.set(nextFile, f);
    lost.push({ name: f.name, why: (e as Error).message });
    return void unread(f.name === PASTED ? `What you pasted couldn't be plotted. ${(e as Error).message.replace("in this file", "in it")}` : `${f.name}: ${(e as Error).message}`, nextFile++);
  }
  await take(o, f.name);
  if (!("traces" in o) && !("collection" in o)) return;
  const fresh = traces.filter((t) => !was.has(t));
  if (!fresh.length) return;
  f.table = fresh.some((t) => t.at) || (await leavesFrom(f, bytes)) !== null;
  files.set(nextFile, f);
  for (const t of fresh) t.opened = { file: nextFile, name: t.name, ...(known.length && { said: "before" as const }) };
  nextFile++;
}

/** Tell that a file couldn't be read, with a way to say how it should be. */
function unread(text: string, file: number): void {
  const p = problem(text);
  const b = el("button", { type: "button", className: "undo", onclick: async () => (await sayHow(file)) && p.remove() }, "Say how to read it");
  p.querySelector("span")!.append(" ", b);
}

/** Show how a file was read, and read it again as the user says. */
async function sayHow(file: number): Promise<boolean> {
  const f = files.get(file)!;
  let bytes: Uint8Array;
  try {
    bytes = await f.bytes();
  } catch {
    problem(`${f.name} can't be read any more. It was moved or changed since you opened it. Open it again.`);
    return false;
  }
  const leaves = await leavesFrom(f, bytes);
  if (!leaves) {
    problem(`${f.name} holds no table that can be read by hand.`);
    return false;
  }
  const from = (n: number) => traces.filter((t) => t.opened?.file === n);
  const mine = from(file);
  const ending = (s: string) => /\.[^.]*$/.exec(s.toLowerCase())?.[0];
  const others = [...files].filter(([n, o]) => n !== file && o.table && o.name !== PASTED && ending(o.name) === ending(f.name) && from(n).length);
  const guessed = mine.find((t) => t.xUnitGuessed);
  const remarks = [...(guessed ? [`The file doesn't say what the positions are. ${UNIT_NAME[guessed.xUnit] === "unknown" ? "They aren\u2019t known" : `${UNIT_NAME[guessed.xUnit]} is a guess`}.`] : []), ...mine.flatMap((t) => t.warnings)];
  const said = await askHow({ leaves, file: f.name, source: sourceOf(f), now: firstWays(mine), remarks, said: mine.some((t) => t.opened?.said), others: others.length, unitName: (u) => UNIT_NAME[u] });
  if (!said) return false;
  if (said === "auto") {
    forgetFor(leaves, f.name);
    const o = f.name === PASTED ? readPasted(new TextDecoder().decode(bytes)) : await openFile(bytes, f.name);
    const some = "traces" in o ? o.traces : "collection" in o ? (await chooseTraces(f.name, o.collection)).some : [];
    if (!some.length) return false;
    readAgain(file, mine, some);
  } else {
    const sheet = leaves[said.way.leaf].title;
    readAgain(file, sheet ? mine.filter((t) => !t.at || t.at.sheet === sheet) : mine, said.traces, "now");
    if (said.also && said.kept) {
      const strange: string[] = [];
      for (const [n, o] of others) {
        const more = await o.bytes().then((b) => leavesFrom(o, b)).catch(() => null);
        const same = more && wayFor(more, o.name, [said.kept])?.flatMap((w) => readBy(more, w, o.name));
        if (same?.length) readAgain(n, from(n), same, "now");
        else strange.push(o.name);
      }
      if (strange.length) problem(`Not like ${f.name}, and left as ${strange.length > 1 ? "they were" : "it was"}: ${strange.slice(0, 5).join(", ")}${strange.length > 5 ? ` and ${strange.length - 5} more` : ""}.`);
    }
  }
  if (!filled() && anything()) setGroup(firstGroup());
  unsaved = true;
  update();
  return true;
}

/** Put traces that were read again in the place of those that were there, with their looks and the names that the user gave them. */
function readAgain(file: number, old: Trace[], fresh: Spectrum[], said?: "now"): void {
  const key = (t: Trace) => [t.at?.sheet, t.at?.from, t.at?.y, t.down, t.cycle].join("|");
  // spectra one below the other stand in the same columns, and take turns
  const had = new Map<string, Trace[]>();
  for (const t of old) had.set(key(t), [...(had.get(key(t)) ?? []), t]);
  const first = traces.findIndex((t) => old.includes(t));
  traces = traces.filter((t) => !old.includes(t));
  const count = traces.length;
  add(withScans(fresh));
  const mine = traces.splice(count);
  for (const t of mine) {
    const was = had.get(key(t))?.shift();
    const name = t.name;
    if (was) {
      const renamed = was.opened && was.name !== was.opened.name;
      onRight.delete(t.id);
      Object.assign(t, { id: was.id, visible: was.visible, ...(was.slot !== undefined && { slot: was.slot }), ...(was.color && { color: was.color }), ...(was.style && { style: was.style }), ...(renamed && { name: was.name }) });
      // what was done to the readings still makes sense if they are of the same kind
      if (was.prep && was.kind === t.kind && was.xUnit === t.xUnit && was.yUnit === t.yUnit) setPrep(t, was.prep);
    }
    t.opened = { file, name, ...(said && { said }) };
  }
  traces.splice(first < 0 ? count : first, 0, ...mine);
  chooseScale();
}

/** Traces of a file that something was guessed about, left out of, or said about by the user. */
const inDoubt = (t: Trace): boolean => t.xUnitGuessed === true || t.warnings.length > 0 || t.opened?.said !== undefined || (t.kind === "other" && !t.yTitle && !t.cells);

/** The way to the window that shows how a file was read, in the row of its first trace in the list. */
function readingOf(t: Trace, always = false): HTMLElement | null {
  const file = t.opened && files.get(t.opened.file);
  if (!file?.table || t.cells) return null;
  const mine = inGroup().filter((o) => o.opened?.file === t.opened!.file);
  if (!always && (mine[0] !== t || !mine.some(inDoubt))) return null;
  const b = el("button", { type: "button", className: "quiet", onclick: () => void sayHow(t.opened!.file) }, "How it was read");
  b.setAttribute("aria-label", `How ${file.name} was read`);
  if (always) return b;
  return el("p", { className: "small done" }, ...(t.opened!.said === "before" ? ["Read the way you set for files like this. "] : []), b);
}

/** Put on the page what a file turned out to hold, after asking which parts if there are many. */
async function take(o: Opened, from: string): Promise<void> {
  if ("pieces" in o) {
    await chemistry.load(o.pieces, true);
    unsaved = true;
    return turn("chemistry");
  }
  if ("drawing" in o) {
    const there = toChemistry();
    const warnings = await (there ? chemistry.addDrawing(o.drawing, from) : structures.drawing(o.drawing, from));
    if (there && warnings) turn("chemistry");
    for (const w of warnings ?? []) problem(`${from}: ${w}`);
    return;
  }
  if ("work" in o) {
    const stored = readWork(o.work);
    const work: Work = { ...stored, traces: await Promise.all(stored.traces.map(unpackSpectrum)), pictures: await Promise.all(stored.pictures.map(unpackPicture)) };
    const before = anything() || structures.count() || chemistry.count() ? snapshot() : null;
    await restoreWork(work);
    workName = from;
    if (before) offer(`${from} took the place of what was on the page.`, "Go back", () => restoreWork(before));
    return;
  }
  turn("figure");
  if ("traces" in o) add(o.traces);
  else if ("collection" in o) {
    const again = following?.choice && chosenAgain(o.collection, following.choice);
    if (again) following!.used = following!.choice!.file;
    const { some, choice } = again ? { some: again.map((q) => q.read()) } : await chooseTraces(from, o.collection);
    if (choice) {
      choices.set(from, choice);
      if (following) following.choice = choice;
    }
    if (some.length) add(withScans(some));
  } else if ("pictures" in o) {
    whole = false;
    const had = micrographs.count();
    micrographs.add(o.pictures);
    newest ??= micrographs.all()[had]?.id;
    if (!following) setGroup(IMAGE);
  } else if ("about" in o) asides.push({ file: from, about: o.about });
  else opened(addCrystals(o.crystals));
}

/** Crystals from a CIF: their lines go under a pattern, if there is one, and otherwise the pattern to expect is drawn. */
function opened(list: Crystal[]): void {
  const names = list.map((c) => c.name.replace(/[_^]\{([^{}]*)\}/g, "$1")).join(", ");
  if (traces.some((t) => groupOf(t) === "xrd")) {
    if (group !== "xrd") setGroup("xrd");
    whole = false;
    measure.chooseCrystals(list.map((c) => c.name));
    unsaved = true;
  } else if (!anything()) add(list.map((c) => ({ ...calculated(c, { ...RADIATION.Cu }, 20), source: "Quantaplot" })));
  else problem(`${names} was added to the crystals that diffraction patterns and micrographs are compared with.`);
}

/** Say something in the panel, with a way to undo it. */
/** The offer to bring back what was removed, which would throw away what was opened since. */
let regret: HTMLElement | undefined;

function offer(text: string, label: string, undo: () => Promise<void>): HTMLElement {
  const p = problem(text);
  const b = document.createElement("button");
  b.type = "button";
  b.className = "undo";
  b.textContent = label;
  b.onclick = async () => {
    p.remove();
    await undo();
    unsaved = true;
  };
  p.querySelector("span")!.append(" ", b);
  return p;
}

function problem(text: string): HTMLElement {
  const p = document.createElement("p");
  p.className = "warn";
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "\u00d7";
  close.setAttribute("aria-label", "Dismiss");
  close.onclick = () => p.remove();
  const span = document.createElement("span");
  span.textContent = text;
  p.append(span, close);
  messages().append(p);
  return p;
}

/* ---------- the figure ---------- */

/** Colours are given out per group, so spectra don't use up the ones for decays. */
function giveSlots(): void {
  for (const t of traces) {
    if (!t.visible || t.slot !== undefined || t.scan !== undefined) continue;
    const mate = waysOf(t).find((o) => o.slot !== undefined);
    if (mate) {
      t.slot = mate.slot;
      continue;
    }
    const used = new Set(traces.filter((o) => groupOf(o) === groupOf(t)).map((o) => o.slot));
    let free = 0;
    while (used.has(free)) free++;
    t.slot = free;
  }
}

/** All ways of the curve that a trace is part of, or only the trace itself. */
const waysOf = (t: Trace): Trace[] => (t.loop === undefined ? [t] : traces.filter((o) => o.loop === t.loop));

/** The cycles of a voltammogram that is alone on the figure, which are told apart then. */
function cyclesNow(): number[] | null {
  const list = shown();
  if (group !== VOLTS || !list.length || list[0].loop === undefined || list.some((t) => t.loop !== list[0].loop)) return null;
  const all = [...new Set(list.flatMap((t) => t.cycle ?? []))];
  return all.length > 1 ? all : null;
}
/** More cycles than this go from light to dark, and only the first and the last are in the key. */
const MANY = 6;

function look(t: Trace): { color: string; dash: string } {
  const mates = t.scan === undefined ? [] : traces.filter((o) => o.scan === t.scan);
  const ramp = rampOf(val("colors"));
  const curves = [...new Set(shown().map((o) => o.loop ?? o))];
  const cycles = cyclesNow();
  const auto = cycles && shown().includes(t) ? (val("colors") === "distinct" && cycles.length <= MANY ? slot(cycles.indexOf(t.cycle!)) : { color: ordered(cycles.indexOf(t.cycle!), cycles.length, ramp), dash: "" }) : mates.length ? { color: ordered(mates.indexOf(t), mates.length, ramp), dash: "" } :
    val("colors") !== "distinct" && shown().includes(t) ? { color: ordered(curves.indexOf(t.loop ?? t), curves.length, ramp), dash: "" } : t.slot === undefined ? { color: "#9aa3b0", dash: "" } : slot(t.slot);
  return { color: t.color ?? auto.color, dash: t.style?.line ? LINES[t.style.line] : auto.dash };
}

/** Turn to another kind of traces. Each has its own axes, which are as they were left when somebody comes `back`. */
function setGroup(g: string, back = false): void {
  measure.close();
  if (g !== group) {
    const { [g]: was, [group]: _, ...rest } = parked;
    parked = inGroup().length ? { ...rest, [group]: { ...asideNow(), rlabel: input("rlabel").value, above: select("above").value, ...(gap && { gap }) } } : rest;
    group = g;
    [gap, halfGap] = [back ? was?.gap : undefined, ["", ""]];
    input("rlabel").value = was?.rlabel ?? "";
    select("above").value = was?.above ?? "";
    if (was) {
      putAside(was);
      // what was opened since could lie outside of the part that was in view
      if (!back) range = undefined;
      return;
    }
    for (const id of ["xlabel", "ylabel", "xstep", "ystep"]) input(id).value = "";
  }
  range = undefined;
  const first = inGroup()[0];
  unit = g === IMAGE ? "other" : g === "photon" ? (first?.xUnit === "cm-1" ? "cm-1" : "nm") : (first?.xUnit ?? "nm");
  if (g === "ns") unit = timeUnit(Math.max(0, ...inGroup().map((t) => convertX(t.x[t.x.length - 1], t.xUnit, "ns")))).unit;
  input("log").checked = g === "ns";
  input("xlog").checked = isWide(unit);
}

/** What every trace says, if they agree. */
const shared = (all: (string | undefined)[]): string => (all.length && all.every((s) => s === all[0]) ? (all[0] ?? "") : "");

/** The plot of the panel at hand. A micrograph needs `dpi` when its pixels have to be in the drawing. */
function build(dpi?: number): { series: Series[]; options: FigureOptions; failed: string[]; own: View | null; plate: Plate | null } {
  const own = ownView();
  const list = own ? [] : shown().map(drawnAs);
  const scaled = on("jacobian");
  const kinds = list.map((t) => t.kind);
  const percent = list.some((t) => (t.kind === "transmittance" || t.kind === "reflectance") && isPercent(t));
  const wave = waveNow();
  const points = list.map((t) => toUnit(t, unit, scaled, wave));
  const rights = own ? [] : shown().map(rightOf);
  const amps = group === VOLTS && !own ? [false, true].map((side) => ampsOf(shown().filter((_, i) => rights[i] === side))) : [];
  const cycles = own ? null : cyclesNow();
  const two = own ? own.right !== undefined : rights.includes(true);
  const left = <T>(all: T[]) => all.filter((_, i) => !rights[i]);
  const gone = goneNow();
  const shifts = !own && isNmr(group);
  // an NMR spectrum is a few peaks and a long empty axis, and the solvent is often taller than all of the sample
  const own1D = shifts ? shown().filter(hasNmr) : [];
  const window = !range && own1D.length ? own1D.map(windowOf).reduce(([a, b], [c, d]) => [Math.min(a, c), Math.max(b, d)]) : !range && !own && unit === "mV" ? partWith(points) : undefined;
  const real = shifts ? points.map((p, i) => (hasNmr(list[i]) ? { x: p.x, y: without(list[i] as Trace & { nmr: NonNullable<Trace["nmr"]> }) } : p)) : points;
  /** What is left out doesn't count when a trace is scaled to its highest value. */
  const seen = gone ? real.map((p) => ({ x: p.x, y: p.y.map((v, i) => (p.x[i] > gone[0] && p.x[i] < gone[1] ? NaN : v)) })) : real;
  const at = val("at") === "" ? undefined : Number(val("at"));
  const failed: string[] = [];
  /** The values worth showing of each infrared trace, scaled as the trace is. */
  const within: [number, number][] = [];
  /** Both ways of an isotherm have points of one shape. */
  const solids = list.some((t) => isSorption(t.kind)) ? [...new Set(list.map((t) => t.loop ?? t.id))] : [];
  const view = range && group === "infrared" ? range.map((v) => convertX(v, unit, "cm-1")).sort((a, b) => a - b) : [];
  const series = own?.series ?? list.map((t, i): Series => {
    const by = normaliser(seen[i], t.kind, normalise, range, at);
    if (by === null) failed.push(t.name);
    // a file that runs to 1 beside one that runs to 100
    const up = percent && normalise === "none" && (t.kind === "transmittance" || t.kind === "reflectance") && !isPercent(t) ? 0.01 : (AMPERES[amps[rights[i] ? 1 : 0] ?? ""] ?? 1);
    if (unsigned()) points[i] = { x: points[i].x, y: points[i].y.map(Math.abs) };
    if (shifts) {
      const [a, b] = range ?? window ?? [-Infinity, Infinity];
      let [lo, hi] = [0, 0];
      for (let k = 0; k < seen[i].x.length; k++) if (seen[i].x[k] >= a && seen[i].x[k] <= b) [lo, hi] = [Math.min(lo, seen[i].y[k] || 0), Math.max(hi, seen[i].y[k] || 0)];
      within.push([lo, hi || 1].map((v) => v / (by ?? 1) / (Number(val("tall")) || 1)) as [number, number]);
    }
    if (group === "infrared") within.push(trusted(t, view[0], view[1]).map((v) => v / ((by ?? 1) * up)) as [number, number]);
    // the first and the last spectrum of a scan say enough about those between them
    const mates = t.scan === undefined ? [] : list.filter((o) => o.scan === t.scan);
    const between = mates.length > 4 && t !== mates[0] && t !== mates[mates.length - 1];
    // a curve that runs back has one name in the key
    const ways = t.loop === undefined ? [t] : list.filter((o) => o.loop === t.loop);
    const { width, shape, hollow, shade, marks } = t.style ?? {};
    const first = cycles ? list.find((o) => o.cycle === t.cycle) : ways[0];
    const middle = cycles !== null && cycles.length > MANY && t.cycle !== cycles[0] && t.cycle !== cycles[cycles.length - 1];
    return { label: cycles ? `Cycle ${t.cycle}` : t.loop !== undefined ? curveName(ways[0].name) : t.name, ...look(shown()[i]), ...divide(points[i], (by ?? 1) * up), marks: marks ? (marks === "line" ? undefined : marks) : marksOf(t), ...((between || middle || t !== first) && { unnamed: true }), ...(rights[i] && { right: true }), width: width ?? (shifts ? thinLine() : undefined), shape: shape ?? (isSorption(t.kind) ? solids.indexOf(t.loop ?? t.id) : undefined), hollow: isSorption(t.kind) && t.down ? !hollow : hollow, shade, ...(t.loop !== undefined && { way: { of: t.loop, down: t.down, cycle: t.cycle } }) };
  });
  const apart = stacked();
  if (apart) {
    // lines of NMR spectra are so narrow that those of two spectra would cross, so each gets a height of its own
    const need = shifts ? 1.12 * Math.max(...within.map(([, hi]) => hi)) : stackStep(series, range, within.length ? within : undefined);
    const step = (need * Math.max(0, Number(val("spacing")) || 0)) / 100;
    // the areas of a spectrum are written under it, which takes space from the one below
    const under = new Set(shifts ? measure.spans(list.map((_, i) => ({ trace: shown()[i], points: series[i] }))).map((s) => s.of) : []);
    under.delete(series.length - 1);
    const share = Math.min(0.5, (under.size * 3.6 * letterPt()) / Math.max(1, (panelSize(layout(), wideNow).heightCm * 72) / 2.54 - 4 * letterPt()));
    const more = under.size ? ((series.length * step * share) / (1 - share)) / under.size : 0;
    let shift = 0;
    for (let i = series.length - 1; i >= 0; i--) {
      if (under.has(i)) shift += more;
      series[i].shift = shift;
      shift += step;
    }
    series.forEach((s, i) => {
      s.y = s.y.map((v) => v + s.shift!);
      if (shifts && i) s.lid = s.shift! + 1.02 * within[i][1];
      if (within[i]) within[i] = [within[i][0] + s.shift!, within[i][1] + s.shift!];
    });
  }
  const yData = left(within).reduce<[number, number]>(([a, b], [lo, hi]) => [Math.min(a, lo), Math.max(b, hi)], [Infinity, -Infinity]);
  /** The title of a vertical axis that these traces share. */
  const titleOf = (mine: Trace[]) => {
    if (group === VOLTS && mine.length) return `${currentTitle(mine)}${apart ? " (offset)" : ""}`;
    const said = thermal() && thermalTitle(mine);
    if (said) return `${said}${apart ? " (offset)" : ""}`;
    const kinds = mine.map((t) => t.kind);
    const to100 = mine.some((t) => (t.kind === "transmittance" || t.kind === "reflectance") && isPercent(t));
    const own = normalise === "none" && kinds.length > 0 && kinds.every((k) => k === "other");
    if (group === "raman" && !mixed(kinds) && kinds.every((k) => k === "emission" || k === "other")) return `${ramanLabel(normalise)}${apart ? " (offset)" : ""}`;
    return (own && (shared(mine.map((t) => t.yTitle)) || (!apart && mine.every((t) => againstPotential(t.xTitle)) && "Current"))) || `${yLabel(kinds, normalise, to100 && !apart, mine.map((t) => t.yUnit))}${apart ? " (offset)" : ""}`;
  };
  const light = left(kinds).length > 0 && left(kinds).every((k) => k === "transmittance" || k === "reflectance");
  const references = own ? own.references : isAngle(unit) ? measure.references(unit, wave) : undefined;
  const l = layout();
  const host = hostsOf(panels)[active] ?? -1;
  const size = host < 0 ? panelSize(l, wideNow) : insetSize(insetNow()!, panelSize(l, panels[host].wide).widthCm, l.ratio);
  const around = own ? !own.ownUnit && !own.map && !own.scene : true;
  const above = val("above");
  const step = (id: string) => (Number(val(id)) > 0 ? Number(val(id)) * (own?.per ?? 1) : undefined);
  // rows of lines under a pattern would otherwise take their height from the plot
  if (!several() && select("ratio").value === "auto") size.heightCm += ((references?.length ?? 0) * 2 * (Number(input("font").value) || 8) * 2.54) / 72;
  const options: FigureOptions = {
    ...size,
    letter: beside() > 1 && host < 0 ? letterOn(placeOf(panels, active), l.letters) : undefined,
    fontPt: letterPt(),
    linePt: Number(input("line").value) || 1,
    xLabel: val("xlabel") || own?.xLabel || (shifts && `${nucleusText(group.slice(4))} chemical shift (ppm)`) || (!own && unit === "other" && shared(list.map((t) => t.xTitle))) || (!own && unit === "V" && voltsLabel(list)) || X_LABEL[unit],
    yLabel: val("ylabel") || own?.yLabel || (shifts ? "" : titleOf(left(list))),
    ...(two && { right: { label: val("rlabel") || own?.right || titleOf(list.filter((_, i) => rights[i])), range: heightOf("right"), log: own?.rightLog, tint: on("tint") } }),
    equal: own?.equal,
    per: own?.per,
    ...(around && ABOVE[above] && offersAbove().includes(above) && { above: { unit: above as "nm", label: ABOVE[above], wavelength: wave } }),
    gap: gone,
    xStep: step("xstep"),
    yStep: step("ystep"),
    frame: (select("frame").value === "auto" ? (shifts ? "line" : "box") : select("frame").value) as FrameStyle,
    grid: input("grid").checked,
    notes: notes.drawn(),
    xUnit: own?.unit ?? unit,
    names: own?.names,
    xRange: own?.names || own?.unit ? own.view : (range ?? own?.view ?? window),
    // infrared and other wavenumber spectra run from high to low by convention, and so do chemical shifts
    xReverse: !own?.unit && (unit === "cm-1" || unit === "ppm"),
    ...(shifts && { spans: measure.spans(list.map((_, i) => ({ trace: shown()[i], points: series[i] }))) }),
    xLog: own?.unit ? own.xLog === true : (!own || own.xLog === true) && acrossLog(),
    yLog: own?.yLog ?? on("log"),
    yFit: apart || (group === "infrared" && light) || own?.high || (thermal() && left(kinds).every((k) => k === "dsc" || k === "temp")),
    yData: yData[0] < yData[1] ? yData : undefined,
    yLimits: light && group === "infrared" && normalise === "none" ? [0, yData[1] > (percent ? 115 : 1.15) ? Infinity : percent ? 100 : 1] : undefined,
    yBare: apart || shifts,
    legend: val("legend") as LegendPlace,
    map: own?.map,
    scene: own?.scene,
    plane: own?.plane,
    title: own?.title,
    yRange: own?.yRange ?? heightOf("left") ?? own?.yView,
    strip: on("strip") && !own?.ownUnit && !own?.map && !own?.scene && isPhoton(unit) && group !== "infrared",
    background: true,
    residuals: own?.residuals,
    references,
    drawings: structures.drawings(),
    ...(!own && (unit === "min" || unit === "V" || isHeat(unit)) && { unders: measure.unders(list.map((_, i) => ({ trace: shown()[i], points: series[i] }))) }),
    labels: own ? own.labels : measure.labels(list.map((t, i) => ({ trace: shown()[i], as: t.kind, points: series[i] })), unit, scaled, wave),
  };
  return { series, options, failed, own, plate: group === IMAGE && !own ? micrographs.plate(options, dpi) : null };
}

/** Titles of a second scale along the top, and which ones the axis at hand can have. */
const ABOVE: Record<string, string> = { eV: "Photon energy (eV)", nm: "Wavelength (nm)", um: "Wavelength (\u03bcm)", "cm-1": "Wavenumber (cm^{-1})", d: "d (\u00c5)" };
const offersAbove = (): string[] => (isAngle(unit) ? ["d"] : isPhoton(unit) ? (group === "infrared" ? ["um", "eV", "cm-1"] : ["eV", "nm", "cm-1"]).filter((u) => u !== unit && !(u === "um" && unit === "nm")) : []);

/** The figure as it is saved: the panel on screen, or all of them. */
function figureNow(dpi: number, all = whole): Paper {
  if (all) return wholeFigure(dpi);
  const { series, options, plate } = build(dpi);
  const { widthCm, heightCm } = options;
  if (!plate) return { svg: renderFigure(series, options).svg, widthCm, heightCm };
  const { body, geometry: g } = renderPlate(plate, options);
  return { svg: wrap(body, options, g.width, g.height, plate.title), widthCm, heightCm };
}

/** Height over width of the panels, where the user leaves it to what is in them. */
let suited = 0.76;
function suit(): void {
  suited = 0.76;
  const hosts = hostsOf(panels);
  const l = layout();
  const lettered = beside() > 1 && l.letters !== "none";
  // the letter stands above the picture, which leaves the picture a little less than its panel
  const [f, w] = [l.fontPt, (panelSize({ ...l, ratio: 1 }).widthCm * 72) / 2.54];
  const shapes = each((i) => ({ alone: !(hosts[i] >= 0), key: group === IMAGE ? micrographs.beside(w, f, lettered) : [0, 0], shape: group === IMAGE ? micrographs.shape() : (ownView()?.shape ?? null), wide: several() && panels[i].wide })).filter((s) => s.alone);
  const narrow = shapes.some((s) => !s.wide) ? shapes.filter((s) => !s.wide) : shapes;
  // a plot can take the shape of the pictures beside it, but not the other way round
  const wanted = narrow.flatMap((s) => (s.shape ? [{ shape: s.shape, key: s.key }] : []));
  if (!wanted.length) return;
  const limits = wanted.length < narrow.length ? [0.55, 1.05] : [0.3, 1.6];
  const mean = (v: (s: (typeof wanted)[number]) => number) => wanted.reduce((sum, s) => sum + v(s), 0) / wanted.length;
  const shape = Math.min(Math.max(mean((s) => s.shape), limits[0]), limits[1]);
  // and so does a colour bar beside it
  const [room, pad] = [mean((s) => s.key[0]), mean((s) => s.key[1])];
  suited = lettered ? (shape * (w - 0.8 * f - room) + 2.3 * f) / w : (shape * (w - room) + pad) / w;
}

function draw(): void {
  const any = anything() && (filled() || several());
  $("empty").hidden = any;
  $("paper").hidden = !any;
  $("settings").hidden = !any;
  jump.shown(any && pageNow() === "figure");
  $("writeup").hidden = !any;
  $("below").hidden = !any;
  $("clear").hidden = !anything() && !structures.count();
  $("add-bars").hidden = !any || whole;
  $("structures").hidden = !any && !structures.count();
  $("notes").hidden = !any || whole;
  past.note();
  drafts.note();
  drafts.render();
  if (!any) {
    notes.overlay((board = null));
    return structures.overlay(null);
  }
  if (select("ratio").value === "auto") suit();
  if (whole) return drawWhole();
  insets.overlay(null);

  const { series, options, failed, own, plate } = build();
  document.querySelector("main")!.classList.toggle("plate", plate !== null);
  paper.style.setProperty("--wide", String(options.widthCm / options.heightCm));
  if (plate) return drawPlate(plate, options);
  micrographs.paint(options, null);
  $("hint").hidden = !series.length && !own;
  const r = renderFigure(series, options);
  geometry = r.geometry;
  drawn = series;
  under = options.references ?? [];
  $("figure").innerHTML = r.svg; // every piece of text in it is escaped by renderFigure
  structures.overlay(geometry);
  notes.overlay((board = geometry.solid ? null : geometry));
  $("notes").hidden = geometry.solid === true;
  // there is nothing to read under the pointer in three dimensions
  if (geometry.solid) leave();

  $("hint").textContent = forFingers(own?.hint ?? `${panels[active]?.inset && active ? "This is the inset. Choose what it shows, for example by dragging across a part, then press \u201cWhole figure\u201d. " : ""}Drag across the figure to zoom, or hold Shift to zoom to a box. Double-click to see everything.`);
  const fit = $("fit");
  fit.hidden = !own?.range;
  if (own?.range) {
    // in percent, so that it stays put when the window is resized
    const g = r.geometry;
    const [a, b] = own.range.map((v) => Math.min(Math.max(g.px(v), g.left), g.right)).sort((p, q) => p - q);
    Object.assign(fit.style, { left: `${(100 * a) / g.width}%`, width: `${(100 * (b - a)) / g.width}%`, top: `${(100 * g.top) / g.height}%`, height: `${(100 * (g.bottom - g.top)) / g.height}%` });
  }

  const note = $("note");
  const kinds = own ? [] : shown().filter((t) => !rightOf(t)).map((t) => drawnAs(t).kind);
  const different = !own && group !== "infrared" && clash();
  const messages: string[] = [];
  if (!own && group === "infrared" && val("as") === "recorded" && showAs() !== "recorded") messages.push("Shown as absorbance, because these files weren't all saved in the same units.");
  const left = geometry?.omitted ?? [];
  const band = group === "keV" || group === "xrd" || isNmr(group) ? "peak" : "band";
  if (left.length) messages.push(`There was no space to name ${left.length === 1 ? (band === "peak" ? left[0] : `the band at ${left[0]}`) : `${left.length} of the weaker ${band}s`}. Make the figure wider, zoom in, or tick fewer ${group === "keV" ? "elements" : `${band}s`}.`);
  if (!own && group === "xrd" && unit === "2theta") {
    const wave = waveNow();
    const moved = shown().filter((t) => Math.abs(radiationOf(t).first / wave - 1) > 1e-4);
    if (moved.length) messages.push(`Made with other X-rays, so moved to the angles where the same planes would show with \u03bb = ${wave.toFixed(4)} \u00c5: ${moved.map((t) => t.name).join(", ")}.`);
  }
  if (!series.length && !own) messages.push(several() ? "Nothing is plotted in this panel yet. Tick traces in the list, or open more files." : "Every trace is hidden. Tick one in the list to plot it.");
  if (own?.warning) messages.push(own.warning);
  if (failed.length) messages.push(`Not normalised, because there is no positive signal to divide by there: ${failed.length > 8 ? `${failed.length} traces` : failed.join(", ")}.`);
  else if (different && normalise === "none") messages.push("These traces are in different units, so their heights can't be compared. Normalise them, or give them an axis each.");
  else if (different && !normaliseChosen) messages.push("Normalised, because these traces are in different units. You can also give them an axis each.");
  note.textContent = messages.join(" ");
  note.hidden = !messages.length;

  const per = own?.per ?? 1;
  input("x0").placeholder = tidyNumber(r.geometry.xRange[0] / per);
  input("x1").placeholder = tidyNumber(r.geometry.xRange[1] / per);
  // an end that nobody typed stays an empty box, with the number in grey
  input("x0").value = range && range[0] !== untyped[0] ? tidyNumber(range[0] / per) : "";
  input("x1").value = range && range[1] !== untyped[1] ? tidyNumber(range[1] / per) : "";
  const [low, high] = [own?.yRange ? undefined : heightOf("left"), heightOf("right")];
  const { yRight } = r.geometry;
  const yRange = [...r.geometry.yRange].sort((a, b) => a - b);
  for (const [id, v, set] of [["y0", yRange[0], low?.[0]], ["y1", yRange[1], low?.[1]], ["r0", yRight?.[0], high?.[0]], ["r1", yRight?.[1], high?.[1]]] as const) {
    input(id).placeholder = v === undefined ? "" : inShortNumber(v / per, (id[0] === "y" ? yRange : yRight!).map((e) => e / per), r.geometry.logs?.[id[0] === "y" ? 0 : 1] ?? options.yLog);
    input(id).value = set === undefined ? "" : tidyNumber(set / per);
  }
  const cutOut = gapNow();
  ["g0", "g1"].forEach((id, i) => {
    if (cutOut || document.activeElement !== input(id)) input(id).value = cutOut ? tidyNumber(cutOut[i]) : halfGap[i];
  });
  input("rlabel").placeholder = options.right?.label ?? "";
  input("xlabel").placeholder = input("xlabel").value ? X_LABEL[unit] : options.xLabel;
  input("ylabel").placeholder = !own && isNmr(group) ? "none" : group === VOLTS && !own && input("ylabel").value ? currentTitle(shown().filter((t) => !rightOf(t))) : thermal() && !own && input("ylabel").value && thermalTitle(shown().filter((t) => !rightOf(t))) ? thermalTitle(shown().filter((t) => !rightOf(t)))! : input("ylabel").value ? yLabel(kinds, normalise, false, shown().map((t) => t.yUnit)) : options.yLabel;
  writeup.render();
}

/** A micrograph: its pixels are painted on a canvas, and the drawing over it has everything else. */
function drawPlate(plate: Plate, options: FigureOptions): void {
  const { body, geometry: g } = renderPlate(plate, options);
  [geometry, drawn] = [null, []];
  $("figure").innerHTML = wrap(body, { ...options, background: false }, g.width, g.height, plate.title); // every piece of text in it is escaped by renderPlate
  micrographs.paint(options, g);
  structures.overlay(null);
  notes.overlay((board = g));
  for (const id of ["cross", "band", "fit", "note"]) $(id).hidden = true;
  $("structures").hidden = true;
  $("hint").hidden = false;
  $("hint").textContent = micrographs.hint();
  writeup.render();
}

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const tidyNumber = (v: number) => String(Number(v.toPrecision(5)));
/** An end of an axis, without digits that nobody can see on it. */
function inShortNumber(v: number, ends: readonly number[], log: boolean): string {
  const step = 10 ** (Math.floor(Math.log10(Math.abs(ends[1] - ends[0]))) - 2);
  return tidyNumber(log || !(step > 0) ? v : Math.round(v / step) * step);
}

/* ---------- the panels ---------- */

function update(): void {
  if (regret && anything()) {
    regret.remove();
    regret = undefined;
  }
  giveSlots();
  list();
  structures.list();
  tabs();
  panelBar();
  controls();
  notes.list();
  prepare.render();
  nmrSteps.render();
  planeSteps.render();
  measure.render();
  bars.render();
  micrographs.render(group === IMAGE);
  help();
  draw();
}

/** Traces by name, with a scan as one. */
const namesOf = (list: Trace[]): string => [...new Set(list.map((t) => t.scan ?? nameOfCurve(t)))].join(", ");
/** The name of a trace, or of the curve that it is one way of. */
const nameOfCurve = (t: Trace): string => (t.loop === undefined ? t.name : curveName(t.name));

/** The spectra of a scan have one row in the list. */
function scanRow(name: string, mine: Trace[]): HTMLElement {
  const seen = mine.filter((t) => t.visible).length;
  const show = el("input", { type: "checkbox", checked: seen > 0, indeterminate: seen > 0 && seen < mine.length });
  show.setAttribute("aria-label", `Plot ${name}`);
  show.onchange = () => {
    for (const t of mine) t.visible = show.checked;
    chooseScale();
    update();
  };
  const title = nameBox(name, `Name of the scan from ${mine[0].source}`, mine[0].source);
  title.onchange = () => {
    const free = freeName(title.value.trim() || name, mine);
    for (const t of mine) t.scan = free;
    update();
  };
  const remove = el("button", { type: "button", className: "remove" }, "\u00d7");
  remove.setAttribute("aria-label", `Remove ${name}`);
  remove.onclick = () => {
    traces = traces.filter((o) => !mine.includes(o));
    if (!filled() && anything()) setGroup(firstGroup());
    update();
  };
  const { kind } = mine[0];
  const what = choice(kindsFor(mine[0]), kind, `What ${name} measures`, (v) => {
    for (const t of mine) t.kind = v as Kind;
    if (!inGroup().length) setGroup(groupOf(mine[0]));
    chooseScale();
    update();
  });
  const at = mine.flatMap((t) => t.fixed ?? []);
  const [lo, hi] = [Math.min(...at), Math.max(...at)].map((v) => Number(v.toFixed(1)));
  const about = `${mine.length} spectra${at.length ? `, ${kind === "excitation" ? "emission" : "excited"} at ${lo} to ${hi} nm` : ""}`;
  const map = el("button", { type: "button", className: "quiet" }, "Map or 3D");
  map.setAttribute("aria-label", `Draw ${name} as a map or in 3D`);
  map.onclick = () => {
    if (!seen) for (const t of mine) t.visible = true;
    whole = false;
    unsaved = true;
    measure.showMap(undefined, mine[0]);
    update();
  };
  const apart = el("button", { type: "button", className: "quiet" }, "Treat them one by one");
  apart.setAttribute("aria-label", `Treat the spectra of ${name} one by one`);
  apart.onclick = () => {
    if (measure.mapStyle()) measure.close();
    for (const t of mine) {
      if (/^[\d.,]+( nm)?$/.test(t.name)) t.name = `${name}, ${t.name}`;
      t.scan = undefined;
    }
    unsaved = true;
    update();
  };
  const done = [...new Set(mine.map(inShort).filter(Boolean))];
  return el(
    "li", { className: seen ? "scan" : "scan off" }, show, el("span", { className: "ramp" }), title, remove,
    el("div", { className: "more" }, what, el("span", {}, about)),
    el("div", { className: "more" }, map, apart),
    ...done.map((d) => el("p", { className: "small done" }, rich(capital(d)))),
    ...[...new Set(mine.flatMap((t) => t.warnings))].map((w) => el("p", { className: "warn" }, w)),
    ...(readingOf(mine[0]) ? [readingOf(mine[0])!] : []),
  );
}

/** The kinds of figures there are traces for, in the order of the tabs. */
const groupsNow = (): string[] => [...new Set(traces.map(groupOf))];

/**
 * A line for the traces of every other tab, which leads there. Lines that are there already stay, or a click that also
 * ends the typing in a box would be lost, as in `segments`.
 */
function others(): void {
  const lines = groupsNow().filter((g) => g !== group).map((g) => {
    const mine = traces.filter((t) => groupOf(t) === g);
    const count = new Set(mine.map((t) => t.scan ?? t.loop ?? t.id)).size;
    return { g, about: `${count}${mine.some((t) => t.warnings.length) ? ", with a remark" : ""}`, names: namesOf(mine) };
  });
  const row = $("others");
  if (lines.map((l) => l.g + l.about).join("|") !== row.dataset.now) {
    row.replaceChildren(...lines.map((l) => el("li", { className: "group" }, el("button", { type: "button" }, el("span", {}, groupName(l.g)), el("span", { className: "small" }, l.about)))));
    row.dataset.now = lines.map((l) => l.g + l.about).join("|");
  }
  row.hidden = !lines.length;
  row.querySelectorAll("button").forEach((b, i) => {
    b.title = `Show ${groupName(lines[i].g)}: ${lines[i].names}`;
    b.onclick = () => {
      toTab(lines[i].g);
      $("tabs").querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
    };
  });
}

function list(): void {
  const scans = scansIn(traces);
  const rows = rowsNow();
  const items = inGroup().flatMap((t) => {
      if (t.scan !== undefined) return scans.get(t.scan)![0] === t ? [scanRow(t.scan, scans.get(t.scan)!)] : [];
      // all ways of a curve that runs back have one row
      const ways = waysOf(t);
      if (ways[0] !== t) return [];
      const seen = ways.filter((o) => o.visible).length;
      const named = nameOfCurve(t);
      const li = document.createElement("li");
      li.className = seen ? "" : "off";

      const show = document.createElement("input");
      show.type = "checkbox";
      show.checked = seen > 0;
      show.setAttribute("aria-label", `Plot ${named}`);
      show.onchange = () => {
        for (const o of ways) o.visible = show.checked;
        chooseScale();
        update();
      };

      const color = document.createElement("input");
      color.type = "color";
      color.value = look(ways.find((o) => o.visible) ?? t).color;
      color.setAttribute("aria-label", `Colour of ${named}`);
      color.oninput = () => {
        for (const o of ways) o.color = color.value;
        draw();
      };

      const name = nameBox(named, `Name of the trace from ${t.source}`, t.source);
      const ends = ways.map((o) => o.name.slice(nameOfCurve(o).length));
      name.oninput = () => {
        ways.forEach((o, i) => (o.name = name.value + ends[i]));
        draw();
      };
      name.onchange = () => {
        measure.render();
        bars.render();
      };

      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "remove";
      remove.textContent = "\u00d7";
      remove.setAttribute("aria-label", `Remove ${named}`);
      remove.onclick = () => {
        traces = traces.filter((o) => !ways.includes(o));
        if (!filled() && anything()) setGroup(firstGroup());
        update();
      };

      const more = document.createElement("div");
      more.className = "more";
      const kind = t.cells ? el("span", {}, `${t.cells.filter((c) => c.values.length).length} values`) : t.plane || t.dosy ? el("span", { className: "small" }, rich(planeInShort(t))) : t.nmr && !t.xUnitGuessed ? el("span", { className: "small" }, rich(nmrInShort(t))) : choice(kindsFor(t), t.kind, `What ${named} measures`, (v) => {
        for (const o of ways) asKind(o, v as Kind);
        if (!inGroup().length) setGroup(groupOf(t));
        chooseScale();
        update();
      });
      more.append(kind);
      if (ways.length > 1) more.append(partsOf(ways, named));
      if (t.xUnitGuessed) {
        const u = choice(Object.entries(UNIT_NAME), t.xUnit, `Horizontal unit of ${named}`, (v) => {
          for (const o of ways) {
            if ((v === "ppm") !== (o.kind === "nmr")) asKind(o, v === "ppm" ? "nmr" : "other");
            else if ((v === "V") !== isElectric(o.kind)) asKind(o, v === "V" ? "cv" : "other");
            o.xUnit = v as XUnit;
          }
          setGroup(groupOf(t));
          chooseScale();
          update();
        });
        u.title = "The file doesn't say what the horizontal unit is, so this is a guess.";
        more.append("x in", u);
      }
      if (isElectric(t.kind) && (t.yUnit === "" || t.yUnitSaid)) {
        const u = choice([["", "unknown"], ...Object.keys(GIVEN).map((g): [string, string] => [g, g])], t.yUnitSaid ?? "", `Unit of the current of ${named}`, (v) => {
          for (const o of ways) sayUnit(o, v);
          update();
        });
        u.title = "The file doesn't say what the current is in.";
        more.append(t.xUnitGuessed ? "and y in" : "current in", u);
      }
      if (t.kind === "xrd" && !t.calculated && radiationOf(t).guessed !== undefined) more.append(...xraysOf(t));
      const open = styling.has(t.id);
      if (!t.plane && !t.dosy) {
        const b = el("button", { type: "button", className: "quiet", onclick: () => {
          if (open) styling.delete(t.id);
          else styling.add(t.id);
          list();
          $("list").querySelector<HTMLElement>(`[data-look="${t.id}"]`)?.focus();
        } }, "Look");
        b.dataset.look = String(t.id);
        b.setAttribute("aria-label", `Look of ${named}: ${t.cells ? "its bars" : "its line"}, points and place`);
        b.setAttribute("aria-expanded", String(open));
        more.append(b);
      }

      li.append(show, color, name, remove, more);
      if (open) {
        const looks = styleOf(t, lookHost(rows, ways));
        const how = readingOf(t) ? null : readingOf(t, true);
        if (how) looks.append(el("div", { className: "line" }, how));
        li.append(looks);
      }
      const done = inShort(t);
      if (done) {
        const p = document.createElement("p");
        p.className = "small done";
        p.append(rich(capital(done)));
        li.append(p);
      }
      for (const w of new Set(ways.flatMap((o) => o.warnings))) {
        const p = document.createElement("p");
        p.className = "warn";
        p.textContent = w;
        li.append(p);
      }
      const how = readingOf(t);
      if (how) li.append(how);
      return [li];
  });
  $("list").replaceChildren(...folded(items));
  others();
}

/** So many traces that aren't plotted are folded away in a list that is longer than this. */
const [FOLDED, LONG] = [6, 14];
let unfolded = false;
/** Traces that aren't on the figure would hide the others in a long list, so they go to its end behind one line. */
function folded(items: HTMLElement[]): HTMLElement[] {
  const off = items.filter((li) => li.classList.contains("off"));
  if (off.length < FOLDED || items.length <= LONG) return items;
  const box = el("details", { open: unfolded }, el("summary", {}, `${off.length} more that aren\u2019t plotted`), el("ul", { className: "items" }, ...off));
  box.ontoggle = () => (unfolded = box.open);
  return [...items.filter((li) => !off.includes(li)), el("li", { className: "folded" }, box)];
}

/** Which cycles of a curve are on the figure, or which of its two ways. */
function partsOf(ways: Trace[], named: string): HTMLElement {
  const cycles = [...new Set(ways.flatMap((o) => o.cycle ?? []))];
  const by: [string, string, (t: Trace) => boolean][] =
    cycles.length > 1
      ? [["all", `All ${cycles.length} cycles`, () => true], ["later", "All but the first", (t) => t.cycle !== cycles[0]], ...cycles.map((c): (typeof by)[number] => [String(c), `Cycle ${c}`, (t) => t.cycle === c])]
      : ways.length === 2
        ? [["all", "Both ways", () => true], ["0", ways[0].down ? "Down only" : "Up only", (t) => t === ways[0]], ["1", ways[1].down ? "Down only" : "Up only", (t) => t === ways[1]]]
        : [["all", "All of it", () => true], ...ways.map((w, i): (typeof by)[number] => [String(i), `Sweep ${i + 1}`, (t) => t === w])];
  const now = by.find(([, , is]) => ways.every((t) => t.visible === is(t)));
  const none = ways.every((t) => !t.visible);
  const some = now || none ? [] : [["some", "Some of it"] as [string, string]];
  return choice([...some, ...by.map(([v, text]): [string, string] => [v, text])], none ? "all" : (now?.[0] ?? "some"), `Part of ${named} to plot`, (v) => {
    const is = by.find(([k]) => k === v)?.[2];
    if (!is) return;
    for (const t of ways) t.visible = is(t);
    unsaved = true;
    chooseScale();
    update();
  });
}

/** What a trace can be said to measure. An impedance is of no use without its frequencies. */
const kindsFor = (t: Trace): [string, string][] => Object.entries(KIND_NAME).filter(([k]) => k !== "eis" || t.hertz !== undefined);

/** Say what a trace measures. A list of shifts and heights becomes an NMR spectrum, or stops being one. */
function asKind(t: Trace, kind: Kind): void {
  if (kind === "eis" && t.kind === "eis") return;
  if (kind === "eis") {
    // the frequencies belong to the readings as they were recorded
    if (t.prep) setPrep(t, {});
    const dense = /cm/.test(t.yTitle ?? "");
    [t.kind, t.xUnit, t.yUnit, t.xUnitGuessed, t.xTitle, t.yTitle] = ["eis", "ohm", dense ? "ohm cm2" : "ohm", undefined, undefined, undefined];
    return;
  }
  if (t.kind === "eis") {
    const u = t.yUnit === "ohm cm2" ? "\u03a9 cm^{2}" : "\u03a9";
    if (t.prep) setPrep(t, {});
    [t.kind, t.xUnit, t.yUnit, t.xUnitGuessed, t.xTitle, t.yTitle] = ["other", "other", "", true, `Z\u2032 (${u})`, `\u2212Z\u2033 (${u})`];
    if (kind === "other") return;
  }
  if (kind === "nmr" && !t.nmr && t.x.length > 15) {
    // whatever was done to it before is part of it now
    [t.raw, t.prep] = [undefined, undefined];
    t.nmr = asNmr(t.x, t.y);
    [t.x, t.xUnit, t.xUnitGuessed] = [t.nmr.made!.x, "ppm", true];
  } else if (kind === "chrom" && t.xUnit !== "min") {
    if (/[([]\s*s(ec|econds)?\s*[)\]]/i.test(t.xTitle ?? "")) {
      t.x = t.x.map((v) => v / 60);
      if (t.raw) t.raw = { ...t.raw, x: t.raw.x.map((v) => v / 60) };
    }
    [t.nmr, t.xUnit, t.xUnitGuessed] = [undefined, "min", true];
  } else if (isElectric(kind) && !isElectric(t.kind)) {
    // the titles may say which units the numbers are in
    const said = asElectric({ ...t, kind: "other", xUnit: "other" });
    if (isElectric(said.kind)) {
      const by = (a: Float64Array, b: Float64Array) => a.findIndex((v, i) => v !== 0 && Number.isFinite(b[i]));
      const [i, j] = [by(t.x, said.x), by(t.y, said.y)];
      const [p, q] = [i < 0 ? 1 : said.x[i] / t.x[i], j < 0 ? 1 : said.y[j] / t.y[j]];
      if (t.raw) t.raw = { x: t.raw.x.map((v) => v * p), y: t.raw.y.map((v) => v * q) };
      [t.x, t.y, t.yUnit, t.recorded] = [said.x, said.y, said.yUnit, said.recorded];
    } else t.yUnit = "";
    [t.nmr, t.xUnit, t.xUnitGuessed, t.xTitle, t.yTitle] = [undefined, "V", !isElectric(said.kind) || undefined, undefined, undefined];
  } else if (!isElectric(kind) && isElectric(t.kind)) {
    if (t.yUnitSaid) sayUnit(t, "");
    [t.xTitle, t.yTitle] = ["Potential (V)", t.yUnit ? `Current (${t.yUnit === "A" ? "A" : "A cm^{\u22122}"})` : "Current"];
    [t.xUnit, t.xUnitGuessed, t.yUnit] = ["other", true, ""];
  } else if (isThermal(kind) && !isThermal(t.kind)) {
    if (kind === "temp") [t.xUnit, t.xUnitGuessed] = ["mins", true];
    else if (!isHeat(t.xUnit) && t.xUnit !== "mins") [t.xUnit, t.xUnitGuessed] = [t.x[0] > 250 ? "K" : "C", true];
    if (kind === "dsc") t.yUnit = /W\s*\/\s*g|W.?g\^?\{?[-\u2212\u207b]/.test(t.yTitle ?? "") ? "W/g" : /mW/.test(t.yTitle ?? "") ? "mW" : t.yUnit;
    t.nmr = undefined;
  } else if (isSizing(kind) && t.kind !== kind) {
    Object.assign(t, asParticles(t, kind));
    if (t.raw) [t.raw, t.prep] = [undefined, undefined];
    t.nmr = undefined;
  } else if (isSorption(kind) && !isSorption(t.kind)) {
    Object.assign(t, asIsotherm(t));
    [t.raw, t.prep, t.nmr] = [undefined, undefined, undefined];
  } else if (isSorption(t.kind) && !isSorption(kind)) {
    [t.xTitle, t.yTitle] = [X_LABEL[t.xUnit], yLabel(["iso"], "none", false, [t.yUnit])];
    [t.xUnit, t.xUnitGuessed, t.yUnit] = ["other", true, ""];
  } else if (isSizing(t.kind) && !isSizing(kind)) [t.xUnit, t.xUnitGuessed, t.yUnit] = ["other", true, ""];
  else if (!isThermal(kind) && isThermal(t.kind) && kind !== "other") [t.xUnit, t.xUnitGuessed] = ["other", true];
  else if (kind !== "chrom" && t.kind === "chrom") [t.xUnit, t.xUnitGuessed] = ["other", true];
  else if (kind !== "nmr" && t.kind === "nmr") [t.nmr, t.xUnit, t.xUnitGuessed] = [undefined, "other", true];
  else if (kind === "nmr" && !t.nmr) return;
  t.kind = kind;
}

/** The rows of the kind at hand in the list. A scan is one. */
function rowsNow(): Trace[][] {
  const rows: Trace[][] = [];
  for (const t of inGroup()) {
    const mates = t.scan === undefined && t.loop === undefined ? undefined : rows.find((r) => r[0].scan === t.scan && r[0].loop === t.loop);
    if (mates) mates.push(t);
    else rows.push([t]);
  }
  return rows;
}

const lookHost = (rows: Trace[][], ways: Trace[]) => ({
  width: () => String((group.startsWith("nmr") && thinLine()) || input("line").value),
  redraw() {
    unsaved = true;
    for (const o of ways) o.style = ways[0].style;
    draw();
  },
  update() {
    unsaved = true;
    for (const o of ways) [o.style, o.color] = [ways[0].style, ways[0].color];
    update();
  },
  bars: () => !["points", "line"].includes(val("bars-as")),
  right: (t: Trace) => (!t.visible || (group === BARS ? isStack(val("bars-as") as BarStyle) : ownView()) || shown().length < 2 ? null : rightOf(t)),
  toRight(_: Trace, right: boolean) {
    onRight = new Set([...onRight].filter((id) => !ways.some((o) => o.id === id)));
    // when all are on the right, there is one axis, and this one goes to the other side of it
    if (!right && !shown().some(rightOf)) onRight = new Set([...onRight].filter((id) => !shown().some((o) => o.id === id)));
    if (right) for (const o of ways) onRight.add(o.id);
    chooseScale();
    unsaved = true;
    update();
  },
  can: (t: Trace, by: -1 | 1) => rows[rows.findIndex((r) => r[0] === t) + by] !== undefined,
  move(t: Trace, by: -1 | 1) {
    const i = rows.findIndex((r) => r[0] === t);
    const next = rows.map((r, k) => (k === i ? rows[i + by] : k === i + by ? rows[i] : r)).flat();
    // traces of other kinds keep their places in the list
    traces = traces.map((o) => (groupOf(o) === group ? next.shift()! : o));
    unsaved = true;
    update();
    $("list").querySelector<HTMLElement>(`[data-step="${t.id} ${by}"]:enabled, [data-step="${t.id} ${-by}"]`)?.focus();
  },
});

/** Which X-rays a pattern was made with, where the file doesn't say. */
function xraysOf(t: Trace): (Node | string)[] {
  const { tube, first } = radiationOf(t);
  const set = (r: Trace["radiation"]) => {
    t.radiation = { ...r!, guessed: false };
    unsaved = true;
    update();
  };
  const c = choice([...TUBES.map((k): [string, string] => [k, `${k} K\u03b1`]), ["", "Other"]], tube ?? "", `X-rays that ${t.name} was made with`, (v) => set(v ? RADIATION[v as (typeof TUBES)[number]] : { first }));
  c.title = "The file doesn't say which X-rays were used, so copper was assumed.";
  if (tube) return [c];
  const wave = el("input", { type: "number", min: "0.1", max: "10", step: "any", value: String(first) });
  wave.setAttribute("aria-label", `Wavelength for ${t.name}, in \u00e5ngstr\u00f6m`);
  wave.onchange = () => Number(wave.value) > 0.05 && Number(wave.value) < 20 && set({ first: Number(wave.value) });
  return [c, wave, "\u00c5"];
}

function tabs(): void {
  const groups = [...groupsNow(), ...(micrographs.count() ? [IMAGE] : [])];
  $("tabs").hidden = groups.length < 2;
  segments($("tabs"), groups.map((g) => [g, groupName(g)]), group, toTab);
}

function toTab(g: string): void {
  setGroup(g, true);
  // a new panel has only one kind of traces on it, and an empty plot of the others helps nobody
  const own = several() && !shown().length ? inGroup().filter((t, i) => i === 0 || !(t.hidden || t.plane || t.dosy)) : [];
  for (const t of own) t.visible = true;
  chooseScale();
  spread(own);
  update();
}

function controls(): void {
  makeWay();
  let own = ownView();
  // this tool only sets the axis while it has something to plot
  if (kept && (measure.tool() === "series" || measure.tool() === "rates")) unit = own ? "other" : kept.unit;
  // without its own plot, this figure has the isotherms again
  if (!measure.view() && AXIS_OF[measure.tool() ?? ""]) {
    restore();
    own = ownView();
  }
  const flat = own?.map !== undefined || own?.scene !== undefined;
  // a map needs several spectra, and without them the figure stays as it was
  const style = measure.canMap() ? measure.mapStyle() : null;
  if (style) select("marks").value = style;
  else if (isStyle(select("marks").value)) select("marks").value = "auto";
  for (const o of select("marks").options) if (isStyle(o.value)) o.hidden = o.disabled = !style && !measure.canMap();
  $("l-legend").hidden = flat;
  const photon = isPhoton(unit);
  const units: XUnit[] = photon ? (group === "infrared" ? ["cm-1", "nm", "eV"] : ["nm", "eV", "cm-1"]) : isTime(unit) ? ["ns", "us", "ms"] : isAngle(unit) ? ["2theta", "q"] : isHeat(unit) ? ["C", "K"] : isOhm(unit) ? ["ohm", "Hz"] : [];
  /** Impedance spectra as they are, and not a plot that a tool made of them. */
  const ohms = group === OHM && !measure.view();
  $("f-unit").hidden = !units.length || ((own?.ownUnit ?? false) && !ohms);
  document.querySelector("#f-unit legend")!.textContent = flat ? "Axes" : ohms ? "Plot" : "Horizontal axis";
  $("l-norm").hidden = own !== null;
  $("l-strip").hidden = !photon || group === "infrared" || (own?.ownUnit ?? false) || flat;
  $("l-as").hidden = group !== "infrared" || own !== null;
  $("l-amps").hidden = group !== VOLTS || own !== null || normalise !== "none" || !shown().some(isMeasured);
  $("l-exo").hidden = !heats().length;
  $("l-flat").hidden = (group !== "infrared" && group !== "xrd") || own !== null;
  $("l-marks").hidden = group === IMAGE || (own !== null && !flat && !ohms);
  for (const id of OHM_CONTROLS) $(id).closest("label")!.hidden = !ohms || !impedances.inPlane();
  $("l-colors").hidden = group === IMAGE || flat;
  const maps = isPlane(group);
  planes.controls();
  if (maps) {
    $("f-plane").hidden ||= own?.plane === undefined;
    if (own?.plane) $("l-legend").hidden = !(own.plane.sets.length > 1 || own.plane.sets[0].signs);
    $("l-colors").hidden = $("l-marks").hidden = true;
  }
  $("l-stack").hidden = own !== null || shown().length < 2 || input("log").checked;
  $("l-spacing").hidden = !stacked();
  const shifts = isNmr(group);
  $("l-log").hidden = group === "infrared" || flat || shifts || maps || group === OHM;
  $("l-xlog").hidden = !canWide(unit) || (own !== null && (!own.xLog || own.unit !== undefined));
  $("l-taken").hidden = own !== null || normalise !== "none" || !shown().some((t) => isSorption(t.kind));
  $("l-tall").hidden = !shifts || own !== null;
  if (shifts) input("log").checked = false;
  if (units.length) {
    $("unit").replaceChildren(
      ...units.map((u) =>
        segment(UNIT_NAME[u], u === unit, () => {
          if (u === unit) return;
          if (ohms) {
            // these are two plots of the same readings, and share neither an axis nor its title
            [unit, range] = [u, undefined];
            input("xlog").checked = isWide(u);
            for (const id of ["xlabel", "ylabel", "rlabel", "xstep", "ystep"]) input(id).value = "";
            unsaved = true;
            return update();
          }
          const wave = waveNow();
          const move = (v: number) => convertX(v, unit, u, wave);
          if (range) range = [move(range[0]), move(range[1])].sort((a, b) => a - b) as [number, number];
          const at = input("at");
          if (at.value !== "" && Number(at.value) > 0) at.value = tidyNumber(move(Number(at.value)));
          // the scale along the top takes over the unit that the axis had
          if (input("above").value === u) input("above").value = unit;
          input("xstep").value = "";
          unit = u;
          update();
        }),
      ),
    );
  }
  $("l-jacobian").hidden = !photon || own !== null || !shown().some((t) => t.kind === "emission" && t.xUnit !== unit);
  select("norm").value = normalise;
  $("l-columns").hidden = $("l-letters").hidden = !(beside() > 1);
  const two = split() || (ohms && own?.right !== undefined);
  const bars = group === BARS;
  for (const id of BAR_CONTROLS) $(id).closest("label")!.hidden = !bars;
  if (bars) {
    const stack = isStack(select("bars-as").value as BarStyle);
    $("bars-each").closest("label")!.hidden = shown().length !== 1 || ["points", "line"].includes(select("bars-as").value);
    $("bars-dots").closest("label")!.hidden = stack || !shown().some((t) => t.cells?.some((c) => c.values.length > 1));
    $("l-log").hidden = stack;
    if (stack) input("log").checked = false;
  }
  $("l-range").hidden = bars || own?.unit !== undefined;
  const upright = own?.scene !== undefined || group === IMAGE || own?.plane !== undefined;
  $("f-heights").hidden = own?.yRange !== undefined || flat || group === IMAGE;
  $("l-right").hidden = $("l-rlabel").hidden = $("l-tint").hidden = !two;
  if (ohms) $("l-tint").hidden = true;
  const apart = $("two-axes");
  apart.hidden = (own !== null && !bars) || (bars && isStack(select("bars-as").value as BarStyle)) || !(two || (group !== "infrared" && clash()));
  apart.textContent = two ? "One vertical axis again" : "Give them an axis each";
  const offered = own?.ownUnit || flat ? [] : offersAbove();
  if (!own && select("above").value && !offered.includes(select("above").value)) select("above").value = "";
  $("l-above").hidden = !offered.length;
  for (const o of select("above").options) o.hidden = o.disabled = o.value !== "" && !offered.includes(o.value);
  $("l-gap").hidden = own !== null || group === IMAGE;
  $("l-frame").hidden = upright;
  input("grid").parentElement!.hidden = (upright && !maps) || flat;
  for (const id of ["xstep", "ystep"]) input(id).parentElement!.hidden = (upright && !maps) || (id === "xstep" && (bars || acrossLog()));
  $("l-at").hidden = normalise !== "at" || own !== null;
  $("at-label").textContent = `Position (${isWide(unit) ? axisName(unit) : UNIT_NAME[unit]})`;
}

/* ---------- several panels in one figure ---------- */

/** What belongs to one panel while another one is on screen. */
interface PanelState {
  /** Ids of the traces that are ticked in it. */
  visible: Set<number>;
  controls: Controls;
  view: { group: string; unit: XUnit; range?: [number, number]; normalise: Normalise; normaliseChosen: boolean; kept: Aside | null; heights: typeof heights; onRight: Set<number>; gap: typeof gap; parked: typeof parked };
  structures: Item[];
  notes: NoteItem[];
  measure: MeasureState;
  micrographs: MicrographState;
}

const controlsNow = (ids: string[]): Controls => Object.fromEntries(ids.map((id) => [id, input(id).type === "checkbox" ? input(id).checked : input(id).value]));

function setControls(saved: Controls): void {
  for (const id of [...OWN_CONTROLS, ...SHARED_CONTROLS]) {
    const c = $<HTMLInputElement | HTMLSelectElement>(id);
    const v = saved[id];
    // spectra along the axes of a map are options by their number, and are only filled in later
    if ((id === "plane-over" || id === "plane-beside") && typeof v === "string" && /^(own|none|\d+)$/.test(v) && ![...(c as HTMLSelectElement).options].some((o) => o.value === v)) c.append(el("option", { value: v, textContent: "" }));
    if (typeof v === "boolean") (c as HTMLInputElement).checked = v;
    else if (v !== undefined && (!(c instanceof HTMLSelectElement) || [...c.options].some((o) => o.value === v))) c.value = v;
  }
}

/** Take the settings of the panel at hand out of use. */
function leavePanel(): PanelState {
  return {
    visible: new Set(traces.filter((t) => t.visible).map((t) => t.id)),
    controls: borrowed ?? controlsNow(OWN_CONTROLS),
    view: { group, unit, range, normalise, normaliseChosen, kept, heights, onRight, gap, parked },
    structures: structures.swap(),
    notes: notes.swap(),
    measure: measure.swap(),
    micrographs: micrographs.swap(),
  };
}

/** Put the settings of a panel in use. Behind the scenes, the controls on the page are left as they are. */
function enterPanel(s: PanelState, behind = false): void {
  for (const t of traces) t.visible = s.visible.has(t.id);
  if (behind) borrowed = s.controls;
  else setControls(s.controls);
  ({ group, unit, range, normalise, normaliseChosen, kept, heights, onRight, gap, parked } = s.view);
  structures.swap(s.structures);
  notes.swap(s.notes);
  measure.swap(s.measure);
  micrographs.swap(s.micrographs);
}

/** Work something out for every panel in turn, as if it were on screen. */
function each<T>(work: (i: number) => T): T[] {
  if (!several()) return [work(0)];
  const mine = active;
  const out = panels.map((p, i): T => {
    if (i === mine) return work(i);
    const here = leavePanel();
    try {
      enterPanel(p.state!, true);
      [active, wideNow] = [i, p.wide];
      return work(i);
    } finally {
      p.state = leavePanel();
      borrowed = null;
      enterPanel({ ...here, controls: {} });
      [active, wideNow] = [mine, panels[mine].wide];
    }
  });
  return out;
}

function layout(): Layout {
  return { widthCm: Number(select("size").value), ratio: Number(select("ratio").value) || suited, columns: beside() > 1 ? Number(select("columns").value) : 1, letters: select("letters").value as Letters, fontPt: Number(input("font").value) || 8 };
}

/** The panel at hand as an inset, if it is one, in the shape that suits what is in it. */
function insetNow(): Inset | undefined {
  const inset = active ? panels[active]?.inset : undefined;
  return inset && { ...inset, ratio: inset.ratio ?? (group === IMAGE ? micrographs.shape() : ownView()?.shape) ?? undefined };
}

const wholeFigure = (dpi: number): Figure => {
  const all = each(() => {
    const { series, options, plate } = build(dpi);
    return { series, options, plate: plate ?? undefined, wide: wideNow, inset: insetNow() };
  });
  return renderPanels(all, layout());
};

let boxes: Figure["boxes"] = [];

function drawWhole(): void {
  // enough for the screen; the pixels are worked out anew when the figure is saved
  const f = wholeFigure(200);
  geometry = null;
  micrographs.paint(build().options, null);
  document.querySelector("main")!.classList.remove("plate");
  paper.style.removeProperty("--wide");
  boxes = f.boxes.map((b) => ({ x: b.x / f.width, y: b.y / f.height, width: b.width / f.width, height: b.height / f.height }));
  $("figure").innerHTML = f.svg; // every piece of text in it is escaped by renderBody
  structures.overlay(null);
  notes.overlay((board = null));
  leave();
  $("fit").hidden = $("note").hidden = true;
  $("hint").hidden = false;
  $("hint").textContent = `Click a panel to change it.${panels.some((p, i) => i && p.inset) ? " Drag an inset to move it, or its corner to change its size." : ""}`;
  insets.overlay(f);
  writeup.render();
}

function openAt(e: PointerEvent): void {
  const r = paper.getBoundingClientRect();
  const [x, y] = [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  // an inset is drawn on top of the panel around it, and comes after it
  const i = boxes.findLastIndex((b) => x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height);
  if (i >= 0) openPanel(i);
}

function openPanel(i: number): void {
  whole = false;
  if (i !== active) {
    panels[active].state = leavePanel();
    enterPanel(panels[i].state!);
    halfGap = ["", ""];
    [active, wideNow, panels[i].state] = [i, panels[i].wide, null];
  }
  if (!filled() && anything()) setGroup(firstGroup());
  update();
}

/** The width that a figure with several panels takes, by that of one column in the same journal. */
const TWO_COLUMNS: Record<string, string> = { "8.3": "17.1", "8.46": "17.78", "8.9": "18.3", "9": "19", "8": "18" };

/** What the tools of a new panel stand at. */
const FRESH = () => {
  const s = { measure: measure.swap(), micrographs: micrographs.swap() };
  return { measure: measure.swap(s.measure), micrographs: micrographs.swap(s.micrographs) };
};

/**
 * A new panel starts with a kind of traces that no other panel shows, with the next micrograph, or with nothing ticked.
 * `fill` puts something about a micrograph into it instead.
 */
function addPanel(fill?: () => void): void {
  const ticked = new Set(each(() => traces.filter((t) => t.visible).map((t) => t.id)).flat());
  const used = new Set(each(() => group));
  const unseen = fill ? undefined : micrographs.next(new Set(each(() => (group === IMAGE ? micrographs.current()?.id : undefined))));
  const other = fill ? undefined : traces.find((t) => ticked.has(t.id) && !used.has(groupOf(t)));
  const picture = unseen && (group === IMAGE || !other) ? unseen : undefined;
  const fresh = picture ? undefined : other;
  const next = fill || picture ? IMAGE : fresh ? groupOf(fresh) : group;
  if (!several()) {
    panels = [{ wide: false, state: null }];
    active = 0;
  }
  if (beside() < 2) select("size").value = TWO_COLUMNS[select("size").value] ?? select("size").value;
  panels[active].state = leavePanel();
  panels.push({ wide: false, state: null });
  [active, wideNow, whole, kept] = [panels.length - 1, false, false, null];
  [heights, onRight, gap, halfGap] = [{}, new Set(), undefined, ["", ""]];
  restyle();
  for (const id of OWN_CONTROLS) {
    const c = $<HTMLInputElement | HTMLSelectElement>(id);
    if (c instanceof HTMLSelectElement) c.selectedIndex = 0;
    else if (c.type === "checkbox") c.checked = c.defaultChecked;
    else c.value = c.defaultValue;
  }
  for (const t of traces) t.visible = fresh !== undefined && ticked.has(t.id) && groupOf(t) === next;
  [normalise, normaliseChosen] = ["none", false];
  setGroup(next);
  parked = {};
  chooseScale();
  if (picture) micrographs.showing(picture.id);
  fill?.();
  unsaved = true;
  update();
}

/** Put a small copy of the plot into it, to zoom in on a part. */
function addInset(): void {
  const hosts = hostsOf(several() ? panels : [{}]);
  const host = hosts[active] >= 0 ? hosts[active] : active;
  if (!several()) panels = [{ wide: false, state: null }];
  const unseen = group === IMAGE ? (micrographs.next(new Set(each(() => (group === IMAGE ? micrographs.current()?.id : undefined)))) ?? micrographs.current()) : undefined;
  const was = leavePanel();
  const { view, controls } = was;
  // a tool's own plot is explained by the ordinary one inside it
  const plain = view.kept;
  panels[active].state = was;
  const at = host + 1 + hosts.filter((h) => h === host).length;
  panels.splice(at, 0, { wide: false, state: null, inset: { size: 0.42 } });
  [active, wideNow, whole] = [at, false, false];
  enterPanel({
    ...was,
    visible: new Set(was.visible),
    controls: { ...controls, legend: "none", strip: false, above: "", xstep: "", ystep: "", ...(plain && { log: plain.log, xlabel: plain.xlabel, ylabel: plain.ylabel, marks: plain.marks ?? "auto" }) },
    view: { ...view, ...(plain && { unit: plain.unit, range: plain.range }), kept: null, onRight: new Set(view.onRight) },
    structures: [],
    notes: [],
    ...FRESH(),
  });
  if (unseen) micrographs.showing(unseen.id);
  restyle();
  unsaved = true;
  update();
}

function removePanel(i: number): void {
  const before = snapshot();
  const what = nameOf(i);
  const hosts = hostsOf(panels);
  // what is drawn inside it goes with it, unless nothing else would be left
  const gone = panels.map((_, k) => k === i || (hosts[k] === i && beside() > 1));
  if (gone[active]) {
    const next = gone.findLastIndex((g, k) => !g && k < active);
    const to = next >= 0 ? next : gone.indexOf(false);
    leavePanel();
    enterPanel(panels[to].state!);
    [active, panels[to].state] = [to, null];
  }
  const mine = panels[active];
  panels = panels.filter((_, k) => !gone[k]);
  active = panels.indexOf(mine);
  if (!several()) [panels, active, whole] = [[], 0, false];
  wideNow = panels[active]?.wide ?? false;
  restyle();
  unsaved = true;
  update();
  offer(`${what} was removed. Its traces are still in the list.`, "Bring it back", () => restoreWork(before));
}

/** Panels with what is drawn inside them, as places in the list. */
function blocks(): number[][] {
  const hosts = hostsOf(panels);
  return hosts.flatMap((h, i) => (h < 0 ? [[i, ...hosts.flatMap((o, k) => (o === i ? [k] : []))]] : []));
}
/** The order after this panel changes places with its neighbour, or null at an end. An inset can go over to the next panel. */
function movedPanels(i: number, by: -1 | 1): number[] | null {
  if (hostsOf(panels)[i] >= 0) {
    if (i + by < 1 || i + by >= panels.length) return null;
    return panels.map((_, k) => (k === i ? i + by : k === i + by ? i : k));
  }
  const all = blocks();
  const at = all.findIndex((b) => b[0] === i);
  if (!all[at + by]) return null;
  return all.map((b, k) => (k === at ? all[at + by] : k === at + by ? all[at] : b)).flat();
}
function movePanel(i: number, by: -1 | 1): void {
  const order = movedPanels(i, by);
  if (!order) return;
  const [mine, moved] = [panels[active], panels[i]];
  panels = order.map((k) => panels[k]);
  active = panels.indexOf(mine);
  unsaved = true;
  update();
  const now = panels.indexOf(moved);
  $("panel-list").querySelector<HTMLElement>(`[data-move="${now} ${by}"]:enabled, [data-move="${now} ${-by}"]`)?.focus();
}
/** Draw a panel inside the one before it, or on its own again. */
function setInset(i: number, inset: Inset | undefined): void {
  const { inset: _, ...rest } = panels[i];
  panels[i] = { ...rest, ...(inset && { inset, wide: false }) };
  wideNow = panels[active].wide;
  restyle();
  unsaved = true;
  update();
}
/** "Panel b" or "Inset in panel a". */
function nameOf(i: number): string {
  const letter = letterAt(i);
  return i && panels[i].inset ? `Inset${beside() > 1 ? ` in panel ${letter}` : ""}` : `Panel ${letter}`;
}

/** The row over the figure that says which panel is on screen, and the list of panels beside the whole figure. */
function panelBar(): void {
  const { letters } = layout();
  document.querySelector("main")!.classList.toggle("whole", whole);
  const alone = !traces.length && micrographs.count() > 0;
  $("h-traces").textContent = whole ? "Panels" : alone ? "Micrographs" : "Traces";
  $("h-pictures").hidden = alone || !micrographs.count();
  paper.setAttribute("aria-label", whole ? "The whole figure. The buttons above it open its panels." : "Figure. Arrow keys move the readout.");
  $("panels").hidden = !anything();
  const add = el("button", { type: "button", id: "add-panel", className: "quiet", onclick: () => addPanel() }, "+ Add a panel");
  add.title = "Keep this plot and make another one beside it, for a figure with parts a, b and so on";
  const show = () => {
    whole = true;
    update();
  };
  const inside = el("button", { type: "button", id: "add-inset", className: "quiet", onclick: addInset }, "+ Add an inset");
  inside.title = "Draw a small plot inside this one, for example to zoom in on a part";
  inside.hidden = whole || !filled();
  const small = panels.filter((p, i) => i && p.inset);
  const short = (i: number) => (i && panels[i].inset ? `Inset${small.length > 1 ? ` ${small.indexOf(panels[i]) + 1}` : ""}` : beside() > 1 ? letterOf(placeOf(panels, i), letters) : "Main plot");
  $("panels").replaceChildren(
    ...(several() ? [el("div", { className: "segments" }, segment("Whole figure", whole, show), ...panels.map((_, i) => segment(short(i), !whole && i === active, () => openPanel(i))))] : []),
    add,
    inside,
  );
  $("panels").querySelectorAll(".segments button").forEach((b, i) => i && (beside() > 1 || panels[i - 1].inset) && b.setAttribute("aria-label", nameOf(i - 1)));
  $("panel-list").replaceChildren(
    ...(whole
      ? each((i) => {
          const inset = i ? panels[i].inset : undefined;
          const name = nameOf(i);
          const names = (group === IMAGE ? micrographs.label() : namesOf(measure.view()?.from ?? shown())) || "Nothing plotted yet";
          const button = (text: string, label: string, to: -1 | 1) => {
            const b = el("button", { type: "button", className: "quiet", disabled: !movedPanels(i, to), onclick: () => movePanel(i, to) }, text);
            b.dataset.move = `${i} ${to}`;
            b.setAttribute("aria-label", label);
            return b;
          };
          const wide = el("input", { type: "checkbox", checked: panels[i].wide });
          wide.onchange = () => {
            panels[i].wide = wide.checked;
            wideNow = panels[active].wide;
            draw();
          };
          const remove = el("button", { type: "button", className: "remove", onclick: () => removePanel(i) }, "\u00d7");
          remove.setAttribute("aria-label", `Remove ${lower(name)}`);
          const within = el("input", { type: "checkbox", checked: inset !== undefined });
          within.onchange = () => setInset(i, within.checked ? { size: 0.42 } : undefined);
          const size = el("input", { type: "range", min: String(100 * SIZES[0]), max: String(100 * SIZES[1]), step: "1", value: String(100 * (inset?.size ?? 0)) });
          size.setAttribute("aria-label", `Size of the ${lower(name)}`);
          size.oninput = () => {
            panels[i].inset = { ...panels[i].inset!, size: Number(size.value) / 100 };
            unsaved = true;
            draw();
          };
          const free = el("button", { type: "button", className: "quiet", onclick: () => setInset(i, { ...panels[i].inset!, at: undefined }) }, "Place it for me");
          return el(
            "li", { className: inset ? "inside" : "" }, el("b", {}, inset ? "\u21b3" : beside() > 1 ? letterOf(placeOf(panels, i), letters) : ""), el("button", { type: "button", className: "quiet open", onclick: () => openPanel(i) }, rich(names)), remove,
            el("div", { className: "more" }, button("\u2191", `Move ${lower(name)} earlier`, -1), button("\u2193", `Move ${lower(name)} later`, 1), ...(inset ? [size] : beside() > 1 ? [el("label", { className: "check" }, wide, " Full width")] : [])),
            ...(i ? [el("div", { className: "more" }, el("label", { className: "check" }, within, ` Inside ${beside() > 1 ? `panel ${letterOf(placeOf(panels, i) - (inset ? 0 : 1), letters)}` : "the main plot"}`), ...(inset?.at ? [free] : []))] : []),
          );
        })
      : []),
  );
}

/* ---------- reading values and zooming ---------- */

const paper = $("paper");
/* Browsers don't agree on whether two taps of a finger are a double-click, so here they always are, and only once. */
let tap = { time: 0, x: 0, y: 0 };
let pressed = { ...tap };
const near = (a: typeof tap, e: PointerEvent, room: number) => Math.hypot(a.x - e.clientX, a.y - e.clientY) < room;
addEventListener("dblclick", (e) => e.isTrusted && e.timeStamp - tap.time < 700 && e.stopPropagation(), { capture: true });
paper.addEventListener("pointerdown", (e) => (pressed = { time: e.timeStamp, x: e.clientX, y: e.clientY }));
paper.addEventListener("pointerup", (e) => {
  if (e.pointerType !== "touch" || !near(pressed, e, 12) || e.timeStamp - pressed.time > 400) return;
  const twice = e.timeStamp - tap.time < 400 && near(tap, e, 36);
  tap = { time: e.timeStamp, x: e.clientX, y: e.clientY };
  if (twice) setTimeout(() => paper.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, clientX: e.clientX, clientY: e.clientY })));
});
$("skip").onclick = (e) => {
  // the address names the page, so it has to stay as it is
  e.preventDefault();
  (pageNow() === "chemistry" ? $("page-chemistry") : $("empty").hidden ? paper : $("open2")).focus();
};
// the figure takes the height that the buttons above it leave
const bar = document.querySelector<HTMLElement>(".bar")!;
new ResizeObserver(() => paper.style.setProperty("--bar", `${bar.offsetHeight}px`)).observe(bar);
let dragFrom: number | null = null;
let cursor: number | null = null;
/** The same up and down, on a map. */
let dragUp = 0;
let cursorUp: number | null = null;
/** A click on a map that may still become a double-click. */
let clicked: ReturnType<typeof setTimeout> | undefined;
/** Is a box being dragged, and not a part of the horizontal axis? */
let boxed = false;
/** Where the pointer was when it last turned a figure in 3D. */
let turning: { x: number; y: number; moved?: boolean } | null = null;

function scale(): number {
  return paper.clientWidth / geometry!.width;
}

function pointAt(e: PointerEvent): number {
  const x = (e.clientX - paper.getBoundingClientRect().left) / scale();
  return Math.min(Math.max(x, geometry!.left), geometry!.right);
}

/** The place of the pointer up and down, on the paper. */
function downAt(e: PointerEvent): number {
  const y = (e.clientY - paper.getBoundingClientRect().top) / scale();
  return Math.min(Math.max(y, geometry!.top), geometry!.bottom);
}
/** The value there on the vertical axis of a map. */
const upTo = (p: number): number => geometry!.yRange[0] + ((geometry!.bottom - p) / (geometry!.bottom - geometry!.top)) * (geometry!.yRange[1] - geometry!.yRange[0]);

/** The value at this height on one of the vertical axes of a plot. */
function valueOn(g: Geometry, side: "left" | "right", p: number): number {
  const log = g.logs ? g.logs[side === "right" ? 1 : 0] : (ownView()?.yLog ?? on("log"));
  const [lo, hi] = side === "right" && g.yRight ? g.yRight : g.yRange;
  const share = (g.bottom - p) / (g.bottom - g.top);
  return log && lo > 0 ? lo * (hi / lo) ** share : lo + share * (hi - lo);
}

/** A map is read across and up. */
function readMap(own: View, p: number, q: number): void {
  const g = geometry!;
  const k = scale();
  [cursor, cursorUp] = [p, q];
  Object.assign($("cross").style, { left: `${p * k}px`, top: `${g.top * k}px`, height: `${(g.bottom - g.top) * k}px` });
  Object.assign($("across").style, { top: `${q * k}px`, left: `${g.left * k}px`, width: `${(g.right - g.left) * k}px` });
  $("cross").hidden = $("across").hidden = false;
  const tip = $("tip");
  tip.replaceChildren(...own.read!(g.toX(p), upTo(q)).map(([name, value]) => el("div", { className: "pair" }, el("span", {}, name), el("span", {}, value))));
  tip.hidden = false;
  const [w, h] = [tip.offsetWidth, tip.offsetHeight];
  tip.style.transform = `translate(${Math.max(0, p * k + 14 + w > paper.clientWidth ? p * k - 14 - w : p * k + 14)}px, ${q * k + 14 + h > paper.clientHeight ? q * k - 14 - h : q * k + 14}px)`;
}

/** What a bar chart says about the name under the pointer. */
function readName(own: View, p: number, clientY?: number): void {
  const g = geometry!;
  const k = scale();
  const i = Math.min(Math.max(Math.round(g.toX(p)), 1), own.names!.length);
  cursor = g.px(i);
  $("cross").hidden = true;
  const tip = $("tip");
  const { options: o } = barsNow();
  const share = o.as === "share";
  tip.replaceChildren(el("b", {}, rich(own.names![i - 1])), ...own.from.flatMap((t, j) => {
    const c = t.cells?.find((q) => q.name === own.names![i - 1]);
    if (!c?.values.length) return [];
    const key = el("i", {});
    key.style.background = own.series[j].tints?.[i - 1] ?? own.series[j].color;
    const error = errorOf(c, o.error, t.given);
    const all = own.from.reduce((sum, q) => sum + Math.abs(meanOf(q.cells?.find((w) => w.name === c.name) ?? { values: [] }) || 0), 0);
    const v = share ? `${((100 * meanOf(c)) / all).toFixed(1)}%` : error !== undefined && error > 0 ? plusMinus(meanOf(c), error) : String(Number(meanOf(c).toPrecision(4)));
    return [el("div", {}, key, el("span", {}, rich(t.name)), el("span", {}, `${v}${c.values.length > 1 ? ` (n = ${c.values.length})` : ""}`))];
  }));
  tip.hidden = false;
  const left = p * k + 12 + tip.offsetWidth > paper.clientWidth ? p * k - 12 - tip.offsetWidth : p * k + 12;
  const y = clientY === undefined ? g.top * k + 8 : clientY - paper.getBoundingClientRect().top + 14;
  tip.style.transform = `translate(${Math.max(0, left)}px, ${Math.min(y, g.bottom * k - tip.offsetHeight - 8)}px)`;
}

const globalUnit = () => unit;
function readout(p: number, clientY?: number): void {
  if (!geometry || !drawn.length) return;
  const bars = ownView();
  if (bars?.names) return readName(bars, p, clientY);
  const unit = bars?.unit ?? globalUnit();
  cursor = p;
  const g = geometry;
  const k = scale();
  const x = g.toX(p);
  const cross = $("cross");
  Object.assign(cross.style, { left: `${p * k}px`, top: `${g.top * k}px`, height: `${(g.bottom - g.top) * k}px` });
  cross.hidden = false;

  const tip = $("tip");
  const head = document.createElement("b");
  const other = isPhoton(unit) ? ` (${group === "infrared" && unit !== "nm" ? `${(convertX(x, unit, "nm") / 1000).toFixed(2)} \u03bcm` : unit === "eV" ? `${convertX(x, unit, "nm").toFixed(1)} nm` : `${convertX(x, unit, "eV").toFixed(3)} eV`})` : "";
  const angle = isAngle(unit);
  if (angle) {
    const q = convertX(x, unit, "q", waveNow());
    const d = `d = ${((2 * Math.PI) / q).toFixed(3)} \u00c5`;
    head.textContent = unit === "q" ? `q = ${x.toFixed(3)} \u00c5\u207b\u00b9 (${d})` : `2\u03b8 = ${x.toFixed(2)}\u00b0 (${d})`;
  } else head.textContent = `${unit === "eV" ? x.toFixed(3) : isTime(unit) || canWide(unit) || unit === "other" ? Number(x.toPrecision(4)) : unit === "ppm" ? x.toFixed(group === "nmr 1H" ? 3 : 2) : unit === "V" || unit === "min" ? x.toFixed(3) : unit === "mins" ? x.toFixed(2) : x.toFixed(1)} ${unit === "other" ? "" : unit === "mins" ? "min" : unit === "raman" ? "cm\u207b\u00b9" : unit === "size" ? "nm" : unit === "lag" ? "\u03bcs" : unit === "Hz" ? "Hz" : UNIT_NAME[unit]}${other}`;
  // the distance between two lines is a coupling constant
  const mhz = unit === "ppm" ? shown().find((t) => t.nmr?.mhz)?.nmr!.mhz : undefined;
  if (mhz && dragFrom !== null) head.textContent += `, ${(Math.abs(x - g.toX(dragFrom)) * mhz).toFixed(1)} Hz wide`;
  const rows = drawn.slice(0, 12).flatMap((s) => {
    // between two points there is nothing to read, so take the one under the pointer
    const near = s.marks === "points" ? s.x.reduce((best, q, i) => (Math.abs(g.px(q) - p) < Math.abs(g.px(s.x[best]) - p) ? i : best), 0) : -1;
    if (near >= 0 && Math.abs(g.px(s.x[near]) - p) > 8) return [];
    const v = (near < 0 ? valueAt(s, x) : s.y[near]) - (s.shift ?? 0);
    if (!Number.isFinite(v)) return [];
    const row = document.createElement("div");
    const key = document.createElement("i");
    key.style.background = s.color;
    const name = document.createElement("span");
    name.textContent = (s.names?.[near] ?? s.label).replace(/[_^]\{([^{}]*)\}/g, "$1");
    const value = document.createElement("span");
    value.textContent = Math.abs(v) >= 1e5 || (v !== 0 && Math.abs(v) < 1e-3) ? v.toExponential(2) : String(Number(v.toPrecision(4)));
    row.append(key, name, value);
    return [row];
  });
  // the nearest line of each crystal, when the pointer is on it
  for (const r of under) {
    const near = r.lines.filter((l) => l.height > 0.01 && Math.abs(g.px(l.x) - p) < 3).sort((a, b) => b.height - a.height)[0];
    if (!near) continue;
    const row = document.createElement("div");
    const key = document.createElement("i");
    key.style.background = r.color;
    const name = document.createElement("span");
    name.textContent = r.name.replace(/[_^]\{([^{}]*)\}/g, "$1");
    row.append(key, name, near.text);
    rows.push(row);
  }
  tip.replaceChildren(head, ...rows);
  tip.hidden = false;
  const left = p * k + 12 + tip.offsetWidth > paper.clientWidth ? p * k - 12 - tip.offsetWidth : p * k + 12;
  // beside the pointer, but never below the plot area
  const y = clientY === undefined ? g.top * k + 8 : clientY - paper.getBoundingClientRect().top + 14;
  tip.style.transform = `translate(${Math.max(0, left)}px, ${Math.min(y, g.bottom * k - tip.offsetHeight - 8)}px)`;
}

function leave(): void {
  cursor = cursorUp = null;
  for (const id of ["cross", "across", "tip", "band"]) $(id).hidden = true;
}

/** Show this part of the horizontal axis. What a map says goes with the part that is shown. */
function zoomTo(part: [number, number] | undefined): void {
  range = part;
  if (measure.mapStyle()) measure.render();
  draw();
}

paper.addEventListener("pointermove", (e) => {
  if (!geometry) return;
  if (geometry.solid) {
    if (!turning) return;
    const [dx, dy] = [e.clientX - turning.x, e.clientY - turning.y];
    if (!turning.moved && Math.hypot(dx, dy) < 3) return;
    turning = { x: e.clientX, y: e.clientY, moved: true };
    return ownView()?.turned?.(dx * 0.4, dy * 0.4, false);
  }
  const p = pointAt(e);
  const own = ownView();
  if (own?.read) {
    const q = downAt(e);
    readMap(own, p, q);
    if (dragFrom === null) return;
    const k = scale();
    Object.assign($("band").style, { left: `${Math.min(p, dragFrom) * k}px`, width: `${Math.abs(p - dragFrom) * k}px`, top: `${Math.min(q, dragUp) * k}px`, height: `${Math.abs(q - dragUp) * k}px` });
    $("band").hidden = Math.max(Math.abs(p - dragFrom), Math.abs(q - dragUp)) * k < 4;
    return;
  }
  readout(p, e.clientY);
  if (dragFrom === null) return;
  const k = scale();
  const [upper, lower] = boxed ? [dragUp, downAt(e)].sort((a, b) => a - b) : [geometry.top, geometry.bottom];
  Object.assign($("band").style, { left: `${Math.min(p, dragFrom) * k}px`, width: `${Math.abs(p - dragFrom) * k}px`, top: `${upper * k}px`, height: `${(lower - upper) * k}px` });
  $("band").hidden = Math.max(Math.abs(p - dragFrom), boxed ? lower - upper : 0) * k < 4;
});
paper.addEventListener("pointerdown", (e) => {
  if (whole && e.button === 0) return void openAt(e);
  // there is nothing between two names to zoom in on
  if (!geometry || e.button !== 0 || group === BARS || ownView()?.unit) return;
  if (geometry.solid) turning = { x: e.clientX, y: e.clientY };
  else [dragFrom, dragUp, boxed] = [pointAt(e), downAt(e), e.shiftKey && !measure.dragFits()];
  paper.setPointerCapture(e.pointerId);
});
/** The figure stays where it was turned to. */
function stopTurning(): void {
  const moved = turning?.moved;
  turning = null;
  // a click on it isn't a turn. Drawing it again between two clicks would also keep a double-click from being one
  if (!moved) return;
  unsaved = true;
  ownView()?.turned?.(0, 0, true);
}
paper.addEventListener("pointerup", (e) => {
  stopTurning();
  if (dragFrom === null || !geometry) return;
  const [a, b] = [dragFrom, pointAt(e)];
  dragFrom = null;
  $("band").hidden = true;
  const own = ownView();
  if (own?.read) {
    const [c, d] = [dragUp, downAt(e)];
    const [across, up] = [Math.abs(a - b) * scale() >= 6, Math.abs(c - d) * scale() >= 6];
    if (!across && !up) {
      const at = [geometry.toX(b), upTo(d)] as const;
      if (!own.plane) return own.pointed?.(...at);
      // naming a peak draws the map again, so wait whether this is the first half of a double-click
      clearTimeout(clicked);
      clicked = setTimeout(() => ownView()?.pointed?.(...at), 280);
      return;
    }
    const [x, y] = [[a, b].map(geometry.toX), [c, d].map(upTo)].map((v) => v.sort((p, q) => p - q) as [number, number]);
    leave();
    unsaved = true;
    if (across) range = x;
    if (up) own.zoomed?.(y);
    else zoomTo(range);
    return;
  }
  if (boxed) {
    const [upper, lower] = [dragUp, downAt(e)].sort((p, q) => p - q);
    const g = geometry;
    const [across, up] = [Math.abs(a - b) * scale() >= 6, (lower - upper) * scale() >= 6];
    if (!across && !up) return;
    leave();
    unsaved = true;
    // a box as wide as a line only sets the heights
    if (up && !own?.yRange) for (const side of ["left", "right"] as const) if (side === "left" || g.yRight) setHeight(side, [lower, upper].map((p) => valueOn(g, side, p)) as [number, number]);
    if (across) range = [g.toX(a), g.toX(b)].sort((p, q) => p - q) as [number, number];
    return draw();
  }
  if (Math.abs(a - b) * scale() < 6) return;
  const dragged = [geometry.toX(a), geometry.toX(b)].sort((p, q) => p - q) as [number, number];
  leave();
  if (measure.dragFits()) {
    range ??= geometry.xRange; // keep the view still while the fit changes
    measure.dragged(dragged);
    return;
  }
  range = dragged;
  draw();
});
paper.addEventListener("pointercancel", () => {
  stopTurning();
  dragFrom = null;
  leave();
});
paper.addEventListener("pointerleave", () => dragFrom === null && leave());
paper.addEventListener("dblclick", () => {
  clearTimeout(clicked);
  if (!geometry) return;
  const own = ownView();
  if (own?.unit) return void (setHeight("left", undefined), draw());
  if (own?.usual) return own.usual();
  if (own?.zoomed) {
    range = undefined;
    return own.zoomed();
  }
  setHeight("left", undefined);
  setHeight("right", undefined);
  if (group === BARS) return draw();
  if (!own && isNmr(group)) {
    // first the part with peaks in it, and then all that was recorded
    if (!range && input("tall").value === "1") range = shown().reduce<[number, number] | undefined>((r, t) => [Math.min(r?.[0] ?? Infinity, t.x[0]), Math.max(r?.[1] ?? -Infinity, t.x[t.x.length - 1])], undefined);
    else [range, input("tall").value] = [undefined, "1"];
    return draw();
  }
  range = own?.view && !range && !own.series[0].marks ? [own.series[0].x[0], own.series[0].x[own.series[0].x.length - 1]] : undefined;
  draw();
});
let saying = 0;
/** Tell a screen reader what stands under the readout, once the keys have come to rest. */
function sayReadout(): void {
  clearTimeout(saying);
  saying = window.setTimeout(() => {
    const lines = [...$("tip").children].map((row) => [...row.children].map((c) => c.textContent).filter(Boolean).join(" ") || row.textContent);
    $("say").textContent = $("tip").hidden ? "" : lines.join(", ");
  }, 350);
}
paper.addEventListener("keydown", (e) => {
  if (!geometry) return;
  const own = ownView();
  const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (own?.turned && way) {
    const by = e.shiftKey ? 15 : 3;
    own.turned(way[0] * by, way[1] * by, true);
    unsaved = true;
    return e.preventDefault();
  }
  const step = own?.names ? (geometry.right - geometry.left) / own.names.length : ((geometry.right - geometry.left) / 200) * (e.shiftKey ? 10 : 1);
  if (own?.read && (way || e.key === "Enter")) {
    const [p, q] = [cursor ?? (geometry.left + geometry.right) / 2, cursorUp ?? (geometry.top + geometry.bottom) / 2];
    if (way) {
      readMap(own, Math.min(Math.max(p + way[0] * step, geometry.left), geometry.right), Math.min(Math.max(q + way[1] * step, geometry.top), geometry.bottom));
      sayReadout();
    } else own.pointed?.(geometry.toX(p), upTo(q));
    return e.preventDefault();
  }
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
    const from = cursor ?? (geometry.left + geometry.right) / 2;
    readout(Math.min(Math.max(from + (e.key === "ArrowLeft" ? -step : step), geometry.left), geometry.right));
    sayReadout();
    e.preventDefault();
  } else if (e.key === "Escape") {
    leave();
  }
});
paper.addEventListener("blur", leave);

/* ---------- saving ---------- */

/** The figure in dots, on white. */
async function dots(dpi: number, { svg, widthCm, heightCm }: Paper = figureNow(dpi)): Promise<HTMLCanvasElement> {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round((widthCm / 2.54) * dpi);
  canvas.height = Math.round((heightCm / 2.54) * dpi);
  const sized = svg.replace(/width="[\d.]+cm" height="[\d.]+cm"/, `width="${canvas.width}" height="${canvas.height}"`);
  const url = URL.createObjectURL(new Blob([sized], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    canvas.getContext("2d", { willReadFrequently: true })!.drawImage(img, 0, 0);
  } finally {
    URL.revokeObjectURL(url);
  }
  return canvas;
}

async function png(dpi: number, paper?: Paper): Promise<Blob> {
  const canvas = await dots(dpi, paper);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  if (!blob) throw new Error("the figure is too large at this resolution");
  return new Blob([setDpi(new Uint8Array(await blob.arrayBuffer()), dpi)], { type: "image/png" });
}

function download(blob: Blob, name: string): void {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  $("saved").textContent = `Saved ${name} to your downloads.`;
}

function saving(id: string, work: () => Promise<void> | void): void {
  $(id).addEventListener("click", async () => {
    $("saved").textContent = "";
    try {
      await work();
      unsaved = false;
    } catch (e) {
      $("saved").textContent = `That didn't work: ${(e as Error).message}.`;
    }
  });
}

saving("png", async () => download(await png(Number(select("dpi").value)), "figure.png"));
saving("tiff", async () => {
  const dpi = Number(select("dpi").value);
  const canvas = await dots(dpi);
  const from = canvas.getContext("2d", { willReadFrequently: true })!;
  download(writeTiff(canvas.width, canvas.height, dpi, (row, count) => from.getImageData(0, row, canvas.width, count).data), "figure.tif");
});
saving("svg", () => download(new Blob([figureNow(600).svg], { type: "image/svg+xml" }), "figure.svg"));
saving("pdf", async () => {
  $("saved").textContent = PRINTING;
  await printDrawing(figureNow(600).svg, "figure");
});
saving("csv", () => {
  const sheet = (letter?: string): Sheet[] => {
    const { series, options, own } = build();
    if (own?.names) return [{ series: [], xLabel: options.xLabel, yLabel: options.yLabel, named: barsNow().traces, order: own.names, letter }];
    return [...(own?.sheet ? [{ series: [], xLabel: options.xLabel, yLabel: options.yLabel, table: own.sheet, letter }] : series.length ? [{ series, ...options, letter }] : []), ...(group === IMAGE ? micrographs.sheets(letter) : [])];
  };
  const sheets = whole ? each((i) => sheet([beside() > 1 ? letterAt(i) : "", i && panels[i].inset ? "inset" : ""].filter(Boolean).join(" "))).flat() : sheet();
  if (!sheets.length) throw new Error(group === IMAGE ? "there are no numbers to save yet, so measure something on the picture first" : "there is no curve on the figure, so tick one in the list first");
  // the byte-order mark makes Excel read accents and superscripts correctly
  download(new Blob(["\ufeff", toCsv(...sheets)], { type: "text/csv" }), "figure.csv");
});
async function saveWork(): Promise<void> {
  const now = snapshot();
  const pictures = await Promise.all(now.pictures.map(packPicture));
  const packed = await Promise.all(now.traces.map(packSpectrum));
  download(new Blob([writeWork({ ...now, traces: packed, pictures }, version)], { type: "application/json" }), workName);
  drafts.saved(now);
}
saving("work", saveWork);
saving("copy", async () => {
  await navigator.clipboard.write([new ClipboardItem({ "image/png": png(Number(select("dpi").value)) })]);
  $("saved").textContent = "Copied. Paste it into Word or PowerPoint, then set the width to match the size above.";
});

/* ---------- saved work ---------- */

let workName = "work.quantaplot";

function snapshot(): Work {
  const pieces = chemistry.save();
  return { ...(pieces && { chemistry: { ...pieces, shown: pageNow() === "chemistry" } }), ...figureWork() };
}

function figureWork(): Work {
  return {
    traces: traces.map((t) => ({ ...t })),
    pictures: micrographs.all().map((p) => ({ ...p })),
    ...plotNow(true),
    ...(ownCrystals().length && { crystals: ownCrystals() }),
    text: structuredClone(writeup.save()),
    ...(several() && { panels: each((i) => ({ ...plotNow(false), wide: panels[i].wide, ...(i && panels[i].inset && { inset: panels[i].inset }), visible: traces.filter((t) => t.visible).map((t) => t.id) })), active, whole }),
  };
}

/** The settings of the panel at hand, for saving. The rest of the figure's settings go with the one on screen. */
const plotNow = (first: boolean): Plot => ({
  controls: { ...(borrowed ?? controlsNow(OWN_CONTROLS)), ...(first && controlsNow(SHARED_CONTROLS)) },
  view: { group, unit, range, normalise, normaliseChosen, aside: kept ?? undefined, ...(Object.keys(heights).length && { heights }), ...(onRight.size && { right: [...onRight] }), ...(gap && { gap }), ...(Object.keys(parked).length && { parked }) },
  notes: notes.save((on) => !on.startsWith("image ") || micrographs.all().some((p) => p.id === Number(on.split(" ")[1]))),
  structures: structures.save(),
  measure: structuredClone(measure.save(first)),
  ...(micrographs.count() && { micrograph: micrographs.save(first) }),
});

/** Put saved settings on the page. Afterwards they are those of the panel on screen. */
async function restorePlot(p: Plot): Promise<void> {
  setControls({ ...NEWER, ...p.controls });
  ({ group, unit, range, normaliseChosen, gap } = p.view);
  [heights, onRight, halfGap, parked] = [p.view.heights ?? {}, new Set(p.view.right), ["", ""], p.view.parked ?? {}];
  notes.load(p.notes);
  normalise = [...select("norm").options].some((o) => o.value === p.view.normalise) ? (p.view.normalise as Normalise) : "none";
  if (anything() && !filled()) {
    group = firstGroup();
    unit = traces[0]?.xUnit ?? "other";
    range = undefined;
  }
  await structures.load(p.structures);
  measure.load(p.measure);
  micrographs.load(p.micrograph);
  kept = measure.tool() ? (p.view.aside ?? null) : null;
}

/** Is work being put on the page? Then it isn't all there yet. */
let restoring = false;

async function restoreWork(w: Work): Promise<void> {
  restoring = true;
  try {
    await restoreFigure(w);
  } finally {
    restoring = false;
  }
  const { chemistry: pieces } = w;
  await chemistry.load(pieces).catch(() => void problem("The equations and structures couldn't be restored."));
  turn(pieces && (pieces.shown || !anything()) ? "chemistry" : "figure");
  update();
  unsaved = false;
}

async function restoreFigure(w: Work): Promise<void> {
  measure.reset();
  micrographs.reset();
  micrographs.give(w.pictures);
  setCrystals(w.crystals ?? []);
  [panels, active, whole, kept] = [[], 0, false, null];
  traces = w.traces;
  nextId = Math.max(nextId, ...traces.map((t) => t.id + 1));
  try {
    // the other panels first, so that the one that was on screen ends up there
    const states: PanelState[] = [];
    const seen = new Set(traces.filter((t) => t.visible).map((t) => t.id));
    for (const p of w.panels ?? []) {
      for (const t of traces) t.visible = p.visible.includes(t.id);
      await restorePlot(p);
      states.push(leavePanel());
    }
    if (states.length > 1) {
      panels = states.map((state, i) => ({ wide: w.panels![i].wide, state, ...(i && w.panels![i].inset && { inset: w.panels![i].inset }) }));
      active = Math.min(Math.max(w.active ?? 0, 0), panels.length - 1);
    }
    for (const t of traces) t.visible = seen.has(t.id);
    await restorePlot(w);
    whole = several() && w.whole === true;
    wideNow = panels[active]?.wide ?? false;
    styled = style().join();
    writeup.load(w.text);
  } catch {
    measure.reset();
    problem("The traces were restored, but not everything that was set on them.");
  }
}

/* ---------- undo ---------- */

/** All of the figure as it is, apart from the numbers of the traces and pictures, which are never changed in place. */
function apart<T>(v: T): T {
  if (Array.isArray(v)) return v.map(apart) as T;
  if (typeof v !== "object" || v === null || Object.getPrototypeOf(v) !== Object.prototype) return v;
  return Object.fromEntries(Object.entries(v).map(([k, o]) => [k, apart(o)])) as T;
}

const past = createHistory({
  take: () => apart(figureWork()),
  async put(w) {
    restoring = true;
    try {
      await restoreFigure(apart(w));
    } finally {
      restoring = false;
    }
    update();
    unsaved = true;
  },
  told(can) {
    ($("undo") as HTMLButtonElement).disabled = !can.undo;
    ($("redo") as HTMLButtonElement).disabled = !can.redo;
    $("steps").hidden = !can.undo && !can.redo;
  },
  busy: () => dragFrom !== null || turning !== null || restoring,
});

/* ---------- work that wasn't saved ---------- */

const drafts = createDrafts($("drafts"), $<HTMLInputElement>("keep-draft"), version, {
  take() {
    const written = chemistry.count() > 0;
    // an example is quickly there again
    if (!written && !structures.count() && [...traces, ...micrographs.all()].every((t) => /(^E| e)xample$/.test(t.source))) return null;
    const names = [...new Set(traces.map((t) => (t.scan ?? t.loop?.replace(/ \d+$/, "") ?? t.name).replace(/[_^]\{([^{}]*)\}/g, "$1"))), ...micrographs.all().map((p) => p.name)];
    return { work: snapshot(), names: [...names, ...(written ? ["equations and structures"] : [])] };
  },
  busy: () => dragFrom !== null || turning !== null || restoring,
  empty: () => !anything() && !structures.count() && !chemistry.count(),
  // the same way as a file, so that nothing is taken on trust, and what older versions wrote is understood
  async open(work, by) {
    const [packed, pictures] = await Promise.all([Promise.all(work.traces.map(packSpectrum)), Promise.all(work.pictures.map(packPicture))]);
    await take({ work: writeWork({ ...work, traces: packed, pictures }, by) }, "work.quantaplot");
    unsaved = true;
    drafts.note();
  },
});

$("undo").addEventListener("click", () => void past.undo());
$("redo").addEventListener("click", () => void past.redo());
addEventListener("keydown", (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || pageNow() !== "figure" || document.querySelector("dialog[open]")) return;
  const key = e.key.toLowerCase();
  const back = key === "z" && !e.shiftKey;
  if (!back && key !== "y" && !(key === "z" && e.shiftKey)) return;
  // what was typed is taken back by the browser, letter by letter
  const at = e.target as HTMLElement;
  if (at.matches?.("textarea, [contenteditable]") || (at instanceof HTMLInputElement && ["text", "number"].includes(at.type))) return;
  e.preventDefault();
  void (back ? past.undo() : past.redo());
});

for (const type of ["input", "change"]) {
  $("page-figure").addEventListener(type, (e) => {
    if (["file", "folder", "keep-draft"].includes((e.target as HTMLElement).id)) return;
    unsaved = true;
    drafts.note();
  });
}
addEventListener("beforeunload", (e) => {
  if (unsaved && (anything() || chemistry.count())) e.preventDefault();
});
addEventListener("keydown", (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "s" || !(anything() || chemistry.count())) return;
  e.preventDefault(); // the browser would save this page, without the work
  if (document.querySelector("dialog[open]")) return;
  if (pageNow() === "figure") $("work").click();
  else chemistry.saveWork();
});

/** Bring the first of these parts that is there onto the screen, opened, and go on from it with the keyboard too. */
function lead(...ids: string[]): void {
  const part = ids.map((id) => $(id)).find((e) => !e.hidden);
  if (!part) return;
  const head = part.querySelector<HTMLElement>(":scope > summary") ?? part;
  if (head === part) part.tabIndex = -1;
  const show = () => {
    part.scrollIntoView({ behavior: "smooth", block: "start" });
    head.focus({ preventScroll: true });
  };
  if (part instanceof HTMLDetailsElement && !part.open) {
    // what is in it is only made once it opens, and the page may be too short to scroll until then
    part.addEventListener("toggle", () => requestAnimationFrame(show), { once: true });
    part.open = true;
    return;
  }
  show();
}
$("to-word").addEventListener("click", () => lead("writeup"));
$("to-prepare").addEventListener("click", () => lead("nmr-steps", "plane-steps", "prepare"));
$("to-measure").addEventListener("click", () => lead("measure", "analyse"));

/* ---------- controls ---------- */

for (const id of ["jacobian", "strip"]) input(id).addEventListener("change", draw);
for (const id of ["as", "amps", "exo", "taken", "flat", "stack", "log", "xlog"]) $(id).addEventListener("change", update);
input("spacing").addEventListener("input", draw);
for (const id of ["font", "line", "xlabel", "ylabel", "at"]) input(id).addEventListener("input", draw);
input("font").addEventListener("change", structures.list);
for (const id of ["ratio", "legend", "letters", "above", "frame"]) select(id).addEventListener("change", draw);
for (const id of ["tint", "grid"]) input(id).addEventListener("change", draw);
for (const id of ["rlabel", "xstep", "ystep"]) input(id).addEventListener("input", draw);
for (const [side, ids] of [["left", ["y0", "y1"]], ["right", ["r0", "r1"]]] as const) {
  for (const id of ids) {
    input(id).addEventListener("change", () => {
      const drawn = side === "right" ? geometry?.yRight : geometry?.yRange;
      if (!drawn) return;
      // an axis that runs downwards has its higher end first, but the boxes are for the lower and the higher one
      const now = [...drawn].sort((a, b) => a - b);
      const [a, b] = ids.map((k, i) => (input(k).value === "" ? now[i] : Number(input(k).value) * perNow()));
      if (ids.every((k) => input(k).value === "")) setHeight(side, undefined);
      // a logarithmic axis has no place for zero
      else if (a !== b && !((ownView()?.yLog ?? on("log")) && Math.min(a, b) <= 0)) setHeight(side, [Math.min(a, b), Math.max(a, b)]);
      draw();
    });
  }
}
for (const id of ["g0", "g1"]) {
  input(id).addEventListener("change", () => {
    halfGap = [input("g0").value, input("g1").value];
    const [a, b] = halfGap.map(Number);
    gap = halfGap.includes("") || a === b ? undefined : { unit, part: [Math.min(a, b), Math.max(a, b)] };
    draw();
  });
}
$("two-axes").addEventListener("click", () => {
  if (split()) onRight = new Set([...onRight].filter((id) => !shown().some((t) => t.id === id)));
  else {
    const says = (t: Trace) => (group === BARS ? (t.yTitle ?? "") : measures(t.kind, unitNow(t)));
    const first = says(shown()[0]);
    for (const t of shown()) if (says(t) !== first) onRight.add(t.id);
    // each has its own numbers now, so there is no need to scale them
    normaliseChosen = false;
  }
  chooseScale();
  unsaved = true;
  update();
});
symbols($("symbols"), $("page-figure"), input("xlabel"));

const insets = createInsets(paper, {
  inset: (i) => (i ? panels[i]?.inset : undefined),
  set(i, part) {
    setInset(i, { ...panels[i].inset!, ...part });
  },
  open: openPanel,
});

/** Settings that make up the look of a figure, and not what it shows. */
const LOOK = [...SHARED_CONTROLS, ...BAR_CONTROLS.filter((id) => id !== "bars-order"), "colors", "legend", "strip", "tint", "marks"];

createLooks($("looks"), {
  now: (): Look => ({ controls: controlsNow(LOOK), traces: shown().filter((t) => t.scan === undefined).map(({ color, style }) => ({ color, style })) }),
  use(l) {
    const mine = Object.fromEntries(LOOK.flatMap((id) => (l.controls[id] === undefined || (id === "marks" && isStyle(String(l.controls[id]))) ? [] : [[id, l.controls[id]]])));
    setControls(mine);
    each(() => {
      if (borrowed) borrowed = { ...borrowed, ...Object.fromEntries(Object.entries(mine).filter(([id]) => OWN_CONTROLS.includes(id))) };
      shown().filter((t) => t.scan === undefined).forEach((t, i) => Object.assign(t, { color: l.traces[i]?.color, style: l.traces[i]?.style }));
    });
    styled = style().join();
    unsaved = true;
    update();
  },
  async read(file) {
    const o = await openFile(new Uint8Array(await file.arrayBuffer()), file.name);
    if (!("work" in o)) throw new Error(`${file.name} isn't work saved from Quantaplot.`);
    const w = readWork(o.work);
    const seen = new Set(w.panels?.[w.active ?? 0]?.visible ?? w.traces.filter((t) => t.visible).map((t) => t.id));
    return { controls: { ...NEWER, ...w.controls }, traces: w.traces.filter((t) => seen.has(t.id) && groupOf(t) === w.view.group && t.scan === undefined).map(({ color, style }) => ({ color, style })) };
  },
});
select("marks").addEventListener("change", () => {
  const v = select("marks").value;
  if (isStyle(v)) measure.showMap(v);
  else if (measure.mapStyle()) {
    measure.close();
    select("marks").value = v;
    draw();
  } else draw();
});
select("colors").addEventListener("change", update);

/** Text and line sizes that suit the printed width of a plot. On a slide they have to be read from the back of a room. */
function style(): [font: string, line: string] {
  const width = Number(select("size").value) / (beside() > 1 ? Number(select("columns").value) : 1);
  // these journals ask for letters of 5 to 7 points
  if (["8.9", "18.3"].includes(select("size").value)) return ["7", width < 7 ? "0.75" : "1"];
  if (select("size").value === "24") return width > 20 ? ["18", "2.5"] : width > 10 ? ["14", "2"] : ["11", "1.5"];
  return width < 5.6 ? ["7", "0.75"] : width < 9 ? ["8", "1"] : width < 14 ? ["9", "1.25"] : ["10", "1.25"];
}
/** The sizes that were last set for the user. */
let styled = "";
/** The lines of an NMR spectrum are so close together that it needs a thinner one, unless the user chose a width. */
const thinLine = (): number | undefined => (styled.endsWith(`,${input("line").value}`) ? 0.6 * Number(input("line").value) : undefined);
/** The panels are wider or narrower now. Text and lines change with them, unless the user chose their own. */
function restyle(): void {
  if ([input("font").value, input("line").value].join() === styled) size();
}
function size(): void {
  const s = style();
  [input("font").value, input("line").value] = s;
  styled = s.join();
}
select("columns").addEventListener("change", () => {
  restyle();
  structures.list();
  draw();
});
select("size").addEventListener("change", () => {
  size();
  structures.list();
  draw();
});

select("norm").addEventListener("change", () => {
  normalise = select("norm").value as Normalise;
  normaliseChosen = true;
  if (normalise === "at" && input("at").value === "" && geometry) input("at").value = tidyNumber((geometry.xRange[0] + geometry.xRange[1]) / 2);
  update();
});

for (const id of ["x0", "x1"]) {
  input(id).addEventListener("change", () => {
    const [first, last] = [input("x0").value, input("x1").value];
    const before = range;
    if (first === "" || last === "") {
      // an empty box stands for the end of the data, which shows once everything is drawn
      range = undefined;
      draw();
    }
    const all = geometry!.xRange;
    const [a, b] = [first === "" ? all[0] : Number(first) * perNow(), last === "" ? all[1] : Number(last) * perNow()];
    untyped = [first === "" ? all[0] : undefined, last === "" ? all[1] : undefined];
    zoomTo(first === "" && last === "" ? undefined : a === b ? before : [Math.min(a, b), Math.max(a, b)]);
  });
}

const bars = createBars($("cells"), {
  shown: () => (group === BARS && !whole ? shown() : []),
  redraw() {
    unsaved = true;
    draw();
  },
  update() {
    unsaved = true;
    update();
  },
  add,
  remove(gone) {
    traces = traces.filter((t) => !gone.includes(t));
  },
});
for (const id of BAR_CONTROLS) $(id).addEventListener("change", update);
for (const id of OHM_CONTROLS) $(id).addEventListener("change", () => {
  unsaved = true;
  draw();
});
for (const id of PLANE_CONTROLS) $(id).addEventListener(id === "plane-low" ? "input" : "change", () => {
  unsaved = true;
  // the names of peaks and the list of them go by the lowest line
  if (id === "plane-low") measure.render();
  // a map is lined up with the spectra along its axes
  if (id === "plane-over" || id === "plane-beside") planeSteps.render();
  draw();
});
/** Begin a chart whose numbers are typed. */
for (const id of ["to-bars", "add-bars"]) {
  $(id).addEventListener("click", () => {
    turn("figure");
    // a chart of its own, and not more series beside those that are there
    for (const t of traces) if (t.cells) t.visible = false;
    add(emptyBars());
    setGroup(BARS);
    unsaved = true;
    update();
    $<HTMLDetailsElement>("cells").open = true;
    const first = $("cells").querySelector<HTMLInputElement>('[data-at="0 -1"]');
    first?.focus();
    first?.select();
  });
}
/** A table that a tool made can become a chart. */
barTables.make = (grid) => {
  const [set] = barsIn(grid, grid.title);
  for (const t of traces) if (t.cells) t.visible = false;
  void take(set.offers.length > 1 ? { collection: { sets: [set] } } : { traces: [set.offers[0].read()] }, "The table").then(() => {
    if (traces.some((t) => t.cells && t.visible) && group !== BARS) setGroup(BARS);
    update();
  });
};

const picker = input("file");
for (const id of ["add", "open2"]) $(id).addEventListener("click", () => picker.click());
picker.addEventListener("change", async () => {
  const files = [...picker.files!];
  picker.value = "";
  await open(files);
});
const folderPicker = input("folder");
$("add-folder").addEventListener("click", () => folderPicker.click());
folderPicker.addEventListener("change", async () => {
  const files = [...folderPicker.files!];
  folderPicker.value = "";
  await open(files);
});
for (const [id, by] of [["taller", 1.5], ["shorter", 1 / 1.5]] as const) {
  $(id).addEventListener("click", () => {
    const now = (Number(input("tall").value) || 1) * by;
    // back where it began, without a rest from the division
    input("tall").value = Math.abs(now - 1) < 1e-6 ? "1" : tidyNumber(Math.min(1e6, Math.max(0.01, now)));
    unsaved = true;
    draw();
  });
}
/** Simulated data of one kind, and of many for figures with several panels. */
const EXAMPLES: Record<string, () => Spectrum[]> = {
  spectra: example,
  decay: exampleDecay,
  infrared: exampleInfrared,
  cd: exampleCd,
  scan: exampleScan,
  nmr: exampleNmr,
  nmr2d: exampleNmr2d,
  chrom: exampleRuns,
  cv: exampleCv,
  eis: exampleImpedance,
  dsc: exampleDsc,
  tga: exampleTga,
  sizes: exampleSizes,
  gas: exampleGas,
  xrd: exampleXrd,
  edx: exampleXrays,
};
/** Some take seconds to simulate on a phone, so the button says that it was pressed before the page is busy with it. */
async function showExample(b: HTMLElement, make: () => Spectrum[], pictures?: () => Micrograph[]): Promise<void> {
  if ($("examples").getAttribute("aria-busy")) return;
  const said = $("h-examples").textContent;
  $("h-examples").textContent = "One moment, the data are being simulated";
  $("examples").setAttribute("aria-busy", "true");
  b.classList.add("primary");
  try {
    await new Promise((r) => setTimeout(r, 30));
    putExample(make(), pictures);
    // the button is gone with the start page, so the keyboard goes on from the figure
    if ($("empty").hidden && [document.body, b].includes(document.activeElement as HTMLElement)) paper.focus({ preventScroll: true });
  } finally {
    $("h-examples").textContent = said;
    $("examples").removeAttribute("aria-busy");
    b.classList.remove("primary");
  }
}
function putExample(spectra: Spectrum[], pictures?: () => Micrograph[]): void {
  // something else can have been opened in the meantime
  if ($("empty").hidden) return;
  mapped = new Set();
  if (spectra.length) add(spectra);
  if (pictures) micrographs.add(pictures());
  if (!spectra.length) setGroup(IMAGE);
  input("strip").checked = spectra.some((t) => t.kind === "emission" && t.scan === undefined);
  update();
}
for (const b of $("examples").querySelectorAll<HTMLElement>("[data-of]")) b.addEventListener("click", () => void showExample(b, EXAMPLES[b.dataset.of!] ?? (() => []), { pictures: exampleMicrographs, afm: exampleAfm }[b.dataset.of!]));
$("example").addEventListener("click", () => void showExample($("example"), () => ["spectra", "decay", "infrared", "nmr", "nmr2d", "chrom", "cv", "eis", "dsc", "sizes", "gas", "xrd", "edx"].flatMap((k) => EXAMPLES[k]()), exampleMicrographs));
$("clear").addEventListener("click", () => {
  const before = snapshot();
  measure.reset();
  micrographs.reset();
  prepare.reset();
  structures.reset();
  writeup.reset();
  setCrystals([]);
  [panels, active, whole] = [[], 0, false];
  traces = [];
  notes.reset();
  [heights, onRight, gap, halfGap, parked] = [{}, new Set(), undefined, ["", ""], {}];
  for (const id of ["xlabel", "ylabel", "rlabel", "above", "xstep", "ystep"]) input(id).value = "";
  group = "photon";
  range = undefined;
  normalise = "none";
  normaliseChosen = false;
  $("problems").replaceChildren();
  update();
  // the other page stays as it is, and may have changed by then
  $("saved").textContent = "";
  regret = offer("Everything was removed.", "Bring it back", () => restoreWork({ ...before, chemistry: snapshot().chemistry }));
  unsaved = false;
});

/** Cells copied in Excel arrive as text, with a picture of them beside it. */
addEventListener("paste", (e) => {
  if ((e.target as HTMLElement).closest?.("input, textarea, [contenteditable], dialog") || document.querySelector("dialog[open]")) return;
  const text = e.clipboardData?.getData("text/plain") ?? "";
  const files = [...(e.clipboardData?.files ?? [])];
  if (pageNow() === "chemistry" && text) {
    if (!looksLikeMolfile(text)) return;
    e.preventDefault();
    void chemistry.addText(text, "").catch((error: Error) => problem(error.message));
  } else if (/\d[^\n]*\n[^\n]*\d/.test(text)) {
    e.preventDefault();
    $("problems").replaceChildren();
    const pasted = new TextEncoder().encode(text);
    takeFile({ name: PASTED, bytes: async () => pasted }).then(update, (error: Error) => problem(`What you pasted couldn't be plotted. ${error.message.replace("in this file", "in it")}`));
  } else if (files.length && !text) {
    e.preventDefault();
    void open(files);
  }
});

let depth = 0;
const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files");
addEventListener("dragenter", (e) => {
  if (hasFiles(e)) $("drop").hidden = ++depth === 0;
});
addEventListener("dragleave", (e) => {
  if (hasFiles(e)) $("drop").hidden = --depth <= 0;
});
addEventListener("dragover", (e) => e.preventDefault());
addEventListener("drop", (e) => {
  e.preventDefault();
  depth = 0;
  $("drop").hidden = true;
  if (e.dataTransfer?.files.length) void filesIn(e.dataTransfer).then(open);
});

$("to-chemistry").addEventListener("click", () => turn("chemistry"));

size();
update();
past.begin();
turned();
