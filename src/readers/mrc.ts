import { compact, type Micrograph, type Pixels } from "../core/micrograph";
import { ReadError } from "../core/types";

/* The MRC format of electron cryo-microscopy (https://www.ccpem.ac.uk/mrc_format/mrc2014.php). */

export const isMrc = (b: Uint8Array): boolean => b.length > 1024 && b[208] === 0x4d && b[209] === 0x41 && b[210] === 0x50 && (b[211] === 0x20 || b[211] === 0);

export function readMrc(b: Uint8Array, source: string): Micrograph {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const little = b[212] !== 0x11;
  const whole = (word: number) => v.getInt32(4 * (word - 1), little);
  const [width, height, depth, mode] = [1, 2, 3, 4].map(whole);
  const start = 1024 + whole(24);
  const size = { 0: 1, 1: 2, 2: 4, 6: 2, 12: 2 }[mode];
  if (!size) throw new ReadError(`This kind of MRC file (mode ${mode}) can't be opened.`);
  const n = width * height;
  if (!(width > 0 && height > 0) || start + n * size > b.length) throw new ReadError("This MRC file is cut short or damaged.");
  const get = (p: number) => (mode === 0 ? v.getInt8(p) : mode === 1 ? v.getInt16(p, little) : mode === 2 ? v.getFloat32(p, little) : mode === 6 ? v.getUint16(p, little) : half(v.getUint16(p, little)));
  const raw = new Float32Array(n);
  // rows run from the bottom up
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) raw[(height - 1 - y) * width + x] = get(start + size * (y * width + x));
  const data: Pixels = compact(raw);
  const across = v.getFloat32(40, little) / whole(8); // the cell in ångström over its number of steps
  const pixel = across > 0 && Number.isFinite(across) ? across / 10 : undefined;
  return { name: source.replace(/\.[^.]+$/, ""), source, width, height, data, pixel, unit: "nm", scaleFrom: pixel ? "file" : undefined, recorded: { method: "TEM" }, warnings: depth > 1 ? [`This file is a stack of ${depth} pictures. The first is shown.`] : [] };
}

/** A decimal number in 16 bits. */
const half = (h: number): number => {
  const [sign, e, m] = [h & 0x8000 ? -1 : 1, (h >> 10) & 31, h & 1023];
  return sign * (e === 0 ? m * 2 ** -24 : e === 31 ? NaN : (1 + m / 1024) * 2 ** (e - 15));
};
