import type { FigureLabel, Series } from "../core/figure";
import { impedanceFor, impedanceOf, phaseOf, sizeOf, smoothly, type CircuitFit, type Impedance } from "../core/impedance";
import { circuitText, hertz } from "../core/impeded";
import { italics } from "../core/ink";
import { list, unitNow } from "../core/labels";
import { pale } from "../core/palette";
import type { Trace } from "../core/trace";
import type { XUnit } from "../core/types";
import { GAPS } from "../core/writeup";
import type { View } from "./panel";

/* Impedance spectra on the figure: in their plane (Nyquist), or their size and phase against the frequency (Bode). */

/** A circuit fitted to a spectrum on the figure, and the readings that it was fitted to. */
export interface FittedSpectrum {
  t: Trace;
  fit: CircuitFit;
  used: Impedance;
}

export interface ImpedancesHost {
  /** Traces of the group at hand that are plotted. */
  shown(): Trace[];
  look(t: Trace): { color: string; dash: string };
  value(id: string): string;
  on(id: string): boolean;
  /** "ohm" for the plane and "Hz" for the frequencies. */
  unit(): XUnit;
  range(): [number, number] | undefined;
  height(): [number, number] | undefined;
  /** Show these parts of the two axes of the plane, or all of it. */
  zoom(x: [number, number] | undefined, y: [number, number] | undefined): void;
  /** How long both axes are. */
  span(): { x: number; y: number } | null;
  /** The fits to draw, while the tool for them is open. */
  fits(): FittedSpectrum[];
  /** The part that is fitted, where the user set one. */
  part(): [number, number] | undefined;
  /** Does dragging choose what is fitted? */
  fitting(): boolean;
  /** A reading was clicked. */
  pointed(t: Trace, f: number): void;
}

/** What impedances can be given in, by the names of the choices. */
export const OHMS: Record<string, { by: number; text: string }> = { m: { by: 1e-3, text: "m\u03a9" }, "1": { by: 1, text: "\u03a9" }, k: { by: 1e3, text: "k\u03a9" }, M: { by: 1e6, text: "M\u03a9" }, G: { by: 1e9, text: "G\u03a9" } };

const plain = (s: string) => s.replace(/[_^]\{([^{}]*)\}/g, "$1");
const number = (v: number) => String(Number(v.toPrecision(4))).replace("-", "\u2212");
/** Beyond this share of the plot from the pointer, a reading isn\u2019t the one that is meant. */
const NEAR = 0.07;
const CLICKED = 0.03;

