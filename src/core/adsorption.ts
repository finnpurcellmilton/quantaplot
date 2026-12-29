import type { Points } from "./process";
import type { Spectrum } from "./types";

/*
 * Gases that settle on the surface of a solid: how much of one it takes up, at what pressure, and what that says about its
 * surface and its pores. Pressures are relative to the saturation pressure, or in kPa where a gas has none. Amounts are in
 * cm\u00b3 of gas at 0 \u00b0C and 1 atm (STP) for each gram, thicknesses and pore sizes in nm, areas in m\u00b2/g and volumes in cm\u00b3/g.
 */

/** What a file says about an isotherm, and what the program of the instrument worked out from it. Everything is as far as the file says. */
export interface Sorption {
  /** The formula of a gas that is known here, "N2", or what the file calls it. */
  gas?: string;
  /** Of the bath, in K. */
  temperature?: number;
  /** Saturation pressure in kPa. */
  p0?: number;
  /** Of the sample, in g. */
  mass?: number;
  /** How the sample was dried, "300 \u00b0C, 12 h". */
  degas?: string;
  /** In m\u00b2/g and cm\u00b3/g, from the program of the instrument. */
  bet?: number;
  external?: number;
  micro?: number;
  volume?: number;
}

export const SORPTION_NUMBERS = ["temperature", "p0", "mass", "bet", "external", "micro", "volume"] as const;
export const SORPTION_TEXTS = ["gas", "degas"] as const;

export const isSorption = (kind: Spectrum["kind"]): boolean => kind === "iso";

/** The volume of 1 mol of gas at 0 \u00b0C and 1 atm in cm\u00b3. A cm\u00b3 of it is 1/22.414 mmol. */
export const STP = 22414;
export const MMOL = STP / 1000;
const AVOGADRO = 6.02214076e23;

export interface Gas {
  /** "nitrogen", as in a sentence. */
  name: string;
  formula: string;
  /** g/mol. */
  mass: number;
  /** The area that one molecule covers, in nm\u00b2, and where that holds. */
  area?: number;
  at?: string;
  /** Density of the liquid in g/cm\u00b3 at the temperature of the bath. */
  density?: number;
  /** The temperature in K at which its vapour has a pressure of 1 atm. */
  boils: number;
}

/** Gases by their formula. Areas are those of the report of IUPAC (2015) and of ISO 9277. */
export const GASES: Record<string, Gas> = {
  N2: { name: "nitrogen", formula: "N_{2}", mass: 28.0134, area: 0.162, at: "77 K", density: 0.808, boils: 77.4 },
  Ar: { name: "argon", formula: "Ar", mass: 39.948, area: 0.142, at: "87 K", density: 1.396, boils: 87.3 },
  Kr: { name: "krypton", formula: "Kr", mass: 83.798, area: 0.202, at: "77 K", boils: 119.9 },
  CO2: { name: "carbon dioxide", formula: "CO_{2}", mass: 44.0095, boils: 194.7 },
  CH4: { name: "methane", formula: "CH_{4}", mass: 16.0425, boils: 111.7 },
  H2: { name: "hydrogen", formula: "H_{2}", mass: 2.01588, boils: 20.3 },
  H2O: { name: "water", formula: "H_{2}O", mass: 18.0153, boils: 373.1 },
  O2: { name: "oxygen", formula: "O_{2}", mass: 31.998, boils: 90.2 },
  CO: { name: "carbon monoxide", formula: "CO", mass: 28.0101, boils: 81.6 },
  NH3: { name: "ammonia", formula: "NH_{3}", mass: 17.0305, boils: 239.8 },
  SO2: { name: "sulfur dioxide", formula: "SO_{2}", mass: 64.064, boils: 263.1 },
  N2O: { name: "nitrous oxide", formula: "N_{2}O", mass: 44.0128, boils: 184.7 },
  Xe: { name: "xenon", formula: "Xe", mass: 131.293, boils: 165.0 },
  He: { name: "helium", formula: "He", mass: 4.0026, boils: 4.2 },
  C2H2: { name: "acetylene", formula: "C_{2}H_{2}", mass: 26.0373, boils: 189.4 },
  C2H4: { name: "ethylene", formula: "C_{2}H_{4}", mass: 28.0532, boils: 169.4 },
  C2H6: { name: "ethane", formula: "C_{2}H_{6}", mass: 30.069, boils: 184.6 },
  C3H6: { name: "propylene", formula: "C_{3}H_{6}", mass: 42.0797, boils: 225.5 },
  C3H8: { name: "propane", formula: "C_{3}H_{8}", mass: 44.0956, boils: 231.0 },
  C4H10: { name: "butane", formula: "C_{4}H_{10}", mass: 58.1222, boils: 272.7 },
  C6H6: { name: "benzene", formula: "C_{6}H_{6}", mass: 78.1118, boils: 353.2 },
  SF6: { name: "sulfur hexafluoride", formula: "SF_{6}", mass: 146.055, boils: 209.3 },
};
const OTHER_NAMES: [RegExp, string][] = [[/^ethene/i, "C2H4"], [/^(propene)/i, "C3H6"], [/^ethyne/i, "C2H2"], [/^(sulphur dioxide)/i, "SO2"], [/^n-?butane/i, "C4H10"], [/^(vapou?r|steam)/i, "H2O"], [/^stickstoff/i, "N2"]];

