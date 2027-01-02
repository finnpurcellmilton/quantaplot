import { radiationFrom } from "../core/powder";
import { ReadError, tidy, type Radiation, type Recorded, type Spectrum } from "../core/types";
import { baseName } from "./columns";
import { every, parseXml, type Element } from "./xml";
import { openZip } from "./zip";

/* Powder patterns as diffractometers save them: Bruker and Siemens, PANalytical and Philips, and Rigaku. */

interface Scan {
  /** First angle and step in degrees, or every angle. */
  start?: number;
  step?: number;
  x?: number[];
  y: ArrayLike<number>;
  /** Seconds at each step. */
  time?: number;
  name?: string;
  /** Counts were divided by the time. */
  perSecond?: boolean;
  /** What was turned, where that wasn't the usual 2θ. */
  axis?: string;
  /** From where to where the scan goes, as the file says. */
  range?: (number | undefined)[];
  /** The mark after the last reading is missing. */
  cut?: boolean;
}

interface Head {
  radiation: Radiation;
  instrument?: string;
  sample?: string;
}

/** An angle or a time to show. */
const clean = (v: number) => Number(v.toPrecision(5));
/** Without the digits that 32-bit numbers leave behind: 0.0199999996. A step keeps enough of its own that thousands of them still end at the right angle. */
const exact = (v: number) => Number(v.toPrecision(7));

/** What to say of a scan whose readings end before the angle that the file gives for its end. */
function endsEarly({ range: [from, to] = [], cut }: Scan, first: number, last: number, step: number): string[] {
  if (from === undefined || to === undefined || Math.abs(from - first) > 1.5 * step || last > to - 1.5 * step) return cut ? ["This file ends too early, so the last readings of this scan are missing."] : [];
  return [`The file says that this scan goes to ${clean(to)}\u00b0, and its readings end at ${clean(last)}\u00b0. The file may have been cut off, or the scan was stopped.`];
}

function traces(scans: Scan[], head: Head, source: string): Spectrum[] {
  const base = baseName(source);
  const good = scans.filter((s) => s.y.length > 1 && (s.x ? s.x.length === s.y.length : s.start !== undefined && s.step! > 0));
  if (!good.length) throw new ReadError("There is no diffraction pattern in this file to plot.");
  return good.map((s, i): Spectrum => {
    const x = s.x ?? Array.from({ length: s.y.length }, (_, k) => s.start! + k * s.step!);
    const points = tidy(x, s.y);
    const n = points.x.length;
    const step = s.step ?? (n > 1 ? (points.x[n - 1] - points.x[0]) / (n - 1) : 0);
    if (!s.axis && !(points.x[0] > -20 && points.x[n - 1] <= 180)) throw new ReadError("The angles in this file make no sense, so it may be damaged, or of a kind that this reader doesn\u2019t know. Save it as .xy or .csv in the program of the diffractometer, and open that.");
    const recorded: Recorded = { instrument: head.instrument, interval: step > 0 ? `${clean(step)}\u00b0` : undefined, averaging: s.time && s.time > 0 ? `${clean(s.time)} s` : undefined };
    const name = good.length > 1 ? `${base} ${s.name && !good.some((o) => o !== s && o.name === s.name) ? s.name : i + 1}` : base;
    const common = { ...points, name, source, yUnit: s.perSecond ? "counts/s" : "counts", recorded, warnings: endsEarly(s, points.x[0], points.x[n - 1], step) };
    // a rocking curve isn't a pattern
    if (s.axis) return { ...common, kind: "other", xUnit: "other", xTitle: `${s.axis} (\u00b0)`, yTitle: s.perSecond ? "Counts per second" : "Counts" };
    return { ...common, kind: "xrd", xUnit: "2theta", radiation: head.radiation };
  });
}

