import { compact, toNm, type Micrograph } from "../core/micrograph";
import { ReadError, type Spectrum } from "../core/types";
import type { Collection, Offer } from "./sets";
import { shotFromTia } from "./tiff";
import { missing } from "./trouble";

/*
 * .ser files from FEI's TIA (ES Vision): pictures from a camera or a scan, and EDX spectra. Layout as described by
 * C. Boothroyd (https://personal.ntu.edu.sg/cbb/info/TIAformat/).
 */

export const isSer = (b: Uint8Array): boolean => b.length > 34 && b[0] === 0x49 && b[1] === 0x49 && b[2] === 0x97 && b[3] === 0x01;

/** The file that TIA keeps beside a .ser, which says how it was recorded. */
export const isEmi = (b: Uint8Array): boolean => b.length > 2000 && b[0] === 0x4a && b[1] === 0x4b && b[2] === 0x00;

export const readEmi = (b: Uint8Array): Micrograph["recorded"] | null => {
  const text = new TextDecoder("windows-1252").decode(b);
  const at = text.indexOf("<ExperimentalDescription>");
  return at < 0 ? null : shotFromTia(text.slice(at, at + 20_000));
};

/** Each kind of number that values are stored as: its size and how to read it. */
const KINDS: Record<number, [number, (v: DataView, at: number) => number]> = {
  1: [1, (v, p) => v.getUint8(p)],
  2: [2, (v, p) => v.getUint16(p, true)],
  3: [4, (v, p) => v.getUint32(p, true)],
  4: [1, (v, p) => v.getInt8(p)],
  5: [2, (v, p) => v.getInt16(p, true)],
  6: [4, (v, p) => v.getInt32(p, true)],
  7: [4, (v, p) => v.getFloat32(p, true)],
  8: [8, (v, p) => v.getFloat64(p, true)],
};

export function readSer(b: Uint8Array, source: string): { picture: Micrograph } | { spectra: Collection } {
  const damaged = () => new ReadError("This .ser file is cut short or damaged.");
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const wide = v.getUint16(4, true) >= 0x220;
  const kind = v.getUint32(6, true);
  const there = v.getUint32(18, true);
  if (!there) throw new ReadError("Nothing was recorded in this file.");
  const offsets = wide ? Number(v.getBigUint64(22, true)) : v.getUint32(22, true);
  const starts = Array.from({ length: Math.min(there, 100_000) }, (_, i) => offsets + (wide ? 8 : 4) * i)
    .filter((p) => p + (wide ? 8 : 4) <= b.length)
    .map((p) => (wide ? Number(v.getBigUint64(p, true)) : v.getUint32(p, true)));
  const values = (at: number, type: number, n: number): Float64Array => {
    const k = KINDS[type];
    if (!k || at + k[0] * n > b.length || n < 1) throw damaged();
    return Float64Array.from({ length: n }, (_, i) => k[1](v, at + k[0] * i));
  };
  const name = source.replace(/\.[^.]+$/, "");
  try {
    if (kind === 0x4122) {
      const p = starts[0];
      const step = Math.abs(v.getFloat64(p + 8, true));
      const [type, width, height] = [v.getUint16(p + 40, true), v.getInt32(p + 42, true), v.getInt32(p + 46, true)];
      if (!(width > 0 && height > 0)) throw damaged();
      const up = compact(values(p + 50, type, width * height));
      const data = up.slice();
      for (let y = 0; y < height; y++) data.set(up.subarray((height - 1 - y) * width, (height - y) * width), y * width); // stored from the bottom up
      const pixel = toNm(step, "m");
      // the same number is used for patterns, where it is in 1/m and so far above any length
      const inverse = step > 1 ? toNm(step, "1/m") : null;
      const s = inverse ?? pixel;
      return { picture: { name, source, width, height, data, pixel: s?.value, unit: s?.unit ?? "nm", scaleFrom: s ? "file" : undefined, recorded: {}, warnings: there > 1 ? [`This file is a series of ${there} pictures. The first is shown.`] : [] } };
    }
    if (kind !== 0x4120) throw new ReadError("This .ser file holds neither pictures nor spectra.");
    const spectrum = (p: number, label: string): Spectrum => {
      const [offset, step, element, type, n] = [v.getFloat64(p, true), v.getFloat64(p + 8, true), v.getInt32(p + 16, true), v.getUint16(p + 20, true), v.getInt32(p + 22, true)];
      const y = values(p + 26, type, n);
      // TIA keeps energies in eV
      return { name: label, source, kind: "edx", x: Float64Array.from(y, (_, i) => (offset + (i - element) * step) / 1000), y, xUnit: "keV", yUnit: "counts", warnings: [] };
    };
    const offers = starts.map((p, i): Offer => ({ name: starts.length > 1 ? `Spectrum ${i + 1}` : name, detail: "", points: v.getInt32(p + 22, true), read: () => spectrum(p, starts.length > 1 ? `${name}, ${i + 1}` : name) }));
    if (starts.length > 1) {
      // one of many places holds few counts; together they show what is there
      const sum = (): Spectrum => {
        const all = starts.map((p) => spectrum(p, name));
        const same = all.filter((s) => s.y.length === all[0].y.length);
        return { ...all[0], name: `${name}, sum of ${same.length}`, y: all[0].y.map((_, i) => same.reduce((n, s) => n + s.y[i], 0)), warnings: missing(there, starts.length, "spectra") };
      };
      offers.unshift({ first: true, name: "All added up", detail: `${starts.length} spectra`, points: offers[0].points, read: sum });
    }
    return { spectra: { sets: [{ kind: "part", title: name, about: "X-ray spectra", offers }] } };
  } catch (e) {
    throw e instanceof ReadError ? e : damaged();
  }
}
