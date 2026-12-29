import { inflate } from "../readers/zip";

/* Numbers in saved work. They are packed (deflate) and written in base64, as JSON holds only text. */

export async function through(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}

function toBase64(b: Uint8Array): string {
  const parts: string[] = [];
  // a multiple of three bytes, so that the pieces can be joined
  for (let i = 0; i < b.length; i += 24573) parts.push(btoa(String.fromCharCode(...b.subarray(i, i + 24573))));
  return parts.join("");
}

function fromBase64(s: string): Uint8Array<ArrayBuffer> {
  const text = atob(s);
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i);
  return out;
}

export const squeeze = async (bytes: Uint8Array<ArrayBuffer>): Promise<string> => toBase64(await through(bytes, new CompressionStream("deflate")));
/** Exactly so many bytes. A text of a few letters can stand for a gigabyte, so it stops as soon as there are more. */
export const unsqueeze = async (s: string, size: number): Promise<Uint8Array<ArrayBuffer>> => inflate(fromBase64(s), size, "deflate");

/** The numbers of a file never change, so they are packed only the first time that the work is saved. */
export const done = new WeakMap<object, string>();

/** Lists of numbers one after the other, as numbers of four bytes. */
export async function packed(...lists: (Float64Array | Float32Array)[]): Promise<string> {
  const key = lists[0];
  const had = done.get(key);
  if (had) return had;
  const all = new Float32Array(lists.reduce((n, l) => n + l.length, 0));
  lists.reduce((at, l) => (all.set(l, at), at + l.length), 0);
  const text = await squeeze(new Uint8Array(all.buffer));
  done.set(key, text);
  return text;
}

export async function unpacked(zlib: string, points: number, times: number): Promise<Float32Array[]> {
  const all = new Float32Array((await unsqueeze(zlib, 4 * points * times)).buffer);
  return Array.from({ length: times }, (_, k) => all.slice(k * points, (k + 1) * points));
}

/* ---------- checks, as somebody may have edited the file ---------- */

export type Raw = Record<string, unknown>;
export const isObject = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);
export const text = (v: unknown): string => (typeof v === "string" ? v : "");
export const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
export const positive = (v: unknown): number | undefined => (num(v)! > 0 ? num(v) : undefined);
export const between = (v: unknown, lo: number, hi: number, other: number): number => (num(v) === undefined ? other : Math.min(hi, Math.max(lo, v as number)));
