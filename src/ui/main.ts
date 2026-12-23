import { toCsv, type Sheet } from "../core/csv";
import { renderFigure, wrap, type FigureOptions, type Geometry, type LegendPlace, type Reference, type Series } from "../core/figure";
import { KIND_NAME, mixed, yLabel } from "../core/labels";
import { ordered, slot } from "../core/palette";
import { letterOf, letterOn, panelSize, renderPanels, type Figure, type Layout, type Letters } from "../core/panels";
import { withScans } from "../core/scan";
import { packPicture, unpackPicture } from "../core/pack";
import { renderPlate, type Plate } from "../core/plate";
import { setDpi } from "../core/png";
import { treated, trusted, type ShowAs } from "../core/infrared";
import { inShort } from "../core/prepare";
import { divide, normaliser, stackStep, toUnit, valueAt, type Normalise } from "../core/process";
import { calculated, RADIATION, radiationOf } from "../core/powder";
import { TUBES } from "../core/scattering";
import { isPercent } from "../core/tauc";
import type { Crystal } from "../core/lattice";
import type { Kind, Spectrum, XUnit } from "../core/types";
import { convertX, COPPER, groupOf, isAngle, isPhoton, isTime, X_LABEL } from "../core/units";
import { readWork, writeWork, type Plot, type Work } from "../core/work";
import { example, exampleDecay, exampleInfrared } from "../example";
import { exampleMicrographs, exampleXrays } from "../example-micrographs";
import { exampleXrd } from "../example-xrd";
import { openFile, readPasted, type About, type Opened } from "../readers";
import { looksLikeMolfile } from "../readers/molecule";
import { timeUnit } from "../core/lifetime";
import { xrdPeaks } from "../core/xrdpeaks";
import { piecesInPng } from "../core/pieces";
import { version } from "../../package.json";
import { addCrystals, ownCrystals, setCrystals } from "./book";
import { createChemistry } from "./chemistry";
import { chooseTraces } from "./choose";
import { choice, el, rich, segment, segments } from "./dom";
import { scansIn, STYLES, type Style } from "./map";
import { createMeasure, type MeasureState } from "./measure";
import { createMicrographs, type MicrographState } from "./micrographs";
import { createPrepare } from "./prepare";
import type { Remember, View } from "./panel";
import { isRaster, readRaster } from "./raster";
import { createStructures, type Item } from "./structures";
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
let normalise: Normalise = "none";
/** Once the user has chosen how to normalise, the program stops choosing for them. */
let normaliseChosen = false;
let geometry: Geometry | null = null;
let drawn: Series[] = [];
/** The rows of lines under the plot. */
let under: Reference[] = [];
/** A figure at its printed size. */
type Paper = Pick<Figure, "svg" | "widthCm" | "heightCm">;

/** Controls that each panel of a figure has for itself. The others hold for the whole figure. */
const OWN_CONTROLS = ["as", "flat", "stack", "spacing", "log", "jacobian", "marks", "colors", "legend", "strip", "xlabel", "ylabel", "at"];
const SHARED_CONTROLS = ["size", "ratio", "font", "line", "dpi", "columns", "letters"];
type Controls = Record<string, string | boolean>;

/** Settings of a panel that isn't on screen, while something is worked out for it. */
let borrowed: Controls | null = null;

/** The panels of the figure, once there are two. The one at hand has its state in the variables above and on the page. */
let panels: { wide: boolean; state: PanelState | null }[] = [];
let active = 0;
/** Is the panel at hand as wide as the figure? */
let wideNow = false;
/** Show all panels together, instead of the one at hand. */
let whole = false;
const several = () => panels.length > 1;

/** Something was typed or chosen since the last save. Only opening files doesn't count: that is quickly done again. */
let unsaved = false;
const val = (id: string): string => (borrowed ? String(borrowed[id] ?? "") : input(id).value);
const on = (id: string): boolean => (borrowed ? borrowed[id] === true : input(id).checked);

const GROUP_NAME: Record<string, string> = { photon: "Spectra", infrared: "Infrared", raman: "Raman", ns: "Decays", keV: "EDX", xrd: "XRD", image: "Micrographs", other: "Other" };
const UNIT_NAME: Record<XUnit, string> = { nm: "nm", eV: "eV", "cm-1": "cm\u207b\u00b9", raman: "Raman shift", ns: "ns", us: "\u03bcs", ms: "ms", keV: "keV", "2theta": "2\u03b8", q: "q", other: "unknown" };

const inGroup = () => traces.filter((t) => groupOf(t) === group);
const shown = () => inGroup().filter((t) => t.visible);
/** Micrographs are a group of their own beside the kinds of traces. */
const IMAGE = "image";
const anything = () => traces.length > 0 || micrographs.count() > 0;
/** Is there anything of the kind that the panel at hand shows? */
const filled = () => (group === IMAGE ? micrographs.count() > 0 : inGroup().length > 0);
const firstGroup = () => (traces.length ? groupOf(traces[0]) : IMAGE);
/** The plot of a tool that takes the place of the figure. */
const ownView = (): View | null => (group === IMAGE ? micrographs.view() : measure.view());

/** What infrared traces are drawn as. Files in absorbance and in transmittance can only be compared in absorbance. */
function showAs(): ShowAs {
  const chosen = val("as") as ShowAs;
  return chosen === "recorded" && mixed(shown().map((t) => t.kind)) ? "absorbance" : chosen;
}

/** A trace as it is drawn, before its units and scale change. */
function drawnAs(t: Trace): Trace {
  if (group === "infrared") return treated(t, showAs(), on("flat"));
  if (group !== "xrd" || !on("flat") || t.calculated) return t;
  const { under } = xrdPeaks(t);
  return { ...t, y: t.y.map((v, i) => v - under[i]) };
}
/** Angles are for the X-rays of the first pattern on the figure, in Å. */
const waveNow = (): number => (group === "xrd" ? radiationOf(shown().find((t) => !t.calculated) ?? shown()[0] ?? {}).first : COPPER);
/** Points for a small table, whose readings are measurements of their own, and lines for scans. */
function marksOf(t: Trace): Series["marks"] {
  const chosen = val("marks");
  if (chosen === "points" || chosen === "both") return chosen;
  return chosen !== "line" && t.xUnit === "other" && t.x.length <= 40 ? "points" : undefined;
}
const stacked = () => on("stack") && !on("log") && !ownView() && shown().length > 1;

