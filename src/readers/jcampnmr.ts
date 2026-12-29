import { develop, otherHalf, startWith, steady, type Fid, type Made, type Nmr } from "../core/nmr";
import { solventNamed } from "../core/shifts";
import { ReadError, type Spectrum } from "../core/types";
import { readJcampPlane } from "./jcamp2d";
import { delayOf, settingsOf } from "./nmrparts";
import { missing } from "./trouble";

/*
 * NMR spectra in JCAMP-DX files (Davies and Lampen, Appl. Spectrosc. 47, 1093 (1993)). Most programs for NMR can write
 * them, with the numbers squeezed into letters that stand for digits, differences and repeats.
 */

export const isJcampNmr = (text: string): boolean => /^\s*##\s*TITLE\s*=/i.test(text) && /^##\s*(\.\s*OBSERVE\s*NUCLEUS\s*=|DATA\s*TYPE\s*=.*\bNMR\b)/im.test(text);

/** Names of settings are the same with or without spaces, dashes, slashes and underscores. */
const plain = (key: string) => key.toUpperCase().replace(/[\s\-/_]/g, "");

/** The first letter of a number tells its sign and first digit, and whether it is a value, a difference or a repeat. */
const SQUEEZED = "@ABCDEFGHI";
const SQUEEZED_LESS = "abcdefghi";
const CHANGE = "%JKLMNOPQR";
const CHANGE_LESS = "jklmnopqr";
const AGAIN = "STUVWXYZs";

/** Read a table of values that follow one another at even steps, "X++(Y..Y)". */
export function squeezed(text: string): number[] {
  const out: number[] = [];
  // the first value of a line repeats the last one of the line before, where that ended in differences
  let ended = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\$\$.*$/, "").trim();
    if (!line) continue;
    const parts = line.match(/[@A-IJ-Za-s%?]\d*(?:\.\d+)?|[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]\d+)?/g) ?? [];
    let begun = false;
    let change: number | null = null;
    let first = true;
    for (const part of parts) {
      // the position of the line
      if (!begun) {
        begun = true;
        if (/^[-+.\d]/.test(part)) continue;
      }
      const [c, rest] = [part[0], part.slice(1)];
      const number = (digit: number) => Number(`${digit}${rest}`);
      const at = (list: string) => list.indexOf(c);
      const put = (v: number) => {
        if (first && ended) out.pop();
        first = false;
        out.push(v);
        change = null;
      };
      if (c === "?") put(NaN);
      else if (/[-+.\d]/.test(c)) put(Number(part));
      else if (at(SQUEEZED) >= 0) put(number(at(SQUEEZED)));
      else if (at(SQUEEZED_LESS) >= 0) put(-number(at(SQUEEZED_LESS) + 1));
      else if (at(CHANGE) >= 0 || at(CHANGE_LESS) >= 0) {
        change = at(CHANGE) >= 0 ? number(at(CHANGE)) : -number(at(CHANGE_LESS) + 1);
        out.push(out[out.length - 1] + change);
        first = false;
      } else if (at(AGAIN) >= 0) {
        const last = out[out.length - 1];
        const times = number(at(AGAIN) + 1) - 1;
        if (times > 1e7) throw new ReadError("The numbers in this JCAMP-DX file are damaged.");
        for (let k = 1; k <= times; k++) out.push(change === null ? last : last + k * change);
      }
    }
    ended = change !== null;
  }
  return out;
}

/** Does a file end inside its table? In a whole one another label follows, such as ##END=. */
export const brokenOff = (block: string): boolean => /^##\s*(XY\s*DATA|DATA\s*TABLE)\s*=[^#]*(?![^])/im.test(block);

interface Table {
  first: number;
  last: number;
  /** How many readings the file says it has. */
  said?: number;
  unit: string;
  re: Float64Array;
  im?: Float64Array;
}

const list = (s: string | undefined) => (s ?? "").split(",").map((q) => q.trim());

