import { toCsv } from "../core/csv";
import { renderFigure, type FigureOptions, type Geometry, type LegendPlace, type Series } from "../core/figure";
import { KIND_NAME, mixed, yLabel } from "../core/labels";
import { ordered, slot } from "../core/palette";
import { letterOf, letterOn, panelSize, renderPanels, type Figure, type Layout, type Letters } from "../core/panels";
import { setDpi } from "../core/png";
import { treated, trusted, type ShowAs } from "../core/infrared";
import { inShort } from "../core/prepare";
import { divide, normaliser, stackStep, toUnit, valueAt, type Normalise } from "../core/process";
import { isPercent } from "../core/tauc";
import type { Kind, Spectrum, XUnit } from "../core/types";
import { convertX, groupOf, isPhoton, isTime, X_LABEL } from "../core/units";
import { readWork, writeWork, type Plot, type Work } from "../core/work";
import { example, exampleDecay, exampleInfrared } from "../example";
import { openFile, readPasted, type Opened } from "../readers";
import { timeUnit } from "../core/lifetime";
import { version } from "../../package.json";
import { chooseTraces } from "./choose";
import { choice, el, rich, segment } from "./dom";
import { createMeasure, type MeasureState } from "./measure";
import { createPrepare } from "./prepare";
import type { Remember, View } from "./panel";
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
/** The figure on screen, as it is saved. */
let paperNow: Pick<Figure, "svg" | "widthCm" | "heightCm"> = { svg: "", widthCm: 0, heightCm: 0 };

/** Controls that each panel of a figure has for itself. The others hold for the whole figure. */
const OWN_CONTROLS = ["as", "flat", "stack", "spacing", "log", "jacobian", "colors", "legend", "strip", "xlabel", "ylabel", "at"];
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

const GROUP_NAME: Record<string, string> = { photon: "Spectra", infrared: "Infrared", raman: "Raman", ns: "Decays", other: "Other" };
const UNIT_NAME: Record<XUnit, string> = { nm: "nm", eV: "eV", "cm-1": "cm\u207b\u00b9", raman: "Raman shift", ns: "ns", us: "\u03bcs", ms: "ms", other: "unknown" };

const inGroup = () => traces.filter((t) => groupOf(t) === group);
const shown = () => inGroup().filter((t) => t.visible);

/** What infrared traces are drawn as. Files in absorbance and in transmittance can only be compared in absorbance. */
function showAs(): ShowAs {
  const chosen = val("as") as ShowAs;
  return chosen === "recorded" && mixed(shown().map((t) => t.kind)) ? "absorbance" : chosen;
}

/** A trace as it is drawn, before its units and scale change. */
const drawnAs = (t: Trace): Trace => (group === "infrared" ? treated(t, showAs(), on("flat")) : t);
const stacked = () => on("stack") && !on("log") && !measure.view() && shown().length > 1;

/** Scale traces that measure different things, until the user chooses. Infrared traces are converted instead. */
function chooseScale(): void {
  if (!normaliseChosen) normalise = group !== "infrared" && mixed(shown().map((t) => t.kind)) ? "max" : "none";
}

type Aside = NonNullable<Plot["view"]["aside"]>;
/** The settings of the ordinary figure, kept while a tool's own plot takes its place. */
let kept: Aside | null = null;

function restore(): void {
  if (!kept) return;
  ({ unit, range } = kept);
  input("log").checked = kept.log;
  input("xlabel").value = kept.xlabel;
  input("ylabel").value = kept.ylabel;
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
    if (tool === "gap" || tool === "bands" || tool === "g" || tool === "life") {
      kept = { unit, range, log: input("log").checked, xlabel: input("xlabel").value, ylabel: input("ylabel").value };
      // the unit of `axisOf`: the shapes of bands are simple against energy
      if (tool === "gap" || (tool === "bands" && group === "photon")) unit = "eV";
      if (tool === "bands" && group === "infrared") unit = "cm-1";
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
});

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

/** What the caption and the methods need to know about the panel at hand. */
function told(i: number): Shown {
  const { options, own } = build();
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
    structures: structures.names(),
    own: own?.caption,
    infrared: !own && group === "infrared",
    converted: own ? undefined : (["absorption", "transmittance"] as const).find((k) => list.some((t) => t.kind !== k && drawnAs(t).kind === k)),
    flat: !own && group === "infrared" && on("flat"),
    stacked: stacked(),
  };
}