const numbersIn = (text: string): number[] => (text.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g) ?? []).map(Number);
const positive = (s: string | undefined): number | undefined => (Number(s) > 0 ? Number(s) : undefined);
/** The wavelength of Kα₂, or 0 where the file says with a 0, for it or for its share, that something took this line out. */
const secondLine = (s: string | undefined, share?: string): number | undefined => ([s, share].some((v) => v?.trim() && Number(v) === 0) ? 0 : positive(s));

/* ---------- Bruker and Siemens, text ---------- */

export const isUxd = (top: string): boolean => /^\ufeff?(\s*;[^\n]*\n|\s*\n)*\s*_FILEVERSION\s*=/.test(top);

export function readUxd(text: string, source: string): Spectrum[] {
  const head = new Map<string, string>();
  const scans: Scan[] = [];
  let own = new Map<string, string>();
  let started = false;
  /** How many columns the numbers have, or 0 while they aren't readings. */
  let columns = 0;
  let [x, y]: [number[], number[]] = [[], []];
  let perSecond = false;
  const close = () => {
    const get = (k: string) => own.get(k) ?? head.get(k);
    if (y.length > 1) scans.push({ start: Number(get("START")), step: Number(get("STEPSIZE")), time: positive(get("STEPTIME")), ...(columns > 1 && { x }), y, perSecond, axis: axisOf(get("DRIVE")) });
    [x, y, columns] = [[], [], 0];
  };
  for (const raw of text.split(/\r\n|\n|\r/)) {
    const line = raw.replace(/;.*$/, "").trim();
    if (!line) continue;
    const setting = /^_([^=]+?)\s*(?:=\s*(.*))?$/.exec(line);
    if (setting) {
      const [, key, value] = setting;
      const data = /^(2THETA)?(COUNTS|CPS)/.exec(key);
      if (data) {
        close();
        columns = data[1] ? (/TIME/.test(key) ? 3 : 2) : 1;
        perSecond = data[2] === "CPS";
      } else if (/^(D-I|2THETA-I)/.test(key)) close();
      else if (value !== undefined) {
        // each scan starts with what was turned
        if (key === "DRIVE") {
          close();
          own = new Map();
          started = true;
        }
        (started ? own : head).set(key, value.replace(/^'(.*)'$/, "$1").trim());
      }
      continue;
    }
    if (!columns) continue;
    const v = numbersIn(line);
    if (columns === 1) y.push(...v);
    else for (let i = 0; i + 1 < v.length; i += columns) (x.push(v[i]), y.push(v[i + 1]));
  }
  close();
  const first = positive(head.get("WL1"));
  return traces(scans, { radiation: radiationFrom(first, head.get("ANODE"), secondLine(head.get("WL2"), head.get("WLRATIO"))), instrument: "Bruker or Siemens [model]", sample: head.get("SAMPLE") }, source);
}

/** Scans in which 2θ stood still. */
const axisOf = (drive = ""): string | undefined => ({ THETA: "\u03b8", OMEGA: "\u03c9", KHI: "\u03c7", CHI: "\u03c7", PHI: "\u03c6" })[drive.toUpperCase()];

/* ---------- Bruker and Siemens, binary ---------- */

export const isBrukerRaw = (b: Uint8Array): boolean => /^RAW(1\.01|2|4\.00| )/.test(String.fromCharCode(...b.subarray(0, 7)));

