import { describe, expect, test } from "vitest";
import { CURVES, firstPlace } from "../src/core/dots";
import { valueAt } from "../src/core/process";
import { cutIn, takeFrom } from "../src/core/series";
import { suggestFit, taucReport, yieldReport } from "../src/core/working";
import { STANDARDS } from "../src/core/yield";
import { FULL, HEATED, practiceFiles, TRUTH } from "./make-practice";
import { textOf, zipped } from "./zipped";

/* The practice files of docs/first-day.md. The check "student" in scripts/smoke.mjs follows the guide on the page. */

const guide = textOf("first-day.md");
const { expectSame, names, open, text } = zipped("practice-files.zip", "Practice files", practiceFiles());

describe("the practice files", () => {
  test("are the ones that make-practice.ts makes", expectSame);

  test("say what they are, and that nobody measured them", async () => {
    for (const name of names) {
      const s = await open(name);
      expect(s.kind, name).toBe(name.includes("absorption") ? "absorption" : "emission");
      expect(s.name, name).toBe(name.replace(/^.*\/|\.txt$/g, ""));
      expect(await text(name)).toContain("Simulated practice data");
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

  test("have dots without a band and without a straight edge", async () => {
    const dots = await open("Dots absorption.txt");
    expect(firstPlace(dots, CURVES[0])).toBeUndefined();
    expect(taucReport(dots, "direct", suggestFit(dots, "direct"), false)!.results[0]).toMatchObject({ name: "Band gap", value: "\u2014" });
    expect(guide).toContain("**Dot size** needs a band and **Band gap** a straight edge, so neither gives a number here.");
  });

  test("have one sample that was too bright, and a band that moves", async () => {
    for (const [minutes, nm] of HEATED) {
      const t = await open(`Heating/Dots ${minutes} min.txt`);
      expect(cutIn(t, { take: "top" }), `${minutes} min`).toBe(minutes === FULL);
      if (minutes !== FULL) expect(Math.abs(takeFrom(t, { take: "place" }) - nm), `${minutes} min`).toBeLessThan(0.5);
    }
  });
});
