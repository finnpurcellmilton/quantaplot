import { describe, expect, test } from "vitest";
import { plainNumber } from "../src/core/typed";

describe("a number that is typed or pasted", () => {
  test("keeps its sign, its power of ten and its decimals", () => {
    const plain = { "1.5": "1.5", " 1,5 ": "1.5", "0,125": "0.125", ",5": ".5", "12,3456": "12.3456", "\u22125.2": "-5.2", "\u22120,25 V": "-0.25", "2.3 \u00d7 10\u2075": "2.3e5", "1.235 \u00d7 10\u207b\u2076": "1.235e-6", "4x10^-3 M": "4e-3", "1e-5": "1e-5", "2E+04": "2e4", "+3": "3" };
    for (const [said, meant] of Object.entries(plain)) expect(plainNumber(said), said).toBe(meant);
  });
  test("loses what stands behind it", () => {
    for (const said of ["23.4 \u00b1 0.5", "23.4 \u00b1 0.5 nm", "23.4(5)", "23.4%", "23.4 % of all", "23.4 \u00b0C", "23.4\u00a0kJ mol\u207b\u00b9", "23.4 \u00b5M"]) expect(plainNumber(said), said).toBe("23.4");
    expect(plainNumber("5 eV")).toBe("5");
  });
  test("can have its thousands parted", () => {
    for (const said of ["1234567", "1,234,567", "1.234.567", "1 234 567", "1\u202f234\u202f567", "1'234'567"]) expect(plainNumber(said), said).toBe("1234567");
    expect(["1,234.5", "1.234,5", "1 234,5"].map((s) => plainNumber(s))).toEqual(["1234.5", "1234.5", "1234.5"]);
  });
  test("goes by the computer where a comma can mean both", () => {
    expect(["10,000", "1,333"].map((s) => plainNumber(s))).toEqual(["10000", "1333"]);
    expect(["10,000", "1,333"].map((s) => plainNumber(s, true))).toEqual(["10.000", "1.333"]);
    // these can't be thousands
    expect(["0,100", "1000,125", "1,33", "1,3333"].map((s) => plainNumber(s))).toEqual(["0.100", "1000.125", "1.33", "1.3333"]);
  });
  test("is nothing where there are several, or none", () => {
    for (const said of ["", "nm", "400\u2013500", "400 to 500", "400 - 500", "5 10", "1,2,3", "1.2.3", "1,234.5,6", "12/3", "-", "."]) expect(plainNumber(said), said).toBeUndefined();
  });
});
