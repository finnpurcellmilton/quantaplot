// The files that go with docs/first-day.md: node tests/make-practice.ts writes docs/practice-files.zip.
// Everything in them is simulated, so the right answers are known. A test compares the zip with this file, and what the
// program makes of it with what the guide says.
import { writeFileSync } from "node:fs";
import { crc32, deflateRawSync } from "node:zlib";
import { pathToFileURL } from "node:url";

const HC = 1239.84198;
/** The quantum yield of the dots against rhodamine 6G in ethanol, and the absorbance of both at 480 nm. */
export const TRUTH = { phi: 0.32, dots: 0.081, dye: 0.064, waterIndex: 1.333, ethanolIndex: 1.3614, dyePhi: 0.95, excitation: 480 };
/** Minutes of heating, and where the dots shine then, in nm. The detector was too full for the one of 40 minutes. */
export const HEATED: [number, number][] = [[10, 588], [20, 602], [30, 612], [40, 619], [50, 624], [60, 628]];
export const FULL = 40;

export const range = (from: number, to: number, step: number): number[] => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);

/** Noise that is the same every time. */
export function noise(seed: number): () => number {
  let s = seed;
  const next = () => (s = (s * 48271) % 2147483647) / 2147483647;
  return () => Math.sqrt(-2 * Math.log(next())) * Math.cos(2 * Math.PI * next());
}

/** A band whose place and width are given in nm, even in energy as those of real emission are. */
export const band = (nm: number, at: number, fwhm: number): number => Math.exp(-4 * Math.LN2 * ((HC / nm - HC / at) / ((HC * fwhm) / at ** 2)) ** 2);
export const dyeAbsorption = (nm: number) => band(nm, 530, 32) + 0.4 * band(nm, 497, 40);
export const dyeEmission = (nm: number) => band(nm, 556, 36) + 0.3 * band(nm, 596, 58);
/** Dots of this kind absorb more and more towards the blue, without a band. */
const dotsAbsorption = (nm: number) => Math.exp(-(nm - 480) / 62) / (1 + Math.exp((nm - 585) / 14));

/** The first line of each file. */
export const SIMULATED = '"Simulated practice data for Quantaplot. No instrument recorded this."';
export const file = (title: string, unit: string, rows: [number, string][]): string =>
  [SIMULATED, `"${title}"`, `"Wavelength nm."\t"${unit}"`, ...rows.map(([x, y]) => `${x.toFixed(1)}\t${y}`), ""].join("\r\n");

export function practiceFiles(): Record<string, string> {
  const { phi, dots, dye, waterIndex, ethanolIndex, dyePhi, excitation } = TRUTH;
  const out: Record<string, string> = {};
  const wide = range(350, 700, 1);
  const absorb = (title: string, shape: (nm: number) => number, at480: number, seed: number) => {
    const n = noise(seed);
    return file(`${title} - RawData`, "Abs.", wide.map((x) => [x, ((at480 * shape(x)) / shape(excitation) + 0.0002 * n()).toFixed(4)]));
  };
  out["Dots absorption.txt"] = absorb("Dots absorption", dotsAbsorption, dots, 11);
  out["Rhodamine 6G absorption.txt"] = absorb("Rhodamine 6G absorption", dyeAbsorption, dye, 12);
  const long = range(490, 850, 1);
  // light out = quantum yield x light taken up / refractive index squared
  const shine = (title: string, shape: (nm: number) => number, yields: number, a: number, index: number, seed: number) => {
    const n = noise(seed);
    const y = long.map((x) => shape(x) / x ** 2);
    const by = (3.4e7 * yields * (1 - 10 ** -a)) / index ** 2 / y.reduce((s, v) => s + v, 0);
    return file(`${title} - CorrectionData`, "Intensity", long.map((x, i) => [x, (by * y[i] + Math.sqrt(9 + 0.4 * by * y[i]) * n()).toFixed(3)]));
  };
  out["Dots emission.txt"] = shine("Dots emission", (x) => band(x, 620, 105), phi, dots, waterIndex, 21);
  out["Rhodamine 6G emission.txt"] = shine("Rhodamine 6G emission", dyeEmission, dyePhi, dye, ethanolIndex, 22);
  for (const [k, [minutes, at]] of HEATED.entries()) {
    const n = noise(31 + k);
    const top = [21000, 34000, 46000, 90000, 61000, 58000][k];
    out[`Heating/Dots ${minutes} min.txt`] = file(`Dots ${minutes} min - CorrectionData`, "Intensity", long.map((x) => {
      const y = top * band(x, at, 98 + 2 * k);
      return [x, Math.min(65000, y + Math.sqrt(9 + 0.4 * y) * n()).toFixed(3)];
    }));
  }
  return out;
}

/** A zip archive with one folder, whose bytes are the same every time. */
export function archive(files: Record<string, string>, folder = "Practice files"): Buffer {
  const local: Buffer[] = [];
  const directory: Buffer[] = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const [raw, title] = [Buffer.from(text, "utf8"), Buffer.from(`${folder}/${name}`, "utf8")];
    const data = deflateRawSync(raw, { level: 9 });
    const same = Buffer.alloc(26);
    // version 2.0, deflated, 26 December 2026 at noon
    for (const [k, v] of [[0, 20], [4, 8], [6, 12 << 11], [8, (46 << 9) | (12 << 5) | 26], [22, title.length]]) same.writeUInt16LE(v, k);
    for (const [k, v] of [[10, crc32(raw)], [14, data.length], [18, raw.length]]) same.writeUInt32LE(v, k);
    const [mark, entry, tail] = [Buffer.from("PK\x03\x04", "latin1"), Buffer.from("PK\x01\x02\x14\x00", "latin1"), Buffer.alloc(14)];
    tail.writeUInt32LE(at, 10);
    directory.push(entry, same, tail, title);
    const whole = Buffer.concat([mark, same, title, data]);
    local.push(whole);
    at += whole.length;
  }
  const list = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", 0, "latin1");
  const n = Object.keys(files).length;
  end.writeUInt16LE(n, 8);
  end.writeUInt16LE(n, 10);
  end.writeUInt32LE(list.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...local, list, end]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const zip = archive(practiceFiles());
  writeFileSync(new URL("../docs/practice-files.zip", import.meta.url), zip);
  console.log(`docs/practice-files.zip, ${zip.length} bytes`);
}
