import { frequencyOf } from "../core/nmr";
import type { Mode, PlaneFid, Sheet } from "../core/plane";
import { solventNamed } from "../core/shifts";
import { ReadError, type Recorded, type Spectrum } from "../core/types";
import { brokenOff, squeezed } from "./jcampnmr";
import { editedBy, FILLED, MODES, notPlane, planeOf, reduced, sortOf, strange } from "./nmr2d";
import { delayOf } from "./nmrparts";
import { missing } from "./trouble";

/*
 * NMR spectra with two dimensions in JCAMP-DX files. Each row is a "page" of its own, with the wait or the shift that it
 * belongs to. Settings that both axes have are given twice, first for the axis across.
 */

const plain = (key: string) => key.toUpperCase().replace(/[\s\-/_]/g, "");
const list = (s: string | undefined) => (s ?? "").split(",").map((q) => q.trim());
const NUCLEUS = /^\d+[A-Z][a-z]?$/;
const MOST = 2 ** 25;

/** How the rows are to be put together, by what the file calls it. */
function modeOf(scheme: string): Mode | undefined {
  const s = scheme.toLowerCase().replace(/[^a-z]/g, "");
  if (/notphasesensitive|magnitude|^qf/.test(s)) return "size";
  if (/echo/.test(s)) return "echo";
  if (/states.*tppi/.test(s)) return "states-tppi";
  if (/states|hyper/.test(s)) return "states";
  return /tppi/.test(s) ? "tppi" : undefined;
}

/** Signals that turn the other way round along the waits, put right. */
function reversed(re: Float32Array, im: Float32Array, nx: number, mode: Mode): void {
  const rows = re.length / nx;
  for (const part of [re, im]) {
    for (let r = 1; r < rows; r += 2) {
      const [own, before] = [part.subarray(r * nx, (r + 1) * nx), part.subarray((r - 1) * nx, r * nx)];
      if (mode === "echo") {
        const kept = own.slice();
        own.set(before);
        before.set(kept);
      } else if (mode !== "size") own.forEach((v, i) => (own[i] = -v));
    }
  }
}

