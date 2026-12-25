import { isElectric } from "../core/currents";
import { isWavelength } from "../core/scan";
import { sweepsIn } from "../core/sweeps";
import { ReadError, tidy, type Kind, type Recorded, type Spectrum } from "../core/types";
import { rateText, baseName, decayKind, DRIVEN, isPosition, kindOf, spectrumOf, strictlyMonotonic, unitOf } from "./columns";
import { electrodePairs, mended } from "./electrode";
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

/** The columns of a plain table with what stands over each, the nearest first, and the lines around them. */
export function tableIn(text: string): { columns: { heads: string[]; v: number[] }[]; around: string[] } | null {
  const lines = text.replace(/^\ufeff/, "").split(/\r\n|\n|\r/);
  const block = findBlock(lines);
  if (!block) return null;
  const { split, comma } = block.layout;
  const rows = lines.slice(block.start, block.end).filter((l) => l.trim() !== "").map((l) => split(l).map((c) => toNumber(c, comma)));
  const width = Math.max(...rows.map((r) => r.length));
  const over: string[][] = [];
  let top = block.start;
  for (; top > 0 && over.length < 3; top--) {
    const line = lines[top - 1];
    if (line.trim() === "") continue;
    // where spaces part the numbers, the titles have some inside them too
    const cells = [split(line), line.trim().split(/\s{2,}|\t|(?<=[)\]])\s+/)].find((q) => q.length > 1 && q.length <= width);
    if (!cells) break;
    over.push(cells);
  }
  return { columns: Array.from({ length: width }, (_, c) => ({ heads: over.map((r) => r[c]?.trim() ?? "").filter(Boolean), v: rows.map((r) => r[c] ?? NaN) })), around: [...lines.slice(0, block.start), ...lines.slice(block.end)] };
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
  // the line above the numbers names the columns; the one above that can name the samples
  const above = lines.slice(Math.max(0, block.start - 3), block.start).filter((l) => l.trim() !== "").map(split);
  const across = numbersAcross(rows, above, comma);
  const recorded = settingsIn([...lines.slice(0, block.start), ...lines.slice(block.end)]);
  const told = recorded && { recorded };
  const width = Math.max(...rows.map((r) => r.length));
  const col = Array.from({ length: width }, (_, c) => rows.map((r) => r[c] ?? NaN));
  const used = col.map((c) => c.some(Number.isFinite));

  if (width === 2 && isXray(col[0], col[1])) {
    return [{ ...tidy(col[0].map((v) => v / 1000), col[1]), name: baseName(source), source, kind: "edx", xUnit: "keV", yUnit: "counts", xUnitGuessed: true, warnings: [] }];
  }

  if (width === 2 && !across) {
    const parts = oneBelowTheOther(col[0], col[1]);
    if (parts) {
      const base = baseName(source);
      const warnings = [`This file has ${parts.length} spectra one below the other, and doesn\u2019t say what changed from one to the next. Type that under \u201cMap and 3D\u201d.`];
      return parts.map((p, i) => ({ ...spectrumOf({ ...p, xHead: above.at(-1)?.[0] ?? "", yHead: above.at(-1)?.[1] ?? "", name: `${base} ${i + 1}`, source }), ...told, scan: base, warnings }));
    }
  }

  // numbers across the top name the columns, and what stands around them says what is in the first
  const x = above.map((l) => l[0]).findLast((s) => s && unitOf(s) !== null) ?? "";
  const own = mended(above.at(-1) ?? [], used.filter(Boolean).length);
  const distinct = own.length > 3 && own.slice(1).every((s, i) => s !== "" && !own.includes(s, i + 2));
  const head = across ? [x, ...across] : own;
  // a few titles over many columns with names of their own are those of the quantities
  const over = across || (distinct && (above.at(-2) ?? []).filter(Boolean).length < own.length / 2) ? [] : (above.at(-2) ?? []);
  const text1 = (c: number) => head[c] ?? "";

  const even = col.map((_, c) => c).filter((c) => c % 2 === 0 && used[c]);
  // voltammograms one beside the other, each with its own potential, which runs back
  const back = even.every((c) => DRIVEN.test(text1(c)) && text1(c) === text1(0) && (strictlyMonotonic(col[c]) || sweepsIn(col[c], col[c]) !== null));
  const pairs =
    even.length > 1 &&
    even.every((c) => used[c + 1]) &&
    (back || even.every((c) => strictlyMonotonic(col[c]))) &&
    (back || even.every((c) => unitOf(text1(c)) !== null && unitOf(text1(c)) === unitOf(text1(0))) || !even.every((c) => strictlyMonotonic(col[c + 1])));

  const make = (cx: number, cy: number, name: string, rate?: number): Spectrum => spectrumOf({ rate, x: col[cx], y: col[cy], xHead: text1(cx), yHead: text1(cy), xTitle: text1(cx), yTitle: text1(cy), name: name || baseName(source), source });

  const out: Spectrum[] = [];
  const measured = across ? null : electrodePairs(col.map((_, c) => text1(c)).slice(0, used.lastIndexOf(true) + 1), col);
  if (measured) {
    for (const { x: cx, y: cy, rate } of measured) out.push(make(cx, cy, measured.length > 1 ? `${baseName(source)} (${text1(cy)})` : "", rate));
  } else if (across) {
    for (let c = 1; c < width; c++) if (used[c]) out.push(make(0, c, text1(c)));
  } else if (pairs) {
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
  const cell = good.some((s) => isElectric(s.kind)) ? cellSettings(lines.slice(0, block.start)) : {};
  return checkG(good.map((s) => (isElectric(s.kind) ? { ...s, recorded: { ...cell, ...s.recorded } } : told ? { ...s, ...told } : s)));
}

