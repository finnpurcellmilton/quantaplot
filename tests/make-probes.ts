/** Builds small files with made-up heights, laid out as the programs of atomic force microscopes write them. */

const ascii = (s: string): number[] => [...s].map((c) => c.charCodeAt(0) & 255);
const put = (size: number, write: (v: DataView) => void): number[] => {
  const b = new Uint8Array(size);
  write(new DataView(b.buffer));
  return [...b];
};
const i16 = (n: number, little = true) => put(2, (v) => v.setInt16(0, n, little));
const u16 = (n: number, little = true) => put(2, (v) => v.setUint16(0, n, little));
const i32 = (n: number, little = true) => put(4, (v) => v.setInt32(0, n, little));
const u32 = (n: number, little = true) => put(4, (v) => v.setUint32(0, n, little));
const u64 = (n: number) => put(8, (v) => v.setBigUint64(0, BigInt(n), true));
const f32 = (n: number, little = true) => put(4, (v) => v.setFloat32(0, n, little));
const f64 = (n: number, little = true) => put(8, (v) => v.setFloat64(0, n, little));
const zeros = (n: number): number[] => new Array<number>(Math.max(0, n)).fill(0);
const fixed = (s: string, n: number): number[] => [...ascii(s), ...zeros(n)].slice(0, n);

/** Heights in nm, row by row from the top left as one sees them, and the size of the scan in nm. */
export interface Scan {
  width: number;
  height: number;
  nm: number[];
  across: number;
  down: number;
}
const rows = (s: Scan): number[][] => Array.from({ length: s.height }, (_, y) => s.nm.slice(y * s.width, (y + 1) * s.width));
/** The order of most of these programs: the bottom line first. */
const bottomUp = (s: Scan): number[] => rows(s).reverse().flat();

/* ---------- Bruker NanoScope ---------- */

/** One height channel and one phase channel. A step of the converter is 0.01 nm. */
export function nanoscope(s: Scan, { version = "0x08150300", wide = false, back = false } = {}): Uint8Array {
  const start = 4096;
  const size = (wide ? 4 : 2) * s.width * s.height;
  // the range of the converter in volts, with 10 nm for each volt
  const range = (0.01 * 65536) / 10;
  const image = (k: number, name: string, scale: string) => [
    "\\*Ciao image list", `\\Data offset: ${start + k * size}`, `\\Data length: ${size}`, "\\Bytes/pixel: 2", `\\Samps/line: ${s.width}`, `\\Number of lines: ${s.height}`,
    `\\Scan Size: ${s.across} ${s.down} nm`, `\\Line Direction: ${back ? "Retrace" : "Trace"}`, `\\@2:Image Data: S [${name}] "${name}"`, `\\@2:Z scale: ${scale}`,
  ];
  const head = [
    "\\*File list", `\\Version: ${version}`, "\\*Equipment list", "\\Description: Made-up 8", "\\*Scanner list", "\\@Sens. Zsens: V 10.00000 nm/V",
    "\\*Ciao scan list", "\\Scan Rate: 1.5", `\\@MicroscopeList: S [TappingMode] "Tapping"`, "\\@Sens. Phase: V 1.000000 \u00ba/V",
    ...image(0, "Height", `V [Sens. Zsens] (0.001 V/LSB) ${range.toFixed(6)} V`), ...image(1, "Phase", "V [Sens. Phase] (0.01 \u00ba/LSB) 655.36 \u00ba"), "\\*File list end", "",
  ].join("\r\n");
  const word = wide ? i32 : i16;
  const heights = bottomUp(s).flatMap((v) => word(Math.round(v / 0.01)));
  return Uint8Array.from([...fixed(`${head}\x1a`, start), ...heights, ...bottomUp(s).flatMap((_, i) => word(i))]);
}

/** Force curves, which hold no picture. */
export const nanoscopeForce = (): Uint8Array => Uint8Array.from(ascii("\\*Force file list\r\n\\Version: 0x08150300\r\n\\*Ciao force image list\r\n\\Data offset: 4096\r\n\\*File list end\r\n"));

/* ---------- Igor Pro ---------- */

