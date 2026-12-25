import { compounds, gauss, join } from "./make";

/* Files of photoelectron spectrometers with made-up spectra. Only the way they are laid out is that of the programs. */

export interface Region {
  region: string;
  sample?: string;
  /** Binding energies, from low to high. */
  x: number[];
  y: number[];
  passed?: number[];
  /** What a series was measured at. */
  value?: number;
}

/** Lines of so many counts over a flat background, at every 0.1 eV. */
export function lines(from: number, to: number, list: [at: number, height: number, width?: number][], step = 0.1): Pick<Region, "x" | "y"> {
  const x = Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => Number((from + i * step).toFixed(4)));
  return { x, y: x.map((v) => Math.round(200 + list.reduce((sum, [at, height, width = 1.2]) => sum + height * gauss(v, at, width), 0))) };
}
export const C1S: Region = { region: "C 1s", ...lines(280, 294, [[285, 3000], [288.5, 400]]) };
export const O1S: Region = { region: "O 1s", ...lines(525, 540, [[530, 6000], [531.8, 900]]) };
export const TI2P: Region = { region: "Ti 2p", ...lines(452, 472, [[458.7, 5000], [464.4, 2500, 1.9]]) };
export const WIDE: Region = { region: "Survey", ...lines(0, 1200, [[285, 3000, 3], [530, 6000, 3], [458.7, 5000, 3]], 1) };
const AL = 1486.6;
const round = (v: number) => Number(v.toFixed(4));

/* ---------- VAMAS ---------- */

export interface VamasFile {
  photon?: number;
  technique?: string;
  lamp?: string;
  pass?: number;
  time?: number;
  scans?: number;
  remarks?: string[];
  /** The label and unit of the readings. */
  readings?: [string, string];
  /** What a series was measured at. */
  variable?: [string, string];
  /** Energies stand beside the readings. */
  irregular?: boolean;
  /** Items that only the first spectrum has. */
  once?: number[];
  binding?: boolean;
}

/** VAMAS keeps kinetic energies that go up in even steps, and a line for every value. */
export function vamas(regions: Region[], o: VamasFile = {}): string {
  const { photon = AL, technique = "XPS", lamp = "Al", pass = 20, time = 0.5, scans = 4, remarks = [], readings = ["Intensity", "d"], once = [] } = o;
  const out: (string | number)[] = [
    "VAMAS Surface Chemical Analysis Standard Data Transfer Format 1988 May 4", "Not Specified", "Made-up analyser", "Not Specified", "Not Specified", 1, "A remark", "NORM", o.irregular ? "IRREGULAR" : "REGULAR", 1,
    ...(o.variable ? [1, ...o.variable] : [0]), -once.length, ...once, 0, 0, 0, regions.length,
  ];
  regions.forEach((r, k) => {
    const [element, shell = ""] = r.region.split(" ");
    const back = !o.binding;
    const e = (back ? [...r.x].reverse().map((v) => round(photon - v)) : r.x);
    const y = back ? [...r.y].reverse() : r.y;
    const t = r.passed && (back ? [...r.passed].reverse() : r.passed);
    const columns: [string, string, number[]][] = [...(o.irregular ? [[o.binding ? "Binding energy" : "Kinetic energy", "eV", e] as [string, string, number[]]] : []), [...readings, y], ...(t ? [["Transmission", "d", t] as [string, string, number[]]] : [])];
    const item = (n: number, ...values: (string | number)[]) => { if (k === 0 || !once.includes(n)) out.push(...values); };
    out.push(r.region, r.sample ?? "Not Specified");
    [2026, 1, 2, 3, 4, 5, 0].forEach((v, i) => item(i + 1, v));
    item(8, remarks.length, ...remarks);
    item(9, technique);
    if (o.variable) item(11, r.value ?? 0);
    item(12, lamp);
    item(14, photon);
    item(15, "1E+37");
    item(16, "1E+37", "1E+37");
    for (const n of [19, 20]) item(n, "1E+37");
    item(21, "FAT");
    item(22, pass);
    for (const n of [24, 25, 26]) item(n, "1E+37");
    for (const n of [27, 28]) item(n, "1E+37", "1E+37");
    item(29, shell ? element : r.region);
    item(30, shell || "none", -1);
    if (!o.irregular) item(31, o.binding ? "binding energy" : "kinetic energy", "eV", e[0], round(e[1] - e[0]));
    item(32, columns.length, ...columns.flatMap(([a, b]) => [a, b]));
    item(33, "pulse counting");
    item(34, time);
    item(35, scans);
    item(36, 0);
    item(38, "1E+37", "1E+37", "1E+37");
    item(39, 0);
    out.push(columns.length * y.length, ...columns.flatMap(([, , v]) => [Math.min(...v), Math.max(...v)]));
    y.forEach((_, i) => out.push(...columns.map(([, , v]) => v[i])));
  });
  return [...out, "end of experiment", ""].join("\r\n");
}

