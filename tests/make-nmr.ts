import { noise } from "./make.ts";

/* Made-up NMR signals, and the files in which spectrometers of three makers and other programs would keep them. */

export interface Group {
  ppm: number;
  /** How many nuclei. */
  n: number;
  /** Each kind of neighbour: how many there are, and their coupling in Hz. */
  by?: [count: number, J: number][];
  /** In Hz. */
  width?: number;
}

/** Split a line by one neighbour after another. */
export function split(by: [number, number][] = []): { at: number; share: number }[] {
  let lines = [{ at: 0, share: 1 }];
  for (const [count, J] of by) for (let k = 0; k < count; k++) lines = lines.flatMap(({ at, share }) => [{ at: at - J / 2, share: share / 2 }, { at: at + J / 2, share: share / 2 }]);
  return lines;
}

export interface Recording {
  mhz?: number;
  /** In Hz. */
  width?: number;
  /** In ppm. */
  centre?: number;
  points?: number;
  /** Points before the signal begins. */
  delay?: number;
  /** In degrees. */
  phase?: number;
  noise?: number;
  seed?: number;
}

/** Waves that die away. A higher shift turns faster, in the direction that Bruker records. */
export function recorded(groups: Group[], o: Recording = {}): { re: number[]; im: number[] } {
  const { mhz = 400, width = 6000, centre = 5, points = 8192, delay = 0, phase = 0, noise: loud = 0, seed = 9 } = o;
  const next = noise(seed);
  const [re, im] = [new Array<number>(points).fill(0), new Array<number>(points).fill(0)];
  for (const g of groups) {
    for (const l of split(g.by)) {
      const turn = 2 * Math.PI * ((g.ppm - centre) * mhz + l.at);
      for (let i = Math.ceil(delay); i < points; i++) {
        const t = (i - delay) / width;
        const high = g.n * l.share * Math.exp(-Math.PI * (g.width ?? 1) * t);
        const angle = turn * t + (phase * Math.PI) / 180;
        re[i] += high * Math.cos(angle);
        im[i] += high * Math.sin(angle);
      }
    }
  }
  if (loud) for (let i = 0; i < points; i++) [re[i], im[i]] = [re[i] + loud * next(), im[i] + loud * next()];
  return { re, im };
}

/** The lines themselves, as a spectrum in ascending shifts. */
export const drawn = (groups: Group[], x: number[], mhz = 400): number[] =>
  x.map((v) => groups.reduce((sum, g) => sum + split(g.by).reduce((s, l) => s + (g.n * l.share) / (1 + ((2 * ((v - g.ppm) * mhz - l.at)) / (g.width ?? 1)) ** 2), 0) / (g.width ?? 1), 0));

export const letters = (s: string) => new TextEncoder().encode(s);
const bytes = (n: number, write: (v: DataView) => void): Uint8Array => {
  const b = new Uint8Array(n);
  write(new DataView(b.buffer));
  return b;
};
const mixed = ({ re, im }: { re: number[]; im: number[] }) => re.flatMap((v, i) => [v, im[i]]);

/**
 * The files of a folder that a Bruker spectrometer writes. The values are whole numbers, scaled by a power of two.
 * `spectrum` is a finished one, and `other` its other half, both in ascending shifts.
 */
