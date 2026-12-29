import { develop, otherHalf, plainNmr, startWith, steady, type Fid, type Made, type Nmr } from "../core/nmr";
import { solventNamed } from "../core/shifts";
import { ReadError, type Recorded, type Spectrum } from "../core/types";
import type { Offer, OfferSet } from "./sets";
import { brukerPlane, readJeolPlane, varianPlane } from "./nmr2d";
import { BOTH, delayOf, jeolDelay, jeolFile, jeolFrequency, jeolRecorded, listIn, nucleusIn, numberIn, numbers, placeName, procpar, seconds, settingsOf, STOCK, VARIAN_NUCLEUS, type Loose, type Read } from "./nmrparts";
import { decode } from "./text";

export { isJeol } from "./nmrparts";
export type { Loose } from "./nmrparts";

/*
 * NMR spectra as spectrometers leave them. Bruker and Varian (Agilent) write a folder for each experiment, with the
 * signal, its settings and, for Bruker, the spectra that were made from it. JEOL writes one file. The layouts are those
 * that nmrglue (https://www.nmrglue.com) and the manuals of the makers describe.
 */

const PARTS = /^(fid|ser|difflist|difframp|vdlist|vclist|nuslist|fq\dlist|gpnam\d+|preemp_.*|cag_pars?|clevels|ea|assocs|acqu\d?s?|procs?|proc\d?s?|1r|1i|2[ri][ri]|title|procpar|log|text|uxnmr\.(par|info)|pulseprogram|format\.temp|scon2|vtc_pid_settings|audita\.txt|auditp\.txt|precom\.output|spnam\d+|cpdprg\d*|shimvalues|specpar|outd|used_from|thumb\.png|intrng|peaks|peak\.txt|peaklist\.xml|int\.txt|integrals\.txt|parm\.txt|meta(\.ext)?)$/i;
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
  // whatever else a spectrometer leaves in the folder has no ending, or lies in one of its own folders
  const loose = rest.filter((f) => {
    const home = out.find((o) => f.path.startsWith(o.path ? `${o.path}/` : ""));
    if (!home) return true;
    const inside = f.path.slice(home.path ? home.path.length + 1 : 0);
    if (!/^(lists|pdata)\//i.test(inside) && (inside.includes("/") || inside.includes("."))) return true;
    home.files.push(f);
    return false;
  });
  return { folders: out, rest: loose };
}

/* ---------- Bruker ---------- */

async function bruker(path: string, read: Read, has: (name: string) => boolean, processed: string | null): Promise<Spectrum> {
  const textOf = async (name: string | null) => {
    const b = name === null ? null : await read(name);
    return b ? decode(b) : "";
  };
  const at = processed === null ? null : (file: string) => (processed ? `${processed}/${file}` : file);
  const a = settingsOf(await textOf(has("acqus") ? "acqus" : "acqu"));
  const p = settingsOf(await textOf(at && (has(at("procs")) ? at("procs") : at("proc"))));
  const nucleus = [a.get("NUC1"), a.get("NUCLEUS"), p.get("AXNUC")].find((n) => n && /^\d+[A-Z][a-z]?$/.test(n));
  // the frequency that stands for 0 ppm. A folder that was never processed has the SF of whatever was processed before it.
  const done = at !== null && has(at("1r"));
  const zero = (done ? numberIn(p, "SF") : undefined) ?? numberIn(a, "BF1") ?? numberIn(p, "SF") ?? numberIn(a, "SFO1");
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
  if (!fid && !made) throw new ReadError("This folder has no signal (fid) and no spectrum (1r) in it.");

  const title = (await textOf(at ? at("title") : "pdata/1/title")).split(/\r?\n/).map((l) => l.trim()).find((l) => l && !STOCK.test(l));
  const model = a.get("INSTRUM");
  const waits = listIn(a, "D")[1];
  const temperature = numberIn(a, "TE");
  const recorded: Recorded = {
    instrument: `Bruker ${model && !/^(spect|spectrometer|nmr)\d*$/i.test(model) ? model.toUpperCase() : "[model]"}`,
    ...(numberIn(a, "NS") && { scans: numberIn(a, "NS") }),
    ...(a.get("PULPROG") && { pulses: a.get("PULPROG") }),
    ...(waits > 0 && { wait: seconds(waits) }),
    ...(!fid && width && numberIn(a, "TD") && { recording: seconds(numberIn(a, "TD")! / 2 / width) }),
    ...(temperature && temperature > 100 && { temperature: `${temperature.toFixed(0)} K` }),
  };
  const solvent = a.get("SOLVENT");
  return spectrum({ nucleus, mhz: zero, solvent: solventNamed(solvent), fid, made, both: BOTH.test(a.get("PULPROG") ?? "") }, title ?? placeName(path), path, recorded, warnings);
}

