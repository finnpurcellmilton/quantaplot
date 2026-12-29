import { capacity, EARLY, eventsIn, glassOf, lookThrough, meltOf, scanOf, type Glass, type Melt, type Scan, type Span, type Unfinished } from "./calorimetry";
import { list, unitNow } from "./labels";
import { CITE, type Source } from "./sources";
import { massOf, rateText } from "./thermal";
import type { Trace } from "./trace";
import { figure, full, type Report } from "./working";

/* What a table of the peaks and glass transitions of a DSC curve says, and the working behind each number. */

export interface HeatRow {
  span: Span;
  /** Its limits were set by hand. */
  hand: boolean;
  /** Where it is named and looked for again: the top of a peak, or the middle of a step. In \u00b0C. */
  at: number;
  peak?: Melt;
  glass?: Glass;
  name?: string;
  /** Not counted, and not written on the figure. */
  out: boolean;
}

export interface HeatOptions {
  /** The smallest peak to list, in % of the height of the tallest. */
  least: number;
  hand?: Span[];
  names?: { at: number; name: string }[];
  /** Those that aren't counted, by their temperatures. */
  out?: number[];
  /** In \u00b0C/min, for curves that say nothing about it. */
  rate?: number;
}

type Heat = Pick<Trace, "name" | "x" | "y" | "xUnit" | "yUnit" | "kind" | "down" | "clock" | "raw" | "recorded" | "prep">;

/** Runs of one sample agree to within this many \u00b0C. */
const REACH = 6;
export const rowNear = <T extends { at: number }>(rows: T[], at: number, within = REACH): T | undefined => rows.filter((r) => Math.abs(r.at - at) <= within).sort((a, b) => Math.abs(a.at - at) - Math.abs(b.at - at))[0];

const known = new WeakMap<Float64Array, Map<string, HeatRow[]>>();

/** The table of a curve, or null where nothing says how fast the sample was heated. */
export function heatRows(t: Heat, o: HeatOptions): HeatRow[] | null {
  const c = scanOf(t, unitNow(t), o.rate);
  if (!c) return null;
  const had = known.get(t.y) ?? known.set(t.y, new Map()).get(t.y)!;
  const key = JSON.stringify([o, t.x[0], c.rate, c.perGram, c.down]);
  const rows = had.get(key) ?? tabled(c, o);
  if (had.size > 60) had.clear();
  had.set(key, rows);
  return rows;
}

export interface NotListed {
  /** What the run ended in the middle of, unless it was marked by hand. */
  unfinished: Unfinished | null;
  /** Steps close to the start of the run: where they lie, and how many seconds after the start. */
  early: { span: Span; at: number; after: number }[];
  /** Glass transitions are listed from here on, in \u00b0C. */
  settled: number;
}

/** What the search found and left out of the table, to be told. */
export function notListed(t: Heat, o: HeatOptions): NotListed {
  const c = scanOf(t, unitNow(t), o.rate);
  if (!c) return { unfinished: null, early: [], settled: NaN };
  const { unfinished, early } = lookThrough(c, o.least);
  const own = (at: number) => (o.hand ?? []).some((h) => at >= h.from && at <= h.to);
  const start = c.down ? c.x[c.x.length - 1] : c.x[0];
  return {
    settled: start + ((c.down ? -1 : 1) * EARLY * c.rate) / 60,
    unfinished: unfinished && !own(unfinished.top) ? unfinished : null,
    early: early.flatMap((span) => {
      const at = glassOf(c, span.from, span.to)?.middle;
      return at === undefined || own(at) ? [] : [{ span, at, after: (Math.abs(at - start) * 60) / c.rate }];
    }),
  };
}

function tabled(c: Scan, o: HeatOptions): HeatRow[] {
  const row = (span: Span, hand: boolean): HeatRow[] => {
    if (span.kind === "glass") {
      const glass = glassOf(c, span.from, span.to);
      return glass ? [{ span, hand, at: glass.middle, glass, out: false }] : [];
    }
    const peak = meltOf(c, span.from, span.to);
    return peak ? [{ span, hand, at: peak.top, peak, out: false }] : [];
  };
  const own = (o.hand ?? []).flatMap((s) => row(s, true));
  // what was set by hand takes the place of what was found there
  const found = eventsIn(c, o.least).flatMap((s) => row(s, false)).filter((r) => !own.some((h) => Math.min(h.span.to, r.span.to) - Math.max(h.span.from, r.span.from) > 0.4 * Math.min(h.span.to - h.span.from, r.span.to - r.span.from) || (r.at > h.span.from && r.at < h.span.to)));
  const rows = [...own, ...found].sort((a, b) => a.at - b.at);
  for (const { at, name } of o.names ?? []) {
    const r = rowNear(rows.filter((q) => !q.name), at);
    if (r) r.name = name;
  }
  for (const at of o.out ?? []) {
    const r = rowNear(rows, at);
    if (r) r.out = true;
  }
  return rows;
}

