import { smooth } from "./fit";
import { list } from "./labels";
import { type Points, toUnit, usable, valueAt, withoutSteps } from "./process";
import type { XUnit } from "./types";
import { convertX, isInfrared, isPhoton } from "./units";
import { mainFeature, peakRows, position, type Row } from "./working";

/*
 * The first band of an absorption spectrum as its scale. Dots absorb more and more towards the blue, so spectra that are 1 at
 * their highest point have their first bands at any height, and those are what is compared with the emission.
 */

type Trace = Parameters<typeof peakRows>[0];

export interface FirstBand {
  /** Where Peaks and the size of dots find it, in nm and in eV. */
  at: number;
  ev: number;
  /** Its height, as Peaks gives it. */
  height: number;
  shoulder: boolean;
  /** What is left at the end of the trace, as a share of this height, and where that is. Only for one that ends well beyond the band. */
  rest?: { share: number; nm: number };
}

/** The axis is fitted up to this many times the height of the first bands, so it ends at 1.5 with its margin. That leaves the second band of most dots in view. What rises higher runs out of the frame. */
export const ENDS = 1.5 / 1.06;

/** The curve is judged over this many eV to either side of a point, as shoulders are found, and so far behind the band. */
const BEND = 0.06;
const BEHIND = 0.45;

/**
 * Is this shoulder only the corner of an edge, as solids have it that are no dots? Both bend the curve down. Behind a band it bends up
 * again, towards the next one, and behind a corner it doesn't.
 */
function isCorner(s: Trace, ev: number): boolean {
  const p = toUnit(withoutSteps(usable(s).trace), "eV");
  const { bend } = smooth(p, BEND, 7);
  let at = 0;
  for (let i = 1; i < p.x.length; i++) if (Math.abs(p.x[i] - ev) < Math.abs(p.x[at] - ev)) at = i;
  let up = 0;
  for (let i = at; i < p.x.length && p.x[i] < ev + BEHIND; i++) if (bend[i] > up) up = bend[i];
  return up < -0.2 * bend[at];
}

/** So many eV beyond the band, nothing of it is left, and what is still there is no band. */
const CLEAR = 0.2;

function restOf(p: Points, ev: number, height: number): FirstBand["rest"] {
  const n = p.x.length;
  const nm = p.x[n - 1];
  if (convertX(nm, "nm", "eV") > ev - CLEAR) return undefined;
  const last = p.y.subarray(-Math.max(1, Math.min(10, Math.floor(0.03 * n))));
  return { share: last.reduce((a, b) => a + b, 0) / last.length / height, nm };
}

interface Found {
  band: FirstBand;
  /** The figure would be misread with this band at 1, unless somebody asked for it. */
  unsuited: boolean;
  /** The spectrum rises above this band, as that of a dye often doesn't. */
  rises: boolean;
}

/** Is there something in the spectrum that a figure should show rather than its first band at 1? */
function isUnsuited(band: FirstBand, rows: Row[], p: Points): boolean {
  // a band that stands on its own would leave the figure, as the strongest one of a porphyrin
  if (rows.some((r) => (r.height ?? 0) > ENDS * band.height && r.feature.prominence > r.height! / 2)) return true;
  // on the side of a top the shoulder comes and goes with the noise, and the top would stand above 1
  if (band.shoulder && rows.some(({ feature, energy }) => feature.type === "peak" && energy && energy.x > band.ev && energy.x < band.ev + 0.2)) return true;
  // dots with a thick shell absorb next to nothing in their first band, which is why they hardly absorb their own light
  const reach = convertX(band.ev + 1, "eV", "nm");
  return p.y.some((v, i) => p.x[i] > reach && p.x[i] < band.at && v > 10 * band.height);
}

/** The answers for each trace, because a figure asks for them each time it is drawn. */
const known = new WeakMap<Float64Array, { unit: XUnit; found?: Found }>();

function find(s: Trace): Found | undefined {
  if (s.kind !== "absorption" || !isPhoton(s.xUnit) || isInfrared(s)) return undefined;
  const had = known.get(s.y);
  if (had?.unit === s.xUnit) return had.found;
  const rows = peakRows(s, false);
  const first = mainFeature(s, rows);
  const p = toUnit(usable(s).trace, "nm");
  const height = first ? (first.height ?? valueAt(p, first.own.x)) : NaN;
  let found: Found | undefined;
  if (first && height > 0) {
    const ev = first.energy?.x ?? convertX(first.own.x, "nm", "eV");
    const shoulder = first.feature.type === "shoulder";
    if (!shoulder || !isCorner(s, ev)) {
      const band: FirstBand = { at: first.own.x, ev, height, shoulder, rest: restOf(p, ev, height) };
      found = { band, unsuited: isUnsuited(band, rows, p), rises: p.y.some((v) => v > 1.05 * height) };
    }
  }
  known.set(s.y, { unit: s.xUnit, found });
  return found;
}