/** The numbers of one block, whichever of the two ways it has of holding them. */
function tableOf(block: string, s: Map<string, string>, cut: boolean): Table | null {
  const num = (key: string) => (s.has(key) && Number.isFinite(Number(s.get(key))) ? Number(s.get(key)) : undefined);
  /** Where the file ends inside a table, the last number may have lost its end. */
  const values = (body: string, last: boolean, said = 0) => {
    const v = squeezed(body);
    return cut && last && v.length < said ? v.slice(0, -1) : v;
  };
  if (s.has("XYDATA")) {
    const y = values(s.get("XYDATA")!.replace(/^[^\n]*\n?/, ""), true, num("NPOINTS"));
    const by = num("YFACTOR") ?? 1;
    const [first, last] = [num("FIRSTX"), num("LASTX")];
    if (first === undefined || last === undefined || y.length < 16) return null;
    return { first, last, said: num("NPOINTS"), unit: (s.get("XUNITS") ?? "").toUpperCase(), re: Float64Array.from(y, (v) => v * by) };
  }
  if (!s.has("NTUPLES")) return null;
  const symbols = list(s.get("SYMBOL")).map((q) => q.toUpperCase());
  const of = (key: string, symbol: string) => list(s.get(key))[symbols.indexOf(symbol)];
  const [first, last] = [Number(of("FIRST", "X")), Number(of("LAST", "X"))];
  const said = Number(of("VARDIM", "X")) || undefined;
  const page = (symbol: string): Float64Array | undefined => {
    const m = new RegExp(`^##\\s*DATA\\s*TABLE\\s*=\\s*\\(X\\+\\+\\(${symbol}\\.\\.${symbol}\\)\\)[^\\n]*\\n([^#]*)`, "im").exec(block);
    const by = Number(of("FACTOR", symbol)) || 1;
    return m ? Float64Array.from(values(m[1], m.index + m[0].length === block.length, said), (v) => v * by) : undefined;
  };
  const re = page("R") ?? page("Y");
  if (!re || re.length < 16 || !Number.isFinite(first) || !Number.isFinite(last)) return null;
  const im = page("I");
  return { first, last, said, unit: (of("UNITS", "X") ?? "").toUpperCase(), re, ...(im && { im }) };
}