/* ---------- Text of other programs ---------- */

/** The table that CasaXPS writes, with the curves of a fit. */
export function casa(regions: Region[], fitted = true): string {
  return regions.map((r) => {
    const rows = r.x.map((v, i) => [round(AL - v), r.y[i], "", r.y[i] - 200, 200, r.y[i], "", v, r.y[i] / 2, ...(fitted ? [r.y[i] / 2 - 100, 100, r.y[i] / 2] : [])]);
    const [cps, more] = [["K.E.", "Counts", "", "Ti4+", "Background", "Envelope", "", "B.E.", "CPS"], fitted ? ["Ti4+", "Background CPS", "Envelope CPS"] : []];
    return [
      `Cycle 0:${r.sample ?? "made up"}:${r.region}`,
      ["Characteristic Energy eV", "", AL, "Acquisition Time s", 2].join("\t"),
      ["Name", "", "Ti4+"].join("\t"),
      ["Position", "", 458.7].join("\t"),
      [...cps, ...more].join("\t"),
      ...rows.reverse().map((v) => v.join("\t")),
    ].join("\r\n");
  }).join("\r\n");
}

/** SpecsLab's .xy: remarks and two or three columns for every scan. */
export function specs(regions: Region[], o: { scans?: number; kinetic?: boolean; cycles?: number } = {}): string {
  const { scans = 1, kinetic = true, cycles = 1 } = o;
  const out = ["# Created by:        SpecsLab2, Version 2.78-r25797", `#   Energy Axis:       ${kinetic ? "Kinetic Energy" : "Binding Energy"}`, `# Separate Scan Data: ${scans > 1 ? "yes" : "no"}`, "", "# Group:  Made up", ""];
  for (const r of regions) {
    out.push(`# Region:             ${r.region}`, "", "# Analyzer:           PHOIBOS", "# Pass Energy:        20", "# Number of Scans:    3", "# Dwell Time:         0.1", "# Excitation Energy:  1486.6", ...(kinetic ? [] : ["# Binding Energy:     280"]), "# Source:             XR-50 MF mono", "");
    for (let c = 0; c < cycles; c++) {
      out.push(`# Cycle: ${c}`);
      for (let s = 0; s < scans; s++) {
        out.push(`# Cycle: ${c}, Curve: 0, Scan: ${s}`, `# ColumnLabels: energy counts/s${r.passed ? " transmission" : ""}`);
        const rows = r.x.map((v, i) => [kinetic ? round(AL - v) : v, r.y[i] + 10 * (s - (scans - 1) / 2) + 100 * c, ...(r.passed ? [r.passed[i]] : [])].join("  "));
        out.push(...(kinetic ? rows.reverse() : rows), "");
      }
    }
  }
  return out.join("\r\n");
}

/** The text of Scienta's SES, with a column for every angle. */
export function scienta(regions: Region[], o: { columns?: number; kinetic?: boolean } = {}): string {
  const { columns = 1, kinetic = true } = o;
  return ["[Info]", `Number of Regions=${regions.length}`, "Version=1.2.2", "", ...regions.flatMap((r, k) => {
    const rows = r.x.map((v, i) => ` ${[kinetic ? round(AL - v) : v, ...Array.from({ length: columns }, () => r.y[i] / columns)].join("  ")}`);
    return [`[Region ${k + 1}]`, `Region Name=${r.region}`, `Dimension 1 name=${kinetic ? "Kinetic" : "Binding"} Energy [eV]`, `Dimension 1 size=${r.x.length}`, "", `[Info ${k + 1}]`, `Region Name=${r.region}`, "Pass Energy=50", "Number of Sweeps=2", "Excitation Energy=1486.6", "Instrument=R4000", `Sample=${r.sample ?? ""}`, "", `[Data ${k + 1}]`, ...(kinetic ? rows.reverse() : rows), ""];
  })].join("\r\n");
}

/* ---------- PHI ---------- */

const u32 = (v: number) => [...new Uint8Array(Uint32Array.of(v).buffer)];
const letters = (s: string, n = s.length) => Array.from({ length: n }, (_, i) => s.charCodeAt(i) || 0);

