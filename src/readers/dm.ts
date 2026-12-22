import { compact, toNm, type Micrograph, type Pixels, type Shot } from "../core/micrograph";
import { ReadError } from "../core/types";

/*
 * Pictures from Gatan DigitalMicrograph, .dm3 and .dm4: a tree of named tags, big-endian, whose values are in the
 * byte order of the computer that wrote them. Layout as described by C. Boothroyd and P. Cueva
 * (https://personal.ntu.edu.sg/cbb/info/dmformat/ and the ncempy reader).
 */

export const isDm = (b: Uint8Array): boolean => b.length > 24 && b[0] === 0 && b[1] === 0 && b[2] === 0 && (b[3] === 3 || b[3] === 4) && (b[3] === 3 ? b[11] : b[15]) <= 1;

/** A long array, which is only read when it is needed. */
interface Block {
  type: number;
  at: number;
  length: number;
}
type Tag = number | string | number[] | Block | Tree;
interface Tree {
  [name: string]: Tag;
}
const isTree = (t: Tag | undefined): t is Tree => typeof t === "object" && !Array.isArray(t) && !("at" in t && "length" in t && "type" in t && typeof t.at === "number");
const isBlock = (t: Tag | undefined): t is Block => typeof t === "object" && !Array.isArray(t) && !isTree(t);

/** Bytes of each simple type. */
const SIZE: Record<number, number> = { 2: 2, 3: 4, 4: 2, 5: 4, 6: 4, 7: 8, 8: 1, 9: 1, 10: 1, 11: 8, 12: 8 };

function readTags(b: Uint8Array): { root: Tree; little: boolean } {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const wide = b[3] === 4;
  let p = 4;
  const long = () => {
    const n = wide ? Number(v.getBigInt64(p)) : v.getInt32(p);
    p += wide ? 8 : 4;
    return n;
  };
  long(); // length of the tree
  const little = v.getInt32(p) === 1;
  p += 4;

  const simple = (type: number): number => {
    const at = p;
    p += SIZE[type] ?? 0;
    switch (type) {
      case 2: return v.getInt16(at, little);
      case 3: return v.getInt32(at, little);
      case 4: return v.getUint16(at, little);
      case 5: return v.getUint32(at, little);
      case 6: return v.getFloat32(at, little);
      case 7: return v.getFloat64(at, little);
      case 8: return v.getUint8(at);
      case 9: return v.getInt8(at);
      case 10: return v.getInt8(at);
      case 11: return Number(v.getBigInt64(at, little));
      case 12: return Number(v.getBigUint64(at, little));
      default: throw new Error(`tag type ${type}`);
    }
  };
  /** What a value looks like: a simple type, a list of fields, or an array of either. */
  type Form = { kind: "simple"; type: number } | { kind: "fields"; types: number[] } | { kind: "array"; of: Form; length: number };
  const form = (): Form => {
    const type = long();
    if (type === 15) {
      long();
      return { kind: "fields", types: Array.from({ length: long() }, () => (long(), long())) };
    }
    if (type === 20) {
      const of = form();
      return { kind: "array", of, length: long() };
    }
    if (type === 18) return { kind: "array", of: { kind: "simple", type: 4 }, length: long() };
    return { kind: "simple", type };
  };
  const bytesOf = (f: Form): number => (f.kind === "simple" ? (SIZE[f.type] ?? 0) : f.kind === "fields" ? f.types.reduce((n, t) => n + (SIZE[t] ?? 0), 0) : f.length * bytesOf(f.of));
  const value = (f: Form, name: string): Tag => {
    if (f.kind === "simple") return simple(f.type);
    if (f.kind === "fields") return f.types.map(simple);
    const at = p;
    p += bytesOf(f);
    if (p > b.length) throw new Error("cut short");
    // short lists of 16-bit numbers are how text is kept
    if (f.of.kind === "simple" && f.of.type === 4 && f.length < 5000 && name !== "Data") {
      let s = "";
      for (let i = 0; i < f.length; i++) s += String.fromCharCode(v.getUint16(at + 2 * i, little));
      return s;
    }
    return { type: f.of.kind === "simple" ? f.of.type : 0, at, length: f.length };
  };
  const text = new TextDecoder("windows-1252");
  const group = (depth: number): Tree => {
    if (depth > 60) throw new Error("too deep");
    p += 2;
    const n = long();
    const out: Tree = Object.create(null);
    for (let i = 0; i < n; i++) {
      const kind = v.getUint8(p);
      const letters = v.getUint16(p + 1);
      p += 3;
      const name = text.decode(b.subarray(p, p + letters)) || String(i);
      p += letters;
      if (wide) p += 8;
      if (kind === 20) out[name] = group(depth + 1);
      else if (kind === 21) {
        p += 4; // %%%%
        long();
        out[name] = value(form(), name);
      } else break;
    }
    return out;
  };
  return { root: group(0), little };
}

const find = (t: Tag | undefined, path: string): Tag | undefined => path.split("/").reduce<Tag | undefined>((at, k) => (isTree(at) ? at[k] : undefined), t);
const numberAt = (t: Tag | undefined, path: string): number | undefined => {
  const v = find(t, path);
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
};
const textAt = (t: Tag | undefined, path: string): string => {
  const v = find(t, path);
  return typeof v === "string" ? v.replace(/\0+$/, "").trim() : "";
};

