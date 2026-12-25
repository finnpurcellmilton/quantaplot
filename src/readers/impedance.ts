import type { Recorded, Spectrum } from "../core/types";
import { baseName } from "./columns";
import { mended } from "./electrode";
import { isNumeral, numberFrom, surelyIn, type Mark } from "./numbers";
import { distinct, isQuantity, type OfferSet } from "./sets";
import type { Grid } from "./table";

/*
 * Impedance spectra in tables: a column of frequencies, and beside it the real and the imaginary part, or the size and
 * the phase. Every program calls them by other names, and some write the imaginary part without its minus sign.
 */

type Role = "f" | "re" | "im" | "size" | "phase" | "e";
interface Column {
  role: Role;
  /** What its values are multiplied by, for Hz, ohms and degrees. It is negative for \u2212Z\u2033 and a negative phase. */
  by: number;
  /** For each cm\u00b2 of the electrode. */
  dense?: boolean;
}

const PREFIX: Record<string, number> = { G: 1e9, M: 1e6, k: 1e3, K: 1e3, m: 1e-3, u: 1e-6, "\u00b5": 1e-6, "\u03bc": 1e-6 };
const OHM = /([GMkKmu\u00b5\u03bc])?\s*(ohms?|\u03a9|\u2126)/i;

/** What a column holds by its title, or null for one that isn't of an impedance. */
export function columnOf(title: string): Column | null {
  const t = title.replace(/[\u2032\u2018\u2019\u00b4`]/g, "'").replace(/[\u2033\u201c\u201d]/g, "''").replace(/"/g, "''").replace(/[\u2212\u2010-\u2013]/g, "-").replace(/[_^{}<>\\]/g, "").trim();
  const ohm = OHM.exec(t);
  const unit = { by: ohm?.[1] ? PREFIX[ohm[1]] : 1, ...(ohm && /cm\s*2|cm\u00b2|sq/i.test(t.slice(ohm.index)) && { dense: true }) };
  // "Re(Y)" is that of an admittance, and "Re(Zce)" belongs to the counter electrode
  const of = /^[-\s]*(re|im|real|imag|phase|abs|arg)\s*\(\s*([^)]*?)\s*\)/i.exec(t);
  if (of && /[a-z]/i.test(of[2]) && !/^(z|ohms?|deg|rad|[GMkm]?\u03a9)$/i.test(of[2])) return null;
  // the unit, and letters such as those of ZPlot in brackets, say nothing about what it is
  let b = t.replace(/\s*\/\s*(?!z)[^/]*$/i, "").replace(/\s*[([](?!\s*(z|re|im)\b)[^()[\]]*[)\]]?\s*$/i, "").replace(/,.*$/, "").toLowerCase();
  if (/^(applied )?(frequency|freq\.?|frequenz|fr\u00e9quence|frecuencia|f)$/.test(b.trim())) return { role: "f", by: /\brad\b/i.test(t) ? 1 / (2 * Math.PI) : /\bk\s*hz/i.test(t) ? 1e3 : /\bM\s*Hz/.test(t) ? 1e6 : 1 };
  if (/^(\u03c9|omega|angular frequency)$/.test(b.trim())) return { role: "f", by: 1 / (2 * Math.PI) };
  if (/^(ewe|e|edc|vdc|dc potential|potential|e ?dc)$/.test(b.trim())) return /^e$/.test(b.trim()) && !/v\b/i.test(t) ? null : { role: "e", by: /\bmV\b/.test(t) ? 1e-3 : 1 };
  const minus = /^(-|neg\.?(ative)?\s*|minus\s*)/.exec(b);
  if (minus) b = b.slice(minus[0].length);
  b = b.replace(/[\s.()[\]]/g, "").replace(/^of|cell$|part$/g, "");
  const sign = minus ? -1 : 1;
  if (/^(z''|zimg?|zimag(inary)?|imz|im|imag|imaginary(z|impedance)?|imagz|zi|impedanceimag(inary)?|imag(inary)?impedance|x)$/.test(b)) return b === "x" && !ohm ? null : { role: "im", ...unit, by: unit.by * sign };
  if (/^(z'|zre(al)?|rez|re|real(z|impedance)?|zr|impedancereal|realimpedance|r)$/.test(b)) return b === "r" && !ohm ? null : { role: "re", ...unit, by: unit.by * sign };
  if (/^(\|z\||z|\|impedance\||impedance(modulus|magnitude)?|zmod(ulus)?|modz|modulus|zmag|magz|absz|magnitude(z)?)$/.test(b)) return { role: "size", ...unit };
  if (/^(phase(angle|shift)?z?|zphz|zphase|phaseofz|phasezdeg|theta|\u03b8|\u03c6|\u03d5|phi|argz)$/.test(b)) return { role: "phase", by: (/\brad/i.test(t) ? 180 / Math.PI : 1) * sign };
  return null;
}

/** The columns of one spectrum in a table. */
interface Places {
  f: number;
  re?: number;
  im?: number;
  size?: number;
  phase?: number;
  e?: number;
  /** Another column of frequencies, for the second of the two, which has to say the same. */
  again?: number;
}

/** Which columns belong together. Several spectra can stand beside one another, and share their frequencies or not. */
function placesIn(columns: (Column | null)[]): Places[] {
  const roles = columns.map((c) => c?.role);
  const several = roles.filter((r) => r === "f").length > 1;
  // where each spectrum has frequencies after its values, they are found from the other end
  if (several && roles.findIndex((r) => r && r !== "f" && r !== "e") < roles.indexOf("f")) {
    const last = columns.length - 1;
    const turned = walk(columns.slice().reverse());
    return turned.map((p) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v === undefined ? v : last - v])) as unknown as Places).reverse();
  }
  return walk(columns);
}

const OTHER: Partial<Record<Role, Role>> = { re: "im", im: "re", size: "phase", phase: "size" };
function walk(columns: (Column | null)[]): Places[] {
  const out: Places[] = [];
  let f = -1;
  let again: number | undefined;
  let e: number | undefined;
  let open: Partial<Places> = {};
  const done = () => {
    if (f >= 0 && open.re !== undefined && open.im !== undefined) out.push({ f, re: open.re, im: open.im, e, again });
    else if (f >= 0 && open.size !== undefined && open.phase !== undefined) out.push({ f, size: open.size, phase: open.phase, e, again });
    open = {};
    again = undefined;
  };
  // frequencies can also stand after what was measured at them
  const single = columns.filter((c) => c?.role === "f").length === 1;
  if (single) f = columns.findIndex((c) => c?.role === "f");
  columns.forEach((c, i) => {
    if (!c) return;
    if (c.role === "f") {
      if (single) return;
      // tables of pairs repeat the frequencies for the second of the two
      const [half, ...more] = Object.keys(open) as Role[];
      const next = columns.slice(i + 1).find(Boolean)?.role;
      if (f >= 0 && half && !more.length && next === OTHER[half]) again = i;
      else {
        done();
        f = i;
      }
    } else if (c.role === "e") e ??= i;
    else {
      if (open[c.role] !== undefined) done();
      open[c.role] = i;
    }
  });
  done();
  return out;
}

interface Made {
  name: string;
  detail: string;
  f: number[];
  re: number[];
  /** The negative of the imaginary part. */
  im: number[];
  dense: boolean;
  /** The mean potential, for telling spectra of one series apart. */
  at?: number;
  warnings: string[];
}

const mean = (v: number[]): number => v.reduce((a, b) => a + b, 0) / v.length;
/** Fewer readings than this are no spectrum. */
const FEWEST = 4;
/** And fewer than this don\u2019t show that a new one begins. */
const RUN = 5;

/** Where new spectra begin in a column of frequencies: it jumps back to the other end, or turns and goes back. */
export function beginnings(f: ArrayLike<number>): number[] {
  const out = [0];
  let way = 0;
  const step = (i: number) => (i > 0 && i < f.length ? Math.log(f[i] / f[i - 1]) : 0);
  for (let i = 1; i < f.length; i++) {
    const s = step(i);
    if (Math.abs(s) < 1e-6) continue;
    const back = way !== 0 && Math.sign(s) === -way && i - out.at(-1)! >= RUN;
    const turns = Array.from({ length: RUN - 1 }, (_, k) => step(i + 1 + k)).every((q) => Math.sign(q) === Math.sign(s));
    if (back && (Math.abs(s) > Math.log(3) || turns)) {
      out.push(i);
      way = 0;
      // after a jump the frequencies go the same way as before
      if (Math.abs(s) <= Math.log(3)) way = Math.sign(s);
    } else if (!way || (turns && Math.abs(s) <= Math.log(3))) way = Math.sign(s);
  }
  return out;
}

const FLIPPED = "The file calls the imaginary part Z\u2033, but its values are above zero, as those of \u2212Z\u2033 are for a capacitor. They were taken as \u2212Z\u2033.";

/** The spectra in these columns of numbers. */
function made(p: Places, columns: (Column | null)[], values: (c: number) => number[], name: string, detail: string): Made[] {
  const read = (c: number) => values(c).map((v) => v * columns[c]!.by);
  const f = read(p.f);
  if (p.again !== undefined) {
    const same = read(p.again);
    if (f.some((v, i) => Number.isFinite(v) !== Number.isFinite(same[i]) || Math.abs(v - same[i]) > 1e-3 * v)) return [];
  }
  // a longer pair of columns is of something else, such as a fit
  const [there, stray] = [true, false].map((has) => read(p.re ?? p.size!).filter((v, i) => Number.isFinite(v) && Number.isFinite(f[i]) === has).length);
  if (stray > 0.1 * there) return [];
  const warnings: string[] = [];
  let re: number[];
  let im: number[];
  if (p.re !== undefined) {
    [re, im] = [read(p.re), read(p.im!).map((v) => -v)];
    const [up, down] = [im.filter((v, i) => f[i] > 0 && v > 0).length, im.filter((v, i) => f[i] > 0 && v < 0).length];
    if (columns[p.im!]!.by > 0 && down > 0.7 * (up + down)) {
      im = im.map((v) => -v);
      warnings.push(FLIPPED);
    }
  } else {
    const [size, phase] = [read(p.size!), read(p.phase!)];
    // a phase is written with either sign as well
    const flip = phase.filter((v) => v > 0).length > 0.7 * phase.filter((v) => v !== 0).length ? 1 : -1;
    re = size.map((v, i) => v * Math.cos((phase[i] * Math.PI) / 180));
    im = size.map((v, i) => flip * v * Math.sin((phase[i] * Math.PI) / 180));
  }
  const good = f.flatMap((v, i) => (v > 0 && Number.isFinite(re[i]) && Number.isFinite(im[i]) && (re[i] !== 0 || im[i] !== 0) ? [i] : []));
  const [F, e] = [good.map((i) => f[i]), p.e === undefined ? undefined : read(p.e)];
  const from = beginnings(F);
  const all = from.flatMap((a, k): Made[] => {
    const mine = good.slice(a, from[k + 1]);
    if (mine.length < FEWEST) return [];
    const at = e && mean(mine.map((i) => e[i]));
    return [{ name, detail, f: mine.map((i) => f[i]), re: mine.map((i) => re[i]), im: mine.map((i) => im[i]), dense: columns[p.re ?? p.size!]!.dense === true, ...(Number.isFinite(at) && { at }), warnings }];
  });
  if (all.length < 2) return all;
  // spectra of a series are often taken at one potential after another
  const volts = all.map((m) => m.at?.toFixed(2));
  const byVolts = volts.every((v) => v !== undefined) && new Set(volts).size === all.length;
  return all.map((m, i) => ({ ...m, name: byVolts ? `${m.name}, ${volts[i]!.replace("-", "\u2212")} V` : `${m.name} (${i + 1})`, detail: `${m.detail} ${i + 1}`.trim() }));
}

/** An impedance spectrum, with its readings from the lowest real part to the highest, as traces are kept. */
export function impedanceSpectrum(m: { name: string; f: ArrayLike<number>; re: ArrayLike<number>; /** \u2212Z\u2033 */ im: ArrayLike<number>; dense?: boolean; warnings?: string[] }, source: string, recorded?: Recorded): Spectrum {
  const at = Array.from({ length: m.f.length }, (_, i) => i).filter((i) => m.f[i] > 0 && Number.isFinite(m.re[i]) && Number.isFinite(m.im[i])).sort((a, b) => m.re[a] - m.re[b]);
  const take = (v: ArrayLike<number>) => Float64Array.from(at, (i) => v[i]);
  return { name: m.name, source, kind: "eis", x: take(m.re), y: take(m.im), hertz: take(m.f), xUnit: "ohm", yUnit: m.dense ? "ohm cm2" : "ohm", ...(recorded && { recorded }), warnings: m.warnings ?? [] };
}

/* ---------- text ---------- */

const unquoted = (c: string): string => c.trim().replace(/^"(.*)"$/s, "$1").replace(/""/g, '"').trim();
const byComma = (l: string): string[] => (l.includes('"') ? [...l.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].slice(0, -1).map((m) => unquoted(m[1])) : l.split(",").map(unquoted));
const SPLIT: Record<string, (l: string) => string[]> = { "\t": (l) => l.split("\t").map(unquoted), ";": (l) => l.split(";").map(unquoted), ",": byComma, " ": (l) => l.trim().split(/\s+/).map(unquoted) };

/** Files that OpenReadout knows better. */
const OTHERS = /^\s*EC-Lab ASCII FILE|^EXPLAIN\s/i;
const HEAD = /freq|\bhz\b|\u03c9|omega|(^|["\t;,\s])f\s*[/([]/i;

/** Impedance spectra in a text file, or null where it is something else. */
export function readImpedanceText(all: string, source: string): Spectrum[] | null {
  const text = all.replace(/^\ufeff/, "");
  if (OTHERS.test(text.slice(0, 200))) return null;
  const top = text.slice(0, 200000);
  if (!HEAD.test(top)) return untitled(text, source);
  // some programs end every line twice
  const lines = text.split(/[\r\n]+/);
  const base = baseName(source);
  const out: Made[] = [];
  let looked = 0;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].length > 4000 || !HEAD.test(lines[i])) continue;
    if (++looked > 400) break;
    const t = tableAt(lines, i, base, out.length);
    if (!t) continue;
    out.push(...t.made);
    i = t.end - 1;
  }
  if (!out.length) return untitled(text, source);
  const recorded = recordedIn(top);
  const names = out.map((m) => m.name);
  return out.map((m, i) => impedanceSpectrum({ ...m, name: names.indexOf(m.name) === names.lastIndexOf(m.name) ? m.name : `${m.name} (${names.slice(0, i + 1).filter((n) => n === m.name).length})` }, source, recorded));
}

function recordedIn(top: string): Recorded | undefined {
  const chi = /^\s*Instrument Model:\s*CHI?\s*(\w+)/im.exec(top);
  return chi ? { instrument: `CH Instruments CHI${chi[1]}` } : undefined;
}

/** The table under the titles on this line, if they are those of an impedance. */
function tableAt(lines: string[], at: number, base: string, before: number): { made: Made[]; end: number } | null {
  // VersaStudio writes "Definition=" before its titles
  const titles = lines[at].replace(/^\s*\w+=/, "");
  let first = at + 1;
  const numbers = (sep: string, l: string) => SPLIT[sep](l).filter((c) => c !== "" && isNumeral(c) && !(sep === "," && c.includes(" "))).length;
  // a line of units or of dashes can stand between them, and in files of ZPlot the end of the comments
  while (first < lines.length && first <= at + 4 && !["\t", ";", ",", " "].some((s) => numbers(s, lines[first]) >= 3)) first++;
  if (first >= lines.length || first > at + 4) return null;
  const sep = ["\t", ";", ",", " "].find((s) => numbers(s, lines[first]) >= 3)!;
  const wide = SPLIT[sep](lines[first]).filter((c, i, l) => c !== "" || i < l.length - 1).length;
  const whole = unquoted(titles);
  const units = first > at + 1 ? SPLIT[sep](lines[at + 1]) : [];
  const read = [SPLIT[sep](titles), whole.split(/\s{2,}|\t/), mended(whole.split(/\s+/), wide)].map((cells) => ({ cells, places: placesIn(cells.map((c, i) => columnOf(units[i] && !/[([/]/.test(c) ? `${c} (${units[i].replace(/[()[\]]/g, "")})` : c))) }));
  const best = read.find((r) => r.places.length && r.cells.filter(Boolean).length <= wide + 1);
  if (!best) return null;
  const columns = best.cells.map((c, i) => columnOf(units[i] && !/[([/]/.test(c) ? `${c} (${units[i].replace(/[()[\]]/g, "")})` : c));
  const needed = [...new Set(best.places.flatMap((p) => Object.values(p).filter((v) => v !== undefined)))];
  const rows: string[][] = [];
  let end = first;
  for (; end < lines.length; end++) {
    const cells = SPLIT[sep](lines[end]);
    if (needed.filter((c) => isNumeral(cells[c] ?? "")).length < Math.min(3, needed.length)) break;
    rows.push(cells);
  }
  const mark: Mark = sep === "," ? "." : (surelyIn(rows.slice(0, 400).flatMap((r) => needed.map((c) => r[c] ?? ""))) ?? ".");
  const values = (c: number) => rows.map((r) => (isNumeral(r[c] ?? "") ? numberFrom(r[c], mark) : NaN));
  const many = best.places.length > 1;
  // a line of names can stand over the titles
  const over = at > 0 ? SPLIT[sep](lines[at - 1]) : [];
  const names = best.places.map((p) => {
    const first = Math.min(...[p.f, p.re, p.im, p.size, p.phase].filter((c) => c !== undefined));
    // over the first of its columns, or before them
    return over.slice(0, first + 1).findLast(Boolean) ?? "";
  });
  const named = sep !== " " && over.length > 2 && Math.abs(over.length - wide) <= 1 && names.every((n) => /\p{L}/u.test(n) && !isNumeral(n) && !columnOf(n)) && new Set(names).size === names.length;
  const found = best.places.flatMap((p, k) => made(p, columns, values, named ? names[k] : many ? `${base} ${k + 1}` : base, `table ${before + 1}`));
  return found.length ? { made: found, end } : null;
}

/** Three columns without titles, whose first one goes through frequencies in even steps on a logarithmic scale. */
function untitled(text: string, source: string): Spectrum[] | null {
  const lines = text.slice(0, 400000).split(/[\r\n]+/).filter((l) => l.trim());
  if (lines.length < 10 || lines.length > 5000) return null;
  const sep = ["\t", ";", ",", " "].find((s) => SPLIT[s](lines[0]).length === 3);
  if (!sep) return null;
  const rows = lines.map(SPLIT[sep]);
  if (!rows.every((r) => r.length === 3 && r.every(isNumeral))) return null;
  const mark: Mark = sep === "," ? "." : (surelyIn(rows.flat()) ?? ".");
  const [f, re, im] = [0, 1, 2].map((c) => rows.map((r) => numberFrom(r[c], mark)));
  if (!f.every((v) => v > 0) || Math.abs(Math.log10(f[0] / f.at(-1)!)) < 2) return null;
  const steps = f.slice(1).map((v, i) => Math.log(v / f[i]));
  const usual = mean(steps);
  const even = steps.filter((s) => Math.abs(s / usual - 1) < 0.15).length > 0.85 * steps.length;
  const share = (v: number[], of: (q: number) => boolean) => v.filter(of).length / v.length;
  // nothing else that comes in three such columns has a third one below zero
  const below = share(im, (v) => v < 0) > 0.6;
  if (!even || share(re, (v) => v > 0) < 0.95 || !(below || /eis|imped|nyquist|bode/i.test(source))) return null;
  return [impedanceSpectrum({ name: baseName(source), f, re, im: im.map((v) => (below ? -v : v)), warnings: ["The columns of this file have no titles. They were taken as the frequency in Hz, Z\u2032 and Z\u2033 in \u03a9, because the first one goes through even steps on a logarithmic scale."] }, source)];
}

/* ---------- sheets ---------- */

/** Impedance spectra in the sheets of a workbook or project. */
export function impedanceSets(grids: Grid[], source: string): { sets: OfferSet[]; taken: Set<Grid> } {
  const taken = new Set<Grid>();
  const sets = grids.flatMap((g): OfferSet[] => {
    const long = Math.max(0, ...g.columns.map((c) => c.length));
    for (let r = 0; r < Math.min(long, 60); r++) {
      const cells = g.columns.map((c) => (typeof c[r] === "string" ? (c[r] as string).trim() : ""));
      if (!cells.some((c) => columnOf(c)?.role === "f")) continue;
      const below = g.columns.map((c) => (typeof c[r + 1] === "string" ? (c[r + 1] as string).trim() : ""));
      const columns = cells.map((c, i) => columnOf(c && below[i] && !/[([/]/.test(c) ? `${c} (${below[i].replace(/[()[\]]/g, "")})` : c));
      const places = placesIn(columns);
      if (!places.length) continue;
      const values = (c: number) => Array.from({ length: long - r - 1 }, (_, i) => { const v = g.columns[c][r + 1 + i]; return typeof v === "number" ? v : NaN; });
      const found = places.flatMap((p, k) => {
        // the name of a sample stands over its columns, or under their titles
        const near = [p.re ?? p.size!, p.im ?? p.phase!, p.f].flatMap((c) => [...Array.from({ length: r }, (_, i) => g.columns[c][r - 1 - i]), g.columns[c][r + 1], g.columns[c][r + 2]]).filter((v): v is string => typeof v === "string" && v.trim() !== "");
        const said = near.map((v) => v.trim()).find((v) => !isQuantity(v) && !columnOf(v) && !OHM.test(v) && !/^\s*(k|M)?Hz\s*$|^\u00b0$|^deg/i.test(v));
        return made(p, columns, values, said ?? (grids.length > 1 ? g.title : baseName(source)), `${g.title} ${k + 1}`);
      });
      if (!found.length) continue;
      taken.add(g);
      return [{ kind: "sheet", title: g.title, about: "Impedance", offers: distinct(found.map((m) => ({ name: m.name, detail: m.detail, points: m.f.length, read: () => impedanceSpectrum(m, source) }))) }];
    }
    return [];
  });
  return { sets, taken };
}
