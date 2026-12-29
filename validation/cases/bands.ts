import { fitBands } from "../../src/core/bandfit";
import { findBands } from "../../src/core/bands";
import { findFeatures, measurePeak, type Peak } from "../../src/core/peak";
import { toUnit } from "../../src/core/process";
import type { Trace } from "../../src/core/trace";
import type { Spectrum } from "../../src/core/types";
import { mainFeature, peakRows } from "../../src/core/working";
import { normal, random } from "../../src/example";
import { between, covered, errors, found, gauss, lorentz, percent, steps, times, type Row } from "../check";

export const title = "Peaks and bands";
export const about = "Spectra added up from bands at random places, with noise.";

const spectrum = (kind: Spectrum["kind"], xUnit: Spectrum["xUnit"], x: Float64Array, y: Float64Array, yUnit = ""): Trace =>
  ({ name: "a", source: "", kind, x, y, xUnit, yUnit, warnings: [], id: 1, color: "#000", visible: true }) as unknown as Trace;

/** The strongest maximum of a trace, found and measured as on the page. */
function strongest(t: Trace): Peak {
  const [f] = findFeatures(t).filter((q) => q.type === "peak").sort((a, b) => b.height - a.height);
  const p = f && measurePeak(t, f.at);
  if (!p) throw new Error("no peak was found");
  return p;
}

/** The same maximum in eV: looked for in the trace as recorded, and read again after rescaling. */
const inEnergy = (t: Trace): number => mainFeature(t, peakRows(t, false))?.energy?.x ?? NaN;

/** Places at least so far apart. */
function apart(n: number, from: number, to: number, gap: number, pick: (a: number, b: number) => number): number[] {
  const free = to - from - gap * (n - 1);
  return times(n, () => pick(0, free)).sort((a, b) => a - b).map((v, i) => from + v + i * gap);
}