/** The unit of the heat of a peak. */
export const heatUnit = (yUnit: string): string => (yUnit === "W/g" ? "J/g" : yUnit === "mW" ? "mJ" : yUnit === "\u03bcV" ? "\u03bcV\u00b7s" : yUnit === "\u03bcV/mg" ? "\u03bcV\u00b7s/mg" : "");
const degrees = (v: number | undefined, d = 1): string => (v === undefined ? "\u2014" : `${v.toFixed(d).replace("-", "\u2212")} \u00b0C`);
const peaksAt = (places: number[]): string => `peak${places.length > 1 ? "s" : ""} at ${list(places.map((v) => v.toFixed(0).replace("-", "\u2212")))} \u00b0C`;
const signed = (v: number, digits = 4): string => figure(v, digits);
const withUnit = (v: number, unit: string, digits = 4): string => `${signed(v, digits)}${unit && ` ${unit}`}`;
/** Heats that are repeated on the same sample agree to about 1%, so more digits say nothing. */
export const heatText = (v: number): string => full(v, v >= 100 ? 4 : 3);

/** What a peak is most likely called. A calorimeter can't tell melting from other things that take up heat. */
export const usualName = (r: Pick<HeatRow, "peak" | "glass">, down: boolean): string => (r.glass ? "glass transition" : r.peak!.exo ? (down ? "crystallisation" : "exothermic peak") : "endothermic peak");

/* ---------- crystallinity ---------- */

export interface Whole {
  name: string;
  /** Heat of melting of a crystal without gaps, in J/g. */
  heat: number;
  cite?: Source;
}
/** Literature values, of which there is more than one for each polymer. */
export const WHOLE: Record<string, Whole> = {
  PE: { name: "Polyethylene", heat: 293, cite: CITE.blaine },
  PP: { name: "Polypropylene (isotactic)", heat: 207, cite: CITE.blaine },
  PET: { name: "PET", heat: 140, cite: CITE.blaine },
  PBT: { name: "PBT", heat: 145, cite: CITE.blaine },
  PLA: { name: "Polylactide (PLA)", heat: 93, cite: CITE.fischer },
};

export interface Crystals {
  /** In %. */
  share: number;
  melted: number;
  /** What crystallised while it was heated, and so wasn't there before. */
  formed: number;
  whole: number;
  /** The share of the polymer in the sample, from 0 to 1. */
  part: number;
  /** Where heat was set free after the melting. That isn\u2019t crystallisation, so it isn\u2019t taken off. */
  late?: number[];
  /** Where peaks that count lie so far apart that not all may be of this polymer: all of them, the lower ones, and the share without those. */
  apart?: { all: number[]; low: number[]; share: number };
}

/** The peaks of one polymer follow each other within this many \u00b0C. */
const APART = 30;
/** The difference of two heats is small where it is less than this share of the melting. */
const SMALL = 0.2;

/** How much of a polymer is crystalline, from the peaks that count, which are in the order of their temperatures. */
export function crystalsOf(rows: HeatRow[], down: boolean, whole: number, part: number): Crystals | null {
  const peaks = (exo: boolean) => rows.filter((r) => !r.out && r.peak?.exo === exo);
  const sum = (list: HeatRow[]) => list.reduce((s, r) => s + r.peak!.heat, 0);
  const places = (list: HeatRow[]) => list.map((r) => r.at);
  // what is set free on cooling is the crystallisation itself
  const main = peaks(down);
  if (!(sum(main) > 0) || !(whole > 0) || !(part > 0)) return null;
  const freed = down ? [] : peaks(true);
  const [formed, late] = [sum(freed.filter((r) => r.at < main.at(-1)!.at)), freed.filter((r) => r.at > main.at(-1)!.at)];
  const share = (list: HeatRow[]) => (100 * (sum(list) - formed)) / (whole * part);
  const gap = main.findLastIndex((r, i) => i > 0 && r.at - main[i - 1].at > APART);
  return {
    share: share(main), melted: sum(main), formed, whole, part,
    ...(late.length && { late: places(late) }),
    ...(gap > 0 && { apart: { all: places(main), low: places(main.slice(0, gap)), share: share(main.slice(gap)) } }),
  };
}

