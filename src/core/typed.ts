/** Numbers as people type them and as this page writes them, in the plain form that a box for numbers takes. */

/** A number with a comma, a point or spaces in it, without what only parts its thousands. */
function plainDigits(s: string, decimalComma: boolean): string | undefined {
  const t = s.replace(/(?<=\d)[ '](?=\d{3}(?!\d))/g, "");
  if (/[ ']/.test(t)) return undefined;
  const marks = [...t.replace(/\d/g, "")];
  const last = marks.at(-1);
  // with both, the last one stands before the decimals
  if (new Set(marks).size > 1) return marks.indexOf(last!) === marks.length - 1 ? t.replaceAll(marks[0], "").replace(",", ".") : undefined;
  if (marks.length > 1) return /^\d{1,3}(?:[.,]\d{3})+$/.test(t) ? t.replaceAll(last!, "") : undefined;
  // "10,000" can be read in two ways, so it goes by how this computer writes numbers
  return !decimalComma && /^[1-9]\d{0,2},\d{3}$/.test(t) ? t.replace(",", "") : t.replace(",", ".");
}

/**
 * "1,5", "\u22125.2", "2.3 \u00d7 10\u2075", "1 000", "23.4 \u00b1 0.5" or "547.9 nm" as "1.5", "-5.2", "2.3e5", "1000", "23.4" and
 * "547.9". Nothing for a text that isn't one number.
 */
export function plainNumber(text: string, decimalComma = false): string | undefined {
  const flat = text.replace(/[\u207a\u207b\u2070\u00b9\u00b2\u00b3\u2074-\u2079]+/g, "^$&").normalize("NFKC").replace(/[\u2010-\u2015\u2212]/g, "-").replace(/\s+/g, " ").trim();
  const m = /^([-+]?) ?((?:\d(?:[\d.,' ]*\d)?)|[.,]\d+)(?: ?(?:[x\u00d7\u00b7*] ?10 ?\^? ?|e)([-+]?\d+))?(?: ?(?:\u00b1|\(|%|(?!to\b|and\b|or\b)[a-z\u00b0\u03a9\u03bc]).*)?$/i.exec(flat);
  const digits = m && plainDigits(m[2], decimalComma);
  return digits ? `${m[1] === "-" ? "-" : ""}${digits}${m[3] ? `e${Number(m[3])}` : ""}` : undefined;
}
