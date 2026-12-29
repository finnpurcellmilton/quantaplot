import { condenses, GASES, gasFrom, MMOL, type Sorption } from "../core/adsorption";
import { rescaled } from "../core/process";
import { sweepsIn, type Sweep } from "../core/sweeps";
import { ReadError, tidy, type Recorded, type Spectrum } from "../core/types";
import { baseName } from "./columns";
import { numberFrom, surelyIn, type Mark } from "./numbers";
import { distinct, isQuantity, type OfferSet } from "./sets";
import { cellsOf } from "./sizer";
import type { Grid } from "./table";
import { missing } from "./trouble";

/*
 * Gas adsorption: files of Micromeritics (.smp) and Quantachrome (.qps), reports and tables of both and of BELSORP, 3P and Anton
 * Paar, and the open formats AIF and that of the database of NIST. All are first brought into one form, and `isotherm` does the rest.
 */

/** One reading: pressures in kPa or relative to saturation, and the gas taken up in cm\u00b3(STP) for each gram. */
interface Reading {
  p?: number;
  rel?: number;
  p0?: number;
  y: number;
  /** While the pressure was lowered, where the file says which way it went. */
  down?: boolean;
}

interface Measured {
  name: string;
  detail: string;
  gas: Sorption;
  recorded: Recorded;
  readings: Reading[];
  /** The file has no mass, so the amounts are those of the whole sample. */
  whole?: boolean;
}

/** How many kPa one of these is. */
const PRESSURE: [RegExp, number][] = [[/\bMPa\b/, 1000], [/\bhPa\b/i, 0.1], [/\bkPa\b/i, 1], [/\bPa\b/, 0.001], [/\bmbar\b/i, 0.1], [/\bbar\b/i, 100], [/\b(torr|mm\s?hg)\b/i, 0.133322368], [/\batm\b/i, 101.325], [/\bpsia?\b/i, 6.894757]];
const pressureIn = (title: string): number | undefined => PRESSURE.find(([r]) => r.test(title))?.[1];

