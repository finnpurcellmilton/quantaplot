import type { Recorded } from "../core/types";
import { decode } from "./text";

/* What the readers of NMR spectra with one and with two dimensions share: settings, numbers and names. */

/** A file of a folder, by its path in there. */
export interface Loose {
  path: string;
  read(): Promise<Uint8Array>;
}

/** Settings in the format of JCAMP-DX: `##$SW_h= 8223.7`, `##$NUC1= <1H>` and `##$D= (0..63)` with the values below it. */
export function settingsOf(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of text.replace(/\r\n?/g, "\n").split(/^##/m).slice(1)) {
    const m = /^\$?([^=\n]*)=([^]*)$/.exec(part);
    if (!m) continue;
    const value = m[2].replace(/^\$\$.*$/gm, "").trim();
    out.set(m[1].trim(), /^<[^>]*>$/.test(value) ? value.slice(1, -1).trim() : value);
  }
  return out;
}

export const numberIn = (s: Map<string, string>, key: string): number | undefined => {
  const v = Number(s.get(key));
  return s.has(key) && s.get(key) !== "" && Number.isFinite(v) ? v : undefined;
};
export const listIn = (s: Map<string, string>, key: string): number[] => (s.get(key) ?? "").replace(/^\([^)]*\)/, "").trim().split(/\s+/).map(Number);

/** How many points older digital filters hold the signal back, by their version and by how much they thin the readings. */
const HELD: Record<number, Record<number, number>> = {
  10: { 2: 44.75, 3: 33.5, 4: 66.625, 6: 59.083333333333333, 8: 68.5625, 12: 60.375, 16: 69.53125, 24: 61.020833333333333, 32: 70.015625, 48: 61.34375, 64: 70.2578125, 96: 61.505208333333333, 128: 70.37890625, 192: 61.5859375, 256: 70.439453125, 384: 61.626302083333333, 512: 70.4697265625, 768: 61.646484375, 1024: 70.48486328125, 1536: 61.656575520833333, 2048: 70.492431640625 },
  11: { 2: 46, 3: 36.5, 4: 48, 6: 50.166666666666667, 8: 53.25, 12: 69.5, 16: 72.25, 24: 70.166666666666667, 32: 72.75, 48: 70.5, 64: 73, 96: 70.666666666666667, 128: 72.5, 192: 71.333333333333333, 256: 72.25, 384: 71.666666666666667, 512: 72.125, 768: 71.833333333333333, 1024: 72.0625, 1536: 71.916666666666667, 2048: 72.03125 },
  12: { 2: 46, 3: 36.5, 4: 48, 6: 50.166666666666667, 8: 53.25, 12: 69.5, 16: 71.625, 24: 70.166666666666667, 32: 72.125, 48: 70.5, 64: 72.375, 96: 70.666666666666667, 128: 72.5, 192: 71.333333333333333, 256: 72.25, 384: 71.666666666666667, 512: 72.125, 768: 71.833333333333333, 1024: 72.0625, 1536: 71.916666666666667, 2048: 72.03125 },
  13: { 2: 2.75, 3: 2.8333333333333333, 4: 2.875, 6: 2.9166666666666667, 8: 2.9375, 12: 2.9583333333333333, 16: 2.96875, 24: 2.9791666666666667, 32: 2.984375, 48: 2.9895833333333333, 64: 2.9921875, 96: 2.9947916666666667 },
};

/** How many points the digital filter of a Bruker spectrometer holds the signal back. */
export function delayOf(s: Map<string, string>): number {
  const said = numberIn(s, "GRPDLY");
  if (said !== undefined && said > 0) return said;
  return HELD[numberIn(s, "DSPFVS") ?? 0]?.[numberIn(s, "DECIM") ?? 0] ?? 0;
}

/** Whole numbers of four bytes, or numbers with a point of eight. */
export function numbers(b: Uint8Array, little: boolean, float: boolean): Float64Array {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const size = float ? 8 : 4;
  return Float64Array.from({ length: Math.floor(b.length / size) }, (_, i) => (float ? v.getFloat64(i * 8, little) : v.getInt32(i * 4, little)));
}

