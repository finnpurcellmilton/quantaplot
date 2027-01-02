import { describe, expect, it } from "vitest";
import { ringsOf, type Crystal } from "../src/core/lattice";
import { RADIATION } from "../src/core/powder";
import type { Spectrum } from "../src/core/types";
import { readWork, writeWork, type StoredWork } from "../src/core/work";
import { openFile } from "../src/readers";
import { join, zipped } from "./make";

/* Every file here is made up. Those of Bruker's .uxd and first .raw were laid out like real ones, the others like their descriptions. */

const enc = (s: string) => new TextEncoder().encode(s);
const angles = Array.from({ length: 61 }, (_, i) => 20 + 0.5 * i);
const counts = angles.map((x) => Math.round(50 + 900 * Math.exp(-(((x - 31) / 2) ** 2))));
const read = async (name: string, bytes: Uint8Array | string): Promise<Spectrum[]> => {
  const got = await openFile(typeof bytes === "string" ? enc(bytes) : bytes, name);
  if (!("traces" in got)) throw new Error(`read as ${Object.keys(got)}`);
  return got.traces;
};
const close = (got: ArrayLike<number>, want: number[], by = 1e-4) => {
  expect(got.length).toBe(want.length);
  want.forEach((v, i) => expect(Math.abs(got[i] - v)).toBeLessThan(by));
};
const isPattern = (t: Spectrum, tube = "Cu") => {
  close(t.x, angles);
  close(t.y, counts, 0.01);
  expect(t).toMatchObject({ kind: "xrd", xUnit: "2theta", radiation: { tube, first: RADIATION[tube as "Cu"].first } });
  expect(t.radiation!.guessed).toBeFalsy();
};

/** Bytes with numbers written at places. */
function bytes(size: number, put: (v: DataView, text: (at: number, s: string) => void) => void): Uint8Array {
  const b = new Uint8Array(size);
  put(new DataView(b.buffer), (at, s) => b.set(enc(s), at));
  return b;
}
const floats = (values: number[]) => new Uint8Array(Float32Array.from(values).buffer);

