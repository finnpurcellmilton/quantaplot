/** What to say of files that can't be read, or only in part: what is the matter, and what to do. */

import { ReadError } from "../core/types";

const EXPORT = "If it holds a measurement, export that as text or CSV from the program that wrote it, and open that.";
const COPY = "Look for another copy, or for an older version of it in your cloud storage.";

/** Files that only their own program opens, by their names. */
const ELSEWHERE: [RegExp, string][] = [
  [/^~\$/, "This is the small file that Office keeps beside a document while it is open. Open the document itself."],
  [/\.xlsb$/i, "Binary workbooks can\u2019t be opened. In Excel, save it as an Excel workbook (.xlsx) and open that."],
  [/\.ods$/i, "Workbooks of LibreOffice can\u2019t be opened. In LibreOffice, save it as an Excel workbook (.xlsx) and open that."],
  [/\.numbers$/i, "Documents of Numbers can\u2019t be opened. In Numbers, export it to Excel and open that."],
  [/\.gsheet$/i, "This is only a link to a Google Sheet. Open the sheet in the browser, download it as an Excel workbook (.xlsx) and open that."],
  [/\.fs$/i, "Files of Edinburgh Instruments (.fs) can\u2019t be opened. In the program of the instrument, export the spectrum as text or CSV and open that."],
  [/\.emd$/i, "Files of Velox (.emd) can\u2019t be opened. In Velox, export the picture as TIFF and open that."],
  [/\.mnova$/i, "Documents of MestReNova can\u2019t be opened. Open the folder or file that came from the spectrometer. Or, in MestReNova, save the spectrum as JCAMP-DX (.jdx) and open that."],
  [/\.(esp|spectrus)$/i, "Documents of ACD/Labs can\u2019t be opened. Open the folder or file that came from the spectrometer. Or, in ACD/Labs, export the spectrum as JCAMP-DX (.jdx) and open that."],
  [/\.(gz|bz2|7z|rar|tar|tgz)$/i, "This is an archive. Unpack it, and open what is in it."],
];

/** Text that Excel opens as a workbook, or that came in the place of a file. `top` is how it begins. */
function noTable(name: string, top: string): string | undefined {
  if (/\.xls[xm]?$/i.test(name)) return "This isn\u2019t a workbook inside, but text that Excel can open. Open it in Excel, save it there as an Excel workbook (.xlsx) and open that.";
  return /^\s*<(!doctype html|html|head)\b/i.test(top) ? "This is a web page, and not the file itself. That happens when a site asks to sign in first. Sign in there, and download the file again." : undefined;
}

/**
 * What went wrong with a file, in plain words. Those of the program that couldn't read it follow in brackets. `text` is
 * how the file begins, if it is text, and `lost` says what is missing from it.
 */
export function refusal(e: unknown, name: string, text?: string, lost?: string): ReadError {
  const said = e instanceof ReadError ? e.message : undefined;
  const known = ELSEWHERE.find(([re]) => re.test(name))?.[1] ?? (text === undefined || (said && !said.startsWith("No columns of numbers")) ? undefined : noTable(name, text));
  if (known) return new ReadError(known, { cause: e });
  const why = reason(e);
  if (!lost) return why;
  // zeros explain damage, and why a text holds nothing. Any other reason comes first, as whole files can end in zeros too
  return new ReadError(text !== undefined || /damaged|cut short|too early|is empty/.test(why.message) ? lost : `${why.message} ${lost}`, { cause: e });
}

