import type { Dosy, DosyHow } from "./dosy";
import { between, isObject, num, packed, positive, text, unpacked, type Raw } from "./packing";
import { madeUpsideDown, type Mode, type Plane, type PlaneFid, type PlaneHow, type Sheet, type Sort, type Turn } from "./plane";

/* Two-dimensional NMR spectra and diffusion in saved work: their signals as numbers of four bytes, packed. */

interface PackedRows extends Omit<PlaneFid, "re" | "im"> {
  rows: number;
  /** The real parts of all rows, and then the imaginary ones. */
  zlib: string;
}
export interface PackedPlane extends Omit<Plane, "fid" | "made"> {
  fid?: PackedRows;
  made?: Omit<Sheet, "z"> & { zlib: string };
  /** Saved by 0.17.0 or before, where the signs of a finished spectrum were turned from those in the file. */
  older?: boolean;
}
export interface PackedDosy extends Omit<Dosy, "fid"> {
  fid: Omit<Dosy["fid"], "re" | "im"> & { rows: number; zlib: string };
}

export async function packPlane({ fid, made, ...rest }: Plane): Promise<PackedPlane> {
  const signals = fid && (({ re, im, ...more }) => ({ re, im, more }))(fid);
  const sheet = made && (({ z, ...more }) => ({ z, more }))(made);
  return {
    ...rest,
    ...(signals && { fid: { ...signals.more, rows: signals.re.length / signals.more.points, zlib: await packed(signals.re, signals.im) } }),
    ...(sheet && { made: { ...sheet.more, zlib: await packed(sheet.z) } }),
  };
}

export async function unpackPlane({ fid, made, older, ...rest }: PackedPlane): Promise<Plane> {
  const out: Plane = { ...rest };
  if (fid) {
    const { rows, zlib, ...more } = fid;
    const [re, im] = await unpacked(zlib, rows * fid.points, 2);
    out.fid = { ...more, re, im };
  }
  if (made) {
    const { zlib, ...more } = made;
    const [z] = await unpacked(zlib, made.nx * made.ny, 1);
    out.made = { ...more, z };
  }
  // somebody turned the signs round by hand, which the program now does by itself
  if (older && out.how.flip && out.how.from === "file" && madeUpsideDown(out)) {
    const { flip: _, ...how } = out.how;
    out.how = how;
  }
  return out;
}

export async function packDosy({ fid: { re, im, ...more }, ...rest }: Dosy): Promise<PackedDosy> {
  return { ...rest, fid: { ...more, rows: re.length / more.points, zlib: await packed(re, im) } };
}

export async function unpackDosy({ fid: { rows, zlib, ...more }, ...rest }: PackedDosy): Promise<Dosy> {
  const [re, im] = await unpacked(zlib, rows * more.points, 2);
  return { ...rest, fid: { ...more, re, im } };
}

/* ---------- checks, as somebody may have edited the file ---------- */

const NUCLEUS = /^\d{1,3}[A-Z][a-z]?$/;
const MODES: Mode[] = ["size", "states", "states-tppi", "echo", "tppi"];
const SORTS: Sort[] = ["COSY", "TOCSY", "NOESY", "ROESY", "HSQC", "HMQC", "HMBC", "H2BC", "HSQC-TOCSY", "HMQC-TOCSY", "2D"];
const MOST = 2 ** 26;

const count = (v: unknown, least: number): number | undefined => (Number.isInteger(v) && (v as number) >= least && (v as number) <= MOST ? (v as number) : undefined);
const two = (v: unknown, fits: (n: number) => boolean = () => true): [number, number] | undefined => (Array.isArray(v) && v.length === 2 && v.every((q) => num(q) !== undefined && fits(q)) ? [v[0], v[1]] : undefined);
const rising = (v: unknown): [number, number] | undefined => {
  const p = two(v);
  return p && p[0] < p[1] ? p : undefined;
};
const turnFrom = (v: unknown): Turn | undefined => (isObject(v) ? { zero: between(v.zero, -3600, 3600, 0), first: between(v.first, -36000, 36000, 0) } : undefined);

function rowsFrom(v: unknown): PackedRows | undefined {
  if (!isObject(v)) return undefined;
  const [points, rows, width, mode] = [count(v.points, 16), count(v.rows, 2), two(v.width, (n) => n > 0), MODES.find((m) => m === v.mode)];
  if (!points || !rows || points * rows > MOST || !width || !mode || !text(v.zlib)) return undefined;
  return { points, rows, mode, width, centre: two(v.centre) ?? [0, 0], delay: between(v.delay, -16, points / 2, 0), zlib: text(v.zlib) };
}