export function readBrukerRaw(bytes: Uint8Array, source: string): Spectrum[] {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const text = (at: number, n: number) => new TextDecoder("windows-1252").decode(bytes.subarray(at, at + n)).split("\0")[0].trim();
  const kind = text(0, 7);
  const damaged = () => new ReadError("This Bruker .raw file ends too early, or it is of a kind that this reader doesn\u2019t know. Save it as .xy or .uxd in the program of the diffractometer, and open that.");
  const counts = (at: number, n: number, size = 4): Float32Array => {
    if (n > 5e6 || at < 0 || size < 4 || at + size * n > bytes.length) throw damaged();
    return Float32Array.from({ length: n }, (_, i) => v.getFloat32(at + size * i, true));
  };
  const scans: Scan[] = [];
  let radiation: Radiation | undefined;
  try {
    if (kind === "RAW1.01") {
      radiation = radiationFrom(v.getFloat64(624, true), text(608, 4), v.getFloat64(632, true));
      let at = 712;
      for (let k = v.getInt32(12, true); k > 0; k--) {
        const [length, n, more] = [v.getUint32(at, true), v.getUint32(at + 4, true), v.getUint32(at + 256, true)];
        if (length < 300) throw damaged();
        scans.push({ start: v.getFloat64(at + 16, true), step: exact(v.getFloat64(at + 176, true)), time: v.getFloat32(at + 192, true), y: counts(at + length + more, n) });
        at += length + more + 4 * n;
      }
    } else if (kind.startsWith("RAW2")) {
      radiation = radiationFrom(v.getFloat32(190, true), text(188, 2), v.getFloat32(194, true));
      let at = 256;
      for (let k = v.getUint16(4, true); k > 0; k--) {
        const [length, n] = [v.getUint16(at, true), v.getUint16(at + 2, true)];
        if (length < 48) throw damaged();
        scans.push({ start: exact(v.getFloat32(at + 16, true)), step: exact(v.getFloat32(at + 12, true)), time: v.getFloat32(at + 8, true), y: counts(at + length, n) });
        at += length + 4 * n;
      }
    } else if (kind === "RAW4.00") {
      let at = 61;
      while (at + 8 <= bytes.length) {
        const type = v.getUint32(at, true);
        if (type !== 0 && type !== 160) {
          if (type === 30) radiation = radiationFrom(v.getFloat64(at + 80, true), text(at + 116, 4), v.getFloat64(at + 88, true));
          at += Math.max(8, v.getUint32(at + 4, true));
          continue;
        }
        const [what, n, size, extra] = [text(at + 32, 24), v.getUint32(at + 88, true), v.getUint32(at + 136, true), v.getUint32(at + 140, true)];
        const from = at + 160 + extra;
        if (/coupled|detector scan|2theta/i.test(what)) {
          // the drive of 2θ says where it stood at first, which for some scans isn't the angle that was turned
          let start = v.getFloat64(at + 72, true);
          for (let q = at + 160; q + 64 <= from; q += Math.max(8, v.getUint32(q + 4, true))) if (v.getUint32(q, true) === 50 && text(q + 12, 24) === "2Theta") start = v.getFloat64(q + 56, true);
          // the counts come first, and some files keep another number after each
          scans.push({ start: exact(start), step: exact(v.getFloat64(at + 80, true)), time: v.getFloat32(at + 92, true), y: counts(from, n, size) });
        }
        at = from + size * n;
      }
    } else {
      // the first kind of all, without a head
      let at = 4;
      for (let more = 1; more && at + 156 < bytes.length; ) {
        if (text(at, 4) === "RAW") at += 4;
        const n = v.getUint32(at, true);
        radiation ??= radiationFrom(v.getFloat32(at + 68, true), undefined, v.getFloat32(at + 72, true));
        more = v.getUint32(at + 144, true);
        scans.push({ start: exact(v.getFloat32(at + 20, true)), step: exact(v.getFloat32(at + 8, true)), time: v.getFloat32(at + 4, true), y: counts(at + 152, n) });
        at += 152 + 4 * n;
      }
    }
  } catch (e) {
    throw e instanceof ReadError ? e : damaged();
  }
  return traces(scans, { radiation: radiation ?? radiationFrom(), instrument: "Bruker or Siemens [model]" }, source);
}

const one = (e: Element | undefined, tag: string): string | undefined => every(e, tag)[0]?.text.trim() || undefined;

