import { crc32 } from "../core/png";
import { ReadError } from "../core/types";
import { decode } from "./text";

/* Word, Excel and PowerPoint files are zip archives (https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT). */

export interface Archive {
  names: string[];
  /** The bytes of a file in the archive, or null if there is no such file. */
  read(name: string): Promise<Uint8Array | null>;
  text(name: string): Promise<string | null>;
}

export const isZip = (b: Uint8Array): boolean => b[0] === 0x50 && b[1] === 0x4b && (b[2] === 3 || b[2] === 5);

/** More than any workbook needs. A damaged or hostile archive can unpack to far more than its own size. */
const MOST = 1e9;

const broken = () => new ReadError("This file is damaged and couldn't be unpacked.");

export function openZip(b: Uint8Array): Archive {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let end = b.length - 22;
  while (end >= 0 && end > b.length - 22 - 65536 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0 || v.getUint32(end, true) !== 0x06054b50) throw broken();
  const files = new Map<string, { at: number; packed: number; size: number; method: number; sum: number }>();
  let p = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    if (p + 46 > b.length || v.getUint32(p, true) !== 0x02014b50) throw broken();
    const [name, extra, note] = [28, 30, 32].map((o) => v.getUint16(p + o, true));
    files.set(decode(b.subarray(p + 46, p + 46 + name)), { at: v.getUint32(p + 42, true), packed: v.getUint32(p + 20, true), size: v.getUint32(p + 24, true), method: v.getUint16(p + 10, true), sum: v.getUint32(p + 16, true) });
    p += 46 + name + extra + note;
  }

  const read = async (name: string): Promise<Uint8Array | null> => {
    const f = files.get(name);
    if (!f) return null;
    if (f.at + 30 > b.length || v.getUint32(f.at, true) !== 0x04034b50 || f.size > MOST) throw broken();
    const start = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true);
    const packed = b.subarray(start, start + f.packed);
    if (packed.length !== f.packed || (f.method === 0 && f.packed !== f.size)) throw broken();
    if (f.method !== 0 && f.method !== 8) throw broken();
    const whole = f.method === 0 ? packed : await inflate(packed, f.size).catch(() => {
      throw broken();
    });
    // one wrong bit can change many numbers. Some programs leave the checksum out, as zero
    if (f.sum && crc32(whole) !== f.sum) throw broken();
    return whole;
  };
  return {
    names: [...files.keys()],
    read,
    text: async (name) => {
      const bytes = await read(name);
      return bytes && decode(bytes).replace(/^\ufeff/, "");
    },
  };
}

/** Unpack to exactly so many bytes. Rejects when there are more or fewer. */
export async function inflate(packed: Uint8Array, size: number, how: CompressionFormat = "deflate-raw"): Promise<Uint8Array<ArrayBuffer>> {
  const out = new Uint8Array(size);
  let at = 0;
  const stream = new Blob([packed as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream(how));
  for (const reader = stream.getReader(); ; ) {
    const { done, value } = await reader.read();
    if (done) break;
    out.set(value, at); // throws if there is more than was said
    at += value.length;
  }
  if (at !== size) throw new Error("too short");
  return out;
}