/** The gas that these words name, "Nitrogen @ 77.35 K", "N\u2082" or "CO2 273": its formula here, or the words themselves. */
export function gasFrom(words: string): string {
  const s = words.trim().replace(/[\u2080-\u2089]/g, (c) => String(c.charCodeAt(0) - 0x2080));
  if (!s) return "";
  const named = Object.entries(GASES).find(([, g]) => new RegExp(`^${g.name.replace(" ", "[\\s_-]?")}`, "i").test(s)) ?? null;
  // hydrogen sulfide isn't hydrogen
  if (named && !/^(hydrogen|carbon|nitrogen)[\s_-]?(sul|di|mon|chl|flu)/i.test(s.replace(/^carbon[\s_-]?(di|mon)oxide/i, ""))) return named[0];
  const other = OTHER_NAMES.find(([r]) => r.test(s));
  if (other) return other[1];
  const formula = /^([A-Z][A-Za-z0-9]*?)(?=$|[\s@,_(/-]|\d{2,3}\s?K?$)/.exec(s)?.[1];
  const known = formula && Object.keys(GASES).find((k) => k.toLowerCase() === formula.toLowerCase());
  return known || (s.includes("/") ? "" : s);
}

/** What a gas is called in a sentence, and its formula for a figure. */
export const gasName = (gas: string | undefined): string => (gas ? (Object.hasOwn(GASES, gas) ? GASES[gas].name : gas) : "[gas]");
export const gasFormula = (gas: string | undefined): string => (gas ? (Object.hasOwn(GASES, gas) ? GASES[gas].formula : gas) : "[gas]");

/** Nitrogen at the temperature at which it boils, for which the thickness of its layer and the Kelvin equation are known here. */
export const isUsual = (s: Sorption | undefined): boolean => s?.gas === "N2" && (s.temperature === undefined || (s.temperature > 75 && s.temperature < 80));

/** Can this gas turn into a liquid at the temperature of the bath, at not much more than 1 atm? Its pressure is then given relative to that at which it does. */
export const condenses = (s: Sorption | undefined): boolean | undefined => (s?.gas && Object.hasOwn(GASES, s.gas) && s.temperature ? s.temperature < GASES[s.gas].boils + 4 : undefined);

/** What a cm\u00b3 of this gas, as a gas, takes up as a liquid, in cm\u00b3. */
export const asLiquid = (g: Gas): number | undefined => (g.density ? g.mass / g.density / STP : undefined);

/** Units for an amount of gas for each gram of the solid. */
export const AMOUNTS = ["cm3/g", "mmol/g", "mg/g"] as const;
export type Amount = (typeof AMOUNTS)[number];

/** What a cm\u00b3(STP) is in this unit. A mass needs a gas that is known here. */
export const amountOf = (as: Amount, gas: string | undefined): number | undefined => (as === "cm3/g" ? 1 : as === "mmol/g" ? 1 / MMOL : gas && Object.hasOwn(GASES, gas) ? GASES[gas].mass / MMOL : undefined);

/** An isotherm in another unit. It stays as it is where the file had no mass of the sample, or the mass of the gas isn\u2019t known. */
export function inAmounts(t: Pick<Spectrum, "y" | "yUnit" | "gas" | "errors">, as: Amount): Pick<Spectrum, "y" | "yUnit" | "errors"> {
  const by = t.yUnit === "cm3/g" ? amountOf(as, t.gas?.gas) : undefined;
  return by === undefined || by === 1 ? { y: t.y, yUnit: t.yUnit } : { y: t.y.map((v) => v * by), yUnit: as, ...(t.errors && { errors: t.errors.map((v) => v * by) }) };
}

/* ---------- least squares ---------- */

export interface Line {
  slope: number;
  intercept: number;
  /** Standard errors, and how they go together. */
  slopeError: number;
  interceptError: number;
  covariance: number;
  r2: number;
  /** How far the readings are from it, as a standard deviation. */
  scatter: number;
  count: number;
}

export function lineThrough(x: number[], y: number[]): Line | null {
  const n = x.length;
  if (n < 2) return null;
  const [mx, my] = [x, y].map((v) => v.reduce((a, b) => a + b, 0) / n);
  let [xx, xy, yy] = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    xx += (x[i] - mx) ** 2;
    xy += (x[i] - mx) * (y[i] - my);
    yy += (y[i] - my) ** 2;
  }
  if (!(xx > 0)) return null;
  const slope = xy / xx;
  const intercept = my - slope * mx;
  const rest = Math.max(0, yy - slope * xy);
  const s2 = n > 2 ? rest / (n - 2) : NaN;
  return { slope, intercept, slopeError: Math.sqrt(s2 / xx), interceptError: Math.sqrt(s2 * (1 / n + mx ** 2 / xx)), covariance: (-mx * s2) / xx, r2: yy > 0 ? 1 - rest / yy : 1, scatter: Math.sqrt(s2), count: n };
}