/* ---------- the working ---------- */

export interface Extra {
  crystals?: { of: Crystals; name: string; cite?: Source };
  rate?: number;
  unfinished?: Unfinished | null;
}

export function heatReport(t: Heat, r: HeatRow, more: Extra = {}): Report {
  const c = scanOf(t, unitNow(t), more.rate)!;
  const unit = unitNow(t);
  const way = c.down ? "cooled" : "heated";
  const pace = rateText(c.rate);
  const steps: string[] = [`The sample was ${way} at ${pace}${t.clock ? ", from the times of the readings" : more.rate && !t.recorded?.scan ? ", which you typed" : ", from what the file says"}. That is ${figure(c.rate / 60, 3)} \u00b0C each second. In the calculation, exothermic heat flow counts as positive, whichever way the plot is drawn.`];
  const cautions: string[] = [];
  const by = r.hand ? "You set where it begins and ends. " : "";
  const report = r.peak ? peakSteps(r.peak) : glassSteps(r.glass!);

  if (/STA|SDT|Jupiter/.test(t.recorded?.instrument ?? "")) cautions.push("A thermobalance that also measures heat flow has a curved baseline, so heats from it can be off by 5 to 10% or more. A DSC is better for this.");
  if (more.crystals && r.peak) {
    const { of: x, name, cite } = more.crystals;
    report.results.push({ name: "Crystallinity", value: `${x.share.toFixed(1)}%`, note: `against ${figure(x.whole)} J/g for ${name}` });
    steps.push(`Crystallinity: X_{c} = (\u0394H${c.down ? "_{c}" : "_{m} \u2212 \u0394H_{cc}"}) / (w \u00b7 \u0394H\u00b0) = ${c.down ? heatText(x.melted) : `(${heatText(x.melted)} \u2212 ${heatText(x.formed)})`} / (${figure(x.part)} \u00d7 ${figure(x.whole)}) = ${x.share.toFixed(1)}%. ${c.down ? "It adds up the exothermic peaks that count." : "It adds up the endothermic peaks that count, and subtracts what crystallised only while the sample was heated."}${x.late ? ` The exothermic ${peaksAt(x.late)} came after the melting, so ${x.late.length > 1 ? "they aren" : "it isn"}\u2019t crystallisation and ${x.late.length > 1 ? "aren" : "isn"}\u2019t subtracted.` : ""} w is the share of the polymer in the sample, and \u0394H\u00b0 the heat of melting of a crystal without gaps.`);
    if (x.apart) cautions.push(`The ${peaksAt(x.apart.all)} count as ${c.down ? "crystallisation" : "melting"} here, although they lie far apart. ${c.down ? "Water that freezes gives off heat too" : "Water or a solvent that leaves takes up heat too"}, and so does another polymer. Without the ${peaksAt(x.apart.low)}, the crystallinity is ${x.apart.share.toFixed(1)}%. Untick \u201cCounts\u201d at each peak that isn\u2019t the ${c.down ? "crystallisation" : "melting"} of this polymer.`);
    if (!c.down && Math.abs(x.melted - x.formed) < SMALL * x.melted) cautions.push(`This is a small difference between two large heats. If one of them is wrong by 5%, the crystallinity is wrong by about ${figure((5 * x.melted) / (x.whole * x.part), 2)} percentage points. To measure the difference from one line, choose \u201cMarks a peak\u201d and drag across both peaks at once.`);
    cautions.push(`The heat of melting of a perfect crystal can\u2019t be measured directly, and the literature has several values${name === WHOLE.PLA.name ? ", for PLA from 82 to 203 J/g" : ""}. Compare crystallinities only where the same value was used.`);
    if (more.unfinished && !c.down && !more.unfinished.exo) cautions.push("The run ended in the middle of an endothermic peak, whose heat isn\u2019t in this. If that is part of the melting, the crystallinity is wrong.");
    if (x.share < 0 || x.share > 100) cautions.push("A crystallinity has to lie between 0 and 100%. Check which peaks count, the mass of the sample and \u0394H\u00b0.");
    report.method.push({ text: `The degree of crystallinity was calculated as ~{X}_{c} = ${c.down ? "\u0394~{H}_{c}" : "(\u0394~{H}_{m} \u2212 \u0394~{H}_{cc})"}/(~{w} \u00b7 \u0394~{H}\u00b0), where ${c.down ? "\u0394~{H}_{c} is the enthalpy of crystallisation" : "\u0394~{H}_{m} and \u0394~{H}_{cc} are the enthalpies of melting and of cold crystallisation"}, ~{w} is the mass fraction of the polymer (${figure(x.part)}) and \u0394~{H}\u00b0 = ${figure(x.whole)} J g^{\u22121} is the enthalpy of melting of fully crystalline ${name}.`, ...(cite && { cites: [cite] }) });
    report.said.push(`a crystallinity of ${x.share.toFixed(1)}%`);
  }
  return {
    results: report.results,
    steps,
    cautions: [...cautions, ...report.cautions],
    sources: [...report.sources, ...(r.peak && more.crystals?.cite ? [more.crystals.cite] : []), ...(r.peak && more.crystals?.name === WHOLE.PLA.name ? [CITE.righetti] : [])],
    written: { result: `${t.name}: ${list(report.said)}.`, method: report.method },
  };

  interface Part extends Pick<Report, "results" | "cautions" | "sources"> { said: string[]; method: Report["written"]["method"] }

  function peakSteps(p: Melt): Part {
    const area = heatUnit(unit);
    const [mass, heat] = [massOf(t), `${heatText(p.heat)}${area && ` ${area}`}`];
    const named = r.name ?? (p.exo ? "Exothermic peak" : "Endothermic peak");
    const several = p.tops.length > 1;
    const results: Report["results"] = [
      { name: several ? "Peak temperatures" : "Peak temperature", value: several ? list(p.tops.map((v) => degrees(v))) : degrees(p.top) },
      ...(p.onset !== undefined ? [{ name: "Onset", value: degrees(p.onset), note: c.down ? "on the warmer side, where it began" : "extrapolated" }] : []),
      { name: `${/J/.test(area) ? "Enthalpy" : "Peak area"} (${p.exo ? "exothermic" : "endothermic"})`, value: heat, ...(unit === "mW" && { note: "of the whole sample" }) },
      ...(p.half ? [{ name: "Width at half height", value: `${p.half.toFixed(1)} \u00b0C` }] : []),
    ];
    steps.push(
      `${by}A straight line under the peak runs from ${withUnit(p.base[0], unit)} at ${degrees(p.from)} to ${withUnit(p.base[1], unit)} at ${degrees(p.to)}.`,
      `The curve is furthest from this line at ${degrees(p.top)}, by ${withUnit(p.height, unit, 3)}. The heat flow is ${p.exo ? "above" : "below"} the line, so the peak is ${p.exo ? "exothermic" : "endothermic"}.`,
      `The area between the curve and the line, by trapezia with times in seconds: \u0394H = \u222b(\u03a6 \u2212 \u03a6_{line}) dt = ${heat}.${unit === "W/g" ? ` 1 W s is 1 J.${mass ? ` The heat flow was divided by the mass of the sample, ${figure(mass)} mg.` : ""}` : ""}`,
    );
    if (p.onset !== undefined) steps.push(`The tangent at the steepest point of the side that came first meets the line at ${degrees(p.onset)}, the extrapolated onset.${p.end !== undefined ? ` On the other side it is ${degrees(p.end)}.` : ""}`);
    const own: string[] = [];
    if (unit === "mW") own.push("The mass of the sample isn\u2019t known, so the heat is that of the whole sample. Type the mass under \u201cPrepare the data\u201d to have it in J/g.");
    if (unit.startsWith("\u03bcV")) own.push("The signal is in \u03bcV, because the file holds no calibration. The temperatures are right, but the area isn\u2019t a heat.");
    if (unit === "") own.push("The file doesn\u2019t say what the heat flow is in, so the area has no unit.");
    if (several) own.push("Several peaks run together here. The heat is that of all of them. To separate them, choose \u201cMarks a peak\u201d and drag across each.");
    const across = t.x.filter((x) => x >= p.from && x <= p.to).length;
    if (across < 20) own.push(`Only ${across} readings lie across this peak, which is too few for a reliable area.`);
    if (Math.abs(p.base[1] - p.base[0]) > 0.35 * p.height) own.push("The curve lies much higher on one side of this peak than on the other, so the heat depends on where the line begins and ends. Drag across the peak to try other ends.");
    if (c.down ? p.from - c.x[0] < 0.1 * (p.to - p.from) : c.x[c.x.length - 1] - p.to < 0.1 * (p.to - p.from)) own.push("The run ends right after this peak. If the curve wasn\u2019t level there yet, some of the heat is missing. Let the next run go on for longer.");
    const at = c.down ? "on cooling" : "on heating";
    return {
      results,
      cautions: own,
      sources: [CITE.iso3, CITE.ictac],
      said: [`${r.name ? `${named} at ${degrees(p.top)} ${at}` : `the ${p.exo ? "exothermic" : "endothermic"} peak ${at} is at ${degrees(p.top)}`}${p.onset !== undefined ? `, with an extrapolated onset at ${degrees(p.onset)} and` : ", with"} ${unit === "W/g" ? "an enthalpy" : "a heat"} of ${heat}`],
      method: [{ text: `Peak temperatures are those at the largest distance of the DSC curve from a linear baseline between the limits of the peak. Extrapolated onset temperatures are where the tangent at the steepest point of the leading edge of the peak intersects this baseline. ${unit === "W/g" ? "Enthalpies" : "Heats"} were obtained by integrating the heat flow above or below the baseline over time.`, cites: [CITE.iso3] }],
    };
  }

  function glassSteps(g: Glass): Part {
    const cp = capacity(g.step, c.rate);
    const results: Report["results"] = [
      { name: "Glass transition T_{g}", value: degrees(g.middle), note: "the midpoint, half-way up the step" },
      { name: "Onset and end", value: `${degrees(g.onset)} and ${degrees(g.end)}`, ...(c.down && { note: "it was cooled, so it began on the warmer side" }) },
      { name: "Inflection point", value: degrees(g.steepest) },
      ...(c.perGram ? [{ name: "Step in the heat capacity \u0394c_{p}", value: `${full(cp, 2)} J/(g \u00b7 K)` }] : [{ name: "Step in the heat flow", value: withUnit(g.step, unit, 3) }]),
    ];
    steps.push(
      `${by}Straight lines were fitted to the curve before and after the step, to the outer sixths of the part from ${degrees(g.from)} to ${degrees(g.to)}.`,
      `The curve is half-way between both lines at T_{g} = ${degrees(g.middle)}. There they are ${withUnit(g.step, unit, 3)} apart.`,
      `The curve is steepest at ${degrees(g.steepest)}. The tangent there meets the two lines at ${degrees(g.onset)} and ${degrees(g.end)}.`,
    );
    if (c.perGram) steps.push(`Step in the heat capacity: \u0394c_{p} = \u0394\u03a6/\u03b2 = ${withUnit(g.step, unit, 3)} / ${figure(c.rate / 60, 3)} K/s = ${full(cp, 2)} J/(g \u00b7 K).`);
    const own: string[] = [];
    if (g.aged > 0.15 && !(c.perGram && cp < 0.05)) own.push("The curve goes past the line after the step and comes back. A sample does this when it was kept for a while below its glass transition, or cooled more slowly than it is heated now. Heat it past the transition, cool it and heat it again to see the step alone.");
    const after = ((c.down ? c.x[c.x.length - 1] - g.middle : g.middle - c.x[0]) * 60) / c.rate;
    if (after < 150) own.push(`This step comes only ${Math.round(after)} s after the start, while the calorimeter may still be settling. That can shift it, and make the step too small. Begin the next run about 50 \u00b0C ${c.down ? "above" : "below"} it.`);
    if (g.to - g.from > 60) own.push("This step is wide, so its place depends on where the two lines are drawn. Drag across it to try other ends.");
    if (c.perGram && cp < 0.05) own.push("This step is very small. It may be a bend of the baseline.");
    return {
      results,
      cautions: own,
      sources: [CITE.iso2, CITE.ictac],
      said: [`the glass transition${r.name ? ` (${r.name})` : ""} on ${c.down ? "cooling" : "heating"} at ${pace} is at ~{T}_{g} = ${degrees(g.middle)}${c.perGram ? `, with a change in heat capacity \u0394~{c}_~{p} of ${full(cp, 2)} J g^{\u22121} K^{\u22121}` : ""}`],
      method: [{ text: `Glass transition temperatures are midpoint temperatures (half-step height), at which the DSC curve is half-way between the extrapolated baselines before and after the step.`, cites: [CITE.iso2] }],
    };
  }
}
