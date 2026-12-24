import { develop, plainNmr, startWith, steady, type Fid, type Made, type Nmr } from "../core/nmr";
import { solventNamed } from "../core/shifts";
import { ReadError, type Recorded, type Spectrum } from "../core/types";
import type { Offer, OfferSet } from "./sets";
import { decode } from "./text";

/*
 * NMR spectra as spectrometers leave them. Bruker and Varian (Agilent) write a folder for each experiment, with the
 * signal, its settings and, for Bruker, the spectra that were made from it. JEOL writes one file. The layouts are those
 * that nmrglue (https://www.nmrglue.com) and the manuals of the makers describe.
 */

/** A file of a folder, by its path in there. */
export interface Loose {
  path: string;
  read(): Promise<Uint8Array>;
}

const PARTS = /^(fid|ser|acqu\d?s?|procs?|proc\d?s?|1r|1i|2[ri][ri]|title|procpar|log|text|uxnmr\.(par|info)|pulseprogram|format\.temp|scon2|vtc_pid_settings|audita\.txt|auditp\.txt|precom\.output|spnam\d+|cpdprg\d*|shimvalues|specpar|outd|used_from|thumb\.png|intrng|peaks|peak\.txt|peaklist\.xml|int\.txt|integrals\.txt|parm\.txt|meta(\.ext)?)$/i;
/** Those without which there is nothing to read. */
const HEART = /^(fid|ser|1r|2rr|acqus?|procs?|procpar)$/i;

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));

interface Folder {
  path: string;
  files: Loose[];
}

/** Is this one of the files of an NMR experiment that have no ending, so that its name is all there is to go by? */
export const isNmrPart = (path: string): boolean => HEART.test(nameOf(path));

/** Sort files into the experiments that they belong to, and others. */
export function nmrFolders(files: Loose[]): { folders: Folder[]; rest: Loose[] } {
  const folders = new Map<string, Loose[]>();
  const rest: Loose[] = [];
  for (const f of files) {
    if (!PARTS.test(nameOf(f.path))) {
      rest.push(f);
      continue;
    }
    const at = folderOf(f.path).replace(/(^|\/)pdata\/\d+$/, "");
    folders.set(at, [...(folders.get(at) ?? []), f]);
  }
  const out: Folder[] = [];
  for (const [path, own] of folders) {
    if (own.some((f) => HEART.test(nameOf(f.path)))) out.push({ path, files: own });
    else rest.push(...own);
  }
  return { folders: out, rest };
}

/* ---------- Bruker ---------- */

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

const numberIn = (s: Map<string, string>, key: string): number | undefined => {
  const v = Number(s.get(key));
  return s.has(key) && s.get(key) !== "" && Number.isFinite(v) ? v : undefined;
};
const listIn = (s: Map<string, string>, key: string): number[] => (s.get(key) ?? "").replace(/^\([^)]*\)/, "").trim().split(/\s+/).map(Number);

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
function numbers(b: Uint8Array, little: boolean, float: boolean): Float64Array {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const size = float ? 8 : 4;
  return Float64Array.from({ length: Math.floor(b.length / size) }, (_, i) => (float ? v.getFloat64(i * 8, little) : v.getInt32(i * 4, little)));
}

