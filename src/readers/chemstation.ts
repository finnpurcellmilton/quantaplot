import { ReadError } from "../core/types";
import { missing } from "./trouble";

/*
 * Chromatograms of ChemStation (.ch) say when their first reading and their last were taken, and not how many there are.
 * A copy that broke off would be stretched over the whole run. In whole files two bytes of zero follow the last reading
 * (versions 30, 130 and 181), or the last reading ends with the file (81 and 179), and the readings lie a round number of
 * milliseconds apart. All of this was so in 32 real files, but for one with steps of 291.2 ms. Files of a mass
 * spectrometer (.ms) and of a diode array (.uv) hold the number of their scans.
 */

/** Does the file end as whole ones do? Undefined where that can't be told. */
function ended(b: Uint8Array, version: string): boolean | undefined {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let at = 512 * (v.getInt32(0x108) - 1);
  if (at < 512) return undefined;
  if (version === "179") return (b.length - at) % 8 ? false : undefined;
  if (version === "81" || version === "181") {
    while (at + 2 <= b.length) at += v.getInt16(at) === 0x7fff ? 8 : 2;
    // zeros at the end can also be a reading on a quiet baseline
    return at !== b.length || (version === "181" && v.getInt16(at - 2) !== 0) ? false : undefined;
  }
  // blocks with the number of their readings, each reading as its difference from the one before
  while (at + 2 <= b.length && b[at] === 0x10) {
    let left = b[at + 1];
    for (at += 2; left && at + 2 <= b.length; left--) at += v.getInt16(at) === -0x8000 ? 6 : 2;
    if (left) return false;
  }
  return at + 2 <= b.length;
}

/** What to say of the times in such a file, whose `n` readings would lie `step` ms apart. One that surely broke off is refused. */
export function doubtsOfTimes(b: Uint8Array, n: number, step: number): string[] {
  // what is asked for stands in the first 512 bytes, which every such file has
  if (b.length < 512) return [];
  const version = new TextDecoder().decode(b.subarray(1, 1 + b[0]));
  if (/^(2|31|131)$/.test(version)) return missing(new DataView(b.buffer, b.byteOffset, b.byteLength).getInt32(0x116), n, "scans");
  if (!/^(30|130|81|181|179)$/.test(version)) return [];
  const end = ended(b, version);
  if (end) return [];
  // 240 readings in a second are the only usual rate that isn't a quarter of a millisecond, or a few
  const odd = [0.25, 25 / 6].every((q) => Math.abs(step - q * Math.round(step / q)) > Math.max(0.002, 1.5 / n));
  if (end === false && odd) throw new ReadError("This file ends too early, so the times of its readings aren\u2019t known.");
  return end === false || odd ? ["This file may have been cut off. If it was, the times of all its readings are wrong, so compare them with the report of the instrument."] : [];
}
