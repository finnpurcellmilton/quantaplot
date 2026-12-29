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

/** What went wrong with a file, in plain words. Those of the program that couldn't read it follow in brackets. `text` is how the file begins, if it is text. */
export function refusal(e: unknown, name: string, text?: string): ReadError {
  const said = e instanceof ReadError ? e.message : undefined;
  const known = ELSEWHERE.find(([re]) => re.test(name))?.[1] ?? (text === undefined || (said && !said.startsWith("No columns of numbers")) ? undefined : noTable(name, text));
  if (known) return new ReadError(known);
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
