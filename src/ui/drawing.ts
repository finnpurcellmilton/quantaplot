import type { Structure } from "../core/structure";
import { readChemDraw } from "../readers/chemdraw";
import { lacksBond, loadChemistry, readStructure, type Chemistry } from "../readers/molecule";
import { chooseMolecules } from "./choose";
import { choice, el, rich } from "./dom";
import { KNOWN } from "./known";
import { createSketcher, type Sketcher } from "./sketcher";

/** Formula and mass, as they stand beside a structure. */
export const about = (s: Structure): string => (s.formula ? `${s.formula.replace(/\d+(\.\d+)?/g, "_{$&}")}, ${s.mass!.toFixed(1)} g/mol` : s.atoms.length ? "No formula, because an R group or a label stands for atoms that aren\u2019t known" : "");

export interface DrawingForm {
  root: HTMLElement;
  /** Start from this structure. */
  set(s: Structure | null): void;
  structure(): Structure | null;
  focus(): void;
}

/** Everything to make a structure with: paste it, start from a known one, open a file, and draw. */
export function createDrawing(host: { changed(s: Structure): void; /** It came with a name. */ named(name: string, always: boolean): void }): DrawingForm {
  const text = el("textarea", { rows: 1, placeholder: "SMILES, or a molfile", spellcheck: false });
  text.autocapitalize = "off"; // c1ccccc1 is benzene, and C1ccccc1 is nothing
  const say = el("p", { className: "small line" });
  say.setAttribute("role", "status");
  const space = el("div", { className: "sketch" }, el("p", { className: "small" }, "Loading the drawing tools\u2026"));
  const formula = el("p", { className: "small line" });
  const read = el("button", { type: "button" }, "Show it");
  const browse = el("button", { type: "button", className: "quiet" }, "Open a ChemDraw or .mol file");
  const file = el("input", { type: "file", accept: ".cdx,.cdxml,.mol,.sdf,.mdl,.smi", hidden: true });
  browse.onclick = () => file.click();
  const known = choice([["", "Choose\u2026"]], "", "A molecule to start from", (v) => {
    if (!v) return;
    const [g, i] = v.split(".").map(Number);
    const [called, smiles] = KNOWN[g][1][i];
    host.named(called, true);
    sketch(smiles);
  });
  KNOWN.forEach(([group, list], g) => known.append(el("optgroup", { label: group }, ...list.map(([n], i) => new Option(n, `${g}.${i}`)))));
  const root = el(
    "div",
    { className: "drawing-form" },
    el("div", { className: "from" }, el("label", {}, "Paste it", text), read, el("label", {}, "Start from", known), browse, file),
    say,
    space,
    formula,
  );

  let ocl: Chemistry | null = null;
  let sketcher: Sketcher | null = null;
  /** Asked for while the tools were still loading. */
  let waiting: (() => void) | null = null;
  const ready = loadChemistry().then(
    (c) => {
      ocl = c;
      sketcher = createSketcher(c, (s) => {
        formula.replaceChildren(rich(about(s)));
        host.changed(s);
      });
      space.replaceChildren(sketcher.root);
      waiting?.();
    },
    () => void (say.textContent = "The drawing tools did not load. Check your connection and try again."),
  );
  const soon = (work: () => void) => (sketcher ? work() : void (waiting = work));

  function sketch(source: string): void {
    soon(() => {
      try {
        const s = readStructure(ocl!, source);
        sketcher!.replace(s);
        say.textContent = lacksBond(source, s) ? "One atom is left with a bond too few, so the formula is wrong. In SMILES all letters of an aromatic ring are small, as in c1ccccc1." : "";
      } catch (e) {
        say.textContent = (e as Error).message;
      }
    });
  }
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
    file.value = "";
    if (!f) return;
    const bare = f.name.replace(/\.[^.]+$/, "");
    if (!/\.cdx(ml)?$/i.test(f.name)) {
      host.named(bare, false);
      return sketch(await f.text());
    }
    try {
      const { molecules, warnings } = readChemDraw(new Uint8Array(await f.arrayBuffer()));
      await ready;
      const [i] = molecules.length === 1 ? [0] : await chooseMolecules(f.name, molecules.map((m) => ({ ...m, structure: readStructure(ocl!, m.molfile) })), true);
      if (i === undefined) return;
      host.named(molecules[i].name || (molecules.length === 1 ? bare : ""), false);
      sketch(molecules[i].molfile);
      if (warnings.length) say.textContent = warnings.join(" ");
    } catch (e) {
      say.textContent = (e as Error).message;
    }
  };

  return {
    root,
    set: (s) => {
      text.value = "";
      known.value = "";
      say.textContent = "";
      soon(() => sketcher!.set(s));
    },
    structure: () => sketcher?.structure() ?? null,
    focus: () => (sketcher ? sketcher.focus() : text.focus()),
  };
}

/** Draw or change a structure in a window. Answers with nothing when the user leaves it. */
export function drawIn(dialog: HTMLDialogElement, ask: { title: string; done: string; name: string; structure: Structure | null }): Promise<{ structure: Structure; name: string } | null> {
  const name = el("input", { type: "text", value: ask.name });
  const done = el("button", { type: "submit", className: "primary", disabled: true }, ask.done);
  const form = createDrawing({
    changed: (s) => (done.disabled = !s.atoms.length),
    named: (n, always) => (always || !name.value) && (name.value = n),
  });
  const all = el(
    "form",
    { method: "dialog" },
    el("h2", { id: "h-draw" }, ask.title),
    form.root,
    el("div", { className: "row end" }, el("label", {}, "Name", name), el("button", { type: "button", className: "quiet", onclick: () => dialog.close() }, "Cancel"), done),
  );
  dialog.replaceChildren(all);
  dialog.showModal();
  form.set(ask.structure);
  return new Promise((answer) => {
    let got: { structure: Structure; name: string } | null = null;
    all.onsubmit = () => {
      const structure = form.structure();
      if (structure?.atoms.length) got = { structure, name: name.value.trim() };
    };
    dialog.onclose = () => {
      dialog.replaceChildren();
      answer(got);
    };
  });
}
