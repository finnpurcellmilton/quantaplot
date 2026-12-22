import { toCsv } from "../core/csv";
import { renderFigure, type FigureOptions, type Geometry, type LegendPlace, type Series } from "../core/figure";
import { KIND_NAME, mixed, yLabel } from "../core/labels";
import { ordered, slot } from "../core/palette";
import { setDpi } from "../core/png";
import { divide, normaliser, toUnit, valueAt, type Normalise } from "../core/process";
import type { Kind, Spectrum, XUnit } from "../core/types";
import { convertX, family, isPhoton, isTime, X_LABEL } from "../core/units";
import { example, exampleDecay } from "../example";
import { readFile } from "../readers";
import { timeUnit } from "../core/lifetime";
import { choice, segment } from "./dom";
import { createMeasure } from "./measure";
import type { View } from "./panel";
import { createStructures } from "./structures";
import type { Trace } from "./trace";
import { createWriteup } from "./writeup";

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
let svg = "";

const GROUP_NAME: Record<string, string> = { photon: "Spectra", raman: "Raman", ns: "Decays", other: "Other" };
const UNIT_NAME: Record<XUnit, string> = { nm: "nm", eV: "eV", "cm-1": "cm\u207b\u00b9", raman: "Raman shift", ns: "ns", us: "\u03bcs", ms: "ms", other: "unknown" };

const inGroup = () => traces.filter((t) => family(t.xUnit) === group);
const shown = () => inGroup().filter((t) => t.visible);

/** The settings of the ordinary figure, kept while a tool's own plot takes its place. */
let kept: { unit: XUnit; range?: [number, number]; log: boolean; xlabel: string; ylabel: string } | null = null;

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
    if (tool === "gap" || tool === "g" || tool === "life") {
      kept = { unit, range, log: input("log").checked, xlabel: input("xlabel").value, ylabel: input("ylabel").value };
      if (tool === "gap") unit = "eV";
      range = undefined;
      input("log").checked = tool === "life";
      input("xlabel").value = input("ylabel").value = "";
    }
  },
  unit: () => unit,
  add: (spectra) => {
    add(spectra);
    update();
  },
});

const structures = createStructures({
  redraw: () => draw(),
  changed: () => update(),
  quiet: () => leave(),
  plot: () => (measure.view() ? measure.tool()! : group),
  letterPt: () => (Number(input("font").value) || 8) * 0.92,
});

const writeup = createWriteup($<HTMLDetailsElement>("writeup"), {
  shown() {
    const { options, own } = build();
    const list = own ? own.from : shown();
    return {
      traces: list,
      unit,
      normalise: own ? "none" : normalise,
      at: input("at").value === "" ? undefined : Number(input("at").value),
      rescaled: !own && input("jacobian").checked && list.some((t) => t.kind === "emission" && t.xUnit !== unit),
      strip: options.strip,
      labelled: options.labels!.length > 0,
      structures: structures.names(),
      own: own?.caption,
    };
  },
  measured() {
    const { written, traces: used } = measure.written();
    return { written, traces: [...new Set([...(measure.view()?.from ?? shown()), ...used])] };
  },
  async figure() {
    const { widthCm, heightCm } = build().options;
    return { png: new Uint8Array(await (await png(Number(select("dpi").value))).arrayBuffer()), widthCm, heightCm, alt: $("figure").querySelector("title")?.textContent ?? "Figure" };
  },
  save: download,
});

/* ---------- opening files ---------- */

/** Files that hold a molecule and not a spectrum. */
const MOLECULE = /\.(mol|sdf|mdl|smi)$/i;

function add(spectra: Spectrum[]): void {
  for (const s of spectra) traces.push({ ...s, id: nextId++, visible: !s.hidden });
  if (!inGroup().length || spectra.every((s) => family(s.xUnit) !== group)) setGroup(family(spectra[0].xUnit));
  if (!normaliseChosen) normalise = mixed(shown().map((t) => t.kind)) ? "max" : "none";
}

