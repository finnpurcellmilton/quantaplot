import { compact, greyOf, toNm, type Micrograph, type Pixels, type Shot } from "../core/micrograph";
import { ReadError } from "../core/types";
import { inflate } from "./zip";

/*
 * TIFF pictures (Adobe's TIFF 6.0, https://www.itu.int/itudoc/itu-t/com16/tiff-fx/docs/tiff6.pdf), and the places where
 * makers of microscopes write the size of a pixel, which TIFF has no field for.
 */

export const isTiff = (b: Uint8Array): boolean => (b[0] === 0x49 && b[1] === 0x49 && b[2] === 42 && b[3] === 0) || (b[0] === 0x4d && b[1] === 0x4d && b[2] === 0 && b[3] === 42);

const BYTES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];
/** More pixels or bytes than this don't fit in the memory of a page. */
const MOST = 2 ** 28;
const MOST_BYTES = 2 ** 31;

export interface Field {
  numbers(): number[];
  text(): string;
  at: number;
  length: number;
}

export type Page = Map<number, Field>;

/** The pictures in a file by their fields. Reading those of all takes a while, so it is only done when asked for. */
export function fields(b: Uint8Array, every = false): { page: Page; pages: number; little: boolean; all: Page[] } {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const little = b[0] === 0x49;
  const directory = (at: number): [Map<number, Field>, number] => {
    const out = new Map<number, Field>();
    const n = v.getUint16(at, little);
    for (let i = 0; i < n; i++) {
      const p = at + 2 + 12 * i;
      const [tag, type, count] = [v.getUint16(p, little), v.getUint16(p + 2, little), v.getUint32(p + 4, little)];
      if (!BYTES[type]) continue;
      const length = BYTES[type] * count;
      const from = length <= 4 ? p + 8 : v.getUint32(p + 8, little);
      if (from + length > b.length) continue;
      const one = (q: number): number => {
        switch (type) {
          case 3: return v.getUint16(q, little);
          case 4: return v.getUint32(q, little);
          case 5: return v.getUint32(q, little) / v.getUint32(q + 4, little);
          case 6: return v.getInt8(q);
          case 8: return v.getInt16(q, little);
          case 9: return v.getInt32(q, little);
          case 10: return v.getInt32(q, little) / v.getInt32(q + 4, little);
          case 11: return v.getFloat32(q, little);
          case 12: return v.getFloat64(q, little);
          default: return v.getUint8(q);
        }
      };
      out.set(tag, { numbers: () => Array.from({ length: count }, (_, k) => one(from + k * BYTES[type])), text: () => new TextDecoder("windows-1252").decode(b.subarray(from, from + length)), at: from, length });
    }
    return [out, v.getUint32(at + 2 + 12 * n, little)];
  };
  const [page, next] = directory(v.getUint32(4, little));
  const all = [page];
  let pages = 1;
  // in a damaged file they may lead back to one that has been read
  const been = new Set<number>();
  for (let at = next; at && at + 2 <= b.length && pages < (every ? 500 : 10_000) && !been.has(at); pages++) {
    been.add(at);
    if (!every) at = v.getUint32(at + 2 + 12 * v.getUint16(at, little), little);
    else {
      const [one, after] = directory(at);
      all.push(one);
      at = after;
    }
  }
  return { page, pages, little, all };
}

const damaged = () => new ReadError("This TIFF file is cut short or damaged.");

interface Samples {
  width: number;
  height: number;
  /** Numbers for each pixel, and the bits of each. */
  samples: number;
  bits: number;
  /** 0 white is zero, 1 black is zero, 2 colour, 3 a table of colours. */
  colors: number;
  values: Uint8Array | Int8Array | Uint16Array | Int16Array | Uint32Array | Int32Array | Float32Array | Float64Array;
}

