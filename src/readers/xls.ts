import { ReadError } from "../core/types";
import { openCompound } from "./compound";
import type { Collection } from "./sets";
import { asShown, shownBy, type Shown } from "./shown";
import { cellOf, offersIn, type Grid } from "./table";

/*
 * Workbooks from Excel 95 to 2003. Records and their layout from Microsoft's [MS-XLS]
 * (https://learn.microsoft.com/openspecs/office_file_formats/ms-xls/).
 */

const RECORD = { formula: 0x06, end: 0x0a, locked: 0x2f, continued: 0x3c, sheet: 0x85, numbers: 0xbd, strings: 0xfc, style: 0xe0, shared: 0xfd, number: 0x203, code: 0x41e, text: 0x204, result: 0x207, packed: 0x27e, start: 0x809 } as const;

interface Rec {
  id: number;
  at: number;
  size: number;
}

export function readOldWorkbook(b: Uint8Array, source: string): Collection {
  const grids = openOldWorkbook(b);
  const sets = offersIn(grids, source);
  if (!sets.length) throw new ReadError("No columns to plot were found in this workbook. It needs a column of X values, which only rise or only fall, with a column of Y values beside it.");
  return { sets };
}

export function openOldWorkbook(file: Uint8Array): Grid[] {
  const streams = openCompound(file);
  const b = (streams.get("Workbook") ?? streams.get("Book"))?.();
  if (!b) throw new ReadError(streams.has("EncryptedPackage") ? "This workbook has a password. Save a copy without one and open that." : "This isn't an Excel workbook inside.");
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const records: Rec[] = [];
  for (let p = 0; p + 4 <= b.length; ) {
    const size = v.getUint16(p + 2, true);
    records.push({ id: v.getUint16(p, true), at: p + 4, size });
    p += 4 + size;
  }
  if (records.some((r) => r.id === RECORD.locked)) throw new ReadError("This workbook has a password. Save a copy without one and open that.");
  const modern = v.getUint16(4, true) >= 0x600;

  /** Letters are stored in one byte each when they fit. */
  const letters = (at: number, n: number, wide: boolean) => new TextDecoder(wide ? "utf-16le" : "windows-1252").decode(b.subarray(at, at + (wide ? 2 * n : n)));
  const plain = (at: number) => (modern ? letters(at + 3, v.getUint16(at, true), (b[at + 2] & 1) === 1) : letters(at + 2, v.getUint16(at, true), false));

  const shared: string[] = [];
  const top = records.findIndex((r) => r.id === RECORD.strings);
  if (top >= 0) {
    const pieces = [records[top]];
    while (records[top + pieces.length]?.id === RECORD.continued) pieces.push(records[top + pieces.length]);
    sharedStrings(b, v, pieces, shared);
  }

  const codes = new Map(records.filter((r) => r.id === RECORD.code && r.size > 4).map(({ at }): [number, string] => [v.getUint16(at, true), modern ? plain(at + 2) : letters(at + 3, b[at + 2], false)]));
  const styles = records.filter((r) => r.id === RECORD.style).map(({ at }): Shown => shownBy(v.getUint16(at + 2, true), codes.get(v.getUint16(at + 2, true))));

  const grids: Grid[] = [];
  for (const s of records.filter((r) => r.id === RECORD.sheet)) {
    if (b[s.at + 5] !== 0) continue; // a sheet that holds a chart or a macro
    const title = letters(s.at + (modern ? 8 : 7), b[s.at + 6], modern && (b[s.at + 7] & 1) === 1);
    const columns: Grid["columns"] = [];
    const put = (row: number, column: number, value: number | string) => {
      if (value === "") return;
      while (columns.length <= column) columns.push([]);
      columns[column][row] = value;
    };
    const place = v.getUint32(s.at, true);
    let depth = 0;
    let awaiting: [row: number, column: number] | null = null;
    for (let i = records.findIndex((r) => r.at === place + 4); i >= 0 && i < records.length; i++) {
      const { id, at, size } = records[i];
      if (id === RECORD.start) depth++;
      else if (id === RECORD.end && --depth === 0) break;
      if (depth !== 1 || size < 6) continue; // a chart inside the sheet has records of its own
      const [row, column] = [v.getUint16(at, true), v.getUint16(at + 2, true)];
      const show = (value: number, styled: number) => asShown(value, styles[v.getUint16(styled, true)]);
      if (id === RECORD.number) put(row, column, show(v.getFloat64(at + 6, true), at + 4));
      else if (id === RECORD.packed) put(row, column, show(packed(v, at + 6), at + 4));
      else if (id === RECORD.numbers) for (let k = 0; 4 + 6 * k + 6 < size; k++) put(row, column + k, show(packed(v, at + 6 + 6 * k), at + 4 + 6 * k));
      else if (id === RECORD.shared) put(row, column, cellOf(shared[v.getUint32(at + 6, true)] ?? ""));
      else if (id === RECORD.text) put(row, column, cellOf(plain(at + 6)));
      else if (id === RECORD.formula) {
        // the result is a number, unless its last two bytes are 0xFFFF
        if (v.getUint16(at + 12, true) !== 0xffff) put(row, column, show(v.getFloat64(at + 6, true), at + 4));
        else if (b[at + 6] === 0) awaiting = [row, column];
      } else if (id === RECORD.result && awaiting) {
        put(...awaiting, cellOf(plain(at)));
        awaiting = null;
      }
    }
    grids.push({ title, columns });
  }
  return grids;
}

/** A number in four bytes: a whole number or the top of a float, either of them perhaps times 100. */
function packed(v: DataView, at: number): number {
  const n = v.getInt32(at, true);
  let value: number;
  if (n & 2) value = n >> 2;
  else {
    const f = new DataView(new ArrayBuffer(8));
    f.setInt32(4, n & ~3, true);
    value = f.getFloat64(0, true);
  }
  return n & 1 ? value / 100 : value;
}

/** The table of strings runs over several records, and a string can be cut anywhere between two of them. */
function sharedStrings(b: Uint8Array, v: DataView, pieces: Rec[], out: string[]): void {
  let piece = 0;
  let p = pieces[0].at + 8;
  const end = () => pieces[piece].at + pieces[piece].size;
  const roll = () => {
    if (p < end() || piece + 1 >= pieces.length) return false;
    p = pieces[++piece].at;
    return true;
  };
  const skip = (n: number) => {
    while (n > 0) {
      const here = Math.min(n, end() - p);
      p += here;
      n -= here;
      if (n > 0 && !roll()) return;
    }
  };
  const count = v.getUint32(pieces[0].at + 4, true);
  const decoder = new TextDecoder("utf-16le");
  while (out.length < count) {
    roll();
    if (p + 3 > end()) return;
    let left = v.getUint16(p, true);
    let flags = b[p + 2];
    p += 3;
    const runs = flags & 8 ? v.getUint16(p, true) : 0;
    if (flags & 8) p += 2;
    const extra = flags & 4 ? v.getUint32(p, true) : 0;
    if (flags & 4) p += 4;
    let text = "";
    while (left > 0) {
      if (p >= end()) {
        if (!roll()) return;
        flags = b[p++]; // the rest can be stored the other way
      }
      const wide = (flags & 1) === 1;
      const n = Math.min(left, Math.floor((end() - p) / (wide ? 2 : 1)));
      if (n === 0) return;
      text += wide ? decoder.decode(b.subarray(p, p + 2 * n)) : String.fromCharCode(...b.subarray(p, p + n));
      p += wide ? 2 * n : n;
      left -= n;
    }
    out.push(text);
    skip(4 * runs + extra);
  }
}
