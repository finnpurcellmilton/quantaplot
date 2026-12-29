import type { Box, FigureDrawing, Geometry } from "../core/figure";
import type { Compound } from "../core/nmrsignals";
import { drawStructure, looseH, type Structure } from "../core/structure";
import type { StoredStructure } from "../core/work";
import type { Drawing } from "../readers/chemdraw";
import { loadChemistry, readStructure } from "../readers/molecule";
import { chooseMolecules } from "./choose";
import { el, rich } from "./dom";
import { about, drawIn } from "./drawing";
import { KNOWN } from "./known";

export interface Item {
  id: number;
  name: string;
  named: boolean;
  structure: Structure;
  /** Size of the letters, in percent of the figure's own. */
  size: number;
  /** Where its middle was put, for each kind of plot. Left out, it goes where there is space. */
  at: Record<string, [number, number]>;
}

export interface StructuresHost {
  redraw(): void;
  /** The list changed, so the panel beside the figure has to as well. */
  changed(): void;
  /** Hide the readout, which would sit on top of a structure being moved. */
  quiet(): void;
  /** Which plot is on screen, so that a structure can sit in a different place on each. */
  plot(): string;
  letterPt(): number;
}

const LISTED = new Set(KNOWN.flatMap(([, list]) => list.map(([name]) => name)));