const writeup = createWriteup($<HTMLDetailsElement>("writeup"), {
  shown: () => (several() ? each(told) : told(0)),
  measured() {
    const behind: Trace[] = [];
    const onFigure: Remember[] = [];
    each(() => {
      behind.push(...(measure.view()?.from ?? shown()));
      onFigure.push(...measure.onFigure());
    });
    const { written, traces: used } = measure.written(onFigure);
    return { written, traces: [...new Set([...behind, ...used])] };
  },
  async figure() {
    const f = several() ? wholeFigure() : paperNow;
    const alt = new DOMParser().parseFromString(f.svg, "image/svg+xml").querySelector("title")?.textContent ?? "Figure";
    return { png: new Uint8Array(await (await png(Number(select("dpi").value), f)).arrayBuffer()), widthCm: f.widthCm, heightCm: f.heightCm, alt };
  },
  save(blob, ext) {
    download(blob, `figure.${ext}`);
    unsaved = false;
  },
});

/* ---------- opening files ---------- */

/** Files that hold a molecule and not a spectrum. */
const MOLECULE = /\.(mol|sdf|mdl|smi)$/i;

function add(spectra: Spectrum[]): void {
  whole = false;
  const first = !inGroup().length;
  for (const s of spectra) traces.push({ ...s, id: nextId++, visible: !s.hidden });
  if (first || spectra.every((s) => groupOf(s) !== group)) setGroup(groupOf(spectra[0]));
  chooseScale();
}

async function open(files: Iterable<File>): Promise<void> {
  const list = [...files];
  $("problems").replaceChildren();
  const busy = document.createElement("p");
  busy.className = "small";
  $("problems").append(busy);
  for (const [i, f] of list.entries()) {
    busy.textContent = list.length > 1 ? `Reading ${i + 1} of ${list.length}\u2026` : "Reading\u2026";
    const bare = f.name.replace(/\.[^.]+$/, "");
    try {
      if (MOLECULE.test(f.name)) molecules(f.name, await structures.read(await f.text(), bare));
      else await take(await openFile(new Uint8Array(await f.arrayBuffer()), f.name), f.name);
    } catch (e) {
      problem(`${f.name}: ${(e as Error).message}`);
    }
    update();
  }
  busy.remove();
}

function molecules(file: string, warnings: string[] | null): void {
  for (const w of warnings ?? []) problem(`${file}: ${w}`);
  if (warnings && !traces.length) problem(`${file} was read. Open a spectrum to see the structure on its figure.`);
}

/** Put on the page what a file turned out to hold, after asking which parts if there are many. */
async function take(o: Opened, from: string): Promise<void> {
  if ("traces" in o) add(o.traces);
  else if ("collection" in o) {
    const some = await chooseTraces(from, o.collection);
    if (some.length) add(some);
  } else if ("drawing" in o) molecules(from, await structures.drawing(o.drawing, from));
  else {
    const work = readWork(o.work);
    const before = traces.length || structures.count() ? snapshot() : null;
    await restoreWork(work);
    workName = from;
    if (before) offer(`${from} took the place of what was on the page.`, "Go back", () => restoreWork(before));
  }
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
  $("problems").append(p);
  return p;
}

/* ---------- the figure ---------- */

/** Colours are given out per group, so spectra don't use up the ones for decays. */
function giveSlots(): void {
  for (const t of traces) {
    if (!t.visible || t.slot !== undefined) continue;
    const used = new Set(traces.filter((o) => groupOf(o) === groupOf(t)).map((o) => o.slot));
    let free = 0;
    while (used.has(free)) free++;
    t.slot = free;
  }
}

function look(t: Trace): { color: string; dash: string } {
  const auto =
    val("colors") === "ordered" ? { color: ordered(shown().indexOf(t), shown().length), dash: "" } : t.slot === undefined ? { color: "#9aa3b0", dash: "" } : slot(t.slot);
  return { ...auto, color: t.color ?? auto.color };
}

function setGroup(g: string): void {
  measure.close();
  group = g;
  range = undefined;
  const first = inGroup()[0];
  unit = g === "photon" ? (first?.xUnit === "cm-1" ? "cm-1" : "nm") : (first?.xUnit ?? "nm");
  if (g === "ns") unit = timeUnit(Math.max(0, ...inGroup().map((t) => convertX(t.x[t.x.length - 1], t.xUnit, "ns")))).unit;
  input("log").checked = g === "ns";
}

