/** What the controls of the figure do. */

import { measures, scaledTitle, unitNow } from "../core/labels";
import { remembered, type Remembered } from "../core/palette";
import type { Normalise } from "../core/process";
import { groupOf } from "../core/units";
import { readWork } from "../core/work";
import { say } from "./aloud";
import { openFile } from "../readers";
import { barTables } from "./dom";
import { emptyBars } from "./bars";
import { barsIn } from "../readers/table";
import { createLooks, type Look } from "./looks";
import { keeping } from "./leaving";
import { keysHere } from "./mac";
import { symbols } from "./symbols";
import type { Trace } from "../core/trace";
import { draw, drawSoon, giveAgain, giveSlots, setGroup } from "./figure";
import { update } from "./list";
import { $, BAR_CONTROLS, BARS, input, LOOK, NEWER, now, OHM_CONTROLS, on, OWN_CONTROLS, PLANE_CONTROLS, select, shown, tidyNumber } from "./now";
import { add, take } from "./opening";
import { pageNow, turn } from "./pages";
import { controlsNow, each, setControls } from "./panels";
import { zoomTo } from "./pointer";
import { anything, chooseScale, isStyle, ownView, perNow, setHeight, split } from "./scale";
import { restyle, size, style } from "./styling";
import { chemistry, drafts, measure, notes, past, planeSteps, sides, structures } from "./tools";

/** Take the last step back, or make it again. */
const step = (back: boolean) => {
  keeping(back ? past.undo : past.redo);
  say(back ? "Undone." : "Done again.", "step");
};
$("undo").addEventListener("click", () => step(true));
$("redo").addEventListener("click", () => step(false));
for (const id of ["undo", "redo"]) $(id).title = keysHere($(id).title);
addEventListener("keydown", (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || pageNow() !== "figure" || document.querySelector("dialog[open]")) return;
  const key = e.key.toLowerCase();
  const back = key === "z" && !e.shiftKey;
  if (!back && key !== "y" && !(key === "z" && e.shiftKey)) return;
  // what was typed is taken back by the browser, letter by letter
  const at = e.target as HTMLElement;
  if (at.matches?.("textarea, [contenteditable]") || (at instanceof HTMLInputElement && ["text", "number"].includes(at.type))) return;
  e.preventDefault();
  step(back);
});

for (const type of ["input", "change"]) {
  $("page-figure").addEventListener(type, (e) => {
    if (["file", "folder", "keep-draft"].includes((e.target as HTMLElement).id)) return;
    now.unsaved = true;
    drafts.note();
    past.note();
  });
}
// text is a step of its own once the keyboard leaves it, and "Write it again" throws it away
$("writeup").addEventListener("focusout", () => past.settle());
$("writeup").addEventListener("click", () => past.note());
addEventListener("beforeunload", (e) => {
  if (now.unsaved && (anything() || chemistry.count())) e.preventDefault();
});
addEventListener("keydown", (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "s" || !(anything() || chemistry.count())) return;
  e.preventDefault(); // the browser would save this page, without the work
  if (document.querySelector("dialog[open]")) return;
  if (pageNow() === "figure") $("work").click();
  else chemistry.saveWork();
});

/** The caption and the methods, opened, and the keyboard goes on from there. */
$("to-word").addEventListener("click", () => {
  const part = $<HTMLDetailsElement>("writeup");
  const show = () => {
    part.scrollIntoView({ behavior: "smooth", block: "start" });
    part.querySelector<HTMLElement>("summary")!.focus({ preventScroll: true });
  };
  if (part.open) return show();
  // what is in it is only made once it opens, and the page may be too short to scroll until then
  part.addEventListener("toggle", () => requestAnimationFrame(show), { once: true });
  part.open = true;
});