/* ---------- surface area after Brunauer, Emmett and Teller ---------- */

/** Each reading that can be used, in the order of rising pressure. */
function readings({ x, y }: Points, least = 0): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i < x.length; i++) if (x[i] > least && x[i] < 1 && y[i] > 0) out.push({ x: x[i], y: y[i] });
  return out;
}

export interface Bet {
  /** The gas that covers the surface with one layer, in cm\u00b3/g, and the constant C. */
  monolayer: number;
  c: number;
  /** m\u00b2/g, and its standard error from the fit. */
  area: number;
  error: number;
  /** The first and the last reading of the fit. */
  from: number;
  to: number;
  line: Line;
  /** The pressure at which the isotherm reaches one layer, and the one that the equation gives. */
  filled: number;
  expected: number;
  /** Is the monolayer reached within the range, and does n(1 \u2212 p/p\u2080) only rise there? */
  within: boolean;
  rising: boolean;
  /** Where n(1 \u2212 p/p\u2080) is highest, up to a relative pressure of 0.5. */
  highest: number;
}

/** The BET equation is for the first layers, so nobody fits it further. */
const FURTHEST = 0.3;
const LOWEST_SHARE = 1 / 6;
const FEWEST = 5;

/** The area in m\u00b2 that a cm\u00b3 of gas covers with one layer, for the area of a molecule in nm\u00b2. */
export const covers = (molecule: number): number => (AVOGADRO * molecule * 1e-18) / STP;

/** Where the isotherm reaches this amount. */
function reached(all: { x: number; y: number }[], amount: number): number {
  const i = all.findIndex((q) => q.y >= amount);
  if (i < 0) return NaN;
  if (i === 0) return all[0].x;
  const [a, b] = [all[i - 1], all[i]];
  return a.x + ((b.x - a.x) * (amount - a.y)) / (b.y - a.y);
}

/** The BET fit from one relative pressure to another. Null where there are fewer than two readings or no monolayer comes out. */
export function betIn(p: Points, [from, to]: [number, number], molecule: number): Bet | null {
  const all = readings(p);
  const used = all.filter((q) => q.x >= from * 0.99999 && q.x <= to * 1.00001);
  const line = lineThrough(used.map((q) => q.x), used.map((q) => q.x / (q.y * (1 - q.x))));
  if (!line) return null;
  const sum = line.slope + line.intercept;
  if (!(sum > 0) || !(line.slope > 0)) return null;
  const monolayer = 1 / sum;
  const c = 1 + line.slope / line.intercept;
  const r = used.map((q) => q.y * (1 - q.x));
  const filled = reached(all, monolayer);
  let best = 0;
  let highest = NaN;
  for (const q of all) if (q.x <= 0.5 && q.y * (1 - q.x) > best) [best, highest] = [q.y * (1 - q.x), q.x];
  return {
    monolayer, c, line, filled, highest,
    area: monolayer * covers(molecule),
    error: monolayer ** 2 * covers(molecule) * Math.sqrt(Math.max(0, line.slopeError ** 2 + line.interceptError ** 2 + 2 * line.covariance)),
    from: used[0].x,
    to: used[used.length - 1].x,
    expected: c > 0 ? 1 / (Math.sqrt(c) + 1) : NaN,
    within: filled >= used[0].x * 0.99999 && filled <= used[used.length - 1].x * 1.00001,
    // a reading may scatter by a little
    rising: r.every((v, i) => i === 0 || v > r[i - 1] * 0.9995),
  };
}

