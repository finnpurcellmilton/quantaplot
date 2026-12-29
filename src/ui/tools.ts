/** The tools beside the figure, and what each of them needs from the page. */

import { renderFigure } from "../core/figure";
import { packPicture, packSpectrum } from "../core/pack";
import { writeWork } from "../core/work";
import { version } from "../../package.json";
import { createJump } from "./jump";
import { createSides } from "./sides";
import { createChemistry } from "./chemistry";
import { createBars } from "./bars";
import { createDrafts } from "./drafts";
import { createHistory } from "./history";
import { createInsets } from "./insets";
import { KEY as LOOKS } from "./looks";
import { createMeasure } from "./measure";
import { createMicrographs } from "./micrographs";
import { createPrepare } from "./prepare";
import { createNmrSteps, place } from "./nmrsteps";
import { createImpedances } from "./impedances";
import { createPlanes, isPlane } from "./planes";
import { createNotes } from "./notes";
import type { Made } from "./panel";
import { createPlaneSteps } from "./planesteps";
import { createStructures } from "./structures";
import type { Trace } from "../core/trace";
import { createWriteup } from "./writeup";
import { controls } from "./controls";
import { build, draw, figureNow, look, quick, setGroup, told } from "./figure";
import { treatedAgain, update } from "./list";
import { $, BARS, IMAGE, inGroup, input, NEW_WORK, now, on, paper, select, several, shown, val } from "./now";
import { add, choices, open, sameKind, take } from "./opening";
import { offer, problem, turn } from "./pages";
import { addPanel, each, openPanel, setInset } from "./panels";
import { leave } from "./pointer";
import { KEY as WAYS } from "./reading";
import { apart, figureWork, restoreFigure, snapshot } from "./restoring";
import { called, download, png, saveWork } from "./saving";
import { anything, chooseScale, heightOf, letterPt, marksOf, plotNamed, restore, scaleNow, setHeight, waveNow, waysOf } from "./scale";

/** Maps of shifts against shifts, or against how fast molecules move. */
export const planes = createPlanes({
  shown: () => shown(),
  all: () => now.traces,
  color: (t) => look(t).color,
  value: (id) => val(id),
  on: (id) => on(id),
  range: () => now.range,
  height: () => now.heights[`left|${now.group}`],
  zoom(x, y) {
    now.range = x;
    const { [`left|${now.group}`]: _, ...rest } = now.heights;
    now.heights = y ? { ...rest, [`left|${now.group}`]: y } : rest;
    now.unsaved = true;
    draw();
  },
  spots: () => measure.spots(),
  marks: () => measure.kinds(),
  pointed: (x, y) => measure.pointed(x, y),
});

export const impedances = createImpedances({
  shown: () => shown(),
  look: (t) => look(t),
  value: (id) => val(id),
  on: (id) => on(id),
  unit: () => now.unit,
  range: () => now.range,
  height: () => heightOf("left"),
  zoom(x, y) {
    now.range = x;
    setHeight("left", y);
    now.unsaved = true;
    draw();
  },
  span: () => now.geometry && { x: Math.abs(now.geometry.xRange[1] - now.geometry.xRange[0]), y: Math.abs(now.geometry.yRange[1] - now.geometry.yRange[0]) },
  fits: () => measure.fits(),
  part: () => measure.fitted(),
  fitting: () => measure.dragFits(),
  pointed: (t, f) => measure.readingAt(t, f),
});

export const measure = createMeasure($("measure"), {
  traces: inGroup,
  all: () => now.traces,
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
  changed: (t) => treatedAgain([t]),
  opened: restore,
  unit: () => now.unit,
  group: () => now.group,
  within(g, work) {
    const before = now.group;
    now.group = g;
    try {
      work();
    } finally {
      now.group = before;
    }
  },
  async openAside(files) {
    now.following = {};
    await open(files).finally(() => (now.following = undefined));
  },
  add: (spectra) => {
    add(spectra);
    update();
  },
  range: () => now.range,
  least: (t) => planes.least(t),
  along: (t) => planes.along(t),
  view: () => now.geometry && { x: Math.abs(now.geometry.xRange[1] - now.geometry.xRange[0]), y: Math.abs(now.geometry.yRange[1] - now.geometry.yRange[0]) },
  tool: () => measure.tool(),
  compound: () => structures.compound(),
  whole: () => (now.range = undefined),
  quick,
}, {
  card: $<HTMLDetailsElement>("many"),
  page: {
    async open(files, like) {
      const from: { name: string; traces: Trace[] }[] = [];
      const same: typeof now.following = { choice: choices.get(like[0].source) };
      now.following = same;
      await open(files, (fresh, name) => {
        // what a trace without headings is can only be guessed where there is one kind
        for (const l of like) prepare.like(l, fresh.filter((t) => (like.length === 1 || t.kind === l.kind) && sameKind(t, l)));
        if (fresh.length) from.push({ name, traces: fresh });
        else if (!now.lost.some((l) => l.name === name)) now.lost.push({ name, why: "No trace was taken from it" });
      }).finally(() => (now.following = undefined));
      return { lost: now.lost, from, after: same.used };
    },
    prepare(like, which) {
      for (const l of like) prepare.like(l, which.filter((t) => t.kind === l.kind).flatMap(waysOf));
      measure.moved(which);
      now.unsaved = true;
      update();
    },
    changed: () => (now.unsaved = true),
    save: (name, text) => download(new Blob(["\ufeff", text], { type: "text/csv" }), name),
    reveal(which) {
      const hidden = which.map(waysOf).filter((ways) => !ways.some((o) => o.visible));
      if (!hidden.length) return;
      for (const o of hidden.flat()) o.visible = true;
      chooseScale();
      update();
    },
  },
});
export const planeSteps = createPlaneSteps($<HTMLDetailsElement>("plane-steps"), { traces: inGroup, changed: treatedAgain, quick, beside: () => planes.beside() });
export const nmrSteps = createNmrSteps($<HTMLDetailsElement>("nmr-steps"), { traces: inGroup, changed: treatedAgain, quick });

