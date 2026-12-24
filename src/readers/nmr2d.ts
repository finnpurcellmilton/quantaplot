import { developDosy, firstRow, type Dosy } from "../core/dosy";
import { frequencyOf } from "../core/nmr";
import { developPlane, skyline, startPlane, type Mode, type Plane, type PlaneFid, type Sheet, type Sort } from "../core/plane";
import { solventNamed } from "../core/shifts";
import { ReadError, type Recorded, type Spectrum } from "../core/types";
import { delayOf, jeolDelay, jeolFile, jeolFrequency, jeolRecorded, listIn, nucleusIn, numberIn, placeName, procpar, seconds, settingsOf, softwareIn, STOCK, VARIAN_NUCLEUS, type Read } from "./nmrparts";
import { decode } from "./text";

/* NMR spectra with two dimensions, and series of spectra for diffusion, as the spectrometers of the makers leave them. */

/** The experiment that a pulse program is for, by the names that the makers give them. */
export function sortOf(pulses: string): Sort {
  const p = pulses.toLowerCase();
  // Bruker writes a transfer along the chain as "di" (DIPSI) or "ml" (MLEV)
  const known: [RegExp, Sort][] = [[/h2bc/, "H2BC"], [/hmbc|ciglr/, "HMBC"], [/hsqc[-_]?(di|[a-z]*ml|.*(tocsy|toxy|mlev|dipsi|hohaha))/, "HSQC-TOCSY"], [/hmqc[-_]?(di|[a-z]*ml|.*(tocsy|toxy|mlev|dipsi|hohaha))/, "HMQC-TOCSY"], [/hsqc/, "HSQC"], [/hmqc/, "HMQC"], [/noesy/, "NOESY"], [/roesy/, "ROESY"], [/tocsy|mlev|dipsi|hohaha/, "TOCSY"], [/cosy|dqf|dqcosy/, "COSY"]];
  return known.find(([r]) => r.test(p))?.[1] ?? "2D";
}

/** Pulse programs of HSQC in which CH2 groups come out with the other sign. */
const EDITED = /hsqc[a-z]*(ed|me|dept)|hsqc-me|hsqcad/i;
/** A transfer along the chain gives peaks of its own signs, so there they say nothing about CH2 groups. */
export const editedBy = (pulses: string, nuclei: [string, string], said = false): boolean => nuclei[0] !== nuclei[1] && sortOf(pulses) !== "HSQC-TOCSY" && (said || EDITED.test(pulses));

/** Series in which each row is a spectrum of its own, and other experiments whose vertical axis isn't one of shifts. */
export function notPlane(pulses: string): string | undefined {
  const p = pulses.toLowerCase();
  if (/jres|j[-_]res|2dj/.test(p)) return "This is a J-resolved spectrum. Its vertical axis has couplings in Hz and not shifts, which can\u2019t be shown yet.";
  if (/^std/.test(p)) return "This is a saturation transfer experiment (STD), a series of spectra that can\u2019t be opened yet.";
  if (/cest/.test(p)) return "This is a series of spectra with saturation at different places (CEST), which can\u2019t be opened yet.";
  if (sortOf(pulses) === "2D" && /^zg|kinetic|^kin|pseudo/.test(p)) return "This is a series of simple spectra, one after the other, as for the course of a reaction. It can\u2019t be opened as a map. Save the spectra one by one, and open those.";
  return undefined;
}

/** What to say of an experiment with two axes of the same nucleus that this program doesn't know. */
export const strange = (pulses: string, mode: Mode, nuclei: [string, string]): string[] => (sortOf(pulses) === "2D" && mode === "size" && nuclei[0] === nuclei[1] ? [`The pulse program${pulses ? ` ${pulses}` : ""} isn\u2019t one that this program knows. If it records a series of spectra, the vertical axis means nothing.`] : []);

