import { atomsOf } from "../../src/core/atoms";
import { coreIn, CORES, nameOf, type Core } from "../../src/core/levels";
import { countIn, mainOf, pairOf } from "../../src/core/photo";
import { enough, stretchOf } from "../../src/core/stated";
import { fitStates, type StatesFit } from "../../src/core/states";
import { DEEPER, suggestInSurvey, surveyPeaks } from "../../src/core/surveyed";
import { normal, random } from "../../src/example";
import { between, covered, errors, found, percent, steps, times, type Row } from "../check";

export const title = "Photoelectron spectra (XPS)";
export const about = "Lines are products of a Gaussian and a Lorentzian curve, in pairs where the level has two. Electrons that lose energy on their way out make the background: a part of it is flat like a Shirley step and a part follows Tougaard's universal curve. The counts scatter as counts do.";

const HV = 1486.6;
const line = (x: number, at: number, w: number, m: number) => Math.exp((-4 * Math.LN2 * (1 - m) * (x - at) ** 2) / w ** 2) / (1 + (4 * m * (x - at) ** 2) / w ** 2);
/** The area of such a line of height 1, added up over a wide stretch. */
const areaOf = (w: number, m: number) => { let s = 0; for (let x = -60 * w; x <= 60 * w; x += w / 40) s += line(x, 0, w, m) * (w / 40); return s; };
/** Each reading passes a share of itself on to all higher binding energies. */
function withLosses(y: Float64Array, step: number): Float64Array {
  const out = Float64Array.from(y);
  for (let i = 0; i < out.length; i++) for (let j = Math.max(0, i - Math.round(120 / step)); j < i; j++) {
    const t = (i - j) * step;
    out[i] += out[j] * step * (0.012 * Math.exp(-t / 30) + (1400 * t) / (1643 + t * t) ** 2);
  }
  return out;
}

/** The cross sections that Scofield printed for Al K\u03b1 over that of C 1s, both lines of a level added up. */
const PRINTED: [string, number][] = [
  ["N 1s", 1.8], ["O 1s", 2.93], ["F 1s", 4.43], ["Na 1s", 8.52], ["Mg 1s", 11.18], ["Al 2p", 0.5371], ["Si 2p", 0.817], ["S 2p", 1.677], ["Cl 2p", 2.285],
  ["In 3d", 22.54], ["Sn 3d", 25.05], ["I 3d", 33.64], ["Pt 4f", 15.46], ["Au 4f", 17.12], ["Pb 4f", 22.74], ["Bi 4f", 24.83],
];

/** A density in g/cm\u00b3, valence electrons, a molar mass and a band gap in eV, for the formula of the escape depth. */
const SOLIDS: Record<string, [number, number, number, number]> = {
  graphite: [2.25, 4, 12.011, 0], polyethylene: [0.93, 12, 28.054, 7], Si: [2.33, 4, 28.086, 1.1], SiO2: [2.19, 16, 60.08, 9.1], TiO2: [4.23, 16, 79.87, 3], Al2O3: [3.95, 24, 101.96, 8.8], Fe2O3: [5.24, 34, 159.69, 2.1],
  Cu: [8.96, 11, 63.546, 0], Ag: [10.5, 11, 107.87, 0], Au: [19.3, 11, 196.97, 0], CdSe: [5.82, 18, 191.37, 1.74], Pt: [21.45, 10, 195.08, 0], ZnO: [5.61, 18, 81.38, 3.3],
};
/** Mean free path by TPP-2M, S. Tanuma, C. J. Powell and D. R. Penn, Surf. Interface Anal. 1994, 21, 165. */
function freePath(e: number, [rho, n, mass, gap]: [number, number, number, number]): number {
  const u = (n * rho) / mass;
  const plasmon2 = 829.4 * u;
  const beta = -0.1 + 0.944 / Math.sqrt(plasmon2 + gap ** 2) + 0.069 * rho ** 0.1;
  return e / (plasmon2 * (beta * Math.log(0.191 * rho ** -0.5 * e) - (1.97 - 0.91 * u) / e + (53.4 - 20.8 * u) / e ** 2));
}

