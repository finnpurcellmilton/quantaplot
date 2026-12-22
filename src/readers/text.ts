import { ReadError, tidy, type Kind, type Recorded, type Spectrum, type XUnit } from "../core/types";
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

function unitOf(header: string): XUnit | null {
  const h = header.toLowerCase();
  if (/raman/.test(h)) return "raman";
  if (/cm\s*\^?\{?[-\u2212\u207b]\s*[1\u00b9]|1\/cm|wavenumber/.test(h)) return "cm-1";
  if (/\bev\b|energy/.test(h)) return "eV";
  if (/\bnm\b|nanomet|wavelength|lambda/.test(h)) return "nm";
  if (timeScale(h) !== null) return "ns";
  return null;
}

/** How many ns one unit of a time column is, or null when the header doesn't name a time unit. */
function timeScale(header: string): number | null {
  const h = header.toLowerCase();
  if (/\bns\b|nanosec/.test(h)) return 1;
  if (/\bps\b|picosec/.test(h)) return 1e-3;
  if (/(^|[^a-z])[u\u00b5\u03bc]s\b|microsec/.test(h)) return 1e3;
  if (/\bms\b|millisec/.test(h)) return 1e6;
  if (/\btime\b.*\b(s|sec|seconds?)\b/.test(h)) return 1e9;
  return null;
}

/** Names people give the trace of the light pulse itself. */
const PROMPT = /\b(irf|prompt|instrument(al)? response|lamp|scatter(er)?|ludox)\b/i;
const decayKind = (name: string): Kind => (PROMPT.test(name.replace(/_/g, " ")) ? "irf" : "decay");

function kindOf(header: string): Kind {
  const h = header.toLowerCase();
  if (/^g[\s_-]*(value|factor)?$/.test(h)) return "g";
  if (/mdeg|circular|\bcd\b/.test(h)) return "cd";
  if (/\bht\b/.test(h)) return "ht";
  if (/%\s*t\b|transmi/.test(h)) return "transmittance";
  if (/%\s*r\b|reflect/.test(h)) return "reflectance";
  if (/\babs|absorb|optical density|\bo\.?d\.?\b|^a$|^au$/.test(h)) return "absorption";
  if (/excitation/.test(h)) return "excitation";
  if (/\bint|counts|\bcps\b|fluor|emission|lumin|\bpl\b|\bs1\b/.test(h)) return "emission";
  return "other";
}

/** The laser that times FTIR readings, in cm⁻¹. Steps are this divided by a power of two, such as 0.9642 or 1.9285. */
const LASER = 15798;

function guessUnit(x: Float64Array): XUnit {
  const n = x.length;
  const [lo, hi] = [x[0], x[n - 1]];
  if (hi > 3300 && hi <= 8000 && lo >= 150 && lo < 2500) return "cm-1";
  const step = (hi - lo) / (n - 1);
  const halvings = Math.log2(LASER / step);
  const even = n > 20 && Math.abs(x[1] - x[0] - step) < 0.02 && Math.abs(x[n >> 1] - lo - step * (n >> 1)) < 0.02;
  if (even && lo >= 150 && hi <= 8000 && step > 0.1 && Math.abs(halvings - Math.round(halvings)) < 0.001) return "cm-1";
  if (lo >= 150 && hi <= 3300) return "nm";
  if (lo >= 0.2 && hi <= 8) return "eV";
  return "other";
}

/** Infrared exports often have no titles. Percentages run up to about 100, and absorbances to a few. */
function guessInfrared(y: Float64Array): Kind {
  const s = Float64Array.from(y).sort();
  const [low, middle, high] = [0.01, 0.5, 0.99].map((q) => s[Math.floor(q * (s.length - 1))]);
  if (high > 10 && high <= 125 && low > -10 && middle > high / 4) return "transmittance";
  return high <= 6 && low > -2 ? "absorption" : "other";
}

const strictlyMonotonic = (a: number[]) => {
  const v = a.filter(Number.isFinite);
  if (v.length < 3) return false;
  const up = v[1] > v[0];
  return v.every((y, i) => i === 0 || (up ? y > v[i - 1] : y < v[i - 1]));
};

const baseName = (f: string) => f.replace(/\.[^.]+$/, "");

export function readText(text: string, source: string): Spectrum[] {
  const lines = text.replace(/^\ufeff/, "").split(/\r\n|\n|\r/);
  if (/^TITLE\t/.test(lines[0]) && lines.some((l) => l.trim() === "XYDATA")) return readJascoText(lines, source);
  const cal = lines.slice(0, 80).map((l) => /time calibration\s*[:=]\s*([\d.eE+-]+)\s*(ns|sec)\/ch/i.exec(l)).find(Boolean);
  if (cal) return readDecay(lines, Number(cal[1]) * (cal[2].toLowerCase() === "ns" ? 1 : 1e9), source);

  const block = findBlock(lines);
  if (!block) throw new ReadError("No columns of numbers were found in this file.");
  const { split, comma } = block.layout;
  const rows = lines.slice(block.start, block.end).filter((l) => l.trim() !== "").map((l) => split(l).map((c) => toNumber(c, comma)));
  const width = Math.max(...rows.map((r) => r.length));
  const col = Array.from({ length: width }, (_, c) => rows.map((r) => r[c] ?? NaN));
  const used = col.map((c) => c.some(Number.isFinite));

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

  const make = (cx: number, cy: number, name: string): Spectrum => {
    const { x, y } = tidy(col[cx], col[cy]);
    const said = unitOf(text1(cx));
    if (said === "ns") {
      const by = timeScale(text1(cx))!;
      const own = name || baseName(source);
      return { x: x.map((v) => v * by), y, name: own, source, kind: decayKind(`${own} ${text1(cy)}`), xUnit: said, yUnit: "", warnings: [] };
    }
    const xUnit = said ?? guessUnit(x);
    const kind = kindOf(text1(cy));
    return {
      x,
      y,
      name: name || baseName(source),
      source,
      kind: kind === "other" && xUnit === "cm-1" ? guessInfrared(y) : kind,
      xUnit,
      xUnitGuessed: said === null,
      yUnit: "",
      warnings: [],
    };
  };

  const out: Spectrum[] = [];
  if (pairs) {
    for (const c of even) out.push(make(c, c + 1, over[c] || over[c + 1] || ""));
  } else {
    const ys = col.map((_, c) => c).filter((c) => c > 0 && used[c]);
    for (const c of ys) {
      // a column headed only "Abs" says what it is, not which sample
      const label = ys.length > 1 ? text1(c) : "";
      const own = over[c] || (label && kindOf(label) !== "other" ? `${baseName(source)} (${label})` : label) || (ys.length === 1 ? over[0] : "");
      out.push(make(0, c, own || (ys.length > 1 ? `${baseName(source)} ${c}` : "")));
    }
  }
  const good = out.filter((s) => s.x.length > 1);
  if (!good.length) throw new ReadError("No columns of numbers were found in this file.");
  return checkG(good);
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
