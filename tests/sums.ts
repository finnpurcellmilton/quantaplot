/** x!, for any x above −1: worked out well above it with Stirling's series, and brought back down. */
export function factorial(x: number): number {
  let [z, over] = [x + 1, 1];
  while (z < 20) over *= z++;
  return Math.exp((z - 0.5) * Math.log(z) - z + Math.log(2 * Math.PI) / 2 + 1 / (12 * z) - 1 / (360 * z ** 3) + 1 / (1260 * z ** 5)) / over;
}

/* A sum in the working is written for people: with units, brackets, roots and logarithms, and with words before it. */

/** What a unit comes to in m, kg and s, so that nm, kPa and J/K fit together. */
const UNITS: Record<string, number> = { m: 1, g: 1e-3, s: 1, min: 60, h: 3600, Ah: 3600, Wh: 3600, A: 1, V: 1, W: 1, J: 1, K: 1, C: 1, F: 1, S: 1, T: 1, G: 1e-4, "\u03a9": 1, Hz: 1, Pa: 1, eV: 1, mol: 1, L: 1e-3, M: 1e3, "\u00c5": 1e-10, "\u00b0": 1, "\u00b0C": 1, deg: 1, rad: 1, AU: 1, counts: 1, pixels: 1, "%": 1e-2, ppm: 1e-6 };
const TIMES: Record<string, number> = { f: 1e-15, p: 1e-12, n: 1e-9, "\u03bc": 1e-6, m: 1e-3, c: 1e-2, k: 1e3, M: 1e6 };
const NAME = `[${Object.keys(TIMES).join("")}]?(?:${Object.keys(UNITS).sort((a, b) => b.length - a.length).join("|")})(?![\\p{L}\\d])`;
const ONE = `${NAME}(?:\\^-?\\d+)?`;
const UNIT = `${ONE}(?:[ \u00b7/]${ONE})*(?:/\\(${ONE}(?:[ \u00b7]${ONE})*\\))?`;

function unitOf(text: string): number {
  const all = (part: string) => [...part.matchAll(new RegExp(`(${NAME})(?:\\^(-?\\d+))?`, "gu"))].reduce((v, [, name, power = "1"]) => v * (UNITS[name] ?? TIMES[name[0]] * UNITS[name.slice(1)]) ** Number(power), 1);
  const [top, ...under] = text.split("/");
  return under.reduce((v, part) => v / all(part), all(top));
}

const FUNCTIONS: Record<string, (v: number) => number> = {
  "\u221a": Math.sqrt,
  ln: Math.log,
  log: Math.log10,
  "e^": Math.exp,
  "\u0393": (v) => factorial(v - 1),
  sin: (v) => Math.sin((v * Math.PI) / 180),
  cos: (v) => Math.cos((v * Math.PI) / 180),
};

const NUMBER = "\\d+(?:\\.\\d+)?(?:e-?\\d+)?";
const PARTS = { open: "\\(", close: "\\)", bar: "\\|", minus: "-(?! )", number: NUMBER, pi: "\u03c0", unit: UNIT, power: "\\^", times: "[\u00d7\u00b7/]", plus: "[-+](?= )", name: "\u221a|ln|log|e\\^|\u0393|sin|cos" };
const PART = Object.fromEntries(Object.entries(PARTS).map(([k, what]) => [k, new RegExp(` ?(${what})`, "uy")])) as Record<keyof typeof PARTS, RegExp>;

/** How far the number may be out because it was rounded. One without decimals is taken as it is. */
const rounding = (number: string): number => {
  const [digits, power = "0"] = number.split("e");
  return digits.includes(".") ? 0.5 * 10 ** (Number(power) - digits.split(".")[1].length) : 0;
};

