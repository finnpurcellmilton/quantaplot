import { ReadError, tidy, type Recorded, type Spectrum } from "../core/types";
import { baseName, spectrumOf } from "./columns";
import { electrodePairs } from "./electrode";
import { isNrbf, isThing, streamsIn, type Stream } from "./nrbf";

/*
 * Files of NOVA, the program of Autolab potentiostats (.nox). They hold the procedure as a list of commands, and each of
 * these keeps its signals, with their names and units.
 */

export const isNox = (b: Uint8Array): boolean => isNrbf(b) && new TextDecoder("latin1").decode(b.subarray(0, 400)).includes("EcoChemie");

interface Table {
  titles: string[];
  columns: number[][];
}

const EXPORT = "In NOVA, click the measurement, choose \u201cExport ASCII data\u201d, and open the text file that this gives.";

export function readNox(b: Uint8Array, source: string): Spectrum[] {
  let streams: Stream[];
  try {
    streams = streamsIn(b);
  } catch (e) {
    if (e instanceof ReadError) throw e;
    throw new ReadError(`This Autolab file breaks off or is of a version that isn\u2019t known here. ${EXPORT}`);
  }
  const tables = streams.flatMap(tablesIn);
  if (!tables.length) throw new ReadError(`This Autolab file has no readings, or only raw ones that NOVA has to work out first. ${EXPORT}`);
  const recorded = streams.map(instrumentIn).find(Boolean);
  const base = baseName(source);
  const all = joined(tables.flatMap(plotted));
  if (!all.length) throw new ReadError(`There is no potential or current in this Autolab file to plot. ${EXPORT}`);
  const several = new Set(all.map((p) => p.yTitle)).size > 1;
  return all.map((p): Spectrum => {
    // two electrodes at once are told apart by their names, and other recordings by their number
    const mates = all.filter((q) => q.yTitle === p.yTitle);
    const name = `${base}${several ? ` (${p.yTitle.replace(/ \([^()]*\)$/, "")})` : ""}${mates.length > 1 ? ` ${mates.indexOf(p) + 1}` : ""}`;
    const s = spectrumOf({ rate: p.rate, x: p.x, y: p.y, xHead: p.xTitle, yHead: p.yTitle, xTitle: p.xTitle, yTitle: p.yTitle, name, source });
    // a time in seconds is no decay of light
    const made: Spectrum = p.timed ? { ...tidy(p.x, p.y), name, source, kind: "other", xUnit: "other", yUnit: "", xTitle: p.xTitle, yTitle: p.yTitle, warnings: [] } : s;
    return { ...made, ...((recorded || made.recorded) && { recorded: { ...recorded, ...made.recorded } }) };
  });
}

/** The signals of every command, in the order in which they were carried out. */
function tablesIn(s: Stream): Table[] {
  const out: Table[] = [];
  for (const o of s.objects.values()) {
    if (!isThing(o)) continue;
    const key = Object.keys(o).find((k) => /\+_commandParameters\d*$/.test(k));
    if (!key) continue;
    const list = s.part(s.part(s.get(o[key]), "CollectionBase+list"), "_items");
    if (!Array.isArray(list)) continue;
    const signals = list.map((q) => s.get(q)).flatMap((q) => {
      const values = numbersOf(s, s.part(s.part(q, "_parameter"), "_value"));
      const title = s.part(q, "CommandParameter+_text");
      const unit = s.part(q, "CommandParameter+_unit");
      return values && typeof title === "string" ? [{ title: typeof unit === "string" && unit ? `${title} (${unit})` : title, values }] : [];
    });
    const n = Math.max(0, ...signals.map((q) => q.values.length));
    const whole = signals.filter((q) => q.values.length === n);
    if (n > 1 && whole.length > 1) out.push({ titles: whole.map((q) => q.title), columns: whole.map((q) => q.values) });
  }
  return out;
}

/** A list keeps room for more than it holds, so only its first ones count. */
function numbersOf(s: Stream, v: unknown): number[] | null {
  if (!isThing(v) || !/List`1\[\[System\.Double/.test(v["#"])) return null;
  const [items, size] = [s.part(v, "_items"), v._size];
  return Array.isArray(items) && typeof size === "number" && size > 0 ? (items.slice(0, size) as number[]) : null;
}

/** "μ3AUT…" is the third μAutolab, and "AUT…" one of the larger ones. */
function instrumentIn(s: Stream): Recorded | undefined {
  for (const o of s.objects.values()) {
    const said = typeof o === "string" ? o : isThing(o) ? s.get(o._value) : undefined;
    if (typeof said !== "string" || said.length > 14) continue;
    if (/^[\u00b5\u03bc]3AUT\d{4,}$/.test(said)) return { instrument: "Metrohm \u03bcAutolab III" };
    if (/^AUT\d{4,}$/.test(said)) return { instrument: "Metrohm Autolab" };
  }
  return undefined;
}

interface Plotted {
  x: number[];
  y: number[];
  xTitle: string;
  yTitle: string;
  rate?: number;
  timed: boolean;
}

function plotted({ titles, columns }: Table): Plotted[] {
  return (electrodePairs(titles, columns) ?? []).map(({ x, y, rate }) => ({ x: columns[x], y: columns[y], xTitle: titles[x], yTitle: titles[y], rate, timed: /\btime\b/i.test(titles[x]) }));
}

/** Potentials that were held one after the other are one recording against time. */
function joined(list: Plotted[]): Plotted[] {
  const out: Plotted[] = [];
  for (const p of list) {
    const last = out[out.length - 1];
    if (last?.timed && p.timed && last.yTitle === p.yTitle && last.xTitle === p.xTitle && p.x[0] > last.x[last.x.length - 1]) out[out.length - 1] = { ...last, x: [...last.x, ...p.x], y: [...last.y, ...p.y] };
    else out.push(p);
  }
  return out;
}
