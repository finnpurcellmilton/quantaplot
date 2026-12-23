import { crc32 } from "./png";

/** The equations and structures of the page, as they are saved with the work and inside pictures of them. */
export type Piece =
  | { kind: "equation"; text: string; /** It gets a number in Word. */ numbered: boolean }
  | { kind: "structure"; name: string; /** What stands under it in a scheme. */ under: string; molfile: string };

export interface Pieces {
  pieces: Piece[];
  /** Size of the letters, in points. */
  letterPt: number;
  /** The width that long equations are broken to, in cm, or 0. */
  most: number;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown, most: number): string => (typeof v === "string" ? v.slice(0, most) : "");
const number = (v: unknown, lo: number, hi: number, other: number) => (typeof v === "number" && v >= lo && v <= hi ? v : other);

/** Somebody may have edited the file, so nothing in it is taken on trust. */
export function piecesFrom(v: unknown): Pieces | null {
  if (!isObject(v) || !Array.isArray(v.pieces)) return null;
  const pieces = v.pieces.filter(isObject).flatMap((p): Piece[] =>
    p.kind === "equation" ? [{ kind: "equation", text: text(p.text, 5000), numbered: p.numbered === true }] : p.kind === "structure" && typeof p.molfile === "string" ? [{ kind: "structure", name: text(p.name, 200), under: text(p.under, 500), molfile: text(p.molfile, 500_000) }] : [],
  );
  return pieces.length ? { pieces, letterPt: number(v.letterPt, 4, 48, 10), most: number(v.most, 0, 60, 17.1) } : null;
}

/* ---------- inside pictures ---------- */

const KEY = "quantaplot";

/** Read the text that says how to go on with a picture. */
export function parsePieces(note: string): Pieces | null {
  try {
    return piecesFrom(JSON.parse(note));
  } catch {
    return null;
  }
}

/** Put the pieces into a PNG, so that it can be opened again to change it. Other programs take no notice of them. */
export function withPieces(png: Uint8Array, p: Pieces): Uint8Array<ArrayBuffer> {
  // iTXt: the keyword, no compression, no language, and then the text in UTF-8
  const body = new TextEncoder().encode(`iTXt${KEY}\0\0\0\0\0${JSON.stringify(p)}`);
  const chunk = new Uint8Array(body.length + 8);
  const v = new DataView(chunk.buffer);
  v.setUint32(0, body.length - 4);
  chunk.set(body, 4);
  v.setUint32(body.length + 4, crc32(body));
  const end = png.length - 12; // IEND is always the last chunk, and 12 bytes long
  const out = new Uint8Array(png.length + chunk.length);
  out.set(png.subarray(0, end));
  out.set(chunk, end);
  out.set(png.subarray(end), end + chunk.length);
  return out;
}

export const isPng = (b: Uint8Array): boolean => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;

export function piecesInPng(b: Uint8Array): Pieces | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let i = 8; i + 12 <= b.length; ) {
    const size = v.getUint32(i);
    if (v.getUint32(i + 4) === 0x69545874 && i + 12 + size <= b.length) {
      const said = new TextDecoder().decode(b.subarray(i + 8, i + 8 + size));
      if (said.startsWith(`${KEY}\0\0\0\0\0`)) return parsePieces(said.slice(KEY.length + 5));
    }
    i += 12 + size;
  }
  return null;
}

const xml = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
const back = (s: string) => s.replace(/&(amp|lt|gt|quot|apos|#10|#13|#xA|#xD);/g, (_, n: string) => ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" })[n] ?? "\n");
/** An element for a Word file. */
export const piecesXml = (p: Pieces): string => `<quantaplot xmlns="https://finnpurcellmilton.github.io/quantaplot/">${xml(JSON.stringify(p))}</quantaplot>`;
/** Word writes an SVG anew when it takes one in, and keeps only what is drawn. The name of an invisible line stays. */
export function withPiecesSvg(svg: string, p: Pieces): string {
  let code = "";
  for (const b of new TextEncoder().encode(JSON.stringify(p))) code += String.fromCharCode(b);
  const name = btoa(code).replace(/[+/=]/g, (c) => ({ "+": "-", "/": "_" })[c] ?? "");
  return svg.replace(/<\/svg>\s*$/, `<path id="${KEY}-${name}" d="M0 0L0.01 0" fill="none" stroke="none"/></svg>`);
}
export function piecesInXml(s: string): Pieces | null {
  const named = new RegExp(`\\bid="${KEY}-([\\w-]+)"`).exec(s);
  if (named) {
    try {
      return parsePieces(new TextDecoder().decode(Uint8Array.from(atob(named[1].replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))));
    } catch {
      return null;
    }
  }
  const m = /<(?:\w+:)?quantaplot\b[^>]*>([^<]*)<\//.exec(s);
  return m && parsePieces(back(m[1]));
}
