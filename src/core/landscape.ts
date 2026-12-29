import { crop, extremes, gridOf, median, onAxes, rowOf, turned, type Grid } from "./grid";
import { italics } from "./ink";
import { list } from "./labels";
import { noiseBefore } from "./peak";
import type { Points } from "./process";
import { gapsIn, unrecorded } from "./map";
import { RAMAN, ridge, scatterAt, scatterIn, bridged, summits, without, type Crest, type Scatter, type Summit } from "./scan";
import { CITE } from "./sources";
import { UNITS, type What } from "./series";
import type { Kind, XUnit } from "./types";
import { convertX, HC_EV_NM, isPhoton, jacobian } from "./units";
import { figure, minus, NO_TOP, position, type Report } from "./working";

/* Many spectra together as one landscape of heights: what is done to them before they are drawn as a map or in 3D. */

/** What differs from one spectrum to the next. */
export type Differs = "excitation" | "emission" | What;

export interface Asked {
  /**
   * The spectra, with x ascending in the unit `own`, where each stands on the other axis, its readings before anything was done to
   * them, and over how many it was smoothed.
   */
  rows: (Points & { at: number; recorded?: Float64Array; smooth?: number })[];
  kind: Kind;
  /** nm for light, and otherwise the unit that the spectra came in. */
  own: XUnit;
  what: Differs;
  /** Of what differs, for a series that isn't one of wavelengths. */
  unit: string;
  /** The unit of the axis along the spectra, and of both axes for a scan. */
  shown: XUnit;
  /** Leave scattered light out, bridge it with straight lines, or show it. */
  light: "cut" | "fill" | "show";
  /** Half the width of what is left out, in nm. Without one it is measured. */
  half?: number;
  /** A solvent whose Raman line is left out as well. */
  raman?: string;
  heights: "recorded" | "max" | "each";
  log: boolean;
  /** The height at the top of the scale. */
  top?: number;
  /** Heights run to both sides of zero on the scale. */
  signed?: boolean;
  /** The parts to show, in the units `own` and `unit`. */
  along?: [number, number];
  over?: [number, number];
  /** What differs goes along the horizontal axis. */
  swap: boolean;
}

export interface Landscape {
  /** As drawn, with gaps closed. */
  grid: Grid;
  /** The same with gaps where scattered light was cut out. */
  open: Grid;
  /** Areas to leave white, in the units of the axes. */
  blank: [number, number][][];
  /** Readings are missing inside the spectra, as where somebody cut scattered light out already. */
  gaps: boolean;
  range: [number, number];
  scatter: Scatter[];
  /** Scattered light was found, and is drawn because that was asked for. */
  bright: boolean;
  /** In nm, or the unit of the spectra, with x along them for emission spectra. */
  tops: Peak[];
  /** Where a place in those units is on the axes. */
  place(x: number, y: number): [number, number];
  /** And back. */
  back(x: number, y: number): [number, number];
  /** Heights as recorded, in the same units. */
  recorded: Grid;
  crest: Crest[];
}

/** A maximum of a scan, with the energy in eV at which its emission is highest. Without one, it has no top of its own per eV. */
export interface Peak extends Summit {
  energy?: number;
}

/** An excitation scan has a spectrum of excitation for each wavelength of emission, and is turned so that emission goes along x. */
const isScan = (what: Differs): what is "excitation" | "emission" => what === "excitation" || what === "emission";

/** The heights of each row, or of each column, divided by the highest of them. */
function eachToOne(g: Grid, by: Grid, columns: boolean): [Grid, Grid] {
  if (columns) return eachToOne(turned(g), turned(by), false).map(turned) as [Grid, Grid];
  const nx = g.x.length;
  const [a, b] = [g.z.slice(), by.z.slice()];
  for (let j = 0; j < g.y.length; j++) {
    const top = extremes({ z: rowOf(by, j).y })[1];
    for (let i = j * nx; i < (j + 1) * nx; i++) [a[i], b[i]] = top > 0 ? [a[i] / top, b[i] / top] : [NaN, NaN];
  }
  return [{ ...g, z: a }, { ...by, z: b }];
}

