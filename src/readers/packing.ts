/**
 * The ways Origin 2018 and later pack a project (`.opju`). Worked out from real files: runs, LZ4 and FPC.
 * FPC is described by Burtscher and Ratanaworabhan (IEEE Trans. Computers 58, 2009, 18), and which variant
 * Origin uses was found by I. Radulov (https://github.com/iliya-radulov/origin_data_rescue, MIT licence).
 */

/** A whole number stored in 7-bit pieces, smallest first, and where it ends. */
export function varint(b: Uint8Array, at: number): [value: number, end: number] {
  let v = 0;
  for (let k = 0; k < 5; k++) {
    const c = b[at + k];
    if (c === undefined) break;
    v += (c & 0x7f) * 2 ** (7 * k);
    if (c < 0x80) return [v, at + k + 1];
  }
  throw new RangeError("a number runs past the end");
}

/** Runs: a byte below 0x80 is that many plain bytes, 0x80 + n is n + 3 zeros, and 0xC0 + n repeats the next byte n + 3 times. */
export function unpackRuns(b: Uint8Array): Uint8Array | null {
  const out: number[] = [];
  for (let i = 0; i < b.length; ) {
    const c = b[i++];
    if (c >= 0x80) {
      if (c >= 0xc0 && i >= b.length) return null;
      const v = c >= 0xc0 ? b[i++] : 0;
      for (let k = (c & 0x3f) + 3; k > 0; k--) out.push(v);
    } else {
      if (i + c > b.length) return null;
      for (const end = i + c; i < end; i++) out.push(b[i]);
    }
  }
  return Uint8Array.from(out);
}

/** One LZ4 block (https://github.com/lz4/lz4/blob/dev/doc/lz4_Block_format.md), or null if it isn't one. */
export function unpackLz4(b: Uint8Array, size: number): Uint8Array | null {
  const out = new Uint8Array(size);
  let i = 0;
  let o = 0;
  const more = (n: number) => {
    if (n < 15) return n;
    let c: number;
    do n += c = b[i++] ?? 0;
    while (c === 255);
    return n;
  };
  while (i < b.length) {
    const token = b[i++];
    const plain = more(token >> 4);
    if (i + plain > b.length || o + plain > size) return null;
    out.set(b.subarray(i, i + plain), o);
    i += plain;
    o += plain;
    if (i >= b.length) break;
    const back = b[i] | (b[i + 1] << 8);
    i += 2;
    const n = more(token & 15) + 4;
    if (!back || back > o || o + n > size) return null;
    for (let k = 0; k < n; k++, o++) out[o] = out[o - back];
  }
  return o === size ? out : null;
}

const KEPT = [0, 1, 2, 3, 5, 6, 7, 8];
const MASK = 4095;

/**
 * FPC: every number is predicted from those before it in two ways, and only the bytes that differ from the
 * better prediction are kept. Numbers are handled as two 32-bit halves. Returns where the packed bytes end.
 */
export function unpackFpc(b: Uint8Array, at: number, out: Float64Array, from: number, count: number): number {
  const fcm = new Uint32Array(2 * (MASK + 1));
  const dfcm = new Uint32Array(2 * (MASK + 1));
  const bits = new Uint32Array(2);
  const asNumber = new Float64Array(bits.buffer);
  let [f, d, lastLo, lastHi] = [0, 0, 0, 0];
  let i = at;
  for (let n = 0; n < count; ) {
    const codes = b[i++];
    if (codes === undefined) throw new RangeError("the numbers are cut short");
    for (const code of [codes & 15, codes >> 4]) {
      const kept = KEPT[code & 7];
      if (n === count) return i + kept; // an odd count leaves half a byte over
      let [lo, hi] = [0, 0];
      for (let k = 0; k < kept; k++) {
        if (k < 4) lo |= b[i + k] << (8 * k);
        else hi |= b[i + k] << (8 * (k - 4));
      }
      i += kept;
      if (code & 8) {
        const sum = dfcm[2 * d] + lastLo;
        lo ^= sum;
        hi ^= dfcm[2 * d + 1] + lastHi + (sum > 0xffffffff ? 1 : 0);
      } else {
        lo ^= fcm[2 * f];
        hi ^= fcm[2 * f + 1];
      }
      lo >>>= 0;
      hi >>>= 0;
      fcm[2 * f] = lo;
      fcm[2 * f + 1] = hi;
      f = ((f << 6) ^ (hi >>> 16)) & MASK;
      const stepLo = (lo - lastLo) >>> 0;
      const stepHi = (hi - lastHi - (lo < lastLo ? 1 : 0)) >>> 0;
      dfcm[2 * d] = stepLo;
      dfcm[2 * d + 1] = stepHi;
      d = ((d << 2) ^ (stepHi >>> 8)) & MASK;
      lastLo = lo;
      lastHi = hi;
      bits[0] = lo;
      bits[1] = hi;
      out[from + n++] = asNumber[0];
    }
  }
  return i;
}