/** Scale traces that measure different things, until the user chooses. Infrared traces are converted instead. */
function chooseScale(): void {
  const both = shown().some((t) => t.calculated) && shown().some((t) => !t.calculated);
  if (!normaliseChosen) normalise = both || (group !== "infrared" && mixed(shown().map((t) => t.kind))) ? "max" : "none";
}

/** Tools with a plot of their own. */
const OWN_PLOT: ReadonlySet<string> = new Set(["gap", "bands", "g", "life", "pattern", "series", "transfer", "map"]);

type Aside = NonNullable<Plot["view"]["aside"]>;
/** The settings of the ordinary figure, kept while a tool's own plot takes its place. */
let kept: Aside | null = null;

function restore(): void {
  if (!kept) return;
  ({ unit, range } = kept);
  input("log").checked = kept.log;
  input("xlabel").value = kept.xlabel;
  input("ylabel").value = kept.ylabel;
  if (kept.marks !== undefined) select("marks").value = kept.marks;
  kept = null;
}

const measure = createMeasure($("measure"), {
  traces: inGroup,
  all: () => traces,
  measured: () => writeup.render(),
  look: (t) => look(t as Trace),
  redraw: () => {
    controls();
    draw();
  },
  opened: (tool) => {
    restore();
    if (tool !== null && OWN_PLOT.has(tool)) {
      kept = { unit, range, log: input("log").checked, xlabel: input("xlabel").value, ylabel: input("ylabel").value, marks: isStyle(select("marks").value) ? "auto" : select("marks").value };
      // the unit of `axisOf`: the shapes of bands are simple against energy
      if (tool === "gap" || (tool === "bands" && group === "photon")) unit = "eV";
      if (tool === "bands" && group === "infrared") unit = "cm-1";
      if (tool === "pattern") unit = "2theta";
      if (tool === "series") unit = "other";
      if (tool === "transfer") unit = "nm";
      range = undefined;
      input("log").checked = tool === "life";
      input("xlabel").value = input("ylabel").value = "";
    }
  },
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
  whole: () => (range = undefined),
  quick() {
    if (whole || !geometry) return;
    const { series, options } = build();
    const r = renderFigure(series, options);
    geometry = r.geometry;
    $("figure").innerHTML = r.svg; // every piece of text in it is escaped by renderFigure
  },
});

/** Is this a way of drawing many spectra together, and not one by one? */
const isStyle = (v: string): v is Style => STYLES.some(([s]) => s === v);