/**
 * The range that suits a BET fit, by the rules of Rouquerol: it ends where n(1 \u2212 p/p\u2080) is highest, but not above 0.30. It begins
 * at a sixth of that, which is 0.05 for a range up to 0.30, or lower where the monolayer is full before, as in narrow pores.
 */
export function betRange(p: Points, molecule: number): [number, number] | null {
  const all = readings(p);
  const low = all.filter((q) => q.x <= FURTHEST * 1.01);
  if (low.length < 3) return null;
  let top = 0;
  low.forEach((q, i) => q.y * (1 - q.x) > low[top].y * (1 - low[top].x) && (top = i));
  for (; top >= 2; top--) {
    let from = low.findIndex((q) => q.x >= low[top].x * LOWEST_SHARE * 0.97);
    from = Math.min(from, Math.max(0, top - FEWEST + 1));
    for (; from >= 0; from--) {
      const fit = betIn(p, [low[from].x, low[top].x], molecule);
      // the monolayer has to be reached after the first reading of the fit
      if (fit && fit.c > 0 && fit.filled >= low[from].x) return [low[from].x, low[top].x];
    }
  }
  return null;
}

/* ---------- pore volume ---------- */

/** The gas taken up at the last reading up to this relative pressure, for the volume of all pores after Gurvich. */
export function takenUpAt(p: Points, at: number): { x: number; y: number } | null {
  const all = readings(p);
  const below = all.filter((q) => q.x <= at * 1.0025);
  return below.length ? below[below.length - 1] : null;
}

/* ---------- thickness of the layer ---------- */

export type Curve = "harkins" | "halsey" | "black" | "kruk";

export interface Thickness {
  name: string;
  /** With `_{}` and `^{}`, in nm. */
  equation: string;
  at(x: number): number;
}

/** How thick the layer of nitrogen at 77 K is on a flat surface, in nm. */
export const THICKNESS: Record<Curve, Thickness> = {
  harkins: { name: "Harkins and Jura", equation: "t = 0.1 [13.99/(0.034 \u2212 log(p/p_{0}))]^{(1/2)}", at: (x) => 0.1 * Math.sqrt(13.99 / (0.034 - Math.log10(x))) },
  halsey: { name: "Halsey", equation: "t = 0.354 [\u22125/ln(p/p_{0})]^{(1/3)}", at: (x) => 0.354 * Math.cbrt(-5 / Math.log(x)) },
  black: { name: "Magee, for carbon black", equation: "t = 0.088 (p/p_{0})^{2} + 0.645 (p/p_{0}) + 0.298", at: (x) => 0.088 * x * x + 0.645 * x + 0.298 },
  kruk: { name: "Kruk, Jaroniec and Sayari", equation: "t = 0.1 [60.65/(0.03071 \u2212 log(p/p_{0}))]^{0.3968}", at: (x) => 0.1 * (60.65 / (0.03071 - Math.log10(x))) ** 0.3968 },
};

export interface TPlot {
  x: Float64Array;
  y: Float64Array;
  /** The first and last thickness of the fit, in nm, and the relative pressures there. */
  from: number;
  to: number;
  at: [number, number];
  line: Line;
  /** Outside of the micropores, in m\u00b2/g, and the volume of the micropores in cm\u00b3/g. */
  external: number;
  externalError: number;
  micro: number;
  microError: number;
}

/**
 * The thicknesses over which a t-plot is fitted, in nm. Micropores are full there, and wider pores still empty. Most take
 * 0.35 to 0.50 nm with the equation of Harkins and Jura, which is p/p\u2080 from 0.08 to 0.30. Those of Halsey and of Kruk give
 * thicker layers at the same pressures. The one for carbon black was made for p/p\u2080 from 0.2 to 0.5.
 */
export const USUAL: Record<Curve, [number, number]> = { harkins: [0.35, 0.5], halsey: [0.44, 0.57], black: [0.43, 0.645], kruk: [0.48, 0.64] };

/** The amount against the thickness that the layer would have on a flat surface, with a line through what is between two of them. */
export function tPlot(p: Points, by: Curve, [from, to]: [number, number] = USUAL[by]): TPlot | null {
  const all = readings(p).filter((q) => q.x < 0.98);
  const [x, y] = [Float64Array.from(all, (q) => THICKNESS[by].at(q.x)), Float64Array.from(all, (q) => q.y)];
  const at = Array.from(x.keys()).filter((i) => x[i] >= from * 0.99999 && x[i] <= to * 1.00001);
  const line = at.length > 1 ? lineThrough(at.map((i) => x[i]), at.map((i) => y[i])) : null;
  if (!line) return null;
  const liquid = asLiquid(GASES.N2)!;
  // 1 cm\u00b3 in a layer of 1 nm covers 1000 m\u00b2
  return { x, y, line, from: x[at[0]], to: x[at[at.length - 1]], at: [all[at[0]].x, all[at[at.length - 1]].x], external: 1000 * liquid * line.slope, externalError: 1000 * liquid * line.slopeError, micro: liquid * line.intercept, microError: liquid * line.interceptError };
}

