/* Which spectra are of the same sample, as far as their names tell. */

/** What was measured, as it stands in the names of files. It says nothing about the sample. */
export const MEASURED = "abs|absorb|absorbance|absorption|uv|vis|uvvis|nir|em|emission|fl|fluo|fluor|fluorescence|pl|photoluminescence|luminescence|spectrum|spectra|scan|corr|corrected|of";
const measured = new RegExp(`^(${MEASURED})$`);
/** "ex 480 nm" is a setting of the instrument, but "480 nm" alone can be the name of a dot. */
const LIT = /^(ex|exc|excited|excitation|\u03bbex)$/;

/** The name of the sample in the name of a spectrum: "Dots, 2 h: emission" and "dots_2h_abs" are both "dots2h". */
export function sampleIn(name: string): string {
  const parts = name.toLowerCase().match(/\p{L}+|\d+/gu) ?? [];
  const left: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    if (measured.test(parts[i])) continue;
    const at = parts[i + 1] === "at" ? i + 2 : i + 1;
    if (LIT.test(parts[i]) && /^\d/.test(parts[at] ?? "")) i = parts[at + 1] === "nm" ? at + 1 : at;
    else left.push(parts[i]);
  }
  // "S1 6 h" isn't "S16 h"
  return left.join(" ").replace(/(\d) (?=\d)|\s/g, (_, digit?: string) => (digit === undefined ? "" : `${digit} `));
}

/** Those of the list that go with this name: with the very same one, or else with the same sample in it. */
export function ofSample<T extends { name: string }>(name: string, list: T[]): T[] {
  const same = list.filter((t) => t.name === name);
  return same.length ? same : list.filter((t) => sampleIn(t.name) === sampleIn(name));
}
