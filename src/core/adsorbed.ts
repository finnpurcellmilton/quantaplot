import { amountOf, betIn, betRange, bjh, GASES, gasName, isUsual, KELVIN, STP, takenUpAt, THICKNESS, tPlot, USUAL, asLiquid, type Amount, type Bet, type Curve, type Pores, type TPlot } from "./adsorption";
import type { Points } from "./process";
import { plusMinus } from "./sizes";
import { CITE, type Source } from "./sources";
import { curveName } from "./sweeps";
import type { Trace } from "./trace";
import { figure, full, type Report } from "./working";

/* What the tools for gas adsorption answer: surface areas, micropores, pore sizes and uptakes, with the working behind them. */

type Isotherm = Pick<Trace, "name" | "x" | "y" | "xUnit" | "yUnit" | "gas" | "recorded" | "down">;

/** What a file may lack, as the user typed it. */
export interface Given {
  /** Of the sample, in g. */
  mass?: number;
  /** Saturation pressure in kPa. */
  p0?: number;
  /** The area that a molecule covers, in nm\u00b2. */
  molecule?: number;
}

const ATM = 101.325;
/** The relative pressure in the text for Word. */
export const RELATIVE = "~{p}/~{p}_{0}";
const share = (v: number): string => (v < 0.001 ? figure(v, 2) : full(v, v < 0.01 ? 2 : 3));
/** A value with its error, to the digit that the error allows. */
export const signed = (v: number, error: number): string => (Number.isFinite(error) && error > 1e-6 * Math.abs(v) ? plusMinus(v, error).replace(/^-/, "\u2212") : figure(v));
/** What the \u00b1 in a sentence is, for the methods. */
const errors = (sentence: string) => (sentence.includes("\u00b1") ? [{ text: "Uncertainties (\u00b1) are standard errors of the fit and do not include the choice of its range." }] : []);
const empty = (): Report => ({ results: [], steps: [], cautions: [], sources: [], written: { result: "", method: [] } });
const kelvin = (v: number): string => `${Math.round(v)} K`;
const percent = (a: number, b: number): string => `${Math.abs(100 * (a / b - 1)).toFixed(0)}% ${a > b ? "more" : "less"}`;

/** Amounts in cm\u00b3(STP) for each gram, against the relative pressure. Text says what is missing. */
export function relativeOf(t: Isotherm, given: Given = {}): Points | string {
  if (t.yUnit === "cm3" && !(given.mass! > 0)) return "The file doesn\u2019t say how much sample there was. Type its mass above.";
  const y = t.yUnit === "cm3" ? t.y.map((v) => v / given.mass!) : t.y;
  if (t.xUnit === "p/p0") return { x: t.x, y };
  return { x: t.x.map((v) => v / (given.p0 ?? ATM)), y };
}

/** The area that a molecule of this gas covers: as typed, or by custom. */
export const moleculeOf = (t: Isotherm, given: Given = {}): number | undefined => given.molecule ?? (t.gas?.gas ? (Object.hasOwn(GASES, t.gas.gas) ? GASES[t.gas.gas].area : undefined) : GASES.N2.area);

/* ---------- surface area ---------- */

export interface Area {
  fit: Bet;
  points: Points;
  molecule: number;
  /** Did the program choose the range? */
  chosen: boolean;
  /** The volume of all pores up to this pressure, in cm\u00b3/g. */
  pores?: { at: number; amount: number; volume: number };
}

/** Pores up to this relative pressure are filled when the volume of all is read off, and the isotherm has to come near it. */
const FULL = 0.99;