/** Titles that come with the settings of a maker, and say nothing about the sample. */
const STOCK = /parameters?\b|topspin|\{|\/opt\/|^(proton|carbon|c13|h1|1h|13c|standard|dept|cosy|hsqc|hmbc|test|sample|untitled)[\w.]*$/i;

/** The last parts of a path that say which experiment this is, "ligand 10". */
function placeName(path: string): string {
  const parts = path.split("/").filter((p) => p && p !== "." && !/^(data|nmr|pdata)$/i.test(p));
  const last = parts.at(-1) ?? "";
  return (/^\d+$/.test(last) ? [parts.at(-2), last].filter(Boolean).join(" ") : last.replace(/\.fid$/i, "")) || "NMR";
}

/** DEPT and APT spectra have peaks that point up and others that point down. */
const BOTH = /dept|apt|jmod/i;

const seconds = (v: number) => `${Number(v.toPrecision(3))} s`;

type Read = (name: string) => Promise<Uint8Array | null>;

async function bruker(path: string, read: Read, has: (name: string) => boolean, processed: string | null): Promise<Spectrum> {
  const textOf = async (name: string | null) => {
    const b = name === null ? null : await read(name);
    return b ? decode(b) : "";
  };
  const at = processed === null ? null : (file: string) => (processed ? `${processed}/${file}` : file);
  const a = settingsOf(await textOf(has("acqus") ? "acqus" : "acqu"));
  const p = settingsOf(await textOf(at && (has(at("procs")) ? at("procs") : at("proc"))));
  const nucleus = [a.get("NUC1"), a.get("NUCLEUS"), p.get("AXNUC")].find((n) => n && /^\d+[A-Z][a-z]?$/.test(n));
  // the frequency that stands for 0 ppm
  const zero = numberIn(p, "SF") ?? numberIn(a, "BF1") ?? numberIn(a, "SFO1");
  if (!nucleus || !zero) throw new ReadError("The settings of this spectrum are missing. Open the whole folder of the experiment, with its files acqus and procs.");
  const warnings: string[] = [];

  let fid: Fid | undefined;
  const raw = has("fid") ? await read("fid") : null;
  const width = numberIn(a, "SW_h");
  if (raw && width) {
    const way = numberIn(a, "AQ_mod") ?? 3;
    const all = numbers(raw, numberIn(a, "BYTORDA") !== 1, numberIn(a, "DTYPA") === 2);
    const n = Math.min(all.length, numberIn(a, "TD") ?? all.length) >> 1;
    if (way === 1 || way === 3) fid = n > 15 ? { re: Float64Array.from({ length: n }, (_, i) => all[2 * i]), im: Float64Array.from({ length: n }, (_, i) => all[2 * i + 1]), width, centre: ((numberIn(a, "SFO1") ?? zero) - zero) * (1e6 / zero), delay: delayOf(a) } : undefined;
    else warnings.push("The signal was recorded one channel at a time, which this program can't transform. The spectrum in the folder is shown.");
  }

  let made: Made | undefined;
  const real = at && has(at("1r")) ? await read(at("1r")) : null;
  if (real) {
    const [little, float] = [numberIn(p, "BYTORDP") !== 1, numberIn(p, "DTYPP") === 2];
    const up = 2 ** (numberIn(p, "NC_proc") ?? 0);
    const y = numbers(real, little, float);
    const n = Math.min(y.length, numberIn(p, "SI") ?? y.length);
    const [first, wide] = [numberIn(p, "OFFSET"), numberIn(p, "SW_p")];
    if (n > 15 && first !== undefined && wide) {
      const step = wide / zero / n;
      const turned = (v: Float64Array) => Float64Array.from({ length: n }, (_, i) => v[n - 1 - i] * up);
      const other = has(at!("1i")) ? await read(at!("1i")) : null;
      const im = other && numbers(other, little, float);
      made = { x: Float64Array.from({ length: n }, (_, i) => first - (n - 1 - i) * step), y: turned(y), ...(im && im.length >= n && { im: turned(im) }) };
    }
  }
  if (!fid && !made) throw new ReadError(has("ser") || has("acqu2s") ? "This is a two-dimensional spectrum, which can't be opened yet." : "This folder has no signal (fid) and no spectrum (1r) in it.");

  const title = (await textOf(at ? at("title") : "pdata/1/title")).split(/\r?\n/).map((l) => l.trim()).find((l) => l && !STOCK.test(l));
  const model = a.get("INSTRUM");
  const waits = listIn(a, "D")[1];
  const temperature = numberIn(a, "TE");
  const recorded: Recorded = {
    instrument: `Bruker ${model && !/^(spect|spectrometer|nmr)\d*$/i.test(model) ? model.toUpperCase() : "[model]"}`,
    ...(numberIn(a, "NS") && { scans: numberIn(a, "NS") }),
    ...(a.get("PULPROG") && { pulses: a.get("PULPROG") }),
    ...(waits > 0 && { wait: seconds(waits) }),
    ...(temperature && temperature > 100 && { temperature: `${temperature.toFixed(0)} K` }),
  };
  const solvent = a.get("SOLVENT");
  return spectrum({ nucleus, mhz: zero, solvent: solventNamed(solvent), fid, made, both: BOTH.test(a.get("PULPROG") ?? "") }, title ?? placeName(path), path, recorded, warnings);
}

/** A trace of what was read. Where the file has a spectrum, somebody has treated it already, so that is shown first. */
function spectrum(n: Omit<Nmr, "how">, name: string, source: string, recorded: Recorded, warnings: string[] = []): Spectrum {
  const nmr: Nmr = { ...n, ...(n.fid && { fid: { ...n.fid, re: steady(n.fid.re), im: steady(n.fid.im) } }), ...(n.made && { made: { x: n.made.x, y: steady(n.made.y), ...(n.made.im && { im: steady(n.made.im) }) } }), how: startWith(n) };
  for (const k of ["solvent", "fid", "made", "both"] as const) if (!nmr[k]) delete nmr[k];
  const { x, y } = develop(nmr);
  return { name, source, kind: "nmr", x, y, xUnit: "ppm", yUnit: "", nmr, recorded, warnings };
}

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

const VARIAN_NUCLEUS = (s: string | undefined): string | undefined => {
  const m = /^([A-Za-z]+)(\d+)$/.exec(s ?? "") ?? /^(\d+)([A-Za-z]+)$/.exec(s ?? "");
  if (!m) return undefined;
  const [number, letters] = /^\d/.test(m[1]) ? [m[1], m[2]] : [m[2], m[1]];
  return `${number}${letters.charAt(0).toUpperCase()}${letters.slice(1).toLowerCase()}`;
};

export async function varian(path: string, read: Read): Promise<Spectrum> {
  const [settings, b] = [await read("procpar"), await read("fid")];
  if (!settings || !b) throw new ReadError("A Varian or Agilent folder needs both its files, fid and procpar. Open the whole folder.");
  const s = procpar(decode(settings));
  const num = (key: string) => {
    const v = Number(s.get(key)?.[0]);
    return s.has(key) && Number.isFinite(v) ? v : undefined;
  };
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < 60) throw new ReadError("The signal in this folder is damaged.");
  const [blocks, traces, np, , , blockBytes] = [0, 4, 8, 12, 16, 20].map((o) => v.getInt32(o));
  const status = v.getInt16(26);
  const width = num("sw");
  const nucleus = VARIAN_NUCLEUS(s.get("tn")?.[0]);
  const observed = num("sfrq");
  const mhz = num("reffrq") || observed;
  if (!width || !nucleus || !mhz || !observed) throw new ReadError("The settings of this spectrum (procpar) can't be read.");
  if ((num("ni") ?? 0) > 1) throw new ReadError("This is a two-dimensional spectrum, which can't be opened yet.");
  const [float, long] = [(status & 8) !== 0, (status & 4) !== 0];
  const size = float || long ? 4 : 2;
  const start = 32 + 28 * Math.max(1, v.getInt32(28));
  if (np < 32 || start + np * size > b.length) throw new ReadError("The signal in this folder is damaged.");
  const value = (i: number) => (float ? v.getFloat32(start + i * 4) : long ? v.getInt32(start + i * 4) : v.getInt16(start + i * 2));
  const n = np >> 1;
  const [line, shift] = [num("rfl"), num("rfp")];
  const known = line !== undefined;
  // the right end of the spectrum lies so far below the line that the shifts are counted from
  const centre = known ? (width / 2 - line + (shift ?? 0)) / mhz : nucleus === "1H" ? 5 : 100;
  // the second channel has the other sign than Bruker's
  const fid: Fid = { re: Float64Array.from({ length: n }, (_, i) => value(2 * i)), im: Float64Array.from({ length: n }, (_, i) => -value(2 * i + 1)), width, centre, delay: 0 };
  const scans = num("ct") || num("nt");
  const name = s.get("samplename")?.[0]?.trim() || s.get("comment")?.[0]?.trim();
  const temperature = num("temp");
  const recorded: Recorded = { instrument: "Varian [model]", ...(scans && { scans }), ...(s.get("seqfil")?.[0] && { pulses: s.get("seqfil")![0] }), ...(num("d1") && { wait: seconds(num("d1")!) }), ...(temperature !== undefined && temperature > -150 && temperature < 200 && { temperature: `${(temperature + 273.15).toFixed(0)} K` }) };
  const several = blocks * traces > 1 && blockBytes > 0;
  return spectrum({ nucleus, mhz, solvent: solventNamed(s.get("solvent")?.[0]), fid, both: BOTH.test(s.get("seqfil")?.[0] ?? "") }, name || placeName(path), path, recorded, [
    ...(known ? [] : ["The folder doesn\u2019t say where 0 ppm is. Put a known peak in its place under \u201cFrom signal to spectrum\u201d."]),
    ...(several ? [`This folder has ${blocks * traces} signals. The first one is shown.`] : []),
  ]);
}