/** Titles that come with the settings of a maker, and say nothing about the sample. */
export const STOCK = /parameters?\b|topspin|\{|\/opt\/|^(proton|carbon|c13|h1|1h|13c|standard|dept|cosy|hsqc|hmbc|test|sample|untitled)[\w.]*$/i;

/** The last parts of a path that say which experiment this is, "ligand 10". */
export function placeName(path: string): string {
  const parts = path.split("/").filter((p) => p && p !== "." && !/^(data|nmr|pdata)$/i.test(p));
  const last = parts.at(-1) ?? "";
  return (/^\d+$/.test(last) ? [parts.at(-2), last].filter(Boolean).join(" ") : last.replace(/\.fid$/i, "")) || "NMR";
}

/** DEPT and APT spectra have peaks that point up and others that point down. */
export const BOTH = /dept|apt|jmod/i;

/** The program that wrote a file of settings, as in "TopSpin 4.1.4", which its first line names in newer versions. */
export const softwareIn = (settings: string): string | undefined => /^##TITLE=.*?((?:TOPSPIN|XWIN-?NMR)\s*(?:Version\s*)?[\d.]+\d)/i.exec(settings)?.[1].replace(/^topspin/i, "TopSpin").replace(/version\s*/i, "");

export const seconds = (v: number) => `${Number(v.toPrecision(3))} s`;

export type Read = (name: string) => Promise<Uint8Array | null>;

/* ---------- Varian and Agilent ---------- */

/** A procpar file: for each setting a line that begins with its name, a line of values and one of allowed values. */
export function procpar(text: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  for (let i = 0; i < lines.length; ) {
    const head = lines[i].split(/\s+/);
    if (!/^[A-Za-z_]/.test(lines[i]) || head.length < 9 || i + 1 >= lines.length) {
      i++;
      continue;
    }
    const count = parseInt(lines[i + 1], 10);
    const values: string[] = [];
    let rest = lines[++i].replace(/^\s*\d+\s*/, "");
    if (head[2] === "2" || head[2] === "4") {
      // text in quotation marks, one to a line, which can go on over several lines
      while (values.length < count) {
        let one = rest;
        while (!/^"[^]*[^\\]"\s*$|^""\s*$/.test(one) && i + 1 < lines.length) one += `\n${lines[++i]}`;
        values.push(one.trim().replace(/^"|"$/g, ""));
        if (values.length < count) rest = lines[++i] ?? "";
        if (i >= lines.length) break;
      }
    } else values.push(...rest.trim().split(/\s+/));
    out.set(head[0], values);
    i += 2;
  }
  return out;
}

export const VARIAN_NUCLEUS = (s: string | undefined): string | undefined => {
  const m = /^([A-Za-z]+)(\d+)$/.exec(s ?? "") ?? /^(\d+)([A-Za-z]+)$/.exec(s ?? "");
  if (!m) return undefined;
  const [number, letters] = /^\d/.test(m[1]) ? [m[1], m[2]] : [m[2], m[1]];
  return `${number}${letters.charAt(0).toUpperCase()}${letters.slice(1).toLowerCase()}`;
};

/* ---------- JEOL ---------- */

export const isJeol = (b: Uint8Array): boolean => b.length > 1360 && decode(b.subarray(0, 8)) === "JEOL.NMR";

const SCALE: Record<number, number> = { [-8]: 1e24, [-6]: 1e18, [-5]: 1e15, [-4]: 1e12, [-3]: 1e9, [-2]: 1e6, [-1]: 1e3, 0: 1, 1: 1e-3, 2: 1e-6, 3: 1e-9, 4: 1e-12 };
/** The prefix of a unit, from the upper four bits of its first byte, which count in thousands and have a sign. */
export const scaleOf = (byte: number): number => SCALE[(byte >> 4) - (byte & 0x80 ? 16 : 0)] ?? 1;

/** What a JEOL file says about itself, and its numbers. */
export interface JeolFile {
  v: DataView;
  little: boolean;
  /** Bytes of a number: 4 or 8. */
  size: number;
  /** Where the numbers begin. */
  start: number;
  num(key: string): number | undefined;
  text(key: string): string | undefined;
  title: string;
}

export function jeolFile(b: Uint8Array): JeolFile {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const latin = (from: number, n: number) => String.fromCharCode(...b.subarray(from, from + n)).replace(/\0[^]*$/, "").trim();
  const little = b[8] === 1;
  const length = v.getUint32(1212);
  const settings = new Map<string, string | number>();
  if (length + 16 <= b.length) {
    const size = v.getUint32(length, little) || 64;
    const high = v.getUint32(length + 8, little);
    for (let i = 0, p = length + 16; i <= high && i < 20000 && p + 64 <= b.length; i++, p += size) {
      const name = latin(p + 36, 28).toLowerCase();
      if (!name) continue;
      const type = v.getInt32(p + 32, little);
      const scale = scaleOf(b[p + 6]) || 1;
      const value = type === 0 ? latin(p + 16, 16) : type === 1 ? v.getInt32(p + 16, little) : type === 2 ? v.getFloat64(p + 16, little) : null;
      if (value !== null && !settings.has(name)) settings.set(name, typeof value === "number" ? value * 10 ** v.getInt16(p + 4, little) * (b[p + 7] ? scale : 1) : value);
    }
  }
  return {
    v,
    little,
    size: b[14] >> 6 === 0 ? 8 : 4,
    start: v.getUint32(1284),
    num: (key) => (typeof settings.get(key) === "number" ? (settings.get(key) as number) : undefined),
    text: (key) => (settings.get(key) === undefined ? undefined : String(settings.get(key)).trim()),
    title: latin(48, 124),
  };
}

/** The frequency of a nucleus in MHz. Some versions give Hz, and others MHz. */
export function jeolFrequency(f: JeolFile, axis: "x" | "y"): number {
  const hz = f.num(`${axis}_freq`) ?? f.v.getFloat64(axis === "x" ? 1064 : 1072) * 1e6;
  return hz > 1e5 ? hz / 1e6 : hz;
}

/** How a JEOL spectrum was recorded. */
export function jeolRecorded({ num, text }: JeolFile): Recorded {
  const [waits, temperature] = [num("relaxation_delay"), num("temp_get")];
  return {
    instrument: "JEOL [model]",
    ...(num("scans") && { scans: Math.round(num("scans")!) }),
    ...(text("experiment") && { pulses: text("experiment")!.replace(/\.(jxp|ex2)$/i, "") }),
    ...(waits && waits > 0 && { wait: seconds(waits) }),
    ...(temperature !== undefined && temperature > -150 && temperature < 500 && { temperature: `${(temperature > 150 ? temperature : temperature + 273.15).toFixed(0)} K` }),
  };
}

/** "Proton", "Carbon13" and "13C" are all in use. */
export function nucleusIn(s: string | undefined): string | undefined {
  const NAME: Record<string, string> = { proton: "1H", carbon: "13C", fluorine: "19F", phosphorus: "31P", boron: "11B", silicon: "29Si", nitrogen: "15N", deuterium: "2H", selenium: "77Se", tin: "119Sn", cadmium: "113Cd", lithium: "7Li", sodium: "23Na", aluminum: "27Al", aluminium: "27Al", platinum: "195Pt", lead: "207Pb" };
  const m = /^([a-z]+)(\d*)$/i.exec(s ?? "");
  const known = m && NAME[m[1].toLowerCase()];
  return known ? (m![2] && known !== "1H" ? m![2] + known.replace(/^\d+/, "") : known) : /^\d+[A-Z][a-z]?$/.test(s ?? "") ? s : VARIAN_NUCLEUS(s);
}

/** The digital filters of a JEOL spectrometer work in stages, each of which holds the signal back. */
export function jeolDelay(orders: string | undefined, factors: string | undefined, width: number, time: number | undefined, points: number): number {
  if (!orders || !factors) return 0;
  const m = /^\s*(\d+)\s+([\d\s]+)$/.exec(orders);
  const by = factors.replace(/\s/g, "").split("").map(Number);
  const n = m ? Number(m[1]) : by.length;
  const figures = (m ? m[2] : orders).replace(/\s/g, "");
  const wide = Math.floor(figures.length / n);
  if (!n || !wide || by.length < n || by.slice(0, n).some((f) => !f)) return 0;
  const order = Array.from({ length: n }, (_, i) => Number(figures.slice(i * wide, (i + 1) * wide)));
  let sum = 0;
  for (let l = 0; l < n; l++) sum += (order[l] - 1) / by.slice(l, n).reduce((a, q) => a * q, 1);
  const delay = sum / 2;
  return time && time > 0 ? (delay / width / time) * (points - 1) : delay;
}