/** Layers in metres or in degrees, by the name that Asylum's program gives them. */
export function ibw(s: Scan, layers: [name: string, unitsPerNm: number][], { little = true, note = "ImagingMode: AC Mode\rScanRate: 0.75\rMicroscopeModel: Made-up 3D\rScanSize: 1e-6\r" } = {}): Uint8Array {
  const [w16, w32, d, f] = [(n: number) => i16(n, little), (n: number) => i32(n, little), (n: number) => f64(n, little), (n: number) => f32(n, little)];
  const data = layers.flatMap(([, k]) => bottomUp(s).flatMap((v) => f(v * k)));
  const labels = ["", ...layers.map(([n]) => n)].flatMap((n) => fixed(n, 32));
  const wave = [
    ...zeros(12), ...w32(s.width * s.height * layers.length), ...w16(2), ...zeros(10), ...fixed("Made", 32), ...zeros(8),
    ...w32(s.width), ...w32(s.height), ...w32(layers.length), ...w32(0),
    ...d(s.across / s.width / 1e9), ...d(s.down / s.height / 1e9), ...d(1), ...d(1), ...zeros(32), ...fixed("m", 4), ...fixed("m", 4), ...fixed("m", 4), ...zeros(8),
  ];
  const head = (sum: number) => [...w16(5), ...w16(sum), ...w32(320 + data.length), ...w32(0), ...w32(note.length), ...w32(0), ...zeros(16), ...w32(0), ...w32(0), ...w32(labels.length), ...w32(0), ...zeros(12)];
  const first = [...head(0), ...wave, ...zeros(320)].slice(0, 384);
  // all of the head adds up to nothing
  let sum = 0;
  const v = new DataView(Uint8Array.from(first).buffer);
  for (let i = 0; i < 384; i += 2) sum = (sum + v.getInt16(i, little)) & 0xffff;
  const check = (0x10000 - sum) & 0xffff;
  first.splice(2, 2, ...w16(check > 0x7fff ? check - 0x10000 : check));
  return Uint8Array.from([...first, ...data, ...ascii(note), ...labels]);
}

/* ---------- TIFF of JPK and of Park ---------- */

type Entry = [tag: number, type: number, count: number, value: number[]];
/** Pictures one after another, each with its own fields. */
function pages(list: Entry[][]): Uint8Array {
  const out: number[] = [...ascii("II"), ...u16(42), ...u32(8)];
  list.forEach((entries, k) => {
    const sorted = [...entries].sort((a, b) => a[0] - b[0]);
    const after = out.length + 2 + 12 * sorted.length + 4;
    const later: number[] = [];
    const lines = sorted.flatMap(([tag, type, count, value]) => {
      const head = [...u16(tag), ...u16(type), ...u32(count)];
      if (value.length <= 4) return [...head, ...value, ...zeros(4 - value.length)];
      const at = after + later.length;
      later.push(...value, ...zeros(value.length % 2));
      return [...head, ...u32(at)];
    });
    out.push(...u16(sorted.length), ...lines, ...u32(k + 1 < list.length ? after + later.length : 0), ...later);
  });
  return Uint8Array.from(out);
}
const text = (tag: number, s: string): Entry => [tag, 2, s.length + 1, [...ascii(s), 0]];
const short = (tag: number, n: number): Entry => [tag, 3, 1, u16(n)];
const long = (tag: number, n: number): Entry => [tag, 4, 1, u32(n)];
const real = (tag: number, n: number): Entry => [tag, 12, 1, f64(n)];

/** The pixels of a page have to be at a known place, so they are written in a field of their own that is pointed at. */
function withPixels(list: { entries: Entry[]; width: number; height: number; bits: number; pixels: number[] }[]): Uint8Array {
  const HOLD = 65000;
  const build = (at: number[]) => pages(list.map(({ entries, width, height, bits, pixels }, k) => [...entries, short(256, width), short(257, height), short(258, bits), short(259, 1), short(262, 1), short(277, 1), short(278, height), long(273, at[k]), long(279, pixels.length), [HOLD, 1, pixels.length, pixels]]));
  const find = (b: Uint8Array): number[] => {
    const v = new DataView(b.buffer);
    const out: number[] = [];
    for (let at = v.getUint32(4, true); at; ) {
      const n = v.getUint16(at, true);
      for (let i = 0; i < n; i++) if (v.getUint16(at + 2 + 12 * i, true) === HOLD) out.push(v.getUint32(at + 2 + 12 * i + 8, true));
      at = v.getUint32(at + 2 + 12 * n, true);
    }
    return out;
  };
  return build(find(build(list.map(() => 0))));
}

