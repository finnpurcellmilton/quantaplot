/* Text and numbers in a drawing. Everything that draws a figure uses these. */

export const INK = "#191919";
export const FONT = "Arial, Helvetica, 'Liberation Sans', sans-serif";

export const esc = (s: string) =>
  // XML forbids most control characters even when escaped, and file names can contain them.
  s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const r2 = (v: number) => String(Math.round(v * 100) / 100);

/** Width of text in Arial, in ems. Close enough to lay out margins without a browser. */
export function textWidth(s: string): number {
  let w = 0;
  let last = 0;
  for (const m of s.matchAll(MARKUP)) {
    w += runs(s.slice(last, m.index)) + SCRIPT * runs(m[2].replace(/-/g, "\u2212"));
    last = m.index + m[0].length;
  }
  return w + runs(s.slice(last));
}

function runs(s: string): number {
  let w = 0;
  for (const c of s) {
    if (c === "\u2026") w += 1;
    else if ("iljI|!.,:;'".includes(c)) w += 0.26;
    else if (" ft()[]/\\-r".includes(c)) w += 0.32;
    else if (c >= "0" && c <= "9") w += 0.556;
    else if ("mMW@%".includes(c)) w += 0.86;
    else if (c >= "A" && c <= "Z") w += 0.69;
    else w += 0.54;
  }
  return w;
}

/** `CuInS_{2}` and `cm^{-1}` as sub- and superscripts. Bare underscores stay, as file names use them. */
const MARKUP = /([_^])\{([^{}]*)\}/g;

/** The largest that sub- and superscripts are, as a share of the letters. */
const SCRIPT = 0.82;
/** Their size. Elsevier asks for 6 pt and Nature for 5, so beside small letters they take a larger share than the usual 0.72. */
const scriptSize = (size: number): number => Math.min(Math.max(size * 0.72, 6), size * SCRIPT);

export const plain = (s: string) => s.replace(MARKUP, "$2");

/** What stays upright in a formula: functions, the numbers e and \u03c0, and the signs for a change and for a sum. */
const UPRIGHT = /^(?:a?(?:sin|cos|tan)h?|coth|exp|ln|log|erfc?|max|min|sign|pH|[e\u03c0\u0393\u0394\u03a3])$/;
/** The letters of a formula, with a mark around each symbol. `r` is "^" for those that are raised. */
const marked = (s: string, r = ""): string => s.split(/(pH|[\u0393\u0394\u03a3]|(?:(?![\u0393\u0394\u03a3])\p{L})+)/u).map((w, i) => (!w ? "" : i % 2 && !UPRIGHT.test(w) ? `${r}~{${w}}` : r ? `${r}{${w}}` : w)).join("");
/**
 * A formula in the text for Word, with the symbols of quantities in italics as IUPAC asks for: `E_{1/2}` becomes `~{E}_{1/2}`,
 * and `v^{b}` becomes `~{v}^~{b}`. What stands below a letter is a label and stays upright. Only `runs` and `rich` know this mark.
 */
