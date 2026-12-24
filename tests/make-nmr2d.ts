import type { Dosy } from "../src/core/dosy";
import { frequencyOf } from "../src/core/nmr";
import type { Mode, PlaneFid, Sheet } from "../src/core/plane";
import { recordedPlane, type PlaneRecording, type Spot } from "../src/example-nmr2d";
import { letters, squeeze } from "./make-nmr";

/* Made-up two-dimensional spectra and diffusion experiments, and the files in which spectrometers would keep them. */

export const MHZ = 400;
export const CARBON = frequencyOf("13C", MHZ);

const doublet = [{ at: -4, share: 0.5 }, { at: 4, share: 0.5 }];
/** A CH, a CH2 and a CH3 group, where the CH2 group has the other sign. */
export const GROUPS: { H: number; C: number; high: number }[] = [
  { H: 7.31, C: 128.4, high: 2 },
  { H: 3.62, C: 55.2, high: -2 },
  { H: 1.14, C: 18.3, high: 3 },
];
export const spotsOf = (groups: { H: number; C: number; high: number }[], turn = 0): Spot[] => groups.map(({ H, C, high }) => ({ x: { ppm: H, lines: doublet }, y: { ppm: C }, high, turn }));

/** An HSQC spectrum of these groups. */
export function hsqc(o: Partial<PlaneRecording> & { turn?: number; groups?: typeof GROUPS } = {}): PlaneFid {
  const { turn = 0, groups = GROUPS, ...more } = o;
  return recordedPlane(spotsOf(groups, turn), { points: 512, rows: 128, mhz: [MHZ, CARBON], width: [4000, 150 * CARBON], centre: [4.5, 75], mode: "echo", noise: 0.1, seed: 5, ...more });
}

const bytes = (n: number, write: (v: DataView) => void): Uint8Array => {
  const b = new Uint8Array(n);
  write(new DataView(b.buffer));
  return b;
};

const FNMODE: Record<Mode, number> = { size: 1, tppi: 3, states: 4, "states-tppi": 5, echo: 6 };

/** Whole numbers, each row at the next multiple of 1024 bytes. */
function ser(f: Pick<PlaneFid, "re" | "im" | "points">, by: number): Uint8Array {
  const rows = f.re.length / f.points;
  const long = Math.ceil((f.points * 8) / 1024) * 1024;
  return bytes(rows * long, (v) => {
    for (let r = 0; r < rows; r++) for (let i = 0; i < f.points; i++) {
      v.setInt32(r * long + 8 * i, Math.round(f.re[r * f.points + i] * by), true);
      v.setInt32(r * long + 8 * i + 4, Math.round(f.im[r * f.points + i] * by), true);
    }
  });
}

export interface PlaneFile {
  mhz?: [number, number];
  nuclei?: [string, string];
  pulses?: string;
  title?: string;
  solvent?: string;
}

