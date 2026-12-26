import { blur } from "./micrograph";

/* The X-rays that each element gives off, and which elements an EDX spectrum shows. */

export const XRAY_NAMES = ["K\u03b1", "K\u03b2", "L\u03b1", "L\u03b2", "L\u03b2\u2082", "L\u03b3", "M\u03b1", "M\u03b2"] as const;

/** Energies in keV in the order of the names, from the tables of Elam, Ravel and Sieber (Radiat. Phys. Chem. 2002, 63, 121). */
const TABLE =
  "Be 0.108; B 0.183; C 0.277; N 0.392; O 0.525; F 0.677; Ne 0.849; Na 1.04; Mg 1.254,1.302; Al 1.486,1.557; Si 1.74,1.837; P 2.01,2.139; S 2.309,2.465; " +
  "Cl 2.621,2.812; Ar 2.957,3.19; K 3.313,3.59; Ca 3.691,4.013; Sc 4.092,4.464; Ti 4.51,4.933,0.452,0.458; V 4.95,5.428,0.51,0.518; " +
  "Cr 5.412,5.947,0.572,0.582; Mn 5.897,6.492,0.637,0.648; Fe 6.401,7.059,0.705,0.718; Co 6.926,7.649,0.775,0.79; Ni 7.474,8.266,0.849,0.866; " +
  "Cu 8.04,8.903,0.928,0.947; Zn 8.629,9.569,1.012,1.035; Ga 9.242,10.266,1.098,1.124; Ge 9.875,10.981,1.188,1.218; As 10.531,11.724,1.282,1.317; " +
  "Se 11.21,12.495,1.379,1.419; Br 11.908,13.29,1.481,1.526; Kr 12.63,14.109,1.584,1.636; Rb 13.376,14.958,1.692,1.751; Sr 14.142,15.831,1.806,1.871; " +
  "Y 14.932,16.735,1.924,1.998; Zr 15.746,17.664,2.044,2.126; Nb 16.583,18.62,2.168,2.26; Mo 17.444,19.6,2.292,2.394; Tc 18.327,20.616,2.423,2.535; " +
  "Ru 19.234,21.648,2.558,2.683; Rh 20.167,22.715,2.696,2.834,3.002,3.144; Pd 21.123,23.808,2.837,2.99,3.171,3.328; Ag 22.103,24.93,2.982,3.15,3.347,3.52; " +
  "Cd 23.107,26.081,3.132,3.315,3.526,3.715; In 24.138,27.262,3.285,3.487,3.712,3.92; Sn 25.192,28.471,3.443,3.663,3.904,4.131; " +
  "Sb 26.272,29.709,3.603,3.842,4.099,4.347,0.528,0.537; Te 27.378,30.976,3.767,4.029,4.299,4.57,0.573,0.583; " +
  "I 28.509,32.275,3.937,4.221,4.506,4.801,0.619,0.631; Xe 29.662,33.599,4.108,4.418,4.716,5.037,0.676,0.689; " +
  "Cs 30.851,34.959,4.284,4.619,4.932,5.279,0.727,0.741; Ba 32.061,36.353,4.465,4.828,5.154,5.531,0.78,0.796; " +
  "La 33.298,37.769,4.645,5.038,5.378,5.786,0.836,0.853; Ce 34.564,39.226,4.837,5.262,5.614,6.055,0.884,0.902; " +
  "Pr 35.859,40.717,5.033,5.492,5.849,6.325,0.927,0.946; Nd 37.179,42.236,5.225,5.719,6.088,6.601,0.979,1.002; " +
  "Pm 38.528,43.788,5.429,5.961,6.339,6.893,1.023,1.048; Sm 39.906,45.373,5.63,6.201,6.587,7.183,1.078,1.106; " +
  "Eu 41.314,46.993,5.846,6.458,6.844,7.484,1.121,1.153; Gd 42.751,48.646,6.05,6.708,7.1,7.787,1.181,1.213; " +
  "Tb 44.218,50.331,6.269,6.975,7.364,8.101,1.233,1.269; Dy 45.715,52.056,6.494,7.248,7.636,8.427,1.284,1.325; " +
  "Ho 47.243,53.815,6.716,7.526,7.911,8.758,1.342,1.383; Er 48.802,55.608,6.945,7.811,8.19,9.096,1.404,1.448; " +
  "Tm 50.392,57.435,7.175,8.102,8.473,9.441,1.463,1.51; Yb 52.014,59.306,7.411,8.402,8.753,9.787,1.526,1.573; " +
  "Lu 53.669,61.208,7.65,8.71,9.038,10.143,1.58,1.63; Hf 55.362,63.156,7.894,9.023,9.341,10.519,1.646,1.7; " +
  "Ta 57.078,65.128,8.14,9.343,9.643,10.898,1.712,1.77; W 58.83,67.144,8.392,9.672,9.951,11.288,1.775,1.838; " +
  "Re 60.62,69.201,8.645,10.01,10.261,11.685,1.84,1.906; Os 62.445,71.3,8.904,10.354,10.578,12.092,1.907,1.978; " +
  "Ir 64.305,73.438,9.167,10.708,10.903,12.512,1.976,2.052; Pt 66.201,75.619,9.434,11.071,11.232,12.941,2.047,2.127; " +
  "Au 68.136,77.843,9.704,11.443,11.566,13.381,2.118,2.203; Hg 70.105,80.107,9.98,11.824,11.906,13.831,2.191,2.281; " +
  "Tl 72.115,82.416,10.259,12.213,12.252,14.292,2.267,2.363; Pb 74.164,84.772,10.541,12.614,12.601,14.766,2.342,2.444; " +
  "Bi 76.252,87.171,10.828,13.023,12.955,15.247,2.418,2.526; Po 78.382,89.614,11.119,13.446,13.314,15.744,2.499,2.614; " +
  "At 80.551,92.104,11.415,13.876,13.681,16.252,2.577,2.699; Rn 82.762,94.653,11.714,14.315,14.052,16.77,2.654,2.784; " +
  "Fr 85.021,97.246,12.017,14.771,14.428,17.304,2.732,2.868; Ra 87.328,99.89,12.325,15.236,14.808,17.848,2.806,2.949; " +
  "Ac 89.665,102.589,12.637,15.713,15.196,18.408,2.9,3.051; Th 92.06,105.335,12.952,16.202,15.588,18.981,2.99,3.149; " +
  "Pa 94.501,108.142,13.274,16.703,15.99,19.571,3.071,3.24; U 96.992,111,13.596,17.22,16.388,20.17,3.164,3.34";