export function areaOf(t: Isotherm, given: Given = {}, range?: [number, number]): Area | string {
  const points = relativeOf(t, given);
  if (typeof points === "string") return points;
  const molecule = moleculeOf(t, given);
  if (!molecule) return `There is no agreed area for a molecule of ${gasName(t.gas?.gas)}. Type the one you want to use above.`;
  const use = range ?? betRange(points, molecule);
  const fit = use && betIn(points, use, molecule);
  if (!fit) return range ? "No surface area comes out of this range. It needs two readings or more, and a line that rises." : "No range suits a BET fit here. It needs some readings between p/p\u2080 0.01 and 0.30. You can set a range above.";
  const top = takenUpAt(points, FULL);
  const gas = t.gas?.gas ?? "N2";
  const liquid = Object.hasOwn(GASES, gas) ? asLiquid(GASES[gas]) : undefined;
  return { fit, points, molecule, chosen: !range, ...(top && top.x > 0.95 && liquid && { pores: { at: top.x, amount: top.y, volume: top.y * liquid } }) };
}

/** Above this, the gas is held so strongly that it probably fills narrow pores. Below the other two, the first layer has no clear end. */
const [STRONG, WEAK, WEAKEST] = [150, 50, 2];

export function betReport(t: Isotherm, given: Given = {}, range?: [number, number]): Report | string {
  const a = areaOf(t, given, range);
  if (typeof a === "string") return a;
  const { fit: f, molecule, pores } = a;
  const said = t.gas ?? {};
  const gas = said.gas ?? "N2";
  const out = empty();
  const area = signed(f.area, f.error);
  out.results.push(
    { name: "BET surface area", value: `${area} m^{2}/g`, note: said.bet === undefined ? "\u00b1 is the error of the fit alone" : `the program gives ${figure(said.bet)} m^{2}/g` },
    { name: "Range of the fit", value: `p/p_{0} ${share(f.from)} to ${share(f.to)}`, note: `${f.line.count} readings, ${a.chosen ? "by the rules of Rouquerol" : "chosen by you"}` },
    { name: "Constant C", value: f.c > 0 ? figure(f.c, 3) : `${figure(f.c, 3)}, which has no meaning`, ...(f.c > 0 && { note: f.c > STRONG ? "held strongly" : f.c < WEAK ? "held weakly" : "a clear first layer" }) },
    { name: "Monolayer capacity", value: `${figure(f.monolayer)} cm^{3}(STP)/g` },
  );
  if (pores) out.results.push({ name: "Total pore volume", value: `${full(pores.volume, 3)} cm^{3}/g`, note: `up to p/p_{0} = ${share(pores.at)}` }, { name: "Mean pore diameter, 4V/A", value: `${full((4000 * pores.volume) / f.area, 3)} nm`, note: "if all pores were open cylinders" });

  const { slope, intercept } = f.line;
  const [s, i] = [Number(slope.toPrecision(5)), Number(intercept.toPrecision(4))];
  if (t.xUnit === "kPa") out.steps.push(`Pressures are in kPa in this file, and are divided by a saturation pressure of ${figure(given.p0 ?? ATM, 5)} kPa.`);
  if (t.yUnit === "cm3") out.steps.push(`Amounts are for the whole sample in this file, and are divided by its mass, ${figure(given.mass!)} g.`);
  out.steps.push(
    "BET equation, for layers of gas on a surface: (p/p_{0})/[n(1 \u2212 p/p_{0})] = 1/(n_{m}C) + [(C \u2212 1)/(n_{m}C)](p/p_{0}). Here n is the amount adsorbed and n_{m} the monolayer capacity, which covers the surface with one full layer.",
    `A line is fitted to the ${f.line.count} readings from p/p_{0} = ${share(f.from)} to ${share(f.to)}: slope ${figure(s, 5)} g/cm^{3}, intercept ${figure(i)} g/cm^{3}, R^{2} = ${f.line.r2.toFixed(5)}.`,
    `n_{m} = 1/(slope + intercept) = 1/(${figure(s, 5)} + ${figure(i)}) = ${figure(f.monolayer)} cm^{3}/g, and C = 1 + slope/intercept = ${figure(f.c, 3)}.`,
    `Area = n_{m}N_{A}\u03c3/V_{m} = ${figure(f.monolayer)} cm^{3}/g \u00d7 6.02214 \u00d7 10^{23} mol^{\u22121} \u00d7 ${figure(molecule, 3)} \u00d7 10^{\u221218} m^{2} / (${STP} cm^{3}/mol) = ${figure(f.area)} m^{2}/g. \u03c3 is the area that one molecule of ${gasName(gas)} covers.`,
    `Checks of Rouquerol for the range: C is ${f.c > 0 ? "above zero" : "not above zero"}. n(1 \u2212 p/p_{0}) ${f.rising ? "rises all the way" : "falls somewhere"}${Number.isFinite(f.highest) ? `, and is highest at p/p_{0} = ${share(f.highest)}` : ""}. The full layer is reached at p/p_{0} = ${Number.isFinite(f.filled) ? share(f.filled) : "[not reached]"}, which is ${f.within ? "within" : "outside of"} the range.${f.c > 0 ? ` The equation puts it at 1/(C^{(1/2)} + 1) = ${share(f.expected)}.` : ""}`,
  );
  if (pores) out.steps.push(`Total pore volume after Gurvich: the ${figure(pores.amount)} cm^{3}/g of gas adsorbed at p/p_{0} = ${share(pores.at)} are ${figure(pores.volume)} cm^{3}/g as a liquid (${figure(GASES[gas].density!, 3)} g/cm^{3}). Mean diameter: 4V/A = 4 \u00d7 ${figure(pores.volume)} cm^{3}/g / ${figure(f.area)} m^{2}/g = ${full((4000 * pores.volume) / f.area, 3)} nm.`);
  if (gas === "N2") out.steps.push("0.162 nm^{2} for nitrogen is the usual value, so areas can be compared. On polar surfaces its molecules can stand up and cover less. Argon at 87 K doesn\u2019t do that.");

  if (!(f.c > 0)) out.cautions.push("C is negative, so the fit has no meaning. End the range at a lower pressure.");
  else {
    if (!f.rising) out.cautions.push(f.highest > f.to
      ? `n(1 \u2212 p/p\u2080) goes up and down within the range, although it is highest beyond it, at p/p\u2080 ${share(f.highest)}. That is usually scatter of the readings, as with too little sample, and no reason for another range.`
      : `n(1 \u2212 p/p\u2080) falls within the range, and the BET equation doesn\u2019t hold there. End it at p/p\u2080 ${share(f.highest)} or below.`);
    if (!f.within) out.cautions.push(`The full layer is reached at p/p\u2080 ${share(f.filled)}, outside of the range that was fitted. ${f.filled < f.from ? "Begin" : "End"} the range ${f.filled < f.from ? "lower" : "higher"} if you have readings there.`);
    else if (Math.abs(f.expected / f.filled - 1) > 0.2) out.cautions.push(`The equation puts the full layer at p/p\u2080 ${share(f.expected)}, but the isotherm reaches it at ${share(f.filled)}. More than 20% between them means that the range doesn\u2019t suit the equation well.`);
    if (f.c < WEAKEST) out.cautions.push(`C is only ${figure(f.c, 2)}. The gas is held so weakly that no first layer forms, and the BET method can\u2019t be used.`);
    else if (f.c < WEAK) out.cautions.push(`C is ${figure(f.c, 2)}. Below about 50, the first layer has no clear end, and the area is less certain.`);
    if (f.c > STRONG || f.to < 0.15) out.cautions.push("The gas is held strongly at low pressures, as in pores narrower than 2 nm. These fill, and no layer forms in them. Call this an apparent surface area, give the range with it, and compare it only with areas found the same way.");
  }
  if (f.to > 0.35) out.cautions.push(`The range ends at p/p\u2080 ${share(f.to)}. The BET equation is for the first layers, so few fits go beyond 0.30.`);
  if (f.line.count < 5) out.cautions.push(`The line goes through only ${f.line.count} readings.`);
  if (t.xUnit === "kPa" && given.p0 === undefined) out.cautions.push(`The file has no saturation pressure, so 1 atm was taken. Type the one that was measured above if you have it.`);
  if (given.molecule === undefined && said.gas === undefined) out.cautions.push("The file doesn\u2019t say which gas it was. This is the area for nitrogen at 77 K.");
  const usualAt = Object.hasOwn(GASES, gas) ? GASES[gas].at : undefined;
  if (given.molecule === undefined && usualAt && said.temperature !== undefined && Math.abs(said.temperature - parseFloat(usualAt)) > 3.5) out.cautions.push(`${figure(molecule, 3)} nm\u00b2 is the area of a molecule of ${gasName(gas)} at ${usualAt}, and this was measured at ${kelvin(said.temperature)}. Type the area that belongs to it if you know it.`);
  const mass = said.mass ?? given.mass;
  if (mass && gas !== "Kr" && mass * f.area < 1) out.cautions.push(`There was only ${figure(mass * f.area, 2)} m\u00b2 in the tube, which is little for ${gasName(gas)}. Use more sample, or krypton.`);
  if (said.bet !== undefined && Math.abs(f.area / said.bet - 1) > 0.03) out.cautions.push(`This is ${percent(f.area, said.bet)} than the program of the instrument gives, which probably fitted another range. Type its range above to compare them.`);

  out.sources.push(CITE.bet, CITE.rouquerol, CITE.thommes);
  out.written = {
    result: `${curveName(t.name)}: ${f.c > STRONG || f.to < 0.15 ? "an apparent" : "a"} BET surface area of ${area} m^{2}/g (~{C} = ${figure(f.c, 3)}, fitted over ${RELATIVE} = ${share(f.from)}\u2013${share(f.to)})${pores ? ` and a total pore volume of ${full(pores.volume, 3)} cm^{3}/g at ${RELATIVE} = ${share(pores.at)}` : ""}.`,
    method: [
      { text: `Specific surface areas were calculated with the Brunauer\u2013Emmett\u2013Teller (BET) equation and a molecular cross-sectional area of ${figure(molecule, 3)} nm^{2} for ${gasName(gas)}${a.chosen ? ", over pressure ranges chosen by the criteria of Rouquerol" : ""}.`, cites: [CITE.bet, CITE.rouquerol] },
      ...errors(area),
      ...(pores ? [{ text: `Total pore volumes were calculated from the amount adsorbed near ${RELATIVE} = 0.99, with the density of liquid ${gasName(gas)} (Gurvich rule).` }] : []),
    ],
  };
  return out;
}