/** Which columns of a scan hold the angle and the counts, as newer files say themselves. Between the two there can be others, such as places in reciprocal space. */
function columnsOf(route: Element): { turned: number; axis?: string; counts: number; channels: number } | undefined {
  const views = every(route, "RawDataView");
  const counts = views.find((v) => v.attr.type === "RecordedRawDataView");
  const axes = views.find((v) => every(v, "Varying")[0]?.attr.LogicName === "ScanAxes");
  if (!counts || !axes) return undefined;
  const fields = every(axes, "FieldDefinitions");
  const at = fields.findIndex((f) => f.attr.FieldName === "TwoTheta");
  return { turned: Number(axes.attr.Start) + Math.max(0, at), axis: at < 0 ? one(fields[0], "VisibleName") ?? "Angle" : undefined, counts: Number(counts.attr.Start), channels: Number(counts.attr.Length) };
}

/** The pattern that a detector took at once while it stood still, in one row. */
function stillScan(route: Element, row: number[], from = 3): Scan | undefined {
  const scale = every(route, "ScaleAxisInfo")[0];
  const axis = scale ?? every(route, "ScanAxisInfo").find((a) => a.attr.AxisName === "TwoTheta");
  const [start, stop, step] = ["Start", "Stop", "Increment"].map((k) => Number(one(axis, k)));
  const n = Math.round((stop - start) / step);
  // without a scale of its own, the angles are counted from where the detector stood
  return n > 1 && row.length >= from + n ? { start: start + (scale ? 0 : Number(one(axis, "Reference") ?? NaN)), step, y: row.slice(from, from + n) } : undefined;
}

/** The archive that newer Bruker programs write, with one document for each scan. */
export async function readBrml(bytes: Uint8Array, source: string): Promise<Spectrum[]> {
  const zip = openZip(bytes);
  const names = zip.names.filter((n) => /RawData\d*\.xml$/i.test(n)).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  const scans: Scan[] = [];
  let radiation: Radiation | undefined;
  let left = 0;
  for (const name of names) {
    const doc = parseXml((await zip.text(name)) ?? "");
    const valueOf = (what: string) => every(doc, what)[0]?.attr.Value ?? one(doc, what);
    radiation ??= radiationFrom(positive(valueOf("WaveLengthAlpha1")), one(doc, "TubeMaterial"), secondLine(valueOf("WaveLengthAlpha2")));
    for (const route of every(doc, "DataRoute")) {
      const rows = every(route, "Datum").map((d) => d.text.split(",").map(Number));
      const time = positive(one(route, "TimePerStepEffective") ?? one(route, "TimePerStep"));
      const said = columnsOf(route);
      if (rows.length === 1) {
        const still = stillScan(route, rows[0], said?.counts);
        if (still) scans.push({ ...still, time });
        else left++;
        continue;
      }
      if (rows.length < 11) continue;
      const column = (i: number) => rows.map((r) => r[i] ?? NaN);
      if (said) {
        // a detector that moved and kept all its channels has many angles in each row
        if (said.channels > 1) left++;
        else scans.push({ x: column(said.turned), time, axis: said.axis, y: column(said.counts) });
        continue;
      }
      const varies = (i: number) => column(i).some((v) => Math.abs(v - rows[0][i]) > 1e-9 * Math.abs(v));
      // time, a flag, 2θ, θ and then the counts, except in scans of the detector alone, which have no θ
      const rises = (i: number) => column(i).every((v, k, a) => !k || v > a[k - 1]);
      const at = varies(4) || !varies(3) || rises(3) ? 4 : 3;
      if (rises(2)) scans.push({ x: column(2), time, y: column(at) });
    }
  }
  const found = traces(scans, { radiation: radiation ?? radiationFrom(), instrument: "Bruker [model]" }, source);
  if (left) found[0].warnings.push(`${left === 1 ? "One scan" : `${left} scans`} of this file couldn\u2019t be read as a pattern, and ${left === 1 ? "isn\u2019t" : "aren\u2019t"} shown.`);
  return found;
}