/** A spectrum with its projection, which stands for it where only one line can be shown. */
export function planeOf(p: Omit<Plane, "how">, name: string, source: string, recorded: Recorded, warnings: string[] = []): Spectrum {
  const plane: Plane = { ...p, how: startPlane(p) };
  for (const k of ["solvent", "edited", "fid", "made"] as const) if (!plane[k]) delete plane[k];
  const { x, y } = skyline(developPlane(plane).sheet, "x");
  return { name, source, kind: "nmr", x, y, xUnit: "ppm", yUnit: "", plane, recorded, warnings };
}

/** The same for diffusion, with the spectrum at the weakest gradient. */
export function dosyOf(d: Omit<Dosy, "how">, name: string, source: string, recorded: Recorded, warnings: string[] = []): Spectrum {
  const dosy: Dosy = { ...d, how: { broaden: d.nucleus === "1H" ? 1 : 3, flat: true, moved: 0 } };
  for (const k of ["solvent", "temperature", "guessed", "lean"] as const) if (!dosy[k]) delete dosy[k];
  const rows = developDosy(dosy);
  return { name, source, kind: "nmr", x: rows.x, y: firstRow(dosy, rows), xUnit: "ppm", yUnit: "", dosy, recorded, warnings };
}

/** How often a finished spectrum was filled up with zeros across and up, when nothing says so. */
export const FILLED: [number, number] = [2, 4];

/** A map with at most this many columns and rows. Of those that fall together, the value furthest from zero is kept. */
const FINEST = 2048;
export function reduced(s: Sheet): Sheet {
  const [p, q] = [Math.ceil(s.nx / FINEST), Math.ceil(s.ny / FINEST)];
  if (p === 1 && q === 1) return s;
  const [nx, ny] = [Math.floor(s.nx / p), Math.floor(s.ny / q)];
  const z = new Float32Array(nx * ny);
  for (let j = 0; j < ny * q; j++) for (let i = 0; i < nx * p; i++) {
    const v = s.z[j * s.nx + i];
    const at = Math.floor(j / q) * nx + Math.floor(i / p);
    if (Math.abs(v) > Math.abs(z[at])) z[at] = v;
  }
  const ends = ([a, b]: [number, number], n: number, by: number, m: number): [number, number] => {
    const step = (b - a) / (n - 1);
    return [a + (step * (by - 1)) / 2, a + step * (m * by - (by + 1) / 2)];
  };
  return { z, nx, ny, x: ends(s.x, s.nx, p, nx), y: ends(s.y, s.ny, q, ny), ...(s.grain && { grain: [s.grain[0] / p, s.grain[1] / q] }) };
}

/* ---------- Bruker ---------- */

export const MODES: Record<number, Mode> = { 1: "size", 2: "size", 3: "tppi", 4: "states", 5: "states-tppi", 6: "echo" };
/** The same in the settings of the processing, which older versions only have. */
const OLDER: Record<number, Mode> = { 0: "size", 1: "size", 2: "tppi", 3: "states", 4: "states-tppi", 5: "echo" };

const NUCLEUS = /^\d+[A-Z][a-z]?$/;

/** The gradient of a usual probe at its full strength, in G/cm. */
const USUAL_GRADIENT = 53.5;