/* ---------- micropores ---------- */

/** Where the equations for the thickness of the layer come from. */
const LAYER: Record<Curve, Source[]> = { harkins: [CITE.harkins, CITE.thickness], halsey: [CITE.halsey], black: [CITE.magee], kruk: [CITE.kruk] };

/** Both of these are only known for nitrogen at 77 K. */
const only = (t: Isotherm, what: string): string | null => (t.gas?.gas === undefined || isUsual(t.gas) ? null : `${what} for nitrogen at 77 K, and this is ${gasName(t.gas.gas)}${t.gas.temperature ? ` at ${kelvin(t.gas.temperature)}` : ""}.`);

export function layersOf(t: Isotherm, by: Curve, given: Given = {}, range?: [number, number]): TPlot | string {
  const no = only(t, "The thickness of the layer is known here only");
  if (no) return no;
  const points = relativeOf(t, given);
  if (typeof points === "string") return points;
  return tPlot(points, by, range) ?? "There are fewer than two readings in this range of thickness.";
}

export function tReport(t: Isotherm, by: Curve, given: Given = {}, range?: [number, number]): Report | string {
  const f = layersOf(t, by, given, range);
  if (typeof f === "string") return f;
  const said = t.gas ?? {};
  const total = areaOf(t, given);
  const out = empty();
  const none = f.micro <= 0 || f.micro < 2 * f.microError;
  const { slope, intercept, count, r2 } = f.line;
  const [volume, outer] = [signed(f.micro, f.microError), signed(f.external, f.externalError)];
  out.results.push(
    { name: "Micropore volume", value: none ? "none found" : `${volume} cm^{3}/g`, note: said.micro === undefined ? (none ? `the line meets zero at ${volume} cm^{3}/g` : "in pores narrower than 2 nm") : `the program gives ${figure(said.micro)} cm^{3}/g` },
    { name: "External surface area", value: `${outer} m^{2}/g`, note: said.external === undefined ? "outside of the micropores" : `the program gives ${figure(said.external)} m^{2}/g` },
  );
  if (typeof total !== "string" && !none) out.results.push({ name: "Micropore area", value: `${figure(total.fit.area - f.external)} m^{2}/g`, note: `of a BET area of ${figure(total.fit.area)} m^{2}/g` });
  out.steps.push(
    "On a flat surface, the layer of nitrogen gets thicker with the pressure in a way that is known. In a t-plot, the amount adsorbed is drawn against that thickness t. Once the micropores are full, only the external surface takes up more, and the points lie on a line.",
    `Thickness after ${THICKNESS[by].name}, in nm: ${THICKNESS[by].equation}.`,
    `A line is fitted to the ${count} readings from t = ${full(f.from, 3)} to ${full(f.to, 3)} nm, which is p/p_{0} from ${share(f.at[0])} to ${share(f.at[1])}: slope ${figure(slope, 5)} cm^{3}/(g nm), intercept ${figure(intercept)} cm^{3}/g, R^{2} = ${r2.toFixed(5)}.`,
    `1 cm^{3} of gas is ${figure(asLiquid(GASES.N2)!, 4)} cm^{3} of liquid. The intercept is the gas in the full micropores: V = ${figure(intercept)} \u00d7 ${figure(asLiquid(GASES.N2)!, 4)} = ${figure(f.micro)} cm^{3}/g.`,
    `The slope is the external surface area: ${figure(slope, 5)} cm^{3}/(g nm) \u00d7 ${figure(asLiquid(GASES.N2)!, 4)} \u00d7 1000 = ${figure(f.external)} m^{2}/g. The 1000 turns cm^{3}/nm into m^{2}.`,
  );
  if (none) out.cautions.push(f.micro < -2 * f.microError ? "The line meets the axis below zero. There are no micropores, or wider pores fill within this range and lift its end. Look whether the points bend upwards there." : "The line goes through zero within its error, so there are no micropores to speak of.");
  if (count < 3) out.cautions.push("A line through two readings always fits. Set a wider range.");
  else if (f.line.scatter > 0.01 * Math.abs(slope * f.to + intercept)) out.cautions.push("The points don\u2019t lie on a line. Set the range where they do.");
  const part = intercept / (slope * f.from + intercept);
  if (!none && part < 0.1) out.cautions.push(`The micropores hold only ${(100 * part).toFixed(0)}% of what is adsorbed at the start of the fit. Walls that are curved, or an equation that doesn\u2019t suit the sample, can give as much, so don\u2019t rely on this volume.`);
  else if (!none) out.cautions.push("Micropores near 2 nm fill at the pressures of this range, and mesopores soon after. The volume can then come out too small.");
  if (by === "black" && (f.from < USUAL.black[0] || f.to > USUAL.black[1])) out.cautions.push("The equation for carbon black was made for p/p\u2080 from 0.2 to 0.5, which is t = 0.43 to 0.64 nm. This fit goes beyond that.");
  else if (f.at[0] < 0.05) out.cautions.push(`The fit begins at p/p\u2080 ${share(f.at[0])}, where pores narrower than 2 nm can still be filling. Their volume then comes out too small. With this equation, t = ${USUAL[by][0]} nm is a usual place to begin.`);
  if (by === "harkins" && typeof total !== "string" && total.fit.c > 300) out.cautions.push("This equation is for oxides. If the sample is a carbon, the one for carbon black suits it better, and gives somewhat different results.");
  out.sources.push(CITE.lippens, ...LAYER[by], CITE.thommes);
  out.written = {
    result: `${curveName(t.name)}: ${none ? "no micropores" : `a micropore volume of ${volume} cm^{3}/g`} and an external surface area of ${outer} m^{2}/g, from a linear fit to the ~{t}-plot over ~{t} = ${full(f.from, 2)}\u2013${full(f.to, 2)} nm.`,
    method: [{ text: `Micropore volumes and external surface areas were obtained by the ~{t}-plot method with the thickness equation of ${THICKNESS[by].name}.`, cites: [CITE.lippens, ...LAYER[by]] }, ...errors(volume + outer)],
  };
  return out;
}