describe("files of Bruker and Siemens diffractometers", () => {
  const uxd = (data: string) => `; made up\n_FILEVERSION=2\n_SAMPLE='made up'\n_ANODE='Cu'\n_WL1=1.540600\n_WL2=1.544390\n_WLRATIO=0.500000\n; Data for range 1\n_DRIVE='COUPLED'\n_STEPTIME=2.000000\n_STEPSIZE=0.500000\n_START=20.000000\n_2THETA=20.000000\n${data}`;

  it("reads .uxd with counts alone, and with angles", async () => {
    const rows = Array.from({ length: 8 }, (_, i) => counts.slice(8 * i, 8 * i + 8).join("  ")).join("\n");
    const [a] = await read("a.uxd", uxd(`_COUNTS\n${rows}\n`));
    isPattern(a);
    expect(a.recorded).toMatchObject({ interval: "0.5\u00b0", averaging: "2 s" });
    isPattern((await read("b.uxd", uxd(`_2THETACOUNTS\n${angles.map((x, i) => `   ${x.toFixed(4)}   ${counts[i]}`).join("\n")}\n`)))[0]);
  });

  it("takes a 0 for the second line, or for its share, as K\u03b1\u2081 alone", async () => {
    const all = `_COUNTS\n${counts.join(" ")}\n`;
    for (const [from, to] of [["_WL2=1.544390", "_WL2=0.000000"], ["_WLRATIO=0.500000", "_WLRATIO=0.000000"]]) expect((await read("a.uxd", uxd(all).replace(from, to)))[0].radiation).toMatchObject({ tube: "Cu", second: undefined });
    // a file that says nothing of it was made with both, as with most instruments
    expect((await read("a.uxd", uxd(all).replace("_WL2=1.544390\n_WLRATIO=0.500000\n", "")))[0].radiation).toEqual(RADIATION.Cu);
  });

  it("reads several scans, and calls a rocking curve what it is", async () => {
    const more = `_COUNTS\n${counts.join(" ")}\n; Data for range 2\n_DRIVE='THETA'\n_STEPSIZE=0.01\n_START=15\n_COUNTS\n${counts.join(" ")}\n`;
    const [a, b] = await read("a.uxd", uxd(more));
    isPattern(a);
    expect(b).toMatchObject({ kind: "other", xUnit: "other", xTitle: "\u03b8 (\u00b0)" });
  });

  it("reads .raw, first version", async () => {
    const head = bytes(712, (v, text) => {
      text(0, "RAW1.01");
      v.setInt32(12, 1, true);
      text(608, "Cu");
      v.setFloat64(624, 1.5406, true);
      v.setFloat64(632, 1.54439, true);
    });
    const range = bytes(304, (v) => {
      v.setUint32(0, 304, true);
      v.setUint32(4, counts.length, true);
      v.setFloat64(16, 20, true);
      v.setFloat64(176, 0.5, true);
      v.setFloat32(192, 2, true);
    });
    const file = join(head, range, floats(counts));
    isPattern((await read("a.raw", file))[0]);
    await expect(read("a.raw", file.slice(0, 1100))).rejects.toThrow(/ends too early/);
  });

  it("reads .raw, versions 2 and 4, and the one before them", async () => {
    const second = join(
      bytes(256, (v, text) => (text(0, "RAW2"), v.setUint16(4, 1, true), text(188, "Cu"), v.setFloat32(190, 1.5406, true), v.setFloat32(194, 1.54439, true))),
      bytes(48, (v) => (v.setUint16(0, 48, true), v.setUint16(2, counts.length, true), v.setFloat32(8, 1, true), v.setFloat32(12, 0.5, true), v.setFloat32(16, 20, true))),
      floats(counts),
    );
    isPattern((await read("a.raw", second))[0]);
    const fourth = join(
      bytes(61, (_, text) => text(0, "RAW4.00")),
      bytes(120, (v, text) => (v.setUint32(0, 30, true), v.setUint32(4, 120, true), v.setFloat64(80, 1.5406, true), v.setFloat64(88, 1.54439, true), text(116, "Cu"))),
      bytes(160, (v, text) => (text(32, "Locked Coupled"), v.setFloat64(72, 20, true), v.setFloat64(80, 0.5, true), v.setUint32(88, counts.length, true), v.setFloat32(92, 1, true), v.setUint32(136, 4, true))),
      floats(counts),
    );
    isPattern((await read("a.raw", fourth))[0]);
    const old = join(
      bytes(156, (v, text) => (text(0, "RAW "), v.setUint32(4, counts.length, true), v.setFloat32(8, 1, true), v.setFloat32(12, 0.5, true), v.setFloat32(24, 20, true), v.setFloat32(72, 1.5406, true))),
      floats(counts),
    );
    isPattern((await read("a.raw", old))[0]);
  });

  it("reads .brml", async () => {
    const datum = angles.map((x, i) => `<Datum>1,1,${x},${x / 2},${counts[i]}</Datum>`).join("");
    const file = zipped({
      "Experiment0/DataContainer.xml": "<x/>",
      "Experiment0/RawData0.xml": `<?xml version="1.0"?><RawData><FixedInformation><TubeMaterial>Cu</TubeMaterial><WaveLengthAlpha1 Value="1.5406"/><WaveLengthAlpha2 Value="1.54439"/></FixedInformation><DataRoutes><DataRoute><TimePerStep>0.5</TimePerStep>${datum}</DataRoute></DataRoutes></RawData>`,
    });
    isPattern((await read("a.brml", file))[0]);
  });

  /** A scan as newer programs write it, which say what stands in each column. */
  const scanOf = (rows: string, views: string, axes = "") =>
    `<?xml version="1.0"?><RawData xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><FixedInformation><TubeMaterial>Cu</TubeMaterial><WaveLengthAlpha1 Value="1.5406"/><WaveLengthAlpha2 Value="1.54439"/></FixedInformation><DataRoutes><DataRoute><ScanInformation><TimePerStep>1</TimePerStep><ScanAxes>${axes}</ScanAxes></ScanInformation><DataViews><RawDataView xsi:type="FixedRawDataView" Start="0" Length="1" LogicName="MeasuredTime"/><RawDataView xsi:type="FixedRawDataView" Start="1" Length="1" LogicName="AbsorptionFactor"/>${views}</DataViews>${rows}</DataRoute></DataRoutes></RawData>`;
  const turned = (...fields: [string, string][]) => `<RawDataView xsi:type="VaryingRawDataView" Start="2" Length="${fields.length}"><Varying LogicName="ScanAxes">${fields.map(([name, seen]) => `<FieldDefinitions FieldName="${name}"><VisibleName>${seen}</VisibleName></FieldDefinitions>`).join("")}</Varying></RawDataView>`;
  const space = (at: number, n = 3) => `<RawDataView xsi:type="VaryingRawDataView" Start="${at}" Length="${n}"><Varying LogicName="RecSpace"><FieldDefinitions FieldName="RecSpX"/></Varying></RawDataView>`;
  const recorded = (at: number, n = 1) => `<RawDataView xsi:type="RecordedRawDataView" Start="${at}" Length="${n}"><Recording LogicName="ScanCounter1"/></RawDataView>`;

  it("takes the counts of .brml from the column that the file names, not from a place in reciprocal space", async () => {
    // the attenuator's factor is in the counts already
    const rows = angles.map((x, i) => `<Datum>1,${counts[i] > 500 ? 8.3 : 1},${x},${x / 2},${-0.14 + i / 9000},0,${2 + i / 900},${counts[i]}</Datum>`).join("");
    isPattern((await read("a.brml", zipped({ "Experiment0/RawData0.xml": scanOf(rows, turned(["TwoTheta", "2Theta"], ["Theta", "Omega"]) + space(4) + recorded(7)) })))[0]);
  });

  it("takes a rocking curve in .brml for no pattern", async () => {
    const rows = angles.map((x, i) => `<Datum>1,1,${x},${counts[i]}</Datum>`).join("");
    const [t] = await read("a.brml", zipped({ "Experiment0/RawData0.xml": scanOf(rows, turned(["Theta", "Omega"]) + recorded(3)) }));
    expect(t).toMatchObject({ kind: "other", xTitle: "Omega (\u00b0)" });
    close(t.y, counts, 0.01);
  });

  it("reads the scans of a detector that stood still, as for a map of reciprocal space", async () => {
    const axes = `<ScanAxisInfo AxisName="TwoTheta"><Reference>20</Reference><Start>-0</Start><Stop>${0.5 * counts.length}</Stop><Increment>0.5</Increment></ScanAxisInfo>`;
    const one = scanOf(`<Datum>10,1,35.2,-0.28,0,5.25,${counts.join(",")}</Datum>`, turned(["TwoTheta", "2Theta"]) + space(3, 3 * counts.length + 3) + recorded(6, counts.length), axes);
    const got = await read("a.brml", zipped({ "Experiment0/RawData0.xml": one, "Experiment0/RawData1.xml": one }));
    expect(got.length).toBe(2);
    got.forEach((t) => isPattern(t));
  });

  const ranged = (n: number, step: number, size: number) =>
    join(
      bytes(61, (_, text) => text(0, "RAW4.00")),
      bytes(120, (v, text) => (v.setUint32(0, 30, true), v.setUint32(4, 120, true), v.setFloat64(80, 1.5406, true), v.setFloat64(88, 1.54439, true), text(116, "Cu"))),
      bytes(160, (v, text) => (text(32, "Locked Coupled"), v.setFloat64(72, 20, true), v.setFloat64(80, step, true), v.setUint32(88, n, true), v.setFloat32(92, 1, true), v.setUint32(136, size, true))),
    );

  it("reads .raw of the fourth kind that keeps another number beside each reading", async () => {
    const pairs = bytes(8 * counts.length, (v) => counts.forEach((c, i) => (v.setFloat32(8 * i, c, true), v.setUint32(8 * i + 4, 1, true))));
    isPattern((await read("a.raw", join(ranged(counts.length, 0.5, 8), pairs)))[0]);
  });

  it("keeps the angles of a long scan right to its end", async () => {
    const [n, step] = [7000, 0.010520349];
    const [t] = await read("a.raw", join(ranged(n, step, 4), floats(Array.from({ length: n }, (_, i) => i % 50))));
    expect(Math.abs(t.x[n - 1] - (20 + (n - 1) * step))).toBeLessThan(2e-5);
  });
});