/** What every trace says, if they agree. */
const shared = (all: (string | undefined)[]): string => (all.length && all.every((s) => s === all[0]) ? (all[0] ?? "") : "");

function build(): { series: Series[]; options: FigureOptions; failed: string[]; own: View | null } {
  const own = measure.view();
  const list = own ? [] : shown().map(drawnAs);
  const scaled = on("jacobian");
  const kinds = list.map((t) => t.kind);
  const percent = list.some((t) => (t.kind === "transmittance" || t.kind === "reflectance") && isPercent(t));
  const points = list.map((t) => toUnit(t, unit, scaled));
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
    return { label: t.name, ...look(shown()[i]), ...divide(points[i], (by ?? 1) * up) };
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
  const options: FigureOptions = {
    ...panelSize(layout(), wideNow),
    letter: several() ? letterOn(active, layout().letters) : undefined,
    fontPt: Number(input("font").value) || 8,
    linePt: Number(input("line").value) || 1,
    xLabel: val("xlabel") || (!own && unit === "other" && shared(list.map((t) => t.xTitle))) || X_LABEL[unit],
    yLabel: val("ylabel") || own?.yLabel || (normalise === "none" && kinds.every((k) => k === "other") && shared(list.map((t) => t.yTitle))) || `${yLabel(kinds, normalise, percent && !apart)}${apart ? " (offset)" : ""}`,
    xUnit: unit,
    xRange: range ?? own?.view,
    // infrared and other wavenumber spectra run from high to low by convention
    xReverse: unit === "cm-1",
    yLog: on("log"),
    yFit: apart || (group === "infrared" && light),
    yData: yData[0] < yData[1] ? yData : undefined,
    yLimits: light && group === "infrared" && normalise === "none" ? [0, yData[1] > (percent ? 115 : 1.15) ? Infinity : percent ? 100 : 1] : undefined,
    yBare: apart,
    legend: val("legend") as LegendPlace,
    strip: on("strip") && !own?.ownUnit && isPhoton(unit) && group !== "infrared",
    background: true,
    residuals: own?.residuals,
    drawings: structures.drawings(),
    labels: own ? own.labels : measure.labels(list.map((t, i) => ({ trace: shown()[i], as: t.kind, points: series[i] })), unit, scaled),
  };
  return { series, options, failed, own };
}

function draw(): void {
  const any = traces.length > 0 && (inGroup().length > 0 || several());
  $("empty").hidden = any;
  $("paper").hidden = !any;
  $("settings").hidden = !any;
  $("writeup").hidden = !any;
  $("clear").hidden = !traces.length && !structures.count();
  $("structures").hidden = !any && !structures.count();
  if (!any) return structures.overlay(null);
  if (whole) return drawWhole();

  const { series, options, failed } = build();
  $("hint").hidden = !series.length;
  const r = renderFigure(series, options);
  geometry = r.geometry;
  paperNow = { svg: r.svg, widthCm: options.widthCm, heightCm: options.heightCm };
  drawn = series;
  $("figure").innerHTML = r.svg; // every piece of text in it is escaped by renderFigure
  structures.overlay(geometry);

  const own = measure.view();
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
  if (left.length) messages.push(`There was no space to name ${left.length === 1 ? `the band at ${left[0]}` : `${left.length} of the weaker bands`}. Make the figure wider, zoom in, or tick fewer bands.`);
  if (!series.length) messages.push(several() ? "Nothing is plotted in this panel yet. Tick traces in the list, or open more files." : "Every trace is hidden. Tick one in the list to plot it.");
  if (failed.length) messages.push(`Not normalised, because there is no positive signal to divide by there: ${failed.join(", ")}.`);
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
  draw();
}

function list(): void {
  $("list").replaceChildren(
    ...traces.map((t) => {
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
        if (!inGroup().length && traces.length) setGroup(groupOf(traces[0]));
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
      return li;
    }),
  );
}

function tabs(): void {
  const groups = [...new Set(traces.map(groupOf))];
  $("tabs").hidden = groups.length < 2;
  $("tabs").replaceChildren(
    ...groups.map((g) =>
      segment(GROUP_NAME[g], g === group, () => {
        setGroup(g);
        chooseScale();
        update();
      }),
    ),
  );
}

