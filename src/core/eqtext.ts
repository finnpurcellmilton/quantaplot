import type { ArrowType, Bit, Equation, Line, Part, Species, Word } from "./equation";

/** An equation in the forms that other programs read: Word's own equations, HTML, plain text and LaTeX. */

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/** Neither Word nor running text has an equilibrium sign with unequal halves. */
const SIGN: Record<ArrowType, string> = { right: "\u2192", left: "\u2190", both: "\u21cc", forward: "\u21cc", back: "\u21cc", resonance: "\u2194", retro: "\u21d2", no: "\u219b", dashed: "\u21e2", equals: "=" };

/* ---------- Word's own equations ---------- */

/** `file` is the form inside a .docx, and `page` the one that Word puts into HTML on the clipboard. */
export type Form = "file" | "page";

/** Marked as ordinary text and without a font, so that it takes the font of the paragraph it stands in. */
function run(text: string, form: Form, italic = false): string {
  if (!text) return "";
  const ordinary = "<m:rPr><m:nor/></m:rPr>";
  if (form === "file") return `<m:r>${ordinary}${italic ? "<w:rPr><w:i/></w:rPr>" : ""}<m:t xml:space="preserve">${esc(text)}</m:t></m:r>`;
  const t = esc(text).replace(/ /g, "&nbsp;");
  return `<m:r>${ordinary}${italic ? `<i style='mso-bidi-font-style:normal'>${t}</i>` : t}</m:r>`;
}

function wordOf(w: Word, form: Form): string {
  let out = "";
  /** The last letter or bracket, which the next script hangs on. Without one, Word would show an empty box. */
  let base = "";
  for (let i = 0; i < w.bits.length; i++) {
    const b = w.bits[i];
    if (!b.script) {
      const all = [...b.text];
      out += base + run(all.slice(0, -1).join(""), form, b.italic);
      base = run(all.at(-1) ?? "", form, b.italic);
      continue;
    }
    // scripts of a kind that follow each other stand on one line, as in 2+*
    let inner = run(b.text, form, b.italic);
    while (w.bits[i + 1]?.script === b.script) inner += run(w.bits[++i].text, form, w.bits[i].italic);
    const [tag, part] = b.script === "sub" ? ["sSub", "sub"] : ["sSup", "sup"];
    base = `<m:${tag}><m:e>${base || run("\u200b", form)}</m:e><m:${part}>${inner}</m:${part}></m:${tag}>`;
  }
  out += base;
  if (!w.pre) return out;
  // these go before the first letter only, because Word sets them as high as all that they belong to
  const [first, ...rest] = w.bits;
  const [letter, more] = [first && !first.script ? [...first.text][0] : "", first && !first.script ? [...first.text].slice(1).join("") : ""];
  const after = letter ? wordOf({ bits: [...(more ? [{ ...first, text: more }] : []), ...rest] }, form) : out;
  // a script right after a single letter belongs to that letter
  const single = letter && !more && rest[0]?.script ? wordOf({ bits: [first, rest[0]] }, form) : run(letter || "\u200b", form, first?.italic);
  return `<m:sPre><m:sub>${run(w.pre.sub || "\u200b", form)}</m:sub><m:sup>${run(w.pre.sup || "\u200b", form)}</m:sup><m:e>${single}</m:e></m:sPre>${letter && !more && rest[0]?.script ? wordOf({ bits: rest.slice(1) }, form) : after}`;
}

const wordsOf = (list: Word[], form: Form) => list.map((w) => wordOf(w, form)).join(run(" ", form));

/** The arrows that Word can draw longer to suit their text. */
const STRETCH = new Set<ArrowType>(["right", "left", "resonance", "retro"]);