/** A small preview first, then a page for each channel. Heights are whole numbers with a scale; the bottom line comes first. */
export function jpk(s: Scan, { backwards = false } = {}): Uint8Array {
  const step = 1e-11;
  const channel = (name: string, back: boolean, unit: string, by: number, values: number[]) => ({
    entries: [
      text(0x8050, name), text(0x8052, name), long(0x8051, back ? 1 : 0), long(0x8080, 2), text(0x8081, "nominal"),
      text(0x8090, "volts"), text(0x8090 + 0x12, "V"), text(0x8090 + 0x13, "LinearScaling"), real(0x8090 + 0x14, 0.5), real(0x8090 + 0x15, 0),
      text(0x80c0, "nominal"), text(0x80c0 + 0x12, unit), text(0x80c0 + 0x13, "LinearScaling"), real(0x80c0 + 0x14, by), real(0x80c0 + 0x15, 0),
    ],
    width: s.width, height: s.height, bits: 16, pixels: values.flatMap((v) => u16(v)),
  });
  const raw = bottomUp(s).map((v) => Math.round((v * 1e-9) / step));
  return withPixels([
    { entries: [text(0x8000, "made up"), text(0x8030, "intermittent-contact"), real(0x8042, s.across * 1e-9), real(0x8043, s.down * 1e-9), long(0x8045, 0), real(0x8049, 0.5)], width: 2, height: 2, bits: 8, pixels: [1, 2, 3, 4] },
    ...(backwards ? [channel("height", true, "m", step, raw)] : []),
    channel("height", false, "m", step, raw),
    channel("phase", false, "deg", 0.01, raw.map((_, i) => i)),
  ]);
}

/** Heights in fields of Park's own, beside a small coloured picture. */
export function park(s: Scan, { back = false } = {}): Uint8Array {
  const wide = (t: string, n: number) => [...[...t].flatMap((c) => u16(c.charCodeAt(0))), ...zeros(2 * n)].slice(0, 2 * n);
  const head = zeros(580);
  const at = (p: number, b: number[]) => head.splice(p, b.length, ...b);
  at(4, wide("Z Height", 32));
  at(68, wide("NCM", 8));
  at(100, i32(s.width));
  at(104, i32(s.height));
  at(128, i32(back ? 0 : 1));
  at(140, f64(s.across / 1000));
  at(148, f64(s.down / 1000));
  at(172, f64(0.8));
  // a step of the converter is 0.01 nm, and heights are in micrometres
  at(220, f64(1e-5));
  at(228, f64(1));
  at(236, f64(0));
  at(244, wide("um", 8));
  const data = bottomUp(s).flatMap((v) => i16(Math.round(v / 0.01)));
  return withPixels([{ entries: [long(50432, 0x0e031301), long(50433, 0x01000001), [50434, 1, data.length, data], [50435, 1, head.length, head]], width: 2, height: 2, bits: 8, pixels: [1, 2, 3, 4] }]);
}

/* ---------- Nanosurf ---------- */

