import { ReadError, tidy, type Kind, type Recorded, type Spectrum } from "../core/types";
import { baseName, decayKind, isPosition, kindOf, spectrumOf, strictlyMonotonic, unitOf } from "./columns";
import { checkG } from "./jasco";

/** Decode text as spectrometer software writes it: UTF-8, UTF-16 with a byte-order mark, or Windows-1252. */
export function decode(b: Uint8Array): string {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(b);
  } catch {
    return new TextDecoder("windows-1252").decode(b);
  }
}

export function looksLikeText(b: Uint8Array): boolean {
  if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff)) return true;
  return b.length > 0 && !b.subarray(0, 8192).includes(0);
}

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)([eEdD][+-]?\d+)?$/;

function toNumber(s: string, comma: boolean): number {
  const t = comma ? s.replace(",", ".") : s;
  return NUMBER.test(t) ? Number(t.replace(/[dD]/, "e")) : NaN;
}

interface Layout {
  split(line: string): string[];
  comma: boolean;
}

const bySep = (sep: string) => (line: string) => line.split(sep).map((c) => c.trim().replace(/^"(.*)"$/, "$1").trim());
/** Commas inside quotes do not separate. */
const byComma = (line: string) =>
  line.includes('"') ? [...line.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].slice(0, -1).map((m) => m[1].trim().replace(/^"(.*)"$/s, "$1").replace(/""/g, '"').trim()) : bySep(",")(line);

const LAYOUTS: Layout[] = [
  { split: bySep("\t"), comma: false },
  { split: bySep("\t"), comma: true },
  { split: bySep(";"), comma: false },
  { split: bySep(";"), comma: true },
  { split: byComma, comma: false },
  { split: (l) => l.trim().split(/\s+/), comma: false },
  { split: (l) => l.trim().split(/\s+/), comma: true },
];

interface Block {
  start: number;
  end: number;
  layout: Layout;
}

/** The longest run of lines that hold at least two numbers and nothing else. */
function findBlock(lines: string[]): Block | null {
  let best: Block | null = null;
  for (const layout of LAYOUTS) {
    const good = lines.map((l) => {
      if (!l || !/\d/.test(l)) return false;
      const cells = layout.split(l).filter((c) => c !== "");
      return cells.length >= 2 && cells.every((c) => Number.isFinite(toNumber(c, layout.comma)));
    });
    for (let i = 0; i < good.length; i++) {
      if (!good[i]) continue;
      let j = i;
      while (j < good.length && (good[j] || (lines[j].trim() === "" && good[j + 1]))) j++;
      if (!best || j - i > best.end - best.start) best = { start: i, end: j, layout };
      i = j;
    }
  }
  return best && best.end - best.start >= 3 ? best : null;
}