export async function brukerPlane(path: string, read: Read, has: (name: string) => boolean, processed: string): Promise<Spectrum> {
  const textOf = async (name: string) => {
    const b = has(name) ? await read(name) : null;
    return b ? decode(b) : "";
  };
  const either = async (one: string, other: string) => (await textOf(one)) || textOf(other);
  const at = processed && `${processed}/`;
  const [a, a2, p, p2] = (await Promise.all([either("acqus", "acqu"), either("acqu2s", "acqu2"), either(`${at}procs`, `${at}proc`), either(`${at}proc2s`, `${at}proc2`)])).map(settingsOf);
  if (has("acqu3s") || (numberIn(p, "PPARMOD") ?? 1) > 1) throw new ReadError("This spectrum has more than two dimensions, which can't be opened.");
  const pulses = a.get("PULPROG") ?? "";
  const nucleus = [a.get("NUC1"), a.get("NUCLEUS"), p.get("AXNUC")].find((n) => n && NUCLEUS.test(n));
  const base = numberIn(a, "BF1") ?? numberIn(a, "SFO1");
  if (!nucleus || !base) throw new ReadError("The settings of this spectrum are missing. Open the whole folder of the experiment, with its files acqus and acqu2s.");
  const near = (v: number | undefined, to: number) => (v !== undefined && Math.abs(v / to - 1) < 1e-3 ? v : undefined);
  // the frequency that stands for 0 ppm. Settings of the processing are those of an older spectrum where nothing was processed yet
  const finished = has(`${at}2rr`);
  const zero = (finished ? near(numberIn(p, "SF"), base) : undefined) ?? base;

  const software = finished ? softwareIn(await textOf(`${at}procs`)) : undefined;
  const title = (await textOf(`${at}title`)).split(/\r?\n/).map((l) => l.trim()).find((l) => l && !STOCK.test(l));
  const model = a.get("INSTRUM");
  const waits = listIn(a, "D")[1];
  const temperature = numberIn(a, "TE");
  const recorded: Recorded = {
    instrument: `Bruker ${model && !/^(spect|spectrometer|nmr)\d*$/i.test(model) ? model.toUpperCase() : "[model]"}`,
    ...(numberIn(a, "NS") && { scans: numberIn(a, "NS") }),
    ...(pulses && { pulses }),
    ...(waits > 0 && { wait: seconds(waits) }),
    ...(temperature && temperature > 100 && { temperature: `${temperature.toFixed(0)} K` }),
    ...(software && { software }),
  };
  const solvent = solventNamed(a.get("SOLVENT"));
  const name = title ?? placeName(path);

  const refused = notPlane(pulses);
  if (refused) throw new ReadError(refused);
  const list = await textOf("difflist");
  // the list can be left over in the folder of a COSY spectrum that was copied from one for diffusion
  const diffuses = /dosy|diff|ste(bp)?g[ps]|led(bp)?g[ps]|oneshot/i.test(pulses) || (list !== "" && sortOf(pulses) === "2D");
  const relaxes = !diffuses && (has("vdlist") || has("vclist") || /t1ir|t2|cpmg|satrec|invrec/i.test(pulses)) && !/noesy|roesy|cosy|tocsy|hsqc|hmqc|hmbc/i.test(pulses);
  if (relaxes) throw new ReadError("This is a series of spectra for relaxation times (T1 or T2), which can't be opened yet.");

  const raw = has("ser") ? await read("ser") : null;
  const width = numberIn(a, "SW_h");
  const way = numberIn(a, "AQ_mod") ?? 3;
  let rows: { re: Float32Array; im: Float32Array; points: number; count: number } | undefined;
  if (raw && width && (way === 1 || way === 3)) rows = brukerRows(raw, numberIn(a, "TD") ?? 0, numberIn(a2, "TD") ?? Infinity, numberIn(a, "BYTORDA") !== 1, numberIn(a, "DTYPA") === 2);
  const warnings: string[] = [];
  const planned = numberIn(a2, "TD") ?? 0;
  const centre = ((numberIn(a, "SFO1") ?? zero) - zero) * (1e6 / zero);

  let ramp = "";
  if (diffuses) {
    if (!rows || !width) throw new ReadError("This diffusion experiment has no recorded signals (the file ser) in its folder.");
    ramp = await textOf("difframp");
    return brukerDosy();
  }

  function brukerDosy(): Spectrum {
    const { re, im, points, count } = rows!;
    // older versions have a setting of its own for each of the shapes
    const names = (a.get("GPNAM") ?? "").match(/<[^>]*>/g) ?? [];
    const which = /oneshot/i.test(pulses) ? 1 : 6;
    const sine = /sine/i.test(names[which] ?? a.get(`GPNAM${which}`) ?? "");
    let gradients = list.trim().split(/\s+/).map(Number).filter((v) => Number.isFinite(v)).map((v) => v / 100);
    let guessed: Dosy["guessed"];
    const total = Math.max(count, planned);
    if (gradients.length < 2) {
      const full = (USUAL_GRADIENT * (sine ? 2 / Math.PI : 0.9)) / 100;
      const steps = rampIn(ramp);
      if (steps.length >= count) {
        guessed = "strength";
        gradients = steps.map((v) => v * full);
        warnings.push("The folder says in which steps the gradients rose, but not how strong the probe makes them, so a usual strength was taken. Calibrate it under \u201cFrom signals to the map\u201d, or the diffusion coefficients will be wrong.");
      } else {
        // without any list, the gradients are taken to rise evenly over the usual range of a usual probe
        guessed = "steps";
        gradients = Array.from({ length: total }, (_, i) => full * (0.05 + (0.9 * i) / Math.max(1, total - 1)));
        warnings.push("The folder has no list of gradients (difflist), so usual ones were taken. Type in the right ones under \u201cFrom signals to the map\u201d, or the diffusion coefficients will be wrong.");
      }
    }
    const long = Math.min(count, gradients.length);
    if (long < 3) throw new ReadError(`This diffusion experiment has only ${long} spectr${long === 1 ? "um" : "a"} in it, and a fit needs three or more.`);
    if (count < planned) warnings.push(`The experiment was stopped after ${count} of ${planned} gradient strengths. The last one can have fewer scans than the others, which makes its signals too weak.`);
    const [P, D] = [listIn(a, "P"), listIn(a, "D")];
    const oneshot = /oneshot/i.test(pulses);
    const bipolar = oneshot || /bp|bipolar/i.test(pulses);
    const lean = oneshot ? (listIn(a, "CNST")[14] ?? 0) : 0;
    // the length of the pulses and the time between them are left at 0 where a program of one's own has others for them
    const [pulse, wait] = [(P[30] * (bipolar ? 2 : 1)) / 1e6, D[20]];
    const unknown = [!(pulse > 0) && "pulse", !(wait > 0) && "wait"].filter(Boolean) as ("pulse" | "wait")[];
    if (unknown.length) warnings.push(`The folder doesn\u2019t say ${unknown.map((k) => (k === "pulse" ? "how long the gradient pulses are (P30)" : "how long the molecules had to move (D20)")).join(" and ")}, so ${unknown.length > 1 ? "usual values were" : "a usual value was"} taken. Type in what is right under \u201cFrom signals to the map\u201d.`);
    if (/^d|dste|cc/i.test(pulses) && /dste|dled|3s$/i.test(pulses)) warnings.push("This experiment moves the molecules twice to make up for currents in the tube. The small correction for the length of its pulses is that of the simple experiment.");
    return dosyOf({ nucleus: nucleus!, mhz: zero, solvent, temperature: temperature && temperature > 100 ? temperature : undefined, fid: { re: re.slice(0, long * points), im: im.slice(0, long * points), points, width: width!, centre, delay: delayOf(a) }, gradients: gradients.slice(0, long), guessed, pulse: pulse > 0 ? pulse : 2e-3, wait: wait > 0 ? wait : 0.1, ...(unknown.length && { unknown }), gap: bipolar ? (D[16] || 0) + (2 * (P[1] || 0)) / 1e6 : 0, way: bipolar ? "bipolar" : "single", shape: sine ? "sine" : "rectangle", ...(lean > 0 && lean < 1 && { lean }) }, name, path, recorded, warnings);
  }

  const second = [a2.get("NUC1"), a2.get("NUCLEUS"), p2.get("AXNUC")].find((n) => n && NUCLEUS.test(n)) ?? nucleus;
  const base2 = numberIn(a2, "BF1") ?? numberIn(a2, "SFO1") ?? frequencyOf(second, base / (frequencyOf(nucleus, 1) || 1));
  const zero2 = (finished ? near(numberIn(p2, "SF"), base2) : undefined) ?? (second === nucleus ? zero : base2);
  // the width in Hz can be left over from an older setting, and the one in ppm is right
  const observed2 = numberIn(a2, "SFO1") ?? base2;
  const width2 = (numberIn(a2, "SW") ?? 0) * observed2 || numberIn(a2, "SW_h");
  const mode = MODES[numberIn(a2, "FnMODE") ?? 0] ?? OLDER[numberIn(p2, "MC2") ?? 0];
  // only some of the waits were recorded, and this program can't fill in the others
  const all = numberIn(a2, "NusTD") ?? 0;
  const sparse = numberIn(a, "FnTYPE") === 2 || (has("nuslist") && all > planned);
  if (planned > 1) recorded.increments = planned;
  if (sparse && all > planned) recorded.sampled = Math.round((100 * planned) / all);
  const nuclei: [string, string] = [nucleus, second];
  let fid: PlaneFid | undefined;
  if (rows && width && width2 && !sparse && rows.count > 7) fid = { re: rows.re, im: rows.im, points: rows.points, mode, width: [width, width2], centre: [centre, (observed2 - zero2) * (1e6 / zero2)], delay: delayOf(a) };

  const real = has(`${at}2rr`) ? await read(`${at}2rr`) : null;
  const long = [numberIn(a, "TD") ?? 0, (sparse && all > planned ? all : planned) / (mode === "size" ? 1 : 2)];
  const sheet = real ? submatrices(real, p, p2, zero, zero2) : undefined;
  // what was recorded, against what it was filled up to
  const made = sheet && reduced({ ...sheet, grain: [sheet.nx / (long[0] >> 1), sheet.ny / long[1]].map((v, k) => (v > 0 && Number.isFinite(v) ? Math.max(1, v) : FILLED[k])) as [number, number] });
  if (!fid && !made) throw new ReadError(sparse ? "This spectrum was recorded with only a part of the waits (non-uniform sampling), and the folder has no finished spectrum (2rr). Process it in TopSpin first." : rows && rows.count < 8 ? "This experiment was stopped before there was enough for a map." : "This folder has neither the signals (ser) nor the spectrum (2rr) of a two-dimensional experiment.");
  if (rows && !sparse && rows.count < planned) {
    warnings.push(`The experiment was stopped after ${rows.count} of ${planned} increments.`);
    recorded.increments = rows.count;
  }
  return planeOf({ sort: sortOf(pulses), nuclei, mhz: [zero, zero2], solvent, edited: editedBy(pulses, nuclei), fid, made }, name, path, recorded, [...warnings, ...strange(pulses, mode, nuclei)]);
}

