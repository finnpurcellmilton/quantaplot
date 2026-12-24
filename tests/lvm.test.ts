import { describe, expect, test } from "vitest";
import { openFile } from "../src/readers";

const HEAD = (sep = "\t", more: string[] = []) => ["LabVIEW Measurement", `Writer_Version${sep}2`, `Reader_Version${sep}2`, `Separator${sep}${sep === "," ? "Comma" : "Tab"}`, ...more, `Multi_Headings${sep}Yes`, `X_Columns${sep}No`, `Date${sep}2026/01/02`, `***End_of_Header***${sep}`, ""];
const part = (channels: number, lines: Record<string, string[]>, titles: string[], rows: string[][], sep = "\t") => [
  ["Channels", String(channels)].join(sep), ...Object.entries(lines).map(([k, v]) => [k, ...v, ""].join(sep)), `***End_of_Header***${sep}`, titles.join(sep), ...rows.map((r) => r.join(sep)), "",
];
const open = async (lines: string[], name = "run.lvm") => {
  const o = await openFile(new TextEncoder().encode(lines.join("\r\n")), name);
  if (!("traces" in o)) throw new Error("no traces");
  return o.traces;
};

describe("measurement files of LabVIEW", () => {
  test("times are counted from X0 where their column is empty", async () => {
    const all = await open([...HEAD(), ...part(2, { X_Dimension: ["Time", "Time"], Y_Unit_Label: ["Volts", "m/s^2"], X0: ["1.0E+0", "1.0E+0"], Delta_X: ["0.5", "0.5"] }, ["X_Value", "Force", "Response", "Comment"], [["", "1.5", "2"], ["", "1.6", "3", "a remark"], ["", "1.7", "4"]])]);
    expect(all.map((s) => [s.name, s.kind, s.xTitle, s.yTitle, [...s.x], [...s.y]])).toEqual([
      ["run (Force)", "other", "Time (s)", "Force (V)", [1, 1.5, 2], [1.5, 1.6, 1.7]],
      ["run (Response)", "other", "Time (s)", "Response (m/s^2)", [1, 1.5, 2], [2, 3, 4]],
    ]);
  });

  test("decimal commas, and commas between the cells", async () => {
    const lines = { X0: ["0,0E+0"], Delta_X: ["1,0E-3"] };
    const [comma] = await open([...HEAD("\t", ["Decimal_Separator\t,"]), ...part(1, lines, ["X_Value", "Untitled", "Comment"], [["", "0,25"], ["", "-1,5E-3"]])]);
    expect([comma.name, comma.yTitle, [...comma.x], [...comma.y]]).toEqual(["run", "Signal", [0, 0.001], [0.25, -0.0015]]);
    const between = await open([...HEAD(","), ...part(2, { X0: ["0", "0"], Delta_X: ["1", "1"] }, ["X_Value", "a", "b", "Comment"], [["0.0", "1", "2"], ["2.0E-6", "3", "4"]], ",")]);
    expect(between.map((s) => [[...s.x], [...s.y]])).toEqual([[[0, 2e-6], [1, 3]], [[0, 2e-6], [2, 4]]]);
  });

  test("each signal can have its own times", async () => {
    const all = await open([...HEAD(), ...part(2, {}, ["X_Value", "Voltage", "X_Value", "Weight", "Comment"], [["0", "1", "10", "5"], ["1", "2", "20", "6"], ["2", "3", "30", "7"]])]);
    expect(all.map((s) => [s.name, [...s.x]])).toEqual([["run (Voltage)", [0, 1, 2]], ["run (Weight)", [10, 20, 30]]]);
  });

  test("a recording in pieces is one, and measurements that begin again are several", async () => {
    const piece = (x0: string) => part(1, { X0: [x0], Delta_X: ["1"] }, ["X_Value", "Level", "Comment"], [["", "1"], ["", "2"]]);
    const [one, ...more] = await open([...HEAD(), ...piece("0"), ...piece("2"), ...piece("4")]);
    expect([more.length, [...one.x]]).toEqual([0, [0, 1, 2, 3, 4, 5]]);
    expect((await open([...HEAD(), ...piece("0"), ...piece("0")])).map((s) => s.name)).toEqual(["run 1", "run 2"]);
  });

  test("a voltage and a current are plotted against each other", async () => {
    const rows = Array.from({ length: 101 }, (_, i) => ["", String(-0.5 + i / 100), String(1e-3 * i)]);
    const [s, ...more] = await open([...HEAD(), ...part(2, { X_Dimension: ["Time", "Time"], Y_Unit_Label: ["Volts", "Amps"], X0: ["0", "0"], Delta_X: ["0.1", "0.1"] }, ["X_Value", "Voltage", "Current", "Comment"], rows)]);
    expect([more.length, s.kind, s.xUnit, s.yUnit, s.recorded?.scan, s.x[0], s.y[100]]).toEqual([0, "iv", "V", "A", "100 mV/s", -0.5, 0.1]);
  });

  test("a file without readings says so", async () => {
    await expect(open(HEAD())).rejects.toThrow("no readings");
  });
});
