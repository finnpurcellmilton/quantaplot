import { ReadError, tidy, type Kind, type Spectrum, type XUnit } from "../core/types";

/* The parts of OpenReadout's JSON that are used here. */
interface Axis {
  quantity?: string;
  unit?: string;
  irregular?: boolean;
  channel?: number;
  first: number;
  step?: number;
}
interface TraceInfo {
  index: number;
  name: string;
  sample_count: number;
  sweep_count: number;
  channels: { index: number; name: string; unit?: string }[];
  extra?: { axis?: Axis; data_type?: string; y_quantity?: string; spectrum_names?: string[]; title?: string };
}
interface Info {
  format: { id: string; name: string };
  traces?: TraceInfo[];
}
interface TraceData {
  truncated: boolean;
  channels: { index: number; samples: (number | null)[] }[];
}
export interface OpenFile {
  info(): Promise<Info>;
  trace(i: number, o: { sweep: number; maxSamples: number }): Promise<TraceData>;
  close(): void;
}
export interface Engine {
  open(bytes: Uint8Array, o: { name: string }): Promise<OpenFile>;
}

let engine: Promise<Engine> | null = null;

/** OpenReadout is 17 MB, so it is fetched only when a file needs it. */
export function loadEngine(): Promise<Engine> {
  engine ??= (async () => {
    const url = new URL("vendor/openreadout/index.js", document.baseURI).href;
    const m = await import(/* @vite-ignore */ url);
    await m.load();
    return m as Engine;
  })();
  engine.catch(() => (engine = null));
  return engine;
}

function unit(a: Axis, dataType = ""): XUnit {
  const q = `${a.quantity ?? ""} ${a.unit ?? ""} ${dataType}`.toLowerCase();
  if (q.includes("raman")) return "raman";
  if (/wavelength|\bnm\b/.test(q)) return "nm";
  if (/wavenumber|cm|1\/cm/.test(q)) return "cm-1";
  if (/energy|\bev\b/.test(q)) return "eV";
  return "other";
}

function kind(t: TraceInfo, c: TraceInfo["channels"][number]): Kind {
  const what = `${c.name} ${c.unit ?? ""} ${t.extra?.y_quantity ?? ""}`.toLowerCase();
  if (/circular_dichroism/.test(what)) return "cd";
  if (/ht_voltage/.test(what)) return "ht";
  if (/absorbance/.test(what)) return "absorption";
  if (/transmittance/.test(what)) return "transmittance";
  if (/reflectance/.test(what)) return "reflectance";
  if (/fluoresc|luminesc/i.test(t.extra?.data_type ?? "")) return "emission";
  return "other";
}

export async function readWithOpenReadout(bytes: Uint8Array, source: string, get: () => Promise<Engine> = loadEngine): Promise<Spectrum[]> {
  const file = await (await get()).open(bytes, { name: source });
  try {
    const info = await file.info();
    const base = source.replace(/\.[^.]+$/, "");
    const out: Spectrum[] = [];
    for (const t of info.traces ?? []) {
      const axis = t.extra?.axis;
      if (!axis || t.sample_count < 2) continue;
      for (let sweep = 0; sweep < Math.min(t.sweep_count, 500); sweep++) {
        const d = await file.trace(t.index, { sweep, maxSamples: t.sample_count });
        const col = (i: number) => (d.channels.find((c) => c.index === i)?.samples ?? []).map((v) => v ?? NaN);
        const x = axis.irregular ? col(axis.channel ?? 0) : Array.from({ length: t.sample_count }, (_, i) => axis.first + (axis.step ?? 1) * i);
        for (const c of t.channels) {
          if (axis.irregular && c.index === (axis.channel ?? 0)) continue;
          const y = col(c.index);
          if (d.truncated || y.length !== x.length) throw new ReadError("The whole trace could not be read from this file.");
          const baseline = /baseline/i.test(t.name);
          const given = t.extra?.spectrum_names?.[sweep]?.trim() || t.extra?.title?.trim();
          // files with one trace are best known by their file name; the stored title is often stale
          const many = (info.traces!.length > 1 || t.sweep_count > 1) && given;
          out.push({
            ...tidy(x, y),
            name: baseline ? `${base} (baseline)` : many ? given : base,
            source,
            kind: kind(t, c),
            xUnit: unit(axis, t.extra?.data_type),
            yUnit: c.unit ?? "",
            hidden: baseline || kind(t, c) === "ht",
            warnings: [],
          });
        }
      }
    }
    const good = out.filter((s) => s.x.length > 1);
    if (!good.length) throw new ReadError(`This is a ${info.format.name} file, but there is no spectrum in it to plot.`);
    return good;
  } finally {
    file.close();
  }
}