for (const id of ["jacobian", "strip"]) input(id).addEventListener("change", draw);
for (const id of ["as", "amps", "exo", "taken", "flat", "stack", "log", "xlog"]) $(id).addEventListener("change", update);
for (const id of ["spacing", "font", "line", "xlabel", "ylabel", "rlabel", "at", "xstep", "ystep"]) input(id).addEventListener("input", drawSoon);
/** The lists say how large the letters of each structure and note are, which goes by those of the figure. */
const lettered = () => {
  structures.list();
  notes.list();
};
input("font").addEventListener("change", lettered);
for (const id of ["ratio", "legend", "above", "frame"]) select(id).addEventListener("change", draw);
select("letters").addEventListener("change", update);
for (const id of ["tint", "grid"]) input(id).addEventListener("change", draw);
for (const [side, ids] of [["left", ["y0", "y1"]], ["right", ["r0", "r1"]]] as const) {
  for (const id of ids) {
    input(id).addEventListener("change", () => {
      const drawn = side === "right" ? now.geometry?.yRight : now.geometry?.yRange;
      if (!drawn) return;
      // an axis that runs downwards has its higher end first, but the boxes are for the lower and the higher one
      const ends = [...drawn].sort((a, b) => a - b);
      const [a, b] = ids.map((k, i) => (input(k).value === "" ? ends[i] : Number(input(k).value) * perNow()));
      if (ids.every((k) => input(k).value === "")) setHeight(side, undefined);
      // a logarithmic axis has no place for zero
      else if (a !== b && !((ownView()?.yLog ?? on("log")) && Math.min(a, b) <= 0)) setHeight(side, [Math.min(a, b), Math.max(a, b)]);
      draw();
    });
  }
}
for (const id of ["g0", "g1"]) {
  input(id).addEventListener("change", () => {
    now.halfGap = [input("g0").value, input("g1").value];
    const [a, b] = now.halfGap.map(Number);
    now.gap = now.halfGap.includes("") || a === b ? undefined : { unit: now.unit, part: [Math.min(a, b), Math.max(a, b)] };
    draw();
  });
}
$("two-axes").addEventListener("click", () => {
  if (split()) now.onRight = new Set([...now.onRight].filter((id) => !shown().some((t) => t.id === id)));
  else {
    const says = (t: Trace) => (now.group === BARS ? (t.yTitle ?? "") : (scaledTitle(t) ?? measures(t.kind, unitNow(t))));
    const first = says(shown()[0]);
    for (const t of shown()) if (says(t) !== first) now.onRight.add(t.id);
    // each has its own numbers now, so there is no need to scale them
    now.normaliseChosen = false;
  }
  chooseScale();
  now.unsaved = true;
  update();
});
symbols($("symbols"), $("page-figure"), input("xlabel"));

/** What a look keeps of the traces: those on the panel that is `open`, and the others. */
function remember<T extends Pick<Trace, "name" | "kind" | "color" | "slot" | "style" | "scan">>(all: T[], open: (t: T) => boolean): Pick<Look, "traces" | "others"> {
  const some = (on: boolean) => all.filter((t) => t.scan === undefined && open(t) === on).map(({ name, kind, color, slot, style }): Remembered => ({ name, kind, color, slot, style }));
  return { traces: some(true), others: some(false) };
}