/* ---------- pore sizes ---------- */

export function poresOf(t: Isotherm, by: Curve, given: Given = {}): Pores | string {
  const no = only(t, "The equations for pore sizes are here only");
  if (no) return no;
  const points = relativeOf(t, given);
  if (typeof points === "string") return points;
  return bjh(points, by) ?? "This branch has too few readings between p/p\u2080 0.3 and 1 for a distribution of pore sizes.";
}

export type Heights = "log" | "width" | "sum";
export const HEIGHTS: Record<Heights, { label: string; words: string; written: string }> = {
  log: { label: "dV/dlog D (cm^{3} g^{\u22121})", words: "dV/dlog D", written: "d~{V}/dlog ~{D}" },
  width: { label: "dV/dD (cm^{3} g^{\u22121} nm^{\u22121})", words: "dV/dD", written: "d~{V}/d~{D}" },
  sum: { label: "Cumulative pore volume (cm^{3} g^{\u22121})", words: "the cumulative pore volume", written: "the cumulative pore volume" },
};

/** The distribution as a curve, from narrow to wide. */
export function poreCurve(p: Pores, as: Heights): { x: Float64Array; y: Float64Array } {
  const up = [...p.pores].reverse();
  if (as !== "sum") return { x: Float64Array.from(up, (q) => q.width), y: Float64Array.from(up, (q) => (as === "log" ? q.byLog : q.byWidth)) };
  let sum = 0;
  return { x: Float64Array.from(up, (q) => q.to), y: Float64Array.from(up, (q) => (sum += q.volume)) };
}
/** The diameter at which this curve is highest. */
export const modeOf = (p: Pores, as: Heights): number => p.pores.reduce((m, q) => ((as === "width" ? q.byWidth > m.byWidth : q.byLog > m.byLog) ? q : m)).width;