describe("files of PANalytical, Philips and Rigaku diffractometers", () => {
  const xrdml = (data: string, more = "") => `<?xml version="1.0"?><xrdMeasurements xmlns="http://www.xrdml.com/XRDMeasurement/1.3"><xrdMeasurement><usedWavelength intended="K-Alpha"><kAlpha1 unit="Angstrom">1.5405980</kAlpha1><kAlpha2 unit="Angstrom">1.5444260</kAlpha2><ratioKAlpha2KAlpha1>0.5000</ratioKAlpha2KAlpha1></usedWavelength><incidentBeamPath><xRayTube><anodeMaterial>Cu</anodeMaterial></xRayTube></incidentBeamPath><scan scanAxis="Gonio"><dataPoints><positions axis="2Theta" unit="deg"><startPosition>20</startPosition><endPosition>50</endPosition></positions><positions axis="Omega" unit="deg"><startPosition>10</startPosition><endPosition>25</endPosition></positions><commonCountingTime unit="seconds">1.5</commonCountingTime>${more}${data}</dataPoints></scan></xrdMeasurement></xrdMeasurements>`;

  it("reads .xrdml, and puts back what an attenuator took", async () => {
    isPattern((await read("a.xrdml", xrdml(`<intensities unit="counts">${counts.join(" ")}</intensities>`)))[0]);
    const factor = counts.map((c) => (c > 500 ? 10 : 1));
    const [t] = await read("a.xrdml", xrdml(`<counts unit="counts">${counts.map((c, i) => c / factor[i]).join(" ")}</counts>`, `<beamAttenuationFactors>${factor.join(" ")}</beamAttenuationFactors>`));
    isPattern(t);
    expect(t.recorded).toMatchObject({ averaging: "1.5 s" });
  });

  const udf = `SampleIdent,made up,/\nAnode,Cu,/\nLabdaAlpha1,1.54060,/\nLabdaAlpha2,1.54439,/\nDataAngleRange,   20.0000,   50.0000,/\nScanStepSize,   0.500,/\nScanStepTime,   1.00,/\nRawScan\n${counts.join(",  ")}/\n`;
  const rd = join(
    bytes(250, (v, text) => (text(0, "V3RD"), v.setFloat64(214, 0.5, true), v.setFloat64(222, 20, true), v.setFloat64(230, 50, true))),
    new Uint8Array(Uint16Array.from(counts, (c) => Math.ceil(Math.sqrt(100 * c))).buffer),
  );

  it("reads .udf and the .rd before it", async () => {
    isPattern((await read("a.udf", udf))[0]);
    const [t] = await read("a.rd", rd);
    close(t.x, angles);
    // roots are kept as whole numbers, which rounds the counts
    t.y.forEach((v, i) => expect(Math.abs(v - counts[i])).toBeLessThan(1 + 0.25 * Math.sqrt(counts[i])));
  });

  const ras = `*RAS_DATA_START\n*RAS_HEADER_START\n*HW_XG_TARGET_NAME "Cu"\n*HW_XG_WAVE_LENGTH_ALPHA1 "1.540593"\n*HW_XG_WAVE_LENGTH_ALPHA2 "1.544414"\n*MEAS_SCAN_AXIS_X "TwoThetaTheta"\n*MEAS_SCAN_UNIT_Y "counts"\n*RAS_HEADER_END\n*RAS_INT_START\n${angles.map((x, i) => `${x.toFixed(4)} ${(counts[i] / (counts[i] > 500 ? 10 : 1)).toFixed(4)} ${counts[i] > 500 ? "10.0000" : "1.0000"}`).join("\n")}\n*RAS_INT_END\n*RAS_DATA_END\n`;

  const asc = `*TYPE \t\t=  Raw\n*WAVE_LENGTH1\t=  1.54059\n*TARGET_NAME =  Cu\n*BEGIN\n*START\t\t=  20.000\n*STOP\t\t=  50.000\n*STEP\t\t=  0.500\n*COUNT\t\t=  ${counts.length}\n${counts.join(", ")}\n*END\n*EOF\n`;

  it("reads .ras, .rasx and .asc", async () => {
    isPattern((await read("a.ras", ras))[0]);
    expect((await read("a.ras", ras.replace("TwoThetaTheta", "Omega")))[0]).toMatchObject({ kind: "other", xTitle: "Omega (\u00b0)" });
    expect((await read("a.ras", ras.replace("1.544414", "0.000000")))[0].radiation).toMatchObject({ tube: "Cu", second: undefined });
    isPattern((await read("a.rasx", zipped({ "root.xml": "<x/>", "Data0/MesurementConditions0.xml": "<x><TargetName>Cu</TargetName><WavelengthKalpha1>1.540593</WavelengthKalpha1><WavelengthKalpha2>1.544414</WavelengthKalpha2></x>", "Data0/Profile0.txt": angles.map((x, i) => `${x}\t${counts[i]}\t1`).join("\n") })))[0]);
    isPattern((await read("a.asc", asc))[0]);
  });

  it("says what was turned in a .rasx, and its unit", async () => {
    const about = (axis: string, unit = "counts") => `<x><TargetName>Cu</TargetName><WavelengthKalpha1>1.540593</WavelengthKalpha1><WavelengthKalpha2>1.544414</WavelengthKalpha2><ScanInformation><AxisName>${axis}</AxisName><Start>20</Start><Stop>50</Stop><Speed>2.5</Speed><SpeedUnit>sec</SpeedUnit><IntensityUnit>${unit}</IntensityUnit></ScanInformation></x>`;
    const file = (from: number, xml: string, n = counts.length) => zipped({ "Data0/MesurementConditions0.xml": xml, "Data0/Profile0.txt": angles.slice(0, n).map((x, i) => `${x + from}\t${counts[i]}\t1`).join("\n") });
    const [t] = await read("a.rasx", file(0, about("TwoThetaTheta", "cps")));
    isPattern(t);
    expect(t).toMatchObject({ yUnit: "counts/s", recorded: { averaging: "2.5 s" }, warnings: [] });
    // turned about the normal of the surface, and by angles that no pattern has
    expect((await read("a.rasx", file(-60, about("Phi"))))[0]).toMatchObject({ kind: "other", xTitle: "Phi (\u00b0)" });
    expect((await read("a.rasx", file(0, about("TwoThetaTheta"), 40)))[0].warnings.join()).toContain("goes to 50");
  });

  it("takes an attenuator of 0 for none", async () => {
    const [top] = ras.split("*RAS_INT_START");
    isPattern((await read("a.ras", `${top}*RAS_INT_START\n${angles.map((x, i) => `${x} ${counts[i]} 0.0000`).join("\n")}\n*RAS_INT_END\n`))[0]);
  });

  it("leaves the readings of a copy that broke off at their angles, and says so", async () => {
    const more = `<positions axis="2Theta"><listPositions>${angles.join(" ")}</listPositions></positions>`;
    const listed = xrdml(`<counts unit="counts">${counts.join(" ")}</counts>`, more).replace(/<positions axis="2Theta" unit.*?<\/positions>/, "");
    const thinned = xrdml(`<counts unit="counts">${counts.map((c) => c / 10).join(" ")}</counts>`, `<beamAttenuationFactors>${counts.map(() => 10).join(" ")}</beamAttenuationFactors>`);
    for (const [name, file] of [["a.udf", udf], ["a.rd", rd], ["a.ras", ras.replace("*MEAS", '*MEAS_SCAN_START "20.0000"\n*MEAS_SCAN_STOP "50.0000"\n*MEAS')], ["a.asc", asc], ["a.xrdml", listed], ["b.xrdml", thinned]] as const) {
      const [whole] = await read(name, file);
      expect(whole.warnings).toEqual([]);
      const end = typeof file === "string" && name.endsWith(".xrdml") ? file.indexOf("</counts>") : file.length;
      const [part] = await read(name, file.slice(0, end - (name === "a.ras" ? 130 : 45)));
      const n = part.x.length;
      expect(n).toBeGreaterThan(20);
      expect(n).toBeLessThan(59);
      close(part.x, angles.slice(0, n));
      close(part.y, [...whole.y].slice(0, n), 1e-9);
      expect(part.warnings).toEqual([`The file says that this scan goes to 50\u00b0, and its readings end at ${angles[n - 1]}\u00b0. The file may have been cut off, or the scan was stopped.`]);
    }
    expect((await read("a.ras", ras.slice(0, -130)))[0].warnings).toEqual(["This file ends too early, so the last readings of this scan are missing."]);
    // between the first angle and the last, nobody can tell where the readings that are left belong
    const file = xrdml(`<intensities unit="counts">${counts.join(" ")}</intensities>`);
    const cut = file.slice(0, file.indexOf("</intensities>") - 45);
    await expect(read("a.xrdml", cut)).rejects.toThrow("ends too early, so the angles of its readings aren\u2019t known. Look for another copy");
    const [scan] = /<scan .*<\/scan>/.exec(file)!;
    const two = await read("a.xrdml", cut.replace("<scan ", `${scan}<scan `));
    expect(two).toHaveLength(1);
    close(two[0].x, angles);
    expect(two[0].warnings).toEqual(["The file ends too early in its last scan, so the angles of the readings there aren\u2019t known. That scan was left out."]);
    expect((await read("a.xrdml", file.slice(0, -40)))[0].warnings).toEqual(["This file ends too early, so it may have had more scans."]);
  });
});