async function open(files: Iterable<File>): Promise<void> {
  const list = [...files];
  $("problems").replaceChildren();
  const busy = document.createElement("p");
  busy.className = "small";
  $("problems").append(busy);
  for (const [i, f] of list.entries()) {
    busy.textContent = list.length > 1 ? `Reading ${i + 1} of ${list.length}\u2026` : "Reading\u2026";
    try {
      if (MOLECULE.test(f.name)) {
        const said = await structures.read(await f.text(), f.name.replace(/\.[^.]+$/, ""));
        if (said) problem(`${f.name}: ${said}`);
        if (!traces.length) problem(`${f.name} was read. Open a spectrum to see the structure on its figure.`);
      } else add(await readFile(new Uint8Array(await f.arrayBuffer()), f.name));
    } catch (e) {
      problem(`${f.name}: ${(e as Error).message}`);
    }
    update();
  }
  busy.remove();
}

function problem(text: string): void {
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
}

/* ---------- the figure ---------- */

/** Colours are given out per group, so spectra don't use up the ones for decays. */
function giveSlots(): void {
  for (const t of traces) {
    if (!t.visible || t.slot !== undefined) continue;
    const used = new Set(traces.filter((o) => family(o.xUnit) === family(t.xUnit)).map((o) => o.slot));
    let free = 0;
    while (used.has(free)) free++;
    t.slot = free;
  }
}

