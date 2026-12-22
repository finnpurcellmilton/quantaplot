/**
 * Eight hues in a fixed order that stays distinguishable with the common forms of colour
 * blindness on white. After eight traces the hues repeat with a dashed line, so a trace is
 * never told apart by a colour that is only slightly different.
 */
export const DISTINCT = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];

export const DASHES = ["", "4 2", "1.2 1.6"];

export function slot(i: number): { color: string; dash: string } {
  return { color: DISTINCT[i % DISTINCT.length], dash: DASHES[Math.floor(i / DISTINCT.length) % DASHES.length] };
}

/** One hue from light to dark, for a series with an order: growth time, dose, temperature. */
const RAMP = ["#84b9f3", "#6aabf1", "#519ced", "#338ced", "#257de0", "#2370cd", "#1b64be", "#1757ac", "#0f4a96", "#0e3d7e"];

export function ordered(i: number, n: number): string {
  return RAMP[n <= 1 ? 4 : Math.round((i * (RAMP.length - 1)) / (n - 1))];
}

/** Approximate screen colour of monochromatic light (after D. Bruton's piecewise fit). */
export function wavelengthColor(nm: number): string {
  let r = 0;
  let g = 0;
  let b = 0;
  if (nm >= 380 && nm < 440) [r, b] = [(440 - nm) / 60, 1];
  else if (nm < 490 && nm >= 440) [g, b] = [(nm - 440) / 50, 1];
  else if (nm < 510 && nm >= 490) [g, b] = [1, (510 - nm) / 20];
  else if (nm < 580 && nm >= 510) [r, g] = [(nm - 510) / 70, 1];
  else if (nm < 645 && nm >= 580) [r, g] = [1, (645 - nm) / 65];
  else if (nm >= 645 && nm <= 750) r = 1;
  const fade = nm < 420 ? 0.35 + (0.65 * (nm - 380)) / 40 : nm > 700 ? 0.35 + (0.65 * (750 - nm)) / 50 : 1;
  const c = (v: number) => Math.round(255 * (v * fade) ** 0.8).toString(16).padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}