/** What CH Instruments, PalmSens and others write over the readings of a voltammogram. */
function cellSettings(lines: string[]): Recorded {
  const all = lines.slice(0, 120).join("\n");
  const rate = /\bscan ?rate\s*(?:\(\s*(m)?V\/s\s*\))?\s*[=:,;\t]\s*"?([\d.]+(?:e[-+]?\d+)?)\s*(m)?(?:V\/s)?/i.exec(all);
  const volts = rate ? Number(rate[2]) * (rate[1] || rate[3] ? 1e-3 : 1) : 0;
  const model = /\bCHI\s?(\d{3,4}\w?)\b/.exec(all)?.[1];
  return { ...(model && { instrument: `CH Instruments CHI${model}` }), ...(volts > 0 && { scan: rateText(volts) }) };
}

const goesOneWay = (v: number[]): boolean => v.length > 2 && v.every(Number.isFinite) && strictlyMonotonic(v);
const written = (v: number[]): string[] => v.map(String);

/**
 * Numbers across the top of a table, such as the excitation wavelengths of a 3D scan: the row itself, in a line above
 * the readings or as their first line. In the second case it is taken out of `rows`.
 */
function numbersAcross(rows: number[][], above: string[][], comma: boolean): string[] | null {
  const width = Math.max(...rows.slice(1).map((r) => r.length));
  // HORIBA's Aqualog has two more lines between them and the readings
  for (const line of [...above].reverse()) {
    const v = line.slice(1, width).map((c) => toNumber(c, comma));
    if (width > 3 && v.length === width - 1 && line.slice(width).every((c) => c === "") && goesOneWay(v)) return written(v);
  }
  if (rows.length < 4 || width < 4) return null;
  const [top, next] = rows;
  const taller = rows.slice(1).every((r) => Number.isFinite(r[0]));
  const full = top.slice(1).filter((_, i) => i < width - 1);
  // Hitachi and most spreadsheets leave the corner empty, and some write a zero in it
  const corner = Number.isNaN(top[0]) || (top[0] === 0 && next[0] > 100 && full.every(isWavelength));
  if (taller && corner && full.length === width - 1 && goesOneWay(full)) {
    // a row that only counts the columns says less than their names above it
    const counts = full.every((v, i) => v === i + 1);
    if (counts && above.at(-1)?.slice(1, width).every((c) => c !== "" && Number.isNaN(toNumber(c, comma)))) return null;
    rows.shift();
    return written(full);
  }
  // or the first line is one number shorter
  if (top.length === width - 1 && rows.slice(1).every((r) => r.length === width) && goesOneWay(top)) {
    rows.shift();
    return written(top);
  }
  return null;
}

/** Fewer spectra than this one below the other are more likely a scan there and back. */
const STACK = 5;

/** Spectra one below the other in the same two columns, as Shimadzu writes a 3D scan: the wavelengths start again for each. */
function oneBelowTheOther(x: number[], y: number[]): { x: number[]; y: number[] }[] | null {
  const way = Math.sign(x[1] - x[0]);
  const n = x.findIndex((v, i) => i > 0 && Math.sign(v - x[i - 1]) !== way);
  const near = Math.abs(x[1] - x[0]) / 10;
  if (n < 8 || x.length % n || x.length / n < STACK || !x.every((v, i) => Math.abs(v - x[i % n]) < near)) return null;
  return Array.from({ length: x.length / n }, (_, k) => ({ x: x.slice(k * n, (k + 1) * n), y: y.slice(k * n, (k + 1) * n) }));
}

/** What Hitachi's FL Solutions and the Cary software write around the readings. Of a setting that changes in the file, nothing is said. */
function settingsIn(lines: string[]): Recorded | undefined {
  const said = new Map<string, Set<string>>();
  for (const l of lines) {
    const m = /^\s*"?([a-z][^:\t]{1,40}?)\s*(?::\s|:?\t|\s{3,})\s*(\S.*?)[\s",]*$/i.exec(l);
    if (m) said.set(m[1].toLowerCase(), (said.get(m[1].toLowerCase()) ?? new Set()).add(m[2]));
  }
  const one = (key: string) => (said.get(key)?.size === 1 ? [...said.get(key)!][0] : "");
  const hitachi = /\b(?:F|U|UH)-?\d{4}\b/.exec(one("model"))?.[0];
  const cary = /^cary\b.*/i.exec(one("instrument"))?.[0];
  if (!hitachi && !cary) return undefined;
  /** The unit stands behind the number, or in the name of the setting. */
  const amount = (keys: string[], unit: string): string | undefined => {
    const v = keys.map(one).map((s) => /^([\d.]+)\s*([a-z/]*)$/i.exec(s)).find((m) => m && Number(m[1]) > 0 && (m[2] === "" || m[2] === unit));
    return v ? `${Number(v[1])} ${unit}` : undefined;
  };
  const [into, out] = [amount(["ex slit", "ex. slit (nm)"], "nm"), amount(["em slit", "em. slit (nm)"], "nm")];
  const all: Recorded = {
    instrument: hitachi ? `Hitachi ${hitachi}` : cary,
    scan: amount(["scan speed", "scan rate (nm/min)"], "nm/min"),
    interval: amount(["em sampling interval", "sampling interval", "data interval (nm)"], "nm"),
    averaging: amount(["averaging time (s)", "ave. time (sec)", "ave. time (s)"], "s"),
    bandwidth: amount(["sbw (nm)"], "nm"),
    slits: into && out ? (into === out ? into : `${into} for excitation and ${out} for emission`) : undefined,
    response: amount(["response"], "s"),
  };
  return Object.fromEntries(Object.entries(all).filter(([, v]) => v !== undefined));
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
