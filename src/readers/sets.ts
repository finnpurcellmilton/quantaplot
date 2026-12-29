import type { Spectrum } from "../core/types";
import { plainTitle } from "./words";

/* Projects and workbooks hold many traces, of which people want a few. Readers offer them in sets to choose from. */

export interface Offer {
  /** Ticked at first, because it is what most people want. */
  first?: boolean;
  name: string;
  /** Where it is in the file. */
  detail: string;
  points: number;
  read(): Spectrum;
}

export interface OfferSet {
  /** A graph somebody made shows which traces belong together, so graphs are offered before sheets. Files of instruments have neither, but parts. */
  kind: "graph" | "sheet" | "part";
  title: string;
  /** What a graph shows, from the title of its axis. */
  about: string;
  /** The user has to choose even among a few, because they don't all go on one plot. */
  ask?: boolean;
  /** These are series of a bar chart. */
  bars?: boolean;
  offers: Offer[];
}

export interface Collection {
  sets: OfferSet[];
  /** What couldn't be read, and why. */
  left?: string[];
}

/** How many points have both values, or 0 when Y is the same everywhere, as in the empty graphs of a template. */
export function pointsIn(x: ArrayLike<number>, y: ArrayLike<number>): number {
  let [n, first, varies] = [0, NaN, false];
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    if (!Number.isFinite(x[i]) || !Number.isFinite(y[i])) continue;
    if (n++) varies ||= y[i] !== first;
    else first = y[i];
  }
  return varies ? n : 0;
}

/** Words that name a quantity or a unit and not a sample. */
const QUANTITY =
  /\b(norm(ali[sz]ed)?|rel(ative)?|corr(ected)?|pl|photoluminescence|luminescence|fluorescence|abs(orbance|orption)?|optical density|od|int(ensity|\.)?|counts?|cps|emission|excitation|wavelengths?|wave ?numbers?|raman shift|energy|photon|time|circular dichroism|transmittance|transmission|reflectance|signal|voltage|current|a\.?u\.?|arb\.?|units?|nm|ev|cm\s*\^?\{?-1\}?|mdeg|deg|n?s|[uµμ]s|ms|sec(onds?)?|x|y|data|value|channel|smooth(ed)?|s\d?c?|r\d?c?|\d+(st|nd|rd|th) derivative of|derivative|column|col|sheet)\b/gi;

/** "I (A)", "<I>/mA", "Ewe/V", "M (emu/g)" and "Volume (cm3/g)": a letter alone could be a sample, but not with these units. */
const WITH_UNIT = /^\s*((<?I>?|[Jj]|[Cc]urrent density)\s*[/([]\s*[mun\u00b5\u03bcpk]?A\b|(E|Ewe|U|V|[Pp]otential)\s*[/([]\s*m?V\b|(M|[Mm]agneti[sz]ation|[Mm]oment)\s*[/([]\s*(emu|A)|([Vv]olume|[Qq]uantity)\b.*[/([]\s*(cm|mmol|mL)|H\s*[/([]\s*(k?Oe|m?T)\b)/;

/** An element with its share: "Au (wt%)" is gold, and "S (at%)" sulfur. */
const SHARE = /^\s*[A-Z][a-z]?\s*[([/,]?\s*(wt|at|mol|mass|weight|atomic)\b/;

export const isQuantity = (s: string): boolean =>
  WITH_UNIT.test(s) ||
  (!SHARE.test(s) && !/[\p{L}\p{N}]/u.test(
    plainTitle(s)
      .replace(/(^|\s)(\([^()]*\)|\[[^[\]]*\])/g, " ")
      .replace(/\b(CD|HT)\b/g, " ") // Cd is cadmium
      .replace(/\bAu\b/g, "gold")
      .replace(QUANTITY, " ")
      .replace(QUANTITY, " "),
  ));

/** The first of these that names a sample. */
export const firstName = (names: string[]): string | undefined => names.map((s) => s.trim()).find((s) => s && !isQuantity(s) && !/^[\d.,\s+-]+$/.test(s));

/** What was chosen from a file, to take the same from the next one. */
export interface Choice {
  file: string;
  /** Nothing but what is ticked at first. */
  usual: boolean;
  sets: { title: string; at: number; all: boolean; some: { name: string; at: number }[]; of: number }[];
}
export function choiceOf(file: string, { sets }: Collection, chosen: ReadonlySet<Offer>): Choice {
  const offers = sets.flatMap((s) => s.offers);
  return {
    file,
    usual: offers.some((o) => o.first) && offers.every((o) => chosen.has(o) === (o.first === true)),
    sets: sets.flatMap((s, at) => {
      const some = s.offers.flatMap((o, i) => (chosen.has(o) ? [{ name: o.name, at: i }] : []));
      return some.length ? [{ title: s.title, at, all: some.length === s.offers.length, some, of: s.offers.length }] : [];
    }),
  };
}

/** The same choice in another file: by the names, or by their places where the names are those of samples. Nothing if it isn't there. */
export function chosenAgain({ sets }: Collection, c: Choice): Offer[] | null {
  const usual = sets.flatMap((s) => s.offers.filter((o) => o.first));
  if (c.usual) return usual.length ? usual : null;
  const out: Offer[] = [];
  for (const q of c.sets) {
    const s = sets.find((o) => o.title === q.title) ?? sets[q.at];
    if (!s) return null;
    if (q.all) out.push(...s.offers);
    else {
      const found = q.some.map((o) => s.offers.find((p) => p.name === o.name));
      const by = found.every(Boolean) ? found : s.offers.length === q.of ? q.some.map((o) => s.offers[o.at]) : null;
      if (!by) return null;
      out.push(...(by as Offer[]));
    }
  }
  return out.length ? [...new Set(out)] : null;
}

/** Give traces that share a name something to tell them apart by: the letter of their column, or a number where columns have none or hold several. */
export function distinct(offers: Offer[], lettered = true): Offer[] {
  const same = new Map<string, Offer[]>();
  for (const o of offers) same.set(o.name, [...(same.get(o.name) ?? []), o]);
  const letter = (o: Offer) => o.detail.split(" ").at(-1);
  return offers.map((o) => {
    const mates = same.get(o.name)!;
    if (mates.length === 1) return o;
    const name = lettered && new Set(mates.map(letter)).size === mates.length ? `${o.name} (${letter(o)})` : `${o.name} ${mates.indexOf(o) + 1}`;
    return { ...o, name, read: () => ({ ...o.read(), name }) };
  });
}