function reason(e: unknown): ReadError {
  if (e instanceof ReadError) return /(damaged|cut short|too early)[^.]*\.$/.test(e.message) ? new ReadError(`${e.message} ${COPY}`) : e;
  const { code, message = "" } = e as { code?: string; message?: string };
  const say = (what: string, words = ` (${message.replace(/(corrupt file|unsupported feature): /g, "").slice(0, 200)})`) => new ReadError(what + words, { cause: e });
  if (code === "not_loaded") return new ReadError("The reader for this kind of file did not load. Check your connection and try again.");
  if (code === "unknown_format") return say(`Quantaplot doesn\u2019t know this kind of file. ${EXPORT}`, "");
  if (code === "unsupported_feature") return say(`This file is written in a way that can\u2019t be read here. ${EXPORT}`);
  if (/truncated|shorter than|too small|past (the )?end|unexpected (source )?e(nd|of)|ends (before|inside)|needs bytes/i.test(message)) return say(`This file ends too early, so its copy may have broken off. ${COPY}`);
  return say(`This file is damaged, or of a kind that isn\u2019t known here. ${COPY} Or export the data as text or CSV from the program that wrote it, and open that.`);
}

/** What to say where a file knows how many readings it has, and fewer are there. */
export const missing = (said: number | undefined, got: number, what = "readings"): string[] => (said && said > got + 1 ? [`The file says that it has ${said} ${what}, and only ${got} could be read. It may have been cut off.`] : []);

/** Gamry says for some tables of its files how many lines they have. */
export function shortTables(b: Uint8Array): string[] {
  const lines = letters(b).split(/\r\n|\n|\r/);
  if (!/^EXPLAIN\s*$/.test(lines[0])) return [];
  return lines.flatMap((l, i) => {
    const said = /^\w+\tTABLE\t(\d+)\s*$/.exec(l)?.[1];
    // two lines of titles come first, and every reading begins with a tab
    const end = said ? lines.findIndex((q, k) => k > i + 2 && !q.startsWith("\t")) : 0;
    return said ? missing(Number(said), (end < 0 ? lines.length : end) - i - 3) : [];
  });
}

/** What to say of a file that isn't text and ends in many zeros. None of over 1100 whole files did, but a picture that is black at its lower edge can. */
export function emptyEnd(b: Uint8Array): string | undefined {
  let n = 0;
  while (n < b.length && b[b.length - 1 - n] === 0) n++;
  if (n < 2048 || n < 0.05 * b.length) return undefined;
  // the last page of a database can be new, and then it is empty but for its first bytes. A page of 65536 is written as 1
  const page = letters(b.subarray(0, 13)) === "SQLite format" ? new DataView(b.buffer, b.byteOffset).getUint16(16) : 0;
  if (n < (page === 1 ? 65536 : page)) return undefined;
  return `The last ${Math.round((100 * n) / b.length)}% of this file are zeros. Copying or syncing may have broken off, and then its end is missing, or stands here as zeros. ${COPY}`;
}

/** Is this text throughout? The zeros that a broken copy leaves in it don't count. */
function isPlain(b: Uint8Array): boolean {
  let foreign = 0;
  for (const c of b) {
    if (c < 32 && c !== 0 && c !== 9 && c !== 10 && c !== 12 && c !== 13 && c !== 26) return false;
    if (c > 127) foreign++;
  }
  return foreign < 0.05 * b.length;
}

/** Text with two bytes for each letter, of which one is zero in most. */
function isWide(b: Uint8Array): boolean {
  const zeros = [0, 0];
  for (let i = 0; i < b.length; i++) if (b[i] === 0) zeros[i % 2]++;
  return Math.min(...zeros) < 0.05 * b.length && Math.max(...zeros) > 0.3 * b.length;
}

