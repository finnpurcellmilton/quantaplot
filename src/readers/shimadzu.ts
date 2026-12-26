import type { Kind, Recorded, Spectrum } from "../core/types";

/*
 * Files of Shimadzu's spectrometers. UVProbe and the LabSolutions programs write their readings under "Wavelength nm."
 * and "Abs.", "T%", "R%" or "Intensity", below the name of the sample and what was done to its readings, and some of them
 * put the settings on top. Worked out from exports that others have made public. The program can speak other languages,
 * but the names of the readings, "RawData" and "CorrectionData", stay the same.
 */

/** What stands over the readings: "QD1 - RawData", "RawData - C:\Data\QD1.spc" or, where the name was cut off, "RawData ...". */
const DATA = /^#?\s*(?:(?<before>\S.*?)\s+-\s+(?<a>RawData|CorrectionData)|(?<b>RawData|CorrectionData)(?:\s+-\s+(?<after>\S.*)|\s*\.{3}|))\s*$/;

/** The name of the sample over a column, which can be empty, and whether its readings were corrected for the lamp and the detector. */
export function dataSet(title: string): { name: string; corrected: boolean } | null {
  const g = DATA.exec(title.trim())?.groups;
  if (!g) return null;
  const whole = g.before ?? g.after ?? "";
  // the folder can hold the names of people, and says nothing about the sample
  const file = /^[a-z]:[\\/]|^\\\\/i.test(whole) ? whole.replace(/^.*[\\/]/, "") : whole;
  return { name: file.replace(/\.(spc|vspd|unk)$/i, "").trim(), corrected: (g.a ?? g.b) === "CorrectionData" };
}

/** The title over the wavelengths in all of these programs, with its full stop. */
export const isWavelengthTitle = (title: string): boolean => /^#?\s*wavelength nm\.$/i.test(title.trim());

/** "346,0 nm" as "346 nm". A speed such as "Very Slow" is no number. */
function amount(s: string | undefined, unit: string): string | undefined {
  const m = /^(\d+(?:[.,]\d+)?)\s*(\S*)$/.exec(s ?? "");
  const v = m ? Number(m[1].replace(",", ".")) : 0;
  return v > 0 && (m![2] === unit || m![2] === "") ? `${v} ${unit}` : undefined;
}

/** What the lines around the readings say about them. Of a setting that changes in the file, nothing is said. */
export function fromShimadzu(lines: string[]): Pick<Partial<Spectrum>, "kind" | "fixed" | "recorded" | "yTitle"> | undefined {
  const all = new Map<string, Set<string>>();
  for (const l of lines) {
    const m = /^\s*"?([^":\t]{2,40}):"?\s*[,;\t]?\s*"?([^"]*?)"?[\s,;]*$/.exec(l);
    if (m?.[2]) all.set(m[1].trim().toLowerCase(), (all.get(m[1].trim().toLowerCase()) ?? new Set()).add(m[2].trim()));
  }
  const one = (key: string): string | undefined => (all.get(key)?.size === 1 ? [...all.get(key)!][0] : undefined);
  // the serial number behind the model isn't needed. In other languages only "(S/N)" is the same
  const named = one("model (s/n)") ?? one([...all.keys()].find((k) => k.endsWith("(s/n)")) ?? "") ?? one("instrument type");
  const model = /^(?:UV|RF|BioSpec|SolidSpec|MPC)[-\w]*\d\w*/i.exec(named ?? "")?.[0];
  if (!model) return undefined;
  const [into, out] = [amount(one("ex bandwidth"), "nm"), amount(one("em bandwidth"), "nm")];
  const recorded: Recorded = {
    instrument: `Shimadzu ${model}`,
    scan: amount(one("scan speed"), "nm/min"),
    interval: amount(one("data interval") ?? one("sampling interval"), "nm"),
    bandwidth: amount(one("slit width"), "nm"),
    slits: into && out ? (into === out ? into : `${into} for excitation and ${out} for emission`) : undefined,
    sensitivity: one("sensitivity"),
  };
  const [scanned, mode] = [one("spectrum type") ?? "", one("measuring mode") ?? ""];
  const kind: Kind | undefined = /^emission/i.test(scanned) ? "emission" : /^excitation/i.test(scanned) ? "excitation" : /^synchro/i.test(scanned) ? "other" : /^absorb/i.test(mode) ? "absorption" : /^transmi/i.test(mode) ? "transmittance" : /^reflect/i.test(mode) ? "reflectance" : undefined;
  const fixed = kind === "emission" ? one("ex wavelength") : kind === "excitation" ? one("em wavelength") : undefined;
  const at = Number.parseFloat(amount(fixed, "nm") ?? "");
  return {
    recorded: Object.fromEntries(Object.entries(recorded).filter(([, v]) => v !== undefined)),
    ...(kind && { kind }),
    ...(kind === "other" && { yTitle: "Intensity (both wavelengths scanned together)" }),
    ...(at > 0 && { fixed: at }),
  };
}