export function run(): Row[] {
  const rows: Row[] = [];
  const pick = between(random(101));
  const noise = normal(102);

  /* ---- one emission band, in nm and in eV ---- */
  const at: number[] = [];
  const width: number[] = [];
  const moved: number[] = [];
  const areas: number[] = [];
  times(200, () => {
    const [middle, wide] = [pick(480, 720), pick(20, 60)];
    const x = steps(400, 850, 451);
    const clean = x.map((v) => gauss(v, middle, wide));
    const t = spectrum("emission", "nm", x, clean.map((v) => 1e5 * (v + 0.005 * noise())));
    const q = strongest(t);
    at.push(q.x - middle);
    width.push(percent(q.fwhm ?? NaN, wide));
    // in energy, a band of many widths moves to the red: the top of f(λ) λ² has to be found where calculus says
    const e = toUnit(t, "eV");
    const k = (8 * Math.LN2) / wide ** 2;
    const top = (middle + Math.sqrt(middle ** 2 + 8 / k)) / 2;
    moved.push(1000 * (inEnergy(t) - 1239.841984 / top));
    const area = (p: { x: Float64Array; y: Float64Array }) => p.x.reduce((s, v, i) => (i ? s + ((v - p.x[i - 1]) * (p.y[i] + p.y[i - 1])) / 2 : 0), 0);
    areas.push(percent(area(e), area(t)));
  });
  rows.push(errors("Place of an emission band", "200 spectra, noise 0.5%", at, "nm", 0.1, 0.25));
  rows.push(errors("Its width", "the same", width, "%", 0.8, 2));
  rows.push(errors("Its place once the axis is in eV", "the same, against the exact answer", moved, "meV", 1, 3));
  rows.push(errors("Its area in eV, against that in nm (Jacobian)", "the same", areas, "%", 0.0008, 0.0012));

  /* ---- broad emission, as of traps, and a small band beside a taller one ---- */
  /** Counts per nm of a band that is a Gaussian in photons per eV. */
  const photons = (nm: number, middle: number, wide: number, high = 1) => high * gauss(1239.841984 / nm, middle, wide) * (1000 / nm) ** 2;
  const scan = (f: (nm: number) => number, share: number) => {
    const x = steps(400, 1000, 601);
    const clean = x.map(f);
    const most = Math.max(...clean);
    return spectrum("emission", "nm", x, clean.map((v) => 1e5 * (v / most + share * noise())));
  };
  const [broad, across]: [number[], number[]] = [[], []];
  times(240, (k) => {
    const [middle, wide] = [pick(1.6, 2.3), pick(0.25, 0.45)];
    const t = scan((nm) => photons(nm, middle, wide), [0.003, 0.01, 0.03][k % 3]);
    const main = mainFeature(t, peakRows(t, false));
    broad.push(1000 * ((main?.energy?.x ?? NaN) - middle));
    across.push(percent(main?.energy?.fwhm ?? NaN, wide));
  });
  rows.push(errors("Place of a broad emission band in eV", "240 bands 250 to 450 meV wide, recorded in nm, noise 0.3, 1 and 3%", broad, "meV", 1.5, 6));
  rows.push(errors("Its width in eV", "the same", across, "%", 2, 6));
  const beside = { all: 0, own: 0, wrong: 0 };
  times(120, (k) => {
    const [middle, away] = [pick(1.7, 2.2), pick(0.35, 0.5)];
    const t = scan((nm) => photons(nm, middle, 0.2) + photons(nm, middle + away, 0.2, pick(0.12, 0.2)), [0.003, 0.01, 0.03][k % 3]);
    const small = peakRows(t, false).find((q) => Math.abs(1239.841984 / q.own.x - middle - away) < 0.1);
    beside.all++;
    if (!small?.energy) return;
    if (Math.abs(small.energy.x - middle - away) < 0.06) beside.own++;
    else beside.wrong++;
  });
  rows.push(found("A small band beside a taller one, in eV", "120 pairs, the small one 12 to 20% as high, noise 0.3, 1 and 3%", beside.all, beside.own, beside.wrong, 0.9, 0));

  /* ---- overlapping bands ---- */
  const [places, sizes]: [number[], number[]] = [[], []];
  const [one, two]: [boolean[], boolean[]] = [[], []];
  let [all, seen] = [0, 0];
  times(90, (k) => {
    const n = 1 + (k % 3);
    const x = steps(1.6, 3.2, 321);
    const truth = apart(n, 1.8, 3, 0.16, pick).map((v) => ({ at: v, width: pick(0.1, 0.2), high: pick(0.4, 1) }));
    const y = x.map((v) => 0.03 + truth.reduce((s, b) => s + b.high * gauss(v, b.at, b.width), 0) + 0.01 * noise());
    const f = fitBands({ x, y }, { shape: "gauss", baseline: "level", signed: false, seen: [] }, n)[n - 1];
    all += n;
    for (const b of truth) {
      const q = f.bands.find((v) => Math.abs(v.x.v - b.at) < 0.05);
      if (!q) continue;
      seen++;
      places.push(1000 * (q.x.v - b.at));
      sizes.push(percent(q.area, b.high * b.width * Math.sqrt(Math.PI / (4 * Math.LN2))));
      for (const [v, truly] of [[q.x, b.at], [q.width, b.width], [q.height, b.high]] as const) {
        one.push(Math.abs(v.v - truly) < v.error);
        two.push(Math.abs(v.v - truly) < 2 * v.error);
      }
    }
  });
  const those = "90 spectra of one to three bands, noise 1%";
  rows.push(found("Overlapping bands, taken apart", those, all, seen, 0, 0.98, 0));
  rows.push(errors("Their places", "the same", places, "meV", 0.6, 2));
  rows.push(errors("Their areas", "the same", sizes, "%", 0.8, 3));
  rows.push(covered("One error bar", "the same, for places, widths and heights", one, 0.68, 0.6, 0.78));
  rows.push(covered("Two error bars", "the same", two, 0.95, 0.9, 0.99));

  /* ---- infrared ---- */
  const [lines, off]: [{ n: number; seen: number; extra: number }, number[]] = [{ n: 0, seen: 0, extra: 0 }, []];
  times(40, () => {
    const x = steps(600, 4000, 1701);
    const truth = apart(10, 700, 3800, 110, pick).map((v) => ({ at: v, width: pick(10, 30), high: pick(0.05, 0.5) }));
    const y = x.map((v) => 100 * 10 ** -(0.02 + truth.reduce((s, b) => s + b.high * lorentz(v, b.at, b.width), 0)) + 0.05 * noise());
    const got = findBands(spectrum("transmittance", "cm-1", x, y, "%"), 0.02); // where the list on the page starts
    lines.n += truth.length;
    for (const b of truth) {
      const q = got.find((v) => Math.abs(v.x - b.at) < 5);
      if (q) {
        lines.seen++;
        off.push(q.x - b.at);
      }
    }
    lines.extra += got.filter((q) => !truth.some((b) => Math.abs(q.x - b.at) < 15)).length;
  });
  rows.push(found("Infrared bands", "40 spectra in % transmittance, noise 0.05%", lines.n, lines.seen, lines.extra, 0.99, 2));
  rows.push(errors("Their places", "the same, read every 2 cm\u207b\u00b9", off, "cm\u207b\u00b9", 0.06, 0.2));
  return rows;
}
