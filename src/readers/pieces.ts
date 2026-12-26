import { carriedIn, isPdf } from "../core/pdf";
import { isPng, parsePieces, piecesInPng, piecesInXml, type Pieces } from "../core/pieces";
import { ReadError } from "../core/types";
import { decode } from "./text";
import { openZip } from "./zip";

/** Pictures that were saved here hold what they were drawn from. Returns null for any other picture. */
export function piecesInPicture(b: Uint8Array): Pieces | null {
  if (isPng(b)) return piecesInPng(b);
  if (isPdf(b)) return parsePieces(carriedIn(b) ?? "");
  return piecesInXml(decode(b));
}

export const isSvg = (top: string): boolean => /^\ufeff?\s*(<\?xml[^>]*>\s*)?(<!--[^]*?-->\s*)*(<!DOCTYPE[^>]*>\s*)?<svg\b/.test(top);

/** Everything in a Word file that came from here: its pictures, and the list that a file saved here carries. */
export async function readDocx(b: Uint8Array): Promise<Pieces> {
  const zip = openZip(b);
  const found: Pieces[] = [];
  for (const name of zip.names) {
    const wanted = /^customXml\/item\d+\.xml$/i.test(name) || /^word\/media\/[^/]+\.(png|svg)$/i.test(name);
    const p = wanted ? piecesInPicture((await zip.read(name))!) : null;
    if (p) found.push(p);
  }
  const seen = new Set<string>();
  const pieces = found.flatMap((f) => f.pieces).filter((p) => {
    const key = JSON.stringify(p);
    return !seen.has(key) && seen.add(key);
  });
  if (!pieces.length) throw new ReadError("This Word file has no equation or structure that was saved here as a picture. Word\u2019s own equations are changed in Word.");
  return { ...found[0], pieces };
}
