import { describe, expect, it } from "vitest";
import type { Micrograph } from "../src/core/micrograph";
import { openFile } from "../src/readers";
import { plainUnit } from "../src/readers/afm";
import { gsf, gwy, ibw, jpk, mdtMeasured, mdtScan, nanoscope, nanoscopeForce, nid, park, sxm, wsxm, type Scan } from "./make-probes";

const [W, H] = [6, 4];
/** Every height is different and no corner is like another, so a picture that is turned or mirrored shows. */
const scan: Scan = { width: W, height: H, nm: Array.from({ length: W * H }, (_, i) => 5 + 1.25 * (i % W) + 9.5 * Math.floor(i / W) + (i === 8 ? 20 : 0)), across: 300, down: 200 };

const picture = async (b: Uint8Array, name: string): Promise<Micrograph> => {
  const o = await openFile(b, name);
  if (!("pictures" in o)) throw new Error(`opened as ${Object.keys(o)}`);
  return o.pictures[0];
};
const said = (p: Promise<unknown>) => p.then(() => "nothing", (e: Error) => `${e.name}: ${e.message}`);
/** The largest difference from what was put in. */
const off = (m: Pick<Micrograph, "data">, want = scan.nm) => Math.max(...want.map((v, i) => Math.abs(m.data[i] - v)));