function sheetFrom(v: unknown): PackedPlane["made"] {
  if (!isObject(v)) return undefined;
  const [nx, ny, x, y] = [count(v.nx, 2), count(v.ny, 2), rising(v.x), rising(v.y)];
  const grain = two(v.grain, (n) => n > 0 && n <= 64);
  return nx && ny && nx * ny <= MOST && x && y && text(v.zlib) ? { nx, ny, x, y, ...(grain && { grain }), zlib: text(v.zlib) } : undefined;
}

/** Check a two-dimensional spectrum from a saved file, which `older` says is from a program that kept its signs otherwise. */
export function planeFrom(p: unknown, older = false): PackedPlane | undefined {
  if (!isObject(p) || !Array.isArray(p.nuclei) || p.nuclei.length !== 2 || !p.nuclei.every((n) => NUCLEUS.test(text(n)))) return undefined;
  const mhz = two(p.mhz, (n) => n > 0 && n < 5000);
  const [fid, made] = [rowsFrom(p.fid), sheetFrom(p.made)];
  if (!mhz || (!fid && !made)) return undefined;
  const h: Raw = isObject(p.how) ? p.how : {};
  const phase = Array.isArray(h.phase) && h.phase.length === 2 ? h.phase.map(turnFrom) : [];
  const mirror = Array.isArray(h.mirror) && h.mirror.length === 2 ? h.mirror.map((v) => v === true) : [];
  const how: PlaneHow = {
    from: h.from === "signal" && fid ? "signal" : made ? "file" : "signal",
    ...(phase[0] && phase[1] && { phase: [phase[0], phase[1]] as [Turn, Turn] }),
    ...(h.flip === true && { flip: true }),
    ...(h.even === true && { even: true }),
    ...(mirror.includes(true) && { mirror: [mirror[0], mirror[1]] as [boolean, boolean] }),
    moved: two(h.moved) ?? [0, 0],
    ...(text(h.by) && { by: text(h.by) }),
  };
  return { sort: SORTS.find((s) => s === p.sort) ?? "2D", nuclei: [text(p.nuclei[0]), text(p.nuclei[1])], mhz, ...(text(p.solvent) && { solvent: text(p.solvent) }), ...(p.edited === true && { edited: true }), ...(fid && { fid }), ...(made && { made }), ...(older && { older }), how };
}

/** Check a diffusion experiment from a saved file. */
export function dosyFrom(d: unknown): PackedDosy | undefined {
  if (!isObject(d) || !NUCLEUS.test(text(d.nucleus)) || !isObject(d.fid)) return undefined;
  const f = d.fid;
  const [points, rows, width] = [count(f.points, 16), count(f.rows, 3), positive(f.width)];
  const [mhz, pulse, wait] = [positive(d.mhz), positive(d.pulse), positive(d.wait)];
  const said: unknown[] = Array.isArray(d.unknown) ? d.unknown : [];
  // usual values stand in for times that nobody knows
  const unknown = (["pulse", "wait"] as const).filter((k) => said.includes(k) || !positive(d[k]));
  const gradients = Array.isArray(d.gradients) && d.gradients.every((g) => num(g) !== undefined) ? (d.gradients as number[]) : [];
  if (!points || !rows || points * rows > MOST || !width || !mhz || gradients.length < 3 || !text(f.zlib)) return undefined;
  const h: Raw = isObject(d.how) ? d.how : {};
  const phase = turnFrom(h.phase);
  const strength = positive(h.strength);
  const how: DosyHow = {
    broaden: between(h.broaden, 0, 1000, 1),
    ...(phase && { phase }),
    flat: h.flat !== false,
    moved: num(h.moved) ?? 0,
    ...(text(h.by) && { by: text(h.by) }),
    ...(strength && { strength: between(strength, 0.01, 100, 1) }),
    ...(text(h.scaledBy) && { scaledBy: text(h.scaledBy) }),
  };
  const lean = positive(d.lean);
  return {
    nucleus: text(d.nucleus),
    mhz,
    ...(text(d.solvent) && { solvent: text(d.solvent) }),
    ...(positive(d.temperature) && { temperature: d.temperature as number }),
    fid: { points, rows, width, centre: num(f.centre) ?? 0, delay: between(f.delay, 0, points / 2, 0), zlib: text(f.zlib) },
    gradients: gradients.slice(0, rows),
    ...((d.guessed === "strength" || d.guessed === "steps" || d.guessed === true) && { guessed: d.guessed === "strength" ? "strength" : "steps" }),
    ...(unknown.length && { unknown }),
    pulse: pulse ?? 2e-3,
    wait: wait ?? 0.1,
    gap: between(d.gap, 0, 1, 0),
    way: d.way === "single" ? "single" : "bipolar",
    shape: d.shape === "sine" ? "sine" : "rectangle",
    ...(lean && lean < 1 && { lean }),
    how,
  };
}