/* ---------- PANalytical and Philips ---------- */

export const isXrdml = (top: string): boolean => /<xrdMeasurements?[\s>]/.test(top);

export function readXrdml(text: string, source: string): Spectrum[] {
  const doc = parseXml(text);
  const used = every(doc, "usedWavelength")[0];
  // a monochromator can leave one of the two lines
  const only = /1$/.test(used?.attr.intended ?? "");
  const radiation = radiationFrom(positive(one(used, "kAlpha1")), one(doc, "anodeMaterial"), only || one(used, "ratioKAlpha2KAlpha1") === "0" ? 0 : positive(one(used, "kAlpha2")));
  // the last scan of a copy that broke off has lost some of its readings
  const open = ["counts", "intensities"].some((tag) => text.lastIndexOf(`<${tag}`) > text.lastIndexOf(`</${tag}>`));
  let lost = "";
  const scans = every(doc, "scan").flatMap((scan, k, all): Scan[] => {
    const cut = open && k === all.length - 1;
    const seconds = numbersIn(one(scan, "commonCountingTime") ?? "")[0];
    const block = every(scan, "intensities")[0] ?? every(scan, "counts")[0];
    if (!block) return [];
    const factors = numbersIn(one(scan, "beamAttenuationFactors") ?? "");
    // the last number of all may have lost its end
    const raw = cut ? numbersIn(block.text).slice(0, -1) : numbersIn(block.text);
    const drives = every(scan, "positions");
    const moved = drives.find((d) => /^2Theta$/i.test(d.attr.axis ?? "") && (one(d, "startPosition") || one(d, "listPositions"))) ?? drives.find((d) => one(d, "startPosition"));
    if (!moved) return [];
    const listed = numbersIn(one(moved, "listPositions") ?? "");
    const [from, to] = [Number(one(moved, "startPosition")), Number(one(moved, "endPosition"))];
    const of = cut ? Math.max(listed.length, factors.length) : raw.length;
    if (of < raw.length) {
      // from the first angle and the last alone, nobody can tell where the readings that are left belong
      lost = `The file ends too early${all.length > 1 ? " in its last scan" : ""}, so the angles of ${all.length > 1 ? "the" : "its"} readings${all.length > 1 ? " there" : ""} aren\u2019t known.`;
      return [];
    }
    // counts are as they were recorded, and intensities have been corrected for the attenuator already
    const y = block.tag === "counts" && factors.length === of ? raw.map((v, i) => v * factors[i]) : raw;
    const x = listed.length === of ? listed.slice(0, y.length) : y.map((_, i) => from + ((to - from) * i) / Math.max(1, of - 1));
    const axis = moved.attr.axis ?? "";
    return [{ x, y, range: cut ? [x[0], listed.length === of ? listed[of - 1] : to] : [], time: seconds, axis: /^2Theta$/i.test(axis) ? undefined : axis || "Angle", perSecond: /cps/i.test(block.attr.unit ?? "") }];
  });
  const system = every(doc, "diffractometer")[0]?.attr.name;
  if (lost && !scans.length) throw new ReadError(lost);
  const found = traces(scans, { radiation, instrument: system ? `PANalytical ${system}`.replace(/^PANalytical (?=PANalytical)/, "") : "PANalytical [model]" }, source);
  const whole = text.includes(`</${/<(xrdMeasurements?)[\s>]/.exec(text)?.[1]}>`);
  if (lost || (!whole && !open)) found[found.length - 1].warnings.push(lost ? `${lost} That scan was left out.` : "This file ends too early, so it may have had more scans.");
  return found;
}

export const isUdf = (top: string): boolean => /^SampleIdent\s*,/.test(top);