/** The heights that a scale runs between. */
function rangeOf(open: Grid, o: Pick<Asked, "kind" | "log" | "top" | "signed" | "heights">): [number, number] {
  const [low, high] = extremes(open);
  if (!Number.isFinite(low)) return [0, 1];
  const top = o.top !== undefined && o.top > 0 ? o.top : high;
  if (o.log) {
    // three decades, but not down to where a detector only gives noise
    const up = Array.from(open.z).filter((v) => v > 0).sort((a, b) => a - b);
    return top > 0 && up.length ? [Math.max(top / 1000, Math.min(up[Math.floor(0.02 * up.length)], top / 10)), top] : [0.1, 1];
  }
  if (o.signed && low < 0) return ((m) => [-m, m])(o.top !== undefined && o.top > 0 ? o.top : Math.max(-low, high));
  // light and absorption start from nothing, and other quantities can start anywhere
  const bottom = ["emission", "excitation", "absorption"].includes(o.kind) && high > 0 && low > -0.2 * high ? 0 : low;
  return top > bottom ? [bottom, top] : [bottom, bottom + (Math.abs(bottom) || 1)];
}

/** Why there is nothing to draw, or the landscape. */
export function layOut(o: Asked): Landscape | string {
  const scan = isScan(o.what);
  const raw = gridOf(o.rows);
  if (raw.x.length < 3 || raw.y.length < 3) return raw.y.length && raw.y.length < o.rows.length ? "At least three of the spectra have to differ in what is typed for them." : "This needs at least three spectra.";
  const whole = o.what === "emission" ? turned(raw) : raw;
  const scatter: Scatter[] = [];
  const found = scan ? scatterIn(whole) : [];
  if (scan && o.light !== "show") {
    const typed = o.half !== undefined && o.half > 0 ? o.half : undefined;
    scatter.push(...(typed ? (["first", "second", ...found.map((s) => s.of)] as const).filter((of, i, all) => all.indexOf(of) === i).map((of) => ({ of, half: typed })) : found));
    const r = o.raman && RAMAN[o.raman];
    if (r) scatter.push({ of: "raman", shift: r.shift, half: scatter[0]?.half ?? 8 });
  }
  const cut = without(whole, scatter);
  // which part to show: `along` goes with the spectra, and those of an excitation scan stand on their side here
  const [xs, ys] = o.what === "emission" ? [o.over, o.along] : [o.along, o.over];
  const part = (g: Grid) => crop(g, xs, ys);
  let [open, closed] = [part(cut), part(bridged(cut, whole))];
  if (open.x.length < 2 || open.y.length < 2) return "Nothing was recorded in this part.";
  const recorded = o.light === "cut" ? open : closed;
  if (extremes(open)[1] === -Infinity) return "Nothing is left of the spectra without the scattered light. Type a smaller width for it, or show it.";

  // emission recorded per nm becomes emission per eV
  const light = scan || o.kind === "emission";
  if (light && isPhoton(o.own) && o.shown !== "nm") {
    const id = (v: number) => v;
    const times = (v: number) => jacobian(v, "nm", o.shown);
    [open, closed] = [onAxes(open, id, id, times), onAxes(closed, id, id, times)];
  }
  if (o.heights === "each") [closed, open] = eachToOne(closed, open, o.what === "emission");
  if (o.heights === "max") {
    const top = extremes(open)[1];
    if (top > 0) [open, closed] = [open, closed].map((g) => ({ ...g, z: g.z.map((v) => v / top) }));
  }
  // scattered light is no maximum of the emission, whether it is shown or not
  const strays = o.light === "show" ? found : scatter;
  const inBand = (x: number, y: number) => strays.some((s) => Math.abs(x - scatterAt(s, y)) <= s.half);
  // where light of half the wavelength goes in as well, it is what excites all that comes out at a shorter wavelength than the excitation
  const stokes = (g: Grid): Grid => (strays.some((s) => s.of === "half") ? { ...g, z: g.z.map((v, k) => (g.x[k % g.x.length] < g.y[Math.floor(k / g.x.length)] ? NaN : v)) } : g);
  // and none where nothing was recorded
  const near = (all: Float64Array, v: number) => all.reduce((best, q, i) => (Math.abs(q - v) < Math.abs(all[best] - v) ? i : best), 0);
  const read = (x: number, y: number) => Number.isFinite(whole.z[near(whole.y, y) * whole.x.length + near(whole.x, x)]);
  const real = (all: Summit[]) => all.filter((s) => !inBand(s.x, s.y) && read(s.x, s.y));
  // neighbours in a spectrum hardly differ after smoothing, so the noise is taken as it was before
  const rough = o.what === "emission" ? 1 : Math.max(...o.rows.map((r) => noiseBefore(r.smooth ?? 1)));
  const highest = real(summits(stokes(closed), undefined, rough));
  // emission per eV is highest at a longer wavelength than emission per nm, by more the broader the band is
  const id = (v: number) => v;
  const perEnergy = !scan ? [] : o.shown === "nm" ? real(summits(stokes(onAxes(part(bridged(cut, whole)), id, id, (v) => jacobian(v, "nm", "eV"))), undefined, rough)) : highest;
  const tops = highest.map((s): Peak => {
    const same = perEnergy.filter((q) => Math.abs(q.y - s.y) < 0.05 * s.y && q.x > 0.98 * s.x && q.x < 1.1 * s.x).sort((a, b) => Math.abs(a.x - s.x) - Math.abs(b.x - s.x))[0];
    return { ...s, ...(same && { energy: convertX(same.x, "nm", "eV") }) };
  });

  /* ---------- on the axes of the figure ---------- */

  const change = (v: number, there: boolean) => (o.own === o.shown || !isPhoton(o.own) || !isPhoton(o.shown) ? v : there ? convertX(v, o.own, o.shown) : convertX(v, o.shown, o.own));
  const other = (v: number, there: boolean) => (scan ? change(v, there) : v);
  const [toX, toY] = o.what === "emission" ? [other, change] : [change, other];
  const place = (x: number, y: number): [number, number] => ((p) => (o.swap ? [p[1], p[0]] : p))([toX(x, true), toY(y, true)] as [number, number]);
  const back = (x: number, y: number): [number, number] => ((p) => [toX(p[0], false), toY(p[1], false)])(o.swap ? [y, x] : [x, y]) as [number, number];
  const drawn = (g: Grid) => ((h) => (o.swap ? turned(h) : h))(onAxes(g, (v) => toX(v, true), (v) => toY(v, true)));

  const [y0, y1] = [closed.y[0], closed.y[closed.y.length - 1]];
  const steps = Array.from({ length: 81 }, (_, i) => y0 + (i * (y1 - y0)) / 80);
  const bands = o.light === "cut" ? scatter.map((s) => [...steps.map((y): [number, number] => [scatterAt(s, y) - s.half, y]), ...[...steps].reverse().map((y): [number, number] => [scatterAt(s, y) + s.half, y])]) : [];
  const [x0, x1] = [closed.x[0], closed.x[closed.x.length - 1]];
  const inside = bands.filter((b) => b.some(([x]) => x > x0 && x < x1));
  const holes = gapsIn(part(whole));
  const blank = [...inside.map((b) => b.map(([x, y]): [number, number] => [Math.min(Math.max(x, x0), x1), y])), ...unrecorded(closed), ...(o.light === "fill" ? [] : holes)].map((b) => b.map(([x, y]) => place(x, y)));
  return { grid: drawn(closed), open: drawn(open), blank, gaps: holes.length > 0, range: rangeOf(open, o), scatter, bright: o.light === "show" && found.length > 0, tops, place, back, recorded, crest: ridge(stokes(without(open, strays)), undefined, rough) };
}