/** How many cm\u00b3(STP) one of these is. Masses of gas need to know which gas it is. */
function amountIn(title: string, gas: string | undefined): number | undefined {
  const s = title.replace(/\s+/g, " ");
  const heavy = gas && Object.hasOwn(GASES, gas) ? MMOL / GASES[gas].mass : undefined;
  if (/mmol|mol ?(\/|\u00b7)? ?kg/i.test(s)) return MMOL;
  if (/\bmol\b|\/mol/i.test(s)) return 1000 * MMOL;
  if (/mg ?\/ ?g|mg g/i.test(s)) return heavy;
  if (/wt\.? ?%|\bg ?\/ ?g\b|% ?\(?mass/i.test(s)) return heavy && heavy * (/%/.test(s) ? 10 : 1000);
  return /cm|cc|m[lL]\b|STP|\bL ?\/ ?kg/i.test(s) ? 1 : undefined;
}

const known = (s: Sorption): Sorption => Object.fromEntries(Object.entries(s).filter(([, v]) => (typeof v === "number" ? Number.isFinite(v) && v > 0 : v)));
const highest = (v: number[]): number => v.reduce((a, b) => Math.max(a, b), -Infinity);

/** The way up and the way down. The last reading on the way up is where the way down starts. */
function branches(list: { x: number; y: number; down?: boolean }[]): Sweep[] | null {
  const way = (some: { x: number; y: number }[], down: boolean): Sweep => ({ ...tidy(some.map((q) => q.x), some.map((q) => q.y)), down });
  let top = 0;
  list.forEach((q, i) => q.x > list[top].x && (top = i));
  if (list.some((q) => q.down !== undefined)) {
    const [up, back] = [list.filter((q) => !q.down), list.filter((q) => q.down)];
    if (!back.length) return null;
    if (!up.length) return [way(back, true)];
    const start = up.reduce((a, b) => (b.x > a.x ? b : a));
    return [way(up, false), way(highest(back.map((q) => q.x)) < start.x * 0.99999 ? [start, ...back] : back, true)];
  }
  const all = sweepsIn(list.map((q) => q.x), list.map((q) => q.y));
  if (all && all.length > 2) return all;
  const back = list.slice(top);
  if (back.length < 3 || back[back.length - 1].x > 0.98 * list[top].x) return null;
  return top < 2 ? [way(back, true)] : [way(list.slice(0, top + 1), false), way(back, true)];
}

/** What the page shows of a measurement: against the relative pressure where the gas can turn into a liquid, and in kPa where it can\u2019t. */
function isotherm(m: Measured, source: string): Spectrum | null {
  const gas = known(m.gas);
  const warnings: string[] = [];
  const absolute = m.readings.some((r) => r.p !== undefined);
  const saturated = (r: Reading) => r.p0 ?? gas.p0;
  const rel = (r: Reading) => r.rel ?? (r.p !== undefined && saturated(r) ? r.p / saturated(r)! : NaN);
  const top = highest(m.readings.map(rel).filter((v) => v <= 1.5));
  const liquid = condenses(gas);
  const relative = top > 0 && ((liquid ?? (!absolute || top > 0.35)) || (!absolute && top <= 0.2));
  // the program of some instruments divides by 1 atm where a gas has no saturation pressure. Of a real one, they reach a few percent.
  const byAtm = !relative && !absolute && top > 0.2;
  const list = m.readings.map((r) => ({ x: relative ? rel(r) : byAtm ? r.rel! * 101.325 : (r.p ?? (r.rel ?? NaN) * (saturated(r) ?? NaN)), y: r.y, down: r.down })).filter((r) => r.x >= 0 && Number.isFinite(r.x) && Number.isFinite(r.y) && !(relative && r.x > 1.5));
  if (list.length < 3 || list.every((q) => q.y === 0) || !(highest(list.map((q) => q.x)) > 0)) return null;
  if (byAtm) warnings.push(`This file gives pressures of ${gas.gas && Object.hasOwn(GASES, gas.gas) ? GASES[gas.gas].name : "this gas"} relative to 1 atm, because the gas can\u2019t turn into a liquid at ${gas.temperature?.toFixed(0)} K. They are in kPa here.`);
  if (m.whole) warnings.push("This file doesn\u2019t say how much sample there was, so amounts are those of the whole sample and not of each gram.");
  if (!gas.p0) {
    const p0 = m.readings.flatMap((r) => r.p0 ?? (r.p && r.rel ? r.p / r.rel : [])).sort((a, b) => a - b);
    if (p0.length) gas.p0 = Number(p0[p0.length >> 1].toPrecision(6));
  }
  if (!relative) delete gas.p0;
  // the same solid is often measured with several gases, or at several temperatures
  const named = gas.gas && gas.gas !== "N2" && Object.hasOwn(GASES, gas.gas) ? GASES[gas.gas] : undefined;
  const lacks = (word: string) => !new RegExp(`(^|[^A-Za-z])${word}(?![a-z0-9])`, "i").test(m.name);
  const kelvins = gas.temperature === undefined ? "" : `${Math.round(gas.temperature)} K`;
  const about = named ? [lacks(gas.gas!) && lacks(named.name) && named.formula, kelvins && !m.name.includes(String(Math.floor(gas.temperature!))) && !m.name.includes(kelvins.slice(0, -2)) && kelvins].filter(Boolean) : [];
  const sweeps = branches(list);
  const { x, y } = tidy(list.map((q) => q.x), list.map((q) => q.y));
  return { name: [m.name, ...about].join(", "), source, kind: "iso", x, y, xUnit: relative ? "p/p0" : "kPa", yUnit: m.whole ? "cm3" : "cm3/g", gas, recorded: m.recorded, ...(sweeps && { sweeps }), warnings };
}

/* ---------- tables ---------- */

type Value = number | string | undefined;
const text = (v: Value): string => (v === undefined ? "" : String(v).trim());
/** "4,295E-05", "1 022.29" and "1,022.29" are numbers. "1,022" is one with a decimal comma, unless `mark` says that decimals stand behind a point in this file. */
function number(v: Value, mark?: Mark): number {
  if (typeof v === "number") return v;
  const s = text(v).replace(/[\s\u00a0]/g, "").replace(/^[\u2010-\u2013\u2212]/, "-");
  if (!/^[+-]?[\d.,]+(e[+-]?\d+)?$/i.test(s)) return NaN;
  const own = numberFrom(s, surelyIn([s]) ?? mark ?? (s.includes(".") ? "." : ","));
  return Number.isNaN(own) ? numberFrom(s, ".") : own;
}
/** The number at the front of "594.9649 m\u00b2/g". */
const ledBy = (v: Value, mark?: Mark): number => (typeof v === "number" ? v : number(/^[+-]?[\d\s\u00a0.,]*\d(?:e[+-]?\d+)?/i.exec(text(v))?.[0], mark));
const led = (v: Value): number => ledBy(v);
/** The mark before the decimals in these sheets, where any number shows it. */
const markOf = (grids: Grid[]): Mark | undefined => surelyIn(grids.flatMap((g) => g.columns.flatMap((c) => c.filter((v) => typeof v === "string"))));

const RELATIVE = /^\s*(relative pressure|p\s*\/\s*p[\s_^{]*([o0s\u00b0\u00ba\u2070\u2080]|sat))/i;
const ABSOLUTE = /^\s*((absolute|equilibrium)?\s*pressure\b|p[e]?\s*[/([]\s*(k?pa|mbar|bar|torr|mm\s?hg|hpa|atm|psi)\b)/i;
const SATURATED = /saturat|^\s*p[0o\u00b0\u2080]\b/i;
const TAKEN = /adsorbed|ads\w* (volume|amount|quantity)|uptake|loading|\bSTP\b/i;
/** Beside a relative pressure, fewer words are enough. */
const TAKEN_TOO = /quantity|amount|volume|^\s*[vqn]\s*_?\{?\s*(a|ads)?\b|mmol|mol\s*(\/|g)|cm.{0,4}[3\u00b3]|\bcc\b/i;
const NOT_TAKEN = /dead|free|pore|incremental|cumulative|^\s*vd\b|1\s*\/|\(\s*p|thickness|fitted|dv|error/i;
/** Columns of a BET plot, a t-plot or a list of pore sizes, whose tables hold the isotherm once more or not at all. */
const DERIVED = /^\s*(1|p)\s*\/\s*[[(]?\s*[vqnw]|\/\s*[vqnw]a?\s*\(|p[0\u00b0]\s*-\s*p|thickness|fitted|pore (width|size|diameter)/i;

interface Table {
  row: number;
  rel?: number;
  abs?: number;
  sat?: number;
  taken: number[];
  derived?: boolean;
}

function tablesIn(grid: Grid): Table[] {
  const width = grid.columns.length;
  const rows = Math.max(0, ...grid.columns.map((c) => c.length));
  const out: Table[] = [];
  /** Rows that hold a title of a pressure, which are few. */
  const heads = new Set<number>();
  for (const c of grid.columns) c.forEach((v, r) => typeof v === "string" && v.length < 80 && (RELATIVE.test(v) || ABSOLUTE.test(v)) && heads.add(r));
  for (const row of [...heads].sort((a, b) => a - b)) {
    let now: Table = { row, taken: [] };
    const close = () => {
      if ((now.rel !== undefined || now.abs !== undefined) && now.taken.length && !now.derived) out.push(now);
      now = { row, taken: [] };
    };
    for (let c = 0; c < width; c++) {
      const own = text(grid.columns[c][row]);
      if (own === "|") {
        close();
        continue;
      }
      if (!own || !Number.isNaN(number(own))) continue;
      const v = `${own} ${unitsUnder(grid, c, row, rows)}`.trim();
      if (DERIVED.test(own)) now.derived = true;
      else if (RELATIVE.test(own)) {
        if (now.taken.length || now.rel !== undefined) close();
        now.rel = c;
      } else if (SATURATED.test(own)) now.sat ??= c;
      else if (ABSOLUTE.test(own) && pressureIn(v)) {
        if (now.taken.length) close();
        now.abs ??= c;
      } else if (!NOT_TAKEN.test(own) && (TAKEN.test(v) || (now.rel !== undefined && TAKEN_TOO.test(v))) && (now.rel !== undefined || now.abs !== undefined)) now.taken.push(c);
    }
    close();
  }
  return out;
}

/** Units that stand in rows of their own, between the titles and the numbers. */
function unitsUnder(grid: Grid, c: number, row: number, rows: number): string {
  const out: string[] = [];
  for (let r = row + 1; r < Math.min(rows, row + 4); r++) {
    const v = text(grid.columns[c][r]);
    if (!Number.isNaN(number(v)) || v.length > 30) break;
    out.push(v);
  }
  return out.join(" ");
}

/** The value beside a title such as "Sample mass:", wherever it stands in these sheets. */
function beside(grids: Grid[], title: RegExp, below = 0): Value {
  for (const g of grids) {
    const width = Math.min(g.columns.length, 60);
    for (let c = 0; c < width; c++) {
      const col = g.columns[c];
      for (let r = 0; r < Math.min(col.length, 120); r++) {
        const own = col[r];
        if (typeof own !== "string" || !title.test(own.trim())) continue;
        for (let k = 1; k <= 3; k++) {
          const v = g.columns[c + k]?.[r + below];
          if (text(v) === "|") break;
          if (text(v)) return v;
        }
      }
    }
  }
  return undefined;
}

const MAKERS = /\b(3Flex|ASAP\s?\d{4}(?:\s?Plus)?|TriStar(?:\sII)?(?:\sPlus)?(?:\s\d{4})?|Gemini(?:\s(?:VII|VI|V|III))?(?:\s\d{4})?|AutoPore|ChemiSorb\s\d{4})\b/i;
const micromeritics = (s: string): string | undefined => {
  const m = MAKERS.exec(s)?.[1];
  return m && `Micromeritics ${m}`;
};

const kelvin = (v: Value): number => {
  const n = led(v);
  return /C\s*$/.test(text(v)) && !/K/.test(text(v)) ? n + 273.15 : n;
};
/** "120 \u00b0C, 24 h". */
const dried = (temperature: number, hours: number): string | undefined => (temperature > 0 ? `${Number(temperature.toFixed(0))} \u00b0C${hours > 0 ? `, ${Number(hours.toPrecision(3))} h` : ""}` : undefined);

/** What the head of a report says about the measurement. */
function headOf(grids: Grid[], mark = markOf(grids)): { gas: Sorption; name: string; recorded: Recorded } {
  const said = (title: RegExp, below = 0) => beside(grids, title, below);
  const led = (v: Value) => ledBy(v, mark);
  const gas: Sorption = {
    gas: gasFrom(text(said(/^(analysis )?(adsorptive|adsorbate|gas)\s*:?$/i) ?? (said(/^adsorbate$/i) || nameUnder(grids, /^adsorbate$/i)))),
    temperature: kelvin(said(/^(analysis bath temp\.?|adsorption temperature|bath temp(erature|\.)?|meas\. temp\.\/K)\s*:?$/i)),
    mass: led(said(/^(sample (mass|weight)(\/g)?|weight)\s*:?$/i)),
    p0: led(said(/^saturat(ed|ion) vapou?r pressure\s*:?$/i)),
    bet: led(said(/^bet surface area\s*:?$/i)),
    external: led(said(/^t-plot external surface area\s*:?$/i)),
    micro: led(said(/^t-plot micropore volume\s*:?$/i)),
    volume: led(said(/^total pore volume at/i) ?? said(/^single point adsorption total pore volume of pores\s*$/i, 1)),
  };
  const degas = dried(led(said(/^(degas|outgas) temp(erature|\.)?\s*:?$/i)), led(said(/^(degas|outgas) time\s*:?$/i)));
  if (degas) gas.degas = degas;
  const tops = grids.flatMap((g) => g.columns.slice(0, 12).flatMap((c) => c.slice(0, 12))).filter((v) => typeof v === "string");
  const maker = tops.map((v) => micromeritics(text(v))).find(Boolean);
  const bel = grids.some((g) => g.columns.some((c) => c.slice(0, 40).some((v) => /^\[?adsorption \/ desorption isotherm|^manifold volume$|^wall adsorption correction|^adsorptive cross section area$|^vs\/ml:?$/i.test(text(v)))));
  const nova = text(said(/^instrument\s*:?$/i));
  const instrument = maker ?? (bel ? "MicrotracBEL BELSORP" : /nova|autosorb|quadrasorb/i.test(nova) ? `Quantachrome ${nova}` : undefined);
  const name = text(said(/^(sample( (id|name))?|description|comment\s?1|charge name)\s*:?$/i));
  return { gas, name, recorded: instrument ? { instrument } : {} };
}
/** Some reports give the name of the gas in a part of its own. */
function nameUnder(grids: Grid[], part: RegExp): Value {
  for (const g of grids) {
    const at = g.columns[0]?.findIndex((v) => part.test(text(v))) ?? -1;
    if (at < 0) continue;
    for (let r = at + 1; r < at + 4; r++) if (/^name\s*:?$/i.test(text(g.columns[0][r]))) return g.columns[1]?.[r];
  }
  return undefined;
}

const WAY = /\b(adsorption|desorption|ads|des)\b\.?/i;
/** What stands over a table: the names of samples, and which way the pressure went. */
function over(grid: Grid, t: Table, column: number): string[] {
  const out: string[] = [];
  let from = Math.min(t.rel ?? column, t.abs ?? column);
  // a column that only counts the readings belongs to the table too
  if (from && /^(no|nr|point|index|#)\.?$/i.test(text(grid.columns[from - 1][t.row]))) from--;
  for (let r = t.row - 1; r >= Math.max(0, t.row - 3); r--) {
    let own = "";
    // the title of a table stands over its first column, or over its own
    for (let c = column; c >= from && !own; c--) own = text(grid.columns[c][r]);
    if (own && own !== "|" && Number.isNaN(number(own)) && !/^=+$/.test(own)) out.push(own);
  }
  return out;
}

/** The isotherms in these sheets. */
function measuredIn(grids: Grid[], source: string): { list: Measured[]; from: Set<Grid>; report: boolean } {
  const mark = markOf(grids);
  const head = headOf(grids, mark);
  const report = Boolean(head.gas.gas || head.gas.mass);
  const list: (Measured & { way?: boolean; at: Table; grid: Grid })[] = [];
  const from = new Set<Grid>();
  for (const grid of grids) {
    let tables = tablesIn(grid);
    // a report of Micromeritics has the same readings in a table and in several plots
    const titled = (title: RegExp) => {
      const c = grid.columns.findIndex((col) => col.some((v) => title.test(text(v))));
      const until = c < 0 ? -1 : grid.columns.findIndex((col, i) => i > c && col.some((v) => text(v) === "|"));
      return c < 0 ? [] : tables.filter((t) => t.taken[0] >= c && (until < 0 || t.taken[0] < until));
    };
    const best = [titled(/^isotherm tabular report$/i), titled(/^isotherm linear (absolute )?plot$/i)].find((l) => l.length);
    if (best) tables = best;
    tables.forEach((t, k) => {
      const until = Math.min(...tables.slice(k + 1).filter((o) => o.row > t.row).map((o) => o.row), Math.max(...grid.columns.map((c) => c.length)));
      const [byP, byP0] = [t.abs, t.sat].map((c) => (c === undefined ? undefined : pressureIn(`${text(grid.columns[c][t.row])} ${unitsUnder(grid, c, t.row, until)}`)));
      for (const c of t.taken) {
        const title = `${text(grid.columns[c][t.row])} ${unitsUnder(grid, c, t.row, until)}`.trim();
        const by = amountIn(title, head.gas.gas) ?? 1;
        const readings: Reading[] = [];
        let down: boolean | undefined;
        for (let r = t.row + 1; r < until; r++) {
          const flag = grid.columns.slice(0, 3).map((col) => text(col[r])).find((v) => /^(ads|des)(orption)?\.?$/i.test(v));
          if (flag) down = /^d/i.test(flag);
          const cell = (col: number | undefined) => (col === undefined ? NaN : number(grid.columns[col][r], mark));
          const [rel, p, p0, y] = [cell(t.rel), cell(t.abs) * (byP ?? 1), cell(t.sat) * (byP0 ?? byP ?? 1), cell(c) * by];
          // nothing gets that far above saturation
          if (!Number.isFinite(y) || !(Number.isFinite(rel) || Number.isFinite(p)) || rel > 1.5) continue;
          readings.push({ y, ...(Number.isFinite(rel) && { rel }), ...(Number.isFinite(p) && { p }), ...(p0 > 0 && { p0 }), ...(down !== undefined && { down }) });
        }
        // some programs end a table with a row of zeros
        const [end, start] = [readings.at(-1), readings[0]];
        if (end && end.y === 0 && !(end.rel ?? end.p) && (start.rel ?? start.p)) readings.pop();
        if (readings.length < 3) continue;
        const above = over(grid, t, c);
        const said = above.map((s) => WAY.exec(s)?.[1]).find(Boolean);
        const own = [...above, title].map((s) => s.replace(/\s*[-:,]\s*(adsorption|desorption)\s*$/i, "").trim()).find((s) => !isQuantity(s) && !/^(ad|de)sorption( data)?$|^isotherm\b|relative pressure|quantity/i.test(s) && !TAKEN.test(s));
        const name = report && tables.length <= 2 ? head.name || own : (own ?? head.name);
        list.push({ name: (name || (grids.length > 1 && !report ? grid.title : baseName(source))).trim(), detail: grid.title, gas: head.gas, recorded: head.recorded, readings, ...(said && { way: /^d/i.test(said) }), at: t, grid });
      }
      from.add(grid);
    });
  }
  // the way up and the way down can stand in tables of their own
  const out: typeof list = [];
  for (const m of list) {
    const last = out.at(-1);
    // a column beside it can hold the same amounts in another unit
    if (last && last.at === m.at && last.readings.length === m.readings.length && m.readings.filter((r, i) => Math.abs(r.y - last.readings[i].y) <= 0.005 * Math.abs(r.y)).length > 0.9 * m.readings.length) continue;
    const run = (q: Measured) => q.readings.map((r) => r.rel ?? r.p!);
    const falls = m.way ?? run(m)[0] > run(m).at(-1)!;
    const rises = last && !(last.way ?? run(last)[0] > run(last).at(-1)!) && last.readings.every((r) => !r.down);
    if (last && falls && rises && last.grid === m.grid && (last.name === m.name || m.way) && last.at !== m.at) last.readings = [...last.readings.map((r) => ({ ...r, down: false })), ...m.readings.map((r) => ({ ...r, down: true }))];
    else out.push(m);
  }
  return { list: out, from, report };
}

/** Sheets with isotherms and what they offer. The others are left to the usual reader, unless they belong to the report of an instrument. */
export function isothermSets(grids: Grid[], source: string): { sets: OfferSet[]; taken: Set<Grid> } {
  const { list, from, report } = measuredIn(grids, source);
  // an empty sheet, or one with only a chart, can stand before the data
  const first = grids.find((g) => g.columns.length);
  const listed = first && first.columns.length < 12 ? readListed(Array.from({ length: Math.min(5000, first.columns[0].length) }, (_, r) => first.columns.map((c) => c[r])), source) : null;
  const curves = listed ? listed.map((t) => ({ t, detail: first!.title })) : list.flatMap((m, i) => (isotherm(m, source) ? [{ t: isotherm(m, source)!, detail: `${m.detail} ${i + 1}` }] : []));
  if (!curves.length) return { sets: [], taken: new Set() };
  return { sets: [{ kind: "part", title: "Isotherms", about: "", offers: distinct(curves.map(({ t, detail }) => ({ name: t.name, detail, points: t.x.length, read: () => t }))) }], taken: report || listed ? new Set(grids) : from };
}

/** The tables of pyGAPS: a list of names and values, and then the readings. */
function readListed(rows: Value[][], source: string): Spectrum[] | null {
  const first = rows.slice(0, 60).findIndex((r) => [/^pressure(\(|$)/i, /^loading(\(|$)/i].every((k) => r.some((v) => k.test(text(v)))));
  if (first < 5) return null;
  const said = new Map(rows.slice(0, first).map((r) => [text(r[0]).toLowerCase().replace(/ (name|used)$|^experiment | \(k\)$/g, "").replace(/ /g, "_"), text(r[1])]));
  if (!said.has("material") || !said.has("adsorbate")) return null;
  const [p, y, way] = [/^pressure/i, /^loading/i, /^branch/i].map((r) => rows[first].findIndex((v) => r.test(text(v))));
  return ofPygaps((k) => said.get(k) ?? "", rows.slice(first + 1).map((r) => [r[p], r[y], r[way]]), source);
}

/** An isotherm of pyGAPS: what is said about it, and its pressures, amounts and branches. Null where the amounts aren\u2019t for each gram. */
function ofPygaps(said: (key: string) => string, rows: Value[][], source: string): Spectrum[] | null {
  const gas: Sorption = { gas: gasFrom(said("adsorbate")), temperature: number(said("temperature")) + (/C/.test(said("temperature_unit")) ? 273.15 : 0) };
  const by = said("material_unit") === "g" && /^(molar|mass)?$/.test(said("loading_basis")) ? amountIn(`${said("loading_unit")}/g`, gas.gas) : undefined;
  if (!by) return null;
  const mode = said("pressure_mode");
  const kpa = pressureIn(said("pressure_unit")) ?? 1;
  const mark = surelyIn(rows.flatMap(([a, b]) => [a, b].filter((v) => typeof v === "string")));
  const readings = rows.flatMap(([a, b, way]): Reading[] => {
    const [x, y] = [number(a, mark), number(b, mark) * by];
    return Number.isFinite(x) && Number.isFinite(y) ? [{ y, down: /^(des|1$|true)/i.test(text(way)), ...(/^rel/i.test(mode) ? { rel: x / (/%/.test(mode) ? 100 : 1) } : { p: x * kpa }) }] : [];
  });
  const one = isotherm({ name: said("material") || baseName(source), detail: "", gas, recorded: {}, readings }, source);
  return one && [one];
}

/** Numbers that the user says are an isotherm, with what their titles say about the units. */
export function asIsotherm(t: Pick<Spectrum, "x" | "y" | "xTitle" | "yTitle" | "gas" | "errors">): Pick<Spectrum, "x" | "y" | "xUnit" | "yUnit" | "errors"> & { xUnitGuessed: true | undefined } {
  const kpa = pressureIn(t.xTitle ?? "");
  const said = RELATIVE.test(t.xTitle ?? "");
  const relative = said || (!kpa && highest([...t.x]) <= 1.1);
  const by = amountIn(t.yTitle ?? "", t.gas?.gas) ?? 1;
  return { ...rescaled(t, relative || !kpa ? 1 : kpa, by), xUnit: relative ? "p/p0" : "kPa", yUnit: "cm3/g", xUnitGuessed: said || kpa ? undefined : true };
}

/* ---------- text ---------- */

/** Isotherms in a text file, or null where it is something else. */
export function readSorptionText(all: string, source: string): Spectrum[] | null {
  if (/^\s*_adsorp_(pressure|amount)/m.test(all)) return readAif(all, source);
  if (/^\s*\{/.test(all) && /"isotherm_data"/.test(all)) return readNist(all, source);
  if (/quantachrome/i.test(all.slice(0, 3000)) && /volume\s*@\s*STP/i.test(all)) return readQuantachrome(all, source);
  const top = all.slice(0, 60000);
  if (!/p\s*\/\s*p\s*[o0s\u00b0\u00ba\u2070\u2080]|relative pressure|pe\s?\/\s?kpa|quantity adsorbed|^data:\[pressure/im.test(top)) return null;
  const lines = all.replace(/^\ufeff/, "").split(/\r\n|\n|\r/);
  const printed = readPrinted(lines, source);
  if (printed) return printed;
  const heads = lines.slice(0, 200).filter((l) => /p\s*\/\s*p|relative pressure|pressure|pe\s?\/\s?kpa/i.test(l));
  const by = ["\t", ";", ","].find((s) => heads.some((l) => cellsOf(l, s).filter((c) => c.trim()).length > 1));
  if (!by) return null;
  const rows = lines.map((l) => cellsOf(l, by));
  const listed = readListed(rows, source);
  if (listed) return listed;
  const width = Math.min(400, highest(rows.map((r) => r.length)));
  const grid: Grid = { title: baseName(source), columns: Array.from({ length: width }, (_, c) => rows.map((r) => r[c]?.trim() || undefined)) };
  const { list } = measuredIn([grid], source);
  const out = list.flatMap((m) => isotherm(m, source) ?? []);
  return out.length ? out : null;
}

/** The report that programs of Micromeritics print to a text file, where only spaces part the columns. */
function readPrinted(lines: string[], source: string): Spectrum[] | null {
  const at = lines.findIndex((l) => /^\s*isotherm tabular report\s*$/i.test(l));
  if (at < 0) return null;
  const first = lines.findIndex((l, i) => i > at && /^\s*[\d.,]+(e[+-]?\d+)?(\s|$)/i.test(l));
  if (first < 0) return null;
  const title = lines.slice(at + 1, first).join(" ");
  const order = ["relative", "absolute", "quantity", "elapsed", "saturation"].filter((w) => new RegExp(`\\b${w}\\b`, "i").test(title));
  if (order[0] !== "relative" || !order.includes("quantity")) return null;
  const units = title.match(/\([^()]*(\([^()]*\))?[^()]*\)/g) ?? [];
  const unit = (w: string) => units[order.indexOf(w)] ?? "";
  // two titles and their values share a line, with several spaces between them
  const value = (name: RegExp) => lines.slice(0, at).map((l) => name.exec(l)?.[1]?.trim()).find(Boolean) ?? "";
  const gas: Sorption = { gas: gasFrom(value(/adsorptive:\s+(.+?)(\s{2,}|$)/i)), temperature: kelvin(value(/bath temp\w*\.?:\s+(.+?)(\s{2,}|$)/i)), mass: led(value(/sample mass:\s+(.+?)(\s{2,}|$)/i)), bet: led(value(/bet surface area:\s+(.+?)(\s{2,}|$)/i)), external: led(value(/t-plot external surface area:\s+(.+?)(\s{2,}|$)/i)), micro: led(value(/t-plot micropore volume:\s+(.+?)(\s{2,}|$)/i)) };
  const by = amountIn(unit("quantity"), gas.gas) ?? 1;
  const kpa = pressureIn(unit("absolute"));
  const readings: Reading[] = [];
  const mark = surelyIn(lines.slice(first).flatMap((l) => l.trim().split(/\s+/)));
  for (const l of lines.slice(first)) {
    const v = l.trim().split(/\s+/).map((c) => number(c, mark));
    if (/[a-z]{3}/i.test(l) && readings.length) break;
    if (v.length < order.length - 2 || !Number.isFinite(v[0]) || v.length < 2) continue;
    const y = v[order.indexOf("quantity")] * by;
    if (Number.isFinite(y)) readings.push({ rel: v[0], y, ...(kpa && order[1] === "absolute" && { p: v[1] * kpa }) });
  }
  const instrument = lines.slice(0, at).map(micromeritics).find(Boolean);
  const one = isotherm({ name: value(/^\s*sample:\s+(.+?)(\s{2,}|$)/i) || baseName(source), detail: "", gas, recorded: instrument ? { instrument } : {}, readings }, source);
  return one && [one];
}

/** Text that ASiQwin and the programs before it export. */
function readQuantachrome(all: string, source: string): Spectrum[] | null {
  const lines = all.split(/\r\n|\n|\r/);
  const at = lines.findIndex((l) => /volume\s*@\s*STP/i.test(l));
  const numbers = lines.map((l) => (/^[\s\d.eE+-]+$/.test(l) && /\d/.test(l) ? l.trim().split(/\s+/).map(Number) : null));
  const first = numbers.findIndex((v, i) => i > at && v !== null);
  if (first < 0) return null;
  const title = lines.slice(at - 3 < 0 ? 0 : at - 3, first).join(" ");
  const head = lines.slice(0, at).join("\n");
  // titles and values run into each other, and only the title that follows ends a value
  const NEXT = "(?=\\s{2,}|\\s*(?:Operator|Date|Filename|Comment|Sample Weight|Instrument|Outgas Temp\\.?|Molec\\. Wt\\.?|Non-ideality|Extended info|CellType|Bath temp\\.?|Final Outgas Temp\\.?|VoidVol)\\s*[:.]|$)";
  const value = (name: string) => new RegExp(`${name}\\s*:[ \\t]*(\\S.*?)${NEXT}`, "im").exec(head)?.[1].trim() ?? "";
  const mass = led(value("Sample Weight"));
  const raw = !/relative/i.test(title);
  const each = /cc\s*\/\s*g|cm\S*\s*\/\s*g|cc\/g/i.test(title);
  const gas: Sorption = { gas: gasFrom(value("Analysis gas")), temperature: led(value("Bath temp\\.?")), mass };
  const degas = dried(led(value("Outgas Temp\\.?")), led(value("Outgas Time")));
  if (degas) gas.degas = degas;
  const readings: Reading[] = [];
  for (const v of numbers.slice(first)) {
    if (!v) continue;
    const y = v[raw ? 2 : 1] / (each || !(mass > 0) ? 1 : mass);
    if (raw ? v[1] > 0 : true) readings.push(raw ? { p: v[0] * 0.133322368, p0: v[1] * 0.133322368, y } : { rel: v[0], y });
  }
  const model = value("Instrument").replace(/\s*\bstation\b.*$/i, "");
  const one = isotherm({ name: value("Sample ID") || baseName(source), detail: "", gas, recorded: { instrument: `Quantachrome ${model || "[model]"}` }, readings, whole: !each && !(mass > 0) }, source);
  return one && [one];
}

/** The adsorption information file (AIF), an open format for isotherms. */
function readAif(all: string, source: string): Spectrum[] | null {
  const said = (key: string): string => {
    const v = (new RegExp(`^\\s*${key}[ \\t]+(.+)$`, "mi").exec(all)?.[1].trim() ?? "").replace(/^(['"])(.*)\1$/, "$2").replace(/\s+/g, " ").trim();
    return /^(unknown|\?|\.|none|n\/a)$/i.test(v) ? "" : v;
  };
  const gas: Sorption = { gas: gasFrom(said("_exptl_adsorptive")), mass: number(said("_adsnt_sample_mass")) * (/^mg$/i.test(said("_units_mass")) ? 0.001 : 1) };
  const t = number(said("_exptl_temperature"));
  gas.temperature = /C/.test(said("_units_temperature")) ? t + 273.15 : t;
  const degas = dried(number(said("_adsnt_degas_temperature")) - (/C/.test(said("_units_temperature")) ? 0 : 273.15), NaN);
  if (degas) gas.degas = degas;
  const kpa = pressureIn(said("_units_pressure")) ?? 1;
  const by = amountIn(said("_units_loading"), gas.gas) ?? 1;
  const readings: Reading[] = [];
  for (const m of all.matchAll(/^\s*loop_\s*\n((?:\s*_\S+\s*\n)+)((?:\s*[-+\d.][^\n]*(?:\n|$))+)/gm)) {
    const keys = m[1].trim().split(/\s+/);
    const at = (end: string) => keys.findIndex((k) => new RegExp(`^_(ad|de)sorp_${end}$`).test(k));
    const [p, p0, y] = ["pressure", "p0", "amount"].map(at);
    if (p < 0 || y < 0) continue;
    const down = keys[p].startsWith("_desorp");
    for (const l of m[2].trim().split("\n")) {
      const v = l.trim().split(/\s+/).map(Number);
      readings.push({ p: v[p] * kpa, y: v[y] * by, down, ...(p0 >= 0 && v[p0] > 0 && { p0: v[p0] * kpa }) });
    }
  }
  const instrument = said("_exptl_instrument");
  const one = isotherm({ name: said("_adsnt_material_id") || said("_adsnt_sample_id") || baseName(source), detail: "", gas, recorded: instrument ? { instrument: instrument.replace(/\s*\bS\/?N\b.*$/i, "") } : {}, readings: readings.some((r) => r.down) ? readings : readings.map(({ down: _, ...r }) => r) }, source);
  return one && [one];
}

/** An isotherm from the database of NIST, which were read off figures in papers, or one that pyGAPS wrote. */
function readNist(all: string, source: string): Spectrum[] | null {
  type Json = { adsorbent?: { name?: string }; adsorbates?: { name?: string }[]; temperature?: number; adsorptionUnits?: string; pressureUnits?: string; isotherm_data?: { pressure?: number; total_adsorption?: number | null; species_data?: { adsorption?: number }[]; loading?: number; branch?: string }[] };
  let j: Json;
  try {
    j = JSON.parse(all) as Json;
  } catch {
    return null;
  }
  if (!Array.isArray(j.isotherm_data)) return null;
  if (j.isotherm_data.some((q) => q.loading !== undefined)) {
    // it leaves out what is usual
    const usual: Record<string, string> = { pressure_unit: "bar", loading_unit: "mmol", material_unit: "g", loading_basis: "molar" };
    const said = (key: string) => text((j as Record<string, Value>)[key] ?? ("loading_unit" in j ? "" : usual[key]));
    const got = ofPygaps(said, j.isotherm_data.map((q) => [q.pressure, q.loading, q.branch]), source);
    if (!got) throw new ReadError("The amounts in this file aren\u2019t for each gram of the solid, or their unit isn\u2019t known here. Convert them to mmol/g in pyGAPS first.");
    return got;
  }
  const gas: Sorption = { gas: gasFrom(j.adsorbates?.[0]?.name ?? ""), temperature: j.temperature };
  const by = /\/g\b|\/kg\b|wt%/i.test(j.adsorptionUnits ?? "") ? amountIn(j.adsorptionUnits!, gas.gas) : undefined;
  if (!by) throw new ReadError(`This isotherm is in ${j.adsorptionUnits || "a unit that the file doesn\u2019t name"}, which can\u2019t be turned into an amount for each gram.`);
  const kpa = pressureIn(j.pressureUnits ?? "") ?? 100;
  const one = isotherm({ name: j.adsorbent?.name || baseName(source), detail: "", gas, recorded: {}, readings: j.isotherm_data.map((q) => ({ p: (q.pressure ?? NaN) * kpa, y: (q.total_adsorption ?? (q.species_data?.length === 1 ? q.species_data[0].adsorption : undefined) ?? NaN) * by })) }, source);
  return one && [one];
}

/* ---------- .smp, the files of Micromeritics ---------- */

const latin = (b: Uint8Array, from: number, n: number): string => String.fromCharCode(...b.subarray(from, from + n));
export const isSmp = (b: Uint8Array): boolean => b.length > 100 && latin(b, 2, 9) === "MIC##&&FS";

/** Text in these files: a mark, its length in bytes and UTF-16 with a zero at the end. */
function smpStrings(b: Uint8Array, from: number, to: number): { text: string; end: number }[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out: { text: string; end: number }[] = [];
  for (let i = from; i + 7 < to; i++) {
    if (b[i] !== 0xe0 || b[i + 1] !== 1 || b[i + 2] !== 0) continue;
    const n = v.getUint32(i + 3, true);
    if (n < 2 || n % 2 || n > 4000 || i + 7 + n > to || b[i + 5 + n] || b[i + 6 + n]) continue;
    out.push({ text: new TextDecoder("utf-16le").decode(b.subarray(i + 7, i + 5 + n)).trim(), end: i + 7 + n });
    i += 6 + n;
  }
  return out;
}

/**
 * A sample file of Micromeritics. Its readings are in mmHg, and in cm\u00b3 of gas that was let into the
 * tube with the whole sample. The program takes off the gas that fills the tube when it writes a report. The way it does that was
 * found by comparing nine files with their reports, and gives the amounts in them to nine digits.
 */
export function readSmp(b: Uint8Array, source: string): Spectrum[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const f64 = (o: number) => (o >= 0 && o + 8 <= b.length ? v.getFloat64(o, true) : NaN);
  const parts: { n: string; at: number }[] = [];
  for (let i = b.indexOf(0x53); i >= 0; i = b.indexOf(0x53, i + 1)) if (b[i + 1] === 0x55 && latin(b, i, 6) === "SUBSET") parts.push({ n: /^\d+/.exec(latin(b, i + 6, 6))?.[0] ?? "", at: i });
  const part = (n: string): [number, number] | undefined => {
    const k = parts.findIndex((p) => p.n === n);
    return k < 0 ? undefined : [parts[k].at, parts[k + 1]?.at ?? b.length];
  };
  type Point = { at: number; p: number; rel: number; y: number };
  const point = (o: number): Point | null => {
    const [p, rel, y] = [f64(o), f64(o + 8), f64(o + 16)];
    return p > 1e-8 && p < 2e4 && rel > 1e-10 && rel < 1.2 && p / rel > 1 && p / rel < 1e6 && y > -1e3 && y < 1e5 && (y === 0 || Math.abs(y) > 1e-9) ? { at: o, p, rel, y } : null;
  };
  // readings follow each other at the same distance. Of several rows of them, the longest is the isotherm.
  let best: Point[] = [];
  for (let o = 0; o + 28 < b.length; ) {
    const run: Point[] = [];
    for (let q = point(o); q; ) {
      run.push(q);
      let next: Point | null = null;
      for (let d = 56; d <= 64 && !next; d += 2) {
        const w = point(q.at + d);
        if (w && Math.abs(Math.log(w.p / w.rel / (q.p / q.rel))) < 0.1) next = w;
      }
      q = next;
    }
    if (run.length > best.length) best = run;
    o = run.length > 2 ? run[run.length - 1].at + 24 : o + 1;
  }
  if (best.length < 3) throw new ReadError("No isotherm was found in this sample file (.smp). It may have been made but not measured yet, or come from a program that writes it in another way. Export the report as a workbook (.xls) or text and open that.");
  const info = part("301");
  const strings = info ? smpStrings(b, ...info) : [];
  // the mass comes after the notes, which are the last text before a long stretch without any
  const notes = strings.find((s, i) => !strings[i + 1] || strings[i + 1].end - 2 * strings[i + 1].text.length - s.end > 500);
  let mass = NaN;
  if (notes) for (let o = notes.end; o <= notes.end + 12 && !(mass > 0); o++) if (f64(o) > 1e-4 && f64(o) < 100) mass = Number(f64(o).toPrecision(8));
  const gasPart = part("320");
  const named = gasPart ? smpStrings(b, ...gasPart) : [];
  const end = best.at(-1)!.at + 28;
  let temperature = NaN;
  for (let o = end; o < end + 200 && !(temperature > 0); o++) if (f64(o) > 50 && f64(o + 8) > 50 && Math.abs(f64(o) / f64(o + 8) - 1) < 0.2 && f64(o) < 1e5 && f64(o + 16) > 3 && f64(o + 16) < 500) temperature = f64(o + 16);
  // How much gas the tube holds at 1 atm, with its end in the bath and without, as it was typed. Then how much the gas differs
  // from an ideal one, and both amounts again as they were measured, or 1 where nobody measured them.
  let space: { cold: number; warm: number; differs: number; typed: boolean } | undefined;
  for (let o = end + 72; o < Math.min(b.length - 32, end + 4000) && !space; o++) {
    const [cold, warm, differs, coldThen, warmThen] = [0, 8, 16, 24, 32].map((d) => f64(o + d));
    if (!(warm > 0.1 && warm < cold && cold < 1000 && differs > 1e-7 && differs < 0.01 && warmThen > 0.1 && warmThen <= coldThen && coldThen < 1000)) continue;
    space = coldThen > warmThen ? { cold: coldThen, warm: warmThen, differs, typed: false } : { cold, warm, differs, typed: true };
  }
  if (!space) throw new ReadError("This sample file (.smp) doesn\u2019t say how much gas the empty tube holds, and without that the amounts can\u2019t be worked out. Export the report as a workbook (.xls) or text and open that.");
  const { cold, warm, differs, typed } = space;
  /** The part of it that is in the bath. The program takes 298 K for the room. */
  const inBath = (cold - warm) / (1 - (temperature > 0 && temperature < 290 ? temperature : 77.35) / 298);
  const inTube = (p: number) => (p / 760) * (cold + inBath * (differs * p - 0.003));
  const maker = parts.flatMap((p, i) => (p.n === "303" ? smpStrings(b, p.at, parts[i + 1]?.at ?? b.length) : [])).map((s) => micromeritics(s.text)).find(Boolean);
  const whole = !(mass > 0);
  const one = isotherm(
    {
      name: strings[0]?.text || baseName(source), detail: "", whole,
      gas: { gas: gasFrom(named[0]?.text ?? "") || gasFrom(named[1]?.text ?? ""), temperature, mass },
      recorded: { instrument: maker ?? "Micromeritics [model]" },
      readings: best.map((q) => ({ p: q.p * 0.133322368, rel: q.rel, y: (q.y - inTube(q.p)) / (whole ? 1 : mass) })),
    },
    source,
  );
  if (!one) throw new ReadError("The isotherm in this file has too few readings to plot.");
  // a solid can\u2019t give off gas while the pressure rises
  const most = highest([...one.y]);
  const last = one.y[one.y.length - 1];
  if (last < 0.9 * most) one.warnings.push("The amounts fall where the pressure is highest, which can\u2019t be right. The file probably has a wrong number for the gas that the empty tube holds. Compare it with the report.");
  else if (typed && cold === 45 && warm === 16) one.warnings.push("For the gas that the empty tube holds, this file has 45 and 16 cm\u00b3, which the program puts there before it is measured. If the report has other numbers, open the report instead, because amounts at high pressures depend on them.");
  return [one];
}

/* ---------- .qps, the files of Quantachrome ---------- */

export const isQps = (b: Uint8Array): boolean => b.length > 20 && latin(b, 0, 4) === "QBIN";

/** A physisorption file of a NOVA, Autosorb or Quadrasorb. */
export function readQps(b: Uint8Array, source: string): Spectrum[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const strings: string[] = [];
  const blocks: { type: number; at: number; n: number }[] = [];
  for (let o = 12; o + 3 <= b.length; ) {
    const [type, n] = [b[o], v.getUint16(o + 1, true)];
    if (o + 3 + n > b.length) break;
    if (type === 3) strings.push(new TextDecoder("windows-1252").decode(b.subarray(o + 3, o + 3 + n)).replace(/\0+$/, ""));
    else blocks.push({ type, at: o + 3, n });
    o += 3 + n;
  }
  const parts = new Map<string, Map<string, string | number>>();
  let now = new Map<string, string | number>();
  let key = "";
  for (const { type, at, n } of blocks) {
    if (type === 7 && n >= 4) {
      const name = strings[v.getUint32(at, true)] ?? "";
      now = new Map();
      // the first part of a name counts
      if (!parts.has(name)) parts.set(name, now);
    } else if (type === 5 && n >= 4) key = strings[v.getUint32(at, true)] ?? "";
    else if (type === 6 && n >= 5) now.set(key, b[at] === 1 ? (strings[v.getUint32(at + 1, true)] ?? "") : b[at] === 2 && n >= 9 ? v.getFloat64(at + 1, true) : v.getInt32(at + 1, true));
  }
  const [admin, run, gasPart, data] = ["adminData", "runData", "material.Adsorbate", "Data"].map((n) => parts.get(n) ?? new Map<string, string | number>());
  const num = (m: Map<string, string | number>, k: string): number => (typeof m.get(k) === "number" ? (m.get(k) as number) : number(String(m.get(k) ?? "")));
  const word = (m: Map<string, string | number>, k: string): string => String(m.get(k) ?? "").trim();
  const mass = num(admin, "sampleWeight");
  const whole = !(mass > 0);
  const readings: Reading[] = [];
  const points = num(data, "NPoints") || 0;
  const count = Math.min(5000, points);
  for (let i = 0; i < count; i++) {
    const at = (c: number) => num(data, `Pt#${c}#${String(i).padStart(3, "0")}`);
    const flag = word(data, `PtFlg${String(i).padStart(3, "0")}`);
    const [rel, p0, y] = [at(0), at(1), at(2)];
    if (Number.isFinite(rel) && Number.isFinite(y)) readings.push({ rel, y: y / (whole ? 1 : mass), ...(p0 > 0 && { p: rel * p0 * 0.133322368 }), down: /D/.test(flag) });
  }
  if (readings.length < 3) throw new ReadError("This file (.qps) holds no isotherm. It may have been made but not measured yet.");
  const gas: Sorption = { gas: gasFrom(word(gasPart, "name") || word(run, "adsName")), temperature: num(admin, "bathTemp") || num(gasPart, "AdsTemp"), mass };
  const degas = dried(num(admin, "outgasTemp"), num(admin, "outgasTime"));
  if (degas) gas.degas = degas;
  // the name is cut off after some letters, and the description can begin with all of it
  const [id, about] = [word(admin, "sampleId"), word(admin, "sampleDesc")];
  const name = !id || (id.length > 12 && about.startsWith(id)) ? about : id;
  const model = word(admin, "instrumentType").replace(/\s*(S\/?N|serial|station)\b.*$/i, "").replace(/[\u2122\u00ae]/g, "").trim();
  const one = isotherm({ name: name || baseName(source), detail: "", gas, whole, recorded: { instrument: `Quantachrome ${model || "[model]"}` }, readings: readings.some((r) => r.down) ? readings : readings.map(({ down: _, ...r }) => r) }, source);
  if (!one) throw new ReadError("The isotherm in this file has too few readings to plot.");
  return [{ ...one, warnings: [...one.warnings, ...missing(points, readings.length)] }];
}
