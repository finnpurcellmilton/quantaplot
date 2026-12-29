import { absorbance } from "./infrared";
import { scaledTitle } from "./labels";
import { toUnit, valueAt, type Points } from "./process";
import { CITE } from "./sources";
import type { Spectrum } from "./types";
import { figure, type Report } from "./working";
import { emitted } from "./yield";

/* Förster's energy transfer, from the emission of the donor and the absorption of the acceptor. */

type Trace = Pick<Spectrum, "name" | "x" | "y" | "xUnit" | "yUnit" | "yTitle" | "kind">;

/**
 * R₀ in nm for J in M⁻¹ cm⁻¹ nm⁴. It is [9 ln 10 / (128 π⁵ N_A)]^(1/6) with the units turned into nm, and the
 * value in the IUPAC glossary (Braslavsky 2007).
 */
export const FORSTER = 0.02108;

export interface TransferInput {
  /** Emission of the donor on its own. */
  donor: Trace;
  /** Absorption of the acceptor on its own. */
  acceptor: Trace;
  /** An absorption coefficient in M⁻¹ cm⁻¹ and the wavelength it is for. */
  epsilon?: { value: number; at: number };
  /** Or the concentration of the acceptor solution in M, and its path length in cm. */
  solution?: { concentration: number; path: number };
  /** Quantum yield of the donor without acceptor, from 0 to 1. */
  phi: number;
  n: number;
  /** The orientation factor. */
  kappa: number;
  range?: [number, number];
  /** Acceptors around each donor, all at the same distance. */
  acceptors?: number;
  /** The share of the energy that was seen to go over, from 0 to 1, and the lifetimes that gave it. */
  efficiency?: number;
  lifetimes?: { with: number; without: number };
  /** A distance in nm for which to say how much would go over. */
  distance?: number;
}

export interface Transfer {
  /** Overlap integral in M⁻¹ cm⁻¹ nm⁴. */
  j: number;
  r0: number;
  /** ∫F dλ and ∫F ε λ⁴ dλ. */
  light: number;
  overlap: number;
  /** The absorption coefficient for one unit of absorbance. */
  scale: number;
  range: [number, number];
  /** Donor emission, and the absorption coefficient and the overlap at the same wavelengths. */
  x: Float64Array;
  emission: Float64Array;
  epsilon: Float64Array;
  product: Float64Array;
  /** The share of the donor's light where the acceptor wasn't measured, below and above its range. */
  missing: [number, number];
}

/** The absorbance of a trace against nm. */
export const absorbing = (t: Trace): Points => toUnit(t.kind === "transmittance" || t.kind === "reflectance" ? { ...t, y: absorbance(t), kind: "absorption" } : t, "nm");
const emitting = (t: Trace): Points => toUnit(t, "nm");
const area = (x: Float64Array, y: Float64Array) => x.reduce((sum, v, i) => (i ? sum + ((y[i] + y[i - 1]) / 2) * (v - x[i - 1]) : 0), 0);

/** E = N R₀⁶ / (N R₀⁶ + r⁶), for N acceptors at the same distance. */
export const efficiencyAt = (r: number, r0: number, acceptors = 1): number => 1 / (1 + (r / r0) ** 6 / acceptors);
export const distanceFor = (e: number, r0: number, acceptors = 1): number => r0 * ((acceptors * (1 - e)) / e) ** (1 / 6);

/** Where the acceptor absorbs most, to suggest a wavelength for its absorption coefficient. */
export function strongest(acceptor: Trace): { at: number; a: number } {
  const p = absorbing(acceptor);
  let best = 0;
  // the band of lowest energy is the one that is quoted, but the largest value is what can be found without asking
  for (let i = 0; i < p.x.length; i++) if (!(p.y[i] <= p.y[best])) best = i;
  return { at: p.x[best], a: p.y[best] };
}

