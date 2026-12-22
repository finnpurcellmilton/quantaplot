const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

export function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (const v of b) c = TABLE[(c ^ v) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Write the resolution into a PNG. Without it Word assumes 96 dpi and a 300 dpi figure
 * arrives three times too large.
 */
export function setDpi(png: Uint8Array, dpi: number): Uint8Array<ArrayBuffer> {
  const chunk = new Uint8Array(21);
  const v = new DataView(chunk.buffer);
  const perMetre = Math.round(dpi / 0.0254);
  v.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // pHYs
  v.setUint32(8, perMetre);
  v.setUint32(12, perMetre);
  chunk[16] = 1; // the unit is the metre
  v.setUint32(17, crc32(chunk.subarray(4, 17)));
  const headerEnd = 8 + 25; // the signature, then IHDR, which is always first and 25 bytes long
  const parts: Uint8Array[] = [png.subarray(0, headerEnd), chunk];
  // copy the rest, leaving out any pHYs that is already there
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  for (let i = headerEnd; i + 12 <= png.length; ) {
    const end = i + 12 + view.getUint32(i);
    if (view.getUint32(i + 4) !== 0x70485973) parts.push(png.subarray(i, end));
    i = end;
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