/** The folder that a Bruker spectrometer leaves for a two-dimensional experiment. `made` is written in tiles, as TopSpin does. */
export function brukerPlane(f: PlaneFid | undefined, o: PlaneFile & { made?: Sheet; tile?: [number, number]; extra?: string; extra2?: string } = {}): Record<string, Uint8Array> {
  const { mhz = [MHZ, CARBON], nuclei = ["1H", "13C"], pulses = "hsqcedetgpsisp2.3", title = "", solvent = "CDCl3", made, tile = [64, 32], extra = "", extra2 = "" } = o;
  const [w, c] = [f?.width ?? [4000, 15000], f?.centre ?? [4.5, 75]];
  const rows = f ? f.re.length / f.points : 0;
  const sent = [0, 1].map((k) => mhz[k] * (1 + c[k] / 1e6));
  const files: Record<string, Uint8Array> = {
    acqus: letters(`##TITLE= Parameter file\n##$AQ_mod= 3\n##$BF1= ${mhz[0]}\n##$BYTORDA= 0\n##$D= (0..63)\n0 1.5 0.03 0 0\n##$DTYPA= 0\n${f?.delay ? `##$GRPDLY= ${f.delay}\n` : ""}##$INSTRUM= <spect>\n##$NS= 4\n##$NUC1= <${nuclei[0]}>\n##$PULPROG= <${pulses}>\n##$SFO1= ${sent[0]}\n##$SOLVENT= <${solvent}>\n##$SW_h= ${w[0]}\n##$TD= ${2 * (f?.points ?? 1024)}\n##$TE= 298.0\n${extra}##END=\n`),
    acqu2s: letters(`##TITLE= Parameter file\n##$BF1= ${mhz[1]}\n##$FnMODE= ${f ? FNMODE[f.mode] : 6}\n##$NUC1= <${nuclei[1]}>\n##$SFO1= ${sent[1]}\n##$SW= ${w[1] / sent[1]}\n##$SW_h= ${w[1]}\n##$TD= ${rows || 256}\n${extra2}##END=\n`),
    "pdata/1/title": letters(`${title}\n`),
  };
  if (f) files.ser = ser(f, 1e4);
  if (made) {
    const { nx, ny, z, x, y } = made;
    const [tx, ty] = tile;
    const settings = (n: number, t: number, [a, b]: [number, number], hz: number) => letters(`##TITLE= Parameter file\n##$BYTORDP= 0\n##$DTYPP= 0\n##$NC_proc= -4\n##$OFFSET= ${b}\n##$SF= ${hz}\n##$SI= ${n}\n##$SW_p= ${((b - a) * hz * n) / (n - 1)}\n##$XDIM= ${t}\n##END=\n`);
    files["pdata/1/procs"] = settings(nx, tx, x, mhz[0]);
    files["pdata/1/proc2s"] = settings(ny, ty, y, mhz[1]);
    files["pdata/1/2rr"] = bytes(nx * ny * 4, (v) => {
      let k = 0;
      for (let q = 0; q < ny; q += ty) for (let p = 0; p < nx; p += tx) for (let j = q; j < q + ty; j++) for (let i = p; i < p + tx; i++) v.setInt32(4 * k++, Math.round(z[(ny - 1 - j) * nx + nx - 1 - i] * 16), true);
    });
  }
  return files;
}

/** Other settings in one of the text files of a folder. */
export const altered = (files: Record<string, Uint8Array>, name: string, change: (text: string) => string): Record<string, Uint8Array> => ({ ...files, [name]: letters(change(new TextDecoder("latin1").decode(files[name]))) });
/** The signals of an experiment that was stopped after some of its rows: the file has its full length, with zeros at the end. */
export function stopped(files: Record<string, Uint8Array>, rows: number, of: number): Record<string, Uint8Array> {
  const ser = files.ser.slice();
  ser.fill(0, (ser.length / of) * rows);
  return { ...files, ser };
}

/** The two files of a Varian or Agilent folder, with two signals for each wait. */
export function varianPlane(f: PlaneFid, o: PlaneFile = {}): Record<string, Uint8Array> {
  const { mhz = [MHZ, CARBON], pulses = "HSQCAD" } = o;
  const { points, re, im, width, centre } = f;
  const rows = re.length / points;
  const block = 28 + 8 * points;
  const fid = bytes(32 + rows * block, (v) => {
    [rows, 1, 2 * points, 4, 8 * points, block].forEach((q, i) => v.setInt32(4 * i, q));
    v.setInt16(26, 0x49);
    v.setInt32(28, 1);
    // the second channel has the other sign than Bruker's
    for (let r = 0; r < rows; r++) for (let i = 0; i < points; i++) {
      v.setFloat32(32 + r * block + 28 + 8 * i, re[r * points + i]);
      v.setFloat32(32 + r * block + 32 + 8 * i, -im[r * points + i]);
    }
  });
  const real = (name: string, ...values: number[]) => `${name} 1 1 1e+18 -1e+18 0 2 1 0 1 64\n${values.length} ${values.join(" ")} \n0 \n`;
  const text = (name: string, value: string) => `${name} 2 2 8 0 0 2 1 0 1 64\n1 "${value}"\n0 \n`;
  const right = [0, 1].map((k) => width[k] / 2 - centre[k] * mhz[k]);
  const settings = [text("samplename", "made up"), real("sw", width[0]), real("sw1", width[1]), real("sfrq", mhz[0]), real("reffrq", mhz[0]), real("dfrq", mhz[1]), real("reffrq1", mhz[1]), real("ni", rows / 2), real("phase", 1, 2), real("rfl", right[0]), real("rfp", 0), real("rfl1", right[1]), real("rfp1", 0), text("tn", "H1"), text("dn", "C13"), text("refsource1", "dfrq"), text("solvent", "cdcl3"), text("seqfil", pulses), real("ct", 8), real("d1", 1), real("temp", 25)];
  return { fid, procpar: letters(settings.join("")) };
}

/** A JEOL file with four parts, in tiles of 32 columns and rows. The signals turn the other way round along both axes. */
export function jeolPlane(f: PlaneFid, o: PlaneFile & { title?: string } = {}): Uint8Array {
  const { mhz = [MHZ, CARBON], pulses = "hsqc_dec_club_pn.jxp", title = "made up" } = o;
  const { points: nx, re, im, width, centre } = f;
  const ny = re.length / nx / 2;
  const settings: [string, string | number][] = [["x_domain", "Proton"], ["y_domain", "Carbon13"], ["x_freq", mhz[0] * 1e6], ["y_freq", mhz[1] * 1e6], ["x_offset", centre[0]], ["y_offset", centre[1]], ["x_sweep", width[0]], ["y_sweep", width[1]], ["scans", 8], ["solvent", "CHLOROFORM-D"], ["relaxation_delay", 1.5], ["experiment", pulses.slice(0, 16)], ["multiplicity_edit", "TRUE"]];
  const list = 1360;
  const start = list + 16 + 64 * settings.length;
  const value = (part: number, j: number, i: number): number => {
    const at = (2 * j + (part > 1 ? 1 : 0)) * nx + i;
    return part === 0 ? re[at] : part === 1 ? -im[at] : part === 2 ? -re[at] : im[at];
  };
  return bytes(start + 4 * nx * ny * 8, (v) => {
    const say = (at: number, s: string) => letters(s).forEach((q, i) => v.setUint8(at + i, q));
    say(0, "JEOL.NMR");
    v.setUint8(8, 1);
    v.setUint8(12, 2);
    v.setUint8(14, 2);
    for (const at of [24, 25]) v.setUint8(at, 3);
    for (const at of [33, 35]) v.setUint8(at, 28);
    say(48, title);
    v.setUint32(176, nx);
    v.setUint32(180, ny);
    v.setUint32(240, nx - 1);
    v.setUint32(244, ny - 1);
    v.setFloat64(1064, mhz[0]);
    v.setFloat64(1072, mhz[1]);
    v.setUint32(1212, list);
    v.setUint32(1284, start);
    v.setUint32(list, 64, true);
    v.setUint32(list + 8, settings.length - 1, true);
    settings.forEach(([name, q], i) => {
      const p = list + 16 + 64 * i;
      if (typeof q === "string") say(p + 16, q);
      else if (name === "scans") v.setInt32(p + 16, q, true);
      else v.setFloat64(p + 16, q, true);
      v.setInt32(p + 32, typeof q === "string" ? 0 : name === "scans" ? 1 : 2, true);
      say(p + 36, name.toUpperCase());
    });
    let at = start;
    for (let part = 0; part < 4; part++) for (let y = 0; y < ny; y += 32) for (let x = 0; x < nx; x += 32) for (let j = y; j < y + 32; j++) for (let i = x; i < x + 32; i++, at += 8) v.setFloat64(at, value(part, j, i), true);
  });
}

/** A finished spectrum as JCAMP-DX, with the highest shifts first. */
export function jcampPlane({ nx, ny, x, y, z }: Sheet, o: PlaneFile = {}): string {
  const { mhz = [MHZ, CARBON], nuclei = ["1H", "13C"], pulses = "hsqcedetgp", title = "made up" } = o;
  const hz = (v: number, k: number) => (v * mhz[k]).toFixed(6);
  const pages = Array.from({ length: ny }, (_, r) => {
    const j = ny - 1 - r;
    const row = Array.from({ length: nx }, (_, i) => Math.round(z[j * nx + nx - 1 - i] * 10));
    return `##PAGE= F1=${hz(y[0] + (j * (y[1] - y[0])) / (ny - 1), 1)}\r\n##FIRST= ${hz(y[1], 1)}, ${hz(x[1], 0)}, ${row[0]}\r\n##DATA TABLE= (F2++(Y..Y)), PROFILE\r\n${squeeze(row)}\r\n`;
  });
  return `##TITLE= ${title}\r\n##JCAMP-DX= 6.0\r\n##DATA TYPE= nD NMR SPECTRUM\r\n##DATA CLASS= NTUPLES\r\n##ORIGIN= Bruker\r\n##.OBSERVE FREQUENCY= ${mhz[0]}\r\n##.OBSERVE NUCLEUS= ^${nuclei[0]}\r\n##.NUCLEUS= ${nuclei[1]}, ${nuclei[0]}\r\n##.SOLVENT NAME= CDCL3\r\n##.PULSE SEQUENCE= ${pulses}\r\n##NTUPLES= nD NMR SPECTRUM\r\n##VAR_NAME= FREQUENCY1, FREQUENCY2, SPECTRUM\r\n##SYMBOL= F1, F2, Y\r\n##VAR_TYPE= INDEPENDENT, INDEPENDENT, DEPENDENT\r\n##VAR_DIM= ${ny}, ${nx}, ${nx}\r\n##UNITS= HZ, HZ, ARBITRARY UNITS\r\n##FACTOR= 1, 1, 0.1\r\n##FIRST= ${hz(y[1], 1)}, ${hz(x[1], 0)}, 0\r\n##LAST= ${hz(y[0], 1)}, ${hz(x[0], 0)}, 0\r\n${pages.join("")}##END NTUPLES= nD NMR SPECTRUM\r\n##END=\r\n`;
}

/**
 * Recorded signals as JCAMP-DX. `each` counts the waits on from row to row, though two rows of a pair have the same one,
 * and `back` is how spectrometers write them whose signals turn the other way round along both axes.
 */
export function jcampSignals({ re, im, points, mode, width, centre }: PlaneFid, { scheme, each, back }: { scheme: string; each: boolean; back: boolean }): string {
  const rows = re.length / points;
  const pairs = mode !== "tppi";
  const step = 1 / width[1] / 2;
  const at = (r: number) => (pairs && !each ? 2 * (r >> 1) : r) * step;
  /** What stands in a row, and with which sign, when frequencies along the waits have the other one. */
  const source = (r: number): [number, number] => (!back ? [r, 1] : mode === "echo" ? [r ^ 1, 1] : [r, r % 2 ? -1 : 1]);
  const pages = Array.from({ length: rows }, (_, r) => {
    const [from, sign] = source(r);
    const row = (part: Float32Array, by: number) => squeeze(Array.from({ length: points }, (_, i) => Math.round(part[from * points + i] * by * sign * 1e4)));
    const page = (symbol: string, body: string) => `##PAGE= T1= ${at(r)}\r\n##DATA TABLE= (T2++(${symbol}..${symbol})), PROFILE\r\n${body}\r\n`;
    return page("R", row(re, 1)) + page("I", row(im, back ? -1 : 1));
  });
  const sent = [0, 1].map((k) => [MHZ, CARBON][k] * (1 + centre[k] / 1e6));
  return `##TITLE= made up\r\n##JCAMP-DX= 6.0\r\n##DATA TYPE= nD NMR FID\r\n##DATA CLASS= NTUPLES\r\n##.OBSERVE FREQUENCY= ${MHZ}\r\n##.OBSERVE NUCLEUS= ^1H\r\n##.SOLVENT NAME= CDCl3 + 0.03% TMS\r\n##.PULSE SEQUENCE= hsqcedetgp\r\n##.ACQUISITION SCHEME= ${scheme}\r\n##$SF= ${MHZ}\r\n##$SF= ${CARBON}\r\n##$SFO1= ${sent[0]}\r\n##$SFO1= ${sent[1]}\r\n${back ? "##$REVERSE= yes\r\n##$REVERSE= yes\r\n" : ""}##NTUPLES= nD NMR FID\r\n##.NUCLEUS= 13C, 1H\r\n##VAR_NAME= TIME1, TIME2, FID/REAL, FID/IMAG\r\n##SYMBOL= T1, T2, R, I\r\n##VAR_DIM= ${rows}, ${points}, ${points}, ${points}\r\n##UNITS= SECONDS, SECONDS, ARBITRARY UNITS, ARBITRARY UNITS\r\n##FACTOR= 1, 1, 0.0001, 0.0001\r\n##FIRST= 0, 0, 0, 0\r\n##LAST= ${at(rows - 1)}, ${(points - 1) / width[0]}, 0, 0\r\n${pages.join("")}##END NTUPLES= nD NMR FID\r\n##END=\r\n`;
}

/** The folder of a diffusion experiment with pairs of bipolar pulses. */
export function brukerDosy(d: Dosy, o: { list?: boolean; sine?: boolean } = {}): Record<string, Uint8Array> {
  const { list = true, sine = false } = o;
  const many = (values: Record<number, number>) => `(0..63)\n${Array.from({ length: 64 }, (_, i) => values[i] ?? 0).join(" ")}`;
  const { fid, mhz } = d;
  return {
    acqus: letters(`##$AQ_mod= 3\n##$BF1= ${mhz}\n##$BYTORDA= 0\n##$D= ${many({ 1: 2, 16: 2e-4, 20: d.wait })}\n##$DTYPA= 0\n##$GPNAM= (0..31)\n${Array.from({ length: 32 }, () => (sine ? "<SINE.100>" : "<SMSQ10.100>")).join(" ")}\n##$NS= 16\n##$NUC1= <1H>\n##$P= ${many({ 1: 10, 30: (d.pulse * 1e6) / 2 })}\n##$PULPROG= <ledbpgp2s>\n##$SFO1= ${mhz * (1 + fid.centre / 1e6)}\n##$SOLVENT= <CDCl3>\n##$SW_h= ${fid.width}\n##$TD= ${2 * fid.points}\n##$TE= ${d.temperature}\n##END=\n`),
    acqu2s: letters(`##$BF1= ${mhz}\n##$FnMODE= 1\n##$NUC1= <1H>\n##$SFO1= ${mhz}\n##$SW_h= 100\n##$TD= ${d.gradients.length}\n##END=\n`),
    ser: ser(fid, 1e4),
    ...(list && { difflist: letters(d.gradients.map((g) => (g * 100).toFixed(6)).join("\n")) }),
  };
}