createLooks($("looks"), {
  now: (): Look => ({ controls: controlsNow(LOOK), ...remember(now.traces, (t) => t.visible && groupOf(t) === now.group) }),
  use(l) {
    // looks that were kept until version 0.34 don't say that they had its colours
    const had: Look["controls"] = { "old-colors": true, ...l.controls };
    if (had.size !== undefined) input("one-column").value = "";
    const mine = Object.fromEntries(LOOK.flatMap((id) => (had[id] === undefined || (id === "marks" && isStyle(String(had[id]))) ? [] : [[id, had[id]]])));
    setControls(mine);
    const traces = now.traces.filter((t) => t.scan === undefined);
    const known = remembered(traces, [...l.traces, ...(l.others ?? [])]);
    const byNames = known.some((q) => q);
    const taken = new Set(known.map((q) => q?.slot));
    if (byNames) traces.forEach((t, i) => {
      const q = known[i];
      if (q) [t.color, t.style, t.slot] = [q.color, q.style, q.slot ?? t.slot];
      // a sample that is new here can't have the colour of one that came with the look
      else if (taken.has(t.slot)) t.slot = undefined;
    });
    each(() => {
      if (now.borrowed) now.borrowed = { ...now.borrowed, ...Object.fromEntries(Object.entries(mine).filter(([id]) => OWN_CONTROLS.includes(id))) };
      if (byNames) return giveSlots();
      // where all samples are others, it goes by the order, as far as the look has any
      shown().filter((t) => t.scan === undefined).slice(0, l.traces.length).forEach((t, i) => Object.assign(t, { color: l.traces[i].color, style: l.traces[i].style }));
    });
    now.styled = style().join();
    now.unsaved = true;
    update();
  },
  async read(file) {
    const o = await openFile(new Uint8Array(await file.arrayBuffer()), file.name);
    if (!("work" in o)) throw new Error(`${file.name} isn't work saved from Quantaplot.`);
    const w = readWork(o.work);
    const seen = new Set(w.panels?.[w.active ?? 0]?.visible ?? w.traces.filter((t) => t.visible).map((t) => t.id));
    return { controls: { ...NEWER, ...w.controls }, ...remember(w.traces, (t) => seen.has(t.id) && groupOf(t) === w.view.group) };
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
input("old-colors").addEventListener("change", update);
input("by-name").addEventListener("change", () => {
  giveAgain();
  update();
});
select("columns").addEventListener("change", () => {
  restyle();
  lettered();
  draw();
});
select("size").addEventListener("change", () => {
  input("one-column").value = "";
  size();
  lettered();
  draw();
});

select("norm").addEventListener("change", () => {
  now.normalise = select("norm").value as Normalise;
  now.normaliseChosen = true;
  if (now.normalise === "at" && input("at").value === "" && now.geometry) input("at").value = tidyNumber((now.geometry.xRange[0] + now.geometry.xRange[1]) / 2);
  update();
});

for (const id of ["x0", "x1"]) {
  input(id).addEventListener("change", () => {
    const [first, last] = [input("x0").value, input("x1").value];
    const before = now.range;
    if (first === "" || last === "") {
      // an empty box stands for the end of the data, which shows once everything is drawn
      now.range = undefined;
      draw();
    }
    const all = now.geometry!.xRange;
    const [a, b] = [first === "" ? all[0] : Number(first) * perNow(), last === "" ? all[1] : Number(last) * perNow()];
    now.untyped = [first === "" ? all[0] : undefined, last === "" ? all[1] : undefined];
    zoomTo(first === "" && last === "" ? undefined : a === b ? before : [Math.min(a, b), Math.max(a, b)]);
  });
}
for (const id of BAR_CONTROLS) $(id).addEventListener("change", update);
for (const id of OHM_CONTROLS) $(id).addEventListener("change", () => {
  now.unsaved = true;
  draw();
});
for (const id of PLANE_CONTROLS) $(id).addEventListener(id === "plane-low" ? "input" : "change", () => {
  now.unsaved = true;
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
    for (const t of now.traces) if (t.cells) t.visible = false;
    add(emptyBars());
    setGroup(BARS);
    now.unsaved = true;
    update();
    $<HTMLDetailsElement>("cells").open = true;
    sides.bring($("cells"));
    const first = $("cells").querySelector<HTMLInputElement>('[data-at="0 -1"]');
    first?.focus();
    first?.select();
  });
}
/** A table that a tool made can become a chart. */
barTables.make = (grid) => {
  const [set] = barsIn(grid, grid.title);
  for (const t of now.traces) if (t.cells) t.visible = false;
  void take(set.offers.length > 1 ? { collection: { sets: [set] } } : { traces: [set.offers[0].read()] }, "The table").then(() => {
    if (now.traces.some((t) => t.cells && t.visible) && now.group !== BARS) setGroup(BARS);
    update();
  });
};
for (const [id, by] of [["taller", 1.5], ["shorter", 1 / 1.5]] as const) {
  $(id).addEventListener("click", () => {
    const tall = (Number(input("tall").value) || 1) * by;
    // back where it began, without a rest from the division
    input("tall").value = Math.abs(tall - 1) < 1e-6 ? "1" : tidyNumber(Math.min(1e6, Math.max(0.01, tall)));
    now.unsaved = true;
    draw();
  });
}
