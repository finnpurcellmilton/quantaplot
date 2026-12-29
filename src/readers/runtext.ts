import { tidy, type Integrated, type Recorded, type Spectrum } from "../core/types";
import { baseName } from "./columns";
import { type Hole, holesNote, isNumeral, marksIn, numberFrom } from "./numbers";
import { missing } from "./trouble";

/* Chromatograms that LabSolutions and Chromeleon wrote as text, with the settings and the peaks around the readings. */

const SHIMADZU = /^\[(LC |MS |GC )?Chromatogram\b/m;
const CHROMELEON = /^(Raw|Chromatogram) Data:?\s*$/m;

export const isRunText = (text: string): boolean => (/^\s*\[Header\]/.test(text) && SHIMADZU.test(text)) || (/^(URL|Injection Information)\b/m.test(text.slice(0, 3000)) && CHROMELEON.test(text));

const number = (s: string | undefined): number => {
  const t = (s ?? "").trim().replace(",", ".");
  return /^[-+]?[\d.]+(e[-+]?\d+)?$/i.test(t) ? Number(t) : NaN;
};
const unit = (s: string): string => s.trim().replace(/[u\u00b5](?=V)/, "\u03bc").replace(/^a\.?u\.?$/i, "AU");

export function readRunText(text: string, source: string): Spectrum[] {
  const lines = text.replace(/^\ufeff/, "").split(/\r\n|\n|\r/);
  const good = (/^\s*\[Header\]/.test(text) ? shimadzu(lines, source) : chromeleon(lines, source)).filter((s) => s.x.length > 1);
  // a channel that never moved starts hidden beside others that did
  const flat = (s: Spectrum) => s.y.every((v) => v === s.y[0]);
  const some = !good.every(flat);
  return good.map((s) => ({ ...s, name: good.length > 1 && s.channel ? `${s.name}, ${s.channel}` : s.name, ...(some && flat(s) && { hidden: true }) }));
}

/** Two columns of numbers from this line on, for as long as they go on. `value` is the column of the readings, and `said` how many there should be. */
function columns(lines: string[], from: number, value: number, by: number, said: number): { x: Float64Array; y: Float64Array; warnings: string[] } {
  const sep = [lines[from] ?? ""].map((l) => (l.includes("\t") ? "\t" : l.includes(";") ? ";" : ","))[0];
  const [t, v]: string[][] = [[], []];
  const holes: Hole[] = [];
  let odd: Hole[] = [];
  for (let i = from; i < lines.length && lines[i].trim() && !lines[i].startsWith("["); i++) {
    const cells = lines[i].split(sep).map((c) => c.trim());
    const bad = [cells[0], cells[value]].find((c) => !isNumeral(c ?? ""));
    if (bad !== undefined || cells.length <= value) {
      odd.push({ x: number(cells[0]), says: bad ?? "" });
      continue;
    }
    // what stands below the last reading belongs to something else
    holes.push(...odd);
    odd = [];
    t.push(cells[0]);
    v.push(cells[value]);
  }
  // with marks between the thousands, as in "1,234.567", or without
  const { decimal } = marksIn([t, v], sep);
  return { ...tidy(t.map((s) => numberFrom(s, decimal[0])), v.map((s) => numberFrom(s, decimal[1]) * by)), warnings: [...holesNote(holes), ...missing(said, t.length + holes.length)] };
}

function shimadzu(lines: string[], source: string): Spectrum[] {
  /** The parts of the file by their titles, each with its place and the settings at its top. */
  const parts = lines.flatMap((l, at) => {
    const m = /^\[(.+?)\]\s*$/.exec(l);
    return m ? [{ title: m[1], at }] : [];
  });
  const settings = (at: number) => {
    const out = new Map<string, string>();
    for (let i = at + 1; i < lines.length && i < at + 60 && !lines[i].startsWith("["); i++) {
      const [key, ...rest] = lines[i].split("\t");
      if (Number.isFinite(number(key))) break;
      out.set(key.trim(), rest.join("\t").trim());
    }
    return out;
  };
  const about = settings(parts.find((p) => p.title === "Sample Information")?.at ?? 0);
  const name = about.get("Sample Name") || baseName(source);
  const volume = number(about.get("Injection Volume"));
  const gas = parts.some((p) => /^(GC )?Chromatogram \(/.test(p.title));

  /** The peaks of a detector, whose areas are in the unit of the stored readings. */
  const peaksOf = (detector: string, by: number): Integrated[] | undefined => {
    const at = parts.find((p) => p.title === `Peak Table(${detector})` || p.title === `Peak Table(${detector.replace(/-?Ch1$/, "")})` || p.title === `Peak Table (${detector})`)?.at;
    const top = at === undefined ? -1 : lines.findIndex((l, i) => i > at && i < at + 5 && /^Peak#/.test(l));
    if (top < 0) return undefined;
    const head = lines[top].split("\t").map((h) => h.trim());
    const out: Integrated[] = [];
    for (let i = top + 1; i < lines.length && lines[i].trim() && !lines[i].startsWith("["); i++) {
      const cells = lines[i].split("\t");
      const get = (h: string) => cells[head.indexOf(h)];
      const [t, from, to, area, height] = ["R.Time", "I.Time", "F.Time", "Area", "Height"].map((h) => number(get(h)));
      if (Number.isFinite(t) && area > 0) out.push({ t, ...(to > from && { from, to }), area: area * by, ...(height > 0 && { height: height * by }), ...(get("Name")?.trim() && { name: get("Name").trim() }) });
    }
    return out.length ? out : undefined;
  };

  return parts.flatMap(({ title, at }): Spectrum[] => {
    const m = /^(LC |MS |GC )?Chromatogram\s*(?:\((.*)\))?$/.exec(title);
    if (!m) return [];
    const set = settings(at);
    const top = lines.findIndex((l, i) => i > at && i < at + 40 && /^R\.?\s?Time/i.test(l));
    if (top < 0) return [];
    const by = number(set.get("Intensity Multiplier")) || 1;
    const ions = m[1] === "MS ";
    const wave = number(set.get("Wavelength(nm)"));
    const detector = m[2] ?? "";
    const channel = ions ? (set.get("m/z") ?? "MS") : wave > 0 ? `${wave} nm` : detector.replace(/^Detector /, "");
    const integrated = peaksOf(detector, by);
    const recorded: Recorded = {
      instrument: "Shimadzu [model]",
      separation: gas ? "GC" : "HPLC",
      ...(ions ? { detector: "mass spectrometer" } : /^PDA/.test(detector) ? { detector: wave > 0 ? `diode array at ${wave} nm` : "diode array" } : {}),
      ...(volume > 0 && { injection: `${volume} \u03bcL` }),
    };
    return [{ ...columns(lines, top + 1, 1, by, number(set.get("# of Points"))), name, channel, source, kind: "chrom", xUnit: "min", yUnit: ions ? "counts" : unit(set.get("Intensity Units") ?? "mV"), recorded, ...(integrated && { integrated }) }];
  });
}

function chromeleon(lines: string[], source: string): Spectrum[] {
  const top = lines.findIndex((l) => /^Time \(min\)\t/.test(l));
  if (top < 0) return [];
  const said = (key: string) => lines.slice(0, top).find((l) => l.startsWith(`${key}\t`))?.split("\t")[1]?.trim() ?? "";
  const head = lines[top].split("\t");
  const value = head.findIndex((h) => /^Value/.test(h));
  const volume = number(lines.slice(0, top).find((l) => /^Volume \(/.test(l))?.split("\t")[1]);
  const wave = number(/^\d{3}(?:\.\d+)?/.exec(said("Wavelength") || said("Signal Info"))?.[0]);
  const channel = wave > 0 ? `${wave} nm` : said("Channel").replace(/_/g, " ");
  return [{
    ...columns(lines, top + 1, value < 0 ? head.length - 1 : value, 1, number(said("Data Points"))),
    name: said("Name") || said("Injection Name") || baseName(source),
    channel,
    source,
    kind: "chrom",
    xUnit: "min",
    yUnit: unit(said("Signal Unit") || (/\((.*)\)/.exec(head[value] ?? "")?.[1] ?? "")),
    recorded: { ...(wave > 0 && { separation: "HPLC" as const, detector: `UV at ${wave} nm` }), ...(volume > 0 && { injection: `${volume} \u03bcL` }) },
  }];
}