function look(t: Trace): { color: string; dash: string } {
  const auto =
    select("colors").value === "ordered" ? { color: ordered(shown().indexOf(t), shown().length), dash: "" } : t.slot === undefined ? { color: "#9aa3b0", dash: "" } : slot(t.slot);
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

function build(): { series: Series[]; options: FigureOptions; failed: string[]; own: View | null } {
  const own = measure.view();
  const list = own ? [] : shown();
  const scaled = input("jacobian").checked;
  const points = list.map((t) => toUnit(t, unit, scaled));
  const at = input("at").value === "" ? undefined : Number(input("at").value);
  const failed: string[] = [];
  const series = own?.series ?? list.map((t, i): Series => {
    const by = normaliser(points[i], t.kind, normalise, range, at);
    if (by === null) failed.push(t.name);
    return { label: t.name, ...look(t), ...divide(points[i], by ?? 1) };
  });
  const widthCm = Number(select("size").value);
  const kinds = list.map((t) => t.kind);
  const options: FigureOptions = {
    widthCm,
    heightCm: widthCm * Number(select("ratio").value),
    fontPt: Number(input("font").value) || 8,
    linePt: Number(input("line").value) || 1,
    xLabel: input("xlabel").value || X_LABEL[unit],
    yLabel: input("ylabel").value || own?.yLabel || yLabel(kinds, normalise),
    xUnit: unit,
    xRange: range ?? own?.view,
    // infrared and other wavenumber spectra run from high to low by convention
    xReverse: unit === "cm-1",
    yLog: input("log").checked,
    legend: select("legend").value as LegendPlace,
    strip: input("strip").checked && !own?.ownUnit && isPhoton(unit),
    background: true,
    residuals: own?.residuals,
    drawings: structures.drawings(),
    labels: own ? [] : measure.labels(list.map((trace, i) => ({ trace, points: series[i] })), unit, scaled),
  };
  return { series, options, failed, own };
}

function draw(): void {
  const { series, options, failed } = build();
  const any = inGroup().length > 0;
  $("empty").hidden = any;
  $("paper").hidden = !any;
  $("hint").hidden = !series.length;
  $("settings").hidden = !any;
  $("writeup").hidden = !any;
  $("clear").hidden = !traces.length && !structures.count();
  $("structures").hidden = !any && !structures.count();
  if (!any) return structures.overlay(null);

  const r = renderFigure(series, options);
  ({ svg, geometry } = r);
  drawn = series;
  $("figure").innerHTML = svg; // every piece of text in it is escaped by renderFigure
  structures.overlay(geometry);

  const own = measure.view();
  $("hint").textContent = own?.hint ?? "Drag across the figure to zoom. Double-click to see everything.";
  const fit = $("fit");
  fit.hidden = !own?.range;
  if (own?.range) {
    // in percent, so that it stays put when the window is resized
    const g = r.geometry;
    const [a, b] = own.range.map((v) => Math.min(Math.max(g.px(v), g.left), g.right));
    Object.assign(fit.style, { left: `${(100 * a) / g.width}%`, width: `${(100 * (b - a)) / g.width}%`, top: `${(100 * g.top) / g.height}%`, height: `${(100 * (g.bottom - g.top)) / g.height}%` });
  }

  const note = $("note");
  const kinds = own ? [] : shown().map((t) => t.kind);
  const messages: string[] = [];
  if (!series.length) messages.push("Every trace is hidden. Tick one in the list to plot it.");
  if (failed.length) messages.push(`Not normalised, because there is no positive signal to divide by there: ${failed.join(", ")}.`);
  else if (mixed(kinds) && normalise === "none") messages.push("These traces are in different units, so their heights can't be compared. Normalise them to plot them together.");
  else if (mixed(kinds) && !normaliseChosen) messages.push("Normalised, because these traces are in different units.");
  note.textContent = messages.join(" ");
  note.hidden = !messages.length;

  input("x0").placeholder = tidyNumber(r.geometry.xRange[0]);
  input("x1").placeholder = tidyNumber(r.geometry.xRange[1]);
  input("x0").value = range ? tidyNumber(range[0]) : "";
  input("x1").value = range ? tidyNumber(range[1]) : "";
  input("xlabel").placeholder = X_LABEL[unit];
  input("ylabel").placeholder = own?.yLabel ?? yLabel(kinds, normalise);
  writeup.render();
}

const tidyNumber = (v: number) => String(Number(v.toPrecision(5)));

/* ---------- the panels ---------- */

function update(): void {
  giveSlots();
  list();
  structures.list();
  tabs();
  controls();
  measure.render();
  draw();
}

function list(): void {
  $("list").replaceChildren(
    ...traces.map((t) => {
      const li = document.createElement("li");
      const elsewhere = family(t.xUnit) !== group;
      li.className = t.visible && !elsewhere ? "" : "off";

      const show = document.createElement("input");
      show.type = "checkbox";
      show.checked = t.visible;
      show.setAttribute("aria-label", `Plot ${t.name}`);
      show.onchange = () => {
        t.visible = show.checked;
        if (t.visible && elsewhere) setGroup(family(t.xUnit));
        if (!normaliseChosen) normalise = mixed(shown().map((s) => s.kind)) ? "max" : "none";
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
        if (!inGroup().length && traces.length) setGroup(family(traces[0].xUnit));
        update();
      };

      const more = document.createElement("div");
      more.className = "more";
      const kind = choice(Object.entries(KIND_NAME), t.kind, `What ${t.name} measures`, (v) => {
        t.kind = v as Kind;
        if (!normaliseChosen) normalise = mixed(shown().map((s) => s.kind)) ? "max" : "none";
        update();
      });
      more.append(kind);
      if (t.xUnitGuessed) {
        const u = choice(Object.entries(UNIT_NAME), t.xUnit, `Horizontal unit of ${t.name}`, (v) => {
          t.xUnit = v as XUnit;
          setGroup(family(t.xUnit));
          update();
        });
        u.title = "The file doesn't say what the horizontal unit is, so this is a guess.";
        more.append("x in", u);
      }

      li.append(show, color, name, remove, more);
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
  const groups = [...new Set(traces.map((t) => family(t.xUnit)))];
  $("tabs").hidden = groups.length < 2;
  $("tabs").replaceChildren(
    ...groups.map((g) =>
      segment(GROUP_NAME[g], g === group, () => {
        setGroup(g);
        update();
      }),
    ),
  );
}

function controls(): void {
  const own = measure.view();
  const photon = isPhoton(unit);
  const units: XUnit[] = photon ? ["nm", "eV", "cm-1"] : isTime(unit) ? ["ns", "us", "ms"] : [];
  $("f-unit").hidden = !units.length || (own?.ownUnit ?? false);
  $("l-norm").hidden = own !== null;
  $("l-strip").hidden = !photon || (own?.ownUnit ?? false);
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
  $("l-at").hidden = normalise !== "at" || own !== null;
  $("at-label").textContent = `Position (${UNIT_NAME[unit]})`;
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
  const other = isPhoton(unit) ? ` (${unit === "eV" ? `${convertX(x, unit, "nm").toFixed(1)} nm` : `${convertX(x, unit, "eV").toFixed(3)} eV`})` : "";
  head.textContent = `${unit === "eV" ? x.toFixed(3) : isTime(unit) ? Number(x.toPrecision(4)) : x.toFixed(1)} ${unit === "other" ? "" : unit === "raman" ? "cm\u207b\u00b9" : UNIT_NAME[unit]}${other}`;
  const rows = drawn.slice(0, 12).flatMap((s) => {
    const v = valueAt(s, x);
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

async function png(dpi: number): Promise<Blob> {
  const { widthCm, heightCm } = build().options;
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

function download(blob: Blob, ext: string): void {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `figure.${ext}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  $("saved").textContent = `Saved figure.${ext} to your downloads.`;
}

function saving(id: string, work: () => Promise<void> | void): void {
  $(id).addEventListener("click", async () => {
    $("saved").textContent = "";
    try {
      await work();
    } catch (e) {
      $("saved").textContent = `That didn't work: ${(e as Error).message}.`;
    }
  });
}

saving("png", async () => download(await png(Number(select("dpi").value)), "png"));
saving("svg", () => download(new Blob([svg], { type: "image/svg+xml" }), "svg"));
saving("csv", () => {
  const { series, options } = build();
  // the byte-order mark makes Excel read accents and superscripts correctly
  download(new Blob(["\ufeff", toCsv(series, options.xLabel, options.yLabel, options.residuals)], { type: "text/csv" }), "csv");
});
saving("copy", async () => {
  await navigator.clipboard.write([new ClipboardItem({ "image/png": png(300) })]);
  $("saved").textContent = "Copied. Paste it into Word or PowerPoint, then set the width to match the size above.";
});

$("to-word").addEventListener("click", () => {
  const panel = $<HTMLDetailsElement>("writeup");
  panel.open = true;
  panel.scrollIntoView({ behavior: "smooth", block: "start" });
  panel.querySelector("summary")!.focus({ preventScroll: true });
});

/* ---------- controls ---------- */

for (const id of ["jacobian", "log", "strip"]) input(id).addEventListener("change", draw);
for (const id of ["font", "line", "xlabel", "ylabel", "at"]) input(id).addEventListener("input", draw);
input("font").addEventListener("change", structures.list);
for (const id of ["ratio", "legend"]) select(id).addEventListener("change", draw);
select("colors").addEventListener("change", update);

/** Text and line sizes that suit each printed width. */
const STYLE: Record<string, [font: string, line: string]> = { "8.3": ["8", "1"], "12": ["9", "1.25"], "17.1": ["10", "1.25"], "24": ["18", "2.5"] };
function size(): void {
  [input("font").value, input("line").value] = STYLE[select("size").value];
}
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
  add([...example(), ...exampleDecay()]);
  input("strip").checked = true;
  update();
});
$("clear").addEventListener("click", () => {
  measure.reset();
  structures.reset();
  writeup.reset();
  traces = [];
  range = undefined;
  normalise = "none";
  normaliseChosen = false;
  $("problems").replaceChildren();
  update();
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