function pixels(b: Uint8Array, d: Block, kind: number, little: boolean): Pixels | null {
  const v = new DataView(b.buffer, b.byteOffset + d.at);
  const n = d.length;
  const from = (get: (i: number) => number) => {
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) out[i] = get(i);
    return compact(out);
  };
  switch (kind) {
    case 1: return from((i) => v.getInt16(2 * i, little));
    case 2: {
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) out[i] = v.getFloat32(4 * i, little);
      return compact(out);
    }
    case 6: return b.slice(d.at, d.at + n);
    case 14: return b.slice(d.at, d.at + n);
    case 7: return from((i) => v.getInt32(4 * i, little));
    case 9: return from((i) => v.getInt8(i));
    case 10: return from((i) => v.getUint16(2 * i, little));
    case 11: return from((i) => v.getUint32(4 * i, little));
    case 12: return from((i) => v.getFloat64(8 * i, little));
    default: return null;
  }
}

export function readDm(b: Uint8Array, source: string): Micrograph {
  let tags: { root: Tree; little: boolean };
  try {
    tags = readTags(b);
  } catch {
    throw new ReadError("This DigitalMicrograph file is cut short or damaged.");
  }
  const { root, little } = tags;
  const list = isTree(root.ImageList) ? Object.values(root.ImageList) : [];
  const pictures = list.filter((t) => isBlock(find(t, "ImageData/Data")));
  // of several, the first is a small copy for previews
  const main = pictures.slice(pictures.length > 1 ? 1 : 0).sort((p, q) => size(q) - size(p))[0];
  if (!main) throw new ReadError("There is no picture in this DigitalMicrograph file.");
  const dims = Object.values((find(main, "ImageData/Dimensions") as Tree) ?? {}).filter((v): v is number => typeof v === "number");
  const [width, height = 1, depth = 1] = dims;
  const kind = numberAt(main, "ImageData/DataType") ?? 0;
  const name = source.replace(/\.[^.]+$/, "");
  if ([3, 5, 13, 27, 28].includes(kind)) throw new ReadError("This file holds a Fourier transform that DigitalMicrograph worked out, not a picture. Open the picture it was made from, and use the Lattice tool here.");
  if (dims.length < 2 || height < 2) throw new ReadError("This file holds a spectrum or a profile, not a picture. In DigitalMicrograph, export it as text and open that.");
  const block = find(main, "ImageData/Data") as Block;
  const warnings: string[] = [];
  const first = { ...block, length: width * height };
  if (block.length < first.length) throw new ReadError("This DigitalMicrograph file is cut short or damaged.");
  if (depth > 1) warnings.push(`This file is a stack of ${depth} pictures. The first is shown.`);

  let data: Pixels | null;
  let color: Uint8ClampedArray | undefined;
  if (kind === 8 || kind === 23) {
    color = new Uint8ClampedArray(4 * first.length);
    const grey = new Uint8Array(first.length);
    for (let i = 0; i < first.length; i++) {
      const q = block.at + 4 * i;
      color.set([b[q + 2], b[q + 1], b[q], 255], 4 * i);
      grey[i] = Math.round(0.299 * b[q + 2] + 0.587 * b[q + 1] + 0.114 * b[q]);
    }
    data = grey;
  } else data = pixels(b, first, kind, little);
  if (!data) throw new ReadError(`This kind of DigitalMicrograph picture (type ${kind}) can't be opened yet.`);

  const cal = (axis: number) => {
    const c = Object.values((find(main, "ImageData/Calibrations/Dimension") as Tree) ?? {})[axis];
    return toNm(Math.abs(numberAt(c, "Scale") ?? 0), textAt(c, "Units"));
  };
  const [x, y] = [cal(0), cal(1)];
  if (x && y && Math.abs(x.value / y.value - 1) > 0.005) warnings.push("The pixels of this picture aren't square. Lengths are right only along the horizontal.");
  const info = find(main, "ImageTags/Microscope Info");
  const volts = numberAt(info, "Voltage");
  const mode = `${textAt(info, "Illumination Mode")} ${textAt(info, "Operation Mode")}`.toUpperCase();
  const recorded: Shot = {
    method: /STEM|SCANNING/.test(mode) || textAt(info, "Signal Name") === "HAADF" ? "STEM" : volts !== undefined || mode.includes("TEM") ? "TEM" : undefined,
    instrument: textAt(info, "Microscope") || textAt(info, "Name") || undefined,
    voltage: volts ? volts / 1000 : undefined,
    magnification: numberAt(info, "Indicated Magnification") || undefined,
    detector: textAt(main, "ImageTags/Acquisition/Device/Name") || undefined,
    exposure: numberAt(main, "ImageTags/Acquisition/Parameters/High Level/Exposure (s)") ?? numberAt(main, "ImageTags/DataBar/Exposure Time (s)"),
  };
  return { name, source, width, height, data, color, pixel: x?.value, unit: x?.unit ?? "nm", scaleFrom: x ? "file" : undefined, recorded, warnings };
}

const size = (t: Tag): number => Object.values((find(t, "ImageData/Dimensions") as Tree) ?? {}).reduce<number>((n, v) => n * (typeof v === "number" ? v : 1), 1);
