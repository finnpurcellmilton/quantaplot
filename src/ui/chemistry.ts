import { docxOf, htmlOf, type Block } from "../core/docx";
import { drawAlone, drawEquation, picture, type Named } from "../core/eqdraw";
import { htmlLine, latex, omml, packages, plainEquation } from "../core/eqtext";
import { balance, checkBalance, molarMass, readEquation, speciesOf, spelled, withArrow, type Arrow, type ArrowType, type Equation, type Known } from "../core/equation";
import { massOfCounts } from "../core/formula";
import { piecesXml, withPieces, withPiecesSvg, type Piece, type Pieces } from "../core/pieces";
import type { Drawing, Structure } from "../core/structure";
import type { Drawing as ChemDraw } from "../readers/chemdraw";
import { loadChemistry, readStructure } from "../readers/molecule";
import { chooseMolecules } from "./choose";
import { base64, copyMade, SAFARI, toClipboard } from "./clipboard";
import { choice, el } from "./dom";
import { pdf } from "./pdf";
import { createDrawing, drawIn, type DrawingForm } from "./drawing";
import { KNOWN } from "./known";

/** The page on which equations, reaction schemes and structures are made for a paper, without any spectrum. */

type Paper = { svg: string; widthCm: number; heightCm: number };

export interface ChemistryHost {
  /** Something changed that the user would miss if it were lost. */
  changed(): void;
  png(dpi: number, p: Paper): Promise<Blob>;
  download(blob: Blob, name: string): void;
  /** Put a structure on the figure of the other page. */
  onFigure(s: Structure, name: string): void;
  /** Is there a figure to put it on? */
  figure(): boolean;
  /** Say something with a way to undo it. */
  offer(text: string, label: string, undo: () => void): void;
  /** Save the work of both pages. Answers with the name of the file. */
  save(): Promise<string>;
  open(): void;
}

interface EquationPiece {
  id: number;
  kind: "equation";
  text: string;
  numbered: boolean;
}
interface StructurePiece {
  id: number;
  kind: "structure";
  name: string;
  under: string;
  structure: Structure;
}
type Item = EquationPiece | StructurePiece;

const ARROW_NAMES: [ArrowType, string][] = [
  ["right", "\u2192  Reaction"],
  ["both", "\u21cc  Equilibrium"],
  ["forward", "\u21cc  Mostly to the right"],
  ["back", "\u21cc  Mostly to the left"],
  ["resonance", "\u2194  Resonance"],
  ["retro", "\u21d2  Retrosynthesis"],
  ["no", "\u219b  No reaction"],
  ["dashed", "\u21e2  Dashed"],
  ["left", "\u2190  Backwards"],
  ["equals", "=  Equals"],
];

const EXAMPLES: [text: string, what: string][] = [
  ["2 H2 + O2 -> 2 H2O", "Numbers after letters go down by themselves"],
  ["Cd2+ + S2- <=> CdS(s)", "Charges, states and an equilibrium"],
  ["SO4^2- + Ba^2+ -> BaSO4 v", "^ makes a charge certain, and v at the end is a precipitate"],
  ["CuSO4.5H2O ->[\\Delta] CuSO4 + 5 H2O ^", "Text over the arrow, a hydrate, and a gas"],
  ["CdCl2 + Na2Se ->[oleylamine][240 \u00b0C, N2] CdSe + 2 NaCl", "Text over and under the arrow"],
  ["[Ru(bpy)3]2+ + hv -> [Ru(bpy)3]2+*", "Light and an excited state"],
  ["CsPbBr_{3-x}I_x", "_{ } for any subscript, and ^{ } for a superscript"],
  ["^{238}_{92}U -> ^{234}_{90}Th + ^4_2He", "Mass and atomic numbers"],
  ["{Salicylic acid} + (CH3CO)2O ->[H+] {Aspirin} + CH3CO2H", "A name in curly brackets is a drawn structure"],
];

/** Molecules that can be named in an equation without being drawn first. */
const LISTED = new Map(KNOWN.flatMap(([, list]) => list.map(([name, smiles]) => [name.toLowerCase(), { name, smiles }] as const)));