export const prepare = createPrepare($<HTMLDetailsElement>("prepare"), {
  traces: inGroup,
  all: () => now.traces,
  changed(which) {
    measure.moved(which);
    update();
  },
  add(...s) {
    add(s);
    update();
  },
  dotted: (t) => marksOf(t) !== undefined,
});

export const structures = createStructures({
  redraw: () => draw(),
  changed: () => {
    now.unsaved = true;
    update();
  },
  quiet: () => leave(),
  plot: () => plotNamed(),
  letterPt: () => letterPt() * 0.92,
});

export const notes = createNotes({
  redraw() {
    now.unsaved = true;
    draw();
  },
  quick() {
    quick();
    notes.overlay(now.board);
  },
  changed() {
    now.unsaved = true;
    notes.list();
    draw();
  },
  quiet: () => leave(),
  plot: () => (now.group === IMAGE ? micrographs.stand() : plotNamed()),
  picture: () => now.group === IMAGE && !micrographs.view(),
  unit: () => now.unit,
  wave: () => waveNow(),
  scale: () => (now.group === IMAGE ? "picture" : scaleNow()),
  letterPt: () => letterPt() * 0.92,
  free(width, height) {
    if (!now.geometry) return null;
    const { series, options } = build();
    const b = renderFigure(series, { ...options, drawings: [...(options.drawings ?? []), { svg: "", width, height }] }).geometry;
    const at = b.drawings.at(-1);
    // the plot may have grown to make space, so the place is one on the plot and not on the paper
    return at && now.geometry ? [at.x + width / 2, now.geometry.top + ((at.y + height / 2 - b.top) / (b.bottom - b.top)) * (now.geometry.bottom - now.geometry.top)] : null;
  },
  summit() {
    const g = now.geometry;
    const s = now.drawn.find((q) => !q.right);
    if (!g || !s) return null;
    let best = -1;
    for (let i = 0; i < s.x.length; i++) if (s.x[i] >= g.xRange[0] && s.x[i] <= g.xRange[1] && !(g.gone && s.x[i] > g.gone[0] && s.x[i] < g.gone[1]) && Number.isFinite(s.y[i]) && (best < 0 || s.y[i] > s.y[best])) best = i;
    return best < 0 ? null : [g.px(s.x[best]), g.py(s.y[best])];
  },
});

export const micrographs = createMicrographs($("pictures"), $("analyse"), $("styling"), $<HTMLCanvasElement>("plate"), $("sketch"), $("tip"), {
  paper: $("paper"),
  redraw() {
    now.unsaved = true;
    draw();
  },
  update(changed = true) {
    now.unsaved ||= changed;
    update();
  },
  measured: () => writeup.render(),
  front() {
    now.whole = false;
    if (now.group !== IMAGE) setGroup(IMAGE);
  },
  switched: () => (now.range = undefined),
  others: () => now.panels.flatMap((p, i) => (i !== now.active && p.state?.view.group === IMAGE ? [p.state.micrographs] : [])),
  colours: () => [...new Set(each(() => (now.group === IMAGE ? [] : shown().map((t) => look(t).color))).flat())],
  beside: (fill) => addPanel(fill),
  problem,
  offer: (text, label, undo) => offer(text, label, async () => undo()),
});

