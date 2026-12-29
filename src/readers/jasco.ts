import { ReadError, tidy, type Kind, type Spectrum } from "../core/types";

/**
 * JASCO Spectra Manager `.jws`, the flat layout written with circular-dichroism spectrometers
 * such as the J-810. Worked out from the files themselves and checked against the text exports
 * the instrument software wrote beside them.
 *
 * | offset | content                                                         |
 * | ------ | --------------------------------------------------------------- |
 * | 0x00   | `L~S `                                                          |
 * | 0x08   | `SPECMAN`                                                       |
 * | 0x82   | u16 number of channels                                          |
 * | 0x84   | i32 number of points                                            |
 * | 0x88   | f64 first x, f64 last x, f64 step                               |
 * | 0xA0   | u32 x unit: 0x10000103 is nm                                    |
 * | 0xA4   | u32 per channel: what it holds                                  |
 * | 0x140  | text: the instrument, such as J-810                              |
 * | 0x354  | text: bandwidth, 0x384 response time, 0x3A4 scan speed          |
 * | 0x740  | f32 values, one channel after another                           |
 */
const DATA = 0x740;
const NM = 0x10000103;

const CHANNEL: Record<number, { name: string; kind: Kind; unit: string }> = {
  0x03: { name: "absorbance", kind: "absorption", unit: "" },
  0x1d: { name: "g-factor", kind: "g", unit: "" },
  0x1001: { name: "CD", kind: "cd", unit: "mdeg" },
  0x2001: { name: "detector voltage", kind: "ht", unit: "V" },
};

/** g = ΔA / A, with ΔA = CD(mdeg) / 32980. */
export const MDEG_PER_DELTA_A = 32980;

const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));

export function isJascoFlat(b: Uint8Array): boolean {
  return b.length > DATA && ascii(b, 0, 4) === "L~S " && ascii(b, 8, 7) === "SPECMAN";
}

/** Only the channels above are understood; anything else is left to another reader. */
export function canReadJascoFlat(b: Uint8Array): boolean {
  if (!isJascoFlat(b)) return false;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const n = v.getUint16(0x82, true);
  if (n < 1 || n > 4 || v.getUint32(0xa0, true) !== NM) return false;
  return Array.from({ length: n }, (_, c) => v.getUint32(0xa4 + 4 * c, true)).every((code) => code in CHANNEL);
}

export const HT_AS_ABSORBANCE =
  "The g-factors (g-values) stored in this file were divided by the detector (HT) voltage, not by absorbance, so they are far too small. Calculate g again from the CD file and its absorbance, with the g-factor tool under Measure.";

export function readJascoFlat(b: Uint8Array, source: string): Spectrum[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const channels = v.getUint16(0x82, true);
  const n = v.getInt32(0x84, true);
  const [first, last, step] = [0x88, 0x90, 0x98].map((o) => v.getFloat64(o, true));
  if (n < 2 || DATA + 4 * n * channels > b.length) throw new ReadError("This JASCO file is cut short.");
  if (Math.abs(first + step * (n - 1) - last) > Math.abs(step)) throw new ReadError("The wavelength range in this JASCO file does not match its number of points.");

  const x = Float64Array.from({ length: n }, (_, i) => first + step * i);
  const values = Array.from({ length: channels }, (_, c) =>
    Float64Array.from({ length: n }, (_, i) => {
      const y = v.getFloat32(DATA + 4 * (c * n + i), true);
      return y !== 0 && Math.abs(y) < 1.2e-38 ? NaN : y; // JASCO's mark for a missing point
    }),
  );
  const codes = values.map((_, c) => v.getUint32(0xa4 + 4 * c, true));

  const text = (at: number, form: RegExp) => form.exec(ascii(b, at, 24).split("\0")[0].trim())?.[0];
  const model = text(0x140, /^J-\w+$/);
  const recorded = {
    instrument: model && `JASCO ${model}`,
    bandwidth: text(0x354, /^[\d.]+ nm$/),
    response: text(0x384, /^[\d.]+ m?sec$/)?.replace("sec", "s"),
    scan: text(0x3a4, /^[\d.]+ nm\/min$/),
    interval: `${Number(Math.abs(step).toPrecision(4))} nm`,
  };

  const base = source.replace(/\.[^.]+$/, "");
  const main = codes.includes(0x1d) ? 0x1d : codes.includes(0x1001) ? 0x1001 : codes[0];
  const out = codes.map((code, c) => {
    const what = CHANNEL[code];
    return {
      ...tidy(x, values[c]),
      name: code === main ? base : `${base} (${what.name})`,
      source,
      kind: what.kind,
      xUnit: "nm",
      yUnit: what.unit,
      hidden: code !== main,
      recorded,
      warnings: [],
    } satisfies Spectrum;
  });
  return checkG(out);
}

/**
 * Where the software worked out g, the channel it labels absorbance can hold the detector
 * voltage, and g was divided by that. Relabel the channel and say so.
 */
export function checkG(channels: Spectrum[]): Spectrum[] {
  const find = (k: Kind) => channels.find((s) => s.kind === k);
  const [g, cd, abs] = [find("g"), find("cd"), find("absorption")];
  if (!g || !cd || !abs || g.y.length !== abs.y.length || cd.y.length !== abs.y.length) return channels;
  if (!(median(abs.y) > 10) || !follows(g.y, cd.y, abs.y)) return channels;
  abs.kind = "ht";
  abs.yUnit = "V";
  abs.name = abs.name.replace(/\([^()]*\)$/, "(detector voltage)");
  g.warnings.push(HT_AS_ABSORBANCE);
  return channels;
}

function median(a: Float64Array): number {
  const s = a.filter(Number.isFinite).sort();
  return s.length ? s[s.length >> 1] : NaN;
}

/** Is g = CD / (32980 × third channel) at nearly every point? */
function follows(g: Float64Array, cd: Float64Array, third: Float64Array): boolean {
  let good = 0;
  let n = 0;
  for (let i = 0; i < g.length; i++) {
    const want = cd[i] / (MDEG_PER_DELTA_A * third[i]);
    if (!Number.isFinite(want) || !Number.isFinite(g[i]) || Math.abs(want) < 1e-12) continue;
    n++;
    if (Math.abs(g[i] / want - 1) < 0.01) good++;
  }
  return n > 0 && good / n > 0.95;
}