export function readUdf(text: string, source: string): Spectrum[] {
  const [top, rest = ""] = text.split(/^RawScan\s*$/m);
  const get = (key: string) => new RegExp(`^${key}\\s*,(.*),\\s*/`, "m").exec(top)?.[1].trim();
  const range = numbersIn(get("DataAngleRange") ?? "");
  // where the stroke after the last number is missing, that number may have lost its end
  const [body, end] = rest.split("/");
  const scan: Scan = { range, start: range[0], step: numbersIn(get("ScanStepSize") ?? "")[0], time: numbersIn(get("ScanStepTime") ?? "")[0], cut: end === undefined, y: numbersIn(body).slice(0, end === undefined ? -1 : undefined) };
  const [first, second] = numbersIn(get("LabdaAlpha1") ?? "").concat(numbersIn(get("LabdaAlpha2") ?? ""));
  return traces([scan], { radiation: radiationFrom(first, get("Anode"), second), instrument: "Philips [model]" }, source);
}

export const isPhilipsRaw = (b: Uint8Array): boolean => /^V[35]RD/.test(String.fromCharCode(...b.subarray(0, 4)));

/** Counts are kept as the square roots of a hundred times their number, two bytes each. */
export function readPhilipsRaw(bytes: Uint8Array, source: string): Spectrum[] {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const from = bytes[1] === 0x33 ? 250 : 810;
  if (bytes.length < from + 4) throw new ReadError("This file is damaged and couldn\u2019t be read.");
  const [step, start, end] = [214, 222, 230].map((at) => v.getFloat64(at, true));
  const n = Math.min(Math.round((end - start) / step) + 1, (bytes.length - from) >> 1);
  const y = Array.from({ length: Math.max(0, n) }, (_, i) => Math.floor(0.01 * v.getUint16(from + 2 * i, true) ** 2));
  return traces([{ start, step: exact(step), range: [start, end], y }], { radiation: radiationFrom(undefined, ["Cu", "Mo", "Fe", "Cr"][bytes[85]]), instrument: "Philips [model]" }, source);
}

/* ---------- Rigaku ---------- */

/** The axis of a scan in which 2θ stood still. The names of the usual ones differ: "2theta/theta", "TwoThetaTheta", and Greek letters in other encodings. */
const alone = (axis: string): string | undefined => (/^(theta|omega|chi|phi|alpha|beta|[θωχφ])/i.test(axis) ? axis : undefined);

/** What was counted, times the third column, which says how much an attenuator took off. A 0 there means that there was none. */
const unweakened = (row: number[]): number => row[1] * (row[2] || 1);

/** A speed can be the time for each step, or degrees a minute. */
const secondsOf = (speed?: string, unit = ""): number | undefined => (/sec|step/i.test(unit) && !/min/i.test(unit) ? positive(speed) : undefined);

export const isRas = (top: string): boolean => /^\ufeff?\*RAS_DATA_START/.test(top);

export function readRas(text: string, source: string): Spectrum[] {
  const scans: Scan[] = [];
  let head = new Map<string, string>();
  let radiation: Radiation | undefined;
  let instrument = "";
  for (const part of text.split(/^\*RAS_HEADER_START.*$/m).slice(1)) {
    const [top, rest = ""] = part.split(/^\*RAS_INT_START.*$/m);
    head = new Map([...top.matchAll(/^\*(\S+)\s+"?(.*?)"?\s*$/gm)].map((m) => [m[1], m[2]]));
    const second = secondLine(head.get("HW_XG_WAVE_LENGTH_ALPHA2"));
    radiation ??= radiationFrom(positive(head.get("HW_XG_WAVE_LENGTH_ALPHA1")), head.get("HW_XG_TARGET_NAME"), second);
    instrument ||= head.get("MEAS_COND_XG_NAME") ?? head.get("HW_GONIOMETER_NAME") ?? "";
    const [body, end] = rest.split(/^\*RAS_INT_END/m);
    const rows = body.split(/\r\n|\n|\r/).map(numbersIn).filter((r) => r.length >= 2);
    // the last line of a copy that broke off isn't whole
    if (end === undefined) rows.pop();
    const axis = head.get("MEAS_SCAN_AXIS_X_INTERNAL") ?? head.get("MEAS_SCAN_AXIS_X") ?? "";
    const range = [positive(head.get("MEAS_SCAN_START")), positive(head.get("MEAS_SCAN_STOP"))];
    scans.push({ x: rows.map((r) => r[0]), y: rows.map(unweakened), range, cut: end === undefined, time: secondsOf(head.get("MEAS_SCAN_SPEED"), head.get("MEAS_SCAN_SPEED_UNIT")), perSecond: /cps/i.test(head.get("MEAS_SCAN_UNIT_Y") ?? ""), axis: alone(axis) });
  }
  return traces(scans, { radiation: radiation ?? radiationFrom(), instrument: "Rigaku [model]" }, source);
}