/** The numbers of one picture, unpacked. */
export async function samplesOf(b: Uint8Array, page: Page, little: boolean): Promise<Samples> {
  const all = (tag: number): number[] => page.get(tag)?.numbers() ?? [];
  const one = (tag: number, other: number): number => all(tag)[0] ?? other;
  const [width, height] = [one(256, 0), one(257, 0)];
  const bits = one(258, 1);
  const samples = one(277, 1);
  const format = one(339, 1); // 1 whole, 2 signed, 3 decimal
  const packing = one(259, 1);
  const colors = one(262, 1); // 0 white is zero, 1 black is zero, 2 colour, 3 a table of colours
  const predictor = one(317, 1);
  const planar = one(284, 1) === 2 && samples > 1;
  if (!width || !height) throw damaged();
  if (width * height > MOST || width * height * samples * (bits / 8) > MOST_BYTES) throw new ReadError(`This picture is too large to open (${width} \u00d7 ${height} pixels).`);
  if (![1, 5, 8, 32773, 32946].includes(packing) || ![8, 16, 32, 64].includes(bits) || (bits === 64 && format !== 3) || colors > 3) throw new ReadError("This kind of TIFF can't be opened yet. Save it as an uncompressed TIFF or as PNG, and open that.");

  const size = bits / 8;
  const perPixel = planar ? 1 : samples;
  const tiled = page.has(322);
  const [tw, th] = tiled ? [one(322, 0), one(323, 0)] : [width, Math.min(one(278, height), height)];
  const [starts, lengths] = tiled ? [all(324), all(325)] : [all(273), all(279)];
  if (!tw || !th || !starts.length) throw damaged();
  const across = Math.ceil(width / tw);
  const down = Math.ceil(height / th);
  /** Pixels one sample after another, in the byte order of this computer. */
  const flat = new Uint8Array(width * height * samples * size);
  const rowBytes = tw * perPixel * size;
  for (let k = 0; k < Math.min(starts.length, across * down * (planar ? samples : 1)); k++) {
    const plane = planar ? Math.floor(k / (across * down)) : 0;
    const i = k % (across * down);
    const [column, row] = [i % across, Math.floor(i / across)];
    const rows = tiled ? th : Math.min(th, height - row * th);
    const packed = b.subarray(starts[k], starts[k] + (lengths[k] ?? (packing === 1 ? rowBytes * rows : b.length)));
    // a copy that broke off has nothing for its last rows, which must not become black
    if (starts[k] + (packing === 1 ? rowBytes * (rows - 1) : (lengths[k] ?? 0)) > b.length) throw damaged();
    let raw: Uint8Array;
    // changed in place below, so the bytes of the file itself are left alone
    if (packing === 1) raw = padded(packed, rowBytes * rows);
    else if (packing === 5) raw = unpackLzw(packed, rowBytes * rows);
    else if (packing === 32773) raw = unpackBits(packed, rowBytes * rows);
    else {
      raw = await inflate(packed, rowBytes * rows, "deflate").catch(() => {
        throw damaged();
      });
    }
    for (let y = 0; y < rows; y++) undo(raw.subarray(y * rowBytes, (y + 1) * rowBytes), predictor, size, perPixel, little);
    const w = Math.min(tw, width - column * tw);
    for (let y = 0; y < Math.min(rows, height - row * th); y++) {
      const to = (row * th + y) * width + column * tw;
      if (!planar) flat.set(raw.subarray(y * rowBytes, y * rowBytes + w * perPixel * size), to * samples * size);
      else for (let x = 0; x < w; x++) for (let c = 0; c < size; c++) flat[(to + x) * samples * size + plane * size + c] = raw[y * rowBytes + x * size + c];
    }
  }

  const values = bits === 8 ? (format === 2 ? new Int8Array(flat.buffer) : flat) : bits === 16 ? (format === 2 ? new Int16Array(flat.buffer) : new Uint16Array(flat.buffer)) : bits === 64 ? new Float64Array(flat.buffer) : format === 3 ? new Float32Array(flat.buffer) : format === 2 ? new Int32Array(flat.buffer) : new Uint32Array(flat.buffer);
  return { width, height, samples, bits, colors, values };
}