export function createStructures(host: StructuresHost) {
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const paper = $("paper");
  const dialog = $<HTMLDialogElement>("draw");
  let items: Item[] = [];
  let nextId = 1;
  let geometry: Geometry | null = null;
  const handles = new Map<number, HTMLElement>();

  const title = (m: Item) => m.name || m.structure.formula || "Structure";
  const drawing = (m: Item) => drawStructure(m.structure, (host.letterPt() * m.size) / 100);

  function drawings(): FigureDrawing[] {
    return items.map((m) => ({ ...drawing(m), name: m.named && m.name ? m.name : undefined, at: m.at[host.plot()] }));
  }

  /** The largest size that leaves most of the plot to the data. */
  function fit(s: Structure): number {
    if (!geometry) return 100;
    const d = drawStructure(s, host.letterPt());
    const most = Math.min(1, (0.42 * (geometry.right - geometry.left)) / d.width, (0.42 * (geometry.bottom - geometry.top)) / d.height);
    return Math.max(40, Math.floor(20 * most) * 5);
  }

  function put(structure: Structure, name: string, old?: Item): void {
    const item = old ? Object.assign(old, { structure, name }) : { id: nextId++, name, named: name !== "", structure, size: fit(structure), at: {} };
    if (!old) items.push(item);
    host.changed();
    // the button for it is far down the page, where the figure is out of sight
    handles.get(item.id)?.scrollIntoView({ block: "nearest" });
  }

  /* ---------- the list ---------- */

  function list(): void {
    $("molecules").replaceChildren(
      ...items.map((m) => {
        const name = el("input", { type: "text", className: "name", value: m.name, placeholder: "Name" });
        name.setAttribute("aria-label", `Name of the structure ${title(m)}`);
        name.oninput = () => {
          if (!m.name && name.value) m.named = shown.checked = true;
          m.name = name.value;
          host.redraw();
        };
        const edit = el("button", { type: "button", className: "quiet", onclick: () => void open(m) }, "Edit");
        edit.setAttribute("aria-label", `Edit ${title(m)}`);
        const remove = el("button", { type: "button", className: "remove", onclick: () => take(m) }, "\u00d7");
        remove.setAttribute("aria-label", `Remove ${title(m)}`);
        const size = el("input", { type: "range", min: "40", max: "200", step: "5", value: String(m.size) });
        size.setAttribute("aria-label", `Size of ${title(m)}`);
        const letters = el("span", {});
        const tell = () => (letters.textContent = `letters ${((host.letterPt() * m.size) / 100).toFixed(1)} pt`);
        tell();
        size.oninput = () => {
          m.size = Number(size.value);
          tell();
          host.redraw();
        };
        const shown = el("input", { type: "checkbox", checked: m.named });
        shown.onchange = () => {
          m.named = shown.checked;
          host.redraw();
        };
        const back = el("button", { type: "button", className: "quiet", onclick: () => ((m.at = {}), host.redraw()) }, "Place it automatically");
        return el(
          "li",
          {},
          name,
          edit,
          remove,
          el("div", { className: "more" }, el("span", {}, rich(about(m.structure)))),
          el("div", { className: "more" }, size, letters),
          el("div", { className: "more" }, el("label", { className: "check" }, shown, " Name under it"), back),
        );
      }),
    );
  }

  function take(m: Item): void {
    items = items.filter((o) => o !== m);
    host.changed();
  }

  /* ---------- moving them on the figure ---------- */

  /** Lay a handle over each structure in the figure that was just drawn. */
  function overlay(g: Geometry | null): void {
    geometry = g;
    const live = new Set(items.map((m) => m.id));
    for (const [id, h] of handles) {
      if (live.has(id) && g) continue;
      h.remove();
      handles.delete(id);
    }
    if (!g) return;
    items.forEach((m, i) => {
      let h = handles.get(m.id);
      if (!h) {
        h = handle(m);
        handles.set(m.id, h);
        paper.append(h);
      }
      h.setAttribute("aria-label", `${title(m)}, a structure. Arrow keys move it, Enter edits it, Delete removes it.`);
      show(h, g.drawings[i], g);
    });
  }

  const show = (h: HTMLElement, b: Box, g: Geometry) =>
    Object.assign(h.style, { left: `${(100 * b.x) / g.width}%`, top: `${(100 * b.y) / g.height}%`, width: `${(100 * b.width) / g.width}%`, height: `${(100 * b.height) / g.height}%` });

  /** Store the middle of a box as shares of the plot, so that it stays put when the figure changes size. */
  function settle(m: Item, b: Box, g: Geometry): void {
    const share = (v: number, lo: number, hi: number) => Math.min(Math.max((v - lo) / (hi - lo), 0), 1);
    m.at[host.plot()] = [share(b.x + b.width / 2, g.left, g.right), share(b.y + b.height / 2, g.top, g.bottom)];
    host.redraw();
  }

  function handle(m: Item): HTMLElement {
    const h = el("div", { className: "mol", tabIndex: 0, title: "Drag to move. Double-click to edit." });
    h.setAttribute("role", "button");
    let from: { x: number; y: number; box: Box; k: number } | null = null;
    const where = () => geometry!.drawings[items.indexOf(m)];
    const moved = (e: PointerEvent): Box => {
      const b = from!.box;
      return { ...b, x: b.x + (e.clientX - from!.x) / from!.k, y: b.y + (e.clientY - from!.y) / from!.k };
    };
    h.onpointerenter = () => host.quiet();
    h.onpointerdown = (e) => {
      e.stopPropagation();
      if (e.button !== 0 || !geometry) return;
      from = { x: e.clientX, y: e.clientY, box: where(), k: paper.clientWidth / geometry.width };
      h.setPointerCapture(e.pointerId);
    };
    h.onpointermove = (e) => {
      e.stopPropagation();
      if (!from || !geometry) return;
      const b = moved(e);
      show(h, b, geometry);
      paper.querySelectorAll("#figure g.drawing")[items.indexOf(m)]?.setAttribute("transform", `translate(${b.x} ${b.y})`);
    };
    h.onpointerup = (e) => {
      e.stopPropagation();
      if (!from || !geometry) return;
      const far = Math.hypot(e.clientX - from.x, e.clientY - from.y) > 3;
      const b = moved(e);
      from = null;
      if (far) settle(m, b, geometry);
      else host.redraw();
    };
    h.onpointercancel = () => {
      from = null;
      host.redraw();
    };
    h.ondblclick = (e) => {
      e.stopPropagation();
      void open(m);
    };
    h.onkeydown = (e) => {
      const step = e.shiftKey ? 10 : 2;
      const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      e.stopPropagation();
      if (by && geometry) settle(m, { ...where(), x: where().x + by[0], y: where().y + by[1] }, geometry);
      else if (e.key === "Enter") void open(m);
      else if (e.key === "Delete" || e.key === "Backspace") take(m);
      else return;
      e.preventDefault();
    };
    return h;
  }

  /* ---------- drawing one ---------- */

  async function open(old?: Item): Promise<void> {
    const got = await drawIn(dialog, { title: old ? "Edit the structure" : "Add a structure", done: old ? "Update the figure" : "Put it on the figure", name: old?.name ?? "", structure: old?.structure ?? null });
    if (got) put(got.structure, got.name, old);
  }

  $("add-structure").onclick = () => void open();

  return {
    drawings,
    overlay,
    list,
    /** Names as they are written inside a sentence. */
    names: () => items.map((m) => (LISTED.has(m.name) ? m.name.replace(/[A-Z](?=[a-z]{2})/, (c) => c.toLowerCase()) : m.name)),
    count: () => items.length,
    /** The formula of the only structure, and how many H it has. Those on O, N or S are loose. */
    compound(): Compound | undefined {
      const s = items.length === 1 ? items[0].structure : undefined;
      return s?.formula && s.counts?.get("H") ? { formula: s.formula, H: s.counts.get("H")!, loose: looseH(s) } : undefined;
    },
    /** Add a structure from a file dropped on the page. */
    async read(text: string, name: string): Promise<void> {
      put(readStructure(await loadChemistry(), text), name);
    },
    put: (s: Structure, name: string) => put(s, name),
    /** The same for a ChemDraw file, which can hold several. Returns null when the user takes none. */
    async drawing(d: Drawing, file: string): Promise<string[] | null> {
      const ocl = await loadChemistry();
      const all = d.molecules.map((m) => ({ ...m, structure: readStructure(ocl, m.molfile) }));
      const some = all.length === 1 ? [0] : await chooseMolecules(file, all, false);
      for (const i of some) put(all[i].structure, all[i].name || (all.length === 1 ? file.replace(/\.[^.]+$/, "") : ""));
      return some.length ? d.warnings : null;
    },
    reset(): void {
      items = [];
    },
    /** Go over to the structures of another panel, or to none, and hand back these. */
    swap(next: Item[] = []): Item[] {
      const was = items;
      items = next;
      return was;
    },
    save: (): StoredStructure[] => items.map(({ name, named, structure, size, at }) => ({ name, named, molfile: structure.molfile, size, at: { ...at } })),
    async load(saved: StoredStructure[]): Promise<void> {
      items = [];
      if (!saved.length) return;
      const ocl = await loadChemistry();
      items = saved.map(({ molfile, ...rest }) => ({ ...rest, id: nextId++, structure: readStructure(ocl, molfile) }));
    },
  };
}
