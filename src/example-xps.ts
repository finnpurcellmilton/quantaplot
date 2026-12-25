import { CORES, RATIO } from "./core/levels";
import { lineAt, sizeOf } from "./core/states";
import type { Spectrum } from "./core/types";
import { normal } from "./example";

/** A state of an element: its share of the atoms of the sample, its binding energy and the width of its lines, in eV. */
interface State {
  core: string;
  share: number;
  at: number;
  width: number;
}

/** What the simulated samples are made of, for the tests as well. The first one also holds a charge. */
export const MADE: { sample: string; charge: number; states: State[] }[] = [
  {
    sample: "TiO_{2}",
    charge: 1.62,
    states: [
      { core: "Ti 2p", share: 0.22, at: 458.6, width: 1.05 },
      { core: "O 1s", share: 0.44, at: 529.9, width: 1.25 },
      { core: "O 1s", share: 0.08, at: 531.7, width: 1.25 },
      { core: "C 1s", share: 0.19, at: 284.8, width: 1.25 },
      { core: "C 1s", share: 0.04, at: 286.4, width: 1.25 },
      { core: "C 1s", share: 0.03, at: 288.8, width: 1.25 },
    ],
  },
  {
    sample: "TiO_{2}, etched",
    charge: 0,
    states: [
      { core: "Ti 2p", share: 0.23, at: 458.6, width: 1.2 },
      { core: "Ti 2p", share: 0.09, at: 456.9, width: 1.2 },
      { core: "O 1s", share: 0.55, at: 529.9, width: 1.3 },
      { core: "O 1s", share: 0.07, at: 531.6, width: 1.3 },
      { core: "C 1s", share: 0.06, at: 284.8, width: 1.3 },
    ],
  },
];
/** The share of Lorentzian in the lines. */
export const MIXED = 0.3;

const PHOTON = 1486.6;
/** Fast electrons get through the analyser less easily. */
const passes = (kinetic: number) => (1000 / kinetic) ** 0.4;
const levelOf = (name: string) => {
  const [element, shell] = name.split(" ");
  return CORES.get(element)!.find((c) => c.shell === shell)!;
};

/** Lines on a grid of energies, in counts per second for each eV. */
function linesOn(x: Float64Array, sample: (typeof MADE)[number], blur: number, survey: boolean): Float64Array {
  const y = new Float64Array(x.length);
  const put = (at: number, area: number, width: number, mix: number) => {
    const height = area / (sizeOf("product", mix).area * width);
    for (let i = 0; i < x.length; i++) if (Math.abs(x[i] - at) < 14 * width) y[i] += height * lineAt((x[i] - at) / width, "product", mix);
  };
  const wide = (w: number) => Math.hypot(w, blur);
  for (const s of sample.states) {
    const { element, split } = levelOf(s.core);
    // the shift that chemistry gives to one level, the others of the element have as well
    const shift = s.at - levelOf(s.core).at + sample.charge;
    for (const c of survey ? CORES.get(element)! : [levelOf(s.core)]) {
      const area = 5.2e5 * s.share * ((PHOTON - c.at) / 1000) ** 0.75 * passes(PHOTON - c.at);
      const width = wide(s.width + (c.shell === s.core.slice(-2) ? 0 : 1.4));
      const [first, second] = c.strength.Al;
      const at = c.at + shift;
      const pair = c.shell === s.core.slice(-2) ? split : c.split;
      if (!pair) put(at, area * (first + second), width, MIXED);
      else {
        put(at, (area * (first + second)) / (1 + RATIO[c.shell[1]]), width, MIXED);
        put(at + pair, (area * (first + second) * RATIO[c.shell[1]]) / (1 + RATIO[c.shell[1]]), width, MIXED);
      }
    }
  }
  if (survey) {
    // Auger electrons come in broad groups
    const of = (element: string) => sample.states.filter((s) => s.core.startsWith(`${element} `)).reduce((sum, s) => sum + s.share, 0);
    for (const [element, kinetic, area] of [["O", 510, 1.5], ["O", 489, 0.45], ["C", 263, 0.8], ["Ti", 419, 1.6], ["Ti", 384, 1.9]] as const) {
      put(PHOTON - kinetic + sample.charge, 5.2e5 * of(element) * area * passes(kinetic), 7, 0);
    }
  }
  return y;
}

/** Electrons that lose energy on their way out add to the spectrum at higher binding energies, some of them more than once. */
function withLosses(lines: Float64Array, step: number, base: number): Float64Array {
  const y = lines.map((v) => v + base);
  const reach = Math.round(140 / step);
  const loss = Float64Array.from({ length: reach }, (_, k) => step * (0.015 * Math.exp(-(k * step) / 30) + (1400 * k * step) / (1643 + (k * step) ** 2) ** 2));
  for (let i = 0; i < y.length; i++) {
    let sum = 0;
    for (let k = 1; k < reach && k <= i; k++) sum += loss[k] * (y[i - k] - base);
    y[i] += sum;
  }
  return y;
}

const grid = (from: number, to: number, step: number) => Float64Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => Number((from + i * step).toFixed(3)));

function regionOf(sample: (typeof MADE)[number], region: string, [from, to, step]: [number, number, number], pass: number, time: number, seed: number): Spectrum {
  const survey = region === "Survey";
  // the losses of all lines at lower energies are there before the region begins
  const start = survey ? from : Math.max(0, from - 60);
  const x = grid(start, to, step);
  const speed = survey ? 1 : 0.03;
  const lines = linesOn(x, sample, survey ? 1.8 : 0, survey).map((v) => v * speed);
  // the background that is there before a region comes from the lines of the other elements
  const all = withLosses(lines, step, survey ? 900 : 900 * speed * (1 + from / 90));
  const next = normal(seed);
  const at = x.findIndex((v) => v >= from - 1e-6);
  const y = all.slice(at).map((v) => Math.max(0, Math.round(v * time + Math.sqrt(v * time) * next()) / time));
  const seen = x.slice(at);
  return {
    name: `${sample.sample}, ${region === "Survey" ? "survey" : region}`,
    source: "Simulated",
    x: seen,
    y,
    kind: "xps",
    xUnit: "BE",
    yUnit: "cps",
    photo: { photon: PHOTON, mono: true, region, sample: sample.sample, pass, count: 1 / time, passed: seen.map((v) => passes(PHOTON - v)) },
    recorded: { simulated: true, interval: `${step} eV` },
    hidden: region !== "Ti 2p",
    warnings: [],
  };
}

/** Two simulated samples of titanium dioxide, one as it was made and one that was etched with argon ions, which leaves some Ti\u00b3\u207a. */
export const exampleXps = (): Spectrum[] =>
  MADE.flatMap((sample, k) => [
    regionOf(sample, "Survey", [0, 1350, 1], 160, 0.4, 41 + 10 * k),
    regionOf(sample, "Ti 2p", [450, 472, 0.1], 20, 1, 42 + 10 * k),
    regionOf(sample, "O 1s", [524, 540, 0.1], 20, 1, 43 + 10 * k),
    regionOf(sample, "C 1s", [279, 296, 0.1], 20, 2, 44 + 10 * k),
  ]);
