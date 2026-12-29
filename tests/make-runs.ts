import type { Integrated } from "../src/core/types";
import { noise } from "./make.ts";

/* Made-up runs of a chromatograph, whose areas and widths are known. */

export interface Peak {
  /** Retention time in min, area in the unit of the readings times seconds, and the standard deviation in min. */
  t: number;
  area: number;
  sigma: number;
  /** Time constant of the tail in min. */
  tail?: number;
}

/** Readings every `step` minutes. Tails come from the exponential that a real detector and tubing add. */
export function run(peaks: Peak[], o: { to?: number; step?: number; noise?: number; under?: (t: number) => number; cut?: number; seed?: number } = {}): { x: Float64Array; y: Float64Array } {
  const { to = 10, step = 1 / 300, under = () => 0, cut = Infinity } = o;
  const x = Float64Array.from({ length: Math.round(to / step) + 1 }, (_, i) => i * step);
  const y = x.map(under);
  for (const { t, area, sigma, tail } of peaks) {
    const keep = tail ? Math.exp(-step / tail) : 0;
    let held = 0;
    for (let i = 0; i < x.length; i++) {
      held = keep * held + (1 - keep) * (area / (60 * sigma * Math.sqrt(2 * Math.PI))) * Math.exp(-(((x[i] - t) / sigma) ** 2) / 2);
      y[i] += held;
    }
  }
  const next = noise(o.seed ?? 7);
  return { x, y: y.map((v) => Math.min(cut, v + (o.noise ?? 0) * next())) };
}

/** A file in the exchange format of chromatographs (AIA or ANDI), which is netCDF. */
export function andi(o: { sample: string; detector: string; unit: string; separation: string; step: number; y: number[]; peaks?: Integrated[] }): Uint8Array {
  const out: number[] = [];
  const int = (v: number) => out.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
  const text = (s: string) => {
    int(s.length);
    out.push(...new TextEncoder().encode(s));
    while (out.length % 4) out.push(0);
  };
  const floats = (v: number[]): number[] => {
    const d = new DataView(new ArrayBuffer(4 * v.length));
    v.forEach((q, i) => d.setFloat32(4 * i, q));
    return [...new Uint8Array(d.buffer)];
  };
  const dims: [string, number][] = [["point_number", o.y.length], ...(o.peaks?.length ? [["peak_number", o.peaks.length] as [string, number]] : [])];
  const said = { aia_template_revision: "1.0", netcdf_revision: "2.3", separation_experiment_type: o.separation, sample_name: o.sample, detector_unit: o.unit, detector_name: o.detector, retention_unit: "seconds" };
  const scalar = (v: number) => ({ dims: [] as number[], v: [v] });
  const vars: [string, { dims: number[]; v: number[] }][] = [
    ["detector_maximum_value", scalar(Math.max(...o.y))],
    ["detector_minimum_value", scalar(Math.min(...o.y))],
    ["actual_run_time_length", scalar(o.step * (o.y.length - 1))],
    ["actual_delay_time", scalar(0)],
    ["actual_sampling_interval", scalar(o.step)],
    ["ordinate_values", { dims: [0], v: o.y }],
  ];
  if (o.peaks?.length) {
    const of = (f: (p: Integrated) => number) => ({ dims: [1], v: o.peaks!.map(f) });
    vars.push(["peak_retention_time", of((p) => 60 * p.t)], ["peak_start_time", of((p) => 60 * p.from!)], ["peak_end_time", of((p) => 60 * p.to!)], ["peak_area", of((p) => p.area)], ["peak_height", of((p) => p.height!)]);
  }
  out.push(0x43, 0x44, 0x46, 1);
  int(0);
  int(10);
  int(dims.length);
  for (const [n, size] of dims) text(n), int(size);
  int(12);
  int(Object.keys(said).length);
  for (const [k, v] of Object.entries(said)) text(k), int(2), text(v);
  int(11);
  int(vars.length);
  // each variable says where its numbers are, which is known once all of them are described
  const begins: number[] = [];
  for (const [n, v] of vars) {
    text(n);
    int(v.dims.length);
    v.dims.forEach(int);
    int(0);
    int(0);
    int(5);
    int(4 * v.v.length);
    begins.push(out.length);
    int(0);
  }
  vars.forEach(([, v], i) => {
    const at = out.length;
    [at >>> 24, at >>> 16, at >>> 8, at].forEach((b, k) => (out[begins[i] + k] = b & 255));
    for (const b of floats(v.v)) out.push(b);
  });
  return Uint8Array.from(out);
}

/** A chromatogram of ChemStation (.ch) in one of its versions. Times are in milliseconds, and readings are whole numbers. */
export function chemstation(version: "30" | "81" | "130" | "179" | "181", y: number[], { first = 0, step = 200, unit = "mAU" } = {}): Uint8Array {
  const old = version === "30" || version === "81";
  const data: number[] = [];
  const two = (v: number) => data.push((v >> 8) & 255, v & 255);
  const four = (v: number) => (two(v >> 16), two(v));
  if (version === "179") data.push(...new Uint8Array(Float64Array.from(y).buffer));
  else if (version === "81" || version === "181") {
    // the first reading in full, and then by how much the steps change
    two(0x7fff);
    two(0);
    four(y[0]);
    for (let i = 1, was = 0; i < y.length; i++) {
      const change = y[i] - y[i - 1];
      two(change - was);
      was = change;
    }
  } else {
    y.forEach((v, i) => {
      if (i % 25 === 0) data.push(0x10, Math.min(25, y.length - i));
      const change = v - (y[i - 1] ?? 0);
      if (Math.abs(change) < 32768) two(change);
      else (two(0x8000), four(v));
    });
  }
  if (version === "30" || version === "130" || version === "181") two(0);
  const out = new Uint8Array((old ? 1024 : 6144) + data.length);
  const v = new DataView(out.buffer);
  const letters = (at: number, s: string, wide: boolean) => [s.length, ...[...s].flatMap((c) => (wide ? [c.charCodeAt(0), 0] : [c.charCodeAt(0)]))].forEach((c, i) => (out[at + i] = c));
  letters(0, version, false);
  if (!old) letters(0x146, version, true);
  v.setInt32(0x108, old ? 3 : 13);
  // two versions count one step for each reading, the others one fewer
  const last = first + step * (version === "81" ? y.length : y.length - 1);
  if (version === "30" || version === "130") (v.setInt32(0x11a, first), v.setInt32(0x11e, last));
  else (v.setFloat32(0x11a, first), v.setFloat32(0x11e, last));
  letters(old ? 0x244 : 0x104c, unit, !old);
  v.setFloat64(old ? 0x284 : 0x127c, 1);
  out.set(data, out.length - data.length);
  return out;
}
