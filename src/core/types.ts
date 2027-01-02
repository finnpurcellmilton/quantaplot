import type { Sweep } from "./sweeps";
import type { Cell, GivenError } from "./bars";
import type { Dosy } from "./dosy";
import type { Nmr } from "./nmr";
import type { Photo } from "./photo";
import type { Plane } from "./plane";
import type { Sizing } from "./sizing";
import type { Sorption } from "./adsorption";

/** What a trace measures. "cv" is a voltammogram, "iv" the current of a device against its voltage, "dsc" heat flow, "tga" the mass that is left and "dtg" how fast it goes. "psd" is a distribution of particle sizes, "acf" the correlogram it comes from and "zeta" a distribution of zeta potentials. "iso" is an isotherm: how much gas a solid takes up. "eis" is an impedance spectrum, kept as \u2212Z\u2033 against Z\u2032. "xps" is a photoelectron spectrum. "bat" is the potential of a battery against the time while it is charged and discharged. It decides the axis label and whether intensities are rescaled in energy. */
export type Kind = "absorption" | "emission" | "excitation" | "cd" | "ht" | "g" | "transmittance" | "reflectance" | "decay" | "irf" | "edx" | "xrd" | "nmr" | "chrom" | "cv" | "iv" | "dsc" | "tga" | "dtg" | "temp" | "psd" | "acf" | "zeta" | "iso" | "eis" | "xps" | "bat" | "other";

/** Units an x axis can be stored or shown in. "C" is \u00b0C, and "mins" the time of a run in an oven, while "min" is that of a chromatogram. "size" is a diameter in nm, "lag" the delay of a correlogram in \u03bcs, and "mV" a zeta potential. "p/p0" is a pressure relative to that at which the gas turns into a liquid, and "kPa" one that isn’t. "ohm" is the real part of an impedance, and "Hz" the frequency that it was measured at. "BE" is the binding energy of electrons in eV. "h" is the time in hours for which a battery was tested. Values that belong to names, for a bar chart, are counted from 1. */
export type XUnit = "nm" | "eV" | "cm-1" | "raman" | "ns" | "us" | "ms" | "min" | "keV" | "2theta" | "q" | "ppm" | "V" | "C" | "K" | "mins" | "size" | "lag" | "mV" | "p/p0" | "kPa" | "ohm" | "Hz" | "BE" | "h" | "name" | "other";

/** The X-rays that a diffraction pattern was made with. Wavelengths are in ångström. */
export interface Radiation {
  /** The metal of the tube, "Cu". Left out for a wavelength that no tube gives. */
  tube?: string;
  /** Kα₁, or the only wavelength there is. */
  first: number;
  /** Kα₂, which comes with it at half the strength unless something took it out. */
  second?: number;
  /** The file doesn't say, so this is a guess. */
  guessed?: boolean;
}

/** Where in a table of a file a trace was read. Lines and columns are counted from 0. */
export interface Place {
  /** The sheet of a workbook. */
  sheet?: string;
  /** What parts the cells of a line. */
  sep: string;
  /** The first line with readings, and the last. */
  from: number;
  to: number;
  /** The line with the titles, if there is one. */
  titles?: number;
  x: number;
  y: number;
  /** The column with the errors of the readings, if they have one, and that with their names. */
  errors?: number;
  names?: number;
}

/** One trace as read from a file. `x` always ascends and holds only finite values. */
export interface Spectrum {
  name: string;
  /** The file it came from. */
  source: string;
  kind: Kind;
  x: Float64Array;
  y: Float64Array;
  xUnit: XUnit;
  yUnit: string;
  /** The file did not say what the x unit is, so the reader guessed from the range. */
  xUnitGuessed?: boolean;
  /** The unit that the user gave the currents, because the file has none. They were turned into A or A/cm² with it. */
  yUnitSaid?: string;
  /** What the file calls the axes, for quantities that this program has no name for. */
  xTitle?: string;
  yTitle?: string;
  /** What the names of the series in a bar chart are, for when rows and columns are swapped. */
  seriesTitle?: string;
  /** For a bar chart: the names and what was measured for each. `x` and `y` follow from them. */
  cells?: Cell[];
  /** What the errors that were given with them are, where the table says it. */
  given?: GivenError;
  /** The error that a table gives for each reading, in the order of `x`. NaN where it has none. `given` says what kind they are. */
  errors?: Float64Array;
  /** What the table calls each reading, in the order of `x`, such as the name of a standard. */
  called?: string[];
  /** Each reading is of another sample, so no line goes through them. */
  samples?: boolean;
  /** For a diffraction pattern. */
  radiation?: Radiation;
  /** For an NMR spectrum: the signal behind it, and how that was treated. */
  nmr?: Nmr;
  /** For a two-dimensional NMR spectrum, whose `x` and `y` are then its outline along the lower axis. */
  plane?: Plane;
  /** For a series of NMR spectra that shows how fast molecules move. */
  dosy?: Dosy;
  /** For a pattern that was worked out and not measured: from what, as part of a sentence. */
  calculated?: string;
  /** For points that were taken from other traces, one from each: how, as a sentence for the methods. */
  taken?: string;
  /** For a chromatogram: its peaks as the program of the instrument measured them. */
  integrated?: Integrated[];
  /** And what tells it from others of the same run, such as "254 nm" or "FID". */
  channel?: string;
  /** The wavelength in nm at which the other half of the spectrometer stood: that of excitation for an emission spectrum, and of emission for an excitation spectrum. */
  fixed?: number;
  /** The scan that this is a part of, where a file holds a spectrum for each of many wavelengths. All of its spectra share this name. */
  scan?: string;
  /** The curve that this is one way of, such as a voltammogram. All of its ways share this name. */
  loop?: string;
  /** Which time round this is, where the curve goes round several times, and whether it was recorded from high to low. */
  cycle?: number;
  down?: boolean;
  /** For a curve against temperature: when each reading was taken, in s, in the order of the readings as recorded. */
  clock?: Float64Array;
  /** For an impedance spectrum: the frequency of each reading in Hz, in the order of `x`. */
  hertz?: Float64Array;
  /** For a battery: the current and the charge at each reading, in the order of `x`. */
  cycling?: Cycling;
  /** For a photoelectron spectrum: the X-rays, and what was scanned. */
  photo?: Photo;
  /** For a DTG curve that was worked out here: over how many \u00b0C the slope was taken. */
  slope?: number;
  /** For light scattering and zeta potentials: what the instrument was set to and what its program worked out. */
  sizing?: Sizing;
  /** For an isotherm: the gas, and what its program worked out. */
  gas?: Sorption;
  /** Which way the program of the instrument draws heat that is set free. Heat flow is always kept with it pointing up. */
  exo?: "up" | "down";
  /** What a reader found out about a curve that runs back. It becomes a trace for each way when it goes on the figure. */
  sweeps?: Sweep[];
  /** Secondary channels (detector voltage, baselines) start hidden. */
  hidden?: boolean;
  /** How it was recorded, as far as the file says. */
  recorded?: Recorded;
  /** Where it stands in a file with a table. */
  at?: Place;
  /** Things the user should know about this trace. */
  warnings: string[];
}