export function bruker(groups: Group[], o: Recording & { nucleus?: string; solvent?: string; title?: string; little?: boolean; old?: boolean; spectrum?: number[]; other?: number[]; pulses?: string } = {}): Record<string, Uint8Array> {
  const { mhz = 400, width = 6000, centre = 5, points = 8192, nucleus = "1H", solvent = "CDCl3", title = "", little = true, old = false, pulses = "zg30" } = o;
  const delay = old ? 71.625 : 67.984;
  const all = mixed(recorded(groups, { ...o, delay })).map((v) => Math.round(v * 1e5));
  const raw = bytes(all.length * 4, (v) => all.forEach((q, i) => v.setInt32(i * 4, q, little)));
  const acqus = `##TITLE= Parameter file\n##JCAMPDX= 5.0\n$$ 2026-01-01 10:00:00\n##$AQ_mod= 3\n##$BF1= ${mhz}\n##$BYTORDA= ${little ? 0 : 1}\n##$D= (0..63)\n0 2 0.03 0 0\n0 0\n##$DECIM= 16\n##$DSPFVS= ${old ? 12 : 20}\n##$DTYPA= 0\n${old ? "" : `##$GRPDLY= ${delay}\n`}##$INSTRUM= <spect>\n##$NS= 16\n##$NUC1= <${nucleus}>\n##$PULPROG= <${pulses}>\n##$SFO1= ${mhz + (centre * mhz) / 1e6}\n##$SOLVENT= <${solvent}>\n##$SW_h= ${width}\n##$TD= ${2 * points}\n##$TE= 298.1\n##END=\n`;
  const files: Record<string, Uint8Array> = { acqus: letters(acqus), fid: raw, "pdata/1/title": letters(`${title}\n`) };
  if (o.spectrum) {
    const n = o.spectrum.length;
    const down = [...o.spectrum].reverse().map((v) => Math.round(v * 1024));
    files["pdata/1/1r"] = bytes(n * 4, (v) => down.forEach((q, i) => v.setInt32(i * 4, q, little)));
    // TopSpin keeps this half with the sign that goes with descending shifts
    if (o.other) files["pdata/1/1i"] = bytes(n * 4, (v) => [...o.other!].reverse().forEach((q, i) => v.setInt32(i * 4, Math.round(-q * 1024), little)));
    // the first point is at the left end, and the steps are the width over the number of points
    files["pdata/1/procs"] = letters(`##TITLE= Parameter file\n##$BYTORDP= ${little ? 0 : 1}\n##$DTYPP= 0\n##$NC_proc= -10\n##$OFFSET= ${centre + width / mhz / 2}\n##$SF= ${mhz}\n##$SI= ${n}\n##$SW_p= ${width}\n##END=\n`);
  }
  return files;
}

/** Many signals in the file `ser` of a Bruker folder, each of which begins at a multiple of 1024 bytes. */
function manyRows(rows: Group[][], o: Recording, acqus: string, others: Record<string, string>): Record<string, Uint8Array> {
  const { mhz = 400, width = 4000, centre = 4.5, points = 512 } = o;
  const long = Math.ceil((8 * points) / 1024) * 1024;
  const ser = bytes(rows.length * long, (v) => rows.forEach((groups, r) => {
    const all = mixed(recorded(groups, { ...o, mhz, width, centre, points, seed: 100 + 7 * r }));
    all.forEach((q, i) => v.setInt32(r * long + 4 * i, Math.round(q * 1e5), true));
  }));
  const said = `##$AQ_mod= 3\n##$BF1= ${mhz}\n##$BYTORDA= 0\n##$DTYPA= 0\n##$NS= 8\n##$NUC1= <1H>\n##$SFO1= ${mhz * (1 + centre / 1e6)}\n##$SOLVENT= <CDCl3>\n##$SW_h= ${width}\n##$TD= ${2 * points}\n##$TE= 298.0\n${acqus}##END=\n`;
  return { acqus: letters(said), ser, ...Object.fromEntries(Object.entries(others).map(([name, text]) => [name, letters(text)])) };
}