export function readText(text: string, source: string): Spectrum[] {
  const lines = text.replace(/^\ufeff/, "").split(/\r\n|\n|\r/);
  if (/^TITLE\t/.test(lines[0]) && lines.some((l) => l.trim() === "XYDATA")) return readJascoText(lines, source);
  if (/^#FORMAT\s*:\s*EMSA/i.test(lines[0])) return readEmsa(lines, source);
  const cal = lines.slice(0, 80).map((l) => /time calibration\s*[:=]\s*([\d.eE+-]+)\s*(ns|sec)\/ch/i.exec(l)).find(Boolean);
  if (cal) return readDecay(lines, Number(cal[1]) * (cal[2].toLowerCase() === "ns" ? 1 : 1e9), source);

  const block = findBlock(lines);
  if (!block) throw new ReadError("No columns of numbers were found in this file.");
  const { split, comma } = block.layout;
  const rows = lines.slice(block.start, block.end).filter((l) => l.trim() !== "").map((l) => split(l).map((c) => toNumber(c, comma)));
  const width = Math.max(...rows.map((r) => r.length));
  const col = Array.from({ length: width }, (_, c) => rows.map((r) => r[c] ?? NaN));
  const used = col.map((c) => c.some(Number.isFinite));

  if (width === 2 && isXray(col[0], col[1])) {
    return [{ ...tidy(col[0].map((v) => v / 1000), col[1]), name: baseName(source), source, kind: "edx", xUnit: "keV", yUnit: "counts", xUnitGuessed: true, warnings: [] }];
  }

  // the line above the numbers names the columns; the one above that can name the samples
  const above = lines.slice(Math.max(0, block.start - 3), block.start).filter((l) => l.trim() !== "").map(split);
  const head = above.at(-1) ?? [];
  const over = above.at(-2) ?? [];
  const text1 = (c: number) => head[c] ?? "";

  const even = col.map((_, c) => c).filter((c) => c % 2 === 0 && used[c]);
  const pairs =
    even.length > 1 &&
    even.every((c) => used[c + 1]) &&
    even.every((c) => strictlyMonotonic(col[c])) &&
    (even.every((c) => unitOf(text1(c)) !== null && unitOf(text1(c)) === unitOf(text1(0))) || !even.every((c) => strictlyMonotonic(col[c + 1])));

  const make = (cx: number, cy: number, name: string): Spectrum => spectrumOf({ x: col[cx], y: col[cy], xHead: text1(cx), yHead: text1(cy), xTitle: text1(cx), yTitle: text1(cy), name: name || baseName(source), source });

  const out: Spectrum[] = [];
  if (pairs) {
    for (const c of even) out.push(make(c, c + 1, over[c] || over[c + 1] || ""));
  } else {
    // the third column of an .xye file is the uncertainty of the second
    const all = col.map((_, c) => c).filter((c) => c > 0 && used[c] && !(c === 2 && /\.xye$/i.test(source)));
    const own = all.filter((c) => !isPosition(text1(c), col[c]));
    const ys = own.length ? own : all;
    for (const c of ys) {
      // a column headed only "Abs" says what it is, not which sample
      const label = ys.length > 1 ? text1(c) : "";
      const said = over[c] || (label && kindOf(label) !== "other" ? `${baseName(source)} (${label})` : label) || (ys.length === 1 ? over[0] : "");
      out.push(make(0, c, said || (ys.length > 1 ? `${baseName(source)} ${c}` : "")));
    }
  }
  // repeats often stand in columns with the same title
  const same = (s: Spectrum) => out.filter((q) => q.name === s.name);
  const names = out.map((s) => (same(s).length > 1 ? `${s.name} ${same(s).indexOf(s) + 1}` : s.name));
  out.forEach((s, i) => (s.name = names[i]));
  const good = out.filter((s) => s.x.length > 1);
  if (!good.length) throw new ReadError("No columns of numbers were found in this file.");
  return checkG(good);
}

/** EDX spectra come out of FEI's TIA as energies in eV, in even steps from zero or a little below, and whole counts. */
function isXray(x: number[], y: number[]): boolean {
  const step = x[1] - x[0];
  return x.length >= 500 && [2.5, 5, 10, 20, 40].includes(step) && x[0] <= 0 && x[0] > -2000 && x.at(-1)! >= 5000 && x.every((v, i) => Math.abs(v - x[0] - i * step) < 1e-6) && y.every((v) => v >= 0 && v === Math.round(v));
}

/** The EMSA/MAS format (ISO 22029), in which most programs for EDX and EELS can save spectra. */
function readEmsa(lines: string[], source: string): Spectrum[] {
  const start = lines.findIndex((l) => /^#SPECTRUM/i.test(l));
  const head = new Map(lines.slice(0, start).flatMap((l) => {
    const m = /^#([A-Z#]+)[^:]*:\s*(.*)$/i.exec(l);
    return m ? [[m[1].toUpperCase(), m[2].trim()] as [string, string]] : [];
  }));
  const numbers = lines.slice(start + 1).filter((l) => !l.startsWith("#")).flatMap((l) => l.split(/[\s,]+/).filter(Boolean).map(Number));
  const paired = /^XY/i.test(head.get("DATATYPE") ?? "");
  const [offset, step] = [Number(head.get("OFFSET") ?? 0), Number(head.get("XPERCHAN") ?? 1)];
  const y = paired ? numbers.filter((_, i) => i % 2) : numbers;
  const x = paired ? numbers.filter((_, i) => i % 2 === 0) : y.map((_, i) => offset + i * step);
  if (start < 0 || y.length < 2 || !x.every(Number.isFinite)) throw new ReadError("This EMSA file holds no data.");
  const loss = /^(ELS|EEL)/i.test(head.get("SIGNALTYPE") ?? "");
  const per = /^kev$/i.test(head.get("XUNITS") ?? "") ? 1 : 1000;
  const common = { name: head.get("TITLE") || baseName(source), source, yUnit: "counts", warnings: [] };
  if (loss) return [{ ...tidy(x.map((v) => (v * 1000) / per), y), ...common, kind: "other", xUnit: "other", xTitle: "Energy loss (eV)", yTitle: "Counts" }];
  const volts = Number(head.get("BEAMKV"));
  return [{ ...tidy(x.map((v) => v / per), y), ...common, kind: "edx", xUnit: "keV", ...(volts > 0 && { recorded: { voltage: `${volts} kV` } }) }];
}

/** The scans and resolution that JASCO lists under the readings of an infrared spectrum. */
function jascoInfrared(lines: string[]): Pick<Recorded, "scans" | "resolution"> {
  const find = (name: string) => lines.map((l) => l.split("\t").map((c) => c.trim())).find((c) => c[0] === name)?.[1] ?? "";
  const scans = Number(find("Accumulation"));
  const resolution = /^([\d.]+)\s*cm-1$/.exec(find("Resolution"))?.[1];
  return { scans: scans > 0 ? scans : undefined, resolution: resolution && `${Number(resolution)} cm⁻¹` };
}

/** The text export of JASCO Spectra Manager: named header lines, then x and up to three channels. */
function readJascoText(lines: string[], source: string): Spectrum[] {
  const start = lines.findIndex((l) => l.trim() === "XYDATA");
  const head = new Map(lines.slice(0, start).map((l) => [l.split("\t")[0].trim(), l.split("\t").slice(1).join(" ").trim()]));
  const rows = lines.slice(start + 1).map((l) => l.trim().split(/\s+/).map((c) => toNumber(c, false))).filter((r) => r.length > 1 && r.every(Number.isFinite));
  if (rows.length < 2) throw new ReadError("This JASCO export holds no data.");
  const unit = unitOf(head.get("XUNITS") ?? "");
  const x = rows.map((r) => r[0]);
  const model = /\b(J|V|FP|FT\/IR)-\w+/.exec(head.get("SPECTROMETER/DATA SYSTEM") ?? "")?.[0];
  const step = Math.abs(Number(head.get("DELTAX") || NaN));
  const recorded = { instrument: model ? `JASCO ${model}` : "JASCO [model]", interval: step > 0 && unit === "nm" ? `${step} nm` : undefined, ...(unit === "cm-1" ? jascoInfrared(lines.slice(start)) : {}) };
  const out: Spectrum[] = [];
  for (let c = 1; c < rows[0].length; c++) {
    const label = head.get(c === 1 ? "YUNITS" : `Y${c}UNITS`) ?? "";
    const y = rows.map((r) => r[c] ?? NaN);
    const kind = kindOf(label);
    out.push({
      ...tidy(x, y),
      name: c === 1 ? baseName(source) : `${baseName(source)} (${{ ht: "HT voltage", cd: "CD" }[kind as string] ?? label.toLowerCase()})`,
      source,
      kind,
      xUnit: unit ?? "nm",
      xUnitGuessed: unit === null,
      yUnit: kind === "cd" ? "mdeg" : kind === "ht" ? "V" : "",
      hidden: c > 1,
      recorded,
      warnings: [],
    });
  }
  return checkG(out);
}

/**
 * A photon-counting decay from HORIBA (IBH) DataStation: a calibration line, then channel and counts.
 * A saved fit has more columns, named in the line above, and a report of the fit before them.
 */
function readDecay(lines: string[], nsPerChannel: number, source: string): Spectrum[] {
  const top = lines.findIndex((l) => /^\s*chan\b/i.test(l));
  const head = top < 0 ? [] : lines[top].trim().split(/\s+/).map((h) => h.toLowerCase());
  const rows = lines.slice(top < 0 ? 1 : top + 1).map((l) => l.trim().split(/\s+/).map((c) => toNumber(c, false))).filter((r) => r.length >= 2 && r.every(Number.isFinite));
  if (rows.length < 2 || !(nsPerChannel > 0)) throw new ReadError("This decay file holds no data.");
  const base = baseName(source);
  const make = (c: number, name: string, kind: Kind, hidden: boolean): Spectrum => ({ ...tidy(rows.map((r) => (r[0] - 1) * nsPerChannel), rows.map((r) => r[c] ?? NaN)), name, source, kind, xUnit: "ns", yUnit: "counts", hidden, recorded: { instrument: "HORIBA [model]" }, warnings: [] });
  const decay = Math.max(1, head.indexOf("decay"));
  const out = [make(decay, base, decayKind(base), false)];
  if (head.includes("prompt")) out.push(make(head.indexOf("prompt"), `${base} (prompt)`, "irf", true));
  return out;
}
