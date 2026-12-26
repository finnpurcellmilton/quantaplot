import { FONT } from "../core/ink";
import { writePdf, type Look, type PdfHelp, type Pixels, type Stencil } from "../core/pdf";
import { readFace, type Face } from "../core/truetype";
import { version } from "../../package.json";
import { el } from "./dom";

/* What only a browser can do for a PDF: fetch the font, open the pictures, and draw the signs that the font hasn't got. */

const faces = new Map<string, Promise<Face>>();

/** Liberation Sans, whose letters are as wide as those of Arial. It may go into any file, and is fetched when a PDF needs it. */
function face({ bold, italic }: Look): Promise<Face> {
  const name = `LiberationSans-${bold ? "Bold" : ""}${italic ? "Italic" : ""}${bold || italic ? "" : "Regular"}.ttf`;
  let had = faces.get(name);
  if (!had) {
    had = (async () => {
      const file = await fetch(new URL(`vendor/liberation/${name}`, document.baseURI)).catch(() => null);
      if (!file?.ok) throw new Error("the font for the PDF didn't load, so check your connection and try again");
      return readFace(new Uint8Array(await file.arrayBuffer()));
    })();
    faces.set(name, had);
    had.catch(() => faces.delete(name));
  }
  return had;
}

async function picture(href: string): Promise<Pixels> {
  const img = new Image();
  img.src = href;
  await img.decode();
  const [width, height] = [img.naturalWidth, img.naturalHeight];
  const context = el("canvas", { width, height }).getContext("2d", { willReadFrequently: true })!;
  context.drawImage(img, 0, 0);
  return { width, height, rgba: context.getImageData(0, 0, width, height).data };
}

/** How many dots a letter is high. In print that is about 2000 to the inch. */
const DOTS = 256;
/** Browsers draw nothing on a sheet that is much wider. */
const WIDEST = 8000;

function stencil(text: string, { bold, italic }: Look, rim: number): Stencil | null {
  const context = el("canvas", { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true })!;
  const set = (size: number) => (context.font = `${italic ? "italic " : ""}${bold ? "bold " : ""}${size}px ${FONT}`);
  set(100);
  const size = Math.min(DOTS, (WIDEST / Math.max(1, context.measureText(text).width)) * 100);
  set(size);
  const m = context.measureText(text);
  const pad = Math.ceil((rim * size) / 2) + 2;
  const [left, up] = [Math.ceil(m.actualBoundingBoxLeft) + pad, Math.ceil(m.actualBoundingBoxAscent) + pad];
  const [columns, rows] = [left + Math.ceil(m.actualBoundingBoxRight) + pad, up + Math.ceil(m.actualBoundingBoxDescent) + pad];
  const advance = m.width / size;
  if (!(columns > 2 * pad && rows > 2 * pad)) return { advance, left: 0, up: 0, wide: 0, high: 0, columns: 0, rows: 0, bits: new Uint8Array(0) };
  Object.assign(context.canvas, { width: columns, height: rows });
  // a sheet of another size has forgotten everything
  set(size);
  if (rim) {
    context.lineWidth = rim * size;
    context.lineJoin = "round";
    context.strokeText(text, left, up);
  } else context.fillText(text, left, up);
  const rgba = context.getImageData(0, 0, columns, rows).data;
  const long = Math.ceil(columns / 8);
  const bits = new Uint8Array(long * rows);
  for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) if (rgba[4 * (y * columns + x) + 3] > 127) bits[y * long + (x >> 3)] |= 128 >> (x & 7);
  return { advance, left: -left / size, up: up / size, wide: columns / size, high: rows / size, columns, rows, bits };
}

const help: PdfHelp = { face, picture, stencil };

/** A drawing as a PDF of one page. `carry` goes along unseen, so that the drawing can be opened here again. */
export async function pdf(svg: string, carry?: string): Promise<Blob> {
  return new Blob([await writePdf(svg, help, { program: `Quantaplot ${version}`, made: new Date(), carry })], { type: "application/pdf" });
}
