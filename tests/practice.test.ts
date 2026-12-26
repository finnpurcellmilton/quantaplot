import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { valueAt } from "../src/core/process";
import { cutIn, takeFrom } from "../src/core/series";
import type { Spectrum } from "../src/core/types";
import { yieldReport } from "../src/core/working";
import { STANDARDS } from "../src/core/yield";
import { readFile } from "../src/readers";
import { openZip } from "../src/readers/zip";
import { engine } from "./engine";
import { FULL, HEATED, practiceFiles, TRUTH } from "./make-practice";

/* The practice files of docs/first-day.md. The check "student" in scripts/smoke.mjs follows the guide on the page. */

const DOCS = join(import.meta.dirname, "..", "docs");
const guide = readFileSync(join(DOCS, "first-day.md"), "utf8").replace(/\s+/g, " ");
const zip = openZip(new Uint8Array(readFileSync(join(DOCS, "practice-files.zip"))));
const open = async (name: string): Promise<Spectrum> => {
  const got = await readFile((await zip.read(`Practice files/${name}`))!, name.split("/").at(-1)!, engine);
  expect(got).toHaveLength(1);
  return got[0];
};

describe("the practice files", () => {
  test("are the ones that make-practice.ts makes", async () => {
    const made = practiceFiles();
    expect(zip.names).toEqual(Object.keys(made).map((n) => `Practice files/${n}`));
    for (const [name, text] of Object.entries(made)) {
      const [now, was] = [text, (await zip.text(`Practice files/${name}`))!].map((t) => t.split("\r\n").map((l) => l.split("\t")));
      expect(was.length, name).toBe(now.length);
      // another computer may round the last digit in another way
      was.forEach((l, i) => l.forEach((v, k) => (v !== now[i][k] ? expect(Math.abs(Number(v) - Number(now[i][k])), `${name}: ${l}`).toBeLessThan(0.0011) : undefined)));
    }
  });

  test("say what they are, and that nobody measured them", async () => {
    for (const name of Object.keys(practiceFiles())) {
      const s = await open(name);
      expect(s.kind, name).toBe(name.includes("absorption") ? "absorption" : "emission");
      expect(s.name, name).toBe(name.replace(/^.*\/|\.txt$/g, ""));
      expect(await zip.text(`Practice files/${name}`)).toContain("Simulated practice data");
    }
  });

  test("give the quantum yield that is in them", async () => {
    const [dots, light, dye, shine] = await Promise.all(["Dots absorption.txt", "Dots emission.txt", "Rhodamine 6G absorption.txt", "Rhodamine 6G emission.txt"].map(open));
    const standard = STANDARDS.find((s) => s.name === "Rhodamine 6G")!;
    expect([standard.phi, standard.n]).toEqual([TRUTH.dyePhi, TRUTH.ethanolIndex]);
    const at = (nm: number) => yieldReport({ sample: [{ emission: light, absorbance: valueAt(dots, nm) }], reference: [{ emission: shine, absorbance: valueAt(dye, nm) }], excitation: nm, background: false, n: TRUTH.waterIndex, nRef: standard.n, phiRef: standard.phi, standard });
    const right = at(TRUTH.excitation);
    expect(right.results[0].value).toBe(`${100 * TRUTH.phi}%`);
    expect(guide).toContain(`You should get ${right.results[0].value},`);
    // the two rules that the guide gives hold for these files
    expect(right.cautions.filter((c) => !c.startsWith("This holds if"))).toEqual([]);
    expect(at(470).results[0].value).not.toBe(right.results[0].value);
    expect(guide).toContain(`from ${standard.excitation[0]} to ${standard.excitation[1]} nm`);
  });

  test("have one sample that was too bright, and a band that moves", async () => {
    for (const [minutes, nm] of HEATED) {
      const t = { ...(await open(`Heating/Dots ${minutes} min.txt`)), id: 1 };
      expect(cutIn(t, { take: "top" }), `${minutes} min`).toBe(minutes === FULL);
      if (minutes !== FULL) expect(Math.abs(takeFrom(t, { take: "place" }) - nm), `${minutes} min`).toBeLessThan(0.5);
    }
  });
});
