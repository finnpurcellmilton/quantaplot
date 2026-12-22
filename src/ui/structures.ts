import type { CanvasEditor, Molecule } from "openchemlib";
import type { Box, FigureDrawing, Geometry } from "../core/figure";
import { drawStructure, type Structure } from "../core/structure";
import type { StoredStructure } from "../core/work";
import { readChemDraw, type Drawing } from "../readers/chemdraw";
import { loadChemistry, looksLikeMolfile, parseMolecule, toStructure, withoutWavy } from "../readers/molecule";
import { chooseMolecules } from "./choose";
import { choice, el, rich } from "./dom";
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
const WAVY = "Its wavy bonds are drawn plain, which also leaves the arrangement open.";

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
    if (old) Object.assign(old, { structure, name });
    else items.push({ id: nextId++, name, named: name !== "", structure, size: fit(structure), at: {} });
    host.changed();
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
        const back = el("button", { type: "button", className: "quiet", onclick: () => ((m.at = {}), host.redraw()) }, "Place it for me");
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

  const about = (s: Structure) => (s.formula ? `${s.formula.replace(/\d+/g, "_{$&}")}, ${s.mass!.toFixed(1)} g/mol` : s.atoms.length ? "No formula, because a label or R group stands for atoms" : "");

  async function open(old?: Item): Promise<void> {
    const text = el("textarea", { rows: 1, placeholder: "SMILES, or a molfile", spellcheck: false });
    const say = el("p", { className: "small line" });
    say.setAttribute("role", "status");
    const space = el("div", { className: "sketch" }, el("p", { className: "small" }, "Loading the drawing tools\u2026"));
    const formula = el("p", { className: "small line" });
    const name = el("input", { type: "text", value: old?.name ?? "" });
    const done = el("button", { type: "submit", className: "primary", disabled: true }, old ? "Update the figure" : "Put it on the figure");
    const read = el("button", { type: "button" }, "Show it");
    const browse = el("button", { type: "button", className: "quiet" }, "Open a ChemDraw or .mol file");
    const file = el("input", { type: "file", accept: ".cdx,.cdxml,.mol,.sdf,.mdl,.smi", hidden: true });
    browse.onclick = () => file.click();
    const known = choice([["", "Choose\u2026"]], "", "A molecule to start from", (v) => {
      const [g, i] = v.split(".").map(Number);
      if (!v) return;
      const [called, smiles] = KNOWN[g][1][i];
      name.value = called;
      sketch(smiles);
    });
    KNOWN.forEach(([group, list], g) => known.append(el("optgroup", { label: group }, ...list.map(([n], i) => new Option(n, `${g}.${i}`)))));
    const form = el(
      "form",
      { method: "dialog" },
      el("h2", { id: "h-draw" }, old ? "Edit the structure" : "Add a structure"),
      el("div", { className: "from" }, el("label", {}, "Paste it", text), read, el("label", {}, "Start from", known), browse, file),
      say,
      space,
      el("p", { className: "small" }, "Pick an element, bond or ring, then click where it goes. Clicking an atom with the bond tool adds a bond, and dragging from an atom sets its direction. For a label such as CO2H, use \u201c?\u2026\u201d. Ctrl+Z goes back a step."),
      formula,
      el("div", { className: "row end" }, el("label", {}, "Name", name), el("button", { type: "button", className: "quiet", onclick: () => dialog.close() }, "Cancel"), done),
    );
    dialog.replaceChildren(form);
    dialog.showModal();
    (old ? name : text).focus();

    let editor: CanvasEditor | null = null;
    /** Chosen while the tools were still loading. */
    let waiting = "";
    let closed = false;
    dialog.onclose = () => {
      closed = true;
      editor?.destroy();
      dialog.replaceChildren();
    };
    read.onclick = () => text.value.trim() && sketch(text.value);
    text.onkeydown = (e) => {
      if (e.key !== "Enter" || e.shiftKey) return;
      e.preventDefault();
      read.click();
    };
    // a pasted structure is shown at once
    text.onpaste = () => setTimeout(() => read.click());
    file.onchange = async () => {
      const f = file.files?.[0];
      if (!f) return;
      const bare = f.name.replace(/\.[^.]+$/, "");
      if (!/\.cdx(ml)?$/i.test(f.name)) {
        if (!name.value) name.value = bare;
        return sketch(await f.text());
      }
      try {
        const { molecules, warnings } = readChemDraw(new Uint8Array(await f.arrayBuffer()));
        const tools = await loadChemistry();
        const [i] = molecules.length === 1 ? [0] : await chooseMolecules(f.name, molecules.map((m) => ({ ...m, structure: toStructure(tools, parseMolecule(tools, m.molfile)) })), true);
        if (i === undefined) return;
        if (!name.value) name.value = molecules[i].name || (molecules.length === 1 ? bare : "");
        sketch(molecules[i].molfile);
        if (warnings.length) say.textContent = warnings.join(" ");
      } catch (e) {
        say.textContent = (e as Error).message;
      }
    };
    let ocl: Awaited<ReturnType<typeof loadChemistry>>;
    try {
      ocl = await loadChemistry();
    } catch {
      say.textContent = "The drawing tools did not load. Check your connection and try again.";
      return;
    }
    if (closed) return;
    space.replaceChildren();
    editor = new ocl.CanvasEditor(space);
    const refresh = () => {
      const s = toStructure(ocl, editor!.getMolecule().getCompactCopy());
      done.disabled = !s.atoms.length;
      formula.replaceChildren(rich(about(s)));
    };
    const load = (m: Molecule) => {
      editor!.setMolecule(m);
      refresh();
    };
    function sketch(source: string): void {
      if (!editor) {
        waiting = source;
        return;
      }
      try {
        load(parseMolecule(ocl, source));
        say.textContent = looksLikeMolfile(source) && withoutWavy(source).count ? WAVY : "";
      } catch (e) {
        say.textContent = (e as Error).message;
      }
    }
    // The editor takes a label only as "CO2H@C", and turns "CO2H" into a carbon without a word
    space.addEventListener("click", (e) => {
      const button = e.composedPath()[0] as HTMLElement;
      if (button.tagName !== "BUTTON" || button.textContent !== "OK") return;
      const box = button.closest("dialog")?.querySelector<HTMLInputElement>("input");
      const label = box?.value.trim();
      if (box && label && !label.includes("@") && !ocl.Molecule.getAtomicNoFromLabel(label)) box.value = `${label}@C`;
    }, { capture: true });
    editor.setOnChangeListener((e) => e.type === "molecule" && refresh());
    if (old) load(ocl.Molecule.fromMolfile(old.structure.molfile));
    if (waiting) sketch(waiting);
    form.onsubmit = () => put(toStructure(ocl, editor!.getMolecule().getCompactCopy()), name.value.trim(), old);
  }

  $("add-structure").onclick = () => void open();

  return {
    drawings,
    overlay,
    list,
    /** Names as they are written inside a sentence. */
    names: () => items.map((m) => (LISTED.has(m.name) ? m.name.replace(/[A-Z](?=[a-z]{2})/, (c) => c.toLowerCase()) : m.name)),
    count: () => items.length,
    /** Add a structure from a file dropped on the page. Returns what the user should know. */
    async read(text: string, name: string): Promise<string[]> {
      const ocl = await loadChemistry();
      put(toStructure(ocl, parseMolecule(ocl, text)), name);
      return looksLikeMolfile(text) && withoutWavy(text).count ? [WAVY] : [];
    },
    /** The same for a ChemDraw file, which can hold several. Returns null when the user takes none. */
    async drawing(d: Drawing, file: string): Promise<string[] | null> {
      const ocl = await loadChemistry();
      const all = d.molecules.map((m) => ({ ...m, structure: toStructure(ocl, parseMolecule(ocl, m.molfile)) }));
      const some = all.length === 1 ? [0] : await chooseMolecules(file, all, false);
      for (const i of some) put(all[i].structure, all[i].name || (all.length === 1 ? file.replace(/\.[^.]+$/, "") : ""));
      return some.length ? [...d.warnings, ...(some.some((i) => withoutWavy(all[i].molfile).count) ? [WAVY] : [])] : null;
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
      items = saved.map(({ molfile, ...rest }) => ({ ...rest, id: nextId++, structure: toStructure(ocl, parseMolecule(ocl, molfile)) }));
    },
  };
}
