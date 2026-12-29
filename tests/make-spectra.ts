/* Binary files of the programs that come with spectrometers, made up here for the tests. */

const bytes = (size: number, put: (v: DataView) => void): number[] => {
  const v = new DataView(new ArrayBuffer(size));
  put(v);
  return [...new Uint8Array(v.buffer)];
};
const i16 = (q: number) => bytes(2, (v) => v.setInt16(0, q, true));
const i32 = (q: number) => bytes(4, (v) => v.setInt32(0, q, true));
const f32 = (q: number) => bytes(4, (v) => v.setFloat32(0, q, true));
const f64 = (q: number) => bytes(8, (v) => v.setFloat64(0, q, true));
const letters = (s: string) => [...s].map((c) => c.charCodeAt(0));

/* ---------- PerkinElmer ---------- */

/** A part of the file: its number, how long it is, and what is in it. */
function part(id: number, ...inside: number[][]): number[] {
  const all = inside.flat();
  return [...i16(id), ...i32(all.length), ...all];
}
const words = (id: number, s: string) => part(id, i16(0x7523), i16(s.length), letters(s));
/** A value, and whether anybody set it. */
const setting = (id: number, v: number, set = true) => part(id, i16(0x751c), f64(v), i16(0x7524), i16(set ? 1 : 0));

export interface Lamp {
  model: string;
  /** The wavelength that stood still, and the slits for excitation and emission. */
  fixed: number;
  slits: [number, number];
  /** Nobody set the wavelength. */
  unset?: true;
}

/** `PEPE`: a spectrum in even steps. That of a fluorescence spectrometer has its settings inside the list of what was done to it. */
export function pepe(x: number[], y: number[], units: [string, string], lamps: Lamp[] = []): Uint8Array {
  const last = x.length - 1;
  const settings = lamps.map((l) => part(126, part(123, words(-29699, l.model), words(-29698, "00000")), setting(-29653, l.fixed, !l.unset), ...l.slits.map((v, i) => setting(-29652 + i, v)), words(-29650, "Scan")));
  const made = part(122, part(121, words(-29838, "someone"), words(-29837, "Created As New DataSet"), words(-29836, "Mon Jan 05 10:00:00 2026")), ...settings.map((s) => part(-29831, s)));
  const all = part(
    120,
    part(-29825, part(121, words(-29838, "x"), words(-29837, "Smooth"), words(-29836, "Mon Jan 05 10:01:00 2026"), part(-29833, made))),
    words(-29827, "made up.sp"),
    part(-29838, i16(0x751d), f64(x[0]), f64(x[last])),
    part(-29837, i16(0x751d), f64(Math.min(...y)), f64(Math.max(...y))),
    part(-29836, i16(0x751b), f64((x[last] - x[0]) / last)),
    part(-29835, i16(0x752b), i32(y.length)),
    words(-29833, units[0]),
    words(-29832, units[1]),
    part(-29828, i16(0x7516), i32(8 * y.length), y.flatMap(f64)),
  );
  return Uint8Array.from([...letters("PEPE"), ...letters("2D constant interval DataSet file".padEnd(40, "\0")), ...all]);
}

/* ---------- Varian and Agilent Cary ---------- */

export interface CarySpectrum {
  name: string;
  x: number[];
  y: number[];
  /** What was set, as it also stands in the CSV export. */
  said: [string, string][];
  /** Lines behind the settings. */
  more?: string[];
  baseline?: true;
}

/** `.DSW`, `.FDSW` and others: one store for each spectrum, with its settings as text. Without a spectrum, a method. */
export function cary(spectra: CarySpectrum[], method = ""): Uint8Array {
  const text = (s: string) => [...i32(s.length), ...letters(s)];
  const store = (name: string, body: number[]) => [...text(name), ...i32(name.length + 8 + body.length), ...body];
  const stores = spectra.map(({ name, x, y, said, more = [""], baseline }) => {
    const top = [...i32(x.length), ...i32(149), ...[x[0], x[x.length - 1], Math.min(...y), Math.max(...y)].flatMap(f32), ...i32(x.length)];
    const lines = ["Collection Time: 05/01/2026 10:00:00", "Operator Name  : ", "Scan Software Version: 1.1(132)", "Parameter List : ", "", ...said.map(([k, v]) => k.padEnd(34) + v), ...more];
    return store(baseline ? "TBaselineStore" : "TContinuumStore", [...top, ...new Array<number>(1028 - top.length).fill(0), ...x.flatMap((v, i) => [...f32(v), ...f32(y[i])]), ...text(name), ...lines.flatMap(text)]);
  });
  return Uint8Array.from([...letters("\x11Varian UV-VIS-NIR".padEnd(62, "\0")), ...stores.flat(), ...(method ? store(method, new Array<number>(200).fill(7)) : []), 0x90, 0x04, 0]);
}

/** What a Cary Eclipse writes behind a spectrum. */
export const eclipse = (scan: string, from: number, to: number, light: [string, string][]): [string, string][] => [
  ["Instrument", "Cary Eclipse"],
  ["Data mode", "Fluorescence"],
  ["Scan mode", scan],
  ["X Mode", "Wavelength (nm)"],
  ["Start (nm)", from.toFixed(2)],
  ["Stop (nm)", to.toFixed(2)],
  ...light,
  ["Ex. Slit (nm)", "5"],
  ["Em. Slit (nm)", "10"],
  ["Scan rate (nm/min)", "120.00"],
  ["Data interval (nm)", "1.0000"],
  ["Averaging Time (s)", "0.5000"],
  ["PMT voltage (V)", "Medium"],
  ["Corrected spectra", "OFF"],
];