/* ---------- words ---------- */

export const DIFFERS: [Differs, string][] = [["excitation", "Excitation wavelength"], ["emission", "Emission wavelength"], ["concentration", "Concentration"], ["time", "Time"], ["ph", "pH"], ["temperature", "Temperature"], ["other", "Something else"]];

/** The title of the axis for what differs, or for the light of a scan. */
export function axisTitle(what: Differs, unit: string, shown: XUnit, title = ""): string {
  if (what === "excitation" || what === "emission") {
    const which = what === "excitation" ? "Excitation" : "Emission";
    return shown === "nm" ? `${which} wavelength (nm)` : shown === "eV" ? `${which} energy (eV)` : `${which} wavenumber (cm^{\u22121})`;
  }
  if (what === "ph") return "pH";
  if (what === "other") return title || "Spectrum";
  return `${DIFFERS.find(([w]) => w === what)![1]}${unit && ` (${unit})`}`;
}

export const unitsOf = (what: Differs): string[] => (isScan(what) ? [""] : UNITS[what]);

const HC = HC_EV_NM.toFixed(2);
const round = (v: number, d: number) => Number(v.toFixed(d));
const span = (v: number[], digits: number) => `${round(v[0], digits)} to ${round(v[v.length - 1], digits)}`;

/** "every 10 nm" where the steps are even. */
function stepOf(y: ArrayLike<number>): string {
  const step = (y[y.length - 1] - y[0]) / (y.length - 1);
  return Array.from(y).every((v, i) => Math.abs(v - y[0] - i * step) < 0.02 * step) ? ` in steps of ${round(step, 2)} nm` : "";
}

