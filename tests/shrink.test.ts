import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { alike, pixels, shrink } from "../scripts/shrink";
import { noise } from "./make";

/** A PNG of these rows, each with the way it is written in before its numbers: 1 a pixel for grey, 3 for a colour, 4 for one that can be see-through. */
function png(width: number, channels: 1 | 3 | 4, rows: number[][]): Uint8Array {
  const chunk = (type: string, body: Uint8Array) => {
    const out = Buffer.alloc(body.length + 12);
    out.writeUInt32BE(body.length);
    out.write(type, 4);
    out.set(body, 8);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width);
  head.writeUInt32BE(rows.length, 4);
  head.set([8, { 1: 0, 3: 2, 4: 6 }[channels]], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(Uint8Array.from(rows.flat()))), chunk("IEND", new Uint8Array())]);
}
/** A picture 60 pixels wide, with the red, green and blue that a function gives for each pixel. */
const drawn = (height: number, color: (x: number, y: number) => number[]) => png(60, 3, Array.from({ length: height }, (_, y) => [0, ...Array.from({ length: 60 }, (_, x) => color(x, y)).flat()]));

describe("the pictures of the guide in fewer bytes", () => {
  it("reads rows in all five ways that a PNG has", () => {
    for (const row of [[0, 12, 25, 31], [1, 12, 13, 6], [2, 2, 81, 1], [3, 7, 175, 4], [4, 2, 81, 6]]) {
      expect([...pixels(png(3, 1, [[0, 10, 200, 30], row])).colors].map((c) => c & 255), `way ${row[0]}`).toEqual([10, 200, 30, 12, 25, 31]);
    }
  });

  it("shows white where a picture is see-through", () => {
    expect([...pixels(png(3, 4, [[0, 0, 0, 0, 255, 10, 20, 30, 0, 100, 0, 255, 51]])).colors]).toEqual([0, 0xffffff, 0xe0ccff]);
  });

  it("keeps a drawing the same to the last pixel", () => {
    const from = drawn(40, (x, y) => [5 * (x % 16), 16 * (y % 16), 255 - 5 * (x % 16)]);
    expect(new Set(pixels(from).colors).size).toBe(256);
    expect(pixels(shrink(from))).toEqual(pixels(from));
  });

  it("stays close to a photograph, and keeps the white of the paper around it", () => {
    const next = noise(3);
    const from = drawn(60, (x, y) => (y < 20 ? [255, 255, 255] : [4 * x, 4 * y, 128 + 20 * next()].map((v) => Math.max(0, Math.min(254, Math.round(v))))));
    const [before, after] = [from, shrink(from)].map(pixels);
    expect(new Set(before.colors).size).toBeGreaterThan(2000);
    expect(new Set(after.colors).size).toBeLessThanOrEqual(256);
    expect(after.colors.subarray(0, 20 * 60).every((c) => c === 0xffffff)).toBe(true);
    const off = [16, 8, 0].flatMap((by) => Array.from(before.colors, (c, k) => Math.abs(((c >> by) & 255) - ((after.colors[k] >> by) & 255))));
    expect(off.reduce((a, b) => a + b) / off.length).toBeLessThan(5);
    expect(shrink(from).length).toBeLessThan(from.length / 2);
    // and a second run gives the same file
    expect(shrink(from).equals(shrink(from))).toBe(true);
  });

  it("knows a picture that looks the same as before", () => {
    const white = [255, 255, 255];
    const paper = drawn(40, () => white);
    const looksSame = (color: number[], there: (x: number, y: number) => boolean) => alike(paper, drawn(40, (x, y) => (there(x, y) ? color : white)));
    // four pixels at a round edge can differ from run to run
    expect(looksSame([213, 213, 213], (x, y) => x === 20 && y > 15 && y < 20)).toBe(true);
    // a thin grey line, a paler ground, a dot and another height are to be seen
    expect(looksSame([215, 215, 215], (x) => x === 20)).toBe(false);
    expect(looksSame([255, 251, 255], () => true)).toBe(false);
    expect(looksSame([0, 0, 0], (x, y) => x === 59 && y === 39)).toBe(false);
    expect(alike(paper, drawn(41, () => white))).toBe(false);
  });
});