export function poreReport(t: Isotherm, by: Curve, as: Heights, given: Given = {}): Report | string {
  const f = poresOf(t, by, given);
  if (typeof f === "string") return f;
  const out = empty();
  const branch = t.down ? "desorption" : "adsorption";
  const [narrow, wide] = [f.pores[f.pores.length - 1].from, f.pores[0].to];
  const mode = modeOf(f, as);
  const range = `${full(narrow, 2)} and ${full(wide, 3)} nm`;
  out.results.push(
    { name: "Modal pore diameter", value: `${full(mode, 3)} nm`, note: `where ${HEIGHTS[as === "width" ? "width" : "log"].words} is highest, from ${branch}` },
    { name: "Pore volume", value: `${full(f.volume, 3)} cm^{3}/g`, note: `between ${range}` },
    { name: "Pore surface area", value: `${figure(f.area)} m^{2}/g`, note: "for open cylinders" },
    { name: "Mean diameter, 4V/A", value: `${full((4000 * f.volume) / f.area, 3)} nm` },
  );
  const best = f.pores.reduce((m, q) => ((as === "width" ? q.byWidth > m.byWidth : q.byLog > m.byLog) ? q : m));
  out.steps.push(
    `Barrett, Joyner and Halenda follow the pressure down. In each step, the widest pores that are still full empty, and the layer on the walls of those that are empty gets thinner. What is lost beyond that is the liquid in the pores that empty.${t.down ? "" : " On the adsorption branch the same is done backwards, from the highest pressure down."}`,
    `Kelvin\u2019s equation gives the radius of the liquid in a pore that empties at p/p_{0}: r = ${KELVIN}/ln(p_{0}/p) nm for nitrogen at 77 K. The layer that stays on the wall is ${THICKNESS[by].equation} nm thick (${THICKNESS[by].name}). The diameter of the pore is 2(r + t).${by === "black" ? " The equation was made for p/p_{0} from 0.2 to 0.5. Pores wider than 4 nm empty above that, and come out up to 4% narrower than with the one of Harkins and Jura." : ""}`,
    `The step where the curve is highest holds pores from ${full(best.from, 3)} to ${full(best.to, 3)} nm with ${figure(best.volume, 3)} cm^{3}/g in them. dV/dlog D = ${figure(best.volume, 3)}/log(${full(best.to, 3)}/${full(best.from, 3)}) = ${figure(best.byLog, 3)} cm^{3}/g, and dV/dD = ${figure(best.byWidth, 3)} cm^{3}/(g nm).`,
    `Adding up all ${f.pores.length} steps gives ${figure(f.volume)} cm^{3}/g and, with 4V/D for the wall of a cylinder, ${figure(f.area)} m^{2}/g. Pores narrower than about 2 nm are left out, because what is in them isn\u2019t a liquid.`,
  );
  if (t.down && mode > 3.4 && mode < 4.2) out.cautions.push("A peak near 3.8 nm on the desorption branch often isn\u2019t from pores of that size. Liquid nitrogen can\u2019t hold together below p/p\u2080 of about 0.42, so everything that is still trapped comes out at once. Look whether the adsorption branch shows it too.");
  // a volume spread evenly over the whole range would have this height
  const even = f.volume / Math.log10(wide / narrow);
  if (mode < 1.25 * f.pores[f.pores.length - 1].width) out.cautions.push("The curve is highest at its narrow end, so most pores are narrower than this method can see. The t-plot gives their volume.");
  else if (best.byLog < 3 * even) out.cautions.push("The curve has no clear peak, so the modal diameter means little. The gaps between grains give such a broad curve too.");
  else if (mode < 10) out.cautions.push("For pores narrower than about 10 nm, this method gives diameters that are 20 to 30% too small. Compare samples with it, and use a method from density functional theory (DFT) for the sizes themselves.");
  if (given.p0 === undefined && t.xUnit === "kPa") out.cautions.push("The file has no saturation pressure, so 1 atm was taken. The sizes of wide pores depend on it strongly.");
  if (t.gas?.gas === undefined) out.cautions.push("The file doesn\u2019t say which gas it was. This is for nitrogen at 77 K.");
  out.sources.push(CITE.bjh, ...LAYER[by], CITE.groen, CITE.thommes);
  out.written = {
    result: `${curveName(t.name)}: a modal pore diameter of ${full(mode, 3)} nm (maximum of ${HEIGHTS[as === "width" ? "width" : "log"].written}) and a volume of ${full(f.volume, 3)} cm^{3}/g for pores between ${range}, from the ${branch} branch.`,
    method: [{ text: `Pore size distributions were calculated from the ${branch} branch by the method of Barrett, Joyner and Halenda (BJH), with the thickness equation of ${THICKNESS[by].name}.`, cites: [CITE.bjh, ...LAYER[by]] }],
  };
  return out;
}

