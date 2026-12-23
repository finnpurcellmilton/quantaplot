/* Writes a picture as a TIFF, which many journals ask for: eight bits a colour, without transparency, and packed without loss. */

/** PackBits, the packing that every program that reads TIFF knows. Runs of equal bytes become two, and the rest is copied. */
export function packBits(row: Uint8Array): Uint8Array {
  const out = new Uint8Array(row.length + Math.ceil(row.length / 128) + 1);
  let [i, n] = [0, 0];
  const run = (from: number) => {
    let k = from + 1;
    while (k < row.length && k - from < 128 && row[k] === row[from]) k++;
    return k - from;
  };
  while (i < row.length) {
    const same = run(i);
    if (same > 2) {
      out[n++] = 257 - same;
      out[n++] = row[i];
      i += same;
      continue;
    }
    let to = i + same;
    while (to < row.length && to - i < 128 && run(to) < 3) to++;
    out[n++] = to - i - 1;
    out.set(row.subarray(i, to), n);
    n += to - i;
    i = to;
  }
  return out.subarray(0, n);
}

/** `rows` gives the pixels of so many rows from one on, as red, green, blue and opacity. */
export function writeTiff(width: number, height: number, dpi: number, rows: (from: number, count: number) => ArrayLike<number>): Blob {
  const PER_STRIP = 64;
  const strips: { bytes: Uint8Array<ArrayBuffer>[]; size: number }[] = [];
  for (let y = 0; y < height; y += PER_STRIP) {
    const count = Math.min(PER_STRIP, height - y);
    const rgba = rows(y, count);
    const bytes: Uint8Array<ArrayBuffer>[] = [];
    let size = 0;
    for (let r = 0; r < count; r++) {
      const row = new Uint8Array(width * 3);
      for (let x = 0, k = r * width * 4; x < width; x++, k += 4) for (let c = 0; c < 3; c++) row[3 * x + c] = Math.round(255 + ((rgba[k + c] - 255) * rgba[k + 3]) / 255);
      const packed = new Uint8Array(packBits(row));
      bytes.push(packed);
      size += packed.length;
    }
    strips.push({ bytes, size });
  }
  const text = new TextEncoder().encode("Quantaplot\0");
  const n = strips.length;
  const ENTRIES = 13;
  const list = 8 + 2 + ENTRIES * 12 + 4;
  // what doesn't fit into an entry comes after the list: bits of each colour, the two resolutions, the name, and where the strips are
  const [bits, res, name, offsets, sizes] = [list, list + 6, list + 14, list + 14 + text.length + (text.length % 2), list + 14 + text.length + (text.length % 2) + 4 * n];
  const start = sizes + 4 * n;
  const head = new DataView(new ArrayBuffer(start));
  [0x49, 0x49, 42, 0].forEach((b, i) => head.setUint8(i, b));
  head.setUint32(4, 8, true);
  head.setUint16(8, ENTRIES, true);
  let at = 10;
  const entry = (tag: number, type: 2 | 3 | 4 | 5, count: number, value: number) => {
    head.setUint16(at, tag, true);
    head.setUint16(at + 2, type, true);
    head.setUint32(at + 4, count, true);
    if (type === 3 && count === 1) head.setUint16(at + 8, value, true);
    else head.setUint32(at + 8, value, true);
    at += 12;
  };
  entry(256, 4, 1, width);
  entry(257, 4, 1, height);
  entry(258, 3, 3, bits);
  entry(259, 3, 1, 32773);
  entry(262, 3, 1, 2);
  entry(273, 4, n, n === 1 ? start : offsets);
  entry(277, 3, 1, 3);
  entry(278, 4, 1, PER_STRIP);
  entry(279, 4, n, n === 1 ? strips[0].size : sizes);
  entry(282, 5, 1, res);
  entry(283, 5, 1, res);
  entry(296, 3, 1, 2);
  entry(305, 2, text.length, name);
  for (let i = 0; i < 3; i++) head.setUint16(bits + 2 * i, 8, true);
  head.setUint32(res, dpi, true);
  head.setUint32(res + 4, 1, true);
  new Uint8Array(head.buffer).set(text, name);
  let from = start;
  strips.forEach((s, i) => {
    head.setUint32(offsets + 4 * i, from, true);
    head.setUint32(sizes + 4 * i, s.size, true);
    from += s.size;
  });
  return new Blob([head.buffer, ...strips.flatMap((s) => s.bytes)], { type: "image/tiff" });
}