export const XRAYS = new Map<string, number[]>(
  TABLE.split("; ").map((entry) => {
    const [symbol, list] = entry.split(" ");
    return [symbol, list.split(",").map(Number)];
  }),
);

export interface Line {
  element: string;
  /** "Kα". */
  name: string;
  /** In keV. */
  at: number;
  /** One of the lines that an element is known by. */
  main: boolean;
}

/** The lines of an element between two energies. */
export function linesOf(element: string, from: number, to: number): Line[] {
  return (XRAYS.get(element) ?? []).flatMap((at, i) => (at >= from && at <= to ? [{ element, name: XRAY_NAMES[i], at, main: i % 2 === 0 && i !== 4 }] : []));
}

/** The usual width of a peak at half its height, in keV, for a detector that gives 130 eV at manganese Kα. */
export const peakWidth = (keV: number): number => Math.sqrt(Math.max(2.5 * (keV * 1000 - 5895) + 130 ** 2, 45 ** 2)) / 1000;

export interface XrayPeak {
  at: number;
  /** Counts above the background. */
  net: number;
  /** Over their standard deviation. */
  sure: number;
}

/** The peaks of an EDX spectrum that stand out from the background by more than chance allows. */
export const xrayPeaks = (x: ArrayLike<number>, y: ArrayLike<number>): XrayPeak[] => sortedPeaks(x, y).clear;

/** A peak has to add this much to the background under it. In long recordings, less can be a bend of the background as well. */
export const SHALLOW = 0.1;