/* ---------- uptake ---------- */

export interface Uptake {
  /** In the unit of the isotherm, and the amount in cm\u00b3(STP)/g. */
  at: number;
  amount: number;
  /** The readings around it. */
  between: [{ x: number; y: number }, { x: number; y: number }];
}

/** The amount at this pressure, on a line between the readings on both sides of it. Without one, it is that at the highest pressure. */
export function uptakeAt(t: Isotherm, at?: number): Uptake | null {
  const n = t.x.length;
  if (!n) return null;
  const where = at ?? t.x[n - 1];
  if (!(where >= t.x[0]) || !(where <= t.x[n - 1])) return null;
  const j = Math.max(1, t.x.findIndex((v) => v >= where));
  const [a, b] = [{ x: t.x[j - 1], y: t.y[j - 1] }, { x: t.x[j], y: t.y[j] }];
  return { at: where, amount: b.x > a.x ? a.y + ((b.y - a.y) * (where - a.x)) / (b.x - a.x) : b.y, between: [a, b] };
}

export const pressureText = (t: Pick<Isotherm, "xUnit">, v: number): string => (t.xUnit === "p/p0" ? `p/p_{0} = ${share(v)}` : `${figure(v)} kPa`);

export function uptakeReport(t: Isotherm, at?: number): Report | string {
  const u = uptakeAt(t, at);
  if (!u) return `The readings of this isotherm go from ${pressureText(t, t.x[0]).replace("_{0}", "\u2080")} to ${pressureText(t, t.x[t.x.length - 1]).replace("_{0}", "\u2080")}, and the pressure lies outside of them.`;
  const gas = t.gas?.gas;
  const whole = t.yUnit === "cm3";
  const as = (unit: Amount) => amountOf(unit, gas);
  const [mmol, mg] = [u.amount * as("mmol/g")!, as("mg/g") === undefined ? undefined : u.amount * as("mg/g")!];
  const out = empty();
  const each = whole ? "" : "/g";
  const where = pressureText(t, u.at);
  out.results.push({ name: `Uptake at ${where}`, value: `${full(mmol, 3)} mmol${each}` }, { name: "As a volume of gas", value: `${full(u.amount, 4)} cm^{3}(STP)${each}` });
  if (mg !== undefined) out.results.push({ name: "As a mass", value: `${full(mg, 3)} mg${each}`, ...(!whole && { note: `${full(mg / 10, 3)}% of the mass of the dry sample` }) });
  const [a, b] = u.between;
  const read = u.at === b.x || u.at === a.x;
  out.steps.push(
    read ? `There is a reading at ${where}: ${full(u.amount, 5)} cm^{3}(STP)${each}.` : `The readings on both sides are ${full(a.y, 4)} cm^{3}${each} at ${pressureText(t, a.x)} and ${full(b.y, 4)} cm^{3}${each} at ${pressureText(t, b.x)}. On the line between them, it is ${full(u.amount, 4)} cm^{3}${each} at ${where}.`,
    `1 mmol of gas is 22.414 cm^{3} at 0 \u00b0C and 1 atm (STP): ${full(u.amount, 4)}/22.414 = ${full(mmol, 3)} mmol${each}.`,
  );
  if (mg !== undefined) out.steps.push(`Mass: ${full(mmol, 3)} mmol${each} \u00d7 ${figure(GASES[gas!].mass, 5)} g/mol = ${full(mg, 3)} mg${each}.`);
  out.steps.push("This is the excess that the surface holds, beyond the gas that would be in the same space without it. At pressures up to some 100 kPa the two are nearly the same.");
  if (whole) out.cautions.push("The file doesn\u2019t say how much sample there was, so this is for all of it and not for each gram.");
  if (t.xUnit === "kPa" && u.at > 1000) out.cautions.push("At this pressure, gas in the pores that isn\u2019t held by the surface adds to what a sample stores. Say that this is the excess uptake.");
  out.written = {
    result: `${curveName(t.name)}: an uptake of ${full(mmol, 3)} mmol${each} ${gas ? `of ${gasName(gas)} ` : ""}at ${where.replace("p/p_{0}", RELATIVE)}${t.gas?.temperature ? ` and ${kelvin(t.gas.temperature)}` : ""}${t.down ? " on desorption" : ""}.`,
    method: [{ text: `Uptakes are excess amounts ${whole ? "for the whole sample" : "per gram of dry sample"}.` }, ...(read ? [] : [{ text: "Uptakes at pressures between two readings were interpolated linearly." }])],
  };
  return out;
}
