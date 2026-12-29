/** Several panels in one figure. The one at hand has its state in `now` and on the page, and the others are put away. */

import { type Figure, hostsOf, INSET, type Inset, type Layout, letterOf, type Letters, type Panel, placeOf, renderPanels, sizeOfNew } from "../core/panels";
import type { Normalise } from "../core/process";
import type { Trace } from "../core/trace";
import type { XUnit } from "../core/types";
import { groupOf } from "../core/units";
import type { Aside } from "../core/work";
import { el, rich, segment } from "./dom";
import { SIZES } from "./insets";
import type { MeasureState } from "./measure";
import type { MicrographState } from "./micrographs";
import type { NoteItem } from "./notes";
import type { Item } from "./structures";
import { build, draw, setGroup, tellHow } from "./figure";
import { namesOf, update } from "./list";
import { $, beside, type Controls, IMAGE, input, lower, NEWER, now, OWN_CONTROLS, paper, select, several, SHARED_CONTROLS, shown } from "./now";
import { offer } from "./pages";
import { leave } from "./pointer";
import { bringBack, snapshot } from "./restoring";
import { anything, chooseScale, filled, firstGroup, ownView } from "./scale";
import { restyle } from "./styling";
import { insets, measure, micrographs, notes, past, structures, writeup } from "./tools";

/** The letter of a panel in the text. An inset has that of the panel around it. */
export const letterAt = (i: number) => letterOf(placeOf(now.panels, i), layout().letters);

/** What belongs to one panel while another one is on screen. */
export interface PanelState {
  /** Ids of the traces that are ticked in it. */
  visible: Set<number>;
  controls: Controls;
  view: { group: string; unit: XUnit; range?: [number, number]; normalise: Normalise; normaliseChosen: boolean; kept: Aside | null; heights: typeof now.heights; onRight: Set<number>; gap: typeof now.gap; parked: typeof now.parked };
  structures: Item[];
  notes: NoteItem[];
  measure: MeasureState;
  micrographs: MicrographState;
}

export const controlsNow = (ids: string[]): Controls => Object.fromEntries(ids.map((id) => [id, input(id).type === "checkbox" ? input(id).checked : input(id).value]));

export function setControls(saved: Controls): void {
  for (const id of [...OWN_CONTROLS, ...SHARED_CONTROLS]) {
    const c = $<HTMLInputElement | HTMLSelectElement>(id);
    const v = saved[id];
    // spectra along the axes of a map are options by their number, and are only filled in later
    if ((id === "plane-over" || id === "plane-beside") && typeof v === "string" && /^(own|none|\d+)$/.test(v) && ![...(c as HTMLSelectElement).options].some((o) => o.value === v)) c.append(el("option", { value: v, textContent: "" }));
    if (typeof v === "boolean") (c as HTMLInputElement).checked = v;
    else if (v !== undefined && (!(c instanceof HTMLSelectElement) || [...c.options].some((o) => o.value === v))) c.value = v;
  }
}

/** Put controls back to where they stand on a new page. */
export function asNew(ids: string[]): void {
  for (const id of ids) {
    const c = $<HTMLInputElement | HTMLSelectElement>(id);
    if (c instanceof HTMLSelectElement) c.selectedIndex = 0;
    else if (c.type === "checkbox") c.checked = c.defaultChecked;
    // browsers keep no default for a hidden one
    else c.value = c.type === "hidden" ? String(NEWER[id]) : c.defaultValue;
  }
}

/** Take the settings of the panel at hand out of use. */
export function leavePanel(): PanelState {
  return {
    visible: new Set(now.traces.filter((t) => t.visible).map((t) => t.id)),
    controls: now.borrowed ?? controlsNow(OWN_CONTROLS),
    view: { group: now.group, unit: now.unit, range: now.range, normalise: now.normalise, normaliseChosen: now.normaliseChosen, kept: now.kept, heights: now.heights, onRight: now.onRight, gap: now.gap, parked: now.parked },
    structures: structures.swap(),
    notes: notes.swap(),
    measure: measure.swap(),
    micrographs: micrographs.swap(),
  };
}

/** Put the settings of a panel in use. Behind the scenes, the controls on the page are left as they are. */
function enterPanel(s: PanelState, behind = false): void {
  for (const t of now.traces) t.visible = s.visible.has(t.id);
  if (behind) now.borrowed = s.controls;
  else setControls(s.controls);
  ({ group: now.group, unit: now.unit, range: now.range, normalise: now.normalise, normaliseChosen: now.normaliseChosen, kept: now.kept, heights: now.heights, onRight: now.onRight, gap: now.gap, parked: now.parked } = s.view);
  structures.swap(s.structures);
  notes.swap(s.notes);
  measure.swap(s.measure);
  micrographs.swap(s.micrographs);
}