export async function readTiff(b: Uint8Array, source: string): Promise<Micrograph> {
  let head: ReturnType<typeof fields>;
  try {
    head = fields(b);
  } catch {
    throw damaged();
  }
  const { page, pages, little } = head;
  const { width, height, samples, bits, colors, values } = await samplesOf(b, page, little);
  const n = width * height;
  let data: Pixels;
  let color: Uint8ClampedArray | undefined;
  if (colors === 3 || (colors === 2 && samples >= 3)) {
    const rgba = new Uint8ClampedArray(4 * n);
    if (colors === 3) {
      const table = page.get(320)?.numbers().map((v) => v >> 8) ?? [];
      const m = table.length / 3;
      for (let i = 0; i < n; i++) {
        const v = values[i * samples];
        rgba[4 * i] = table[v];
        rgba[4 * i + 1] = table[m + v];
        rgba[4 * i + 2] = table[2 * m + v];
        rgba[4 * i + 3] = 255;
      }
    } else {
      const down = bits === 16 ? 1 / 257 : 1;
      for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) rgba[4 * i + c] = values[i * samples + c] * down;
      for (let i = 0; i < n; i++) rgba[4 * i + 3] = 255;
    }
    const g = greyOf(rgba);
    data = g.grey;
    if (g.colored) color = rgba;
  } else {
    data = compact(samples === 1 ? values : values.filter((_, i) => i % samples === 0));
    if (colors === 0 && bits <= 16) {
      const top = 2 ** bits - 1;
      data = data.map((v) => top - v) as Pixels;
    }
  }

  const warnings: string[] = [];
  const s = scaleOf(b, page);
  if (pages > 1) warnings.push(`This file holds ${pages} pictures. The first is shown.`);
  return { name: source.replace(/\.[^.]+$/, ""), source, width, height, data, color, pixel: s.pixel?.value, unit: s.pixel?.unit ?? "nm", scaleFrom: s.pixel ? "file" : undefined, recorded: s.shot, warnings };
}

const padded = (b: Uint8Array, size: number): Uint8Array => {
  const out = new Uint8Array(size);
  out.set(b.subarray(0, size));
  return out;
};

/** Undo the differences that some programs store to pack better, and turn the bytes to the order of this computer. */
function undo(row: Uint8Array, predictor: number, size: number, step: number, little: boolean): void {
  if (predictor === 3) {
    // bytes of decimal numbers are stored by their place, most significant first
    for (let i = step; i < row.length; i++) row[i] = (row[i] + row[i - step]) & 255;
    const copy = row.slice();
    const n = row.length / size;
    for (let i = 0; i < n; i++) for (let c = 0; c < size; c++) row[i * size + (size - 1 - c)] = copy[c * n + i];
    return;
  }
  if (!little && size > 1) for (let i = 0; i < row.length; i += size) row.subarray(i, i + size).reverse();
  if (predictor !== 2) return;
  if (size === 1) for (let i = step; i < row.length; i++) row[i] = (row[i] + row[i - step]) & 255;
  else {
    const v = new DataView(row.buffer, row.byteOffset, row.byteLength);
    for (let i = step * size; i + size <= row.length; i += size) {
      if (size === 2) v.setUint16(i, v.getUint16(i, true) + v.getUint16(i - step * size, true), true);
      else if (size === 4) v.setUint32(i, v.getUint32(i, true) + v.getUint32(i - step * size, true), true);
    }
  }
}

export function unpackBits(b: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size);
  let [p, q] = [0, 0];
  while (p < b.length && q < size) {
    const n = (b[p++] << 24) >> 24;
    if (n >= 0) {
      out.set(b.subarray(p, p + Math.min(n + 1, size - q)), q);
      p += n + 1;
      q += n + 1;
    } else if (n !== -128) {
      out.fill(b[p++], q, q + 1 - n);
      q += 1 - n;
    }
  }
  return out;
}

export function unpackLzw(b: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size);
  /** Each entry is a piece of what has been written: the one before it, and the byte that came next. */
  const start = new Int32Array(4097);
  const length = new Int32Array(4097);
  let [next, bits, hold, held, q, before] = [258, 9, 0, 0, 0, -1];
  for (let p = 0; q < size; ) {
    while (held < bits && p < b.length) {
      hold = ((hold << 8) | b[p++]) & 0xffffff;
      held += 8;
    }
    if (held < bits) break;
    const code = (hold >> (held - bits)) & ((1 << bits) - 1);
    held -= bits;
    if (code === 257) break;
    if (code === 256) {
      [next, bits, before] = [258, 9, -1];
      continue;
    }
    if (before >= 0 && next < 4096) {
      start[next] = before;
      length[next++] = q - before + 1;
      if (next + 1 === 1 << bits && bits < 12) bits++;
    }
    before = q;
    if (code < 256) out[q++] = code;
    else if (code < next) for (let i = 0; i < length[code] && q < size; i++) out[q++] = out[start[code] + i];
    else break;
  }
  return out;
}