export async function readRasx(bytes: Uint8Array, source: string): Promise<Spectrum[]> {
  const zip = openZip(bytes);
  const scans: Scan[] = [];
  let radiation: Radiation | undefined;
  for (const name of zip.names.filter((n) => /Profile\d*\.txt$/i.test(n)).sort((a, b) => a.localeCompare(b, "en", { numeric: true }))) {
    const rows = ((await zip.text(name)) ?? "").split(/\r\n|\n|\r/).map(numbersIn).filter((r) => r.length >= 2);
    const beside = zip.names.find((n) => n.startsWith(name.slice(0, name.lastIndexOf("/") + 1)) && /Conditions\d*\.xml$/i.test(n));
    const doc = parseXml((beside && (await zip.text(beside))) || "");
    if (beside) radiation ??= radiationFrom(positive(one(doc, "WavelengthKalpha1")), one(doc, "TargetName"), secondLine(one(doc, "WavelengthKalpha2")));
    const about = every(doc, "ScanInformation")[0];
    scans.push({
      x: rows.map((r) => r[0]),
      y: rows.map(unweakened),
      range: numbersIn(`${one(about, "Start") ?? ""} ${one(about, "Stop") ?? ""}`),
      time: secondsOf(one(about, "Speed"), one(about, "SpeedUnit")),
      perSecond: /cps/i.test(one(about, "IntensityUnit") ?? ""),
      axis: alone(one(about, "AxisName") ?? ""),
    });
  }
  return traces(scans, { radiation: radiation ?? radiationFrom(), instrument: "Rigaku [model]" }, source);
}

export const isRigakuText = (top: string): boolean => /^\*TYPE\s*=/.test(top);

export function readRigakuText(text: string, source: string): Spectrum[] {
  const head = new Map<string, string>();
  const scans: Scan[] = [];
  let y: number[] = [];
  const close = () => {
    if (y.length) scans.push({ start: Number(head.get("START")), step: Number(head.get("STEP")), range: numbersIn(`${head.get("START")} ${head.get("STOP") ?? ""}`), y, axis: alone(head.get("SCAN_AXIS") ?? ""), perSecond: /cps/i.test(head.get("YUNIT") ?? "") });
    y = [];
  };
  for (const line of text.split(/\r\n|\n|\r/)) {
    if (line.startsWith("#")) continue;
    const setting = /^\*(\w+)\s*(?:=\s*(.*))?$/.exec(line);
    if (!setting) y.push(...numbersIn(line));
    else {
      if (setting[1] === "BEGIN" || setting[1] === "END") close();
      if (setting[2] !== undefined) head.set(setting[1], setting[2].trim());
    }
  }
  // what no *END follows may have lost the end of its last number
  if (y.length < Number(head.get("COUNT"))) y.pop();
  close();
  return traces(scans, { radiation: radiationFrom(positive(head.get("WAVE_LENGTH1")), head.get("TARGET_NAME"), secondLine(head.get("WAVE_LENGTH2"))), instrument: "Rigaku [model]" }, source);
}