/** A height channel forwards and backwards, over a range of 100 nm. */
export function nid(s: Scan, { curves = false } = {}): Uint8Array {
  const part = (k: number, frame: string) => [
    `[DataSet-${k}:0]`, "Version=2", `Points=${s.width}`, `Lines=${s.height}`, `Frame=${curves ? "Spec forward" : frame}`, "SaveMode=Binary", "SaveBits=32", "SaveSign=Signed", "SaveOrder=Intel",
    "Dim0Name=X*", "Dim0Unit=m", `Dim0Range=${s.across * 1e-9}`, "Dim0Min=0", "Dim1Name=Y*", "Dim1Unit=m", `Dim1Range=${s.down * 1e-9}`, "Dim1Min=0", "Dim2Name=Z-Axis", "Dim2Unit=m", "Dim2Range=1E-7", "Dim2Min=0", "",
  ];
  const head = ["[DataSet]", "Version=2", "GroupCount=2", "Gr0-Name=Scan forward", "Gr0-Count=1", "Gr0-Ch0=DataSet-0:0", "Gr1-Name=Scan backward", "Gr1-Count=1", "Gr1-Ch0=DataSet-1:0", "", "[DataSet-Info]", "Op. mode=Phase Contrast", "Time/Line=500ms", "", ...part(0, "Scan forward"), ...part(1, "Scan backward")].join("\r\n");
  const values = (more: number) => bottomUp(s).flatMap((v) => i32(Math.round(((v + more) / 100 - 0.5) * 2 ** 32)));
  return Uint8Array.from([...ascii(`${head}\r\n#!`), ...values(0), ...values(1)]);
}

/* ---------- Nanonis ---------- */

/** Decimals with the large byte first; the way back is stored from right to left. Lines from `stop` on were never scanned. */
export function sxm(s: Scan, { up = false, stop = s.height, by = "log Current" } = {}): Uint8Array {
  const head = [
    ":NANONIS_VERSION:", "2", ":SCANIT_TYPE:", "              FLOAT            MSBFIRST", ":SCAN_PIXELS:", `       ${s.width}       ${s.height}`, ":SCAN_TIME:", "             2.000E+0             2.000E+0",
    ":SCAN_RANGE:", `           ${(s.across * 1e-9).toExponential(6)}           ${(s.down * 1e-9).toExponential(6)}`, ":SCAN_DIR:", up ? "up" : "down", ":Z-CONTROLLER:", "\tName\ton\tSetpoint", `\t${by}\t1\t5.000E-11 A`,
    ":DATA_INFO:", "\tChannel\tName\tUnit\tDirection\tCalibration\tOffset", "\t14\tZ\tm\tboth\t-1.0E-8\t0.0E+0", "\t0\tCurrent\tA\tforward\t1.0E-9\t0.0E+0", "", ":SCANIT_END:", "", "", "",
  ].join("\n");
  const lines = (up ? rows(s).reverse() : rows(s)).map((r, y) => (y < stop ? r : r.map(() => NaN)));
  return Uint8Array.from([...ascii(head), 0x1a, 0x04, ...lines.flat().flatMap((v) => f32(v * 1e-9, false)), ...lines.flatMap((r) => [...r].reverse()).flatMap((v) => f32(v * 1e-9, false)), ...lines.flat().flatMap((_, i) => f32(i * 1e-12, false))]);
}

/* ---------- WSxM ---------- */

export function wsxm(s: Scan, type: "short" | "double" = "double"): Uint8Array {
  const [low, high] = [Math.min(...s.nm), Math.max(...s.nm)];
  const body = (size: number) => [
    "WSxM file copyright UAM", "SxM Image file", `Image header size: ${size}`, "", "[Control]", "", "    Signal Gain: 1", `    X Amplitude: ${s.across} nm`, `    Y Amplitude: ${s.down} nm`, "",
    "[General Info]", "", "    Acquisition channel: Topography", `    Image Data Type: ${type}`, `    Number of columns: ${s.width}`, `    Number of rows: ${s.height}`, `    Z Amplitude: ${high - low} nm`, "", "[Header end]", "",
  ].join("\r\n");
  const size = body(10000).length - 5 + String(body(1000).length).length;
  // the first number is the bottom right corner
  const values = [...s.nm].reverse();
  return Uint8Array.from([...ascii(body(size)), ...values.flatMap((v) => (type === "double" ? f64(v) : i16(Math.round(((v - low) / (high - low)) * 60000 - 30000))))]);
}

/* ---------- NT-MDT ---------- */

const mdt = (frames: [type: number, vars: number, body: number[]][]): Uint8Array =>
  Uint8Array.from([0x01, 0xb0, 0x93, 0xff, ...zeros(8), ...u16(frames.length - 1), ...zeros(19), ...frames.flatMap(([type, vars, body]) => [...u32(22 + body.length), ...u16(type), ...zeros(14), ...u16(vars), ...body])]);