function arrowOf(p: Part & { kind: "arrow" }, form: Form): string {
  const gap = run("\u2002", form);
  const long = STRETCH.has(p.type);
  const pad = long ? run("\u2003", form) : "";
  const [over, under] = [p.over, p.under].map((w) => (w.length ? wordsOf(w, form) : ""));
  if (!long && !over && !under) return gap + run(SIGN[p.type], form) + gap;
  // the text is the main part and the arrow the mark under or over it, set so that the arrow lies on the line
  const inside = over || under ? `${pad}${over || under}${pad}` : run("\u2003\u2003\u2003\u2003", form);
  const place = over || !under ? '<m:vertJc m:val="bot"/>' : '<m:pos m:val="top"/>';
  const sign = `<m:groupChr><m:groupChrPr><m:chr m:val="${SIGN[p.type]}"/>${place}</m:groupChrPr><m:e>${inside}</m:e></m:groupChr>`;
  return `${gap}${over && under ? `<m:limLow><m:e>${sign}</m:e><m:lim>${under}</m:lim></m:limLow>` : sign}${gap}`;
}

/** The content of one equation, without the element around it. */
export function omml(line: Line, form: Form): string {
  return line.parts
    .map((p) => {
      if (p.kind === "plus") return run(" + ", form);
      if (p.kind === "arrow") return arrowOf(p, form);
      if (p.kind === "aside") return run("\u2003\u2003", form) + wordsOf(p.words, form);
      return run(p.coefficient ? `${p.coefficient}\u2009` : "", form) + wordsOf(p.words, form) + run(p.state + (p.mark ?? ""), form);
    })
    .join("");
}

/* ---------- running text ---------- */

const SUBS = "\u2080\u2081\u2082\u2083\u2084\u2085\u2086\u2087\u2088\u2089";
const SUPERS = "\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079";
const LETTERS: Record<"sub" | "super", Record<string, string>> = {
  sub: { "+": "\u208a", "\u2212": "\u208b", x: "\u2093", n: "\u2099" },
  super: { "+": "\u207a", "\u2212": "\u207b", n: "\u207f", "\u2022": "\u2022", "*": "*" },
};

/** Small characters where there are any, and otherwise ^ and _. */
function flat({ text, script }: Bit): string {
  if (!script) return text;
  const small = [...text].map((c) => (/\d/.test(c) ? (script === "sub" ? SUBS : SUPERS)[Number(c)] : LETTERS[script][c]));
  return small.every(Boolean) ? small.join("") : `${script === "sub" ? "_" : "^"}${text}`;
}
const tagged = ({ text, script, italic }: Bit): string => {
  const t = italic ? `<i>${esc(text)}</i>` : esc(text);
  return script ? `<${script === "sub" ? "sub" : "sup"}>${t}</${script === "sub" ? "sub" : "sup"}>` : t;
};

function written(line: Line, bit: (b: Bit) => string, structure: (name: string) => string): string {
  const words = (list: Word[]) => list.map((w) => (w.pre ? bit({ text: w.pre.sup, script: "super" }) + (w.pre.sub ? bit({ text: w.pre.sub, script: "sub" }) : "") : "") + w.bits.map(bit).join("")).join(" ");
  const plain = (text: string) => bit({ text });
  return line.parts
    .map((p) => {
      if (p.kind === "plus") return " + ";
      if (p.kind === "aside") return `\u2003${words(p.words)}`;
      if (p.kind === "arrow") {
        // nothing can stand over an arrow in running text
        const said = [p.over, p.under].filter((w) => w.length).map(words).join("; ");
        return said ? ` \u2014(${said})${plain(SIGN[p.type])} ` : ` ${plain(SIGN[p.type])} `;
      }
      return `${plain(p.coefficient)}${p.coefficient ? "\u00a0" : ""}${p.structure !== undefined ? structure(p.structure) : words(p.words)}${p.state}${p.mark ?? ""}`;
    })
    .join("")
    .trim();
}

export const plainEquation = (e: Equation): string => e.lines.map((l) => written(l, flat, (n) => n)).join("\n");
/** One line as HTML, for text programs that have no equations. */
export const htmlLine = (l: Line): string => written(l, tagged, esc);

/* ---------- LaTeX ---------- */