function controls(): void {
  const own = measure.view();
  const photon = isPhoton(unit);
  const units: XUnit[] = photon ? (group === "infrared" ? ["cm-1", "nm", "eV"] : ["nm", "eV", "cm-1"]) : isTime(unit) ? ["ns", "us", "ms"] : [];
  $("f-unit").hidden = !units.length || (own?.ownUnit ?? false);
  $("l-norm").hidden = own !== null;
  $("l-strip").hidden = !photon || group === "infrared" || (own?.ownUnit ?? false);
  $("l-as").hidden = $("l-flat").hidden = group !== "infrared" || own !== null;
  $("l-stack").hidden = own !== null || shown().length < 2 || input("log").checked;
  $("l-spacing").hidden = !stacked();
  $("l-log").hidden = group === "infrared";
  if (units.length) {
    $("unit").replaceChildren(
      ...units.map((u) =>
        segment(UNIT_NAME[u], u === unit, () => {
          const move = (v: number) => convertX(v, unit, u);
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
  return { widthCm: Number(select("size").value), ratio: Number(select("ratio").value), columns: several() ? Number(select("columns").value) : 1, letters: select("letters").value as Letters, fontPt: Number(input("font").value) || 8 };
}

const wholeFigure = (): Figure => {
  const all = each(() => {
    const { series, options } = build();
    return { series, options, wide: wideNow };
  });
  return renderPanels(all, layout());
};

let boxes: Figure["boxes"] = [];

function drawWhole(): void {
  const f = wholeFigure();
  paperNow = f;
  geometry = null;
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
  if (!inGroup().length && traces.length) setGroup(groupOf(traces[0]));
  update();
}

/** A new panel starts with a kind of traces that no other panel shows, or with nothing ticked. */
function addPanel(): void {
  const ticked = new Set(each(() => traces.filter((t) => t.visible).map((t) => t.id)).flat());
  const used = new Set(each(() => group));
  const fresh = traces.find((t) => ticked.has(t.id) && !used.has(groupOf(t)));
  const next = fresh ? groupOf(fresh) : group;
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
  $("h-traces").textContent = whole ? "Panels" : "Traces";
  paper.setAttribute("aria-label", whole ? "The whole figure. The buttons above it open its panels." : "Figure. Arrow keys move the readout.");
  $("panels").hidden = !traces.length;
  const add = el("button", { type: "button", id: "add-panel", className: "quiet", onclick: addPanel }, "+ Add a panel");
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
          const names = (measure.view()?.from ?? shown()).map((t) => t.name).join(", ") || "Nothing plotted yet";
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

function scale(): number {
  return paper.clientWidth / geometry!.width;
}

function pointAt(e: PointerEvent): number {
  const x = (e.clientX - paper.getBoundingClientRect().left) / scale();
  return Math.min(Math.max(x, geometry!.left), geometry!.right);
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
  head.textContent = `${unit === "eV" ? x.toFixed(3) : isTime(unit) ? Number(x.toPrecision(4)) : x.toFixed(1)} ${unit === "other" ? "" : unit === "raman" ? "cm\u207b\u00b9" : UNIT_NAME[unit]}${other}`;
  const rows = drawn.slice(0, 12).flatMap((s) => {
    const v = valueAt(s, x) - (s.shift ?? 0);
    if (!Number.isFinite(v)) return [];
    const row = document.createElement("div");
    const key = document.createElement("i");
    key.style.background = s.color;
    const name = document.createElement("span");
    name.textContent = s.label.replace(/[_^]\{([^{}]*)\}/g, "$1");
    const value = document.createElement("span");
    value.textContent = Math.abs(v) >= 1e5 || (v !== 0 && Math.abs(v) < 1e-3) ? v.toExponential(2) : String(Number(v.toPrecision(4)));
    row.append(key, name, value);
    return [row];
  });
  tip.replaceChildren(head, ...rows);
  tip.hidden = false;
  const left = p * k + 12 + tip.offsetWidth > paper.clientWidth ? p * k - 12 - tip.offsetWidth : p * k + 12;
  // beside the pointer, but never below the plot area
  const y = clientY === undefined ? g.top * k + 8 : clientY - paper.getBoundingClientRect().top + 14;
  tip.style.transform = `translate(${Math.max(0, left)}px, ${Math.min(y, g.bottom * k - tip.offsetHeight - 8)}px)`;
}

function leave(): void {
  cursor = null;
  for (const id of ["cross", "tip", "band"]) $(id).hidden = true;
}

paper.addEventListener("pointermove", (e) => {
  if (!geometry) return;
  const p = pointAt(e);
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
  dragFrom = pointAt(e);
  paper.setPointerCapture(e.pointerId);
});
paper.addEventListener("pointerup", (e) => {
  if (dragFrom === null || !geometry) return;
  const [a, b] = [dragFrom, pointAt(e)];
  dragFrom = null;
  $("band").hidden = true;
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
  dragFrom = null;
  leave();
});
paper.addEventListener("pointerleave", () => dragFrom === null && leave());
paper.addEventListener("dblclick", () => {
  const own = measure.view();
  range = own?.view && !range ? [own.series[0].x[0], own.series[0].x[own.series[0].x.length - 1]] : undefined;
  draw();
});
paper.addEventListener("keydown", (e) => {
  if (!geometry) return;
  const step = ((geometry.right - geometry.left) / 200) * (e.shiftKey ? 10 : 1);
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

async function png(dpi: number, { svg, widthCm, heightCm } = paperNow): Promise<Blob> {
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
saving("svg", () => download(new Blob([paperNow.svg], { type: "image/svg+xml" }), "figure.svg"));
saving("csv", () => {
  const sheet = (letter?: string) => {
    const { series, options } = build();
    return { series, ...options, letter };
  };
  const sheets = whole ? each((i) => sheet(letterOf(i, layout().letters))) : [sheet()];
  // the byte-order mark makes Excel read accents and superscripts correctly
  download(new Blob(["\ufeff", toCsv(...sheets)], { type: "text/csv" }), "figure.csv");
});
saving("work", () => download(new Blob([writeWork(snapshot(), version)], { type: "application/json" }), workName));
saving("copy", async () => {
  await navigator.clipboard.write([new ClipboardItem({ "image/png": png(300) })]);
  $("saved").textContent = "Copied. Paste it into Word or PowerPoint, then set the width to match the size above.";
});

/* ---------- saved work ---------- */

let workName = "work.quantaplot";

function snapshot(): Work {
  return {
    traces: traces.map((t) => ({ ...t })),
    ...plotNow(true),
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
});

/** Put saved settings on the page. Afterwards they are those of the panel on screen. */
async function restorePlot(p: Plot): Promise<void> {
  setControls(p.controls);
  ({ group, unit, range, normaliseChosen } = p.view);
  normalise = [...select("norm").options].some((o) => o.value === p.view.normalise) ? (p.view.normalise as Normalise) : "none";
  if (traces.length && !inGroup().length) {
    group = groupOf(traces[0]);
    unit = traces[0].xUnit;
    range = undefined;
  }
  await structures.load(p.structures);
  measure.load(p.measure);
  kept = measure.view() ? (p.view.aside ?? null) : null;
}

async function restoreWork(w: Work): Promise<void> {
  measure.reset();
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
  update();
  unsaved = false;
}

for (const type of ["input", "change"]) {
  document.querySelector("main")!.addEventListener(type, (e) => {
    if ((e.target as HTMLElement).id !== "file") unsaved = true;
  });
}
addEventListener("beforeunload", (e) => {
  if (unsaved && traces.length) e.preventDefault();
});
addEventListener("keydown", (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "s" || !traces.length) return;
  e.preventDefault(); // the browser would save this page, without the work
  if (!document.querySelector("dialog[open]")) $("work").click();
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
    draw();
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
  add([...example(), ...exampleDecay(), ...exampleInfrared()]);
  input("strip").checked = true;
  update();
});
$("clear").addEventListener("click", () => {
  const before = snapshot();
  measure.reset();
  prepare.reset();
  structures.reset();
  writeup.reset();
  [panels, active, whole] = [[], 0, false];
  traces = [];
  range = undefined;
  normalise = "none";
  normaliseChosen = false;
  $("problems").replaceChildren();
  update();
  offer("Everything was removed.", "Bring it back", () => restoreWork(before));
  unsaved = false;
});

/** Cells copied in Excel arrive as text, with a picture of them beside it. */
addEventListener("paste", (e) => {
  if ((e.target as HTMLElement).closest?.("input, textarea, [contenteditable], dialog") || document.querySelector("dialog[open]")) return;
  const text = e.clipboardData?.getData("text/plain") ?? "";
  const files = [...(e.clipboardData?.files ?? [])];
  if (/\d[^\n]*\n[^\n]*\d/.test(text)) {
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

size();
update();