export function createImpedances(host: ImpedancesHost) {
  const usable = () => host.shown().filter((t) => t.kind === "eis" && impedanceOf(t));
  const inPlane = () => host.unit() !== "Hz";
  const areaOf = (all: Trace[]) => [...new Set(all.map((t) => (unitNow(t) === "ohm cm2" ? " cm^{2}" : "")))];

  /** What the numbers on the axes of the plane are divided by. */
  function per(): number {
    const chosen = host.value("ohms");
    if (Object.hasOwn(OHMS, chosen)) return OHMS[chosen].by;
    let top = 0;
    for (const t of usable()) for (const a of [t.x, t.y]) for (const v of a) if (Math.abs(v) > top) top = Math.abs(v);
    return !(top > 0) || (top >= 1 && top < 1e4) ? 1 : top < 1 ? 1e-3 : top < 1e7 ? 1e3 : top < 1e10 ? 1e6 : 1e9;
  }

  /** Points unless the user wants lines, since each reading is a measurement of its own. */
  const marksOf = (t: Trace): Series["marks"] => {
    const chosen = t.style?.marks ?? host.value("marks");
    return chosen === "line" ? undefined : chosen === "both" ? "both" : "points";
  };
  const styled = (t: Trace, i: number) => ({ ...host.look(t), marks: marksOf(t), width: t.style?.width, shape: t.style?.shape ?? i, hollow: t.style?.hollow });

  /** Readings that a fit left out are drawn in a light shade of their colour. */
  function parts(t: Trace, z: Impedance, fits: FittedSpectrum[]): { at: number[]; out: number[] } {
    const mine = fits.find((q) => q.t === t);
    const all = [...z.f.keys()];
    if (!mine) return { at: all, out: [] };
    const used = new Set(mine.used.f);
    return { at: all.filter((i) => used.has(z.f[i])), out: all.filter((i) => !used.has(z.f[i])) };
  }
  const take = (v: Float64Array, at: number[]) => Float64Array.from(at, (i) => v[i]);
  const black = "#191919";

  function view(): View | null {
    const of = usable();
    if (!of.length) return null;
    const all = of.map((t, i) => ({ t, i, z: impedanceOf(t)!, made: styled(t, i) }));
    const fits = host.fits().filter((q) => of.includes(q.t));
    const units = areaOf(of);
    const warning = units.length > 1 ? "Some of these spectra are for each cm\u00b2 of the electrode and others aren\u2019t, so they can\u2019t be compared. Type the area of the electrode under \u201cPrepare the data\u201d." : undefined;
    const common = { from: of, ownUnit: true, warning };
    return { ...common, ...(inPlane() ? plane(all, fits, units) : waves(all, fits, units)) };
  }
  type Spectrum = { t: Trace; i: number; z: Impedance; made: ReturnType<typeof styled> };

  /** "from 0.1 Hz to 100 kHz" */
  function over(all: Spectrum[]): string {
    const [lo, hi] = [Math.min(...all.map(({ z }) => z.f[z.f.length - 1])), Math.max(...all.map(({ z }) => z.f[0]))];
    return `from ${hertz(lo)} to ${hertz(hi)}`;
  }
  function saysFits(fits: FittedSpectrum[], left: boolean): string {
    if (!fits.length) return "";
    const one = [...new Set(fits.map((q) => italics(circuitText(q.fit.circuit))))];
    return ` ${fits.length > 1 ? "The lines are fits" : "The line is a fit"} with the equivalent circuit${one.length > 1 ? "s" : ""} ${list(one)}.${left ? ` Pale points were excluded from the fit${fits.length > 1 ? "s" : ""}.` : ""}`;
  }

  /* ---------- the plane ---------- */

  function plane(all: Spectrum[], fits: FittedSpectrum[], units: string[]): Omit<View, "from"> {
    const by = per();
    const name = Object.values(OHMS).find((o) => o.by === by)!.text;
    const title = (s: string) => `${s} (${units.length > 1 ? "mixed units" : `${name}${units[0]}`})`;
    const series: Series[] = all.flatMap(({ t, z, made }) => {
      const { at, out } = parts(t, z, fits);
      const up = z.im.map((v) => -v);
      const some = (which: number[]) => ({ x: take(z.re, which), y: take(up, which), beside: { name: "frequency", title: "Frequency (Hz)", values: take(z.f, which) } });
      return [
        ...(at.length ? [{ label: t.name, ...made, ...some(at) }] : []),
        ...(out.length ? [{ label: at.length ? `${t.name}, left out` : t.name, ...made, color: pale(made.color), ...(made.marks === "points" ? {} : { marks: "points" as const }), unnamed: at.length > 0, ...some(out) }] : []),
      ];
    });
    for (const { t, fit, used } of fits) {
      const q = impedanceFor(fit.circuit, fit.values, smoothly(used));
      series.push({ label: fits.length > 1 ? `${t.name}, fit` : "Fit", color: fits.length > 1 ? host.look(t).color : black, dash: "", x: q.re, y: q.im.map((v) => -v), unnamed: fits.length > 1 });
    }
    const ends = (of: (z: Impedance) => Float64Array): [number, number] => [Math.min(...all.flatMap(({ z }) => [...of(z)])), Math.max(...all.flatMap(({ z }) => [...of(z)]))];
    const [x, y] = [ends((z) => z.re), ends((z) => z.im.map((v) => -v))];
    const wide = x[1] - x[0] || Math.abs(x[1]) || 1;
    // the resistance before the first arc shows as its distance from zero, unless that would take most of the figure
    const from = x[0] >= 0 && x[0] < wide ? 0 : x[0] - 0.05 * wide;
    const to = x[1] + 0.05 * (x[1] - from || 1);
    const tall = Math.max(y[1], 0) - Math.min(y[0], 0);
    const chosen = host.range() !== undefined || host.height() !== undefined;
    const named = host.on("decades");
    return {
      series,
      xLabel: title("Z\u2032"),
      yLabel: title("\u2212Z\u2033"),
      per: by,
      yLog: false,
      ...(host.on("equal") && { equal: chosen ? "both" as const : "end" as const }),
      view: [from, to],
      shape: Math.min(0.95, Math.max(0.55, 0.16 + (0.95 * tall) / (to - from))),
      ...(named && { labels: all.flatMap((s) => decades(s).map((l) => ({ ...l, ...(all.length > 1 && { color: s.made.color }) }))) }),
      title: `Nyquist plot of the impedance of ${list(all.map(({ t }) => plain(t.name)))}`,
      hint: `Drag a box to zoom in on it. Double-click to see everything.${fits.length ? " Click a reading to leave it out of the fit, or to take it back." : ""}`,
      caption: `Nyquist plot${all.length > 1 ? "s" : ""} of the impedance of ${GAPS.sample}, ${over(all)}.${named ? " Labels give frequencies." : ""}${saysFits(fits, all.some(({ t, z }) => parts(t, z, fits).out.length > 0))}`,
      read(x, y) {
        const near = nearest(all, x, y, NEAR);
        const unit = `${name}${plain(units.length > 1 ? "" : units[0]).replace("cm2", "cm\u00b2")}`;
        const say = (v: number) => `${number(v / by)} ${unit}`;
        if (!near) return [["Z\u2032", say(x)], ["\u2212Z\u2033", say(y)]];
        const { s, i } = near;
        const [re, im] = [s.z.re[i], s.z.im[i]];
        return [...(all.length > 1 ? [[plain(s.t.name), ""] as [string, string]] : []), ["Frequency", hertz(s.z.f[i])], ["Z\u2032", say(re)], ["\u2212Z\u2033", say(-im)], ["|Z|", say(Math.hypot(re, im))], ["\u2212Phase", `${phaseOf(s.z)[i].toFixed(1).replace("-", "\u2212")}\u00b0`]];
      },
      zoomed: (part) => host.zoom(host.range(), part),
      pointed(x, y) {
        const near = nearest(all, x, y, CLICKED);
        if (near) host.pointed(near.s.t, near.s.z.f[near.i]);
      },
    };
  }

  /** The reading nearest to a place, no further from it than this share of the plot. */
  function nearest(all: Spectrum[], x: number, y: number, most: number): { s: Spectrum; i: number } | null {
    const span = host.span();
    if (!span) return null;
    // on a figure that is wider than it is tall, a length up counts for less
    const [w, h] = host.on("equal") ? [Math.max(span.x, span.y), Math.max(span.x, span.y)] : [span.x, 1.4 * span.y];
    let best: { s: Spectrum; i: number; far: number } | null = null;
    for (const s of all) {
      for (let i = 0; i < s.z.f.length; i++) {
        const far = Math.hypot((s.z.re[i] - x) / w, (-s.z.im[i] - y) / h);
        if (far <= most && !(best && best.far <= far)) best = { s, i, far };
      }
    }
    return best;
  }

  /** The frequencies at the readings nearest to 1 Hz, 10 Hz and so on, as far as there is space between them. */
  function decades({ z }: Spectrum): FigureLabel[] {
    const out: FigureLabel[] = [];
    const [lo, hi] = [z.f[z.f.length - 1], z.f[0]];
    for (let k = Math.ceil(Math.log10(lo) - 0.05); k <= Math.log10(hi) + 0.05; k++) {
      let i = 0;
      for (let j = 1; j < z.f.length; j++) if (Math.abs(Math.log10(z.f[j]) - k) < Math.abs(Math.log10(z.f[i]) - k)) i = j;
      if (Math.abs(Math.log10(z.f[i]) - k) > 0.12) continue;
      // the frequencies go up from label to label, and the readings of the highest ones crowd together
      out.push({ x: z.re[i], y: -z.im[i], text: hertz(z.f[i]), around: true });
    }
    return out;
  }

  /* ---------- against the frequency ---------- */

  function waves(all: Spectrum[], fits: FittedSpectrum[], units: string[]): Omit<View, "from"> {
    const alone = all.length === 1;
    const pair = (label: string, z: Impedance, at: number[], more: Partial<Series> & Pick<Series, "color" | "dash">, unnamed: boolean, phase: Partial<Series>): Series[] => {
      // from the lowest frequency to the highest, as other curves run
      const order = at.slice().reverse();
      const x = take(z.f, order);
      return [
        { label: alone && !unnamed && label !== "Fit" ? "|Z|" : label, ...more, x, y: take(sizeOf(z), order), unnamed },
        { label: alone && !unnamed && label !== "Fit" ? "\u2212Phase" : `${label}, \u2212phase`, ...more, ...phase, x, y: take(phaseOf(z), order), right: true, unnamed: unnamed || !alone || label === "Fit" },
      ];
    };
    const left = all.some(({ t, z }) => parts(t, z, fits).out.length > 0);
    const series: Series[] = all.flatMap(({ t, z, made }) => {
      const { at, out } = parts(t, z, fits);
      const other = made.marks ? { hollow: !made.hollow } : { dash: "3 2" };
      const faint = { ...made, color: pale(made.color), marks: "points" as const };
      return [...(at.length ? pair(t.name, z, at, made, false, other) : []), ...(out.length ? pair(`${t.name}, left out`, z, out, faint, true, { hollow: !made.hollow }) : [])];
    });
    for (const { t, fit, used } of fits) {
      const q = impedanceFor(fit.circuit, fit.values, smoothly(used));
      series.push(...pair(fits.length > 1 ? `${t.name}, fit` : "Fit", q, [...q.f.keys()], { color: fits.length > 1 ? host.look(t).color : black, dash: "" }, fits.length > 1, {}));
    }
    const marked = all.every(({ made }) => made.marks);
    const symbols = marked ? all.some(({ made }) => made.hollow) ? [" (hollow symbols", " (filled symbols"] : [" (filled symbols", " (hollow symbols"] : [" (", " ("];
    const part = host.part();
    return {
      series,
      xLabel: "Frequency (Hz)",
      yLabel: `|Z| (${units.length > 1 ? "mixed units" : `\u03a9${units[0]}`})`,
      right: "\u2212Phase (\u00b0)",
      yLog: true,
      rightLog: false,
      xLog: true,
      ...(fits.length && part && { range: part }),
      title: `Bode plot of the impedance of ${list(all.map(({ t }) => plain(t.name)))}`,
      caption: `Bode plot${alone ? "" : "s"} of the impedance of ${GAPS.sample}: modulus |~{Z}|${symbols[0]}${marked ? ", " : ""}left axis) and phase angle${symbols[1]}${marked ? ", " : ""}right axis) against frequency.${saysFits(fits, left)}`,
      ...(host.fitting() && { hint: "Drag across the readings that the fit should use. Double-click to see everything." }),
    };
  }

  return {
    view,
    /** What the numbers of the plane are divided by on its axes, which the boxes for its ends have to do too. */
    per: () => (inPlane() && usable().length ? per() : 1),
    /** Is it the plane that is on the figure? */
    inPlane,
  };
}
