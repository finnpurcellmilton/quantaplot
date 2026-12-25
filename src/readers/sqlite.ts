import { ReadError } from "../core/types";

/* A small reader for SQLite databases, in which some programs keep their measurements. It lists the rows of tables and nothing else. */

export type Cell = number | string | Uint8Array | null;
export type Row = Record<string, Cell>;

export const isSqlite = (b: Uint8Array): boolean => b.length > 100 && String.fromCharCode(...b.subarray(0, 15)) === "SQLite format 3";

/** The tables by name. Each is read when it is asked for. */
export function openSqlite(b: Uint8Array): Map<string, () => Row[]> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const size = v.getUint16(16) === 1 ? 65536 : v.getUint16(16);
  const usable = size - b[20];
  const text = new TextDecoder(["utf-8", "utf-8", "utf-16le", "utf-16be"][v.getUint32(56)] ?? "utf-8");
  const broken = () => new ReadError("This database is damaged or incomplete. If the program of the instrument has it open, close the program and copy the file again.");

  /** A number of up to nine bytes, seven bits in each, and where the next thing begins. */
  const varint = (at: number): [number, number] => {
    let n = 0;
    for (let i = 0; i < 8; i++) {
      const c = b[at + i];
      n = n * 128 + (c & 127);
      if (c < 128) return [n, at + i + 1];
    }
    return [n * 256 + b[at + 8], at + 9];
  };

  /** What a cell of a table holds. A long one goes on in other pages. */
  function payload(at: number, long: number): { bytes: Uint8Array; start: number } {
    if (long <= usable - 35) return { bytes: b, start: at };
    const least = Math.floor(((usable - 12) * 32) / 255) - 23;
    const some = least + ((long - least) % (usable - 4));
    const here = some <= usable - 35 ? some : least;
    const bytes = new Uint8Array(long);
    bytes.set(b.subarray(at, at + here));
    let next = v.getUint32(at + here);
    for (let done = here; done < long; ) {
      const from = (next - 1) * size;
      if (!next || from + size > b.length) throw broken();
      bytes.set(b.subarray(from + 4, from + 4 + Math.min(usable - 4, long - done)), done);
      done += usable - 4;
      next = v.getUint32(from);
    }
    return { bytes, start: 0 };
  }

  function values(at: number, long: number, row: number): Cell[] {
    const { bytes, start } = payload(at, long);
    const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const read = (p: number): [number, number] => {
      let n = 0;
      for (let i = 0; i < 9; i++) {
        const c = bytes[p + i];
        n = n * 128 + (c & 127);
        if (c < 128) return [n, p + i + 1];
      }
      return [n, p + 9];
    };
    const [head, first] = read(start);
    const out: Cell[] = [];
    let p = start + head;
    for (let h = first; h < start + head; ) {
      const [type, next] = read(h);
      h = next;
      const whole = [0, 1, 2, 3, 4, 6, 8][type];
      if (type === 0) out.push(null);
      else if (type <= 6) {
        let n = d.getInt8(p);
        for (let i = 1; i < whole; i++) n = n * 256 + bytes[p + i];
        out.push(n);
        p += whole;
      } else if (type === 7) {
        out.push(d.getFloat64(p));
        p += 8;
      } else if (type < 12) out.push(type - 8);
      else {
        const n = (type - (type % 2 ? 13 : 12)) / 2;
        const part = bytes.subarray(p, p + n);
        out.push(type % 2 ? text.decode(part) : part.slice());
        p += n;
      }
    }
    // the number of the row stands in for a key that is one
    return out.length ? out.map((c, i) => (i === 0 && c === null ? row : c)) : out;
  }

  function* cells(page: number, depth = 0): Generator<Cell[]> {
    const from = (page - 1) * size;
    if (page < 1 || from + size > b.length || depth > 20) throw broken();
    const at = page === 1 ? 100 : from;
    const [type, count] = [b[at], v.getUint16(at + 3)];
    if (type !== 5 && type !== 13) throw broken();
    for (let i = 0; i < count; i++) {
      const cell = from + v.getUint16(at + (type === 5 ? 12 : 8) + 2 * i);
      if (type === 5) yield* cells(v.getUint32(cell), depth + 1);
      else {
        const [long, a] = varint(cell);
        const [row, start] = varint(a);
        yield values(start, long, row);
      }
    }
    if (type === 5) yield* cells(v.getUint32(at + 8), depth + 1);
  }

  const out = new Map<string, () => Row[]>();
  for (const [type, name, , root, sql] of cells(1)) {
    if (type !== "table" || typeof name !== "string" || typeof root !== "number" || typeof sql !== "string" || /WITHOUT\s+ROWID\s*$/i.test(sql)) continue;
    const columns = columnsIn(sql);
    out.set(name, () => Array.from(cells(root), (list) => Object.fromEntries(columns.map((c, i) => [c, list[i] ?? null]))));
  }
  return out;
}

/** The names of the columns, from the command that made the table. */
function columnsIn(sql: string): string[] {
  const body = sql.slice(sql.indexOf("(") + 1, sql.lastIndexOf(")"));
  const parts: string[] = [""];
  let [depth, quote] = [0, ""];
  for (const c of body) {
    if (quote) quote = c === quote ? "" : quote;
    else if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "(") depth++;
    else if (c === ")") depth--;
    if (c === "," && !depth && !quote) parts.push("");
    else parts[parts.length - 1] += c;
  }
  return parts.map((p) => p.trim()).filter((p) => p && !/^(CONSTRAINT|PRIMARY|UNIQUE|FOREIGN|CHECK)\b/i.test(p)).map((p) => /^(?:"([^"]*)"|`([^`]*)`|\[([^\]]*)\]|(\S+))/.exec(p)!.slice(1).find((s) => s !== undefined)!);
}