const NUMBERS = /^[\s\d.,;:+\-eE"]+$/;
const letters = (b: Uint8Array) => new TextDecoder("windows-1252").decode(b);

/** Text without zeros. At the end they stand for readings that are missing, and between words they mean nothing. Anywhere else the file can't be read. */
function withoutZeros(b: Uint8Array): { bytes: Uint8Array; lost?: string } {
  const share = (n: number, what: string) => `${Math.max(1, Math.round((100 * n) / b.length))}% of this file are zeros in place of text, so readings ${what}. That happens when copying or syncing breaks off. ${COPY}`;
  let end = b.length;
  while (end && b[end - 1] === 0) end--;
  const zeros = b.length - end;
  // the line before them has lost its end. If it is whole, they can also be there to fill up the file
  const whole = b[end - 1] === 10 || b[end - 1] === 13;
  if (zeros > 7) while (end && b[end - 1] !== 10 && b[end - 1] !== 13) end--;
  const text = letters(b.subarray(0, end));
  const gaps = [...text.matchAll(/\0{8,}/g)];
  if (gaps.length) throw new ReadError(share(zeros + gaps.reduce((n, m) => n + m[0].length, 0), "are missing"));
  if (text.split(/[\r\n]+/).some((l) => l.includes("\0") && NUMBERS.test(l.replace(/\0/g, "")))) throw new ReadError(`Some numbers in this file hold zeros in place of digits, so it is damaged. ${COPY}`);
  return { bytes: b.subarray(0, end).filter((c) => c !== 0), ...(zeros > 7 && { lost: share(zeros, `${whole ? "may be" : "are"} missing at its end`) }) };
}

/** Where the last line begins if it isn't whole: with fewer cells than those before it, or a shorter number in a column where all are of one length. */
function tornLine(b: Uint8Array): number {
  const tail = letters(b.subarray(Math.max(0, b.length - 20_000)));
  if (/[\r\n\f\x1a]\s*$/.test(tail) || /^\s*##/.test(letters(b.subarray(0, 100)))) return -1;
  const lines = tail.split(/\r\n|\n|\r/).slice(1);
  const last = lines.pop();
  // the lines of numbers right above it, without the titles of their table
  const near = lines.slice(-40);
  const before = near.slice(near.findLastIndex((l) => !NUMBERS.test(l)) + 1);
  if (!last || !NUMBERS.test(last) || before.length < 6) return -1;
  // commas come last, as they can also be the decimal ones of columns that blanks part
  const sep = [/\t/, /;/, /\s+/, /,/].find((s) => before.every((l) => s.test(l.trim()))) ?? /,/;
  const blanks = sep.source === "\\s+";
  const all = (l: string) => (blanks ? l.trim() : l).split(sep).map((c) => c.trim());
  /** Up to the last one with something in it. Some of them can be empty, as those of a sample with fewer readings are. */
  const cells = (l: string) => all(l).slice(0, all(l).findLastIndex(Boolean) + 1);
  // counts that are written in lines of ten have no column that runs on, and a last line that is shorter
  const first = before.slice(-10).map((l) => Number(cells(l).find(Boolean)?.replace(",", ".")));
  if (![1, -1].some((way) => first.every((v, i) => !i || way * (v - first[i - 1]) > 0))) return -1;
  const n = before.slice(-4).map((l) => cells(l).length);
  const shape = (l: string) => /[.,]\d+(e[+-]?\d+)?"?$/i.exec(cells(l).at(-1) ?? "")?.[0].replace(/\d/g, "0").replace(/[+-]/, "-") ?? "";
  const one = shape(before[0]);
  const shorter = before.length === 40 && one !== "" && before.every((l) => shape(l) === one) && shape(last).length < one.length;
  return n.every((q) => q === n[0]) && (all(last).length < n[0] || (cells(last).length === n[0] && shorter)) ? b.length - last.length : -1;
}

/**
 * A text without what a copy that broke off leaves in it: zeros, and a last line whose last number may have lost its end.
 * `lost` and `torn` say so. Refuses text in which zeros stand elsewhere.
 */
export function mendText(b: Uint8Array): { bytes: Uint8Array; lost?: string; torn?: string } {
  const holed = b.includes(0);
  if (!isPlain(b) || (holed && isWide(b))) return { bytes: b };
  const { bytes, lost } = holed ? withoutZeros(b) : { bytes: b };
  const at = tornLine(bytes);
  if (at < 0) return { bytes, lost };
  return { bytes: bytes.subarray(0, at), lost, torn: "This file ends in the middle of a line, so it may have been cut off. That line was left out, and more may be missing." };
}