/** The first band, or nothing where a spectrum has no clear one, as that of a solid or of a blank, and for anything else but absorption. */
export const firstBand = (s: Trace): FirstBand | undefined => find(s)?.band;

/** So many eV may the top of the emission lie above the band that it belongs to. That of the thinnest platelets is within 0.03 eV. */
const ABOVE = 0.1;

/**
 * Do these spectra make the usual figure of dots or of a dye, with each absorption 1 at its first band and each emission 1 at its top? Then
 * nothing else is among them, and light comes out below the band. In a film, waves of interference pass for bands far below its emission.
 * Where all first bands are the highest there are, it would change nothing.
 */
export function suitsBands(all: Trace[]): boolean {
  if (!all.every((t) => t.kind === "absorption" || t.kind === "emission")) return false;
  const found = all.flatMap((t) => find(t) ?? []);
  const tops = all.filter((t) => t.kind === "emission" && isPhoton(t.xUnit)).map((t) => convertX(t.x[t.y.reduce((k, v, i) => (v > t.y[k] ? i : k), 0)], t.xUnit, "eV"));
  return found.some((f) => f.rises) && found.every((f) => Math.min(...tops) < f.band.ev + ABOVE && !f.unsuited);
}

/** More of them than this would fill a sentence, so the first and the last are said, or only how many there are. */
const MOST = 8;

/** Where the bands are, as Peaks says it: "520.1, 544.0 and 566.2 nm, where 544.0 nm is a shoulder". */
export function bandsAt(bands: readonly FirstBand[], unit: XUnit): string {
  const own = unit === "eV" ? "eV" : "nm";
  const places = (all: readonly FirstBand[]) => all.map((b) => position(own === "eV" ? b.ev : b.at, own));
  if (bands.length > MOST) {
    const all = places([...bands].sort((a, b) => a.at - b.at));
    return `${all[0]} to ${all.at(-1)} ${own}`;
  }
  const said = `${list(places(bands))} ${own}`;
  const shoulders = bands.filter((b) => b.shoulder);
  if (!shoulders.length) return said;
  return bands.length === 1 ? `${said}, a shoulder` : `${said}, where ${list(places(shoulders))} ${own} ${shoulders.length > 1 ? "are shoulders" : "is a shoulder"}`;
}

const quoted = (names: string[]) => list(names.map((n) => `\u201c${n}\u201d`));

/** What to say under a figure that is scaled to first bands: which absorption spectra have none, and what else is in the height of the others. */
export function bandNotes(all: readonly { name: string; kind: Trace["kind"] }[], bands: readonly (FirstBand | undefined)[]): string[] {
  const out: string[] = [];
  const none = all.filter((t, i) => t.kind === "absorption" && !bands[i]).map((t) => t.name);
  const one = none.length === 1;
  if (none.length) out.push(`${none.length > MOST ? `${none.length} absorption spectra` : quoted(none)} ${one ? "has" : "have"} no clear first band, so ${one ? "it goes by its highest reading" : "they go by their highest readings"}.`);
  for (const low of [false, true]) {
    const off = all.flatMap(({ name }, i) => {
      const { share, nm } = bands[i]?.rest ?? { share: 0, nm: 0 };
      return Math.abs(share) >= 0.05 && share < 0 === low ? [{ name, said: `${low ? "\u2212" : ""}${Math.round(100 * Math.abs(share))}% of its first band at ${nm.toFixed(0)} nm` }] : [];
    });
    if (!off.length) continue;
    const said = off.length > 3 ? `${off.length} absorption spectra are ${low ? "below zero" : "still well above zero"} beyond their first bands` : `${list(off.map((o) => `\u201c${o.name}\u201d is ${low ? "at" : "still at"} ${o.said}`))}`;
    out.push(`${said}. ${low ? "No sample absorbs less than nothing, so the baseline is too low there, and with it the height that was divided by. Set it to zero where nothing is absorbed, under \u201cPrepare the data\u201d." : "That is scattered light or an offset of the baseline, and it counts in the height that was divided by. Subtract it under \u201cPrepare the data\u201d, with \u201cSubtract a baseline\u201d."}`);
  }
  return out;
}