/** What a sum comes to, and NaN if `text` isn't one from end to end. Units are left out or counted. The number at `moved` is taken as far up as its rounding allows. */
function workOut(text: string, counted: boolean, moved = -1): number {
  let [at, numbers, signs] = [0, 0, 0];
  const take = (what: keyof typeof PARTS): string | undefined => {
    PART[what].lastIndex = at;
    const found = PART[what].exec(text);
    if (found) at = PART[what].lastIndex;
    return found?.[1];
  };
  const inside = (end: "close" | "bar"): number => {
    const v = sum();
    return take(end) ? v : NaN;
  };
  const one = (): number => {
    if (take("minus")) return -power();
    const f = take("name");
    if (f) return signs++, FUNCTIONS[f](one());
    let v = NaN;
    if (take("open")) v = inside("close");
    else if (take("bar")) v = Math.abs(inside("bar"));
    else {
      const number = take("number");
      if (number) v = Number(number) + (numbers++ === moved ? rounding(number) : 0);
    }
    if (take("pi")) v *= Math.PI;
    const unit = take("unit");
    return unit && counted ? v * unitOf(unit) : v;
  };
  const power = (): number => {
    const v = one();
    return take("power") ? (signs++, v ** one()) : v;
  };
  const product = (): number => {
    let v = power();
    for (let s = take("times"); s; s = take("times")) signs++, (v = s === "/" ? v / power() : v * power());
    return v;
  };
  const sum = (): number => {
    let v = product();
    for (let s = take("plus"); s; s = take("plus")) signs++, (v += s === "-" ? -product() : product());
    return v;
  };
  const v = sum();
  return at === text.length && signs ? v : NaN;
}

/**
 * Do every sum written out in some working, as a reader with a calculator would, and return those that are
 * wrong by more than one in the last figure shown. Where the working shows rounded numbers on purpose, `rounded` allows
 * for as much as that can change.
 */
export function wrongSums(text: string, rounded = false): { checked: number; wrong: string[] } {
  const wrong: string[] = [];
  let checked = 0;
  const plain = text
    .replace(/[\u2212\u2013]/g, "-")
    .replace(/ \u00d7 10\^(-?\d+)/g, "e$1")
    .replace(/log_?(?:\{10\}|10)/g, "log")
    .replace(/(?<=\b\d{1,3}) (?=\d{3}\b)/g, ""); // 10 000
  const [after, end] = [new RegExp(`^ (-?${NUMBER})(?: ?(${UNIT}))?`, "u"), new RegExp(` ?(${UNIT})$`, "u")];
  for (const line of plain.split("\n")) {
    const parts = line.split(" =");
    for (const [k, part] of parts.slice(0, -1).entries()) {
      const [, shown, unit] = after.exec(parts[k + 1]) ?? [];
      if (!shown) continue;
      // the words before a sum end where the longest one begins, unless that is only the end of a formula with letters
      const from = [...part.matchAll(/(?<![\p{L}\d.)])[-\d(|\u221a\u0393\p{L}]/gu)].map((m) => m.index).find((i) => !/[-+\u00d7\u00b7/^\u221a] ?$/.test(part.slice(0, i)) && Number.isFinite(workOut(part.slice(i), false)));
      if (from === undefined) continue;
      const sum = part.slice(from);
      const [digits, power = "0"] = shown.split("e");
      const decimals = digits.split(".")[1]?.length ?? -digits.match(/0*$/)![0].length; // the zeros of 14170 are only rounding
      const last = 10 ** (Number(power) - decimals);
      const fits = (of: string, counted: boolean, by: number) => {
        const value = workOut(of, counted);
        let slack = 1.001 * last * by;
        if (rounded) for (let i = 0; i < [...of.matchAll(/\d+(\.\d+)?/g)].length; i++) slack += Math.abs(workOut(of, counted, i) - value);
        return Math.abs(value - Number(shown) * by) <= slack;
      };
      // the units left out, or counted, and then the last one can belong to all of it, as in 0.9/0.0302 \u00c5 = 2.98 nm
      const [by, whole] = [unit ? unitOf(unit) : 1, end.exec(sum)];
      checked++;
      if (!fits(sum, false, 1) && !fits(sum, true, by) && !(whole && fits(sum.slice(0, whole.index), true, by / unitOf(whole[1])))) wrong.push(`${sum} = ${shown}${unit ? ` ${unit}` : ""} (it is ${workOut(sum, false)})`);
    }
  }
  return { checked, wrong };
}