/** The steps in which TopSpin raises the gradients, as shares of the full strength. */
const rampIn = (file: string): number[] => (/##XYDATA=[^\n]*\n([^#]*)/.exec(file)?.[1] ?? "").trim().split(/\s+/).map(Number).filter((v) => Number.isFinite(v) && v > 0 && v <= 1);

/** The signals of a file `ser`, each of which begins at a multiple of 1024 bytes. */
function brukerRows(b: Uint8Array, both: number, most: number, little: boolean, float: boolean): { re: Float32Array; im: Float32Array; points: number; count: number } | undefined {
  const size = float ? 8 : 4;
  const long = Math.ceil((both * size) / 1024) * 1024;
  const count = long ? Math.min(most, Math.floor(b.length / long)) : 0;
  const points = both >> 1;
  if (points < 16 || count < 2) return undefined;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const value = (at: number) => (float ? v.getFloat64(at, little) : v.getInt32(at, little));
  const [re, im] = [new Float32Array(count * points), new Float32Array(count * points)];
  // an experiment that was stopped leaves empty rows at its end
  let last = 0;
  for (let r = 0; r < count; r++) for (let i = 0; i < points; i++) {
    const at = r * long + 2 * i * size;
    re[r * points + i] = value(at);
    im[r * points + i] = value(at + size);
    if (re[r * points + i] || im[r * points + i]) last = r + 1;
  }
  return { re: re.slice(0, last * points), im: im.slice(0, last * points), points, count: last };
}

/** A finished spectrum, which TopSpin writes in tiles. Its first point has the highest shifts. */
function submatrices(b: Uint8Array, p: Map<string, string>, p2: Map<string, string>, zero: number, zero2: number): Sheet | undefined {
  const [nx, ny] = [numberIn(p, "SI") ?? 0, numberIn(p2, "SI") ?? 0];
  const [little, float] = [numberIn(p, "BYTORDP") !== 1, numberIn(p, "DTYPP") === 2];
  const size = float ? 8 : 4;
  if (nx < 16 || ny < 16 || nx * ny * size > b.length) return undefined;
  const [tx, ty] = [numberIn(p, "XDIM") || nx, numberIn(p2, "XDIM") || ny];
  const [first, wide, first2, wide2] = [numberIn(p, "OFFSET"), numberIn(p, "SW_p"), numberIn(p2, "OFFSET"), numberIn(p2, "SW_p")];
  if (first === undefined || !wide || first2 === undefined || !wide2) return undefined;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const up = 2 ** (numberIn(p, "NC_proc") ?? 0);
  const z = new Float32Array(nx * ny);
  let k = 0;
  for (let y = 0; y < ny; y += ty) for (let x = 0; x < nx; x += tx) for (let j = y; j < y + ty; j++) for (let i = x; i < x + tx; i++, k++) {
    if (i < nx && j < ny && (k + 1) * size <= b.length) z[(ny - 1 - j) * nx + nx - 1 - i] = (float ? v.getFloat64(k * 8, little) : v.getInt32(k * 4, little)) * up;
  }
  return { z, nx, ny, x: [first - (wide / zero) * ((nx - 1) / nx), first], y: [first2 - (wide2 / zero2) * ((ny - 1) / ny), first2] };
}

/* ---------- Varian and Agilent ---------- */

export async function varianPlane(path: string, read: Read): Promise<Spectrum> {
  const [settings, b] = [await read("procpar"), await read("fid")];
  if (!settings || !b || b.length < 60) throw new ReadError("A Varian or Agilent folder needs both its files, fid and procpar. Open the whole folder.");
  const s = procpar(decode(settings));
  const num = (key: string) => {
    const v = Number(s.get(key)?.[0]);
    return s.has(key) && Number.isFinite(v) ? v : undefined;
  };
  const text = (key: string) => s.get(key)?.[0]?.trim() ?? "";
  if ((num("ni2") ?? 0) > 1) throw new ReadError("This spectrum has more than two dimensions, which can't be opened.");
  if (/sparse|nus/i.test(text("sampling")) || /^y/i.test(text("CSpattern"))) throw new ReadError("This spectrum was recorded with only a part of the waits (sparse sampling), which can't be opened.");
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const [blocks, traces, np, , , blockBytes] = [0, 4, 8, 12, 16, 20].map((o) => v.getInt32(o));
  const status = v.getInt16(26);
  const [float, long] = [(status & 8) !== 0, (status & 4) !== 0];
  const size = float || long ? 4 : 2;
  const heads = 28 * Math.max(1, v.getInt32(28));
  const points = np >> 1;
  const ni = num("ni") ?? 0;
  const count = blocks * traces;
  const rows = Math.min(count, Math.floor((b.length - 32) / blockBytes) * traces);
  const [width, width1, mhz, observed] = [num("sw"), num("sw1"), num("reffrq") || num("sfrq"), num("sfrq")];
  const nucleus = VARIAN_NUCLEUS(text("tn"));
  if (!width || !width1 || !mhz || !observed || !nucleus || points < 16 || rows < 8) throw new ReadError("The settings of this spectrum (procpar) can't be read.");
  const homo = /^s/i.test(text("refsource1")) || (!s.has("refsource1") && /homo/i.test(text("apptype")));
  const second = homo ? nucleus : (VARIAN_NUCLEUS(text(/^dfrq2/.test(text("refsource1")) ? "dn2" : "dn")) ?? nucleus);
  const mhz1 = num("reffrq1") || (homo ? mhz : num("dfrq")) || mhz;
  // the signals for one wait are one after the other, or all waits come first and then once more for the second kind
  const pair = count >= 2 * ni && (s.get("phase")?.length ?? 1) >= 2;
  const value = (r: number, i: number) => {
    const at = 32 + Math.floor(r / traces) * blockBytes + heads + ((r % traces) * np + i) * size;
    return float ? v.getFloat32(at) : long ? v.getInt32(at) : v.getInt16(at);
  };
  const waits = pair ? Math.min(ni, rows >> 1) : Math.min(ni, rows);
  const total = pair ? 2 * waits : waits;
  const [re, im] = [new Float32Array(total * points), new Float32Array(total * points)];
  // how the two signals are put together, as numbers for the real and imaginary parts of both
  const given = text("f1coef").split(/\s+/).map(Number);
  const c = pair ? (given.length === 8 && given.every(Number.isFinite) ? given : [1, 0, 0, 0, 0, 0, 1, 0]) : [1, 0, 0, 1];
  for (let t = 0; t < waits; t++) {
    const own = pair ? [2 * t, 2 * t + 1] : [t];
    for (let i = 0; i < points; i++) {
      const at = own.map((r) => [value(r, 2 * i), value(r, 2 * i + 1)]);
      if (!pair) {
        // the second channel has the other sign than Bruker's
        re[t * points + i] = at[0][0];
        im[t * points + i] = -at[0][1];
        continue;
      }
      for (const half of [0, 1]) {
        const k = 4 * half;
        const real = c[k] * at[0][0] + c[k + 1] * at[0][1] + c[k + 2] * at[1][0] + c[k + 3] * at[1][1];
        const other = c[k] * at[0][1] - c[k + 1] * at[0][0] + c[k + 2] * at[1][1] - c[k + 3] * at[1][0];
        re[(2 * t + half) * points + i] = real;
        im[(2 * t + half) * points + i] = -other;
      }
    }
  }
  const [line, shift, line1, shift1] = [num("rfl"), num("rfp"), num("rfl1"), num("rfp1")];
  const pulses = text("seqfil");
  const refused = notPlane(pulses);
  if (refused) throw new ReadError(refused);
  const temperature = num("temp");
  const recorded: Recorded = { instrument: "Varian [model]", ...((num("ct") || num("nt")) && { scans: num("ct") || num("nt") }), ...(pulses && { pulses }), ...(num("d1") && { wait: seconds(num("d1")!) }), ...(temperature !== undefined && temperature > -150 && temperature < 200 && { temperature: `${(temperature + 273.15).toFixed(0)} K` }) };
  const known = line !== undefined && line1 !== undefined;
  const centre: [number, number] = known ? [(width / 2 - line + (shift ?? 0)) / mhz, (width1 / 2 - line1 + (shift1 ?? 0)) / mhz1] : [5, homo ? 5 : 100];
  const fid: PlaneFid = { re, im, points, mode: pair ? "states" : "size", width: [width, width1], centre, delay: 0 };
  const nuclei: [string, string] = [nucleus, second];
  const label = text("samplename") || text("comment");
  return planeOf({ sort: sortOf(pulses), nuclei, mhz: [mhz, mhz1], solvent: solventNamed(text("solvent")), edited: editedBy(pulses, nuclei) && num("mult") !== 0, fid }, label || placeName(path), path, recorded, [...(known ? [] : ["The folder doesn\u2019t say where 0 ppm is. Put a known peak in its place under \u201cFrom signals to the map\u201d."]), ...strange(pulses, fid.mode, nuclei)]);
}

/* ---------- JEOL ---------- */

/** Numbers come in tiles of this many columns and rows. */
const TILE = 32;

export function readJeolPlane(b: Uint8Array, file: string): Spectrum {
  const f = jeolFile(b);
  const { v, little, size, start, num, text, title } = f;
  const [nx, ny] = [v.getUint32(176), v.getUint32(180)];
  const kinds = [b[24], b[25]];
  // each axis with both of its channels doubles the parts, and one kind has them for both axes at once
  const parts = kinds.includes(4) ? 2 : 2 ** kinds.filter((k) => k === 3).length;
  if ((b[14] & 63) !== 2 || !nx || !ny || nx * ny > 2 ** 27 || start + parts * nx * ny * size > b.length || nx % TILE || ny % TILE) throw new ReadError("This JEOL file is damaged, or its layout is not known.");
  const part = (k: number): Float32Array => {
    const out = new Float32Array(nx * ny);
    let at = start + k * nx * ny * size;
    for (let y = 0; y < ny; y += TILE) for (let x = 0; x < nx; x += TILE) for (let j = y; j < y + TILE; j++) for (let i = x; i < x + TILE; i++, at += size) out[j * nx + i] = size === 8 ? v.getFloat64(at, little) : v.getFloat32(at, little);
    return out;
  };
  const nuclei: [string, string] = [nucleusIn(text("x_domain")) ?? "1H", nucleusIn(text("y_domain")) ?? "1H"];
  const mhz: [number, number] = [jeolFrequency(f, "x"), jeolFrequency(f, "y")];
  const pulses = text("experiment") ?? "";
  const refused = notPlane(pulses);
  if (refused) throw new ReadError(refused);
  const about = { sort: sortOf(pulses), nuclei, mhz, solvent: solventNamed(text("solvent")), edited: editedBy(pulses, nuclei, /^true$/i.test(text("multiplicity_edit") ?? "")) };
  const name = title && !STOCK.test(title) ? title : file.replace(/\.jdf$/i, "");
  const units = [b[33], b[35]];
  const ends = [0, 1].map((k): [number, number] => [v.getFloat64(272 + 8 * k), v.getFloat64(336 + 8 * k)]);
  const isShift = (u: number) => u === 26 || u === 13;
  if (units.every(isShift)) {
    const z = part(0);
    const range = ends.map((e, k) => (units[k] === 13 ? e.map((q) => q / mhz[k]) : e));
    const [flipX, flipY] = range.map(([a, c]) => a > c);
    const turned = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) turned[(flipY ? ny - 1 - j : j) * nx + (flipX ? nx - 1 - i : i)] = z[j * nx + i];
    const up = (r: number[]): [number, number] => [Math.min(...r), Math.max(...r)];
    return planeOf({ ...about, made: reduced({ z: turned, nx, ny, x: up(range[0]), y: up(range[1]), grain: FILLED }) }, name, file, jeolRecorded(f));
  }
  if (units.some(isShift)) throw new ReadError("This JEOL file was processed along only one of its two axes. Save the signals or the finished spectrum.");
  const [width, width1] = [num("x_sweep") ?? 0, num("y_sweep") ?? 0];
  if (!(width > 0) || !(width1 > 0) || !(mhz[0] > 0) || !(mhz[1] > 0) || parts < 2) throw new ReadError("This JEOL file holds something else than a simple two-dimensional spectrum.");
  const all = Array.from({ length: parts }, (_, k) => part(k));
  const last = v.getUint32(240) > 0 && v.getUint32(240) < nx ? v.getUint32(240) + 1 : nx;
  const rows = v.getUint32(244) > 0 && v.getUint32(244) < ny ? v.getUint32(244) + 1 : ny;
  const pairs = parts === 4;
  const [re, im] = [new Float32Array(rows * last * (pairs ? 2 : 1)), new Float32Array(rows * last * (pairs ? 2 : 1))];
  for (let j = 0; j < rows; j++) for (let i = 0; i < last; i++) {
    const from = j * nx + i;
    // the signals of these spectrometers turn the other way round, along both axes
    if (!pairs) [re[j * last + i], im[j * last + i]] = [all[0][from], -all[1][from]];
    else {
      [re[2 * j * last + i], im[2 * j * last + i]] = [all[0][from], -all[1][from]];
      [re[(2 * j + 1) * last + i], im[(2 * j + 1) * last + i]] = [-all[2][from], all[3][from]];
    }
  }
  const fid: PlaneFid = { re, im, points: last, mode: pairs ? "states" : "size", width: [width, width1], centre: [num("x_offset") ?? 0, num("y_offset") ?? 0], delay: jeolDelay(text("orders"), text("factors"), width, num("x_acq_time"), nx) };
  return planeOf({ ...about, fid }, name, file, jeolRecorded(f), strange(pulses, fid.mode, nuclei));
}