/* ---------- the size of a pixel ---------- */

interface Found {
  pixel: ReturnType<typeof toNm>;
  shot: Shot;
}

const number = (s: string | undefined): number | undefined => {
  const v = s === undefined ? NaN : parseFloat(s);
  return Number.isFinite(v) ? v : undefined;
};

function scaleOf(b: Uint8Array, page: Map<number, Field>): Found {
  const text = (tag: number) => page.get(tag)?.text().replace(/\0+$/, "");
  const first = (tag: number) => page.get(tag)?.numbers()[0];
  const found = (pixel: Found["pixel"], shot: Shot = {}): Found => ({ pixel, shot });

  const zeiss = text(34118);
  if (zeiss) {
    const value = (name: string) => new RegExp(`(?:^|\\n)${name} ?=\\s*([^\\r\\n]*)`).exec(zeiss)?.[1].trim();
    const size = /^([\d.eE+-]+)\s*(\S+)/.exec(value("Image Pixel Size") ?? value("Pixel Size") ?? "");
    const said = size && toNm(Number(size[1]), size[2]);
    // the fourth line has the same number with more digits, in metres, for a picture 1024 pixels wide
    const exact = toNm((Number(zeiss.split(/\r?\n/)[3]) * 1024) / (first(256) ?? 1024), "m");
    const mag = /^([\d.]+)\s*(K)?/i.exec(value("Mag") ?? "");
    const volts = /^([\d.]+)\s*(k)?V/i.exec(value("EHT") ?? "");
    const model = /^(.+?)-\d+(?:-\d+)*$/.exec(value("Serial No\\.") ?? "")?.[1];
    return found(exact && (!said || Math.abs(exact.value / said.value - 1) < 0.01) ? exact : said, {
      method: "SEM",
      instrument: `Zeiss ${model ? model.replace(/\w\S*/g, (w) => w[0] + w.slice(1).toLowerCase()) : ""}`.trim(),
      voltage: volts ? Number(volts[1]) / (volts[2] ? 1 : 1000) : undefined,
      magnification: mag ? Number(mag[1]) * (mag[2] ? 1000 : 1) : undefined,
      detector: value("Signal A"),
    });
  }
  const tescan = text(50431);
  if (tescan) {
    const value = (name: string) => new RegExp(`(?:^|[^A-Za-z])${name}=([^\\r\\n]*)`).exec(tescan)?.[1].trim();
    const volts = number(value("HV"));
    return found(toNm(number(value("PixelSizeX")) ?? 0, "m"), { method: "SEM", instrument: `Tescan ${value("Device") ?? ""}`.trim(), voltage: volts && volts / 1000, magnification: number(value("Magnification")), detector: value("Detector") });
  }
  const fei = text(34682) ?? text(34680);
  if (fei) {
    if (/^\s*</.test(fei)) {
      const shot = shotFromTia(fei);
      const per = first(65450);
      return found(per ? toNm(1 / per, first(65452) === 2 ? "in" : "cm") : null, shot);
    }
    const value = (name: string) => new RegExp(`(?:^|\\n)${name}=([^\\r\\n]*)`, "i").exec(fei)?.[1].trim();
    const volts = number(value("HV"));
    return found(toNm(number(value("PixelWidth")) ?? 0, "m"), { method: "SEM", instrument: ["Thermo Fisher", value("SystemType")].filter(Boolean).join(" "), voltage: volts && volts / 1000, detector: value("Name") });
  }
  const olympus = page.get(33560);
  if (olympus) {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const at = olympus.numbers()[0];
    try {
      if (new TextDecoder().decode(b.subarray(at, at + 4)) === "SIS0") {
        for (let i = 0, n = v.getInt16(at + 58, true); i < n; i++) {
          const p = at + 60 + 8 * i;
          if (v.getInt16(p, true) !== 1) continue;
          const q = v.getUint32(p + 4, true);
          return found(toNm(v.getFloat64(q + 12, true) * 10 ** v.getInt16(q + 10, true), "m"));
        }
      }
    } catch {
      // without a scale, the user can still set one
    }
  }
  const gatan = first(65009);
  if (gatan !== undefined) return found(toNm(gatan, text(65003) ?? ""));

  const about = text(270) ?? "";
  const amt = /XpixCal=([\d.]+)[\s\S]*?Unit=(\S+)/.exec(about);
  if (amt) {
    // the number says how many pixels make one unit
    const lines = about.split("\r");
    const at = lines.findIndex((l) => /^\d+:\d+:\d+/.test(l));
    const volts = number(lines[at + 3]);
    return found(toNm(1 / Number(amt[1]), amt[2]), { method: "TEM", magnification: number(lines[at + 1]), voltage: volts && volts <= 400 ? volts : undefined });
  }
  const per = first(282);
  if (/^ImageJ=/.test(about)) {
    const unit = /(?:^|\n)unit=(.*)/.exec(about)?.[1].trim().replace(/\\u00b5/i, "\u00b5") ?? "";
    return found(per && unit ? toNm(1 / per, unit) : null);
  }
  const ome = /PhysicalSizeX="([\d.eE+-]+)"/.exec(about);
  if (ome) return found(toNm(Number(ome[1]), /PhysicalSizeXUnit="([^"]+)"/.exec(about)?.[1] ?? "um"));
  // a printer can't place dots this close together, so this is the scale of a microscope
  const inUnit = per && (first(296) === 3 ? 1e7 / per : 2.54e7 / per);
  return found(inUnit && inUnit < 1000 ? { value: inUnit, unit: "nm" } : null);
}