/** An HSQC experiment of pairs of shifts. A height below zero is that of a CH2 group. */
export function brukerHsqc(peaks: { H: number; C: number; high: number }[], o: Recording & { title?: string } = {}): Record<string, Uint8Array> {
  const [mhz, width, centre] = [100.6, 15000, 75];
  const rows = Array.from({ length: 128 }, (_, r) => {
    const t = (r >> 1) / width;
    // two signals for each wait, a quarter of a turn apart
    const turn = (C: number) => 2 * Math.PI * (C - centre) * mhz * t - (r % 2 ? Math.PI / 2 : 0);
    return peaks.map((p): Group => ({ ppm: p.H, n: p.high * Math.cos(turn(p.C)) * Math.exp(-Math.PI * 5 * t), width: 2 }));
  });
  const sent = mhz * (1 + centre / 1e6);
  return manyRows(rows, { noise: 0.05, ...o }, "##$PULPROG= <hsqcedetgp>\n", { acqu2s: `##$BF1= ${mhz}\n##$FnMODE= 4\n##$NUC1= <13C>\n##$SFO1= ${sent}\n##$SW= ${width / sent}\n##$SW_h= ${width}\n##$TD= 128\n##END=\n`, "pdata/1/title": `${o.title ?? ""}\n` });
}

/** A diffusion experiment with pairs of bipolar pulses, for groups with coefficients in m\u00b2/s. */
export function brukerDiffusion(groups: (Group & { D: number })[], o: Recording & { title?: string } = {}): Record<string, Uint8Array> {
  const [pulse, wait, gap] = [2e-3, 0.05, 2.2e-4];
  const gradients = Array.from({ length: 12 }, (_, i) => 0.01 + 0.04 * i);
  const rows = gradients.map((g) => groups.map(({ D, ...q }): Group => ({ ...q, n: q.n * Math.exp(-D * (2.6752218708e8 * g * pulse) ** 2 * (wait - pulse / 3 - gap / 2)) })));
  const many = (values: Record<number, number>) => `(0..63)\n${Array.from({ length: 64 }, (_, i) => values[i] ?? 0).join(" ")}\n`;
  return manyRows(rows, { points: 4096, noise: 0.01, ...o }, `##$D= ${many({ 1: 2, 16: 2e-4, 20: wait })}##$P= ${many({ 1: 10, 30: 1000 })}##$PULPROG= <ledbpgp2s>\n`, { acqu2s: "##$FnMODE= 1\n##$TD= 12\n##END=\n", difflist: gradients.map((g) => (g * 100).toFixed(4)).join("\n"), "pdata/1/title": `${o.title ?? ""}\n` });
}

/** The two files of a folder of a Varian or Agilent spectrometer. */
export function varian(groups: Group[], o: Recording & { float?: boolean; reference?: boolean } = {}): Record<string, Uint8Array> {
  const { mhz = 400, width = 6000, centre = 5, points = 8192, float = true, reference = true } = o;
  const { re, im } = recorded(groups, o);
  const all = mixed({ re, im: im.map((v) => -v) });
  const fid = bytes(60 + all.length * 4, (v) => {
    [1, 1, 2 * points, 4, 8 * points, 8 * points + 28].forEach((q, i) => v.setInt32(i * 4, q));
    v.setInt16(26, float ? 0x49 : 0x45);
    v.setInt32(28, 1);
    all.forEach((q, i) => (float ? v.setFloat32(60 + i * 4, q) : v.setInt32(60 + i * 4, Math.round(q * 1e5))));
  });
  const real = (name: string, value: number) => `${name} 1 1 1e+18 -1e+18 0 2 1 0 1 64\n1 ${value} \n0 \n`;
  const text = (name: string, value: string) => `${name} 2 2 8 0 0 2 1 0 1 64\n1 "${value}"\n0 \n`;
  // the line at 0 Hz of the plot is `rfl` above the right end, and stands for `rfp` Hz
  const right = centre * mhz - width / 2;
  const settings = [text("comment", "made up,\nin two lines"), real("ct", 32), real("d1", 3), ...(reference ? [real("rfl", 7.26 * mhz - right), real("rfp", 7.26 * mhz)] : []), real("sfrq", mhz), text("solvent", "cdcl3"), real("sw", width), real("temp", 25), text("tn", "H1"), text("seqfil", "s2pul")];
  return { fid, procpar: letters(settings.join("")) };
}

