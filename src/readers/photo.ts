import { coreIn, nameOf } from "../core/levels";
import type { Photo } from "../core/photo";
import { ReadError, type Recorded, type Spectrum } from "../core/types";
import { baseName } from "./columns";
import type { Collection, Offer } from "./sets";
import { missing } from "./trouble";

/*
 * Files of photoelectron spectrometers. VAMAS is the format that all of them can write (W. A. Dench et al., Surf. Interface
 * Anal. 1988, 13, 63; ISO 14976). The others are the files of PHI, SPECS, Scienta and Thermo, and the text that CasaXPS
 * exports. Most of them give kinetic energies, which are taken from that of the X-rays to give binding energies.
 */

type Numbers = ArrayLike<number>;

/** One region as a file has it, before it is made a trace. */
interface Region {
  region: string;
  sample?: string;
  /** What a series was measured at, "60 s". */
  at?: string;
  energy: Numbers;
  /** The energies are kinetic ones. */
  kinetic: boolean;
  y: Numbers;
  /** What the values are: electrons in all, electrons for each second, or something else. */
  unit: "counts" | "cps" | "";
  passed?: Numbers;
  /** How long electrons were counted at each energy, over all scans, in s. */
  time?: number;
  photon?: number;
  pass?: number;
  mono?: boolean;
  flood?: boolean;
  part?: Photo["part"];
  apart?: boolean;
  recorded?: Recorded;
  warnings?: string[];
}

/** Up to this many traces are listed without asking. Only those of one region are seen at first, so there can be more than in other files. */
const FEW = 16;
/** So many are seen at first. */
const SEEN = 8;

const NOTHING = /^(not specified|none|unknown|n\/?a|-)?$/i;
const said = (s: string | undefined): string | undefined => (s === undefined || NOTHING.test(s.trim()) ? undefined : s.trim());
/** Files write 1E37 for what isn't known. */
const known = (v: number | undefined): number | undefined => (v !== undefined && Number.isFinite(v) && Math.abs(v) < 1e36 ? v : undefined);
const above = (v: number | undefined): number | undefined => ((v = known(v)) !== undefined && v > 0 ? v : undefined);