export const italics = (formula: string): string => formula.split(/(~\{[^{}]*\}|[_^]~?\{[^{}]*\})/).map((s, i) => (!(i % 2) ? marked(s) : s.startsWith("^{") ? marked(s.slice(2, -1), "^") : s)).join("");
/** A letter that stands for a quantity wherever it is: with an index of letters, before "=", and in p/p\u2080, g\u2082, R\u00b2 and \u03c7\u00b2. */
const SYMBOL = /(?<=(?:^|\P{L})[p\u0394]?)(?:\p{L}(?=_\{(?:[A-Za-z]+(?:\/2)?|0|1\/2)\}|(?:[_^]\{[^{}]*\})? = )|p(?=\/p_)|g(?=_\{[12]\})|[R\u03c7](?=\^\{2\}))/gu;
/** One that ends the name of a quantity, as in "Overlap J", "Spread of ln k", "2\u03b8" and "d". A capital alone can be an element, and stays upright. */
const ENDING = /(?<=(?:^|\P{L})[p\u0394]?)(?:[\u0393\u03b1-\u03c9\u03a6](?=(?:_\{\d\})?$)|[RQCEKTkn](?=_\{\d\}$)|k(?=\^\{0\}$|\[)|(?<=(?:[Oo]verlap|[Ii]ntegral|[Cc]onstant|[Cc]oefficient|of|ln|,) |\u221a)[A-Za-z]$|^[a-zD]$|^g(?= at )|V(?=\/A$)|(?<=V\/)A$)/gu;
/** Words about a value for Word, with the symbols in them in italics. */
export const italicNote = (s: string): string => s.replace(SYMBOL, "~{$&}");
/** The same for the name of the value. */
export const italicName = (name: string): string => italicNote(name).replace(ENDING, "~{$&}");
/** The same without the marks for italics. */
export const upright = (s: string): string => s.replace(/([_^])~(?=\{)|~\{([^{}]*)\}/g, "$1$2");

/** Text for a drawing, with its sub- and superscripts, safe to put into a document. */
export const writing = (s: string, size: number): string => markup(s, size);

export function markup(s: string, size: number): string {
  let out = "";
  let last = 0;
  for (const m of s.matchAll(MARKUP)) {
    const shift = m[1] === "_" ? 0.22 : -0.36;
    const inner = esc(m[2].replace(/-/g, "\u2212"));
    out += esc(s.slice(last, m.index));
    out += `<tspan dy="${r2(shift * size)}" font-size="${r2(scriptSize(size))}">${inner}</tspan>`;
    last = m.index + m[0].length;
    // move the baseline back for what follows
    if (last < s.length) out += `<tspan dy="${r2(-shift * size)}">\u200b</tspan>`;
  }
  return out + esc(s.slice(last));
}

export const number = (v: number, decimals: number) => v.toFixed(decimals).replace("-", "\u2212");

/** A title with a power of ten before its unit, "Current (10^{-6} A)". Null where what stands in brackets isn't a unit, or has a factor already. */
function withPower(title: string, power: number): string | null {
  if (!title.endsWith(")")) return title && `${title} (10^{${power}})`;
  let [at, open] = [title.length, 0];
  do open += { ")": 1, "(": -1 }[title[--at]] ?? 0;
  while (open && at);
  const unit = title.slice(at + 1, -1);
  return title[at - 1] === " " && !/^\d|\u00d7|^(mixed units|offset)(,|$)/.test(unit) ? `${title.slice(0, at)}(10^{${power}} ${unit})` : null;
}

/** The title of an axis whose traces are moved apart. A unit and that share their brackets. */
export const asOffset = (title: string): string => (title.endsWith(")") ? `${title.slice(0, -1)}, offset)` : `${title} (offset)`);

/**
 * The numbers of an axis, and its title. A power of ten that long or tiny ones need is the same for all of them. It stands in
 * the title, or, where somebody `typed` that, in each number.
 */
export function axisText(values: readonly number[], t: { decimals: number; step: number }, title: string, typed = false): { text: string[]; title: string } {
  const most = Math.max(0, ...values.map(Math.abs));
  if (most < 1e5 && (t.step >= 1e-4 || most >= 0.1 || !most)) return { text: values.map((v) => number(v, v === 0 ? 0 : t.decimals)), title };
  const power = Math.floor(Math.log10(most) + 1e-9);
  const named = typed ? null : withPower(title, power);
  let places = 0;
  for (let s = t.step / 10 ** power; places < 9 && Math.abs(s - Math.round(s)) > 1e-6 * s; s *= 10) places++;
  return { text: values.map((v) => (v === 0 ? "0" : `${number(v / 10 ** power, places)}${named ? "" : `\u00d710^{${power}}`}`)), title: named || title };
}

/** The numbers of a logarithmic axis, all written in the same way: as powers of ten if they are `long`. */
export function logTexts(list: number[], long: boolean): string[] {
  return list.map((v) => {
    if (!long) return String(Number(v.toPrecision(3)));
    const power = Math.floor(Math.log10(v) + 1e-9);
    const by = Number((v / 10 ** power).toPrecision(3));
    return `${by === 1 ? "" : `${by}\u00d7`}10^{${number(power, 0)}}`;
  });
}

export function tickText(v: number, decimals: number, step: number): string {
  if (v !== 0 && (Math.abs(v) >= 1e5 || step < 1e-4)) {
    const e = Math.floor(Math.log10(Math.abs(v)) + 1e-9);
    const m = Number((v / 10 ** e).toPrecision(3));
    return `${m === 1 ? "" : `${String(m).replace("-", "\u2212")}\u00d7`}10^{${e}}`;
  }
  return number(v, v === 0 ? 0 : decimals);
}