/** The older kind of frame, with whole numbers of two bytes and steps of 0.01 nm. */
export function mdtScan(s: Scan): Uint8Array {
  const axis = (from: number, step: number, unit: number) => [...f32(from), ...f32(step), ...i16(unit)];
  const vars = [...axis(0, s.across / s.width / 1000, -2), ...axis(0, s.down / s.height / 1000, -2), ...axis(0, 0.01, -1), ...zeros(47)];
  const title = ascii("1F:Height");
  return mdt([
    [1, 0, zeros(20)],
    [0, vars.length, [...vars, ...u16(0), ...u16(s.width), ...u16(s.height), ...u16(0), ...bottomUp(s).flatMap((v) => i16(Math.round(v / 0.01))), ...u32(title.length), ...title]],
  ]);
}

/** The newer kind, in which every axis describes itself. */
export function mdtMeasured(s: Scan): Uint8Array {
  const axis = (name: string, unit: string, step: number, count: number, type: number) => {
    const own = 76;
    const body = [...u32(name.length), ...u32(0), ...u32(unit.length), ...zeros(24), ...f64(0), ...f64(step), ...u64(0), ...u64(count - 1), ...i32(type), ...zeros(4), ...ascii(name), ...ascii(unit)];
    return [...u32(8 + body.length), ...u32(own), ...body];
  };
  const axes = [...axis("X", "um", s.across / s.width / 1000, s.width, 0), ...axis("Y", "um", s.down / s.height / 1000, s.height, 0), ...axis("Height", "nm", 1, 1, -13320)];
  const title = ascii("Height");
  const structure = [...zeros(12), ...u32(2), ...u32(1), ...zeros(12)];
  const head = [...u32(68), ...zeros(40), ...u32(title.length), ...u32(0), ...u32(0), ...u32(0), ...u32(0), ...u32(0)];
  return mdt([[106, 0, [...head, ...title, ...zeros(4), ...u32(structure.length), ...structure, ...axes, ...bottomUp(s).flatMap((v) => f64(v))]]]);
}

/* ---------- Gwyddion ---------- */

/** Heights with a title, and a phase channel. The top line comes first. */
export function gwy(s: Scan): Uint8Array {
  const word = (t: string) => [...ascii(t), 0];
  const object = (name: string, parts: number[][]) => [...word(name), ...u32(parts.flat().length), ...parts.flat()];
  const unit = (key: string, u: string) => [...word(key), ...ascii("o"), ...object("GwySIUnit", [[...word("unitstr"), ...ascii("s"), ...word(u)]])];
  const field = (values: number[], z: string) => object("GwyDataField", [
    [...word("xres"), ...ascii("i"), ...i32(s.width)], [...word("yres"), ...ascii("i"), ...i32(s.height)], [...word("xreal"), ...ascii("d"), ...f64(s.across * 1e-9)], [...word("yreal"), ...ascii("d"), ...f64(s.down * 1e-9)],
    unit("si_unit_xy", "m"), unit("si_unit_z", z), [...word("data"), ...ascii("D"), ...u32(values.length), ...values.flatMap((v) => f64(v))],
  ]);
  const all = object("GwyContainer", [
    [...word("/0/data"), ...ascii("o"), ...field(s.nm.map((_, i) => i), "deg")], [...word("/0/data/title"), ...ascii("s"), ...word("Phase")], [...word("/0/data/visible"), ...ascii("b"), 1],
    [...word("/1/data"), ...ascii("o"), ...field(s.nm.map((v) => v * 1e-9), "m")], [...word("/1/data/title"), ...ascii("s"), ...word("Topography")],
  ]);
  return Uint8Array.from([...ascii("GWYP"), ...all]);
}

export function gsf(s: Scan): Uint8Array {
  const head = `Gwyddion Simple Field 1.0\nXRes = ${s.width}\nYRes = ${s.height}\nXReal = ${s.across * 1e-9}\nYReal = ${s.down * 1e-9}\nXYUnits = m\nZUnits = m\nTitle = Height\n`;
  return Uint8Array.from([...ascii(head), ...zeros(4 - (head.length % 4)), ...s.nm.flatMap((v) => f32(v * 1e-9))]);
}
