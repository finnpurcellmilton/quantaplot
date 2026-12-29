import { ReadError, tidy, type Kind, type Spectrum } from "../core/types";
import { decode } from "./text";

/*
 * Spectra as text from older PerkinElmer instruments (`.sp`). A mark, the settings one to a line, then `#GR` with the
 * units and the grid, and `#DATA` with a wavelength and a value on each line. OpenReadout reads the numbers. Two things
 * are left to do here: UV/Vis spectra that were scanned from long to short wavelengths, which it takes for damaged since
 * the grid gives its step without a sign, and the settings of fluorescence spectra.
 *
 * Once a spectrum was changed in the program of the instrument, as by smoothing it, it is kept in a binary file with the
 * same ending. OpenReadout reads that one too, and gives the settings of fluorescence spectra as numbers without a name.
 */

const MARK = /^PE (UV|IR|FL|LS)\s+\S+\s+ASCII/;

/** Lines of the settings of a fluorescence spectrum, counted from 0. */
const [STARTED, ENDED, MODEL, FIXED, SPEEDS] = [4, 6, 20, 21, 27];

/** The fluorescence spectrometers of PerkinElmer are called LS 45, LS50B or LS55. */
export const isLuminescence = (model = ""): boolean => /^LS[\s-]?\d+\w*$/i.test(model);

/** A block of a binary file, with its number as OpenReadout counts it. */
export interface Block {
  id: number;
  value?: unknown;
  /** Did anybody set the value? */
  set?: boolean;
  children?: Block[];
}

/** The block of a fluorescence spectrometer, and in it the wavelength that stood still and the slits for excitation and emission. */
const SPECTROMETER = 126;
const SETTINGS = [35883, 35884, 35885];

const clock = (l = ""): number => l.split(":").reduce((s, v) => 60 * s + Number(v), 0);

/** What the settings say about a fluorescence spectrum. `null` if this isn't one. */
export function fromPerkin(bytes: Uint8Array): Partial<Spectrum> | null {
  const top = decode(bytes.subarray(0, 4000));
  if (!/^PE FL\s/.test(top) || !MARK.test(top)) return null;
  const line = top.split(/\r?\n/).map((l) => l.trim());
  const [model, fixed, ...slits] = [line[MODEL], ...line.slice(FIXED, FIXED + 3).map(Number)] as [string, number, number, number];
  const rows = rowsOf(decode(bytes));
  if (!isLuminescence(model) || !(fixed > 0) || rows.length < 2) return null;
  const [a, b] = [rows[0][0], rows[rows.length - 1][0]].sort((c, d) => c - d);
  // one of these is the speed: the one that fits the time it took, in nm a minute
  const took = (((clock(line[ENDED]) - clock(line[STARTED])) % 86400) + 86400) % 86400 / 60;
  const speed = line.slice(SPEEDS, SPEEDS + 4).map(Number).find((v) => v > 0 && took > 0 && Math.abs((v * took) / (b - a) - 1) < 0.25);
  const said = scanOf(model, fixed, slits, a, b);
  return speed ? { ...said, recorded: { ...said.recorded, scan: `${speed} nm/min` } } : said;
}

/** The same from a binary file of a spectrum between `a` and `b` nm. */
export function fromPerkinBlocks(blocks: Block[], model: string, a: number, b: number): Partial<Spectrum> | null {
  const inside = (list: Block[]): Block[] => list.flatMap((q) => [q, ...inside(q.children ?? [])]);
  const found = inside(blocks).filter((q) => q.id === SPECTROMETER);
  // a spectrum that was worked out from two others has the settings of both, which can differ
  const [fixed, ...slits] = SETTINGS.map((id) => {
    const values = found.map((q) => q.children?.find((c) => c.id === id)).map((c) => (c?.set !== false && typeof c?.value === "number" ? c.value : NaN));
    return values.every((v) => v === values[0]) ? values[0] : NaN;
  });
  return fixed > 0 ? scanOf(model, fixed, slits, a, b) : null;
}

/** Light is given off at longer wavelengths than it is taken up. So a scan above the wavelength that stood still is emission, and one below it excitation. */
function scanOf(model: string, fixed: number, slits: number[], a: number, b: number): Partial<Spectrum> {
  const [kind, side, other] = fixed < (a + b) / 2 ? (["emission", "above", "excitation"] as const) : (["excitation", "below", "emission"] as const);
  const wide = slits.every((v) => v > 0) ? [...new Set(slits)] : [];
  return {
    kind,
    fixed,
    recorded: {
      instrument: `PerkinElmer ${model}`,
      ...(wide.length && { slits: wide.length > 1 ? `${wide[0]} nm for excitation and ${wide[1]} nm for emission` : `${wide[0]} nm` }),
    },
    ...(fixed > a && fixed < b && { warnings: [`The file gives one fixed wavelength, ${fixed} nm, and it lies inside the scan. This was taken for ${kind}, because most of the scan lies ${side} it. If it is ${other}, choose that in the list.`] }),
  };
}

/** Only the ones that run downwards, since the others are read by OpenReadout. */
export function isPerkinDown(text: string): boolean {
  if (!MARK.test(text)) return false;
  const [a, b] = rowsOf(text);
  return !!b && b[0] < a[0];
}

function rowsOf(text: string): number[][] {
  const at = text.search(/^#DATA\s*$/m);
  if (at < 0) return [];
  return text
    .slice(at)
    .split(/\r?\n/)
    .slice(1)
    .map((l) => l.trim().split(/[\s,]+/).map(Number))
    .filter((r) => r.length >= 2 && Number.isFinite(r[0]) && Number.isFinite(r[1]));
}

export function readPerkinDown(bytes: Uint8Array, source: string): Spectrum[] {
  const text = decode(bytes);
  const rows = rowsOf(text);
  if (rows.length < 2) throw new ReadError("This is a PerkinElmer file, but there is no spectrum in it to plot.");
  const [xIs = "", yIs = ""] = text.slice(text.search(/^#GR\s*$/m)).split(/\r?\n/).slice(1).map((l) => l.trim());
  const kind: Kind = /^%?\s*T/i.test(yIs) ? "transmittance" : /^%?\s*R/i.test(yIs) ? "reflectance" : /^(A|ABS|OD)/i.test(yIs) ? "absorption" : "other";
  const inNm = /^nm/i.test(xIs);
  return [
    {
      ...tidy(rows.map((r) => r[0]), rows.map((r) => r[1])),
      name: source.replace(/\.[^.]+$/, ""),
      source,
      kind,
      xUnit: inNm ? "nm" : /cm/i.test(xIs) ? "cm-1" : "other",
      ...(!inNm && !/cm/i.test(xIs) && { xUnitGuessed: true }),
      yUnit: yIs,
      recorded: { instrument: "PerkinElmer [model]" },
      warnings: [],
    },
  ];
}