/**
 * Several samples in one table have their names where a single one has "Abs." or "T%", so nothing says what was measured.
 * Returns what the size of the readings suggests, and what to tell the user.
 */
export function bySize(list: Pick<Spectrum, "y" | "yTitle">[]): { kind: Kind; note?: string } | null {
  const letters = list.map((s) => s.yTitle?.trim() ?? "");
  if (letters.length && letters.every((s) => s === "R")) return { kind: "reflectance" };
  if (letters.length && letters.every((s) => s === "T")) return { kind: "transmittance" };
  const [low, high] = list.reduce(([a, b], s) => s.y.reduce(([p, q], v) => [Math.min(p, v), Math.max(q, v)], [a, b]), [Infinity, -Infinity]);
  const kind: Kind | null = low > -5 && high <= 10 ? "absorption" : low > -10 && high <= 150 ? "transmittance" : null;
  if (!kind) return null;
  const [as, why] = kind === "absorption" ? ["absorbance", "above 10"] : ["% transmittance", "above 150 and some are above 10"];
  return { kind, note: `The file doesn\u2019t say whether its readings are absorbance, transmittance or reflectance. They were taken for ${as}, because none is ${why}. If that is wrong, change it in the list.` };
}

/** Which wavelengths go down the first column of a 3D scan, by the title in the corner: "EX Wavelength/EM Wavelength", also in Japanese and Chinese. */
export function downBy(corner: string): "ex" | "em" | null {
  const word = (s: string) => (/^\W*ex|\u52b1\u8d77|\u6fc0\u53d1|\u6fc0\u767c/i.test(s) ? "ex" : /^\W*em|\u86cd\u5149|\u767a\u5149|\u53d1\u5c04|\u767c\u5c04/i.test(s) ? "em" : null);
  const [down, across, ...more] = corner.split(/[/\\|]/).map((s) => word(s.trim()));
  return !more.length && down && across && down !== across ? down : null;
}

/**
 * Infrared spectra from IRsolution and LabSolutions IR as text begin like JCAMP-DX files, but only pairs of numbers follow,
 * without the line that a JCAMP-DX file must have before them. Returns them as a plain table with titles, or null.
 */
export function plainPairs(text: string): { table: string; name?: string } | null {
  if (!/^\s*##\s*TITLE\s*=/i.test(text) || /^\s*##\s*(XYDATA|XYPOINTS|PEAK ?TABLE|PEAK ASSIGNMENTS|DATA ?TABLE|NTUPLES|RADATA|PAGE)\s*=/im.test(text)) return null;
  const lines = text.split(/\r\n|\n|\r/);
  const label = (key: string) => lines.map((l) => new RegExp(String.raw`^\s*##\s*${key}\s*=\s*(.*?)\s*$`, "i").exec(l)?.[1]).find(Boolean) ?? "";
  const rows = lines.filter((l) => !/^\s*##/.test(l));
  if (!label("XUNITS") || rows.filter((l) => /^\s*-?\d+([.,]\d+)?\s*[\t;, ]\s*-?\d/.test(l)).length < 10) return null;
  const sep = rows.some((l) => l.includes("\t")) ? "\t" : rows.some((l) => l.includes(";")) ? ";" : ",";
  const name = label("TITLE");
  return { table: `${label("XUNITS")}${sep}${label("YUNITS")}\n${rows.join("\n")}`, ...(name && !/^no description$/i.test(name) && { name }) };
}

/**
 * The files that LabSolutions keeps its spectra in (.vspd and others) are laid out like those of UVProbe. The wavelengths
 * and the readings are streams of numbers of eight bytes each. The layout is from the project shimadzu-uvvis-automation
 * (https://github.com/chemyibinjiang/shimadzu-uvvis-automation, MIT licence).
 */
export function pairsIn(streams: Map<string, () => Uint8Array>): { x: Float64Array; y: Float64Array } | null {
  const [head, x, y] = ["Data Header.1", "X Data.1", "Y Data.1"].map((name) => streams.get(name)?.());
  if (!head || !x || !y || head.length < 4) return null;
  const n = new DataView(head.buffer, head.byteOffset, head.byteLength).getUint32(0, true);
  if (n < 2 || x.length !== 8 * n || y.length !== 8 * n) return null;
  const numbers = (b: Uint8Array) => {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    return Float64Array.from({ length: n }, (_, i) => v.getFloat64(8 * i, true));
  };
  const found = { x: numbers(x), y: numbers(y) };
  return found.x.every((v) => Number.isFinite(v) && v > 100 && v < 5000) && found.y.every(Number.isFinite) ? found : null;
}