export const writeup = createWriteup($<HTMLDetailsElement>("writeup"), {
  shown: () => (several() ? each(told) : told(0)),
  measured() {
    const behind: Trace[] = [];
    const onFigure: Made[] = [];
    const plotted: ReturnType<typeof micrographs.onFigure> = [];
    const pictures: NonNullable<ReturnType<typeof micrographs.current>>[] = [];
    each(() => {
      behind.push(...(measure.view()?.from ?? shown()));
      // the spectra drawn along the edges of a map were measured too
      if (!measure.view() && isPlane(now.group)) behind.push(...planes.beside().filter((t) => t !== undefined));
      onFigure.push(...measure.onFigure());
      const picture = now.group === IMAGE ? micrographs.current() : undefined;
      if (!picture) return;
      plotted.push(...micrographs.onFigure());
      pictures.push(picture);
    });
    const { written, traces: used, lost } = measure.written(onFigure);
    const more = micrographs.written(plotted, pictures);
    const traces = [...new Set([...behind, ...used])];
    // blanks, averages and tools hold names too
    const names = JSON.stringify([traces, micrographs.all().map((p) => p.name), measure.save(true)], (_, v: unknown) => (ArrayBuffer.isView(v) ? undefined : v));
    return { written: [...written, ...more.written], traces, about: more.about, lost, names };
  },
  async figure() {
    const f = figureNow(Number(select("dpi").value), several());
    const alt = new DOMParser().parseFromString(f.svg, "image/svg+xml").querySelector("title")?.textContent ?? "Figure";
    return { png: new Uint8Array(await (await png(Number(select("dpi").value), f)).arrayBuffer()), widthCm: f.widthCm, heightCm: f.heightCm, alt };
  },
  save(blob, ext) {
    const name = `${called()}.${ext}`;
    download(blob, name);
    now.unsaved = false;
    return name;
  },
});

export const chemistry = createChemistry($("page-chemistry"), $<HTMLDialogElement>("draw"), {
  changed() {
    now.unsaved = true;
    drafts.note();
  },
  png,
  download,
  onFigure(s, name) {
    turn("figure");
    structures.put(s, name);
  },
  figure: () => now.traces.length > 0,
  offer: (text, label, undo) => offer(text, label, async () => undo()),
  save: async () => {
    const name = await saveWork();
    now.unsaved = false;
    return name;
  },
  open: () => input("file").click(),
});
export const jump = createJump($("jump"));
export const sides = createSides($("sides"), $("page-figure"));

export const past = createHistory({
  take() {
    const w = figureWork();
    // whether the card with the text is open says nothing about the figure
    return apart({ ...w, text: { ...(w.text as object), open: undefined } });
  },
  async put(w) {
    now.restoring = true;
    try {
      await restoreFigure(apart(w));
    } finally {
      now.restoring = false;
    }
    update();
    now.unsaved = true;
  },
  told(can) {
    ($("undo") as HTMLButtonElement).disabled = !can.undo;
    ($("redo") as HTMLButtonElement).disabled = !can.redo;
    $("steps").hidden = !can.undo && !can.redo;
  },
  busy: () => now.dragFrom !== null || now.turning !== null || now.restoring || now.opening > 0,
});

export const drafts = createDrafts($("drafts"), $<HTMLInputElement>("keep-draft"), version, {
  take() {
    const written = chemistry.count() > 0;
    // an example is quickly there again
    if (!written && !structures.count() && [...now.traces, ...micrographs.all()].every((t) => /(^E| e)xample$/.test(t.source))) return null;
    const names = [...new Set(now.traces.map((t) => (t.scan ?? t.loop?.replace(/ \d+$/, "") ?? t.name).replace(/[_^]\{([^{}]*)\}/g, "$1"))), ...micrographs.all().map((p) => p.name)];
    return { work: snapshot(), names: [...names, ...(written ? ["equations and structures"] : [])] };
  },
  busy: () => now.dragFrom !== null || now.turning !== null || now.restoring,
  empty: () => !anything() && !structures.count() && !chemistry.count(),
  say: (text) => problem(text, { quiet: true }),
  forget() {
    const had = [LOOKS, WAYS].flatMap((k) => (localStorage.getItem(k)?.includes('"') ? [[k, localStorage.getItem(k)!]] : []));
    if (!had.length) return;
    const change = (work: (key: string, was: string) => void) => {
      for (const [k, was] of had) work(k, was);
      dispatchEvent(new Event("storage"));
    };
    change((k) => localStorage.removeItem(k));
    offer("The styles and the ways to read tables that were kept in this browser are gone as well.", "Bring them back", async () => change((k, was) => localStorage.setItem(k, was)));
  },
  // the same way as a file, so that nothing is taken on trust, and what older versions wrote is understood
  async open(work, by) {
    const [packed, pictures] = await Promise.all([Promise.all(work.traces.map(packSpectrum)), Promise.all(work.pictures.map(packPicture))]);
    await take({ work: writeWork({ ...work, traces: packed, pictures }, by) }, work.name ?? NEW_WORK);
    now.unsaved = true;
    drafts.note();
  },
});

export const insets = createInsets(paper, {
  inset: (i) => (i ? now.panels[i]?.inset : undefined),
  set(i, part) {
    setInset(i, { ...now.panels[i].inset!, ...part });
  },
  open: openPanel,
});

export const bars = createBars($("cells"), {
  shown: () => (now.group === BARS && !now.whole ? shown() : []),
  redraw() {
    now.unsaved = true;
    draw();
  },
  update() {
    now.unsaved = true;
    update();
  },
  add,
  remove(gone) {
    now.traces = now.traces.filter((t) => !gone.includes(t));
  },
});