describe("patterns in plain columns", () => {
  const table = (head: string, x: number[], y: number[], by = "\t") => `${head ? `${head}\n` : ""}${x.map((v, i) => `${v}${by}${y[i]}`).join("\n")}\n`;

  it("are known by their titles", async () => {
    for (const head of ["2theta\tIntensity", "2\u03b8 (\u00b0)\tCounts", "2-Theta (deg)\tcps", "Two Theta\tI"]) expect((await read("a.txt", table(head, angles, counts)))[0], head).toMatchObject({ kind: "xrd", xUnit: "2theta" });
    const q = angles.map((x) => x / 10);
    const [a] = await read("a.csv", table("q (nm^-1),I", q.map((v) => 10 * v), counts, ","));
    expect(a).toMatchObject({ kind: "xrd", xUnit: "q" });
    close(a.x, q);
  });

  it("are known by their looks where there are no titles, and copper is then a guess", async () => {
    const x = Array.from({ length: 3001 }, (_, i) => Number((10 + 0.02 * i).toFixed(2)));
    const y = x.map((v) => Math.round(100 + 900 * Math.exp(-(((v - 38) / 0.5) ** 2))));
    const [t] = await read("a.txt", table("", x, y, "  "));
    expect(t).toMatchObject({ kind: "xrd", xUnit: "2theta", xUnitGuessed: true, radiation: { tube: "Cu", guessed: true } });
    expect((await read("a.xye", x.map((v, i) => `${v} ${y[i]} ${Math.sqrt(y[i]).toFixed(3)}`).join("\n")))[0]).toMatchObject({ kind: "xrd", name: "a" });
    // a current that was read every tenth of a second isn't a pattern, and neither is a decay
    expect((await read("a.txt", table("", x, y.map((v) => v * 1e-6)))).every((s) => s.kind !== "xrd")).toBe(true);
    expect((await read("a.txt", table("Time (ns)\tCounts", x, y)))[0].xUnit).toBe("ns");
  });
});