export function transfer(o: TransferInput): Transfer | string {
  const [f, a] = [emitting(o.donor), absorbing(o.acceptor)];
  const lo = Math.max(f.x[0], o.range?.[0] ?? -Infinity);
  const hi = Math.min(f.x[f.x.length - 1], o.range?.[1] ?? Infinity);
  if (!(hi > lo)) return "The donor has no emission in this range.";
  let scale: number;
  // the shape of such a spectrum is right, but its height isn't that of a solution
  const scaled = o.epsilon ? undefined : scaledTitle(o.acceptor);
  if (scaled) return `Still needed: the absorption coefficient of the acceptor. Its concentration can\u2019t give it, because ${o.acceptor.name} gives \u201c${scaled}\u201d and not an absorbance.`;
  if (o.epsilon) {
    const at = valueAt(a, o.epsilon.at);
    if (!(o.epsilon.value > 0)) return "Still needed: the absorption coefficient of the acceptor, or its concentration.";
    if (!(at > 0)) return `${o.acceptor.name} has no absorbance at ${figure(o.epsilon.at)} nm. Give the coefficient for another wavelength.`;
    scale = o.epsilon.value / at;
  } else if (o.solution && o.solution.concentration > 0 && o.solution.path > 0) scale = 1 / (o.solution.concentration * o.solution.path);
  else return "Still needed: the absorption coefficient of the acceptor, or its concentration.";
  if (!(o.phi > 0 && o.phi <= 1)) return "Still needed: the quantum yield of the donor without acceptor, above 0% and up to 100%.";
  if (!(o.n > 0)) return "Still needed: the refractive index of what lies between the two.";
  if (!(o.kappa > 0 && o.kappa <= 4)) return "The orientation factor lies between 0 and 4.";
  // both sets of wavelengths, so that nothing is lost between the readings of the coarser one
  const x = Float64Array.from([...new Set([lo, ...f.x, ...a.x, hi].filter((v) => v >= lo && v <= hi))].sort((p, q) => p - q));
  const emission = x.map((v) => valueAt(f, v));
  const epsilon = x.map((v) => {
    const e = valueAt(a, v);
    return Number.isFinite(e) ? e * scale : 0;
  });
  const product = x.map((v, i) => emission[i] * epsilon[i] * v ** 4);
  const [light, overlap] = [area(x, emission), area(x, product)];
  if (!(light > 0)) return "The emission of the donor adds up to nothing. Subtract its background.";
  if (!(overlap > 0)) return "The two spectra don't overlap, so no energy can go over this way.";
  const j = overlap / light;
  const r0 = FORSTER * ((o.kappa * o.phi * j) / o.n ** 4) ** (1 / 6);
  const beyond = (from: number, to: number) => (to > from ? Math.max(0, emitted({ ...f, xUnit: "nm", kind: "emission" }, [from, to], false).area / light) : 0);
  return { j, r0, light, overlap, scale, range: [lo, hi], x, emission, epsilon, product, missing: [beyond(lo, Math.min(hi, a.x[0])), beyond(Math.max(lo, a.x[a.x.length - 1]), hi)] };
}

const p6 = (v: number) => Number(v.toPrecision(6));
const p5 = (v: number) => Number(v.toPrecision(5));