export function readJcampNmr(text: string, file: string): Spectrum[] {
  const tidy = text.replace(/\r\n?/g, "\n");
  const blocks = tidy.split(/^(?=##\s*TITLE\s*=)/im).filter((b) => b.trim());
  const out: Spectrum[] = [];
  let flat = false;
  for (const block of blocks) {
    if (/^##\s*NUM\s*DIM\s*=\s*[2-9]/im.test(block) || /^##\s*PAGE\s*=\s*[FT]1\s*=/im.test(block)) {
      out.push(readJcampPlane(block, file));
      continue;
    }
    const given = settingsOf(block.replace(/^##\s*/gm, "##"));
    const s = new Map([...given].map(([k, v]) => [plain(k), v]));
    const type = (s.get("DATATYPE") ?? s.get("NTUPLES") ?? "").toUpperCase();
    if (/^ND|2D/.test(type)) flat = true;
    if (!/NMR/.test(type) || /^ND|2D|PEAK|ASSIGN/.test(type)) continue;
    const cut = brokenOff(block);
    const t = tableOf(block, s, cut);
    const num = (key: string) => (s.has(key) && Number.isFinite(Number(s.get(key))) ? Number(s.get(key)) : undefined);
    const mhz = num("SF") ?? num(".OBSERVEFREQUENCY") ?? num("BF1");
    const nucleus = (s.get(".OBSERVENUCLEUS") ?? s.get("NUC1") ?? "").replace(/[\^<>\s]/g, "") || undefined;
    if (!t) continue;
    if (!mhz && !/PPM/.test(t.unit)) throw new ReadError("This JCAMP-DX file doesn\u2019t say at which frequency the spectrum was recorded.");
    const solvent = solventNamed((s.get(".SOLVENTNAME") ?? s.get("SOLVENT") ?? "").replace(/[<>]/g, "").trim());
    const signal = /SECOND/.test(t.unit) || /FID/.test(type);
    const n = signal && t.im ? Math.min(t.re.length, t.im.length) : t.re.length;
    // the readings of a copy that broke off mustn't be stretched over the whole axis
    const of = cut ? Math.max(t.re.length, t.said ?? 0) : n;
    if (cut && !signal && !t.im && !t.said) throw new ReadError("This JCAMP-DX file ends too early, and doesn\u2019t say how many readings it had, so their places aren\u2019t known.");
    const title = s.get("TITLE")?.split("\n")[0].trim();
    const [scans, pulses] = [num(".AVERAGES") ?? num("NS"), (s.get(".PULSESEQUENCE") ?? s.get("PULPROG"))?.replace(/[<>]/g, "").trim()];
    const origin = `${s.get("SPECTROMETERDATASYSTEM") ?? ""} ${s.get("ORIGIN") ?? ""}`;
    const maker = /bruker|jeol|varian|agilent|magritek|oxford|nanalysis|thermo/i.exec(origin)?.[0];
    const recorded = { ...(maker && { instrument: `${/jeol/i.test(maker) ? "JEOL" : maker.charAt(0).toUpperCase() + maker.slice(1).toLowerCase()} [model]` }), ...(scans && { scans }), ...(pulses && { pulses }) };
    const base = { nucleus: nucleus && /^\d+[A-Z][a-z]?$/.test(nucleus) ? nucleus : undefined, mhz };

    let fid: Fid | undefined;
    let made: Made | undefined;
    if (signal) {
      if (cut && !(t.im && n > 15)) throw new ReadError("This JCAMP-DX file ends too early, and one channel of its signal is missing.");
      if (!t.im || !mhz) throw new ReadError("The signal in this JCAMP-DX file has only one of its two channels. Save the spectrum instead of the FID.");
      const width = (of - 1) / Math.abs(t.last - t.first);
      const middle = num("SFO1") && num("SF") ? ((num("SFO1")! - num("SF")!) * 1e6) / num("SF")! : num("O1") !== undefined && mhz ? num("O1")! / mhz : 0;
      const back = /^yes$/i.test(s.get("REVERSE") ?? s.get("$REVERSE") ?? "");
      const im = t.im.subarray(0, n);
      fid = { re: steady(t.re.subarray(0, n)), im: steady(back ? im.map((v) => -v) : im), width, centre: middle, delay: delayOf(new Map([...given].map(([k, v]) => [k.replace(/^\$/, ""), v]))) };
    } else {
      // values run from high shifts to low ones, or the other way round
      const [first, last] = t.first < t.last ? [t.first, t.last] : [t.last, t.first];
      const turn = (v: Float64Array) => (t.first < t.last ? v : v.slice().reverse());
      let [a, z] = [first, last];
      if (!/PPM/.test(t.unit)) {
        [a, z] = [first / mhz!, last / mhz!];
        // where 0 Hz isn't 0 ppm, one of these says so
        const high = num("OFFSET");
        const [point, shift] = list(s.get(".SHIFTREFERENCE")).slice(2).map((q) => Number(q.replace(/[()]/g, "")));
        if (high !== undefined && num("SWP")) [a, z] = [high - (z - a), high];
        else if (Number.isFinite(point) && Number.isFinite(shift) && point >= 1 && point <= of) {
          const there = t.first + ((t.last - t.first) * (point - 1)) / (of - 1);
          [a, z] = [a, z].map((v) => v - there / mhz! + shift);
        }
      }
      const before = t.first < t.last ? 0 : of - n;
      const x = Float64Array.from({ length: n }, (_, i) => a + ((z - a) * (before + i)) / (of - 1));
      made = { x, y: steady(turn(t.re)), ...(t.im?.length === n && { im: steady(otherHalf(turn(t.re), turn(t.im))) }) };
    }
    const guess = made && made.x[n - 1] >= 30 ? "13C" : "1H";
    const about: Omit<Nmr, "how"> = { nucleus: base.nucleus ?? guess, mhz: mhz ?? (guess === "1H" ? 400 : 100.6), ...((!base.nucleus || !mhz) && { guessed: true }), ...(solvent && { solvent }), ...(/dept|apt|jmod/i.test(pulses ?? "") && { both: true }), ...(fid && { fid }), ...(made && { made }) };
    const nmr: Nmr = { ...about, how: startWith(about) };
    const { x, y } = develop(nmr);
    out.push({ name: title || file.replace(/\.[^.]+$/, ""), source: file, kind: "nmr", x, y, xUnit: "ppm", yUnit: "", nmr, recorded, warnings: [...missing(t.said ?? of, n), ...(cut && !signal && t.im ? ["This file ends too early. The second channel of its spectrum isn\u2019t whole, so its phase can\u2019t be turned."] : [])] });
  }
  if (!out.length) throw new ReadError(flat ? "This JCAMP-DX file has a two-dimensional spectrum in a layout that this program doesn\u2019t know." : "There is no NMR spectrum in this JCAMP-DX file that this program can read.");
  // a file can have the signal and the spectrum that was made from it, which are one thing here
  const [spectra, signals] = [out.filter((s) => s.nmr?.made), out.filter((s) => s.nmr?.fid)];
  if (spectra.length === 1 && signals.length === 1 && spectra[0].nmr!.nucleus === signals[0].nmr!.nucleus) {
    spectra[0].nmr!.fid = signals[0].nmr!.fid;
    return spectra;
  }
  return out;
}