/** What the panels beside the one at hand show, and in which colours. */
export const otherPanels = () => now.panels.flatMap(({ state: s }, i) => (s && i !== now.active ? [{ visible: s.visible, group: s.view.group, colors: s.controls.colors }] : []));

/** Work something out for every panel in turn, as if it were on screen. */
export function each<T>(work: (i: number) => T): T[] {
  if (!several()) return [work(0)];
  const mine = now.active;
  const out = now.panels.map((p, i): T => {
    if (i === mine) return work(i);
    const here = leavePanel();
    try {
      // for a panel that asks what the others show
      now.panels[mine].state = here;
      enterPanel(p.state!, true);
      [now.active, now.wideNow] = [i, p.wide];
      return work(i);
    } finally {
      p.state = leavePanel();
      now.borrowed = now.panels[mine].state = null;
      enterPanel({ ...here, controls: {} });
      [now.active, now.wideNow] = [mine, now.panels[mine].wide];
    }
  });
  return out;
}

export function layout(): Layout {
  return { widthCm: Number(select("size").value), ratio: Number(select("ratio").value) || now.suited, columns: beside() > 1 ? Number(select("columns").value) : 1, letters: select("letters").value as Letters, fontPt: Number(input("font").value) || 8 };
}

/** The panel at hand as an inset, if it is one, in the shape that suits what is in it. */
export function insetNow(): Inset | undefined {
  const inset = now.active ? now.panels[now.active]?.inset : undefined;
  return inset && { ...inset, ratio: inset.ratio ?? (now.group === IMAGE ? micrographs.shape() : ownView()?.shape) ?? undefined };
}

const allPanels = (dpi: number): Panel[] =>
  each(() => {
    const { series, options, plate } = build(dpi);
    return { series, options, plate: plate ?? undefined, wide: now.wideNow, inset: insetNow() };
  });

export const wholeFigure = (dpi: number): Figure => renderPanels(allPanels(dpi), layout());

/** Give the inset at place `i`, which is new, a size at which it hides nothing. */
const fitInset = (i: number): void => void (now.panels[i].inset!.size = sizeOfNew(allPanels(200), i, layout()));

let boxes: Figure["boxes"] = [];

export function drawWhole(): void {
  // enough for the screen; the pixels are worked out anew when the figure is saved
  const f = wholeFigure(200);
  now.geometry = null;
  micrographs.paint(build().options, null);
  document.querySelector("main")!.classList.remove("plate");
  paper.style.removeProperty("--wide");
  boxes = f.boxes.map((b) => ({ x: b.x / f.width, y: b.y / f.height, width: b.width / f.width, height: b.height / f.height }));
  $("figure").innerHTML = f.svg; // every piece of text in it is escaped by renderBody
  structures.overlay(null);
  notes.overlay((now.board = null));
  leave();
  $("fit").hidden = $("note").hidden = true;
  $("hint").hidden = false;
  const count = now.panels.filter((p, i) => i && p.inset).length;
  const covering = f.boxes.some((b) => b.hits) ? ` ${count > 1 ? "An" : "The"} inset covers something in the plot around it. Make it smaller, or drag it to a free place.` : "";
  tellHow(`Click a panel to change it.${count ? " Drag an inset to move it, or its corner to change its size." : ""}`, "The buttons above it open a panel.", document.createTextNode(covering), ...openTools());
  insets.overlay(f);
  writeup.render();
}

/** Which panels show the plot of a tool. One that was opened to look up a number stays open, and would go into the file unnoticed. */
function openTools(): Node[] {
  return each(() => measure.instead()).flatMap((tool, i) => {
    if (!tool) return [];
    const close = () => {
      const here = now.active;
      goTo(i);
      measure.close();
      goTo(here);
      now.unsaved = true;
      update();
    };
    return [el("br"), `${nameOf(i)} shows the plot of a tool that is open there, \u201c${tool}\u201d. `, el("button", { type: "button", className: "link", onclick: close }, "Close it")];
  }).map((n) => (typeof n === "string" ? document.createTextNode(n) : n));
}