const NAMES: Record<Scatter["of"], string> = { first: "the excitation wavelength", second: "twice the excitation wavelength", third: "three times the excitation wavelength", half: "half the excitation wavelength", raman: "the Raman line of the solvent" };
/** What kind of scattered light that is. */
const RAYS: Record<Scatter["of"], string> = { first: "first-order Rayleigh", second: "second-order Rayleigh", third: "third-order Rayleigh", half: "excitation light of half the wavelength", raman: "solvent Raman" };

const light = (k: Kind) => k === "emission" || k === "excitation" || k === "other";

export interface Told {
  name: string;
  simulated: boolean;
  smooth?: number;
}

/** The maximum of a scan to speak of: the highest one inside it, because at the edge only the flank of one may have been recorded. */
export const mainTop = ({ tops }: Pick<Landscape, "tops">): Peak => tops.find((t) => !t.edgeX && !t.edgeY) ?? tops[0];

/** The two spectra whose maxima differ most clearly, and how far apart noise alone can put them. If none differ clearly, those furthest apart. */
function furthest(crest: Crest[]): { a: Crest; b: Crest; noise: number; moves: boolean } {
  // a real move goes on from one spectrum to the next. How far each maximum lies off its neighbours shows how large the errors are
  const off = crest.slice(1, -1).map(({ x, error }, k) => Math.abs(x - (crest[k].x + crest[k + 2].x) / 2) / Math.hypot(error, crest[k].error / 2, crest[k + 2].error / 2));
  const least = 3 * Math.max(1, 1.4826 * median(off));
  const most = (all: Crest[], by: (apart: number, noise: number) => number) =>
    all.flatMap((a) => all.filter((b) => b.x >= a.x).map((b) => ({ a, b, noise: least * Math.hypot(a.error, b.error) }))).reduce((p, q) => (by(q.b.x - q.a.x, q.noise) > by(p.b.x - p.a.x, p.noise) ? q : p));
  // a single maximum can be far off by chance, so each is taken as the middle one of three neighbours
  const calm = crest.map((_, k) => crest.slice(Math.min(Math.max(k - 1, 0), crest.length - 3)).slice(0, 3).sort((a, b) => a.x - b.x)[1]);
  const clear = most(calm, (apart, noise) => apart - noise);
  const moves = clear.b.x - clear.a.x > clear.noise + 0.05;
  return { ...(moves ? clear : most(crest, (apart) => apart)), moves };
}

