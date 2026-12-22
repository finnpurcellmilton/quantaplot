/**
 * Compares the readers with the text exports that the instrument software wrote from the same
 * files. The files are not in the repository; point QUANTAPLOT_PAIRS at a folder holding pairs
 * such as `a.jws` + `a.txt` or `b.dsw` + `b.csv` to run it.
 */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Spectrum } from "../src/core/types";
import { readFile } from "../src/readers";
import { engine } from "./engine";

const dir = process.env.QUANTAPLOT_PAIRS;
const NATIVE = /\.(jws|dsw|bsw|sp)$/i;

/** The largest difference in y as a fraction of the tallest point; infinite if the x values differ. */
function difference(a: Spectrum, b: Spectrum): number {
  if (a.x.length !== b.x.length || a.xUnit !== b.xUnit) return Infinity;
  const scale = Math.max(...b.y.map(Math.abs)) || 1;
  let worst = 0;
  for (let k = 0; k < b.x.length; k++) {
    if (Math.abs(a.x[k] - b.x[k]) > 1e-3) return Infinity;
    worst = Math.max(worst, Math.abs(a.y[k] - b.y[k]) / scale);
  }
  return worst;
}

describe.skipIf(!dir)("native files against the instrument's own export", () => {
  const all = dir ? readdirSync(dir) : [];
  const pairs = all.filter((f) => NATIVE.test(f)).flatMap((f) => {
    const stem = f.replace(NATIVE, "").toLowerCase();
    const e = all.find((g) => /\.(txt|csv)$/i.test(g) && g.replace(/\.[^.]+$/, "").toLowerCase() === stem);
    return e ? [[f, e] as const] : [];
  });
  it.each(pairs)("%s = %s", async (native, text) => {
    const bytes = (f: string) => new Uint8Array(readFileSync(`${dir}/${f}`));
    const a = await readFile(bytes(native), native, engine);
    const b = await readFile(bytes(text), text, engine);
    if (/\.jws$/i.test(native)) {
      // both files hold every channel, in the same order
      expect(a.map((s) => s.kind)).toEqual(b.map((s) => s.kind));
      a.forEach((s, i) => expect(difference(s, b[i])).toBeLessThan(1e-5));
    } else {
      // Cary exports the traces that were on screen, which can be more or fewer than in the file
      expect(Math.min(...a.flatMap((s) => b.map((t) => difference(s, t))))).toBeLessThan(1e-5);
    }
  });
});