describe("files of atomic force microscopes", () => {
  const kinds: [string, Uint8Array, string, object][] = [
    ["NanoScope", nanoscope(scan), "a.spm", { method: "AFM", instrument: "Bruker Made-up 8", mode: "tapping mode", rate: 1.5 }],
    ["NanoScope from version 9.2 on", nanoscope(scan, { version: "0x09200000", wide: true }), "a.spm", { mode: "tapping mode" }],
    ["Igor of Asylum", ibw(scan, [["HeightTrace", 1e-9], ["PhaseTrace", 1]]), "a.ibw", { method: "AFM", instrument: "Asylum Research Made-up 3D", mode: "tapping mode", rate: 0.75 }],
    ["Igor with the large byte first", ibw(scan, [["HeightTrace", 1e-9]], { little: false }), "a.ibw", { method: "AFM" }],
    ["JPK", jpk(scan), "a.jpk", { instrument: "JPK", mode: "tapping mode", rate: 0.5 }],
    ["Park", park(scan), "a.tiff", { instrument: "Park Systems", mode: "non-contact mode", rate: 0.8 }],
    ["Nanosurf", nid(scan), "a.nid", { instrument: "Nanosurf", mode: "tapping mode", rate: 2 }],
    ["Nanonis, scanned down", sxm(scan), "a.sxm", { method: "STM", instrument: "Nanonis", rate: 0.25 }],
    ["Nanonis, scanned up", sxm(scan, { up: true, by: "Oscillation Control Phase" }), "a.sxm", { method: "AFM" }],
    ["NT-MDT", mdtScan(scan), "a.mdt", { instrument: "NT-MDT" }],
    ["NT-MDT with axes", mdtMeasured(scan), "a.mdt", { instrument: "NT-MDT" }],
    ["Gwyddion", gwy(scan), "a.gwy", { method: "AFM" }],
    ["Gwyddion's simple format", gsf(scan), "a.gsf", { method: "AFM" }],
  ];

  it.each(kinds)("reads heights and scale from %s", async (_, bytes, name, recorded) => {
    const m = await picture(bytes, name);
    expect([m.name, m.width, m.height, m.zUnit, m.unit, m.scaleFrom]).toEqual(["a", W, H, "nm", "nm", "file"]);
    expect(m.channel).toMatch(/^(Height|Topography)$/);
    expect(off(m)).toBeLessThan(0.0051);
    expect(m.pixel).toBeCloseTo(50, 3);
    expect(m.recorded).toMatchObject(recorded);
    expect(m.warnings).toEqual([]);
  });

  it.each([["double", 1e-5], ["short", 0.001]] as const)("reads WSxM files with %s numbers, whose heights start at the lowest point", async (type, near) => {
    const m = await picture(wsxm(scan, type), "a.stp");
    expect(off(m, scan.nm.map((v) => v - 5))).toBeLessThan(near);
    expect([m.channel, m.zUnit, m.pixel!.toFixed(6)]).toEqual(["Height", "nm", "50.000000"]);
  });

  it("keeps the other channels with their units", async () => {
    const of = async (b: Uint8Array, name: string) => ((await picture(b, name)).others ?? []).map((l) => `${l.channel} (${l.zUnit}) ${l.data[(H - 1) * W]}`);
    // the bottom left corner is the first number in most files
    expect(await of(nanoscope(scan), "a.spm")).toEqual(["Phase (\u00b0) 0"]);
    expect(await of(ibw(scan, [["HeightRetrace", 1e-9], ["HeightTrace", 1e-9], ["PhaseTrace", 1]]), "a.ibw")).toEqual(["Height, backwards (nm) 33.5", "Phase (\u00b0) 33.5"]);
    expect(await of(jpk(scan, { backwards: true }), "a.jpk")).toEqual(["Height, backwards (nm) 33.5", "Phase (\u00b0) 0"]);
    expect(await of(gwy(scan), "a.gwy")).toEqual([`Phase (\u00b0) ${(H - 1) * W}`]);
    const [back, current] = (await picture(sxm(scan), "a.sxm")).others!;
    expect([back.channel, off(back) < 1e-5, current.channel, current.zUnit]).toEqual(["Height, backwards", true, "Current", "pA"]);
    const [other] = (await picture(nid(scan), "a.nid")).others!;
    expect([other.channel, off(other, scan.nm.map((v) => v + 1)) < 1e-5]).toEqual(["Height, backwards", true]);
  });

  it("gives a sensor that nobody calibrated in volts", async () => {
    const m = await picture(ibw(scan, [["HeightTrace", 1e-9], ["ZSensorTrace", 0.1]]), "a.ibw");
    expect([m.others![0].channel, m.others![0].zUnit]).toEqual(["Z sensor", "V"]);
  });

  it("leaves out lines that were never scanned, and says so", async () => {
    const m = await picture(sxm(scan, { stop: 3 }), "a.sxm");
    expect([m.width, m.height, m.pixel]).toEqual([W, 3, 50]);
    expect(off(m, scan.nm.slice(0, 3 * W))).toBeLessThan(1e-5);
    expect(m.warnings).toEqual(["The scan was stopped early: 3 of 4 lines were recorded."]);
    // the last line of a scan from the bottom up is at the top
    const up = await picture(sxm(scan, { up: true, stop: 3 }), "a.sxm");
    expect(off(up, scan.nm.slice(W))).toBeLessThan(1e-5);
  });

  it("makes pixels square where there are fewer lines than points", async () => {
    const flat: Scan = { width: 8, height: 4, nm: Array.from({ length: 32 }, (_, i) => 10 + (i % 8) + 4 * Math.floor(i / 8)), across: 80, down: 80 };
    const m = await picture(gsf(flat), "a.gsf");
    expect([m.width, m.height]).toEqual([8, 8]);
    expect(m.pixel).toBeCloseTo(10, 5);
    // a tilted plane stays one, apart from the rim
    expect([m.data[8 * 2 + 3], m.data[8 * 5 + 3]].map((v) => v.toFixed(3))).toEqual([(10 + 3 + 4 * 0.75).toFixed(3), (10 + 3 + 4 * 2.25).toFixed(3)]);
  });

  it("goes without a scale that can't be right", async () => {
    expect((await picture(gsf({ ...scan, across: -300 }), "a.gsf")).pixel).toBeUndefined();
    expect((await picture(gsf({ ...scan, across: 3e30, down: 2e30 }), "a.gsf")).pixel).toBeUndefined();
  });

  it("knows units in all their spellings", () => {
    const u = (s: string) => {
      const { unit, by } = plainUnit(s);
      return `${by} ${unit}`;
    };
    expect(["nm", "\u00b5m", "um", "~m", "m", "\u00c5", "mV", "kHz", "deg", "\u00ba", "nN", "Arb", "log(Pa)", "N/m", "MPa"].map(u)).toEqual(["1e-9 m", "0.000001 m", "0.000001 m", "0.000001 m", "1 m", "1e-10 m", "0.001 V", "1000 Hz", "1 \u00b0", "1 \u00b0", "1e-9 N", "1 ", "1 log(Pa)", "1 N/m", "1000000 Pa"]);
  });

  it("says what is wrong with a file", async () => {
    for (const [, bytes, name] of kinds.filter(([, , name]) => name !== "a.sxm")) expect(await said(openFile(bytes.slice(0, bytes.length - (name === "a.ibw" ? 200 : 60)), name)), name).toMatch(/ReadError: .*(cut short or damaged|no picture)/);
    const cut = await picture(sxm(scan).slice(0, -60), "a.sxm");
    expect([cut.others!.map((l) => l.channel), cut.warnings]).toEqual([["Height, backwards"], ["The file ends early, so some of its channels are missing."]]);
    expect(await said(openFile(sxm(scan).slice(0, -260), "a.sxm"))).toMatch(/cut short or damaged/);
    expect(await said(openFile(nanoscopeForce(), "a.spm"))).toMatch(/force curves and no picture/);
    expect(await said(openFile(nid(scan, { curves: true }), "a.nid"))).toMatch(/curves and no picture/);
    expect(await said(openFile(Uint8Array.from([0x89, 0x48, 0x44, 0x46, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]), "a.nhf"))).toMatch(/HDF5.*Gwyddion/);
  });

  it("gives up on a damaged file instead of hanging", async () => {
    // a page that points back at itself, and counts that are far too high
    const loop = jpk(scan);
    const v = new DataView(loop.buffer);
    const second = v.getUint32(8 + 2 + 12 * v.getUint16(8, true), true);
    v.setUint32(second + 2 + 12 * v.getUint16(second, true), second, true);
    expect((await picture(loop, "a.jpk")).width).toBe(W);
    const many = new TextDecoder("latin1").decode(nid(scan)).replace("GroupCount=2", "GroupCount=999999999").replace("Gr0-Count=1", "Gr0-Count=999999999");
    const start = performance.now();
    await said(openFile(Uint8Array.from(many, (c) => c.charCodeAt(0)), "a.nid"));
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