/** What the landscape says, as a report. */
export function landscapeReport(l: Landscape, o: Asked, t: Told): Report | null {
  if (!l.tops.length) return null;
  const scan = isScan(o.what);
  const top = scan ? mainTop(l) : l.tops[0];
  const out: Report = { results: [], steps: [], cautions: [], sources: [], written: { result: "", method: [] } };
  // all of the scan, and not only the part on the figure
  const ys = [...new Set(o.rows.map((r) => r.at))].sort((a, b) => a - b);
  const highest = (values: number[]) => values.reduce((a, b) => (b > a ? b : a), -Infinity);
  const most = highest(o.rows.flatMap((r) => Array.from(r.y)));
  // readings at the limit of the detector are alike only as they were recorded
  const recorded = o.rows.flatMap((r) => Array.from(r.recorded ?? r.y));
  const limit = highest(recorded);
  const same = recorded.filter((v) => v === limit).length;
  const smoothed = t.smooth ? [{ text: `Each spectrum was smoothed with a Savitzky\u2013Golay filter over ${t.smooth} readings before that.`, cites: [CITE.savitzky] }] : [];
  if (!scan) {
    const unit = o.unit && ` ${o.unit}`;
    const at = (v: number) => `${o.what === "ph" ? "pH " : ""}${figure(v)}${unit}`;
    const own = o.own === "nm" ? " nm" : o.own === "cm-1" || o.own === "raman" ? " cm^{\u22121}" : "";
    const where = (v: number) => `${position(v, o.own)}${own}`;
    out.results.push({ name: "Highest point", value: where(top.x), note: `at ${at(top.y)}` });
    out.steps.push(`The highest point of the ${o.rows.length} spectra is at ${where(top.x)}, ${at(top.y)}.`);
    if (l.crest.length > 2) {
      const [a, b] = [l.crest[0], l.crest[l.crest.length - 1]];
      const moved = round(b.x, 1) - round(a.x, 1);
      out.results.push({ name: "The highest point of each spectrum goes", value: `from ${position(a.x, o.own)} to ${where(b.x)}`, note: `from ${at(a.y)} to ${at(b.y)}` });
      if (o.own === "nm") out.steps.push(`It is at ${position(a.x, o.own)} nm for ${at(a.y)} and at ${position(b.x, o.own)} nm for ${at(b.y)}, so it moves by ${round(b.x, 1).toFixed(1)} \u2212 ${round(a.x, 1).toFixed(1)} = ${moved.toFixed(1).replace("-", "\u2212")} nm.`);
    }
    if (top.edgeX) out.cautions.push(`The highest point is where the spectra end, at ${where(top.x)}. The real maximum can lie outside them.`);
    if (light(o.kind) && same >= 5 && limit > 0) out.cautions.push(`${same} readings have the same highest value, ${figure(limit, 5)}, so the detector was at its limit there. Heights around them mean nothing.`);
    if (o.kind === "absorption" && o.own === "nm" && most > 2) out.cautions.push(`The absorbance goes up to ${figure(most, 3)}. Above about 2, stray light makes most instruments read too low.`);
    out.written = { result: `${t.name}: maximum at ${where(top.x)} and ${at(top.y)}.`, method: smoothed.map((s) => ({ ...s, text: s.text.replace(" before that", "") })) };
    return out;
  }

  /* ---------- a scan of excitation and emission ---------- */

  const [ex, em] = [round(top.y, 1), round(top.x, 1)];
  const [high, low] = [round(HC_EV_NM / ex, 4), top.energy && round(top.energy, 4)];
  const beyond = l.tops[0] !== top && l.tops[0];
  out.results.push({ name: beyond ? "Highest inside the map" : "Highest at", value: `${ex.toFixed(1)} / ${em.toFixed(1)} nm`, note: "excitation / emission" });
  out.results.push({ name: "Difference", value: minus(`${(em - ex).toFixed(1)} nm`), note: low ? minus(`${Math.round(1000 * (high - low))} meV`) : undefined });
  out.steps.push(
    `The highest point${beyond ? " that isn\u2019t at the edge" : ""} is at an excitation wavelength of ${ex.toFixed(1)} nm and an emission wavelength of ${em.toFixed(1)} nm. It is the top of a parabola through the readings around it.`,
    minus(`In wavelength: ${em.toFixed(1)} \u2212 ${ex.toFixed(1)} = ${(em - ex).toFixed(1)} nm.`),
    `In energy, the excitation is at hc/\u03bb = ${HC} / ${ex.toFixed(1)} = ${high.toFixed(4)} eV. Emission is rescaled for energy first (each reading \u00d7 \u03bb^{2}/hc). ${low ? minus(`It then peaks at ${low.toFixed(4)} eV, and ${high.toFixed(4)} \u2212 ${low.toFixed(4)} = ${(high - low).toFixed(4)} eV.`) : `${NO_TOP} So no difference in energy is given.`}`,
    "This is a Stokes shift only where the excitation maximum is the lowest absorption band.",
  );
  // a top beside a gap has no error to go by
  const crest = l.crest.filter((c) => Number.isFinite(c.error));
  if (crest.length > 3) {
    const apart = furthest(crest);
    const [lo, hi] = [round(apart.a.x, 1), round(apart.b.x, 1)];
    const [a, b] = [crest[0].y, crest[crest.length - 1].y];
    out.results.push({ name: "Emission maximum", value: lo === hi ? `${lo.toFixed(1)} nm` : `${lo.toFixed(1)} to ${hi.toFixed(1)} nm`, note: `for excitation from ${round(a, 1)} to ${round(b, 1)} nm` });
    out.steps.push(`Each emission spectrum that reaches a tenth of the highest point has its own maximum. ${lo === hi ? `They are all at ${lo.toFixed(1)} nm.` : `They differ by ${apart.moves ? "" : "up to "}${hi.toFixed(1)} \u2212 ${lo.toFixed(1)} = ${(hi - lo).toFixed(1)} nm, and noise alone can make up ${figure(apart.noise, 2)} nm. ${apart.moves ? "A maximum that moves with the excitation wavelength means that there is more than one kind of emitter, or dots of many sizes." : "So this doesn\u2019t show that the maximum moves with the excitation wavelength."}`}`);
  }
  if (l.scatter.length) out.steps.push(`Scattered light was ${o.light === "cut" ? "left out" : "replaced by straight lines between the readings on either side"} within ${list(l.scatter.map((s) => `${round(s.half, 1)} nm of ${NAMES[s.of]}`))}.`);
  if (l.bright) out.steps.push("Scattered light is shown on the map. It isn\u2019t counted as a maximum.");
  if (l.gaps) out.steps.push(`The file has gaps in the spectra, as where scattered light was cut out before it was saved. ${o.light === "fill" ? "They are bridged by straight lines." : "They are left white."}`);
  out.steps.push("The heights aren\u2019t corrected for light that the sample itself absorbs, the inner filter effect. It lowers them where the absorbance is above about 0.1.");

  if (beyond) out.cautions.push(`The map is ${figure(beyond.height / top.height, 2)} times as high at its edge, at ${beyond.y.toFixed(1)} / ${beyond.x.toFixed(1)} nm, so its highest maximum can lie outside it.`);
  if (l.tops.some((s) => s.x < s.y)) out.cautions.push("For some maxima, light comes out at a shorter wavelength than it goes in. That is real only for upconversion. Otherwise it is due to light of half the wavelength, which the instrument lets through as well.");
  if (top.edgeY) out.cautions.push(`The highest point is at the edge of the map, where the excitation is ${ex.toFixed(1)} nm. The real maximum can lie outside it.`);
  if (top.edgeX) out.cautions.push(`The highest point is at the edge of the map, where the emission is ${em.toFixed(1)} nm. The real maximum can lie outside it.`);
  const near = l.scatter.find((s) => Math.abs(top.x - scatterAt(s, top.y)) < s.half + 20);
  if (near) out.cautions.push(`Scattered light at ${NAMES[near.of]} was removed right beside the highest point, which can move it by some nm.`);
  if (same >= 5 && limit > 0) out.cautions.push(`${same} readings have the same highest value, ${figure(limit, 5)}, so the detector was at its limit there. ${o.light === "show" ? "Heights around them mean nothing." : "If they are in a band and not in scattered light, its height and its maximum are wrong."}`);

  const spectra = o.what === "excitation" ? `${o.rows.length} emission spectra, recorded for excitation from ${span(ys, 1)} nm${stepOf(ys)}` : `${o.rows.length} excitation spectra, recorded for emission from ${span(ys, 1)} nm${stepOf(ys)}`;
  const shown = l.scatter.length ? [{ text: `Scattered light (${list(l.scatter.map((s) => RAYS[s.of]))}) was ${o.light === "cut" ? "removed" : "replaced by linear interpolation"} within ${list(l.scatter.map((s) => `\u00b1${round(s.half, 1)} nm of ${NAMES[s.of]}`))}.`, cites: [o.light === "cut" ? CITE.zepp : CITE.bahram] }] : [];
  out.written = {
    result: `${t.name}: emission maximum at an excitation wavelength of ${ex.toFixed(1)} nm and an emission wavelength of ${em.toFixed(1)} nm.`,
    method: [
      { text: `The excitation\u2013emission map was assembled from ${spectra}.` },
      ...smoothed.map((s) => ({ ...s, text: s.text.replace("before that", "first") })),
      ...shown,
      ...(o.shown === "nm" ? [] : [{ text: `Wavelengths were converted to ${o.shown === "eV" ? `photon energies with ${italics("E = hc/\u03bb")}` : "wavenumbers"}, and the emission intensities multiplied by ${italics(o.shown === "eV" ? "\u03bb^{2}/hc" : "\u03bb^{2}")} for that axis (Jacobian conversion).`, cites: [CITE.mooney] }]),
    ],
  };
  if (l.scatter.length) out.sources.push(o.light === "cut" ? CITE.zepp : CITE.bahram);
  out.sources.push(CITE.mooney);
  return out;
}