export function readJcampPlane(block: string, file: string): Spectrum {
  const pages = block.split(/^##\s*PAGE\s*=/im);
  const settings = new Map<string, string[]>();
  for (const part of pages[0].split(/^##/m).slice(1)) {
    const m = /^([^=\n]*)=([^]*)$/.exec(part);
    if (!m) continue;
    const key = plain(m[1]);
    settings.set(key, [...(settings.get(key) ?? []), m[2].replace(/\$\$.*$/gm, "").replace(/^\s*<([^>]*)>\s*$/, "$1").trim()]);
  }
  const text = (key: string, which = 0) => settings.get(key)?.[which];
  /** A setting of the maker, for the axis across or up. */
  const own = (key: string, way: 0 | 1): number | undefined => {
    const v = text(`$${key}`, way);
    return v && Number.isFinite(Number(v)) ? Number(v) : undefined;
  };
  const symbols = list(text("SYMBOL")).map((q) => q.toUpperCase());
  // the axis from page to page comes first, then the one along a page
  if (symbols.findIndex((q) => /^[YRI]$/.test(q)) !== 2) throw new ReadError("This JCAMP-DX file has more than two dimensions, which can't be opened.");
  const along = symbols[1];
  const of = (key: string, way: 0 | 1) => list(text(key))[way ? 0 : 1];
  const num = (key: string, way: 0 | 1) => Number(of(key, way));
  const nx = Math.round(num("VARDIM", 0));
  const signals = symbols.includes("R") && symbols.includes("I") && /SEC/i.test(of("UNITS", 0) ?? "");
  const factor = (symbol: string) => Number(list(text("FACTOR"))[symbols.indexOf(symbol)]) || 1;

  const table = new RegExp(`^##\\s*DATA\\s*TABLE\\s*=\\s*\\(\\s*${along}\\s*\\+\\+\\s*\\(([YRI])\\.\\.[YRI]\\)\\)[^\\n]*\\n([^#]*)`, "im");
  const rows = pages.slice(1).flatMap((page) => {
    const m = table.exec(page);
    return m ? [{ at: Number(/([-+.\deE]+)\s*$/.exec(page.slice(0, page.indexOf("\n")))?.[1]), symbol: m[1].toUpperCase(), body: m[2] }] : [];
  });
  // the last row of a copy that broke off isn't whole
  const cut = brokenOff(block);
  if (cut && rows.length && squeezed(rows[rows.length - 1].body).length < nx) rows.pop();
  const [first, second] = (signals ? ["R", "I"] : [rows[0]?.symbol ?? "Y"]).map((k) => rows.filter((r) => r.symbol === k));
  if (cut && signals && first.length > second.length) first.pop();
  const ny = first.length;
  /** How many rows there were. Those that are left keep their places. */
  const all = cut ? Math.max(ny, Math.round(num("VARDIM", 1)) || 0) : ny;
  const short = missing(all, ny, "rows");
  if (!(nx > 15) || ny < 8 || nx * ny > MOST || (signals && second.length !== ny)) throw new ReadError("This JCAMP-DX file is damaged, or it holds something else than a two-dimensional NMR spectrum.");
  const filled = (from: typeof rows): Float32Array => {
    const by = factor(from[0].symbol);
    const out = new Float32Array(nx * ny);
    from.forEach((r, j) => out.set(squeezed(r.body).slice(0, nx).map((v) => v * by), j * nx));
    return out;
  };

  const tidy = (s: string | undefined) => (s ?? "").replace(/[\^<>\s]/g, "");
  const named = list(text(".NUCLEUS")).map(tidy);
  const nucleus = [named[1], tidy(text(".OBSERVENUCLEUS")), tidy(text("$NUC1"))].find((n) => n && NUCLEUS.test(n)) ?? "1H";
  const other = [named[0], tidy(text("$NUC1", 1)), tidy(text("$INDIRECTNUCLEUS"))].find((n) => n && NUCLEUS.test(n)) ?? nucleus;
  const mhz = own("SF", 0) ?? own("BF1", 0) ?? (Number(text(".OBSERVEFREQUENCY")) || undefined);
  if (!mhz) throw new ReadError("This JCAMP-DX file doesn\u2019t say at which frequency the spectrum was recorded.");
  const expected = other === nucleus ? mhz : frequencyOf(other, mhz / (frequencyOf(nucleus, 1) || 1));
  const near = (v: number | undefined) => (v !== undefined && Math.abs(v / expected - 1) < 1e-2 ? v : undefined);
  const mhz2 = near(own("SF", 1)) ?? near(own("BF1", 1)) ?? expected;

  const pulses = (text(".PULSESEQUENCE") ?? text("$PULPROG") ?? "").trim();
  const refused = notPlane(pulses);
  if (refused) throw new ReadError(refused);
  const scans = Number(text(".AVERAGES")) || own("NS", 0);
  const maker = /bruker|jeol|varian|agilent|magritek|oxford|nanalysis|thermo/i.exec(`${/^##\s*JCAMP.*$/im.exec(pages[0])?.[0] ?? ""} ${text("SPECTROMETERDATASYSTEM") ?? ""} ${text("ORIGIN") ?? ""}`)?.[0];
  const recorded: Recorded = { ...(maker && { instrument: `${/jeol/i.test(maker) ? "JEOL" : maker.charAt(0).toUpperCase() + maker.slice(1).toLowerCase()} [model]` }), ...(scans && { scans }), ...(pulses && { pulses }) };
  const about = { sort: sortOf(pulses), nuclei: [nucleus, other] as [string, string], mhz: [mhz, mhz2] as [number, number], solvent: solventNamed((text(".SOLVENTNAME") ?? text("$SOLVENT") ?? "").trim()), edited: editedBy(pulses, [nucleus, other]) };
  const name = text("TITLE")?.split("\n")[0].trim() || file.replace(/\.[^.]+$/, "");

  if (signals) {
    const step = (way: 0 | 1, n: number) => Math.abs(num("LAST", way) - num("FIRST", way)) / (n - 1);
    const mode = MODES[own("FNMODE", 1) ?? 0] ?? modeOf(text(".ACQUISITIONSCHEME") ?? "") ?? "size";
    const pairs = mode !== "size" && mode !== "tppi";
    // the waits written on the pages are surer than those at the top, but some programs give them in microseconds
    const waits = first.map((r) => r.at).filter(Number.isFinite);
    const different = new Set(waits).size;
    const paged = different > 1 ? Math.abs(waits[waits.length - 1] - waits[0]) / (different - 1) : 0;
    // two rows of a pair belong to one wait, but some programs count on from row to row, as if each had a wait of its own
    const wait = paged > 0 ? (paged > 0.1 ? paged / 1e6 : paged) * (pairs && different > 0.75 * ny ? 2 : 1) : step(1, pairs ? all / 2 : all);
    const width = own("SWH", 0) ?? 1 / step(0, nx);
    const [wide, sent] = [own("SW", 1), own("SFO1", 1)];
    // rows that follow at half the usual wait say twice the width
    const width2 = wide && sent ? wide * sent : 1 / wait / (mode === "tppi" ? 2 : 1);
    if (!(width > 0) || !(width2 > 0) || !Number.isFinite(width + width2)) throw new ReadError("This JCAMP-DX file doesn\u2019t say how wide the spectrum is.");
    const centre = (way: 0 | 1, zero: number) => ((own("SFO1", way) ?? zero) - zero) * (1e6 / zero);
    const filter = new Map(["GRPDLY", "DIGMOD", "DSPFVS", "DECIM"].flatMap((k) => (text(`$${k}`) === undefined ? [] : [[k, text(`$${k}`)!] as [string, string]])));
    const [re, im] = [filled(first), filled(second)];
    // the signals of some spectrometers turn the other way round, along either axis
    const turns = (way: 0 | 1) => /^yes$/i.test(text("$REVERSE", way) ?? "");
    if (turns(0)) im.forEach((v, k) => (im[k] = -v));
    if (turns(1)) reversed(re, im, nx, mode);
    // a recording that began a few points late, of which this counts both channels, lacks those at its start
    const late = Math.min(16, Math.max(0, -(own("TDOFF", 0) ?? 0) / 2));
    const fid: PlaneFid = { re, im, points: nx, mode, width: [width, width2], centre: [centre(0, mhz), centre(1, mhz2)], delay: delayOf(filter) - late };
    return planeOf({ ...about, fid }, name, file, { ...recorded, increments: ny }, [...strange(pulses, mode, about.nuclei), ...short]);
  }

  /** The shifts of the first and the last value along an axis. */
  const ends = (way: 0 | 1, zero: number): [number, number] => {
    const [a, z] = [num("FIRST", way), num("LAST", way)];
    if (/PPM/i.test(of("UNITS", way) ?? "")) return [a, z];
    const high = own("OFFSET", way);
    const wide = Math.abs(z - a) / zero;
    // some files say instead which shift the first point has
    const [point, shift] = way ? [] : list(text(".SHIFTREFERENCE")).slice(2).map((q) => Number(q.replace(/[()]/g, "")));
    if (high === undefined && Number.isFinite(point) && Number.isFinite(shift) && point <= 1) return a > z ? [shift, shift - wide] : [shift, shift + wide];
    if (high === undefined) return [a / zero, z / zero];
    return a > z ? [high, high - wide] : [high - wide, high];
  };
  const [x, y] = [ends(0, mhz), ends(1, mhz2)];
  if (all > ny) y[1] = y[0] + ((y[1] - y[0]) * (ny - 1)) / (all - 1);
  if (![...x, ...y].every(Number.isFinite) || x[0] === x[1] || y[0] === y[1]) throw new ReadError("This JCAMP-DX file doesn\u2019t say which shifts its values belong to.");
  const given = filled(first);
  const z = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) z[(y[0] > y[1] ? ny - 1 - j : j) * nx + (x[0] > x[1] ? nx - 1 - i : i)] = given[j * nx + i];
  const up = ([a, b]: [number, number]): [number, number] => [Math.min(a, b), Math.max(a, b)];
  const made: Sheet = reduced({ z, nx, ny, x: up(x), y: up(y), grain: FILLED });
  return planeOf({ ...about, made }, name, file, recorded, short);
}