/* ---------- pore sizes after Barrett, Joyner and Halenda ---------- */

/** 2\u03b3V/(RT) of nitrogen at 77 K in nm, the number in the Kelvin equation. */
export const KELVIN = 0.953;

export interface Pore {
  /** Mean diameter of the pores that open in this step, in nm, and the diameters at its ends. */
  width: number;
  from: number;
  to: number;
  /** cm\u00b3/g and m\u00b2/g. */
  volume: number;
  area: number;
  /** dV/dlog D and dV/dD. */
  byLog: number;
  byWidth: number;
}

export interface Pores {
  /** From the widest to the narrowest. */
  pores: Pore[];
  volume: number;
  area: number;
  /** Where dV/dlog D is highest. */
  mode: number;
}

/** Narrower pores than this fill before the liquid in them could be called one. Wider ones fill too close to saturation. */
const [NARROWEST, WIDEST] = [1.7, 300];
/** Radius of the liquid core that empties at this pressure. */
const core = (x: number): number => -KELVIN / Math.log(x);

/**
 * Pores empty from the widest to the narrowest as the pressure falls. In each step, some gas comes from the cores of pores that
 * empty and some from the layer on the walls of those that are empty already, which gets thinner. The pores are open
 * cylinders. The other branch is taken the same way, from the highest pressure down.
 */
export function bjh(p: Points, by: Curve): Pores | null {
  const all = readings(p).filter((q) => q.x < 0.9975).reverse();
  if (all.length < 4) return null;
  const liquid = asLiquid(GASES.N2)!;
  const t = THICKNESS[by].at;
  /** Pores that are open: the radius of what is empty in them, their length in cm\u00b3/nm\u00b2 for each gram, and the radii at the ends of their step. */
  const open: { r: number; length: number; ends: [number, number] }[] = [];
  let [volume, area, last] = [0, 0, all[0].x];
  for (let i = 0; i + 1 < all.length; i++) {
    const [a, b] = [all[i], all[i + 1]];
    if (!(b.x < a.x)) continue;
    const narrow = 2 * (core(b.x) + t(b.x));
    if (narrow > WIDEST) continue;
    if (narrow < NARROWEST) break;
    last = b.x;
    let thinner = t(a.x) - t(b.x);
    const lost = (a.y - b.y) * liquid;
    const fromWalls = open.reduce((s, q) => s + q.length * Math.PI * ((q.r + thinner) ** 2 - q.r ** 2), 0);
    if (lost <= fromWalls) {
      // only the layers got thinner, and by no more than what was lost
      const walls = open.reduce((s, q) => s + q.length * 2 * Math.PI * q.r, 0);
      thinner = walls > 0 ? Math.max(0, lost / walls) : 0;
      for (const q of open) {
        q.r += thinner;
        q.ends = [q.ends[0] + thinner, q.ends[1] + thinner];
      }
      continue;
    }
    const [r1, r2] = [core(a.x), core(b.x)];
    const mean = ((r1 + r2) * r1 * r2) / (r1 ** 2 + r2 ** 2);
    // the new pores empty at the pressure of their core, and their walls lose some until the end of the step
    const rest = t(Math.exp(-KELVIN / mean)) - t(b.x);
    const length = (lost - fromWalls) / (Math.PI * (mean + rest) ** 2);
    for (const q of open) {
      q.r += thinner;
      q.ends = [q.ends[0] + thinner, q.ends[1] + thinner];
    }
    open.push({ r: mean + rest, length, ends: [r1 + thinner, r2] });
  }
  // what is left on the walls at the end belongs to the width of all pores
  const layer = t(last);
  const pores = open.flatMap(({ r, length, ends }): Pore[] => {
    const [width, from, to] = [2 * (r + layer), 2 * (ends[1] + layer), 2 * (ends[0] + layer)];
    const v = Math.PI * length * (width / 2) ** 2;
    const s = 1000 * Math.PI * length * width;
    if (!(to > from)) return [];
    volume += v;
    area += s;
    return [{ width, from, to, volume: v, area: s, byLog: v / Math.log10(to / from), byWidth: v / (to - from) }];
  });
  if (pores.length < 3) return null;
  return { pores, volume, area, mode: pores.reduce((m, q) => (q.byLog > m.byLog ? q : m)).width };
}