const SPECTRA: Partial<Record<Kind, string>> = { emission: "Emission", excitation: "Excitation", absorption: "Absorption", cd: "Circular dichroism (CD)", g: "g-Factor", transmittance: "Transmittance", reflectance: "Reflectance" };
const SEVERAL: Partial<Record<Differs, string>> = { concentration: "concentrations", time: "times", ph: "pH values", temperature: "temperatures" };

/** The name of a maximum on the figure, in the unit of its axes: excitation and emission for a scan. */
export function labelOf(t: Summit, o: Asked): string {
  const own = (u: XUnit) => (u === "nm" ? " nm" : u === "eV" ? " eV" : u === "cm-1" || u === "raman" ? " cm\u207b\u00b9" : "");
  if (!isScan(o.what)) return `${position(isPhoton(o.own) && isPhoton(o.shown) ? convertX(t.x, o.own, o.shown) : t.x, o.shown)}${own(o.shown)}`;
  // no more figures than a map can be read to
  const one = (nm: number) => (o.shown === "nm" ? nm.toFixed(0) : o.shown === "eV" ? convertX(nm, "nm", "eV").toFixed(2) : String(Math.round(convertX(nm, "nm", o.shown) / 100) * 100));
  return `${one(t.y)} / ${one(t.x)}${own(o.shown)}`;
}