/** Signs that mean something else to LaTeX or mhchem, or nothing at all. Between dollar signs they are safe in formulas, words and text. */
const TEX: Record<string, string> = { "\u2212": "-", "\u2013": "-", "\u2014": "-", "\u00b7": ".", "\u00bd": "1/2", "\u00bc": "1/4", "\u00be": "3/4", $: "\\$" };
const MATH: Record<string, string> = {
  "@": "@", ":": "{:}", ";": "{;}", "!": "{!}", "?": "{?}", '"': "''", "'": "'", "\u2019": "'", "\u2032": "'", "\u2033": "''", "`": "`", "|": "|", "<": "<", ">": ">", "*": "{*}", "%": "\\%", "&": "\\&", "#": "\\#", _: "\\_", "{": "\\{", "}": "\\}", "~": "\\sim", "\\": "\\backslash", "^": "\\wedge",
  "\u00b0": "^\\circ", "\u2022": "\\bullet", "\u00d7": "\\times", "\u00b1": "\\pm", "\u2265": "\\geq", "\u2264": "\\leq", "\u2248": "\\approx", "\u2020": "\\dagger", "\u2021": "\\ddagger", "\u2026": "\\ldots", "\u2192": "\\to", "\u2261": "\\equiv", "\u221e": "\\infty", "\u221a": "\\surd", "\u00c5": "\\mathring{\\mathrm{A}}", "\u212b": "\\mathring{\\mathrm{A}}", "\u00b5": "\\mu",
};
for (const [c, as] of Object.entries(MATH)) TEX[c] = `$${as}$`;
const GREEK = "\u03b1 alpha \u03b2 beta \u03b3 gamma \u03b4 delta \u03b5 varepsilon \u03b6 zeta \u03b7 eta \u03b8 theta \u03ba kappa \u03bb lambda \u03bc mu \u03bd nu \u03be xi \u03c0 pi \u03c1 rho \u03c3 sigma \u03c4 tau \u03c6 phi \u03c7 chi \u03c8 psi \u03c9 omega \u0393 Gamma \u0394 Delta \u0398 Theta \u039b Lambda \u03a3 Sigma \u03a6 Phi \u03a8 Psi \u03a9 Omega".split(" ");
for (let i = 0; i < GREEK.length; i += 2) TEX[GREEK[i]] = `$\\${GREEK[i + 1]}$`;
// a letter with an accent is only text
const sign = (c: string) => TEX[c] ?? (c > "\u007f" ? `$\\text{${c}}$` : c);
const tex = (s: string) => [...s].map(sign).join("").replace(/\$\$/g, " ");

/** With a letter in italics that isn't a small one, as in k1 and \u0394H. */
const isQuantity = (w: Word) => w.bits.some((b) => b.italic && !b.script);

/** A quantity as LaTeX sets it, with the words in it upright. */
function inMath(w: Word): string {
  const bare = (c: string) => sign(c).replace(/^\$(.*)\$$/, "$1 ");
  const bit = (b: Bit) => {
    const text = b.italic ? b.text : [...b.text.matchAll(/[A-Za-z]+|[^A-Za-z]/g)].map(([t]) => (/^[A-Za-z]/.test(t) ? `\\mathrm{${t}}` : bare(t))).join("");
    return b.script ? `${b.script === "sub" ? "_" : "^"}{${text.trim()}}` : text;
  };
  return `$${w.bits.map(bit).join("").trim()}$`;
}

/** One word in ordinary text, outside of mhchem. */
function inText(w: Word): string {
  if (isQuantity(w)) return inMath(w);
  const bit = (b: Bit) => (b.script ? `$${b.script === "sub" ? "_" : "^"}{${b.text.replace(/\u2212/g, "-")}}$` : tex(b.text).replace(/(?<![\w$])-/g, "$-$"));
  return w.bits.map(bit).join("").replace(/\$\$/g, " ");
}