/** A trace of what was read. Where the file has a spectrum, somebody has treated it already, so that is shown first. */
function spectrum(n: Omit<Nmr, "how">, name: string, source: string, recorded: Recorded, warnings: string[] = []): Spectrum {
  const nmr: Nmr = { ...n, ...(n.fid && { fid: { ...n.fid, re: steady(n.fid.re), im: steady(n.fid.im) } }), ...(n.made && { made: { x: n.made.x, y: steady(n.made.y), ...(n.made.im && { im: steady(otherHalf(n.made.y, n.made.im)) }) } }), how: startWith(n) };
  for (const k of ["solvent", "fid", "made", "both"] as const) if (!nmr[k]) delete nmr[k];
  const { x, y } = develop(nmr);
  return { name, source, kind: "nmr", x, y, xUnit: "ppm", yUnit: "", nmr, recorded, warnings };
}

/* ---------- Varian and Agilent ---------- */

export async function varian(path: string, read: Read): Promise<Spectrum> {
  const [settings, b] = [await read("procpar"), await read("fid")];
  if (!settings || !b) throw new ReadError("A Varian or Agilent folder needs both its files, fid and procpar. Open the whole folder.");
  const s = procpar(decode(settings));
  if (Number(s.get("ni")?.[0]) > 1) return varianPlane(path, read);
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

export function readJeol(b: Uint8Array, file: string): Spectrum {
  if (b[12] === 2) return readJeolPlane(b, file);
  if (b[12] !== 1) throw new ReadError("This JEOL file has more than two dimensions, which can't be opened.");
  const f = jeolFile(b);
  const { v, little, size, start, num, text, title } = f;
  const kind = b[24];
  const unit = b[33];
  const points = v.getUint32(176);
  const [from, to] = [v.getUint32(208), v.getUint32(240)];
  const ends = [v.getFloat64(272), v.getFloat64(336)];
  const complex = kind === 3 || kind === 4;
  if (!points || points > 2 ** 26 || start + (complex ? 2 : 1) * points * size > b.length) throw new ReadError("This JEOL file is damaged, or its layout is not known.");
  const column = (k: number) => Float64Array.from({ length: points }, (_, i) => (size === 8 ? v.getFloat64(start + (k * points + i) * 8, little) : v.getFloat32(start + (k * points + i) * 4, little)));
  const [re, im] = [column(0), complex ? column(1) : null];

  const nucleus = nucleusIn(text("x_domain")) ?? "1H";
  const mhz = jeolFrequency(f, "x");
  const recorded = jeolRecorded(f);
  const about = { nucleus, mhz, solvent: solventNamed(text("solvent")) };
  const name = title && !STOCK.test(title) ? title : file.replace(/\.jdf$/i, "");
  if (unit === 26 || unit === 13) {
    // a spectrum already, with its axis in ppm or in Hz
    const [a, z] = unit === 13 ? ends.map((e) => e / mhz) : ends;
    const n = points;
    const x = Float64Array.from({ length: n }, (_, i) => a + ((z - a) * i) / Math.max(1, n - 1));
    const up = z > a;
    const turn = (q: Float64Array) => (up ? q : q.slice().reverse());
    const long = num("x_acq_time");
    return spectrum({ ...about, made: { x: turn(x), y: turn(re), ...(im && { im: turn(im) }) } }, name, file, { ...recorded, ...(long && { recording: seconds(long) }) });
  }
  const width = num("x_sweep") ?? (points - 1) / Math.abs(ends[1] - ends[0]);
  if (!im || !(width > 0) || !(mhz > 0)) throw new ReadError("This JEOL file holds something else than a simple NMR signal.");
  const last = to > from && to < points ? to + 1 : points;
  // the signals of these spectrometers turn the other way round
  return spectrum({ ...about, fid: { re: re.slice(from < last ? from : 0, last), im: im.slice(from < last ? from : 0, last).map((q) => -q), width, centre: num("x_offset") ?? 0, delay: jeolDelay(text("orders"), text("factors"), width, num("x_acq_time"), points) } }, name, file, recorded);
}

/* ---------- folders ---------- */

function findIn({ path, files }: Folder): { read: Read; has: (name: string) => boolean; processed: string[]; planes: string[] } {
  const map = new Map(files.map((f) => [f.path.slice(path ? path.length + 1 : 0).toLowerCase(), f]));
  /** Where a file with this name lies among the finished spectra. */
  const among = (name: string) => [...map.keys()].flatMap((k) => (k === name ? [""] : k.endsWith(`/${name}`) && /^pdata\/\d+$/.test(k.slice(0, -name.length - 1)) ? [k.slice(0, -name.length - 1)] : [])).sort((a, b) => Number(a.slice(6)) - Number(b.slice(6)));
  const processed = among("1r");
  return { planes: [...among("2rr"), ...among("procs"), ...among("proc"), ...among("title")], has: (name) => map.has(name.toLowerCase()), read: async (name) => (await map.get(name.toLowerCase())?.read()) ?? null, processed };
}

/** What was read, and why some couldn't be. */
export interface FoldersRead {
  set: OfferSet;
  left: string[];
}

/** Which experiment a spectrum is from: "13C", "HSQC" or "DOSY". */
const whatOf = (s: Spectrum): string => (s.plane ? (s.plane.sort === "2D" ? `2D ${s.plane.nuclei.join(", ")}` : s.plane.sort) : s.dosy ? `${s.dosy.nucleus} DOSY` : (s.nmr?.nucleus ?? ""));

/** Read the experiments in these folders. Those that can't be read are named. */
export async function readFolders(folders: Folder[]): Promise<FoldersRead> {
  const offers: Offer[] = [];
  const left: string[] = [];
  for (const f of [...folders].sort((a, b) => a.path.localeCompare(b.path, "en", { numeric: true }))) {
    const { read, has, processed, planes } = findIn(f);
    const flat = has("ser") || (planes.length > 0 && has(planes[0] ? `${planes[0]}/2rr` : "2rr")) || (has("acqu2s") && !has("fid") && !processed.length);
    try {
      const s = has("procpar") ? await varian(f.path, read) : flat ? await brukerPlane(f.path, read, has, planes[0] ?? "") : await bruker(f.path, read, has, processed[0] ?? null);
      const solvent = (s.nmr ?? s.plane ?? s.dosy)?.solvent;
      offers.push({ name: s.name, detail: `${whatOf(s)}${solvent ? ` in ${solvent}` : ""}, ${placeName(f.path)}`, points: s.x.length, first: true, read: () => s });
    } catch (e) {
      if (folders.length === 1) throw e;
      left.push(`${placeName(f.path)}: ${(e as Error).message}`);
    }
  }
  if (!offers.length) throw new ReadError(left.length ? `None of these ${left.length} experiments could be read. ${left[0]}` : "There is no NMR spectrum in this folder.");
  // spectra of a sample often have the same title, but those of different nuclei are told apart anyway
  const same = (o: Offer) => offers.some((q) => q !== o && q.name === o.name && whatOf(q.read()) === whatOf(o.read()));
  const place = (o: Offer) => placeName(o.read().source);
  return { set: { kind: "part", title: "NMR", about: "", offers: offers.map((o) => (same(o) && place(o) !== o.name ? { ...o, name: `${o.name} (${place(o)})`, read: () => ({ ...o.read(), name: `${o.name} (${place(o)})` }) } : o)) }, left };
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