/** What to write under it, with the gaps of the usual caption. */
export function landscapeCaption(l: Landscape, o: Asked, style: "map" | "surface" | "lines", marked: boolean, title = ""): string {
  const scan = isScan(o.what);
  const ys = o.what === "emission" ? l.recorded.x : l.recorded.y;
  const ends = `${figure(ys[0])} to ${figure(ys[ys.length - 1])}`;
  const over = scan ? `${o.what} from ${ends} nm` : o.what === "other" ? (title ? `${title} from ${ends}` : `spectra ${ends}`) : `${SEVERAL[o.what]} from ${ends}${o.unit && ` ${o.unit}`}`;
  const kind = SPECTRA[o.kind];
  const what = style === "lines" ? (kind ? `${kind} spectra` : "Spectra") : `${scan ? "Excitation\u2013emission" : (kind ?? "Spectral")} ${style}`;
  const out = [`${what} of [sample] in [solvent]${scan && style !== "lines" ? "" : `, for ${over}`}.`];
  if (o.heights === "max") out.push("Heights are normalised to the maximum.");
  if (o.heights === "each") out.push("Each spectrum is normalised to its maximum.");
  if (o.log) out.push("The scale of heights is logarithmic.");
  if (l.scatter.length) out.push(o.light === "cut" ? `${style === "map" ? "White bands" : "Gaps"}: scattered light removed.` : "Scattered light was replaced by linear interpolation.");
  else if (l.gaps) out.push(o.light === "fill" ? "Gaps in the readings were filled by linear interpolation." : "Nothing was recorded in the white areas.");
  const [light, unit] = o.shown === "nm" ? ["wavelengths", "nm"] : o.shown === "eV" ? ["energies", "eV"] : ["wavenumbers", "cm^{\u22121}"];
  if (marked && l.tops.length) out.push(l.tops.length > 1 ? `Labels give the ${scan ? `excitation and emission ${light} of the maxima, in ${unit}` : "positions of the maxima"}.` : `The label gives the ${scan ? `excitation and emission ${light.slice(0, -1).replace(/ie$/, "y")} of the maximum, in ${unit}` : "position of the maximum"}.`);
  return out.join(" ");
}