/** A .spe or .pro of MultiPak. `cycles` holds the times of etching, and every cycle has 10 counts more. */
export function phi(regions: Region[], o: { cycles?: number[]; ends?: string } = {}): Uint8Array {
  const { cycles = [0], ends = "\r\n" } = o;
  const n = cycles.length;
  // energies go down in these files
  const all = regions.map((r) => ({ ...r, down: [...r.y].reverse(), step: round(r.x[0] - r.x[1]) }));
  const head = [
    "SOFH", "Platform: SmartSoft", `FileType: ${n > 1 ? "DEPTHPRO" : "SPECTRUM"}`, "InstrumentModel: 5000 VersaProbe", "FileDesc: (1, made up)", "SpatialAreaDesc: 1 ", "XraySource: Al 1486.6 mono", "EgunNeutMode: neutral",
    `NoSpectralReg: ${regions.length}`,
    ...all.map((r, k) => `SpectralRegDef: ${k + 1} 1 ${r.region === "Survey" ? "Su1s" : r.region.replace(" ", "")} 50 ${r.x.length} ${r.step.toFixed(4)} ${r.x.at(-1)!.toFixed(4)} ${r.x[0].toFixed(4)} 0 0 0.05 23.5 XPS`),
    ...all.map((_, k) => `SpectralRegDef2: ${k + 1} 1 6 0`),
    "EOFH",
  ].join(ends) + ends;
  const tables = [
    ...all.map((r, k) => ({ region: k + 1, points: r.x.length, rows: n, kind: "pnt", unit: "", values: cycles.flatMap((_, c) => r.down.map((v) => v + 10 * c)) })),
    ...(n > 1 ? [{ region: 1, points: n, rows: regions.length, kind: "cyc", unit: "s", values: regions.flatMap(() => cycles) }] : []),
  ];
  let at = 16 + 96 * tables.length;
  const parts = tables.map((t) => {
    const h = new Uint8Array(96);
    const put = (o: number, b: number[]) => h.set(b, o);
    const bytes = 4 * t.values.length;
    put(12, u32(t.region)), put(20, u32(t.points)), put(24, u32(t.rows)), put(32, letters(t.kind)), put(56, letters(t.unit)), put(72, letters("f4", 4)), put(76, u32(bytes)), put(80, u32(at));
    at += bytes;
    return h;
  });
  return join(letters(head), u32(0), u32(tables.length), u32(96), u32(16), ...parts, ...tables.map((t) => new Uint8Array(Float32Array.from(t.values).buffer)));
}

/* ---------- Thermo ---------- */

/** A set of properties as Microsoft lays them out: whole numbers, numbers and words. */
function properties(list: Record<number, number | string>): Uint8Array {
  const all = Object.entries(list);
  const values = all.map(([, v]) => {
    if (typeof v === "string") return [...u32(31), ...u32(v.length + 1), ...[...v, "\0"].flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])];
    return Number.isInteger(v) ? [...u32(3), ...u32(v)] : [...u32(5), ...new Uint8Array(Float64Array.of(v).buffer)];
  });
  let at = 8 + 8 * all.length;
  const places = values.map((v) => (at += v.length) - v.length);
  return join(new Uint8Array(44), u32(48), u32(at), u32(all.length), ...all.flatMap(([id], i) => [u32(Number(id)), u32(places[i])]), ...values);
}

/** A .vgd of Avantage. A depth profile has the same spectrum once for every time, with 10 counts more each. */
export function vgd(r: Region, times: number[] = [], o: { folder?: string; kind?: number } = {}): Uint8Array {
  const f64 = (v: number) => [...new Uint8Array(Float64Array.of(v).buffer)];
  const text = (s: string) => [...u32(2 * s.length), ...[...s].flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])];
  const axis = (label: string, unit: string, points: number, start: number, step: number, kind: number, values?: number[]) => [...text(label), ...text(label), ...text(unit), ...u32(points), ...f64(start), ...f64(step), values ? 0 : 1, ...(values ?? []).flatMap(f64), ...u32(kind)];
  const n = r.x.length;
  const levels = Math.max(1, times.length);
  const up = [...r.y].reverse();
  const axes = [axis("Energy", "eV", n, AL - r.x[n - 1], round(r.x[1] - r.x[0]), o.kind ?? 1), ...(times.length ? [axis("Etch time", "s", times.length, 0, 0, 8, times)] : [])];
  return compounds({
    VGSpaceAxes: join(u32(1), u32(axes.length), ...axes),
    VGData: join(...Array.from({ length: levels }, (_, k) => up.flatMap((v) => f64(v + 10 * k)))),
    "\x05SummaryInformation": properties({ 2: `${r.region.replace(" ", "")} Scan` }),
    "\x05Q5nw4m3lIjudbfwyAayojlptCa": properties({ 6: "K-Alpha", 16: o.folder ?? "C:\\Data\\Experiment\\Made up\\spectrum.vgd", 105: 1486.68, 305: 0.05, 306: 4, 404: 50 }),
  });
}
