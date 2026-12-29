import { ReadError, tidy, type Spectrum } from "../core/types";
import { baseName, spectrumOf } from "./columns";
import { electrodePairs } from "./electrode";
import { missing } from "./trouble";

/*
 * Measurement files of LabVIEW (.lvm): a header with a word and its values on each line, and under it a table for each
 * measurement with a header of its own. The first column is often left empty, and is counted from X0 in steps of Delta_X.
 */

export const isLvm = (top: string): boolean => /^\ufeff?LabVIEW Measurement\b/.test(top);

const END = "***End_of_Header***";
const UNITS: Record<string, string> = { volts: "V", volt: "V", amps: "A", amp: "A", amperes: "A", ampere: "A", seconds: "s", ohms: "\u03a9", watts: "W" };

interface Part {
  titles: string[];
  rows: number[][];
  /** What it says is missing. */
  short: string[];
}

export function readLvm(text: string, source: string): Spectrum[] {
  const lines = text.split(/\r\n|\r|\n/);
  const word = (name: string) => lines.slice(0, 40).find((l) => l.startsWith(name))?.slice(name.length + 1).trim();
  const sep = /^comma/i.test(word("Separator") ?? "") ? "," : "\t";
  const cells = (l: string) => l.split(sep).map((c) => c.trim());
  const comma = sep === "\t" && ((word("Decimal_Separator") ?? "") === "," || (word("Decimal_Separator") === undefined && lines.some((l) => /^[\t\d,.eE+-]+$/.test(l) && /\d,\d/.test(l))));
  const number = (c: string | undefined) => (c ? Number(comma ? c.replace(",", ".") : c) : NaN);

  const parts: Part[] = [];
  let head = new Map<string, string[]>();
  for (let i = lines.findIndex((l) => l.startsWith(END)) + 1; i < lines.length; i++) {
    const row = cells(lines[i]);
    if (row[0] !== "X_Value") {
      if (row[0] && /[A-Za-z_]/.test(row[0])) head.set(row[0], row);
      continue;
    }
    // the remarks at the end of the lines aren't readings
    const last = row.lastIndexOf("Comment");
    const names = last > 0 ? row.slice(0, last) : row;
    const own = names.flatMap((n, c) => (c > 0 && n !== "X_Value" ? [c] : []));
    const several = names.filter((n) => n === "X_Value").length > 1;
    const x = (c: number) => (several ? names.lastIndexOf("X_Value", c) : 0);
    const [from, step] = [own.map((c) => number(head.get("X0")?.[c]) || 0), own.map((c) => number(head.get("Delta_X")?.[c]) || 1)];
    const rows: number[][] = [];
    for (i++; i < lines.length; i++) {
      if (!lines[i].trim()) break;
      let r = cells(lines[i]);
      if (r[0] && !Number.isFinite(number(r[0]))) {
        i--;
        break;
      }
      // without a first column, some programs leave out its separator as well
      if (own.length === 1 && r.length === 1) r = ["", ...r];
      rows.push(own.flatMap((c, k) => {
        const at = number(r[x(c)]);
        return [Number.isFinite(at) ? at : from[k] + step[k] * rows.length, number(r[c])];
      }));
    }
    const along = head.get("X_Dimension");
    const titled = own.flatMap((c) => [/^time$/i.test(along?.[c] || "Time") ? "Time (s)" : along![c], named(names[c], head.get("Y_Unit_Label")?.[c])]);
    parts.push({ titles: titled, rows, short: missing(Math.max(0, ...own.map((c) => number(head.get("Samples")?.[c]) || 0)), rows.length) });
    head = new Map();
  }
  const all = joined(parts.filter((p) => p.rows.length > 1));
  if (!all.length) throw new ReadError("This LabVIEW file has no readings in it.");
  const base = baseName(source);
  return all.flatMap((p, i) => signalsOf(p, all.length > 1 ? `${base} ${i + 1}` : base, source));
}

function signalsOf({ titles, rows, short }: Part, base: string, source: string): Spectrum[] {
  const column = titles.map((_, c) => rows.map((r) => r[c]));
  const some = titles.flatMap((_, c) => (c % 2 === 1 && column[c].some(Number.isFinite) ? [c] : []));
  // where all share their time, a voltage and a current belong together
  const shared = some.every((c) => titles[c - 1] === titles[0] && column[c - 1].every((v, i) => v === column[0][i]));
  const own = [0, ...some];
  const pairs = shared ? electrodePairs(own.map((c) => titles[c]), own.map((c) => column[c]))?.map((q) => ({ ...q, x: own[q.x], y: own[q.y] })) : null;
  const list: { x: number; y: number; rate?: number }[] = pairs ?? some.map((c) => ({ x: c - 1, y: c }));
  return list.map(({ x, y, rate }): Spectrum => {
    const name = list.length > 1 ? `${base} (${titles[y].replace(/ \([^()]*\)$/, "")})` : base;
    if (x % 2 === 1) {
      const s = spectrumOf({ rate, x: column[x], y: column[y], xHead: titles[x], yHead: titles[y], xTitle: titles[x], yTitle: titles[y], name, source });
      return { ...s, warnings: [...s.warnings, ...short] };
    }
    return { ...tidy(column[x], column[y]), name, source, kind: "other", xUnit: "other", yUnit: "", xTitle: titles[x], yTitle: titles[y], warnings: short };
  });
}

function named(title: string, unit = ""): string {
  const name = !title || /^untitled/i.test(title) ? "Signal" + (/\d+$/.exec(title)?.[0] ?? "") : title;
  return unit && !/[([][^)\]]+[)\]]$/.test(name) ? `${name} (${UNITS[unit.toLowerCase()] ?? unit})` : name;
}

/** A long recording is written piece by piece, and each of them goes on where the one before it ended. */
function joined(parts: Part[]): Part[] {
  const out: Part[] = [];
  for (const p of parts) {
    const last = out[out.length - 1];
    const goesOn = last && last.titles.join("\t") === p.titles.join("\t") && p.rows[0][0] > last.rows[last.rows.length - 1][0];
    if (goesOn) {
      last.rows.push(...p.rows);
      last.short = p.short;
    } else out.push({ ...p, rows: [...p.rows] });
  }
  return out;
}
