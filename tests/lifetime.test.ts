import { describe, expect, it } from "vitest";
import { lifetime, lifetimeReport, timeUnit, withError, type LifetimeInput } from "../src/core/lifetime";
import { toUnit } from "../src/core/process";
import { convertX } from "../src/core/units";
import { plainReport } from "../src/core/working";
import { counts, PULSE, times, trace, input, solved, DECAY, PROMPT } from "./photons";
import { wrongSums } from "./sums";

describe("the working for lifetimes", () => {
  it("adds up for a reader who checks it", () => {
    for (const prompt of [PROMPT, undefined]) {
      for (const n of [1, 2, 3]) {
        const o = input(DECAY, { prompt, exponentials: n, phi: 0.62 });
        const v = wrongSums(plainReport("t", lifetimeReport(o, solved(o))));
        expect(v.wrong).toEqual([]);
        expect(v.checked).toBeGreaterThanOrEqual(n === 1 ? 3 : 8);
      }
    }
  });

  it("says what makes a lifetime doubtful", () => {
    const said = (o: LifetimeInput) => lifetimeReport(o, solved(o)).cautions.join(" ");
    const good = input(DECAY, { prompt: PROMPT });
    expect(said(good)).toBe("");
    expect(said({ ...good, exponentials: 1 })).toMatch(/Reduced.*misses the data.*improves this fit/);
    expect(said({ ...good, exponentials: 3 })).toContain("isn't supported by the data");
    expect(said(input(DECAY))).toContain("averages come out too long");
    expect(said(input({ ...DECAY, y: DECAY.y.map((v) => v / 15000) }, { prompt: PROMPT }))).toContain("not whole counts");
    expect(said({ ...good, range: [17.5, 50] })).toContain("Record for longer");
    expect(said(input(trace("weak", counts(DECAY.y.map((v) => v / 10), 5), 0.11), { prompt: PROMPT, exponentials: 2 }))).toContain("usually takes 10,000");
  });

  it("says what its errors are, and gives none for values that aren't counts", () => {
    const good = input(DECAY, { prompt: PROMPT });
    const said = lifetimeReport(good, solved(good));
    expect(said.steps.join(" ")).toContain("Each \u00b1 is one standard error");
    expect(said.written.method.map((m) => m.text).join(" ")).toContain("The uncertainties (\u00b1) are standard errors of the fit");
    const shares = { ...good, decay: { ...DECAY, y: DECAY.y.map((v) => v / 15000) } };
    for (const o of [shares, { ...shares, shape: "stretched" as const }]) {
      const r = lifetimeReport(o, solved(o));
      expect([r.written.result, ...r.results.map((v) => v.value), ...r.steps].join(" ")).not.toContain("\u00b1");
      expect(r.cautions[0]).toContain("There are no error bars then");
    }
  });

  it("points to a held background first where the curve misses the counts", () => {
    // 60 and 250 ns with a pulse every 1000 ns, so that light from the pulse before is still there
    const y = (dark: number) => times(1000, 1).map((t) => [60, 250].reduce((s, tau) => s + (5000 * Math.exp(-((t + 900) % 1000) / tau)) / (1 - Math.exp(-1000 / tau)), dark));
    const said = (background: LifetimeInput["background"], dark = 5) => {
      const o = input(trace("long", counts(y(dark), 9), 1), { background, exponentials: 2 });
      return lifetimeReport(o, solved(o)).cautions.join(" ");
    };
    expect(said("before")).toContain("counting scatter. First set the background to Fitted: light from the pulse before may still be there");
    expect(said("zero", 200)).toContain("counting scatter. First set the background to Fitted.");
    expect(said("free")).not.toMatch(/counting scatter|First set/);
  });

  it("explains what it can't fit", () => {
    expect(lifetime(input(trace("short", new Float64Array(12), 1)))).toContain("too few");
    expect(lifetime(input(trace("zero", new Float64Array(500), 1)))).toContain("No decay was found");
    expect(lifetime(input({ ...DECAY, x: DECAY.x.map((v) => v ** 2) }))).toContain("not evenly spaced");
    expect(lifetime(input(DECAY, { range: [10, 100] }))).toContain("Start the range after the peak");
  });

  it("never writes a number that isn't one", () => {
    const odd = [() => 5, (i: number) => i, (i: number) => 500 - i, (i: number) => (i === 200 ? 9000 : 0), (i: number) => (i === 200 ? 9000 : 3), (i: number) => (i < 200 ? 0 : 1), (i: number) => -i, (i: number) => (i % 7 ? 0 : 60), (i: number) => (i > 480 ? 1e6 : 0)];
    for (const f of odd) {
      const decay = trace("odd", Float64Array.from({ length: 500 }, (_, i) => f(i)), 0.1);
      for (const prompt of [undefined, trace("p", PULSE.slice(0, 500), 0.1, "irf"), decay]) {
        for (const exponentials of [1, 2, 3]) {
          const o = input(decay, { prompt, exponentials, phi: 0.5 });
          const r = lifetime(o);
          if (typeof r !== "string") expect(plainReport("t", lifetimeReport(o, r))).not.toMatch(/NaN|Infinity|undefined/);
        }
      }
    }
  });

  it("writes errors to the figure they allow", () => {
    expect(withError(24.0432, 0.0421)).toBe("24.04 \u00b1 0.04");
    expect(withError(6.0145, 0.0163)).toBe("6.014 \u00b1 0.016");
    expect(withError(1234, 56)).toBe("1234 \u00b1 56");
  });

  it("chooses and converts time units", () => {
    expect([timeUnit(20).name, timeUnit(5000).name, timeUnit(3e6).name]).toEqual(["ns", "\u03bcs", "ms"]);
    expect(convertX(2500, "ns", "us")).toBeCloseTo(2.5, 12);
    expect(convertX(2.5, "ms", "ns")).toBeCloseTo(2.5e6, 6);
    expect(toUnit(DECAY, "us").y).toEqual(DECAY.y); // counts per channel don't change
  });
});
