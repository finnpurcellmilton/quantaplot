import { ReadError } from "../core/types";

/*
 * The container of old Office files, a small file system in a file. Layout from Microsoft's [MS-CFB]
 * (https://learn.microsoft.com/openspecs/windows_protocols/ms-cfb/).
 */

export const isCompound = (b: Uint8Array): boolean => b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0;

const LAST = 0xfffffffa; // from here on, numbers mark the end of a chain or an unused sector

/** The named streams in the file. */
export function openCompound(b: Uint8Array): Map<string, () => Uint8Array> {
  const broken = () => new ReadError("This file is damaged and couldn't be opened.");
  if (b.length < 1536) throw broken();
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const u32 = (at: number) => (at + 4 <= b.length ? v.getUint32(at, true) : 0xffffffff);
  const size = 1 << v.getUint16(30, true);
  const small = 1 << v.getUint16(32, true);
  if ((size !== 512 && size !== 4096) || small !== 64) throw broken();
  const start = (sector: number) => (sector + 1) * size;
  const perSector = size / 4;
  const sectors = Math.ceil(b.length / size);

  // where the table of sectors itself is kept: 109 places in the header, then a chain
  const tables: number[] = [];
  for (let i = 0; i < 109; i++) tables.push(u32(76 + 4 * i));
  for (let s = u32(68), n = Math.min(u32(72), sectors); s < LAST && n > 0; n--) {
    for (let i = 0; i < perSector - 1; i++) tables.push(u32(start(s) + 4 * i));
    s = u32(start(s) + size - 4);
  }
  const next = (s: number) => {
    const t = tables[Math.floor(s / perSector)];
    return t === undefined || t >= LAST ? 0xffffffff : u32(start(t) + 4 * (s % perSector));
  };
  const chain = (first: number, step: (s: number) => number, most: number): number[] => {
    const out: number[] = [];
    for (let s = first; s < LAST; s = step(s)) {
      out.push(s);
      if (out.length > most) throw broken();
    }
    return out;
  };
  const gather = (sectors: number[], unit: number, from: (s: number) => Uint8Array, length: number): Uint8Array => {
    const out = new Uint8Array(Math.min(length, sectors.length * unit));
    sectors.forEach((s, i) => i * unit < out.length && out.set(from(s).subarray(0, out.length - i * unit), i * unit));
    return out;
  };
  const read = (first: number, length: number) => {
    const used = chain(first, next, sectors);
    // a copy that broke off has lost sectors, or the table that says which come next
    if (used.some((s, i) => start(s) >= b.length && i * size < length) || (length < Infinity && used.length * size < length)) throw new ReadError("This file ends too early, so its copy may have broken off.");
    return gather(used, size, (s) => b.subarray(start(s), start(s) + size), length);
  };

  const directory = read(u32(48), Infinity);
  const d = new DataView(directory.buffer);
  const entries = Array.from({ length: Math.floor(directory.length / 128) }, (_, i) => {
    const at = 128 * i;
    const letters = Math.max(0, Math.min(31, d.getUint16(at + 64, true) / 2 - 1));
    return { name: new TextDecoder("utf-16le").decode(directory.subarray(at, at + 2 * letters)), type: directory[at + 66], first: d.getUint32(at + 116, true), length: d.getUint32(at + 120, true) };
  });
  // streams under 4096 bytes share the stream of the root, in pieces of 64 bytes
  const root = entries.find((e) => e.type === 5);
  let pool: Uint8Array | undefined;
  let links: DataView | undefined;
  const readSmall = (first: number, length: number) => {
    pool ??= root ? read(root.first, root.length) : new Uint8Array();
    if (!links) {
      const l = read(u32(60), Infinity);
      links = new DataView(l.buffer);
    }
    const all = pool;
    const table = links;
    return gather(chain(first, (s) => (4 * s + 4 <= table.byteLength ? table.getUint32(4 * s, true) : 0xffffffff), all.length / small + 1), small, (s) => all.subarray(s * small, (s + 1) * small), length);
  };
  const out = new Map<string, () => Uint8Array>();
  for (const e of entries) if (e.type === 2 && !out.has(e.name)) out.set(e.name, () => (e.length < 4096 ? readSmall(e.first, e.length) : read(e.first, e.length)));
  return out;
}
