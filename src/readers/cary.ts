import type { Kind, Spectrum } from "../core/types";
import { settingsIn } from "./text";

/*
 * Fluorescence spectra from a Cary Eclipse (`.FDSW`, `.FBSW`). They are laid out like the UV/Vis spectra of the other Cary
 * instruments, so OpenReadout gives their numbers, but not what they are. Behind each spectrum stand its settings, in the
 * words of the CSV export.
 */

/** A spectrum and its settings, as OpenReadout lists them. */
interface Stored {
  name: string;
  header: { points: number; x_min: number; x_max: number };
  parameters: { name: string; values: string[] }[];
  /** What changes from one spectrum of a 3D scan to the next. */
  status?: Record<string, string | undefined>;
}

export const isEclipse = (model = ""): boolean => /\beclipse\b/i.test(model);

/** Finds the settings of a spectrum by its name and its wavelengths. OpenReadout gives spectra over the same wavelengths together, and otherwise in the order of the file. */
export function eclipseSettings(cary: { spectra?: Stored[] }): (name: string, x: Float64Array) => Partial<Spectrum> | null {
  const left = [...(cary.spectra ?? [])];
  return (name, x) => {
    const away = ({ header: h }: Stored) => Math.abs(Math.min(h.x_min, h.x_max) - x[0]) + Math.abs(Math.max(h.x_min, h.x_max) - x[x.length - 1]);
    const [own] = left.filter((s) => s.name.trim() === name && s.header.points === x.length).sort((a, b) => away(a) - away(b));
    if (!own) return null;
    left.splice(left.indexOf(own), 1);
    return fromEclipse(own);
  };
}

function fromEclipse({ parameters, status }: Stored): Partial<Spectrum> {
  const lines = parameters.map((p) => `${p.name}\t${p.values.join(" ")}`);
  const said = (key: string) => parameters.find((p) => p.name.toLowerCase() === key)?.values.join(" ") ?? "";
  const scan = said("scan mode");
  const kind: Kind = /^emission/i.test(scan) ? "emission" : /^excitation/i.test(scan) ? "excitation" : "other";
  const [short, long] = kind === "emission" ? ["ex", "Excitation"] : ["em", "Emission"];
  // in a 3D scan, the setting is the wavelength that it began with, and each spectrum has its own behind the settings
  const fixed = Number(status?.[`${long} (nm)`] ?? (/^on$/i.test(said("3-d mode")) ? NaN : said(`${short}. wavelength (nm)`)));
  return {
    kind,
    ...(/\bnm\b/.test(said("x mode")) && { xUnit: "nm" }),
    ...(kind !== "other" && fixed > 0 && { fixed }),
    ...(/^synchro/i.test(scan) && { yTitle: "Intensity (both wavelengths scanned together)" }),
    recorded: settingsIn(lines),
  };
}