/** One word for mhchem. Text that isn't a formula goes in braces, which keep it as it is. */
function texWord(w: Word, formula: boolean): string {
  const pre = w.pre ? `${w.pre.sup ? `^{${tex(w.pre.sup)}}` : ""}${w.pre.sub ? `_{${tex(w.pre.sub)}}` : ""}` : "";
  if (w.bits.length === 1 && w.bits[0].text === "h\u03bd") return "$h\\nu$";
  if (isQuantity(w)) return inMath(w);
  if (!formula && w.bits.every((b) => !b.script)) return `${pre}{${tex(w.bits.map((b) => b.text).join(""))}}`;
  let out = pre;
  for (let i = 0; i < w.bits.length; i++) {
    const { script, italic } = w.bits[i];
    // a triple bond is a # there
    let text = italic ? `$${w.bits[i].text}$` : w.bits[i].text.split("\u2261").map(tex).join("#");
    if (!script) {
      out += text;
      continue;
    }
    // two scripts of a kind in a row, such as 2+ and a star, would be an error in LaTeX
    while (w.bits[i + 1]?.script === script) {
      i++;
      text += w.bits[i].italic ? `$${w.bits[i].text}$` : tex(w.bits[i].text);
    }
    out += `${script === "sub" ? "_" : "^"}{${text}}`;
  }
  return out;
}

/** Arrows that mhchem lacks. They need the package amssymb. */
const OUTSIDE: Partial<Record<ArrowType, string>> = { retro: "\\Longrightarrow", no: "\\nrightarrow", dashed: "\\dashrightarrow" };
const INSIDE: Partial<Record<ArrowType, string>> = { right: "->", left: "<-", both: "<=>", forward: "<=>>", back: "<<=>", resonance: "<->", equals: "=" };

/** Square brackets of a complex, kept from ending the text of an arrow. */
function bracketed(s: string): string {
  let depth = 0;
  return [...s].map((c) => {
    depth += Number(c === "{") - Number(c === "}");
    return !depth && (c === "[" || c === "]") ? `{${c}}` : c;
  }).join("");
}

/** The packages that a document needs for it. */
export const packages = (e: Equation): string[] => ["mhchem", ...(e.lines.some((l) => l.parts.some((p) => p.kind === "arrow" && (p.type === "no" || p.type === "dashed"))) ? ["amssymb"] : [])];

/** For \ce{} of the package mhchem. One line goes into an equation, and several bring their own surroundings. */
export function latex(e: Equation): string {
  const isFormula = (s: Species) => s.formula !== null || s.words.length === 1;
  const words = (list: Word[]) => list.map((w) => texWord(w, w.bits.some((b) => b.script))).join(" ");
  const lines = e.lines
    .map((l) => {
      let out = "\\ce{";
      for (const p of l.parts) {
        if (p.kind === "plus") out += " + ";
        else if (p.kind === "aside") out += `} \\qquad \\text{${p.words.map(inText).join(" ")}`;
        else if (p.kind === "arrow") {
          const sign = INSIDE[p.type];
          if (sign) out += ` ${sign}${p.over.length || p.under.length ? `[${bracketed(words(p.over))}]` : ""}${p.under.length ? `[${bracketed(words(p.under))}]` : ""} `;
          else {
            const over = p.over.length ? `\\overset{\\ce{${words(p.over)}}}` : "";
            const under = p.under.length ? `\\underset{\\ce{${words(p.under)}}}` : "";
            const arrow = OUTSIDE[p.type]!;
            out += `} ${under ? `${under}{${over ? `${over}{${arrow}}` : arrow}}` : over ? `${over}{${arrow}}` : arrow} \\ce{`;
          }
        } else {
          const body = p.structure !== undefined ? `{${tex(p.structure)}}` : p.words.map((w) => texWord(w, isFormula(p) && /[A-Z]/.test(p.typed))).join(" ");
          out += `${p.coefficient ? `${tex(p.coefficient)} ` : ""}${body}${p.state}${p.mark === "\u2191" ? " ^" : p.mark ? " v" : ""}`;
        }
      }
      return `${out.trimEnd()}}`;
    });
  return lines.length > 1 ? `\\begin{gather*}\n${lines.join(" \\\\\n")}\n\\end{gather*}` : (lines[0] ?? "");
}
