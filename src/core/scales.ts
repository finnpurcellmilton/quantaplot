/* Colour scales, from low to high. All but the rainbow keep getting lighter or darker, so they survive a black-and-white print. */

export type ScaleName = "viridis" | "inferno" | "cividis" | "blues" | "grey" | "turbo" | "redblue" | "gold";

/** For viridis, inferno, cividis and turbo the colours of matplotlib at even steps, and ColorBrewer's for the two with blue. Gold is what most programs for AFM show heights in. */
const STOPS: Record<ScaleName, string> = {
  viridis: "440154 48186a 472d7b 424086 3b528b 33638d 2c728e 26828e 21918c 1fa088 28ae80 3fbc73 5ec962 84d44b addc30 d8e219 fde725",
  inferno: "000004 0b0724 210c4a 3d0965 57106e 71196e 8a226a a32c61 bc3754 d24644 e45a31 f1731d f98e09 fcac11 f9cb35 f2ea69 fcffa4",
  cividis: "00224e 002e6a 1a386f 32436d 434e6c 535a6d 61656f 6f7073 7d7c78 8c8878 9b9476 aba072 bcae6c cdbb63 dec958 f0d846 fee838",
  blues: "f7fbff deebf7 c6dbef 9ecae1 6baed6 4292c6 2171b5 08519c 08306b",
  grey: "ffffff 111111",
  turbo: "30123b 3b2f80 434eba 466be3 4685fa 3ba0fd 28bceb 1ad2d2 1ae4b6 32f298 55fa76 80ff53 a4fc3c bef434 d9e436 eecf3a faba39 fe9e2f fb7e21 f26014 e4450a d02f05 b91e02 9b0f01 7a0403",
  gold: "000000 260d02 4a1b04 6f2b07 93400d b25c17 cb7a27 df993f edb762 f6d38e fcebc2 ffffff",
  redblue: "053061 175290 2a71b2 3f8ec0 6bacd1 9bc9e0 c2ddec e0ecf3 f7f6f6 fbe5d8 fbccb4 f5aa89 e48066 d05548 ba2832 930e26 67001f",
};

export const SCALE_NAMES = Object.keys(STOPS) as ScaleName[];

export const SCALES: [ScaleName, string][] = [
  ["viridis", "Viridis: purple to yellow"],
  ["inferno", "Inferno: black to yellow"],
  ["cividis", "Cividis: blue to yellow"],
  ["blues", "White to blue"],
  ["grey", "White to black"],
  ["turbo", "Rainbow (Turbo)"],
  ["redblue", "Blue, white, red"],
];

const parsed = Object.fromEntries(Object.entries(STOPS).map(([k, v]) => [k, v.split(" ").map((h) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)))])) as Record<ScaleName, number[][]>;

/** The colour at a share of the way up. */
export function colourAt(scale: ScaleName, share: number): string {
  const stops = parsed[scale];
  const at = Math.min(Math.max(share, 0), 1) * (stops.length - 1);
  const i = Math.min(Math.floor(at), stops.length - 2);
  return `#${stops[i].map((v, k) => Math.round(v + (at - i) * (stops[i + 1][k] - v)).toString(16).padStart(2, "0")).join("")}`;
}