/** The text of HTML in which something is raised or lowered, with ^ and _ for it. Empty if nothing is. */
function scripted(html: string): string {
  const { body } = new DOMParser().parseFromString(html, "text/html");
  if (!body.querySelector("sub, sup") || body.querySelector("table, img")) return "";
  for (const e of body.querySelectorAll("style, script")) e.remove();
  for (const e of body.querySelectorAll("sub, sup")) {
    const t = e.textContent!.trim();
    // a number after a letter goes down by itself
    e.replaceWith(!t ? "" : e.tagName === "SUB" && /^\d+$/.test(t) ? t : `${e.tagName === "SUB" ? "_" : "^"}{${t}}`);
  }
  return [...(body.querySelectorAll("p").length > 1 ? body.querySelectorAll("p") : [body])].map((p) => p.textContent!.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
}

export function createChemistry(root: HTMLElement, dialog: HTMLDialogElement, host: ChemistryHost) {
  let items: Item[] = [];
  let current: Item | null = null;
  let nextId = 1;
  let letterPt = 10;
  let most = 17.1;

  const key = (name: string) => name.trim().toLowerCase();
  const drawn = (name: string): StructurePiece | undefined => items.find((p): p is StructurePiece => p.kind === "structure" && key(p.name) === key(name));
  const known: Known = (name) => {
    const s = drawn(name)?.structure;
    return s && { formula: s.counts ? { counts: s.counts, unknown: new Set(), mass: s.mass } : null, charge: s.charge };
  };
  const find = (name: string): Named | undefined => drawn(name);
  const read = (p: EquationPiece) => readEquation(p.text, known);
  const blank = (p: Item) => (p.kind === "equation" ? !p.text.trim() : !p.structure.atoms.length);
  const real = () => items.filter((p) => !blank(p));
  const named = (e: Equation) => [...new Set(speciesOf(e).flatMap((s) => (s.structure === undefined ? [] : [s.structure])))];

  const pt = (cm: number) => (cm * 72) / 2.54;
  const draw = (p: Item, e?: Equation): Drawing => (p.kind === "equation" ? drawEquation(e ?? read(p), { letterPt, most: most ? pt(most) : undefined }, find) : drawAlone(p.structure, p.under, letterPt));
  const title = (p: Item): string => (p.kind === "structure" ? p.name || p.structure.formula || "Structure" : p.text.trim() ? plainEquation(read(p)).split("\n").join("; ") : "New equation");

  /** A picture without a size of its own, for the page. */
  const bare = (svg: string) => svg.replace(/width="[\d.]+cm" height="[\d.]+cm"|<title>[^<]*<\/title>/g, "");

  /** What a picture of it has to carry, so that it can be opened again. */
  function carried(p: Item): Pieces {
    const names = p.kind === "equation" ? named(read(p)) : [];
    return pack([p, ...names.flatMap((n) => drawn(n) ?? [])]);
  }
  const pack = (list: Item[]): Pieces => ({
    pieces: list.map((p): Piece => (p.kind === "equation" ? { kind: "equation", text: p.text, numbered: p.numbered } : { kind: "structure", name: p.name, under: p.under, molfile: p.structure.molfile })),
    letterPt,
    most,
  });

  /** A name that no other structure has, and that can stand in curly brackets. */
  function free(name: string, not?: StructurePiece): string {
    const base = name.replace(/[{}\n]/g, "").trim();
    const taken = (n: string) => items.some((p) => p !== not && p.kind === "structure" && key(p.name) === key(n));
    if (base && !taken(base)) return base;
    for (let n = base ? 2 : 1; ; n++) if (!taken(base ? `${base} ${n}` : String(n))) return base ? `${base} ${n}` : String(n);
  }

  /* ---------- the parts of the page ---------- */

  const say = el("p", { className: "small", id: "chem-saved" });
  say.setAttribute("role", "status");
  const list = el("ul", { className: "items pieces" });
  const problems = el("div", { id: "chem-problems" });
  problems.setAttribute("role", "status");
  problems.setAttribute("aria-live", "polite");
  const stage = el("section", { className: "stage" });
  stage.setAttribute("aria-label", "The equation or structure");

  const letters = el("input", { type: "number", min: "4", max: "48", step: "0.5", value: String(letterPt) });
  letters.oninput = () => {
    const v = Number(letters.value);
    if (!(v >= 4 && v <= 48)) return;
    letterPt = v;
    changed();
  };
  const width = choice([["8.3", "One column, 8.3 cm"], ["17.1", "Two columns, 17.1 cm"], ["0", "As long as it is"]], String(most), "Break long lines at", (v) => {
    most = Number(v);
    changed();
  });
  const widthLabel = el("label", {}, "Break long lines at", width);
  const numbered = el("input", { type: "checkbox" });
  numbered.onchange = () => {
    if (current?.kind !== "equation") return;
    current.numbered = numbered.checked;
    changed();
  };
  const numberLabel = el("label", { className: "check" }, numbered, " Number it in Word");

  const doing = (label: string, work: (p: Item) => Promise<string | void> | string | void, className = "") =>
    el("button", {
      type: "button",
      className,
      textContent: label,
      onclick: async () => {
        say.textContent = "";
        const p = current;
        if (!p || blank(p)) return void (say.textContent = "There is nothing to copy or save yet.");
        try {
          say.textContent = (await work(p)) ?? "";
        } catch (e) {
          say.textContent = `That didn't work: ${(e as Error).message}.`;
        }
      },
    });

  const DPI = 1200;
  const dpi = choice([["300", "300 dpi"], ["600", "600 dpi"], ["1200", "1200 dpi"]], String(DPI), "PNG resolution", () => {});
  const paperOf = (p: Item, background = true): Paper => picture(draw(p), title(p), background);
  const pngOf = async (p: Item, at: number): Promise<Uint8Array<ArrayBuffer>> => withPieces(new Uint8Array(await (await host.png(at, paperOf(p))).arrayBuffer()), carried(p));
  const svgOf = (p: Item) => withPiecesSvg(paperOf(p, false).svg, carried(p));
  const scheme = (p: Item) => p.kind === "structure" || named(read(p)).length > 0;
  const fileName = (p: Item) => (p.kind === "structure" ? title(p).replace(/[^\p{L}\p{N} ,()-]/gu, "").trim() || "structure" : scheme(p) ? "scheme" : "equation");

  /** For Word: its own equations where it can have them, and pictures of the rest. */
  async function blocks(p: Item, form: "file" | "page"): Promise<Block[]> {
    const number = p.kind === "equation" && p.numbered;
    if (scheme(p)) {
      const { widthCm, heightCm } = paperOf(p);
      return [{ png: await pngOf(p, 600), svg: svgOf(p), widthCm, heightCm, alt: title(p), numbered: number }];
    }
    return read(p as EquationPiece).lines.map((l) => ({ omml: omml(l, form), html: htmlLine(l), numbered: number }));
  }
  /** Has it an arrow that Word can't show? */
  const uneven = (e: Equation) => e.lines.some((l) => l.parts.some((q) => q.kind === "arrow" && (q.type === "forward" || q.type === "back")));

  const toWord = doing(
    "Copy for Word",
    async (p) => {
      const own = !scheme(p);
      const number = p.kind === "equation" && p.numbered;
      // as lines and letters where the browser can. HTML, which a number needs, can only hold it as dots.
      if (!own && !number && ClipboardItem.supports?.("image/svg+xml")) {
        await copyMade({ "image/svg+xml": svgOf(p), "image/png": pngOf(p, 600) });
        return "Copied. Paste it into Word, where it has its printed size and stays sharp.";
      }
      await toClipboard(blocks(p, "page").then((b) => htmlOf(b, base64)), own ? plainEquation(read(p as EquationPiece)) : title(p));
      if (own && SAFARI) return "Copied as text, because Safari doesn\u2019t hand on equations. For one that you can change in Word, use \u201cSave all as a Word file\u201d.";
      const plain = own && uneven(read(p as EquationPiece)) ? " Word has no arrows of unequal length, so it shows \u21cc." : "";
      return own ? `Copied. Paste it into Word, where you can change it like any equation.${plain}` : "Copied. Paste it into Word, where it has its printed size. Word makes pasted pictures coarser when it saves (220 dpi), so for print use the Word file, which stays sharp.";
    },
    "primary",
  );
  const asPicture = doing("Copy as a picture", async (p) => {
    await copyMade({ "image/png": pngOf(p, 600) });
    return "Copied as a picture.";
  });
  const asText = doing("Copy as text", async (p) => {
    const e = read(p as EquationPiece);
    await toClipboard(`<meta charset="utf-8">${e.lines.map((l) => `<p style="margin:0">${htmlLine(l)}</p>`).join("")}`, plainEquation(e));
    return "Copied as text, for an e-mail or a slide.";
  });
  const allWord = el("button", { type: "button", textContent: "Save all as a Word file" });
  allWord.onclick = async () => {
    say.textContent = "";
    try {
      const all = real();
      // a structure that stands in a scheme isn't repeated by itself
      const used = new Set(all.flatMap((p) => (p.kind === "equation" ? named(read(p)).map(key) : [])));
      const shown = all.filter((p) => p.kind === "equation" || !used.has(key(p.name)));
      if (!shown.length) throw new Error("there is nothing to save yet");
      const list: Block[] = [];
      for (const p of shown) list.push(...(await blocks(p, "file")));
      host.download(new Blob([docxOf(list, piecesXml(pack(all)))], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }), "equations.docx");
      say.textContent = "Saved equations.docx to your downloads. You can also open it here again.";
    } catch (e) {
      say.textContent = `That didn't work: ${(e as Error).message}.`;
    }
  };

  const savePng = doing("PNG", async (p) => {
    host.download(new Blob([await pngOf(p, Number(dpi.value))], { type: "image/png" }), `${fileName(p)}.png`);
    return `Saved ${fileName(p)}.png to your downloads. Open it here to change it.`;
  });
  const saveSvg = doing("SVG", (p) => {
    host.download(new Blob([svgOf(p)], { type: "image/svg+xml" }), `${fileName(p)}.svg`);
    return `Saved ${fileName(p)}.svg to your downloads. Open it here to change it.`;
  });
  const savePdf = doing("PDF", async (p) => {
    host.download(await pdf(paperOf(p, false).svg, JSON.stringify(carried(p))), `${fileName(p)}.pdf`);
    return `Saved ${fileName(p)}.pdf to your downloads. Open it here to change it.`;
  });
  const asLatex = doing("Copy as LaTeX", async (p) => {
    const e = read(p as EquationPiece);
    await navigator.clipboard.writeText(latex(e));
    return named(e).length ? "Copied. The structures are only named in it, so put the picture there." : `Copied. ${e.lines.length > 1 ? "Put it in the text" : "Put it in an equation"}, and load ${packages(e).length > 1 ? "the packages mhchem (version 4) and amssymb" : "the package mhchem (version 4)"}.`;
  });
  const saveMol = doing("MOL file", (p) => {
    host.download(new Blob([(p as StructurePiece).structure.molfile], { type: "chemical/x-mdl-molfile" }), `${fileName(p)}.mol`);
    return `Saved ${fileName(p)}.mol to your downloads. ChemDraw and most chemistry programs open it.`;
  });
  const asSmiles = doing("Copy SMILES", async (p) => {
    const s = (p as StructurePiece).structure;
    if (s.atoms.some((a) => a.custom || a.symbol === "R")) throw new Error("SMILES can't hold groups that are written as a label");
    const smiles = loadChemistry().then((ocl) => ocl.Molecule.fromMolfile(s.molfile).toIsomericSmiles());
    await (SAFARI ? copyMade({ "text/plain": smiles }) : navigator.clipboard.writeText(await smiles));
    return "Copied the SMILES.";
  });
  const toFigure = doing("Put it on the figure", (p) => host.onFigure((p as StructurePiece).structure, (p as StructurePiece).name));
  const saveWork = el("button", { type: "button", textContent: "Save the work", onclick: () => host.save().then((name) => (say.textContent = `Saved ${name} to your downloads. It holds everything on both pages.`), (e: Error) => (say.textContent = `That didn't work: ${e.message}.`)) });

  const add = el("button", { type: "button", className: "primary", textContent: "New equation", onclick: () => begin() });
  const addStructure = el("button", { type: "button", textContent: "New structure", onclick: () => begin(true) });
  root.replaceChildren(
    el("section", { className: "traces" }, el("h2", {}, "Equations and structures"), el("div", { className: "row" }, add, addStructure, el("button", { type: "button", className: "quiet", textContent: "Open files", onclick: () => host.open() })), problems, list),
    stage,
    el(
      "section",
      { className: "settings" },
      el("h2", {}, "To Word"),
      toWord,
      numberLabel,
      asPicture,
      asText,
      allWord,
      el("h2", {}, "Look"),
      el("label", {}, "Letters (pt)", letters),
      widthLabel,
      el("h2", {}, "Save"),
      el("div", { className: "row" }, savePng, saveSvg, savePdf, saveMol),
      el("label", {}, "PNG resolution", dpi),
      asLatex,
      asSmiles,
      toFigure,
      saveWork,
      say,
    ),
  );
  root.querySelector<HTMLElement>(".settings")!.setAttribute("aria-label", "Copy and save");

  /* ---------- the equation at hand ---------- */

  const preview = el("div", { className: "preview-sheet" });
  preview.setAttribute("role", "img");
  const text = el("textarea", { rows: 2, id: "equation", placeholder: "2 H2 + O2 -> 2 H2O", spellcheck: false });
  text.autocapitalize = "off";
  const verdict = el("div", { className: "verdict" });
  verdict.setAttribute("role", "status");
  const arrows = el("div", { className: "arrows" });
  const parts = el("div", { className: "parts" });
  const masses = el("details", { className: "card" }, el("summary", {}, "Molar masses"), el("div", {}));

  /** Put something at the cursor, in a way that the browser can undo. */
  function type(what: string, wrap?: [string, string]): void {
    text.focus();
    const chosen = text.value.slice(text.selectionStart, text.selectionEnd);
    const put = wrap ? `${wrap[0]}${chosen}${wrap[1]}` : what;
    const at = text.selectionStart;
    if (!document.execCommand("insertText", false, put)) {
      text.setRangeText(put, text.selectionStart, text.selectionEnd, "end");
      text.dispatchEvent(new Event("input", { bubbles: true }));
    }
    if (wrap && !chosen) text.setSelectionRange(at + wrap[0].length, at + wrap[0].length);
  }
  /** Change the whole text, keeping the way back. */
  function rewrite(now: string): void {
    const had = document.activeElement as HTMLElement | null;
    text.focus();
    text.select();
    if (!document.execCommand("insertText", false, now)) {
      text.value = now;
      text.dispatchEvent(new Event("input", { bubbles: true }));
    }
    if (had && had !== text && had.isConnected) had.focus();
  }
  /** Space where the text before the cursor has none. */
  const spaced = (sign: string) => `${/(^|\s)$/.test(text.value.slice(0, text.selectionStart)) ? "" : " "}${sign} `;
  const insert = (look: string, label: string, click: () => void) => {
    const b = el("button", { type: "button", textContent: look, title: label });
    b.setAttribute("aria-label", label);
    // the text keeps its cursor
    b.onmousedown = (e) => e.preventDefault();
    b.onclick = click;
    return b;
  };
  const group = (label: string, ...list: HTMLElement[]) => {
    const g = el("div", { className: "group" }, ...list);
    g.setAttribute("role", "group");
    g.setAttribute("aria-label", label);
    return g;
  };
  const more = choice(
    [["", "More\u2026"], ..."\u03b1 \u03b2 \u03b3 \u03b4 \u03b5 \u03b7 \u03b8 \u03bb \u03bc \u03bd \u03c0 \u03c3 \u03c4 \u03c6 \u03c9 \u03a9 \u03a6 \u00bd \u00d7 \u2261 \u2032 \u2021 \u2265 \u2264".split(" ").map((c): [string, string] => [c, c])],
    "",
    "Other signs",
    (v) => {
      more.value = "";
      if (v) type(v);
    },
  );
  const down = insert("x", "Subscript", () => type("", ["_{", "}"]));
  down.append(el("sub", {}, "2"));
  const up = insert("x", "Superscript, as for a charge", () => type("", ["^{", "}"]));
  up.append(el("sup", {}, "2+"));
  const inserts = el(
    "div",
    { className: "inserts" },
    group("Arrows", insert("\u2192", "Reaction arrow (type ->)", () => type(spaced("->"))), insert("\u21cc", "Equilibrium (type <=>)", () => type(spaced("<=>"))), insert("\u2194", "Resonance (type <->)", () => type(spaced("<->"))), insert("\u21d2", "Retrosynthesis (type =>)", () => type(spaced("=>")))),
    group("Scripts", down, up),
    group("States", ...["(s)", "(l)", "(g)", "(aq)"].map((s) => insert(s, { "(s)": "Solid", "(l)": "Liquid", "(g)": "Gas", "(aq)": "In water" }[s]!, () => type(s)))),
    group("Signs", insert("\u00b7", "Dot, as in a hydrate", () => type("\u00b7")), insert("\u2022", "Radical", () => type("^\u2022")), insert("\u0394", "Delta, for heat or a change", () => type("\u0394")), insert("h\u03bd", "Light (type hv)", () => type("h\u03bd")), insert("\u00b0C", "Degrees Celsius", () => type("\u00b0C")), insert("\u2191", "Gas that leaves", () => type(" \u2191")), insert("\u2193", "Solid that settles", () => type(" \u2193")), more),
    group("Structures", insert("Structure\u2026", "Put a drawn structure at the cursor", () => void insertStructure())),
  );

  const how = el("details", { className: "card how" }, el("summary", {}, "How to type it"));
  const examples = el("table", {});
  for (const [t, what] of EXAMPLES) {
    const use = el("button", { type: "button", className: "quiet", title: "Try it", onclick: () => tryOut(t) }, el("code", {}, t));
    examples.append(el("tr", {}, el("td", {}, use), el("td", {}, what)));
  }
  how.append(
    el("div", { className: "inside" }, el("div", { className: "scroll" }, examples), el("p", { className: "small" }, "Start a new line for another equation; lines with one arrow each are lined up by it. A semicolon sets text apart, as in ", el("code", {}, "; \u0394H = \u2212572 kJ mol^-1"), ". Quotation marks keep text as it is.")),
  );

  /** An example takes the place of a blank equation, and otherwise becomes a new one. */
  function tryOut(t: string): void {
    if (current?.kind !== "equation" || current.text.trim()) begin();
    rewrite(t);
  }

  const equationView = el("div", { className: "editor" }, preview, el("div", { className: "card write" }, el("label", { htmlFor: "equation" }, "Type the equation"), text, inserts, verdict, arrows, parts), masses, how);

  // an equation copied from elsewhere, with its small characters
  text.onpaste = (e) => {
    const got = spelled(scripted(e.clipboardData?.getData("text/html") ?? "") || (e.clipboardData?.getData("text/plain") ?? "")).trim();
    if (!got || got === e.clipboardData?.getData("text/plain").trim()) return;
    e.preventDefault();
    type(got);
  };
  text.oninput = () => {
    if (current?.kind !== "equation") return;
    current.text = text.value;
    text.rows = Math.max(2, text.value.split("\n").length);
    void recognise();
    changed();
  };

  /** A name that the program knows is drawn without asking. */
  async function recognise(): Promise<void> {
    if (current?.kind !== "equation") return;
    const wanted = named(read(current)).flatMap((n) => (drawn(n) ? [] : (LISTED.get(key(n)) ?? [])));
    if (!wanted.length) return;
    try {
      const ocl = await loadChemistry();
      for (const { name, smiles } of wanted) if (!drawn(name)) items.push({ id: nextId++, kind: "structure", name, under: "", structure: readStructure(ocl, smiles) });
      changed();
    } catch {
      say.textContent = "The drawing tools did not load. Check your connection and try again.";
    }
  }

  function showEquation(p: EquationPiece): void {
    const e = read(p);
    const d = draw(p, e);
    preview.classList.toggle("empty", !d.width);
    if (d.width) {
      preview.innerHTML = bare(picture(d, title(p), false).svg); // drawEquation escapes its text
      preview.querySelector("svg")!.style.width = `min(100%, ${Math.round(d.width * 2.1)}px)`;
    } else preview.textContent = "Your equation appears here.";
    preview.setAttribute("aria-label", d.width ? title(p) : "Empty");
    judge(p, e);
    listArrows(p, e);
    listParts(e);
    const weighed = speciesOf(e).flatMap((s) => {
      const m = s.formula && s.structure !== undefined ? massOfCounts(s.formula) : molarMass(s);
      return m ? [[s.structure ?? s.typed, m] as const] : [];
    });
    const seen = new Map(weighed);
    masses.hidden = !seen.size;
    masses.lastElementChild!.replaceChildren(
      el("div", { className: "scroll" }, el("table", {}, ...[...seen].map(([n, m]) => el("tr", {}, el("td", { innerHTML: named(e).includes(n) ? "" : htmlLine(readEquation(n).lines[0] ?? { parts: [] }) }, ...(named(e).includes(n) ? [n] : [])), el("td", {}, `${m.toFixed(2)} g/mol`))))),
    );
  }

  /** Say whether it is balanced, and offer to do it. */
  function judge(p: EquationPiece, e: Equation, why = ""): void {
    const b = checkBalance(e);
    const out: (Node | string)[] = [];
    const number = (v: number) => String(Number(v.toFixed(3))).replace("-", "\u2212");
    if (b.state === "balanced") out.push(el("p", { className: "good" }, "Balanced"));
    else if (b.state === "off") {
      const fix = el("button", { type: "button", id: "balance" }, "Balance it");
      fix.onclick = () => {
        const done = balance(p.text, known);
        if ("text" in done) rewrite(done.text);
        else judge(p, e, done.why);
      };
      out.push(el("p", { className: "bad" }, `Not balanced: ${b.off.map(({ what, left, right }) => `${what} ${number(left)} on the left, ${number(right)} on the right`).join("; ")}.`), fix);
    } else if (b.state === "open") out.push(el("p", { className: "small" }, `The balance can\u2019t be checked. ${b.why}`));
    if (why) out.push(el("p", { className: "small" }, why));
    for (const n of e.notes) out.push(el("p", { className: "small" }, n));
    verdict.replaceChildren(...out);
  }

  const arrowsOf = (e: Equation): Arrow[] => e.lines.flatMap((l) => l.parts).filter((q) => q.kind === "arrow");

  /** The box that is being typed in. A space at its end isn't part of the equation yet, but has to stay. */
  let typing: HTMLInputElement | null = null;
  /** A row for each arrow. The boxes stay while there are as many arrows, so that nobody is interrupted. */
  function listArrows(p: EquationPiece, e: Equation): void {
    const all = arrowsOf(e);
    if (arrows.children.length !== all.length)
      arrows.replaceChildren(
        ...all.map((_, i) => {
          const change = (c: Parameters<typeof withArrow>[2]) => current?.kind === "equation" && rewrite(withArrow(current.text, arrowsOf(read(current))[i], c));
          const many = all.length > 1 ? ` of arrow ${i + 1}` : "";
          const kind = choice(ARROW_NAMES, "right", `Kind${many}`, (v) => change({ type: v as ArrowType }));
          const [over, under] = (["over", "under"] as const).map((where) => {
            const box = el("input", { type: "text", spellcheck: false, placeholder: where === "over" ? "Reagents" : "Solvent, temperature, time" });
            box.oninput = () => {
              const from = box.selectionStart;
              typing = box;
              change({ [where]: box.value });
              typing = null;
              box.setSelectionRange(from, from);
            };
            return box;
          });
          return el("div", { className: "arrow" }, el("label", {}, all.length > 1 ? `Arrow ${i + 1}` : "Arrow", kind), el("label", {}, "Text over it", over), el("label", {}, "Text under it", under));
        }),
      );
    all.forEach((a, i) => {
      const [kind, over, under] = arrows.children[i].querySelectorAll<HTMLSelectElement | HTMLInputElement>("select, input");
      kind.value = a.type;
      if (over !== typing && document.activeElement !== over) over.value = a.typed.over;
      if (under !== typing && document.activeElement !== under) under.value = a.typed.under;
    });
    arrows.hidden = !all.length || !p.text.trim();
  }

  /** A row for each structure that the equation names. */
  let listed: string | null = null;
  function listParts(e: Equation): void {
    const names = named(e);
    const now = names.map((n) => `${n}|${drawn(n)?.id ?? ""}`).join("\n");
    if (now === listed) return;
    listed = now;
    parts.replaceChildren(
      ...names.map((n) => {
        const s = drawn(n);
        if (!s) return el("div", { className: "part" }, el("b", {}, n), el("span", { className: "small" }, "isn\u2019t drawn yet"), el("button", { type: "button", textContent: "Draw it", onclick: () => void drawNamed(n) }));
        const under = el("input", { type: "text", value: s.under, placeholder: "Such as 1, or 2a, 85%" });
        under.oninput = () => {
          s.under = under.value;
          changed();
        };
        return el("div", { className: "part" }, el("b", {}, s.name), el("label", {}, "Text under it", under), el("button", { type: "button", textContent: "Edit", onclick: () => void editNamed(s) }));
      }),
    );
  }

  async function drawNamed(name: string): Promise<void> {
    const got = await drawIn(dialog, { title: `Draw ${name}`, done: "Use it", name, structure: null });
    if (!got) return;
    const p: StructurePiece = { id: nextId++, kind: "structure", name: free(got.name || name), under: "", structure: got.structure };
    items.push(p);
    renamed(name, p.name);
    changed();
  }
  async function editNamed(p: StructurePiece): Promise<void> {
    const got = await drawIn(dialog, { title: `Edit ${p.name}`, done: "Use it", name: p.name, structure: p.structure });
    if (!got) return;
    p.structure = got.structure;
    rename(p, got.name);
    listed = null;
    changed();
  }
  async function insertStructure(): Promise<void> {
    const at = [text.selectionStart, text.selectionEnd];
    const got = await drawIn(dialog, { title: "Add a structure", done: "Put it in the equation", name: "", structure: null });
    if (!got) return;
    const same = got.name ? drawn(got.name) : undefined;
    const name = same && same.structure.molfile === got.structure.molfile ? same.name : free(got.name);
    if (!same || name !== same.name) items.push({ id: nextId++, kind: "structure", name, under: "", structure: got.structure });
    text.setSelectionRange(at[0], at[1]);
    type(`${/(^|\s|[\d(])$/.test(text.value.slice(0, at[0])) ? "" : " "}{${name}}`);
  }
  /** Equations follow when a structure gets another name. */
  function renamed(from: string, to: string): void {
    if (from === to) return;
    for (const p of items) if (p.kind === "equation") p.text = p.text.replace(/\{([^{}]*)\}/g, (all, n: string) => (key(n) === key(from) ? `{${to}}` : all));
    if (current?.kind === "equation" && text.value !== current.text) text.value = current.text;
  }
  function rename(p: StructurePiece, to: string): void {
    const name = free(to || p.name, p);
    const from = p.name;
    p.name = name;
    if (from) renamed(from, name);
  }

  /* ---------- the structure at hand ---------- */

  const name = el("input", { type: "text", spellcheck: false });
  const under = el("input", { type: "text", placeholder: "Such as 1, or 2a, 85%", spellcheck: false });
  let form: DrawingForm | null = null;
  const formPlace = el("div", {});
  const structureView = el(
    "div",
    { className: "editor card" },
    formPlace,
    el("div", { className: "row names" }, el("label", {}, "Name", name), el("label", {}, "Text under it", under)),
    el("p", { className: "small" }, "In an equation, write the name in curly brackets to put the structure there. A number at the start of the text under it is set in bold."),
  );
  name.onchange = () => {
    if (current?.kind !== "structure") return;
    rename(current, name.value);
    name.value = current.name;
    changed();
  };
  under.oninput = () => {
    if (current?.kind !== "structure") return;
    current.under = under.value;
    changed();
  };
  function structureForm(): DrawingForm {
    if (form) return form;
    form = createDrawing({
      changed(s) {
        if (current?.kind !== "structure" || current.structure.molfile === s.molfile) return;
        current.structure = s;
        changed();
      },
      named(n, always) {
        if (current?.kind !== "structure" || (!always && !/^\d*$/.test(current.name))) return;
        rename(current, n);
        name.value = current.name;
        changed();
      },
    });
    formPlace.append(form.root);
    return form;
  }

  /* ---------- the list ---------- */

  function begin(structure = false): void {
    const empty = items.find((p) => p.kind === (structure ? "structure" : "equation") && blank(p));
    let p = empty;
    if (!p) {
      p = structure ? { id: nextId++, kind: "structure", name: free(""), under: "", structure: { atoms: [], bonds: [], rings: [], charge: 0, molfile: "" } } : { id: nextId++, kind: "equation", text: "", numbered: false };
      items.push(p);
    }
    select(p);
    if (structure) structureForm().focus();
    else text.focus();
  }

  function select(p: Item | null): void {
    // blank pieces don't pile up
    items = items.filter((o) => o === p || !blank(o));
    current = p;
    listed = null;
    say.textContent = "";
    if (p?.kind === "equation") {
      text.value = p.text;
      text.rows = Math.max(2, p.text.split("\n").length);
      arrows.replaceChildren();
      how.open = !real().length;
      stage.replaceChildren(equationView);
      void recognise();
    } else if (p) {
      name.value = p.name;
      under.value = p.under;
      stage.replaceChildren(structureView);
      structureForm().set(p.structure.atoms.length ? p.structure : null);
    } else stage.replaceChildren();
    render();
  }

  function take(p: Item): void {
    const at = items.indexOf(p);
    items = items.filter((o) => o !== p);
    if (p === current) select(items[Math.min(at, items.length - 1)] ?? null);
    if (!current) begin();
    changed();
    if (!blank(p))
      host.offer(`${p.kind === "structure" ? p.name : "The equation"} was removed.`, "Bring it back", () => {
        if (p.kind === "structure") p.name = free(p.name);
        items.splice(at, 0, p);
        select(p);
        changed();
      });
  }

  function row(p: Item): HTMLElement {
    const d = blank(p) ? null : draw(p);
    const thumb = el("span", { className: "thumb" });
    if (d?.width) {
      thumb.innerHTML = bare(picture(d, "", false).svg); // its text is escaped
      // a short equation isn't blown up
      thumb.querySelector("svg")!.style.width = `${Math.round(d.width * 1.4)}px`;
    }
    const pick = el("button", { type: "button", className: "piece", onclick: () => select(p) }, thumb, el("span", {}, blank(p) ? (p.kind === "equation" ? "New equation" : "New structure") : p.kind === "structure" ? p.name : ""));
    pick.setAttribute("aria-pressed", String(p === current));
    pick.setAttribute("aria-label", title(p));
    const at = items.indexOf(p);
    const step = (by: number, look: string, label: string) => {
      const b = el("button", { type: "button", className: "quiet", disabled: !items[at + by], onclick: () => {
        [items[at], items[at + by]] = [items[at + by], items[at]];
        changed();
      } }, look);
      b.setAttribute("aria-label", label);
      return b;
    };
    const remove = el("button", { type: "button", className: "remove", onclick: () => take(p) }, "\u00d7");
    remove.setAttribute("aria-label", `Remove ${title(p)}`);
    return el("li", {}, pick, el("div", { className: "steps" }, remove, ...(p === current && items.length > 1 ? [step(-1, "\u2191", "Move it up"), step(1, "\u2193", "Move it down")] : [])));
  }

  function render(): void {
    // the buttons must stay under the pointer while a text box loses the focus
    list.replaceChildren(...items.map(row));
    const equation = current?.kind === "equation";
    for (const e of [numberLabel, asText, asLatex, widthLabel]) e.hidden = !equation;
    for (const e of [saveMol, asSmiles, toFigure]) e.hidden = equation;
    toFigure.hidden ||= !host.figure();
    if (current?.kind === "equation") {
      numbered.checked = current.numbered;
      showEquation(current);
    }
  }

  function changed(): void {
    render();
    host.changed();
  }

  return {
    /** The page comes to the front. */
    show(): void {
      if (!current) select(items[0] ?? null);
      if (!current) begin();
      else render();
    },
    count: () => real().length,
    problems,
    saveWork: () => saveWork.click(),
    save: (): Pieces | undefined => (real().length ? pack(real()) : undefined),
    /** Take over what a file holds, in place of what is there or beside it. */
    async load(p: Pieces | undefined, beside = false): Promise<void> {
      if (!beside) [items, current] = [[], null];
      if (!p) return void (beside || stage.replaceChildren());
      const ocl = p.pieces.some((q) => q.kind === "structure") ? await loadChemistry() : null;
      const added: Item[] = [];
      const names = new Map<string, string>();
      for (const q of p.pieces) {
        if (q.kind === "equation") {
          added.push({ id: nextId++, kind: "equation", text: q.text, numbered: q.numbered });
          continue;
        }
        const structure = readStructure(ocl!, q.molfile);
        const same = drawn(q.name);
        // the same structure in two pictures is one structure
        if (same && same.structure.molfile === structure.molfile) continue;
        const own = free(q.name);
        if (q.name && own !== q.name) names.set(key(q.name), own);
        const piece: StructurePiece = { id: nextId++, kind: "structure", name: own, under: q.under, structure };
        items.push(piece);
        added.push(piece);
      }
      items = items.filter((q) => !added.includes(q));
      for (const q of added) if (q.kind === "equation") q.text = q.text.replace(/\{([^{}]*)\}/g, (all, n: string) => (names.has(key(n)) ? `{${names.get(key(n))}}` : all));
      items.push(...added);
      if (!beside) {
        [letterPt, most] = [p.letterPt, p.most];
        letters.value = String(letterPt);
        width.value = ["8.3", "17.1", "0"].includes(String(most)) ? String(most) : "17.1";
        most = Number(width.value);
      }
      select(added[0] ?? items[0] ?? null);
    },
    /** Structures from a file or from elsewhere on the page. */
    async addText(source: string, called: string): Promise<void> {
      const structure = readStructure(await loadChemistry(), source);
      const p: StructurePiece = { id: nextId++, kind: "structure", name: free(called), under: "", structure };
      items.push(p);
      select(p);
      changed();
    },
    async addDrawing(d: ChemDraw, file: string): Promise<string[] | null> {
      const ocl = await loadChemistry();
      const all = d.molecules.map((m) => ({ ...m, structure: readStructure(ocl, m.molfile) }));
      const some = all.length === 1 ? [0] : await chooseMolecules(file, all, false);
      if (!some.length) return null;
      let first: Item | null = null;
      for (const i of some) {
        const p: StructurePiece = { id: nextId++, kind: "structure", name: free(all[i].name || (all.length === 1 ? file.replace(/\.[^.]+$/, "") : "")), under: "", structure: all[i].structure };
        items.push(p);
        first ??= p;
      }
      select(first);
      changed();
      return d.warnings;
    },
  };
}
