import { ReadError, tidy, type Spectrum } from "../core/types";

/**
 * Infrared spectra saved by Mattson FTIR spectrometers as `.ABS` (absorbance). The layout was worked out from
 * files and the tables that the instrument's software exported from them: a 512-byte header with the range,
 * the number of scans and the number of readings, then the readings as 32-bit floats.
 */
const DATA = 512;
const at = { first: 0x06, last: 0x0e, scans: 0x18, step: 0x124, count: 0x12c };

export function canReadMattson(b: Uint8Array): boolean {
  if (b.length < DATA + 12 || b[0] !== 0xaa || b[1] !== 0xaa || b[2] !== 0x55 || b[3] !== 0x55) return false;
  const { first, last, step, count } = header(b);
  // the header has to agree with itself, because the first four bytes are not much of a signature
  return count > 2 && DATA + 4 * count <= b.length && first >= 0 && last > first && Math.abs((last - first) / (count - 1) / step - 1) < 1e-3;
}

function header(b: Uint8Array) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return { first: v.getFloat64(at.first, true), last: v.getFloat64(at.last, true), scans: v.getUint16(at.scans, true), step: v.getFloat64(at.step, true), count: v.getUint32(at.count, true) };
}

export function readMattson(b: Uint8Array, source: string): Spectrum[] {
  if (!/\.abs$/i.test(source)) throw new ReadError("This looks like a Mattson FTIR file, but only absorbance files (.abs) can be opened. Save it as absorbance, or export it as a table.");
  const { first, last, scans, count } = header(b);
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const step = (last - first) / (count - 1);
  return [
    {
      ...tidy(Float64Array.from({ length: count }, (_, i) => first + i * step), Float64Array.from({ length: count }, (_, i) => v.getFloat32(DATA + 4 * i, true))),
      name: source.replace(/\.[^.]+$/, ""),
      source,
      kind: "absorption",
      xUnit: "cm-1",
      yUnit: "",
      recorded: { instrument: "Mattson [model]", scans: scans || undefined },
      warnings: [],
    },
  ];
}