/** A file of a JEOL spectrometer, laid out like real ones, whose signals turn the other way round than those of Bruker. */
export function jeol(groups: Group[], o: Recording & { float?: boolean; little?: boolean; title?: string } = {}): Uint8Array {
  const { mhz = 400, width = 6000, centre = 5, points = 4096, float = false, little = true, title = "made up" } = o;
  // two stages of filters, which hold the signal back by ((19 - 1) / 8 + (31 - 1) / 2) / 2 points
  const delay = ((19 - 1) / 8 + (31 - 1) / 2) / 2;
  const { re, im } = recorded(groups, { ...o, points, delay });
  const size = float ? 4 : 8;
  const settings: [string, string | number][] = [["x_domain", "Proton"], ["x_freq", mhz * 1e6], ["x_offset", centre], ["x_sweep", width], ["scans", 8], ["solvent", "CHLOROFORM-D"], ["relaxation_delay", 4], ["orders", "2 1931"], ["factors", "42"], ["experiment", "proton.jxp"]];
  const list = 1360;
  const start = list + 16 + 64 * settings.length;
  return bytes(start + 2 * points * size, (v) => {
    const say = (at: number, s: string) => letters(s).forEach((c, i) => v.setUint8(at + i, c));
    say(0, "JEOL.NMR");
    v.setUint8(8, little ? 1 : 0);
    v.setUint8(12, 1);
    v.setUint8(14, float ? 0x41 : 0x01);
    v.setUint8(24, 3);
    v.setUint8(33, 28);
    say(48, title);
    v.setUint32(176, points);
    v.setUint32(240, points - 1);
    v.setFloat64(336, (points - 1) / width);
    v.setFloat64(1064, mhz);
    v.setUint32(1212, list);
    v.setUint32(1284, start);
    v.setUint32(list, 64, little);
    v.setUint32(list + 8, settings.length - 1, little);
    settings.forEach(([name, value], i) => {
      const p = list + 16 + 64 * i;
      if (typeof value === "string") say(p + 16, value);
      else if (Number.isInteger(value) && name === "scans") v.setInt32(p + 16, value, little);
      else v.setFloat64(p + 16, value, little);
      v.setInt32(p + 32, typeof value === "string" ? 0 : name === "scans" ? 1 : 2, little);
      say(p + 36, name.toUpperCase());
    });
    [re, im.map((q) => -q)].forEach((c, k) => c.forEach((q, i) => (float ? v.setFloat32(start + (k * points + i) * 4, q, little) : v.setFloat64(start + (k * points + i) * 8, q, little))));
  });
}

const coded = (n: number, plus: string, minus: string) => {
  const s = String(Math.abs(n));
  return (n < 0 ? minus[Number(s[0]) - 1] : plus[Number(s[0])]) + s.slice(1);
};
/** Whole numbers in the letters of JCAMP-DX: the first of a line, then differences, and repeats of those. */
export function squeeze(values: number[], perLine = 40): string {
  const lines: string[] = [];
  for (let from = 0; from < values.length; from += perLine) {
    // each line but the first begins with the last value of the one before
    const begin = Math.max(0, from - 1);
    const part = values.slice(begin, from + perLine);
    let line = `${begin}${coded(part[0], "@ABCDEFGHI", "abcdefghi")}`;
    for (let i = 1; i < part.length; ) {
      const step = part[i] - part[i - 1];
      let times = 1;
      while (i + times < part.length && part[i + times] - part[i + times - 1] === step) times++;
      line += coded(step, "%JKLMNOPQR", "jklmnopqr") + (times > 1 ? coded(times, " STUVWXYZs", "") : "");
      i += times;
    }
    lines.push(line);
  }
  return lines.join("\r\n");
}

/** Put the files of folders together to one list, as a browser hands them over. */
export const loose = (folders: Record<string, Record<string, Uint8Array>>) => Object.entries(folders).flatMap(([at, files]) => Object.entries(files).map(([name, b]) => ({ path: `${at}/${name}`, read: async () => b })));