const prepare = createPrepare($<HTMLDetailsElement>("prepare"), {
  traces: inGroup,
  all: () => traces,
  changed(which) {
    measure.moved(which);
    update();
  },
  add(s) {
    add([s]);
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
  plot: () => (measure.view() ? measure.tool()! : group),
  letterPt: () => (Number(input("font").value) || 8) * 0.92,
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
  beside: (fill) => addPanel(fill),
  problem,
  offer: (text, label, undo) => offer(text, label, async () => undo()),
});

/** What the caption and the methods need to know about the panel at hand. */
function told(i: number): Shown {
  const { options, own, plate } = build();
  const list = own ? own.from : shown();
  return {
    letter: letterOf(i, layout().letters),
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
    flat: !own && (group === "infrared" || group === "xrd") && on("flat"),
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
  changed: () => (unsaved = true),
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
const pageNow = (): Page => (location.hash === "#chemistry" ? "chemistry" : "figure");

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

function add(spectra: Spectrum[]): void {
  whole = false;
  const first = !inGroup().length;
  const names = new Map([...new Set(spectra.flatMap((s) => s.scan ?? []))].map((n) => [n, freeName(n)]));
  const from = traces.length;
  for (const s of spectra) traces.push({ ...s, ...(s.scan !== undefined && { scan: names.get(s.scan) }), id: nextId++, visible: !s.hidden });
  if (first || spectra.every((s) => groupOf(s) !== group)) setGroup(groupOf(spectra[0]));
  chooseScale();
  // nobody wants to see a hundred lines on top of one another
  const scan = traces.slice(from).find((t) => t.scan !== undefined && t.visible && groupOf(t) === group);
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

async function open(files: Iterable<File>): Promise<void> {
  // structures last, so that they find the figure that was opened with them
  const list = [...files].sort((a, b) => Number(DRAWN.test(a.name)) - Number(DRAWN.test(b.name)));
  const had = micrographs.count();
  const busyPanel = several() && group === IMAGE && had > 0 ? micrographs.current() : undefined;
  asides = [];
  newest = undefined;
  $("problems").replaceChildren();
  chemistry.problems.replaceChildren();
  const busy = document.createElement("p");
  busy.className = "small";
  messages().append(busy);
  for (const [i, f] of list.entries()) {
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
      else await take(await openFile(new Uint8Array(await f.arrayBuffer()), f.name), f.name);
    } catch (e) {
      problem(`${f.name}: ${(e as Error).message}`);
    }
    update();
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
    const work: Work = { ...stored, pictures: await Promise.all(stored.pictures.map(unpackPicture)) };
    const before = anything() || structures.count() || chemistry.count() ? snapshot() : null;
    await restoreWork(work);
    workName = from;
    if (before) offer(`${from} took the place of what was on the page.`, "Go back", () => restoreWork(before));
    return;
  }
  turn("figure");
  if ("traces" in o) add(o.traces);
  else if ("collection" in o) {
    const some = await chooseTraces(from, o.collection);
    if (some.length) add(withScans(some));
  } else if ("pictures" in o) {
    whole = false;
    const had = micrographs.count();
    micrographs.add(o.pictures);
    newest ??= micrographs.all()[had]?.id;
    setGroup(IMAGE);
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
function offer(text: string, label: string, undo: () => Promise<void>): void {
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
    const used = new Set(traces.filter((o) => groupOf(o) === groupOf(t)).map((o) => o.slot));
    let free = 0;
    while (used.has(free)) free++;
    t.slot = free;
  }
}

function look(t: Trace): { color: string; dash: string } {
  const mates = t.scan === undefined ? [] : traces.filter((o) => o.scan === t.scan);
  const auto = mates.length ? { color: ordered(mates.indexOf(t), mates.length), dash: "" } :
    val("colors") === "ordered" ? { color: ordered(shown().indexOf(t), shown().length), dash: "" } : t.slot === undefined ? { color: "#9aa3b0", dash: "" } : slot(t.slot);
  return { ...auto, color: t.color ?? auto.color };
}

function setGroup(g: string): void {
  measure.close();
  group = g;
  range = undefined;
  const first = inGroup()[0];
  unit = g === IMAGE ? "other" : g === "photon" ? (first?.xUnit === "cm-1" ? "cm-1" : "nm") : (first?.xUnit ?? "nm");
  if (g === "ns") unit = timeUnit(Math.max(0, ...inGroup().map((t) => convertX(t.x[t.x.length - 1], t.xUnit, "ns")))).unit;
  input("log").checked = g === "ns";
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
  const at = val("at") === "" ? undefined : Number(val("at"));
  const failed: string[] = [];
  /** The values worth showing of each infrared trace, scaled as the trace is. */
  const within: [number, number][] = [];
  const view = range && group === "infrared" ? range.map((v) => convertX(v, unit, "cm-1")).sort((a, b) => a - b) : [];
  const series = own?.series ?? list.map((t, i): Series => {
    const by = normaliser(points[i], t.kind, normalise, range, at);
    if (by === null) failed.push(t.name);
    // a file that runs to 1 beside one that runs to 100
    const up = percent && normalise === "none" && (t.kind === "transmittance" || t.kind === "reflectance") && !isPercent(t) ? 0.01 : 1;
    if (group === "infrared") within.push(trusted(t, view[0], view[1]).map((v) => v / ((by ?? 1) * up)) as [number, number]);
    // the first and the last spectrum of a scan say enough about those between them
    const mates = t.scan === undefined ? [] : list.filter((o) => o.scan === t.scan);
    const between = mates.length > 4 && t !== mates[0] && t !== mates[mates.length - 1];
    return { label: t.name, ...look(shown()[i]), ...divide(points[i], (by ?? 1) * up), marks: marksOf(t), ...(between && { unnamed: true }) };
  });
  const apart = stacked();
  if (apart) {
    const step = (stackStep(series, range, within.length ? within : undefined) * Math.max(0, Number(val("spacing")) || 0)) / 100;
    series.forEach((s, i) => {
      s.shift = (series.length - 1 - i) * step;
      s.y = s.y.map((v) => v + s.shift!);
      if (within[i]) within[i] = [within[i][0] + s.shift, within[i][1] + s.shift];
    });
  }
  const yData = within.reduce<[number, number]>(([a, b], [lo, hi]) => [Math.min(a, lo), Math.max(b, hi)], [Infinity, -Infinity]);
  const light = kinds.length > 0 && kinds.every((k) => k === "transmittance" || k === "reflectance");
  const references = own ? own.references : isAngle(unit) ? measure.references(unit, wave) : undefined;
  const size = panelSize(layout(), wideNow);
  // rows of lines under a pattern would otherwise take their height from the plot
  if (!several() && select("ratio").value === "auto") size.heightCm += ((references?.length ?? 0) * 2 * (Number(input("font").value) || 8) * 2.54) / 72;
  const options: FigureOptions = {
    ...size,
    letter: several() ? letterOn(active, layout().letters) : undefined,
    fontPt: Number(input("font").value) || 8,
    linePt: Number(input("line").value) || 1,
    xLabel: val("xlabel") || own?.xLabel || (!own && unit === "other" && shared(list.map((t) => t.xTitle))) || X_LABEL[unit],
    yLabel: val("ylabel") || own?.yLabel || (normalise === "none" && kinds.every((k) => k === "other") && shared(list.map((t) => t.yTitle))) || `${yLabel(kinds, normalise, percent && !apart)}${apart ? " (offset)" : ""}`,
    xUnit: unit,
    xRange: range ?? own?.view,
    // infrared and other wavenumber spectra run from high to low by convention
    xReverse: unit === "cm-1",
    yLog: on("log"),
    yFit: apart || (group === "infrared" && light) || own?.high,
    yData: yData[0] < yData[1] ? yData : undefined,
    yLimits: light && group === "infrared" && normalise === "none" ? [0, yData[1] > (percent ? 115 : 1.15) ? Infinity : percent ? 100 : 1] : undefined,
    yBare: apart,
    legend: val("legend") as LegendPlace,
    map: own?.map,
    scene: own?.scene,
    title: own?.title,
    yRange: own?.yRange,
    strip: on("strip") && !own?.ownUnit && !own?.map && !own?.scene && isPhoton(unit) && group !== "infrared",
    background: true,
    residuals: own?.residuals,
    references,
    drawings: structures.drawings(),
    labels: own ? own.labels : measure.labels(list.map((t, i) => ({ trace: shown()[i], as: t.kind, points: series[i] })), unit, scaled, wave),
  };
  return { series, options, failed, own, plate: group === IMAGE && !own ? micrographs.plate(options, dpi) : null };
}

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
  const shapes = each((i) => ({ shape: group === IMAGE ? micrographs.shape() : (ownView()?.shape ?? null), wide: several() && panels[i].wide }));
  const narrow = shapes.some((s) => !s.wide) ? shapes.filter((s) => !s.wide) : shapes;
  // a plot can take the shape of the pictures beside it, but not the other way round
  const wanted = narrow.flatMap((s) => s.shape ?? []);
  if (!wanted.length) return;
  const limits = wanted.length < narrow.length ? [0.55, 1.05] : [0.3, 1.6];
  const shape = Math.min(Math.max(wanted.reduce((sum, s) => sum + s, 0) / wanted.length, limits[0]), limits[1]);
  const l = layout();
  // the letter stands above the picture, which leaves the picture a little less than its panel
  const [f, w] = [l.fontPt, (panelSize({ ...l, ratio: 1 }).widthCm * 72) / 2.54];
  suited = several() && l.letters !== "none" ? (shape * (w - 0.8 * f) + 2.3 * f) / w : shape;
}

function draw(): void {
  const any = anything() && (filled() || several());
  $("empty").hidden = any;
  $("paper").hidden = !any;
  $("settings").hidden = !any;
  $("writeup").hidden = !any;
  $("clear").hidden = !anything() && !structures.count();
  $("structures").hidden = !any && !structures.count();
  if (!any) return structures.overlay(null);
  if (select("ratio").value === "auto") suit();
  if (whole) return drawWhole();

  const { series, options, failed, own, plate } = build();
  document.querySelector("main")!.classList.toggle("plate", plate !== null);
  // a tall picture would push the tools off the screen
  paper.style.maxWidth = plate ? `${Math.round((72 * options.widthCm) / options.heightCm)}vh` : "";
  if (plate) return drawPlate(plate, options);
  micrographs.paint(options, null);
  $("hint").hidden = !series.length && !own;
  const r = renderFigure(series, options);
  geometry = r.geometry;
  drawn = series;
  under = options.references ?? [];
  $("figure").innerHTML = r.svg; // every piece of text in it is escaped by renderFigure
  structures.overlay(geometry);
  // there is nothing to read under the pointer in three dimensions
  if (geometry.solid) leave();

  $("hint").textContent = own?.hint ?? "Drag across the figure to zoom. Double-click to see everything.";
  const fit = $("fit");
  fit.hidden = !own?.range;
  if (own?.range) {
    // in percent, so that it stays put when the window is resized
    const g = r.geometry;
    const [a, b] = own.range.map((v) => Math.min(Math.max(g.px(v), g.left), g.right)).sort((p, q) => p - q);
    Object.assign(fit.style, { left: `${(100 * a) / g.width}%`, width: `${(100 * (b - a)) / g.width}%`, top: `${(100 * g.top) / g.height}%`, height: `${(100 * (g.bottom - g.top)) / g.height}%` });
  }

  const note = $("note");
  const kinds = own ? [] : shown().map((t) => drawnAs(t).kind);
  const messages: string[] = [];
  if (!own && group === "infrared" && val("as") === "recorded" && showAs() !== "recorded") messages.push("Shown as absorbance, because these files weren't all saved in the same units.");
  const left = geometry?.omitted ?? [];
  const band = group === "keV" || group === "xrd" ? "peak" : "band";
  if (left.length) messages.push(`There was no space to name ${left.length === 1 ? (band === "peak" ? left[0] : `the band at ${left[0]}`) : `${left.length} of the weaker ${band}s`}. Make the figure wider, zoom in, or tick fewer ${group === "keV" ? "elements" : `${band}s`}.`);
  if (!own && group === "xrd" && unit === "2theta") {
    const wave = waveNow();
    const moved = shown().filter((t) => Math.abs(radiationOf(t).first / wave - 1) > 1e-4);
    if (moved.length) messages.push(`Made with other X-rays, so moved to the angles where the same planes would show with \u03bb = ${wave.toFixed(4)} \u00c5: ${moved.map((t) => t.name).join(", ")}.`);
  }
  if (!series.length && !own) messages.push(several() ? "Nothing is plotted in this panel yet. Tick traces in the list, or open more files." : "Every trace is hidden. Tick one in the list to plot it.");
  if (failed.length) messages.push(`Not normalised, because there is no positive signal to divide by there: ${failed.length > 8 ? `${failed.length} traces` : failed.join(", ")}.`);
  else if (mixed(kinds) && normalise === "none") messages.push("These traces are in different units, so their heights can't be compared. Normalise them to plot them together.");
  else if (mixed(kinds) && !normaliseChosen) messages.push("Normalised, because these traces are in different units.");
  note.textContent = messages.join(" ");
  note.hidden = !messages.length;

  input("x0").placeholder = tidyNumber(r.geometry.xRange[0]);
  input("x1").placeholder = tidyNumber(r.geometry.xRange[1]);
  input("x0").value = range ? tidyNumber(range[0]) : "";
  input("x1").value = range ? tidyNumber(range[1]) : "";
  input("xlabel").placeholder = input("xlabel").value ? X_LABEL[unit] : options.xLabel;
  input("ylabel").placeholder = input("ylabel").value ? yLabel(kinds, normalise) : options.yLabel;
  writeup.render();
}

/** A micrograph: its pixels are painted on a canvas, and the drawing over it has everything else. */
function drawPlate(plate: Plate, options: FigureOptions): void {
  const { body, geometry: g } = renderPlate(plate, options);
  [geometry, drawn] = [null, []];
  $("figure").innerHTML = wrap(body, { ...options, background: false }, g.width, g.height, plate.title); // every piece of text in it is escaped by renderPlate
  micrographs.paint(options, g);
  structures.overlay(null);
  for (const id of ["cross", "band", "fit", "note"]) $(id).hidden = true;
  $("structures").hidden = true;
  $("hint").hidden = false;
  $("hint").textContent = micrographs.hint();
  writeup.render();
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const tidyNumber = (v: number) => String(Number(v.toPrecision(5)));

/* ---------- the panels ---------- */

function update(): void {
  giveSlots();
  list();
  structures.list();
  tabs();
  panelBar();
  controls();
  prepare.render();
  measure.render();
  micrographs.render(group === IMAGE);
  draw();
}

/** Traces by name, with a scan as one. */
const namesOf = (list: Trace[]): string => [...new Set(list.map((t) => t.scan ?? t.name))].join(", ");

/** The spectra of a scan have one row in the list. */
function scanRow(name: string, mine: Trace[]): HTMLElement {
  const elsewhere = groupOf(mine[0]) !== group;
  const seen = mine.filter((t) => t.visible).length;
  const show = el("input", { type: "checkbox", checked: seen > 0, indeterminate: seen > 0 && seen < mine.length });
  show.setAttribute("aria-label", `Plot ${name}`);
  show.onchange = () => {
    for (const t of mine) t.visible = show.checked;
    if (show.checked && elsewhere) setGroup(groupOf(mine[0]));
    chooseScale();
    update();
  };
  const title = el("input", { type: "text", className: "name", value: name, title: mine[0].source });
  title.setAttribute("aria-label", `Name of the scan from ${mine[0].source}`);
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
  const what = choice(Object.entries(KIND_NAME), kind, `What ${name} measures`, (v) => {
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
    if (elsewhere) setGroup(groupOf(mine[0]));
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
    "li", { className: seen && !elsewhere ? "scan" : "scan off" }, show, el("span", { className: "ramp" }), title, remove,
    el("div", { className: "more" }, what, el("span", {}, about)),
    el("div", { className: "more" }, map, apart),
    ...done.map((d) => el("p", { className: "small done" }, rich(capital(d)))),
    ...[...new Set(mine.flatMap((t) => t.warnings))].map((w) => el("p", { className: "warn" }, w)),
  );
}

function list(): void {
  const scans = scansIn(traces);
  $("list").replaceChildren(
    ...traces.flatMap((t) => {
      if (t.scan !== undefined) return scans.get(t.scan)![0] === t ? [scanRow(t.scan, scans.get(t.scan)!)] : [];
      const li = document.createElement("li");
      const elsewhere = groupOf(t) !== group;
      li.className = t.visible && !elsewhere ? "" : "off";

      const show = document.createElement("input");
      show.type = "checkbox";
      show.checked = t.visible;
      show.setAttribute("aria-label", `Plot ${t.name}`);
      show.onchange = () => {
        t.visible = show.checked;
        if (t.visible && elsewhere) setGroup(groupOf(t));
        chooseScale();
        update();
      };

      const color = document.createElement("input");
      color.type = "color";
      color.value = look(t).color;
      color.setAttribute("aria-label", `Colour of ${t.name}`);
      color.oninput = () => {
        t.color = color.value;
        draw();
      };

      const name = document.createElement("input");
      name.type = "text";
      name.className = "name";
      name.value = t.name;
      name.title = t.source;
      name.setAttribute("aria-label", `Name of the trace from ${t.source}`);
      name.oninput = () => {
        t.name = name.value;
        draw();
      };
      name.onchange = () => measure.render();

      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "remove";
      remove.textContent = "\u00d7";
      remove.setAttribute("aria-label", `Remove ${t.name}`);
      remove.onclick = () => {
        traces = traces.filter((o) => o !== t);
        if (!filled() && anything()) setGroup(firstGroup());
        update();
      };

      const more = document.createElement("div");
      more.className = "more";
      const kind = choice(Object.entries(KIND_NAME), t.kind, `What ${t.name} measures`, (v) => {
        t.kind = v as Kind;
        if (!inGroup().length) setGroup(groupOf(t));
        chooseScale();
        update();
      });
      more.append(kind);
      if (t.xUnitGuessed) {
        const u = choice(Object.entries(UNIT_NAME), t.xUnit, `Horizontal unit of ${t.name}`, (v) => {
          t.xUnit = v as XUnit;
          setGroup(groupOf(t));
          chooseScale();
          update();
        });
        u.title = "The file doesn't say what the horizontal unit is, so this is a guess.";
        more.append("x in", u);
      }
      if (t.kind === "xrd" && !t.calculated && radiationOf(t).guessed !== undefined) more.append(...xraysOf(t));

      li.append(show, color, name, remove, more);
      const done = inShort(t);
      if (done) {
        const p = document.createElement("p");
        p.className = "small done";
        p.append(rich(capital(done)));
        li.append(p);
      }
      for (const w of t.warnings) {
        const p = document.createElement("p");
        p.className = "warn";
        p.textContent = w;
        li.append(p);
      }
      return [li];
    }),
  );
}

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
  const groups = [...new Set(traces.map(groupOf)), ...(micrographs.count() ? [IMAGE] : [])];
  $("tabs").hidden = groups.length < 2;
  segments($("tabs"), groups.map((g) => [g, GROUP_NAME[g]]), group, (g) => {
    setGroup(g);
    chooseScale();
    update();
  });
}

function controls(): void {
  let own = ownView();
  // this tool only sets the axis while it has something to plot
  if (kept && measure.tool() === "series") unit = own ? "other" : kept.unit;
  const flat = own?.map !== undefined || own?.scene !== undefined;
  const style = measure.mapStyle();
  if (style) select("marks").value = style;
  else if (isStyle(select("marks").value)) select("marks").value = "auto";
  for (const o of select("marks").options) if (isStyle(o.value)) o.hidden = o.disabled = !style && !measure.canMap();
  document.querySelector("#f-unit legend")!.textContent = flat ? "Axes" : "Horizontal axis";
  $("l-legend").hidden = flat;
  const photon = isPhoton(unit);
  const units: XUnit[] = photon ? (group === "infrared" ? ["cm-1", "nm", "eV"] : ["nm", "eV", "cm-1"]) : isTime(unit) ? ["ns", "us", "ms"] : isAngle(unit) ? ["2theta", "q"] : [];
  $("f-unit").hidden = !units.length || (own?.ownUnit ?? false);
  $("l-norm").hidden = own !== null;
  $("l-strip").hidden = !photon || group === "infrared" || (own?.ownUnit ?? false) || flat;
  $("l-as").hidden = group !== "infrared" || own !== null;
  $("l-flat").hidden = (group !== "infrared" && group !== "xrd") || own !== null;
  $("l-marks").hidden = group === IMAGE || (own !== null && !flat);
  $("l-colors").hidden = group === IMAGE || flat;
  $("l-stack").hidden = own !== null || shown().length < 2 || input("log").checked;
  $("l-spacing").hidden = !stacked();
  $("l-log").hidden = group === "infrared" || flat;
  if (units.length) {
    $("unit").replaceChildren(
      ...units.map((u) =>
        segment(UNIT_NAME[u], u === unit, () => {
          const wave = waveNow();
          const move = (v: number) => convertX(v, unit, u, wave);
          if (range) range = [move(range[0]), move(range[1])].sort((a, b) => a - b) as [number, number];
          const at = input("at");
          if (at.value !== "" && Number(at.value) > 0) at.value = tidyNumber(move(Number(at.value)));
          unit = u;
          update();
        }),
      ),
    );
  }
  $("l-jacobian").hidden = !photon || own !== null || !shown().some((t) => t.kind === "emission" && t.xUnit !== unit);
  select("norm").value = normalise;
  $("l-columns").hidden = $("l-letters").hidden = !several();
  $("l-at").hidden = normalise !== "at" || own !== null;
  $("at-label").textContent = `Position (${UNIT_NAME[unit]})`;
}

/* ---------- several panels in one figure ---------- */

/** What belongs to one panel while another one is on screen. */
interface PanelState {
  /** Ids of the traces that are ticked in it. */
  visible: Set<number>;
  controls: Controls;
  view: { group: string; unit: XUnit; range?: [number, number]; normalise: Normalise; normaliseChosen: boolean; kept: Aside | null };
  structures: Item[];
  measure: MeasureState;
  micrographs: MicrographState;
}

const controlsNow = (ids: string[]): Controls => Object.fromEntries(ids.map((id) => [id, input(id).type === "checkbox" ? input(id).checked : input(id).value]));

function setControls(saved: Controls): void {
  for (const id of [...OWN_CONTROLS, ...SHARED_CONTROLS]) {
    const c = $<HTMLInputElement | HTMLSelectElement>(id);
    const v = saved[id];
    if (typeof v === "boolean") (c as HTMLInputElement).checked = v;
    else if (v !== undefined && (!(c instanceof HTMLSelectElement) || [...c.options].some((o) => o.value === v))) c.value = v;
  }
}

/** Take the settings of the panel at hand out of use. */
function leavePanel(): PanelState {
  return {
    visible: new Set(traces.filter((t) => t.visible).map((t) => t.id)),
    controls: borrowed ?? controlsNow(OWN_CONTROLS),
    view: { group, unit, range, normalise, normaliseChosen, kept },
    structures: structures.swap(),
    measure: measure.swap(),
    micrographs: micrographs.swap(),
  };
}

/** Put the settings of a panel in use. Behind the scenes, the controls on the page are left as they are. */
function enterPanel(s: PanelState, behind = false): void {
  for (const t of traces) t.visible = s.visible.has(t.id);
  if (behind) borrowed = s.controls;
  else setControls(s.controls);
  ({ group, unit, range, normalise, normaliseChosen, kept } = s.view);
  structures.swap(s.structures);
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
  return { widthCm: Number(select("size").value), ratio: Number(select("ratio").value) || suited, columns: several() ? Number(select("columns").value) : 1, letters: select("letters").value as Letters, fontPt: Number(input("font").value) || 8 };
}

const wholeFigure = (dpi: number): Figure => {
  const all = each(() => {
    const { series, options, plate } = build(dpi);
    return { series, options, plate: plate ?? undefined, wide: wideNow };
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
  paper.style.maxWidth = "";
  boxes = f.boxes.map((b) => ({ x: b.x / f.width, y: b.y / f.height, width: b.width / f.width, height: b.height / f.height }));
  $("figure").innerHTML = f.svg; // every piece of text in it is escaped by renderBody
  structures.overlay(null);
  leave();
  $("fit").hidden = $("note").hidden = true;
  $("hint").hidden = false;
  $("hint").textContent = "Click a panel to change it.";
  writeup.render();
}

function openAt(e: PointerEvent): void {
  const r = paper.getBoundingClientRect();
  const [x, y] = [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  const i = boxes.findIndex((b) => x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height);
  if (i >= 0) openPanel(i);
}

function openPanel(i: number): void {
  whole = false;
  if (i !== active) {
    panels[active].state = leavePanel();
    enterPanel(panels[i].state!);
    [active, wideNow, panels[i].state] = [i, panels[i].wide, null];
  }
  if (!filled() && anything()) setGroup(firstGroup());
  update();
}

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
    if (Number(select("size").value) < 12) select("size").value = "17.1";
  }
  panels[active].state = leavePanel();
  panels.push({ wide: false, state: null });
  [active, wideNow, whole, kept] = [panels.length - 1, false, false, null];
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
  chooseScale();
  if (picture) micrographs.showing(picture.id);
  fill?.();
  unsaved = true;
  update();
}

function removePanel(i: number): void {
  const before = snapshot();
  const letter = letterOf(i, layout().letters);
  if (i === active) {
    const next = i ? i - 1 : 1;
    leavePanel();
    enterPanel(panels[next].state!);
    [active, panels[next].state] = [next, null];
  }
  panels.splice(i, 1);
  if (active > i) active--;
  if (!several()) [panels, active, whole] = [[], 0, false];
  wideNow = panels[active]?.wide ?? false;
  restyle();
  unsaved = true;
  update();
  offer(`Panel ${letter} was removed. Its traces are still in the list.`, "Bring it back", () => restoreWork(before));
}

function movePanel(i: number, by: -1 | 1): void {
  [panels[i], panels[i + by]] = [panels[i + by], panels[i]];
  active = active === i ? i + by : active === i + by ? i : active;
  unsaved = true;
  update();
  $("panel-list").querySelector<HTMLElement>(`[data-move="${i + by} ${by}"]:enabled, [data-move="${i + by} ${-by}"]`)?.focus();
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
  $("panels").replaceChildren(
    ...(several() ? [el("div", { className: "segments" }, segment("Whole figure", whole, show), ...panels.map((_, i) => segment(letterOf(i, letters), !whole && i === active, () => openPanel(i))))] : []),
    add,
  );
  $("panels").querySelectorAll(".segments button").forEach((b, i) => i && b.setAttribute("aria-label", `Panel ${b.textContent}`));
  $("panel-list").replaceChildren(
    ...(whole
      ? each((i) => {
          const letter = letterOf(i, letters);
          const names = (group === IMAGE ? micrographs.label() : namesOf(measure.view()?.from ?? shown())) || "Nothing plotted yet";
          const button = (text: string, label: string, to: -1 | 1, off: boolean) => {
            const b = el("button", { type: "button", className: "quiet", disabled: off, onclick: () => movePanel(i, to) }, text);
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
          remove.setAttribute("aria-label", `Remove panel ${letter}`);
          return el("li", {}, el("b", {}, letter), el("button", { type: "button", className: "quiet open", onclick: () => openPanel(i) }, rich(names)), remove, el("div", { className: "more" }, button("\u2191", `Move panel ${letter} earlier`, -1, i === 0), button("\u2193", `Move panel ${letter} later`, 1, i === panels.length - 1), el("label", { className: "check" }, wide, " Full width")));
        })
      : []),
  );
}

/* ---------- reading values and zooming ---------- */

const paper = $("paper");
let dragFrom: number | null = null;
let cursor: number | null = null;
/** The same up and down, on a map. */
let dragUp = 0;
let cursorUp: number | null = null;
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
function heightOf(e: PointerEvent): number {
  const y = (e.clientY - paper.getBoundingClientRect().top) / scale();
  return Math.min(Math.max(y, geometry!.top), geometry!.bottom);
}
/** The value there on the vertical axis of a map. */
const upTo = (p: number): number => geometry!.yRange[0] + ((geometry!.bottom - p) / (geometry!.bottom - geometry!.top)) * (geometry!.yRange[1] - geometry!.yRange[0]);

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

function readout(p: number, clientY?: number): void {
  if (!geometry || !drawn.length) return;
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
  } else head.textContent = `${unit === "eV" ? x.toFixed(3) : isTime(unit) || unit === "other" ? Number(x.toPrecision(4)) : x.toFixed(1)} ${unit === "other" ? "" : unit === "raman" ? "cm\u207b\u00b9" : UNIT_NAME[unit]}${other}`;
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
    const q = heightOf(e);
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
  Object.assign($("band").style, {
    left: `${Math.min(p, dragFrom) * k}px`,
    width: `${Math.abs(p - dragFrom) * k}px`,
    top: `${geometry.top * k}px`,
    height: `${(geometry.bottom - geometry.top) * k}px`,
  });
  $("band").hidden = Math.abs(p - dragFrom) * k < 4;
});
paper.addEventListener("pointerdown", (e) => {
  if (whole && e.button === 0) return void openAt(e);
  if (!geometry || e.button !== 0) return;
  if (geometry.solid) turning = { x: e.clientX, y: e.clientY };
  else [dragFrom, dragUp] = [pointAt(e), heightOf(e)];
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
    const [c, d] = [dragUp, heightOf(e)];
    const [across, up] = [Math.abs(a - b) * scale() >= 6, Math.abs(c - d) * scale() >= 6];
    if (!across && !up) return own.pointed?.(geometry.toX(b), upTo(d));
    const [x, y] = [[a, b].map(geometry.toX), [c, d].map(upTo)].map((v) => v.sort((p, q) => p - q) as [number, number]);
    leave();
    unsaved = true;
    if (across) range = x;
    if (up) own.zoomed?.(y);
    else zoomTo(range);
    return;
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
  if (!geometry) return;
  const own = ownView();
  if (own?.usual) return own.usual();
  if (own?.zoomed) {
    range = undefined;
    return own.zoomed();
  }
  range = own?.view && !range && !own.series[0].marks ? [own.series[0].x[0], own.series[0].x[own.series[0].x.length - 1]] : undefined;
  draw();
});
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
  const step = ((geometry.right - geometry.left) / 200) * (e.shiftKey ? 10 : 1);
  if (own?.read && (way || e.key === "Enter")) {
    const [p, q] = [cursor ?? (geometry.left + geometry.right) / 2, cursorUp ?? (geometry.top + geometry.bottom) / 2];
    if (way) readMap(own, Math.min(Math.max(p + way[0] * step, geometry.left), geometry.right), Math.min(Math.max(q + way[1] * step, geometry.top), geometry.bottom));
    else own.pointed?.(geometry.toX(p), upTo(q));
    return e.preventDefault();
  }
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
    const from = cursor ?? (geometry.left + geometry.right) / 2;
    readout(Math.min(Math.max(from + (e.key === "ArrowLeft" ? -step : step), geometry.left), geometry.right));
    e.preventDefault();
  } else if (e.key === "Escape") {
    leave();
  }
});
paper.addEventListener("blur", leave);

/* ---------- saving ---------- */

async function png(dpi: number, { svg, widthCm, heightCm }: Paper = figureNow(dpi)): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round((widthCm / 2.54) * dpi);
  canvas.height = Math.round((heightCm / 2.54) * dpi);
  const sized = svg.replace(/width="[\d.]+cm" height="[\d.]+cm"/, `width="${canvas.width}" height="${canvas.height}"`);
  const url = URL.createObjectURL(new Blob([sized], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    canvas.getContext("2d")!.drawImage(img, 0, 0);
  } finally {
    URL.revokeObjectURL(url);
  }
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
saving("svg", () => download(new Blob([figureNow(600).svg], { type: "image/svg+xml" }), "figure.svg"));
saving("csv", () => {
  const sheet = (letter?: string): Sheet[] => {
    const { series, options, own } = build();
    return [...(own?.sheet ? [{ series: [], xLabel: options.xLabel, yLabel: options.yLabel, table: own.sheet, letter }] : series.length ? [{ series, ...options, letter }] : []), ...(group === IMAGE ? micrographs.sheets(letter) : [])];
  };
  const sheets = whole ? each((i) => sheet(letterOf(i, layout().letters))).flat() : sheet();
  if (!sheets.length) throw new Error("there are no numbers to save yet, so measure something on the picture first");
  // the byte-order mark makes Excel read accents and superscripts correctly
  download(new Blob(["\ufeff", toCsv(...sheets)], { type: "text/csv" }), "figure.csv");
});
async function saveWork(): Promise<void> {
  const now = snapshot();
  const pictures = await Promise.all(now.pictures.map(packPicture));
  download(new Blob([writeWork({ ...now, pictures }, version)], { type: "application/json" }), workName);
}
saving("work", saveWork);
saving("copy", async () => {
  await navigator.clipboard.write([new ClipboardItem({ "image/png": png(300) })]);
  $("saved").textContent = "Copied. Paste it into Word or PowerPoint, then set the width to match the size above.";
});

/* ---------- saved work ---------- */

let workName = "work.quantaplot";

function snapshot(): Work {
  const pieces = chemistry.save();
  return {
    ...(pieces && { chemistry: { ...pieces, shown: pageNow() === "chemistry" } }),
    traces: traces.map((t) => ({ ...t })),
    pictures: micrographs.all().map((p) => ({ ...p })),
    ...plotNow(true),
    ...(ownCrystals().length && { crystals: ownCrystals() }),
    text: structuredClone(writeup.save()),
    ...(several() && { panels: each((i) => ({ ...plotNow(false), wide: panels[i].wide, visible: traces.filter((t) => t.visible).map((t) => t.id) })), active, whole }),
  };
}

/** The settings of the panel at hand, for saving. The rest of the figure's settings go with the one on screen. */
const plotNow = (first: boolean): Plot => ({
  controls: { ...(borrowed ?? controlsNow(OWN_CONTROLS)), ...(first && controlsNow(SHARED_CONTROLS)) },
  view: { group, unit, range, normalise, normaliseChosen, aside: kept ?? undefined },
  structures: structures.save(),
  measure: structuredClone(measure.save(first)),
  ...(micrographs.count() && { micrograph: micrographs.save(first) }),
});

/** Put saved settings on the page. Afterwards they are those of the panel on screen. */
async function restorePlot(p: Plot): Promise<void> {
  // work from before there were points shows its lines
  setControls({ marks: "auto", ...p.controls });
  ({ group, unit, range, normaliseChosen } = p.view);
  normalise = [...select("norm").options].some((o) => o.value === p.view.normalise) ? (p.view.normalise as Normalise) : "none";
  if (anything() && !filled()) {
    group = firstGroup();
    unit = traces[0]?.xUnit ?? "other";
    range = undefined;
  }
  await structures.load(p.structures);
  measure.load(p.measure);
  micrographs.load(p.micrograph);
  kept = measure.view() ? (p.view.aside ?? null) : null;
}

async function restoreWork(w: Work): Promise<void> {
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
      panels = states.map((state, i) => ({ wide: w.panels![i].wide, state }));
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
  const { chemistry: pieces } = w;
  await chemistry.load(pieces).catch(() => void problem("The equations and structures couldn't be restored."));
  turn(pieces && (pieces.shown || !anything()) ? "chemistry" : "figure");
  update();
  unsaved = false;
}

for (const type of ["input", "change"]) {
  $("page-figure").addEventListener(type, (e) => {
    if ((e.target as HTMLElement).id !== "file") unsaved = true;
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

$("to-word").addEventListener("click", () => {
  const panel = $<HTMLDetailsElement>("writeup");
  panel.open = true;
  panel.scrollIntoView({ behavior: "smooth", block: "start" });
  panel.querySelector("summary")!.focus({ preventScroll: true });
});

/* ---------- controls ---------- */

for (const id of ["jacobian", "strip"]) input(id).addEventListener("change", draw);
for (const id of ["as", "flat", "stack", "log"]) $(id).addEventListener("change", update);
input("spacing").addEventListener("input", draw);
for (const id of ["font", "line", "xlabel", "ylabel", "at"]) input(id).addEventListener("input", draw);
input("font").addEventListener("change", structures.list);
for (const id of ["ratio", "legend", "letters"]) select(id).addEventListener("change", draw);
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
  const width = Number(select("size").value) / (several() ? Number(select("columns").value) : 1);
  if (select("size").value === "24") return width > 20 ? ["18", "2.5"] : width > 10 ? ["14", "2"] : ["11", "1.5"];
  return width < 5.6 ? ["7", "0.75"] : width < 9 ? ["8", "1"] : width < 14 ? ["9", "1.25"] : ["10", "1.25"];
}
/** The sizes that were last set for the user. */
let styled = "";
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
    const now = geometry!.xRange;
    const a = input("x0").value === "" ? now[0] : Number(input("x0").value);
    const b = input("x1").value === "" ? now[1] : Number(input("x1").value);
    range = input("x0").value === "" && input("x1").value === "" ? undefined : a === b ? range : [Math.min(a, b), Math.max(a, b)];
    zoomTo(range);
  });
}

const picker = input("file");
for (const id of ["add", "open2"]) $(id).addEventListener("click", () => picker.click());
picker.addEventListener("change", async () => {
  const files = [...picker.files!];
  picker.value = "";
  await open(files);
});
$("example").addEventListener("click", () => {
  add([...example(), ...exampleDecay(), ...exampleInfrared(), ...exampleXrd(), ...exampleXrays()]);
  micrographs.add(exampleMicrographs());
  input("strip").checked = true;
  update();
});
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
  group = "photon";
  range = undefined;
  normalise = "none";
  normaliseChosen = false;
  $("problems").replaceChildren();
  update();
  // the other page stays as it is, and may have changed by then
  offer("Everything was removed.", "Bring it back", () => restoreWork({ ...before, chemistry: snapshot().chemistry }));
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
    (async () => take(readPasted(text), "what you pasted"))().then(update, (error: Error) => problem(`What you pasted couldn't be plotted. ${error.message.replace("in this file", "in it")}`));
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
  if (e.dataTransfer?.files.length) void open(e.dataTransfer.files);
});

$("to-chemistry").addEventListener("click", () => turn("chemistry"));

size();
update();
turned();