export function openAt(e: MouseEvent): void {
  const r = paper.getBoundingClientRect();
  const [x, y] = [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  // an inset is drawn on top of the panel around it, and comes after it
  const i = boxes.findLastIndex((b) => x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height);
  if (i >= 0) openPanel(i);
}

/** Put away the panel at hand, and go on with this one. */
function goTo(i: number): void {
  if (i === now.active) return;
  now.panels[now.active].state = leavePanel();
  enterPanel(now.panels[i].state!);
  now.halfGap = ["", ""];
  [now.active, now.wideNow, now.panels[i].state] = [i, now.panels[i].wide, null];
}

/**
 * Traces that were plotted with this kind have just become another kind. The panel at hand sees to itself. Another one
 * that showed them, and has nothing left to show, goes along with them, or it would be empty in the figure.
 */
export function goAlong(which: Trace[], kind = now.group): void {
  if (!several()) return;
  const here = now.active;
  for (const [i, { state }] of now.panels.entries()) {
    if (i === here || state?.view.group !== kind) continue;
    const seen = now.traces.filter((t) => state.visible.has(t.id));
    const moved = seen.find((t) => which.includes(t));
    if (!moved || seen.some((t) => groupOf(t) === kind)) continue;
    goTo(i);
    setGroup(groupOf(moved));
    chooseScale();
  }
  goTo(here);
}

export function openPanel(i: number): void {
  past.showing(() => {
    now.whole = false;
    goTo(i);
    if (!filled() && anything()) setGroup(firstGroup());
    update();
  });
}

/** The width that a figure with several panels takes, by that of one column in the same journal. */
const TWO_COLUMNS: Record<string, string> = { "8.3": "17.1", "8.46": "17.78", "8.9": "18.3", "9": "19", "8": "18" };

/** What the tools of a new panel stand at. */
const FRESH = () => {
  const s = { measure: measure.swap(), micrographs: micrographs.swap() };
  return { measure: measure.swap(s.measure), micrographs: micrographs.swap(s.micrographs) };
};

/** What was set and typed in the tools about traces of this group, in the panel where that was done: one with a table of them, or else one that shows them in another tab. */
function toolsAbout(group: string): object {
  const mine = now.traces.filter((t) => groupOf(t) === group);
  const kinds = new Set<string>(mine.map((t) => t.kind));
  const all = each(() => {
    const tools = measure.along(kinds);
    return { tools, weight: 2 * tools.many.length + Number(mine.some((t) => t.visible)) };
  });
  return all.reduce((a, b) => (b.weight > a.weight ? b : a)).tools;
}

/**
 * A new panel starts with a kind of traces that no other panel shows, with the next micrograph, or with nothing ticked.
 * `fill` puts something of one kind into it instead, such as a plot about a micrograph.
 */
export function addPanel(fill?: () => void, kind = IMAGE): void {
  const ticked = new Set(each(() => now.traces.filter((t) => t.visible).map((t) => t.id)).flat());
  const used = new Set(each(() => now.group));
  const unseen = fill ? undefined : micrographs.next(new Set(each(() => (now.group === IMAGE ? micrographs.current()?.id : undefined))));
  const other = fill ? undefined : now.traces.find((t) => ticked.has(t.id) && !used.has(groupOf(t)));
  const picture = unseen && (now.group === IMAGE || !other) ? unseen : undefined;
  const fresh = picture ? undefined : other;
  const next = fill ? kind : picture ? IMAGE : fresh ? groupOf(fresh) : now.group;
  const tools = fresh && toolsAbout(next);
  if (!several()) {
    now.panels = [{ wide: false, state: null }];
    now.active = 0;
  }
  if (beside() < 2) select("size").value = TWO_COLUMNS[select("size").value] ?? select("size").value;
  now.panels[now.active].state = leavePanel();
  now.panels.push({ wide: false, state: null });
  [now.active, now.wideNow, now.whole, now.kept] = [now.panels.length - 1, false, false, null];
  [now.heights, now.onRight, now.gap, now.halfGap] = [{}, new Set(), undefined, ["", ""]];
  restyle();
  asNew(OWN_CONTROLS);
  for (const t of now.traces) t.visible = fresh !== undefined && ticked.has(t.id) && groupOf(t) === next;
  [now.normalise, now.normaliseChosen] = ["none", false];
  setGroup(next);
  now.parked = {};
  if (tools) measure.load(tools);
  chooseScale();
  if (picture) micrographs.showing(picture.id);
  fill?.();
  now.unsaved = true;
  update();
}

/**
 * What is opened while the whole figure is on screen joins the last panel that shows its kind, or gets one of its own.
 * Nobody chose a panel for it, so none of the finished ones gives way.
 */
export function roomFor(kind: string, join = true): void {
  if (join && now.group === kind) return;
  const at = join ? each(() => now.group).lastIndexOf(kind) : -1;
  if (at >= 0) openPanel(at);
  else addPanel(() => {}, kind);
}

/** Put a small copy of the plot into it, to zoom in on a part. */
function addInset(): void {
  const hosts = hostsOf(several() ? now.panels : [{}]);
  const host = hosts[now.active] >= 0 ? hosts[now.active] : now.active;
  if (!several()) now.panels = [{ wide: false, state: null }];
  const unseen = now.group === IMAGE ? (micrographs.next(new Set(each(() => (now.group === IMAGE ? micrographs.current()?.id : undefined)))) ?? micrographs.current()) : undefined;
  const was = leavePanel();
  const { view, controls } = was;
  // a tool's own plot is explained by the ordinary one inside it
  const plain = view.kept;
  now.panels[now.active].state = was;
  const at = host + 1 + hosts.filter((h) => h === host).length;
  now.panels.splice(at, 0, { wide: false, state: null, inset: { size: INSET } });
  [now.active, now.wideNow, now.whole] = [at, false, false];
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
  fitInset(at);
  now.unsaved = true;
  update();
}

function removePanel(i: number): void {
  const before = snapshot();
  const what = nameOf(i);
  const hosts = hostsOf(now.panels);
  // what is drawn inside it goes with it, unless nothing else would be left
  const gone = now.panels.map((_, k) => k === i || (hosts[k] === i && beside() > 1));
  if (gone[now.active]) {
    const next = gone.findLastIndex((g, k) => !g && k < now.active);
    const to = next >= 0 ? next : gone.indexOf(false);
    leavePanel();
    enterPanel(now.panels[to].state!);
    [now.active, now.panels[to].state] = [to, null];
  }
  const mine = now.panels[now.active];
  now.panels = now.panels.filter((_, k) => !gone[k]);
  now.active = now.panels.indexOf(mine);
  if (!several()) [now.panels, now.active, now.whole] = [[], 0, false];
  now.wideNow = now.panels[now.active]?.wide ?? false;
  restyle();
  now.unsaved = true;
  update();
  offer(`${what} was removed. Its traces are still in the list.`, "Bring it back", () => bringBack(before));
}

/** Panels with what is drawn inside them, as places in the list. */
function blocks(): number[][] {
  const hosts = hostsOf(now.panels);
  return hosts.flatMap((h, i) => (h < 0 ? [[i, ...hosts.flatMap((o, k) => (o === i ? [k] : []))]] : []));
}
/** The order after this panel changes places with its neighbour, or null at an end. An inset can go over to the next panel. */
function movedPanels(i: number, by: -1 | 1): number[] | null {
  if (hostsOf(now.panels)[i] >= 0) {
    if (i + by < 1 || i + by >= now.panels.length) return null;
    return now.panels.map((_, k) => (k === i ? i + by : k === i + by ? i : k));
  }
  const all = blocks();
  const at = all.findIndex((b) => b[0] === i);
  if (!all[at + by]) return null;
  return all.map((b, k) => (k === at ? all[at + by] : k === at + by ? all[at] : b)).flat();
}
function movePanel(i: number, by: -1 | 1): void {
  const order = movedPanels(i, by);
  if (!order) return;
  const [mine, moved] = [now.panels[now.active], now.panels[i]];
  now.panels = order.map((k) => now.panels[k]);
  now.active = now.panels.indexOf(mine);
  now.unsaved = true;
  update();
  const at = now.panels.indexOf(moved);
  $("panel-list").querySelector<HTMLElement>(`[data-move="${at} ${by}"]:enabled, [data-move="${at} ${-by}"]`)?.focus();
}
/** Draw a panel inside the one before it, or on its own again. */
export function setInset(i: number, inset: Inset | undefined, fresh = false): void {
  const { inset: _, ...rest } = now.panels[i];
  now.panels[i] = { ...rest, ...(inset && { inset, wide: false }) };
  now.wideNow = now.panels[now.active].wide;
  restyle();
  if (fresh) fitInset(i);
  now.unsaved = true;
  update();
}
/** "Panel b" or "Inset in panel a". */
function nameOf(i: number): string {
  const letter = letterAt(i);
  return i && now.panels[i].inset ? `Inset${beside() > 1 ? ` in panel ${letter}` : ""}` : `Panel ${letter}`;
}

/** The row over the figure that says which panel is on screen, and the list of panels beside the whole figure. */
export function panelBar(): void {
  const { letters } = layout();
  document.querySelector("main")!.classList.toggle("whole", now.whole);
  const alone = !now.traces.length && micrographs.count() > 0;
  $("h-traces").textContent = now.whole ? "Panels" : alone ? "Micrographs" : "Traces";
  $("h-pictures").hidden = alone || !micrographs.count();
  paper.setAttribute("aria-label", now.whole ? "The whole figure. The buttons above it open its panels." : "Figure. Arrow keys move the readout.");
  $("panels").hidden = !anything();
  const add = el("button", { type: "button", id: "add-panel", className: "quiet", onclick: () => addPanel() }, "+ Add a panel");
  add.title = "Keep this plot and make another one beside it, for a figure with parts a, b and so on";
  const show = () => past.showing(() => {
    now.whole = true;
    update();
  });
  const inside = el("button", { type: "button", id: "add-inset", className: "quiet", onclick: addInset }, "+ Add an inset");
  inside.title = "Draw a small plot inside this one, for example to zoom in on a part";
  inside.hidden = now.whole || !filled();
  const small = now.panels.filter((p, i) => i && p.inset);
  const short = (i: number) => (i && now.panels[i].inset ? `Inset${small.length > 1 ? ` ${small.indexOf(now.panels[i]) + 1}` : ""}` : beside() > 1 ? letterOf(placeOf(now.panels, i), letters) : "Main plot");
  $("panels").replaceChildren(
    ...(several() ? [el("div", { className: "segments" }, segment("Whole figure", now.whole, show), ...now.panels.map((_, i) => segment(short(i), !now.whole && i === now.active, () => openPanel(i))))] : []),
    add,
    inside,
  );
  $("panels").querySelectorAll(".segments button").forEach((b, i) => i && (beside() > 1 || now.panels[i - 1].inset) && b.setAttribute("aria-label", nameOf(i - 1)));
  $("panel-list").replaceChildren(
    ...(now.whole
      ? each((i) => {
          const inset = i ? now.panels[i].inset : undefined;
          const name = nameOf(i);
          const names = (now.group === IMAGE ? micrographs.label() : namesOf(measure.view()?.from ?? shown())) || "Nothing plotted yet";
          const button = (text: string, label: string, to: -1 | 1) => {
            const b = el("button", { type: "button", className: "quiet", disabled: !movedPanels(i, to), onclick: () => movePanel(i, to) }, text);
            b.dataset.move = `${i} ${to}`;
            b.setAttribute("aria-label", label);
            return b;
          };
          const wide = el("input", { type: "checkbox", checked: now.panels[i].wide });
          wide.onchange = () => {
            now.panels[i].wide = wide.checked;
            now.wideNow = now.panels[now.active].wide;
            draw();
          };
          const remove = el("button", { type: "button", className: "remove", onclick: () => removePanel(i) }, "\u00d7");
          remove.setAttribute("aria-label", `Remove ${lower(name)}`);
          const within = el("input", { type: "checkbox", checked: inset !== undefined });
          within.onchange = () => setInset(i, within.checked ? { size: INSET } : undefined, within.checked);
          const size = el("input", { type: "range", min: String(100 * SIZES[0]), max: String(100 * SIZES[1]), step: "1", value: String(100 * (inset?.size ?? 0)) });
          size.setAttribute("aria-label", `Size of the ${lower(name)}`);
          size.oninput = () => {
            now.panels[i].inset = { ...now.panels[i].inset!, size: Number(size.value) / 100 };
            now.unsaved = true;
            draw();
          };
          const free = el("button", { type: "button", className: "quiet", onclick: () => setInset(i, { ...now.panels[i].inset!, at: undefined }) }, "Place it for me");
          return el(
            "li", { className: inset ? "inside" : "" }, el("b", {}, inset ? "\u21b3" : beside() > 1 ? letterOf(placeOf(now.panels, i), letters) : ""), el("button", { type: "button", className: "quiet open", onclick: () => openPanel(i) }, rich(names)), remove,
            el("div", { className: "more" }, button("\u2191", `Move ${lower(name)} earlier`, -1), button("\u2193", `Move ${lower(name)} later`, 1), ...(inset ? [size] : beside() > 1 ? [el("label", { className: "check" }, wide, " Full width")] : [])),
            ...(i ? [el("div", { className: "more" }, el("label", { className: "check" }, within, ` Inside ${beside() > 1 ? `panel ${letterOf(placeOf(now.panels, i) - (inset ? 0 : 1), letters)}` : "the main plot"}`), ...(inset?.at ? [free] : []))] : []),
          );
        })
      : []),
  );
}