/** What flowed through a battery, at each of its readings. */
export interface Cycling {
  /** The current in A, above zero while the battery is charged. */
  amps: Float64Array;
  /** The charge in Ah that has passed since the first reading. It grows while the battery is charged, and falls while it is discharged. */
  passed: Float64Array;
  /** The instrument counted the charge. Without this, it is the current times the time. */
  counted: boolean;
}

/** A peak as the program of a chromatograph measured it. Times are in minutes, and the area is in the unit of the trace times seconds. */
export interface Integrated {
  t: number;
  from?: number;
  to?: number;
  area: number;
  height?: number;
  name?: string;
}

/** Taken from the file and nowhere else. Values keep their units, as in "300 nm/min". */
export interface Recorded {
  /** Maker and model; `[model]` stands for a model that the file doesn't name. */
  instrument?: string;
  scan?: string;
  interval?: string;
  averaging?: string;
  bandwidth?: string;
  /** Of a fluorescence spectrometer, as in "5 nm". */
  slits?: string;
  response?: string;
  /** How strongly the detector of a fluorescence spectrometer was set to react, as in "High". */
  sensitivity?: string;
  /** The program of the instrument corrected emission for the lamp and the detector, or says that it didn't. */
  corrected?: boolean;
  /** How many scans an infrared or NMR spectrum is the average of. */
  scans?: number;
  /** Rows of a two-dimensional NMR spectrum, and which share of all that belong to its width was recorded, in %. */
  increments?: number;
  sampled?: number;
  /** The program that made a finished spectrum, as in "TopSpin 4.1.4". */
  software?: string;
  /** The program of pulses behind an NMR spectrum, as in "zg30". */
  pulses?: string;
  /** The time between a scan and the pulse of the next one, besides that of recording, as in "1 s". */
  wait?: string;
  /** How long the signal was recorded after each pulse, where the signal itself isn't there to tell. */
  recording?: string;
  temperature?: string;
  resolution?: string;
  /** For a chromatogram: whether a liquid or a gas carried the sample, what saw it come out, and how much was injected. */
  separation?: "HPLC" | "GC";
  detector?: string;
  injection?: string;
  /** For a voltammogram: the area of the electrode, as in "0.07 cm\u00b2", and what the potentials are against. */
  area?: string;
  reference?: string;
  /** The potential of that electrode against SHE as the file gives it, as in "0.205 V", where the program has none for it. */
  referenceAt?: string;
  /** For thermal analysis: the mass of the sample, as in "9.96 mg", the gas over it, and what it lay in. */
  mass?: string;
  gas?: string;
  crucible?: string;
  /** What an electron microscope was set to, for an EDX spectrum. */
  voltage?: string;
  /** The instrument's baseline correction was on. */
  baseline?: boolean;
  /** Made up by this program, for trying it out. */
  simulated?: boolean;
}

export class ReadError extends Error {
  override name = "ReadError";
}

/** Drop non-finite points and put x in ascending order. */
export function tidy(x: ArrayLike<number>, y: ArrayLike<number>): { x: Float64Array; y: Float64Array } {
  const keep = inOrder(x, y);
  return { x: Float64Array.from(keep, (i) => x[i]), y: Float64Array.from(keep, (i) => y[i]) };
}

/** So many readings with an error or a name of their own are drawn as points until the user says otherwise, and more of them as a line. */
export const SINGLE = 150;

/** Which of these readings have both numbers, from the lowest `x` to the highest. */
export function inOrder(x: ArrayLike<number>, y: ArrayLike<number>): number[] {
  const keep: number[] = [];
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    if (Number.isFinite(x[i]) && Number.isFinite(y[i])) keep.push(i);
  }
  let sorted = true;
  for (let k = 1; k < keep.length && sorted; k++) sorted = x[keep[k]] >= x[keep[k - 1]];
  return sorted ? keep : keep.sort((a, b) => x[a] - x[b]);
}