/** "Ti 2p" from "Ti2p Scan", "2: Ti 2p" or "Ti 2p/3", "Cu LMM" from "Cu_LMM", and "Survey" from "wide". Names that say more stay as they are. */
export function regionFrom(name: string): string {
  const core = coreIn(name);
  if (core) {
    const rest = name.replace(new RegExp(`${core.element}[\\s_-]*${core.shell}`, "i"), "").replace(/\b(scan|region|spectrum|high ?res(olution)?)\b/gi, "");
    if (/^[\s\d:/_.#-]*$/.test(rest)) return `${nameOf(core)}${core.spin ? `_{${core.spin}}` : ""}`;
  }
  const auger = /^\s*([A-Z][a-z]?)[\s_-]*([KLMN][LMNV]{2})\s*(scan)?\s*$/.exec(name);
  if (auger) return `${auger[1]} ${auger[2]}`;
  return /^\s*((xps|wide|full)\s*)?(survey|wide|wide ?scan|overview|full)(\s*(scan|spectrum))?\s*$/i.test(name) ? "Survey" : name.trim();
}

function asTrace(r: Region, source: string, name: string): Spectrum {
  const { photon } = r;
  // without X-rays these are Auger electrons, or something else that has no binding energy
  const bound = !r.kinetic || photon !== undefined;
  const order: number[] = [];
  const e = (i: number) => (r.kinetic && bound ? photon! - r.energy[i] : r.energy[i]);
  for (let i = 0; i < Math.min(r.energy.length, r.y.length); i++) if (Number.isFinite(r.energy[i]) && Number.isFinite(r.y[i])) order.push(i);
  order.sort((a, b) => e(a) - e(b));
  // steps of 0.1 eV don't add up to round numbers in binary
  const x = Float64Array.from(order, (i) => Number(e(i).toFixed(5)) + 0);
  const perSecond = r.unit === "counts" && r.time ? 1 / r.time : 1;
  const y = Float64Array.from(order, (i) => r.y[i] * perSecond);
  const common = { name, source, x, y, warnings: r.warnings ?? [], ...(r.recorded && { recorded: r.recorded }) };
  if (!bound) return { ...common, kind: "other", xUnit: "other", yUnit: "", xTitle: "Kinetic energy (eV)", yTitle: r.unit === "counts" && !r.time ? "Counts" : r.unit ? "Counts per second" : "Intensity" };
  const step = x.length > 1 ? (x[x.length - 1] - x[0]) / (x.length - 1) : 0;
  const passed = r.passed && Float64Array.from(order, (i) => r.passed![i]);
  const photo: Photo = {
    ...(photon ? { photon } : { guessed: true }),
    region: r.region,
    ...(r.sample && { sample: r.sample }),
    ...(r.at && { at: r.at }),
    // a file that says 1 everywhere doesn't know it
    ...(passed?.every((v) => v > 0 && Number.isFinite(v)) && passed.some((v) => v !== passed[0]) && { passed }),
    ...(r.time && r.unit && { count: 1 / r.time }),
    ...(r.pass && { pass: r.pass }),
    ...(r.mono && { mono: true }),
    ...(r.flood && { flood: true }),
    ...(r.part && { part: r.part }),
    ...(r.apart && { apart: true }),
  };
  return { ...common, kind: "xps", xUnit: "BE", yUnit: r.unit === "counts" ? (r.time ? "cps" : "counts") : r.unit, photo, recorded: { ...(step > 0 && { interval: `${Number(step.toPrecision(3))} eV` }), ...r.recorded } };
}

/** The traces of a file, with those of its first region to be seen at first. More than a few are offered to choose from. */
function offered(all: Region[], source: string, left?: string): { set: Collection; left?: string[] } {
  const some = all.filter((r) => r.y.length > 2);
  if (!some.length) throw new ReadError(left ?? "This file holds no spectra.");
  const samples = new Set(some.map((r) => r.sample ?? ""));
  const names = some.map((r) => [samples.size > 1 && r.sample, r.region, r.at].filter(Boolean).join(", ") || baseName(source));
  const seen = new Map<string, number>();
  const main = some.filter((r, i) => !r.part && r.region === some[0].region && names.indexOf(names[i]) === i);
  const offers = some.map((r, i): Offer & { r: Region } => {
    const n = (seen.get(names[i]) ?? 0) + 1;
    seen.set(names[i], n);
    const name = n > 1 ? `${names[i]} (${n})` : names[i];
    return { r, name, detail: r.at ?? "", points: r.y.length, first: main.length > SEEN ? r === some[0] : main.includes(r), read: () => asTrace(r, source, name) };
  });
  const plain = (list: typeof offers): Offer[] => list.map(({ r: _, ...o }) => o);
  const notes = left ? { left: [left] } : {};
  if (offers.length <= FEW) return { set: { sets: [{ kind: "part", title: "Spectra", about: "", offers: plain(offers) }] }, ...notes };
  // a series is chosen from by region, and other files by sample
  const series = samples.size === 1 && some.some((r) => r.at);
  const key = (r: Region) => (series ? r.region : (r.sample ?? "Spectra"));
  const sets = [...new Set(some.map(key))].map((title) => ({ kind: "part" as const, title, about: "", offers: plain(offers.filter((o) => key(o.r) === title)) }));
  return { set: { sets }, ...notes };
}
export type Found = ReturnType<typeof offered>;

/* ---------- VAMAS ---------- */

const VAMAS = /^[\ufeff\s]*VAMAS Surface Chemical Analysis Standard Data Transfer Format/i;
export const isVamas = (top: string): boolean => VAMAS.test(top);

/** Techniques whose electrons were set free by light, so that their binding energies follow from their kinetic ones. */
const BY_LIGHT = /^(XPS|UPS)$/i;

export function readVamas(text: string, source: string): Found {
  const lines = text.split(/\r\n|\r|\n/);
  let at = lines.findIndex((l) => VAMAS.test(l)) + 1;
  const word = (): string => {
    if (at >= lines.length) throw new RangeError("end");
    return lines[at++].trim();
  };
  const number = (): number => {
    const s = word();
    const v = s === "" ? NaN : Number(s.replace(",", "."));
    if (!Number.isFinite(v)) throw new RangeError(`line ${at}`);
    return v;
  };
  const whole = (most = 1e6): number => {
    const v = number();
    if (!Number.isInteger(v) || Math.abs(v) > most) throw new RangeError(`line ${at}`);
    return v;
  };
  const list = (n: number): string[] => Array.from({ length: n }, word);
  const damaged = (e: unknown): string => ((e as Error).message === "end" ? "it ends too early" : `${(e as Error).message} isn\u2019t what the format has there`);

  const found: Region[] = [];
  const others: Region[] = [];
  let blocks = 0;
  let done = 0;
  try {
    list(1); // the institution
    const model = said(word());
    list(2);
    list(whole());
    const mode = word().toUpperCase();
    const regular = word().toUpperCase() === "REGULAR";
    if (["MAP", "MAPDP", "NORM", "SDP"].includes(mode)) list(1);
    if (["MAP", "MAPDP"].includes(mode)) list(3);
    const variables = Array.from({ length: whole(1000) }, () => ({ label: word(), unit: word() }));
    // items that are the same in all blocks may stand in the first one only
    const listed = whole(40);
    const numbers = new Set(Array.from({ length: Math.abs(listed) }, () => whole(40)));
    const given = (item: number) => listed === 0 || (listed > 0 ? numbers.has(item) : !numbers.has(item));
    list(whole(1000));
    const own = whole(1000);
    const perBlock = whole(1000);
    list(own);
    blocks = whole();

    const kept = new Map<number, unknown>();
    /** An item of a block, or that of the first block where it is left out. */
    const item = <T>(n: number, read: () => T): T => {
      if (done > 0 && !given(n)) return kept.get(n) as T;
      const v = read();
      if (done === 0) kept.set(n, v);
      return v;
    };
    const profile = ["MAPDP", "MAPSVDP", "SDP", "SDPSV"].includes(mode);
    for (; done < blocks; done++) {
      const [id, sample] = list(2);
      for (let i = 1; i <= 7; i++) item(i, word); // when it was recorded
      const remarks = item(8, () => list(whole()));
      const technique = item(9, word);
      if (["MAP", "MAPDP"].includes(mode)) item(10, () => list(2));
      const values = item(11, () => variables.map(() => known(Number(word()))));
      const lamp = item(12, word);
      if (profile || /^(FABMS|SIMS|SNMS|ISS)/i.test(technique)) item(13, () => list(3));
      const photon = item(14, number);
      item(15, number);
      item(16, () => list(2));
      if (["MAP", "MAPDP", "MAPSV", "MAPSVDP", "SEM"].includes(mode)) item(17, () => list(2));
      if (["MAPSV", "MAPSVDP", "SEM"].includes(mode)) item(18, () => list(6));
      item(19, word);
      item(20, word);
      item(21, word);
      const pass = item(22, number);
      if (/^AES diff$/i.test(technique)) item(23, word);
      item(24, word);
      item(25, word);
      item(26, word);
      item(27, () => list(2));
      item(28, () => list(2));
      const species = item(29, word);
      const transition = item(30, () => list(2))[0];
      const along = regular ? item(31, () => ({ label: word(), unit: word(), start: number(), step: number() })) : null;
      const columns = item(32, () => Array.from({ length: whole(100) }, () => ({ label: word(), unit: word() })));
      item(33, word);
      const time = item(34, number);
      const scans = item(35, number);
      item(36, word);
      if (profile && /^(AES (diff|dir)|EDX|ELS|UPS|XPS|XRF)$/i.test(technique)) item(37, () => list(7));
      item(38, () => list(3));
      item(39, () => list(3 * whole(1e5)));
      list(perBlock);
      const n = whole(1e8);
      list(2 * columns.length);
      const wide = Math.max(columns.length, 1);
      if (at + n > lines.length) throw new RangeError("end");
      const table = columns.map(() => new Float64Array(Math.floor(n / wide)));
      for (let i = 0; i < n; i++) {
        const v = number();
        if (i < table[0].length * wide) table[i % wide][Math.floor(i / wide)] = v;
      }

      const energyAt = along ? -1 : Math.max(columns.findIndex((c) => /energy/i.test(c.label)), 0);
      const passedAt = columns.findIndex((c) => /transmission/i.test(c.label));
      const readingAt = columns.findIndex((_, i) => i !== energyAt && i !== passedAt);
      if (readingAt < 0) continue;
      const label = along ? along.label : columns[energyAt].label;
      const y = columns[readingAt];
      const light = BY_LIGHT.test(technique);
      const long = (above(time) ?? 1) * (above(scans) ?? 1);
      // 1 s and one scan is what programs write that don't know it
      const timed = above(time) !== undefined && !(time === 1 && scans === 1);
      const rate = /per s|\/\s*s\b|\bcps\b|count rate/i.test(`${y.label} ${y.unit}`);
      const named = [said(species), said(transition)].filter(Boolean).join(" ") || said(id);
      const energy = along ? Float64Array.from(table[readingAt], (_, i) => along.start + i * along.step) : table[energyAt];
      const casa = movedByCasa(remarks);
      const r: Region = {
        region: named ? regionFrom(named) : "",
        sample: said(sample.replace(/^sample( name)?\s*:\s*/i, "")),
        energy,
        kinetic: !/binding/i.test(label),
        y: table[readingAt],
        unit: rate ? "cps" : timed ? "counts" : "",
        ...(passedAt >= 0 && { passed: table[passedAt] }),
        ...(timed && { time: long }),
        photon: light ? above(photon) : undefined,
        pass: above(pass),
        mono: /mono/i.test(lamp) || remarks.some((l) => /mode\s*:\s*XPS\s*-\s*monochromatic/i.test(l)),
        flood: remarks.some((l) => /charge neutrali[sz]er\s*:\s*on/i.test(l)),
        recorded: { ...(model && { instrument: model }), ...(above(scans) && { scans }) },
        warnings: casa ? [casa] : [],
      };
      if (!r.region) r.region = rangeOf(r);
      (r as Region & { values?: (number | undefined)[] }).values = values;
      (light || !BY_LIGHT.test(technique) ? found : others).push(r);
    }
    nameSeries(found as (Region & { values?: (number | undefined)[] })[], variables);
  } catch (e) {
    if (!(e instanceof RangeError)) throw e;
    if (!found.length) throw new ReadError(`This VAMAS file couldn\u2019t be read: ${damaged(e)}.`);
    nameSeries(found, []);
    return offered(found, source, `Only ${done} of ${blocks} spectra could be read, because ${damaged(e)}.`);
  }
  return offered(found, source);
}

const rangeOf = (r: Region): string => {
  const [a, b] = [r.energy[0], r.energy[r.energy.length - 1]].map((v) => Math.round(r.kinetic && r.photon ? r.photon - v : v)).sort((p, q) => p - q);
  return b - a > 400 ? "Survey" : `${String(a).replace("-", "\u2212")} to ${b} eV`;
};

/** CasaXPS keeps the readings as they are and writes into the remarks how far it moves them. */
function movedByCasa(remarks: string[]): string | undefined {
  let by = 0;
  for (const l of remarks) {
    const m = /^Calib M = (-?[\d.]+) A = (-?[\d.]+) BE ADD/i.exec(l);
    if (m) by += Number(m[2]) - Number(m[1]);
  }
  return Math.abs(by) >= 0.01 ? `CasaXPS moves this spectrum by ${by > 0 ? "+" : "\u2212"}${Math.abs(by).toFixed(2)} eV. The file keeps the energies as they were measured, and so they are here until you correct them.` : undefined;
}

/** Spectra of one region and sample that differ in a value, such as the time of etching, are named by it. */
function nameSeries(all: (Region & { values?: (number | undefined)[] })[], variables: { label: string; unit: string }[]): void {
  const groups = new Map<string, typeof all>();
  for (const r of all) groups.set(`${r.sample}|${r.region}`, [...(groups.get(`${r.sample}|${r.region}`) ?? []), r]);
  variables.forEach(({ label, unit }, k) => {
    if (/^[dn]?$/i.test(unit) || /index|position/i.test(label)) return;
    for (const list of groups.values()) {
      const values = list.map((r) => r.values?.[k]);
      if (list.length < 2 || values.some((v) => v === undefined) || new Set(values).size < list.length) continue;
      list.forEach((r, i) => (r.at = `${Number(values[i]!.toPrecision(6))} ${unit}`));
    }
  });
  for (const r of all) delete r.values;
}

/* ---------- PHI ---------- */

export const isPhi = (b: Uint8Array): boolean => b[0] === 0x53 && b[1] === 0x4f && b[2] === 0x46 && b[3] === 0x48; // "SOFH"

/** MultiPak's files of regions (.spe) and depth profiles (.pro): lines of text, then tables of numbers. */
export function readPhi(b: Uint8Array, source: string): Found {
  const broken = (why: string) => new ReadError(`This PHI file couldn\u2019t be read: ${why}. Copy it again, without any program that changes the ends of lines, or export it as VAMAS in MultiPak.`);
  const end = indexOf(b, "EOFH");
  if (end < 0) throw broken("the end of its header is missing");
  const head = new TextDecoder("windows-1252").decode(b.subarray(0, end)).split(/\r\n|\r|\n/);
  const find = (key: string) => head.find((l) => l.startsWith(`${key}:`))?.slice(key.length + 1).trim();
  const kind = (find("FileType") ?? "").toUpperCase();
  if (!/^(SPECTRUM|DEPTHPRO)/.test(kind)) throw new ReadError(`This PHI file holds ${kind ? `data of the kind \u201c${kind}\u201d` : "no spectra"}, and only spectra and depth profiles can be opened. In MultiPak, export the spectra as VAMAS or as a table.`);

  // 1 1 Su1s 50 1751 -0.8000 1400.0000 0.0000 …: number, element, name, atomic number, points, step, start, end
  const regions = head
    .filter((l) => l.startsWith("SpectralRegDef:"))
    .map((l) => l.slice(15).trim().split(/\s+/))
    .map((c) => ({ name: c[2], points: Number(c[4]), step: Number(c[5]), start: Number(c[6]), dwell: Number(c[10]), pass: Number(c[11]) }));
  // the time at each energy is that of all sweeps together
  const sweeps = head.filter((l) => l.startsWith("SpectralRegDef2:")).map((l) => Number(l.slice(16).trim().split(/\s+/)[2]));
  const lamp = find("XraySource") ?? "";
  const photon = above(Number(/\d{3,}(\.\d+)?/.exec(lamp)?.[0]));
  const model = find("InstrumentModel");

  let from = end + 4;
  while (b[from] === 13 || b[from] === 10) from++;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const u32 = (at: number) => (at + 4 <= b.length ? v.getUint32(at, true) : NaN);
  const word = (at: number) => String.fromCharCode(...b.subarray(at, at + 4)).replace(/\0.*$/s, "").trim();
  const [tables, size] = [u32(from + 4), u32(from + 12)];
  if (!(tables > 0 && tables < 10000 && size === 16)) throw broken("its numbers aren\u2019t where they should be");
  const read = (at: number, bytes: number): Float64Array => {
    const start = from + at;
    if (start + bytes > b.length) throw broken("it ends too early");
    return Float64Array.from({ length: bytes / 4 }, (_, i) => v.getFloat32(start + 4 * i, true));
  };
  const spectra: { region: number; cycles: Float64Array[] }[] = [];
  let times: { rows: number; values: Float64Array } | undefined;
  for (let k = 0; k < tables; k++) {
    const h = from + 16 + 96 * k;
    const [region, points, rows, bytes, at] = [u32(h + 12), u32(h + 20), u32(h + 24), u32(h + 76), u32(h + 80)];
    if (word(h + 72) !== "f4" || !(points > 0) || !(rows > 0)) continue;
    if (word(h + 32) === "pnt") {
      if (bytes !== 4 * points * rows || points !== regions[region - 1]?.points) throw broken("its header and its numbers disagree");
      const all = read(at, bytes);
      spectra.push({ region: region - 1, cycles: Array.from({ length: rows }, (_, i) => all.subarray(i * points, (i + 1) * points)) });
    } else if (word(h + 32) === "cyc" && word(h + 56) === "s" && bytes === 4 * points * rows) times = { rows: points, values: read(at, bytes) };
  }
  if (!spectra.length) throw broken("no spectra were found in it");
  const areas = (find("SpatialAreaDesc") ?? "").replace(/^\d+\s*/, "");
  const sample = said(/^(\d+\s*)?$/.test(areas) ? find("FileDesc")?.replace(/^\(\d+,\s*(.*)\)$/, "$1") : areas);
  const all = spectra.flatMap(({ region, cycles }): Region[] => {
    const r = regions[region];
    // the first region is a survey under the name of an element that doesn't exist
    const name = /^su1s$/i.test(r.name) ? "Survey" : regionFrom(r.name);
    const time = above(r.dwell);
    const etched = (i: number) => (times && times.values.length >= times.rows * (region + 1) ? times.values[region * times.rows + i] : undefined);
    const scans = above(sweeps[region]);
    return cycles.map((y, i) => ({
      region: name,
      sample,
      ...(cycles.length > 1 && { at: etched(i) !== undefined ? `${Number(etched(i)!.toPrecision(5))} s` : `cycle ${i + 1}` }),
      energy: Float64Array.from(y, (_, j) => r.start + j * r.step),
      kinetic: false,
      y,
      unit: "cps",
      ...(time && { time }),
      photon,
      pass: above(r.pass),
      mono: /mono/i.test(lamp),
      flood: /^neutral/i.test(find("EgunNeutMode") ?? find("AutoEGunNeutSetting") ?? ""),
      recorded: { ...(model && { instrument: /^phi\b|physical electronics/i.test(model) ? model : `PHI ${model}` }), ...(scans && { scans }) },
    }));
  });
  return offered(all, source);
}

function indexOf(b: Uint8Array, word: string): number {
  const w = Array.from(word, (c) => c.charCodeAt(0));
  for (let i = 0; i <= b.length - w.length; i++) if (w.every((c, k) => b[i + k] === c)) return i;
  return -1;
}

/* ---------- SPECS ---------- */

export const isSpecs = (top: string): boolean => /^\ufeff?#\s*Created by:\s*SpecsLab/i.test(top);

/** What SpecsLab exports as .xy: remarks behind "#" and two columns, for each scan of each region. */
export function readSpecs(text: string, source: string): Found {
  const all = new Map<string, Region & { scans: number }>();
  let info: Record<string, string> = {};
  let group: string | undefined;
  let count = 0;
  let cycle = "0";
  let labels: string[] = [];
  let rows: number[][] = [];
  const setting = (key: string) => info[key.toLowerCase()];
  const close = () => {
    const [e, y, t] = [/energy/i, /^counts/i, /transmission/i].map((w) => labels.findIndex((l) => w.test(l)));
    if (rows.length > 2 && e >= 0 && y >= 0) {
      const key = `${count}|${cycle}|${labels.join()}`;
      const before = all.get(key);
      const values = rows.map((r) => r[y]);
      const short = missing(Number(setting("Values/Curve")), values.length);
      if (before && before.y.length === values.length) {
        before.y = Float64Array.from(before.y, (v, i) => (v * before.scans + values[i]) / (before.scans + 1));
        before.scans++;
      } else if (before) {
        before.warnings = [...(before.warnings ?? []), `One scan has ${values.length} readings and the others ${before.y.length}, so it was left out of the mean.`, ...short];
      } else {
        const kinetic = /kinetic/i.test(setting("Energy Axis") ?? "") || /yes/i.test(setting("Kinetic Energy Axis") ?? "") || (setting("Binding Energy") === undefined && !/binding/i.test(setting("Energy Axis") ?? ""));
        const dwell = above(Number(setting("Dwell Time")));
        const perScan = above(Number(setting("Number of Scans"))) ?? 1;
        const lamp = setting("Source") ?? "";
        all.set(key, {
          region: regionFrom(setting("Region") ?? ""),
          sample: group,
          at: cycle,
          energy: rows.map((r) => r[e]),
          kinetic,
          y: values,
          unit: /\/\s*s|per s/i.test(labels[y]) ? "cps" : "counts",
          ...(t >= 0 && { passed: rows.map((r) => r[t]) }),
          ...(dwell && { time: dwell * (/no/i.test(setting("Separate Scan Data") ?? "no") ? perScan : 1) }),
          photon: above(Number(setting("Excitation Energy"))),
          pass: above(Number(setting("Pass Energy"))),
          mono: /mono/i.test(lamp),
          recorded: { instrument: ["SPECS", said(setting("Analyzer"))].filter(Boolean).join(" ") },
          scans: 1,
          warnings: short,
        });
      }
    }
    rows = [];
  };
  for (const line of text.split(/\r\n|\r|\n/)) {
    if (line.startsWith("#")) {
      if (rows.length) close();
      const m = /^#\s*([^:]+?)\s*:\s*(.*?)\s*$/.exec(line);
      if (!m) continue;
      const key = m[1].toLowerCase();
      if (key === "group") group = said(m[2]);
      else if (key === "region") count++;
      else if (key === "cycle") cycle = /^\d+/.exec(m[2])?.[0] ?? cycle;
      else if (key === "columnlabels") labels = m[2].split(/\s+/);
      // the settings of a region stand until the next one
      info = { ...info, [key]: m[2] };
    } else if (line.trim()) rows.push(line.trim().split(/[\s,;]+/).map(Number));
  }
  close();
  const list = [...all.values()];
  // a cycle is only worth its name where there are several
  const cycles = new Map<string, Set<string>>();
  for (const [k, r] of all) cycles.set(k.split("|")[0], (cycles.get(k.split("|")[0]) ?? new Set()).add(r.at!));
  for (const [k, r] of all) r.at = cycles.get(k.split("|")[0])!.size > 1 ? `cycle ${Number(r.at) + 1}` : undefined;
  for (const r of list) {
    if (r.scans < 2) continue;
    r.warnings = [`The file keeps ${r.scans} scans apart. This is their mean.`, ...(r.warnings ?? [])];
    if (r.time) r.time *= r.scans;
    r.recorded = { ...r.recorded, scans: r.scans };
  }
  return offered(list, source, list.length ? undefined : "This SPECS file holds no spectra, only scans at a fixed energy.");
}

/* ---------- Scienta ---------- */

export const isScienta = (top: string): boolean => /^\ufeff?\[Info\]\s*[\r\n]+Number of Regions=/i.test(top);

/** The text of Scienta's SES program: settings and a table for each region. */
export function readScienta(text: string, source: string): Found {
  const parts = text.split(/^(?=\[(?:Info|Region|Data|Run Mode Information)(?: \d+)?\])/m);
  const list: Region[] = [];
  let info = new Map<string, string>();
  for (const p of parts) {
    const [title, ...lines] = p.split(/\r\n|\r|\n/);
    const m = /^\[(Region|Info|Data) (\d+)\]/.exec(title);
    if (!m) continue;
    if (m[1] === "Region") info = new Map();
    if (m[1] !== "Data") {
      for (const l of lines) if (l.includes("=")) info.set(l.slice(0, l.indexOf("=")).trim().toLowerCase(), l.slice(l.indexOf("=") + 1).trim());
      continue;
    }
    const rows = lines.filter((l) => l.trim()).map((l) => l.trim().split(/\s+/).map(Number));
    const scans = above(Number(info.get("number of sweeps")));
    const model = said(info.get("instrument"));
    list.push({
      region: regionFrom(info.get("region name") ?? ""),
      sample: said(info.get("sample")),
      energy: rows.map((r) => r[0]),
      kinetic: /kinetic/i.test(info.get("dimension 1 name") ?? info.get("energy scale") ?? ""),
      // angles or places across the slit, which belong to one spectrum
      y: rows.map((r) => r.slice(1).reduce((sum, v) => sum + v, 0)),
      unit: "",
      photon: above(Number(info.get("excitation energy"))),
      pass: above(Number(info.get("pass energy"))),
      recorded: { instrument: model ? `Scienta ${model}` : "Scienta [model]", ...(scans && { scans }) },
      warnings: missing(Number(info.get("dimension 1 size")), rows.length),
    });
  }
  return offered(list, source);
}

/* ---------- CasaXPS ---------- */

export const isCasa = (top: string): boolean => /^\ufeff?Cycle \d+:.*[\r\n]+\s*Characteristic Energy eV/.test(top);

/** The table that CasaXPS writes for each spectrum, with the lines of its fit. */
export function readCasa(text: string, source: string): Found {
  const list: Region[] = [];
  for (const part of text.split(/^(?=\ufeff?Cycle \d+:)/m)) {
    const lines = part.split(/\r\n|\r|\n/);
    const [, sample, region] = /^\ufeff?Cycle \d+:(.*):([^:]*)$/.exec(lines[0]) ?? [];
    const head = lines.findIndex((l) => /^K\.E\.\t|^B\.E\.\t/.test(l));
    if (region === undefined || head < 0) continue;
    const cells = (l: string | undefined) => (l ?? "").split("\t").map((c) => c.trim());
    const titles = cells(lines[head]);
    const about = (name: string) => cells(lines.slice(0, head).find((l) => l.startsWith(name))).slice(2);
    const settings = cells(lines[1]);
    const photon = above(Number(settings[2]));
    const time = above(Number(settings[4]));
    const rows = lines.slice(head + 1).filter((l) => /\d/.test(l)).map((l) => cells(l).map((c) => (c === "" ? NaN : Number(c))));
    const e = titles.indexOf("B.E.");
    const y = titles.indexOf("CPS");
    if (e < 0 || y < 0 || !rows.length) continue;
    const energy = rows.map((r) => r[e]);
    const same = { region: regionFrom(region), sample: said(sample), energy, kinetic: false, unit: "cps" as const, photon };
    list.push({ ...same, y: rows.map((r) => r[y]), ...(time && { time }) });
    const places = about("Position").map((c) => (c === "" ? NaN : Number(c)));
    titles.slice(y + 1).forEach((t, k) => {
      if (!t) return;
      const kind = /^background/i.test(t) ? "background" : /^envelope/i.test(t) ? "sum" : "line";
      const name = kind === "background" ? "background" : kind === "sum" ? "sum of the fit" : `${t}${Number.isFinite(places[k]) ? ` at ${places[k].toFixed(1)} eV` : ""}`;
      list.push({ ...same, region: name, part: kind, y: rows.map((r) => r[y + 1 + k]) });
    });
  }
  return offered(list, source);
}

/* ---------- Thermo ---------- */

type Streams = Map<string, () => Uint8Array>;
export const isThermo = (s: Streams): boolean => s.has("VGData") && s.has("VGSpaceAxes");

/**
 * One region of Avantage (.vgd), at each step of a depth profile. The layout is that which the authors of the Molecular
 * Foundry's crucible-ingestion describe (MIT licence); this program has not seen such a file yet.
 */
export function readThermo(streams: Streams, source: string): Found {
  const broken = () => new ReadError("This file of Avantage couldn\u2019t be read. In Avantage, export the spectra as VAMAS or to Excel, and open that.");
  const bytes = streams.get("VGSpaceAxes")!();
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const axes: { label: string; unit: string; points: number; start: number; step: number; values?: number[]; kind: number }[] = [];
  let photon: number | undefined;
  let settings = new Map<number, number | string>();
  try {
    let at = 8;
    const text = (): string => {
      const n = v.getInt32(at, true);
      if (n < 0 || n > 512) throw new RangeError();
      at += 4 + n;
      return new TextDecoder("utf-16le").decode(bytes.subarray(at - n, at)).replace(/\0.*$/s, "");
    };
    for (let k = 0; k < v.getInt32(4, true) && k < 8; k++) {
      const [label, , unit] = [text(), text(), text()];
      const [points, start, step] = [v.getInt32(at, true), v.getFloat64(at + 4, true), v.getFloat64(at + 12, true)];
      const even = v.getUint8(at + 20) !== 0;
      at += 21;
      if (points < 1 || points > 2e6) throw new RangeError();
      const values = even ? undefined : Array.from({ length: points }, (_, i) => v.getFloat64(at + 8 * i, true));
      at += even ? 0 : 8 * points;
      axes.push({ label, unit, points, start, step, values, kind: v.getInt32(at, true) });
      at += 4;
    }
  } catch {
    if (!axes.length) throw broken();
  }
  const [energy, level] = [axes[0], axes.find((a) => a.kind === 8)];
  if (!energy) throw broken();
  if (energy.kind !== 1) throw new ReadError(energy.kind === 3 ? "This file of Avantage holds the picture of its camera, and no spectrum." : "This file of Avantage holds no spectrum.");
  settings = propertiesOf(streams.get("\x05Q5nw4m3lIjudbfwyAayojlptCa"));
  const summary = propertiesOf(streams.get("\x05SummaryInformation"));
  const number = (id: number) => above(Number(settings.get(id)));
  photon = number(105) ?? 1486.6;
  const data = streams.get("VGData")!();
  const levels = Math.floor(data.length / 8 / energy.points);
  if (levels < 1 || data.length !== 8 * levels * energy.points) throw broken();
  const d = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const name = String(summary.get(2) ?? "") || baseName(source);
  const time = number(305) && (number(306) ?? 1) * number(305)!;
  // every region is a file of its own, and the folder over them bears the name of the sample
  const folders = String(settings.get(16) ?? "").split(/[\\/]/).slice(0, -1);
  while (/^(depth ?profile|profile|snapshots?)$/i.test(folders.at(-1) ?? "")) folders.pop();
  const sample = folders.findIndex((f) => /^experiment$/i.test(f)) >= 0 && !/^experiment$/i.test(folders.at(-1)!) ? folders.at(-1) : undefined;
  const list = Array.from({ length: levels }, (_, k): Region => ({
    region: regionFrom(name),
    ...(sample && { sample, apart: true }),
    ...(levels > 1 && { at: level?.values?.[k] !== undefined ? `${Number(level.values[k].toPrecision(5))} s` : `level ${k + 1}` }),
    energy: Float64Array.from({ length: energy.points }, (_, i) => energy.values?.[i] ?? energy.start + i * energy.step),
    kinetic: true,
    y: Float64Array.from({ length: energy.points }, (_, i) => d.getFloat64(8 * (k * energy.points + i), true)),
    unit: "counts",
    ...(time && { time }),
    photon,
    pass: number(404),
    recorded: { instrument: ["Thermo Scientific", said(String(settings.get(6) ?? "")) ?? "[model]"].join(" "), ...(number(306) && { scans: number(306) }) },
  }));
  return offered(list, source);
}

/** Numbers and words from a set of properties, as Microsoft's [MS-OLEPS] lays them out. */
function propertiesOf(stream: (() => Uint8Array) | undefined): Map<number, number | string> {
  const out = new Map<number, number | string>();
  if (!stream) return out;
  const b = stream();
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  try {
    const section = v.getUint32(44, true);
    const n = Math.min(v.getUint32(section + 4, true), 4096);
    for (let i = 0; i < n; i++) {
      const [id, at] = [v.getUint32(section + 8 + 8 * i, true), section + v.getUint32(section + 12 + 8 * i, true)];
      if (at + 8 > b.length) continue;
      const type = v.getUint32(at, true) & 0xffff;
      if (type === 2) out.set(id, v.getInt16(at + 4, true));
      else if (type === 3 || type === 22) out.set(id, v.getInt32(at + 4, true));
      else if (type === 19 || type === 23) out.set(id, v.getUint32(at + 4, true));
      else if (type === 4) out.set(id, v.getFloat32(at + 4, true));
      else if (type === 5 && at + 12 <= b.length) out.set(id, v.getFloat64(at + 4, true));
      else if (type === 30 || type === 31) {
        const length = Math.min(v.getUint32(at + 4, true) * (type === 31 ? 2 : 1), 1024, b.length - at - 8);
        out.set(id, new TextDecoder(type === 31 || (type === 30 && b[at + 9] === 0) ? "utf-16le" : "windows-1252").decode(b.subarray(at + 8, at + 8 + length)).replace(/\0.*$/s, "").trim());
      }
    }
  } catch {
    // what could be read is enough
  }
  return out;
}

/* ---------- Files that can't be read ---------- */

/** What to do with a file of a spectrometer that only its own program reads. */
export function cannotReadPhoto(name: string): string | undefined {
  const program = [[/\.(vgp|vgx|avg)$/i, "Avantage"], [/\.(sle|slh)$/i, "SpecsLab Prodigy"], [/\.kal$/i, "the program of the Kratos instrument"], [/\.pxt$/i, "Scienta\u2019s program"]].find(([w]) => (w as RegExp).test(name))?.[1];
  return program ? `Only ${program} can open this file. Export the spectra from there as VAMAS (.vms) and open that.` : undefined;
}