/** The settings that FEI's TIA writes, in TIFF and in .emi files. */
export function shotFromTia(xml: string): Shot {
  const value = (label: string) => new RegExp(`<Label>${label}</Label>\\s*<Value>([^<]*)</Value>`).exec(xml)?.[1].trim();
  const mode = value("Mode") ?? "";
  const name = value("Microscope")?.replace(/^Microscope\s+/, "");
  return { method: /STEM/.test(mode) ? "STEM" : mode ? "TEM" : undefined, instrument: name && `FEI ${name.replace(/\s+\d+\s*kV\b.*$/, "")}`, voltage: number(value("High tension")), magnification: number(value("Magnification")) };
}

/**
 * Hitachi and JEOL microscopes write the scale to a text file beside the picture. Returns null for any other text.
 */
export function readSidecar(text: string): Pick<Micrograph, "pixel" | "unit" | "recorded"> | null {
  if (/\[SemImageFile\]/i.test(text)) {
    const value = (name: string) => new RegExp(`(?:^|\\n)${name}=([^\\r\\n]*)`, "i").exec(text)?.[1].trim();
    const pixel = toNm(number(value("PixelSize")) ?? 0, "nm");
    const volts = number(value("AcceleratingVoltage"));
    return pixel && { pixel: pixel.value, unit: "nm", recorded: { method: "SEM", instrument: ["Hitachi", value("InstructName") || value("InstrumentName")].filter(Boolean).join(" "), voltage: volts && volts / 1000, magnification: number(value("Magnification")), detector: value("SignalName") } };
  }
  if (/^\s*\$/.test(text) && /\$\$?SM_MICRON_BAR/.test(text)) {
    const value = (name: string) => new RegExp(`(?:^|\\n)\\$\\$?${name}\\s+([^\\r\\n]*)`).exec(text)?.[1].trim();
    // so many pixels are as long as the bar that is printed on the picture
    const bar = number(value("SM_MICRON_BAR"));
    const long = /^([\d.]+)\s*(\S+)/.exec(value("SM_MICRON_MARKER") ?? "");
    const pixel = bar && long ? toNm(Number(long[1]) / bar, long[2]) : null;
    return pixel && { pixel: pixel.value, unit: "nm", recorded: { method: "SEM", instrument: ["JEOL", value("CM_INSTRUMENT")?.replace(/^JEOL\s*/i, "")].filter(Boolean).join(" "), voltage: number(value("CM_ACCEL_VOLT")), magnification: number(value("CM_MAG")), detector: value("CM_SIGNAL_NAME") || value("CM_SIGNAL") } };
  }
  return null;
}
