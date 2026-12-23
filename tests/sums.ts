/** x!, for any x above −1: worked out well above it with Stirling's series, and brought back down. */
export function factorial(x: number): number {
  let [z, over] = [x + 1, 1];
  while (z < 20) over *= z++;
  return Math.exp((z - 0.5) * Math.log(z) - z + Math.log(2 * Math.PI) / 2 + 1 / (12 * z) - 1 / (360 * z ** 3) + 1 / (1260 * z ** 5)) / over;
}

/**
 * Do every sum written out in some working, as a reader with a calculator would, and return those that are
 * wrong by more than one in the last figure shown.
 */
export function wrongSums(text: string): { checked: number; wrong: string[] } {
  const wrong: string[] = [];
  let checked = 0;
  const plain = text
    .replace(/\u2212/g, "-")
    .replace(/ \u00d7 10\^(-?\d+)/g, "e$1")
    .replace(/ cm\^-1\/eV| (?:m?eV|nm|cm\^-1|mdeg|[n\u03bcm]?s)\b/g, "")
    .replace(/\u00d7/g, "*")
    .replace(/(?<=\b\d{1,3}) (?=\d{3}\b)/g, "") // 10 000
    .replace(/e\^\(?(-?\d[\d.]*)\)?/g, (_, of: string) => `(${Math.exp(Number(of))})`)
    .replace(/\u0393\(([\d.]+)\)/g, (_, of: string) => `(${factorial(Number(of) - 1)})`)
    .replace(/log(?:_\{10\}|10)\(([\d./]+)\)/g, (_, of: string) => `1*(${Math.log10(of.split("/").map(Number).reduce((a, b) => a / b))})`);
  for (const [all, sum, shown] of plain.matchAll(/((?<![\w.^])-?\(?-?\d[\d.e\-+*/()^ ]*[*/\-+^][\d.e\-+*/()^ ]*?) = (-?[\d.]*\d(?:e-?\d+)?)/g)) {
    // the end of a formula with letters in it, such as 1/2) = 5
    if (sum.split("(").length !== sum.split(")").length) continue;
    const value = Number(Function(`"use strict"; return (${sum.replace(/\^/g, "**")});`)());
    const [digits, power = "0"] = shown.split("e");
    const decimals = digits.split(".")[1]?.length ?? -digits.match(/0*$/)![0].length; // the zeros of 14170 are only rounding
    const last = 10 ** (Number(power) - decimals);
    checked++;
    if (!(Math.abs(value - Number(shown)) <= 1.001 * last)) wrong.push(`${all} (it is ${value})`);
  }
  return { checked, wrong };
}