/* ---------- JEOL ---------- */

export const isJeol = (b: Uint8Array): boolean => b.length > 1360 && decode(b.subarray(0, 8)) === "JEOL.NMR";

const SCALE: Record<number, number> = { [-8]: 1e24, [-6]: 1e18, [-5]: 1e15, [-4]: 1e12, [-3]: 1e9, [-2]: 1e6, [-1]: 1e3, 0: 1, 1: 1e-3, 2: 1e-6, 3: 1e-9, 4: 1e-12 };
/** The prefix of a unit, from the upper four bits of its first byte, which count in thousands and have a sign. */
const scaleOf = (byte: number): number => SCALE[(byte >> 4) - (byte & 0x80 ? 16 : 0)] ?? 1;

export function readJeol(b: Uint8Array, file: string): Spectrum {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const latin = (from: number, n: number) => String.fromCharCode(...b.subarray(from, from + n)).replace(/\0[^]*$/, "").trim();
  const little = b[8] === 1;
  if (b[12] !== 1) throw new ReadError("This is a two-dimensional spectrum, which can't be opened yet.");
  const double = b[14] >> 6 === 0;
  const kind = b[24];
  const unit = b[33];
  const points = v.getUint32(176);
  const [from, to] = [v.getUint32(208), v.getUint32(240)];
  const ends = [v.getFloat64(272), v.getFloat64(336)];
  const [start, length] = [1284, 1212].map((o) => v.getUint32(o));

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
  const num = (key: string) => (typeof settings.get(key) === "number" ? (settings.get(key) as number) : undefined);
  const text = (key: string) => (settings.get(key) === undefined ? undefined : String(settings.get(key)).trim());

  const size = double ? 8 : 4;
  const whole = (kind === 3 || kind === 4 ? 2 : 1) * points * size;
  if (!points || points > 2 ** 26 || start + whole > b.length) throw new ReadError("This JEOL file is damaged, or its layout is not known.");
  const column = (k: number) => Float64Array.from({ length: points }, (_, i) => (double ? v.getFloat64(start + (k * points + i) * 8, little) : v.getFloat32(start + (k * points + i) * 4, little)));
  const complex = kind === 3 || kind === 4;
  const [re, im] = [column(0), complex ? column(1) : null];

  const nucleus = nucleusIn(text("x_domain")) ?? "1H";
  // some versions give Hz, and others MHz
  const hz = num("x_freq") ?? v.getFloat64(1064) * 1e6;
  const mhz = hz > 1e5 ? hz / 1e6 : hz;
  const title = latin(48, 124);
  const waits = num("relaxation_delay");
  const temperature = num("temp_get");
  const recorded: Recorded = {
    instrument: "JEOL [model]",
    ...(num("scans") && { scans: Math.round(num("scans")!) }),
    ...(text("experiment") && { pulses: text("experiment")!.replace(/\.(jxp|ex2)$/i, "") }),
    ...(waits && waits > 0 && { wait: seconds(waits) }),
    ...(temperature !== undefined && temperature > -150 && temperature < 500 && { temperature: `${(temperature > 150 ? temperature : temperature + 273.15).toFixed(0)} K` }),
  };
  const about = { nucleus, mhz, solvent: solventNamed(text("solvent")) };
  const name = title && !STOCK.test(title) ? title : file.replace(/\.jdf$/i, "");
  if (unit === 26 || unit === 13) {
    // a spectrum already, with its axis in ppm or in Hz
    const [a, z] = unit === 13 ? ends.map((e) => e / mhz) : ends;
    const n = points;
    const x = Float64Array.from({ length: n }, (_, i) => a + ((z - a) * i) / Math.max(1, n - 1));
    const up = z > a;
    const turn = (q: Float64Array) => (up ? q : q.slice().reverse());
    return spectrum({ ...about, made: { x: turn(x), y: turn(re), ...(im && { im: turn(im) }) } }, name, file, recorded);
  }
  const width = num("x_sweep") ?? (points - 1) / Math.abs(ends[1] - ends[0]);
  if (!im || !(width > 0) || !(mhz > 0)) throw new ReadError("This JEOL file holds something else than a simple NMR signal.");
  const last = to > from && to < points ? to + 1 : points;
  return spectrum({ ...about, fid: { re: re.slice(from < last ? from : 0, last), im: im.slice(from < last ? from : 0, last), width, centre: num("x_offset") ?? 0, delay: jeolDelay(text("orders"), text("factors"), width, num("x_acq_time"), points) } }, name, file, recorded);
}

