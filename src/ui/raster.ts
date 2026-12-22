import { greyOf, type Micrograph } from "../core/micrograph";
import { ReadError } from "../core/types";
import { el } from "./dom";

/** Pictures that the browser itself can open. They say nothing about their scale. */
export const isRaster = (f: File): boolean => /\.(png|jpe?g|bmp|gif|webp)$/i.test(f.name) || /^image\/(png|jpeg|bmp|gif|webp)$/.test(f.type);

export async function readRaster(f: File): Promise<Micrograph> {
  let bitmap: ImageBitmap;
  try {
    // the numbers as they are in the file, without matching colours to the screen
    bitmap = await createImageBitmap(f, { colorSpaceConversion: "none" });
  } catch {
    throw new ReadError("This picture is damaged, or it is of a kind that the browser can't open. Save it as TIFF or PNG and try that.");
  }
  const { width, height } = bitmap;
  const context = el("canvas", { width, height }).getContext("2d", { willReadFrequently: true })!;
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const rgba = context.getImageData(0, 0, width, height).data;
  const { grey, colored } = greyOf(rgba);
  const lossy = /\.jpe?g$/i.test(f.name) || f.type === "image/jpeg";
  return {
    name: f.name.replace(/\.[^.]+$/, ""),
    source: f.name,
    width,
    height,
    data: grey,
    color: colored ? new Uint8ClampedArray(rgba) : undefined,
    unit: "nm",
    recorded: {},
    warnings: lossy ? ["JPEG files leave out fine detail. Measure on the original file from the microscope if you have it."] : [],
  };
}