/** The clear peaks, and those above chance that add so little to a high background that they may be a bend in it. */
export function sortedPeaks(x: ArrayLike<number>, y: ArrayLike<number>): { clear: XrayPeak[]; shallow: XrayPeak[] } {
  const n = x.length;
  if (n < 30) return { clear: [], shallow: [] };
  const step = (x[n - 1] - x[0]) / (n - 1);
  // peaks are cut off step by step from the narrowest to the widest, on a scale that keeps small ones in view
  const soft = blur(y, n, 1, Math.max(0.6, (0.35 * peakWidth(2)) / step));
  const under = Float64Array.from(soft, (v) => Math.sqrt(Math.max(v, 0) + 1));
  const reach = Array.from(x, (e) => Math.max(3, Math.round((1.3 * peakWidth(e)) / step)));
  for (let r = Math.max(...reach); r > 0; r--) {
    const before = Float64Array.from(under);
    for (let i = r; i < n - r; i++) if (r <= reach[i]) under[i] = Math.min(before[i], (before[i - r] + before[i + r]) / 2);
  }
  // smoothing leaves some noise, and the cutting follows its lower side
  const ground = blur(under.map((v) => v * v - 1), n, 1, Math.max(1, peakWidth(2) / step));
  const out: (XrayPeak & { shallow: boolean })[] = [];
  for (let i = 2; i < n - 2; i++) {
    // the peak at zero comes from the electronics
    if (x[i] < 0.15 || soft[i] < soft[i - 1] || soft[i] <= soft[i + 1]) continue;
    const w = Math.max(1, Math.round((0.6 * peakWidth(x[i])) / step));
    let [net, all, below, sum, weight] = [0, 0, 0, 0, 0];
    for (let j = Math.max(0, i - w); j <= Math.min(n - 1, i + w); j++) {
      const over = y[j] - ground[j];
      net += over;
      all += y[j] + ground[j];
      below += ground[j];
      if (over > 0 && Math.abs(j - i) <= Math.max(1, w / 1.5)) {
        sum += over * x[j];
        weight += over;
      }
    }
    const sure = net / Math.sqrt(Math.max(all, 1));
    if (sure < 6) continue;
    const at = weight ? sum / weight : x[i];
    const last = out.at(-1);
    const peak = { at, net, sure, shallow: net < SHALLOW * below };
    if (last && at - last.at < 0.7 * peakWidth(at)) {
      if (net > last.net) out[out.length - 1] = peak;
    } else out.push(peak);
  }
  const [clear, shallow] = [false, true].map((s) => out.filter((p) => p.shallow === s).map(({ at, net, sure }) => ({ at, net, sure })));
  return { clear, shallow };
}

/** Radioactive elements are only shown when somebody asks for them. */
const NEVER = "Tc Pm Po At Rn Fr Ra Ac Pa Th U Np Pu".split(" ");
/** Elements that are often there, from the most usual on: the sample holder and what most samples are made of. */
const USUAL = "C O Cu Si N S Cd Se Zn Te In P Pb I Br Cl Cs Ag Au Fe Ni Al Mg Ca Na K Ti Mn Co Ga As Sn Mo Bi Sb Pt Pd W Hg Hf Zr Ba Sr Y La Ce Eu Er Yb Tb Nd F Cr V Ge Nb Ru Rh Ta".split(" ");

/** Whether a line lies so close to a peak that it wouldn't show beside it. */
export const hidden = (line: Line, peaks: XrayPeak[]): boolean => peaks.some((p) => Math.abs(p.at - line.at) < 0.9 * peakWidth(line.at));

export interface Guess {
  element: string;
  /** The peaks that it accounts for. */
  peaks: { peak: XrayPeak; line: Line }[];
}

/**
 * Elements that account for the peaks. Starting with the strongest peak without an explanation, the element is taken whose
 * other lines are there as well. Lines lie so close together that this is a suggestion and no proof.
 */
export function suggestElements(peaks: XrayPeak[], to: number): Guess[] {
  const near = (line: Line) => peaks.find((p) => Math.abs(p.at - line.at) < 0.33 * peakWidth(line.at) + 0.012);
  const rate = (element: string, strongest: XrayPeak): number => {
    const lines = linesOf(element, 0.2, to);
    const hit = lines.find((l) => near(l) === strongest);
    if (!hit) return -Infinity;
    // of each family the first line is the strongest, and it has to be there when a lower one is
    const mains = lines.filter((l) => l.main);
    const [found, missing] = [mains.filter(near), mains.filter((l) => !near(l))];
    // what lies above half the range may be too weak to see
    const lost = missing.filter((l) => l.at < Math.min(12, 0.6 * to) && l.at > 0.35 && !hidden(l, peaks)).length;
    const usual = USUAL.indexOf(element);
    const off = Math.abs(hit.at - strongest.at) / peakWidth(hit.at);
    return (hit.main ? 2 : -1) + found.length - 2 * lost - 2 * off - (usual < 0 ? 3 : usual / 20);
  };
  const out: Guess[] = [];
  const explained = new Set<XrayPeak>();
  for (const p of [...peaks].sort((a, b) => b.net - a.net)) {
    if (explained.has(p)) continue;
    const best = [...XRAYS.keys()].filter((e) => !NEVER.includes(e) && out.every((g) => g.element !== e)).map((e) => ({ e, r: rate(e, p) })).sort((a, b) => b.r - a.r)[0];
    if (!best || best.r < 0.5) continue;
    const mine = linesOf(best.e, 0.15, to).flatMap((line) => {
      const peak = near(line);
      return peak ? [{ peak, line }] : [];
    });
    for (const m of mine) explained.add(m.peak);
    out.push({ element: best.e, peaks: mine });
  }
  return out;
}