/** "Proton", "Carbon13" and "13C" are all in use. */
function nucleusIn(s: string | undefined): string | undefined {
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

/* ---------- folders ---------- */

function findIn({ path, files }: Folder): { read: Read; has: (name: string) => boolean; processed: string[] } {
  const map = new Map(files.map((f) => [f.path.slice(path ? path.length + 1 : 0).toLowerCase(), f]));
  const processed = [...map.keys()].flatMap((k) => /^(pdata\/\d+)\/1r$/.exec(k)?.[1] ?? (k === "1r" ? [""] : [])).sort((a, b) => Number(a.slice(6)) - Number(b.slice(6)));
  return { has: (name) => map.has(name.toLowerCase()), read: async (name) => (await map.get(name.toLowerCase())?.read()) ?? null, processed };
}

/** What two-dimensional and other experiments that can't be read yet are called, to say so. */
export interface FoldersRead {
  set: OfferSet;
  left: string[];
}

/** Read the experiments in these folders. Those that can't be read are named. */
export async function readFolders(folders: Folder[]): Promise<FoldersRead> {
  const offers: Offer[] = [];
  const left: string[] = [];
  for (const f of [...folders].sort((a, b) => a.path.localeCompare(b.path, "en", { numeric: true }))) {
    const { read, has, processed } = findIn(f);
    const flat = has("acqu2s") || has("ser") || [...f.files].some((q) => /2rr$/i.test(q.path));
    try {
      if (flat && !processed.length) throw new ReadError("This is a two-dimensional spectrum, which can't be opened yet.");
      const s = has("procpar") ? await varian(f.path, read) : await bruker(f.path, read, has, processed[0] ?? null);
      offers.push({ name: s.name, detail: `${s.nmr!.nucleus}${s.nmr!.solvent ? ` in ${s.nmr!.solvent}` : ""}, ${placeName(f.path)}`, points: s.x.length, first: true, read: () => s });
    } catch (e) {
      if (folders.length === 1) throw e;
      left.push(`${placeName(f.path)}: ${(e as Error).message}`);
    }
  }
  if (!offers.length) throw new ReadError(left.length ? `None of these ${left.length} experiments could be read. ${left[0]}` : "There is no NMR spectrum in this folder.");
  // spectra of a sample often have the same title, but those of different nuclei are told apart anyway
  const nucleus = (o: Offer) => o.read().nmr!.nucleus;
  const same = (o: Offer) => offers.some((q) => q !== o && q.name === o.name && nucleus(q) === nucleus(o));
  const place = (o: Offer) => placeName(o.read().source);
  return { set: { kind: "sheet", title: "NMR", about: "", offers: offers.map((o) => (same(o) && place(o) !== o.name ? { ...o, name: `${o.name} (${place(o)})`, read: () => ({ ...o.read(), name: `${o.name} (${place(o)})` }) } : o)) }, left };
}

/* ---------- text of TopSpin ---------- */

export const isTopspinText = (top: string): boolean => /^#.*\n(#.*\n)*?#\s*LEFT\s*=\s*[-\d.]+\s*ppm/i.test(top.replace(/\r\n?/g, "\n"));

/** What TopSpin writes with `convbin2asc`: the ends of the axis, and then nothing but heights. */
export function readTopspinText(text: string, file: string): Spectrum {
  const m = /LEFT\s*=\s*([-\d.]+)\s*ppm\.?\s*RIGHT\s*=\s*([-\d.]+)\s*ppm/i.exec(text);
  const y = text.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("#")).map(Number);
  if (!m || y.length < 16 || y.some((v) => !Number.isFinite(v))) throw new ReadError("The numbers of this spectrum can't be read.");
  const [a, z] = [Number(m[1]), Number(m[2])];
  const n = y.length;
  const x = Float64Array.from({ length: n }, (_, i) => z + ((a - z) * i) / (n - 1));
  return plainNmr(x, Float64Array.from(y).reverse(), file.replace(/\.[^.]+$/, ""), file);
}