/** `solvent` names what the refractive index is for. */
export function transferReport(o: TransferInput, t: Transfer, solvent = ""): Report {
  const [r0, count] = [t.r0, o.acceptors && o.acceptors > 0 ? o.acceptors : 1];
  const out: Report = {
    results: [
      { name: "F\u00f6rster distance R_{0}", value: `${r0.toFixed(2)} nm`, note: "half of the energy goes over at this distance" },
      { name: "Overlap J", value: `${figure(t.j, 3)} M^{\u22121} cm^{\u22121} nm^{4}`, note: `${figure(t.j * 1e-28, 3)} M^{\u22121} cm^{3}` },
    ],
    steps: [], cautions: [], sources: [CITE.photochemistry], written: { result: "", method: [] },
  };
  const a = absorbing(o.acceptor);
  if (o.epsilon) {
    const at = p5(valueAt(a, o.epsilon.at));
    out.steps.push(`Absorption coefficient of the acceptor: ${figure(o.epsilon.value)} M^{\u22121} cm^{\u22121} at ${figure(o.epsilon.at)} nm, where its absorbance is ${figure(at, 5)}. Each unit of absorbance therefore stands for ${figure(o.epsilon.value)} / ${figure(at, 5)} = ${figure(o.epsilon.value / at)} M^{\u22121} cm^{\u22121}.`);
  } else {
    const { concentration: c, path: l } = o.solution!;
    out.steps.push(`Absorption coefficient of the acceptor: \u03b5 = A/(cl), so each unit of absorbance stands for 1 / (${figure(c)} M \u00d7 ${figure(l)} cm) = ${figure(1 / (Number(c.toPrecision(4)) * Number(l.toPrecision(4))))} M^{\u22121} cm^{\u22121}.`);
  }
  const [over, light] = [p6(t.overlap), p6(t.light)];
  const j = p5(over / light);
  out.steps.push(
    `Overlap: J = \u222bF(\u03bb)\u03b5(\u03bb)\u03bb^{4}d\u03bb / \u222bF(\u03bb)d\u03bb, where F is the emission of the donor in photons per nm, from ${figure(t.range[0])} to ${figure(t.range[1])} nm. It is divided by the second integral so that the height of the emission doesn\u2019t matter.`,
    `J = ${figure(over, 6)} / ${figure(light, 6)} = ${figure(over / light)} M^{\u22121} cm^{\u22121} nm^{4}.`,
  );
  const inner = p5((Number(o.kappa.toPrecision(4)) * Number(o.phi.toPrecision(4)) * j) / Number(o.n.toPrecision(5)) ** 4);
  const third = Math.abs(o.kappa - 2 / 3) < 0.001;
  out.steps.push(
    `R_{0} = ${FORSTER} \u00d7 (\u03ba^{2}\u03a6J/n^{4})^{(1/6)} nm, with \u03ba^{2} = ${third ? "2/3" : figure(o.kappa)} for how the two are turned to one another, the donor's quantum yield \u03a6 = ${figure(o.phi)} and the refractive index n = ${figure(o.n, 5)}${solvent ? ` of ${solvent}` : ""}.`,
    `\u03ba^{2}\u03a6J/n^{4} = ${figure(o.kappa)} \u00d7 ${figure(o.phi)} \u00d7 ${figure(j, 5)} / ${figure(o.n, 5)}^{4} = ${figure(inner)}, so R_{0} = ${FORSTER} \u00d7 (${figure(inner, 5)})^{(1/6)} = ${(FORSTER * inner ** (1 / 6)).toFixed(2)} nm.`,
    `${third ? "\u03ba^{2} = 2/3 holds when both turn freely, and faster than the energy goes over. " : ""}The sixth root is forgiving: 10% more in \u03a6, \u03b5 or \u03ba^{2} makes R_{0} only 1.6% longer.`,
  );

  const e = o.lifetimes ? 1 - o.lifetimes.with / o.lifetimes.without : o.efficiency;
  const r2 = Number(r0.toPrecision(4));
  let found = "";
  if (e !== undefined && e > 0 && e < 1) {
    const r = distanceFor(e, r0, count);
    out.results.push({ name: "Distance", value: `${r.toFixed(2)} nm`, note: `for ${figure(100 * e, 3)}% transfer` });
    if (o.lifetimes) out.steps.push(`Share of the energy that goes over: E = 1 \u2212 \u03c4_{DA}/\u03c4_{D} = 1 \u2212 ${figure(o.lifetimes.with)} / ${figure(o.lifetimes.without)} = ${figure(1 - o.lifetimes.with / o.lifetimes.without)}.`);
    const e4 = Number(e.toPrecision(4));
    const ratio = Number((((1 - e4) / e4) * count).toPrecision(5));
    out.steps.push(`Distance: r = R_{0} [${count === 1 ? "" : "N"}(1 \u2212 E)/E]^{(1/6)}. Here ${count === 1 ? "" : `${figure(count)} \u00d7 `}(1 \u2212 ${figure(e4)}) / ${figure(e4)} = ${figure(ratio, 5)}, so r = ${figure(r2)} \u00d7 ${figure(ratio, 5)}^{(1/6)} = ${figure(r2 * ratio ** (1 / 6), 3)} nm${count === 1 ? "" : `, for N = ${figure(count)} acceptors that are all as far away`}. It is measured from centre to centre.`);
    if (e < 0.05 || e > 0.95) out.cautions.push(`With ${figure(100 * e, 3)}% going over, a small error in the measurement changes the distance a lot. Distances from about 0.6 to 1.6 times R_{0} can be measured well.`);
    found = ` A transfer efficiency of ${figure(100 * e, 3)}% puts them ${r.toFixed(1)} nm apart.`;
  } else if (o.lifetimes) out.cautions.push("The donor's lifetime with the acceptor has to be the shorter of the two, or no energy goes over.");
  else if (o.efficiency !== undefined) out.cautions.push("The share that goes over has to lie between 0% and 100%, or there is no distance to find.");
  if (o.distance && o.distance > 0) {
    const share = efficiencyAt(o.distance, r0, count);
    out.results.push({ name: `At ${figure(o.distance)} nm`, value: `${figure(100 * share, 3)}% goes over` });
    out.steps.push(`At r = ${figure(o.distance)} nm: E = 1 / (1 + (r/R_{0})^{6}${count === 1 ? "" : "/N"}) = 1 / (1 + (${figure(o.distance)} / ${figure(r2)})^{6}${count === 1 ? "" : ` / ${figure(count)}`}) = ${figure(efficiencyAt(Number(o.distance.toPrecision(4)), r2, count), 3)}.`);
  }

  const [blue, red] = t.missing;
  if (blue > 0.01) out.cautions.push(`${(100 * blue).toFixed(0)}% of the donor's light lies at shorter wavelengths than the acceptor was measured at. It was left out of the overlap, so J is too small.`);
  const end = a.y[a.y.length - 1] / strongest(o.acceptor).a;
  if (red > 0.01 && end > 0.02) out.cautions.push(`${(100 * red).toFixed(0)}% of the donor's light lies at longer wavelengths than the acceptor was measured at, and the acceptor still absorbs there. Measure it further.`);
  const { cut } = emitted({ ...emitting(o.donor), xUnit: "nm", kind: "emission" }, t.range, false);
  if (cut > 0.05) out.cautions.push(`At one end of the range, the donor still emits ${(100 * cut).toFixed(0)}% of its highest value. Either part of its band is missing or it has a background, which counts towards J.`);
  const tail = t.epsilon.filter((_, i) => t.x[i] > t.range[1] - 0.05 * (t.range[1] - t.range[0]));
  const low = tail.length ? tail.reduce((s, v) => s + v, 0) / tail.length : 0;
  if (low < -0.02 * strongest(o.acceptor).a * t.scale) out.cautions.push("The acceptor's absorbance is below zero where it should be flat, which takes from J. Correct its baseline first.");
  if (Math.min(...[o.efficiency, e].filter((v) => v !== undefined), 1) > 0 && r0 < 1) out.cautions.push("R_{0} is below 1 nm. At such distances the two touch, and energy goes over in other ways as well.");

  const names = `${o.donor.name} to ${o.acceptor.name}`;
  out.written = {
    result: `Energy transfer from ${names}: ~{J} = ${figure(t.j, 3)} M^{\u22121} cm^{\u22121} nm^{4} and ~{R}_{0} = ${r0.toFixed(1)} nm.${found}`,
    method: [{ text: `F\u00f6rster distances were calculated from the spectral overlap of the donor emission with the molar absorption coefficient of the acceptor, with ~{\u03ba}^{2} = ${third ? "2/3" : figure(o.kappa)}, a refractive index of ${figure(o.n, 5)}${solvent ? ` (${solvent})` : ""} and a donor quantum yield of ${figure(100 * o.phi, 3)}%.`, cites: [CITE.photochemistry] }],
  };
  return out;
}