const CIF = `#made up
data_test
_chemical_formula_sum 'Br3 Cs Pb'
_chemical_name_mineral ?
_cell_length_a 8.200(2)
_cell_length_b 11.750(3)
_cell_length_c 8.250(2)
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
_symmetry_space_group_name_H-M 'P n m a'
loop_
_symmetry_equiv_pos_as_xyz
x,y,z
1/2+x,1/2-y,1/2-z
-x,1/2+y,-z
1/2-x,-y,1/2+z
-x,-y,-z
1/2-x,1/2+y,1/2+z
x,1/2-y,z
1/2+x,y,1/2-z
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
_atom_site_occupancy
Pb1 Pb2+ 0.5 0 0 1
Cs1 Cs1+ 0.47(1) 0.25 0.99 1
Br1 Br1- 0.01 0.25 0.05 1
Br2 Br1- 0.205 0.03 0.795 0.9
`;

describe("crystal structures", () => {
  const crystalIn = async (text: string, name = "a.cif"): Promise<Crystal> => {
    const got = await openFile(enc(text), name);
    if (!("crystals" in got)) throw new Error("no crystal");
    return got.crystals[0];
  };

  it("fill the cell by its symmetry", async () => {
    const c = await crystalIn(CIF);
    expect(c.name).toBe("CsPbBr_{3}");
    expect(c.source).toContain("a.cif");
    close(c.cell, [0.82, 1.175, 0.825, 90, 90, 90], 1e-9);
    const count = (e: string) => c.atoms!.filter((a) => a.element === e).length;
    expect([count("Cs"), count("Pb"), count("Br")]).toEqual([4, 4, 12]);
    expect(c.atoms!.filter((a) => a.share === 0.9)).toHaveLength(8);
    expect(ringsOf(c, 0.3).length).toBeGreaterThan(3);
  });

  it("say what is missing", async () => {
    await expect(crystalIn(CIF.replace(/loop_\n_symmetry[\s\S]*?(?=loop_\n_atom)/, ""))).rejects.toThrow(/doesn\u2019t list its symmetry operations \(its space group is Pnma\)/);
    await expect(crystalIn(CIF.replace(/loop_\n_atom[\s\S]*$/, ""))).rejects.toThrow(/no crystal structure/);
    await expect(crystalIn(CIF.replace("Pb1 Pb2+", "Qq1 Qq"))).rejects.toThrow(/aren\u2019t known elements: Qq/);
  });

  it("are saved with the work, and so are the X-rays", async () => {
    const c = await crystalIn(CIF);
    const [t] = await read("a.udf", `SampleIdent,made up,/\nAnode,Mo,/\nLabdaAlpha1,0.70932,/\nLabdaAlpha2,0.71361,/\nDataAngleRange,20,50,/\nScanStepSize,0.5,/\nRawScan\n${counts.join(",")}/\n`);
    isPattern(t, "Mo");
    const work = { traces: [{ ...t, id: 1, visible: true }], pictures: [], molecules: [], settings: {}, crystals: [c] } as unknown as StoredWork;
    const back = readWork(writeWork(work, "0"));
    expect(back.crystals).toEqual([c]);
    expect(back.traces[0].radiation).toMatchObject({ tube: "Mo", first: RADIATION.Mo.first });
    // damaged ones are left out
    const bad = JSON.parse(writeWork(work, "0"));
    bad.crystals[0].cell[0] = "wide";
    expect(readWork(JSON.stringify(bad)).crystals).toEqual([]);
  });
});