export function run(): Row[] {
  const rows: Row[] = [];
  const [pick, noise] = [between(random(1601)), normal(1602)];
  const counted = (mean: ArrayLike<number>) => Float64Array.from(mean, (m) => Math.max(0, Math.round(m + Math.sqrt(m) * noise())));

  /* states */
  const [at, share]: number[][] = [[], []];
  const inside: boolean[] = [];
  let right = 0;
  const N = 90;
  times(N, (k) => {
    const core = coreIn(["C 1s", "Ti 2p", "Au 4f", "O 1s", "Pb 4f", "Cd 3d"][k % 6])!;
    const pair = pairOf(core);
    const n = 1 + (k % 3);
    const w = pick(0.9, 1.5);
    const states: { at: number; area: number }[] = [];
    for (let e = core.at + pick(-0.5, 1); states.length < n; e += pick(1.5, 2.6) * w) states.push({ at: e, area: pick(0.25, 1) });
    const all = states.reduce((s, q) => s + q.area, 0);
    const top = 10 ** pick(3, 4.5);
    const x = steps(core.at - 40, core.at + (pair?.split ?? 0) + 16, Math.round((56 + (pair?.split ?? 0)) / 0.1) + 1);
    const y = withLosses(Float64Array.from(x, (v) => 0.03 * top + states.reduce((s, q) => s + top * q.area * (line(v, q.at, w, 0.3) + (pair ? pair.ratio * line(v, q.at + pair.split, w, 0.3) : 0)), 0)), 0.1);
    const seen = [...x.keys()].filter((i) => x[i] > core.at - 9);
    const p = { x: Float64Array.from(seen, (i) => x[i]), y: counted(seen.map((i) => y[i])) };
    const range = stretchOf(p, core);
    const inRange = [...p.x.keys()].filter((i) => p.x[i] >= range[0] && p.x[i] <= range[1]);
    const cut = { x: Float64Array.from(inRange, (i) => p.x[i]), y: Float64Array.from(inRange, (i) => p.y[i]), count: countIn(p.y) };
    const fits = [1, 2, 3, 4].map((m) => fitStates(cut, { ground: "shirley", shape: "product", mix: 0.3, pair, states: times(m, () => ({ name: "" })) })).filter((f): f is StatesFit => typeof f !== "string");
    const best = fits[enough(fits)];
    if (best?.states.length === n) right++;
    const f = fits[n - 1];
    f?.states.forEach((s, i) => {
      at.push(s.x.v - states[i].at);
      share.push(100 * (s.share.v - states[i].area / all));
      if (n > 1) inside.push(Math.abs(s.share.v - states[i].area / all) < 2 * s.share.error);
    });
  });
  const regions = `${N} regions of six levels with one to three states, 1.5 to 2.6 widths apart, and 1,000 to 30,000 counts`;
  rows.push({ what: "States: how many", cases: regions, result: `The right number is taken in ${right}`, limit: `at least ${Math.ceil(0.85 * N)}`, ok: right >= 0.85 * N });
  rows.push(errors("States: energies", "The same regions, with the right number of states over a Shirley background", at, "eV", 0.015, 0.08));
  rows.push(errors("States: shares of the area", "The same", share, "percentage points", 0.8, 5));
  rows.push(covered("States: error bars of the shares", "The same, two standard errors", inside, 0.95, 0.75, 1));

  /* composition */
  const off: number[] = [];
  const MIXES = [["Ti 2p", "O 1s", "C 1s"], ["Cd 3d", "Se 3d", "C 1s", "O 1s"], ["Au 4f", "S 2p", "C 1s"], ["Zn 2p", "O 1s", "N 1s", "C 1s"], ["Pb 4f", "I 3d", "N 1s"], ["Si 2p", "O 1s", "F 1s"]];
  times(48, (k) => {
    const cores = MIXES[k % MIXES.length].map((c) => coreIn(c)!);
    const parts = cores.map(() => pick(0.1, 1));
    const all = parts.reduce((a, b) => a + b, 0);
    const lines = cores.map((core, i) => {
      const [w, m] = [pick(1, 1.6), 0.3];
      const pair = pairOf(core);
      const x = steps(core.at - 40, core.at + core.split + 16, Math.round((56 + core.split) / 0.1) + 1);
      const [a, b] = core.strength.Al;
      const area = ((3e4 * parts[i]) / all) * (a + b) * ((HV - core.at) / 1000) ** 0.75;
      const high = area / areaOf(w, m) / (1 + (pair?.ratio ?? 0));
      const y = withLosses(Float64Array.from(x, (v) => 400 + high * (line(v, core.at + 0.5, w, m) + (pair ? pair.ratio * line(v, core.at + 0.5 + core.split, w, m) : 0))), 0.1);
      const seen = [...x.keys()].filter((j) => x[j] > core.at - 9);
      const trace = { name: nameOf(core), kind: "xps" as const, xUnit: "BE" as const, x: Float64Array.from(seen, (j) => x[j]), y: counted(seen.map((j) => y[j])), photo: { photon: HV, region: nameOf(core), count: 1 } };
      return { trace, core, range: stretchOf(trace, core), ground: "shirley" as const };
    });
    atomsOf(lines, { deeper: DEEPER }).forEach((a, i) => off.push(100 * (a.share.v - parts[i] / all)));
  });
  rows.push(errors("Composition", "48 simulated samples of three or four elements with 3 to 70% of each, and the same escape depths and cross sections as in the program", off, "at.%", 0.4, 2));

  /* elements in surveys */
  const OTHERS = "N Si Ti S F Al Fe Cu Zn Cl Na Ca Mg Au Ag Pt Ni Co Mn Cr Cd Se Te In Sn Pd Mo W Pb I Br Zr Ta Bi".split(" ");
  let [there, seen, extra] = [0, 0, 0];
  const SURVEYS = 80;
  times(SURVEYS, () => {
    const elements = new Set(["C", "O"]);
    const n = 3 + Math.floor(pick(0, 3));
    while (elements.size < n) elements.add(OTHERS[Math.floor(pick(0, OTHERS.length))]);
    const x = steps(0, 1200, 1201);
    const moved = pick(0, 1) < 0.5 ? 0 : pick(1, 5);
    const y = new Float64Array(x.length).fill(300);
    for (const e of elements) {
      const main = mainOf(e)!;
      const [shift, atoms] = [pick(0, 3), pick(0.4, 1)];
      const sum = (c: Core) => c.strength.Al[0] + c.strength.Al[1];
      for (const c of CORES.get(e)!) {
        const [a, b] = c.strength.Al;
        // so that every element shows about as clearly, whatever its cross section
        const high = (atoms * 6000 * ((HV - c.at) / 1000) ** 0.75) / sum(main) ** 0.6 / 2.4;
        const w = c.shell === main.shell ? 2.4 : 4;
        for (let i = 0; i < x.length; i++) y[i] += ((high * 2.4) / w) * (a * line(x[i], c.at + shift + moved, w, 0.3) + b * line(x[i], c.at + c.split + shift + moved, w, 0.3));
      }
    }
    const t = { x, y: counted(withLosses(y, 1)), photo: { photon: HV, mono: true, count: 1 } };
    const said = suggestInSurvey(t, surveyPeaks(t)).map((e) => e.element);
    there += elements.size;
    seen += [...elements].filter((e) => said.includes(e)).length;
    extra += said.filter((e) => !elements.has(e)).length;
  });
  rows.push(found("Elements in surveys", `${SURVEYS} simulated surveys with C, O and one to three of 34 other elements, half of the samples charged by 1 to 5 eV, without Auger lines`, there, seen, extra, 0.95, 25));

  /* constants */
  const tables = PRINTED.map(([name, al]) => { const [a, b] = coreIn(name)!.strength.Al; return percent(a + b, al); });
  rows.push(errors("Cross sections", "Those that Scofield printed in 1976 for 16 levels, for Al K\u03b1", tables, "%", 0.5, 1.5));
  const powers = Object.values(SOLIDS).map((s) => Math.log(freePath(1400, s) / freePath(400, s)) / Math.log(1400 / 400));
  const [least, most] = [Math.min(...powers), Math.max(...powers)];
  rows.push({ what: "Escape depth", cases: "The formula TPP-2M for 13 solids, from 400 to 1,400 eV", result: `It grows with the energy to the power of ${least.toFixed(2)} to ${most.toFixed(2)}, and ${DEEPER} is used`, limit: `within 0.07 of ${DEEPER}`, ok: powers.every((v) => Math.abs(v - DEEPER) < 0.07) });
  return rows;
}
