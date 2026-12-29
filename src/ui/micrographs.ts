import type { Sheet } from "../core/csv";
import { patternLook, pickRing, pickSpot, placeOf, radial, reachOf, recorded, searchRings, searchSpots, spotFrom, squareOf, transformed, type Field } from "../core/diffraction";
import { LARGEST, type Spot } from "../core/fft";
import type { FigureLabel, FigureOptions, Series } from "../core/figure";
import { list as listed } from "../core/labels";
import { identify, identifyRings, planeText, ringsOf, solve, spacing, type Centring, type Crystal, type Index, type Solution } from "../core/lattice";
import { autoLook, barLength, brightness, cropFor, develop, heightLook, isHeight, lengthText, toNm, type Look, type Micrograph, type Rect } from "../core/micrograph";
import { aboutPictures, asMeasured, closed, heightsIn, isDark, isProbe, latticeReport, nameRings, periodReport, pictureCaption, pictureFrom, probed, ringReport, sampleOf, SIZE_NAME, sizeReport, sizesOn, valueLabel, type Picture, type RingFound, type SizeOf, measured } from "../core/microscopy";
import { hasOldColours, slot } from "../core/palette";
import { valueAt } from "../core/process";
import { holds, measure, particleAt, type Left, type Particle } from "../core/particles";
import { KEY_PAD, keyRoom, plateFrame, renderPlate, type Bar, type Corner, type Key, type Mark, type Plate, type PlateGeometry } from "../core/plate";
import { lineProfile, periodOf } from "../core/profile";
import { bell, columnWidth, histogram, plusMinus, summary, type Bell } from "../core/sizes";
import type { Report, Sentence, Written } from "../core/working";
import { crystalNamed, crystals } from "./book";
import { choice, el, field, nameBox, nameTables, rich, segment, segments, shownName, table } from "./dom";
import { adviceFor, adviceText, areaOf, channelOf, colourForm, heightsView, levelAs, levelForm, levelTold, lineAnswer, lineView, markFlat, roughnessSheet, thinkAbout, valuesSheet } from "./heights";
import { taken, type View } from "./panel";
import { sayNew } from "./aloud";
import { reportBlock, spoken } from "./report";
import { createSearcher } from "./searching";

type Tool = "level" | "area" | "particles" | "distances" | "profile" | "lattice" | "scale";
const TOOLS: [Tool, string, string][] = [
  ["level", "Level", "Takes off a tilted or bent ground"],
  ["area", "Roughness", "Of all of it, or of a part (Sa, Sq)"],
  ["particles", "Particles", "Sizes, their mean and a histogram"],
  ["distances", "Distances", "By hand, from point to point"],
  ["profile", "Line profile", "Brightness or height along a line"],
  ["lattice", "Lattice", "Spacings and planes, by fringes or spots"],
  ["scale", "Scale", "How long a pixel is"],
];
/** What the figure shows: the picture, its Fourier transform, or a plot of what was measured. */
type Shows = "picture" | "pattern" | "sizes" | "profile" | "radial" | "heights";
const SHOWS: Record<Shows, string> = { picture: "Picture", pattern: "Fourier transform", sizes: "Histogram", profile: "Profile", radial: "Mean around the middle", heights: "Distribution" };

const inText = (s: string) => (s.startsWith("Fourier") ? s : s.toLowerCase());

/** What a measurement was made with, besides what is kept with the picture. */
const settings = () => ({
  of: "size" as SizeOf,
  curve: "none" as Bell,
  /** Take the particles of every picture together. */
  pooled: false,
  /** Lattice: single spots or whole rings. */
  rings: false,
  /** The name of a known crystal, "own" for a cell that was typed in, or nothing. */
  crystal: "",
  cell: "",
  centring: "P" as string,
  called: "",
});
type Settings = ReturnType<typeof settings>;

/** Everything that belongs to one panel of the figure. */
const blank = () => ({
  id: undefined as number | undefined,
  tool: null as Tool | null,
  shows: "picture" as Shows,
  /** The part of each picture that was asked for, in its pixels, and that of its transform in 1/nm. */
  parts: {} as Record<string, Rect>,
  bar: { on: true, length: "", at: "br" as string, text: true, color: "auto" as string },
  outlines: true,
  lengths: true,
  /** The line of the profile on the figure. */
  line: true,
  /** Names of spots and rings on the figure. */
  named: true,
  /** The bar that says which colour stands for which height. */
  key: true,
  inset: false,
  insetAt: "tr" as string,
  /** Mark the part in view where another panel shows more of the same picture. */
  placed: true,
  width: "",
  /** The colour of the columns, once somebody chose one. */
  tint: "",
  wide: "15",
  set: settings(),
});
export type MicrographState = ReturnType<typeof blank>;

/** A measurement that the methods text describes: it is made again from this and the picture. */
interface Kept {
  tool: Tool;
  id: number;
  set: Settings;
}

export interface MicrographHost {
  paper: HTMLElement;
  /** Draw the figure again. */
  redraw(): void;
  /** Build the page again, after something else than the figure changed. */
  update(changed?: boolean): void;
  /** An answer changed without the figure changing. */
  measured(): void;
  /** Put pictures on screen in place of traces. */
  front(): void;
  /** Another plot takes the place of this one, so a range on its axis has no meaning. */
  switched(): void;
  /** The settings of the other panels that show a picture. */
  others(): MicrographState[];
  /** The colours that the traces of the figure have. */
  colours(): string[];
  /** Make a panel beside this one, and let `fill` say what it shows. */
  beside(fill: () => void): void;
  problem(text: string): void;
  offer(text: string, label: string, undo: () => void): void;
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const sig = (v: number, n = 3) => String(Number(v.toPrecision(n)));
const positive = (v: string): number | undefined => (Number(v) > 0 ? Number(v) : undefined);
const outOf = (r: Rect, q: { x: number; y: number }) => q.x < r.x || q.y < r.y || q.x > r.x + r.width || q.y > r.y + r.height;
/** The edge of a part cuts through it, or touches it. The edge of the picture itself can't: what is measured there is whole. */
const crosses = (r: Rect, q: Particle, p: Picture) => {
  const room = 0.03 * q.size;
  const [left, top] = [r.x > 0 ? r.x + room : -Infinity, r.y > 0 ? r.y + room : -Infinity];
  const [right, bottom] = [r.x + r.width < p.width ? r.x + r.width - room : Infinity, r.y + r.height < p.height ? r.y + r.height - room : Infinity];
  return q.outline.some((v, i) => (i % 2 ? v < top || v > bottom : v < left || v > right));
};
/** The points of a circle, x and y one after the other. */
const around = (x: number, y: number, r: number): number[] => Array.from({ length: 72 }, (_, i) => (i % 2 ? y + r * Math.sin((Math.PI * (i - 1)) / 36) : x + r * Math.cos((Math.PI * i) / 36)));
/** What a search saw and didn't count, where nobody has added it since. */
const leftOn = (p: Picture): Left[] => (p.found?.left ?? []).filter((l) => l.size && !p.particles.some((q) => Math.hypot(q.x - l.x, q.y - l.y) < 0.6 * q.long && holds(q, l.x, l.y)));

export function createMicrographs(list: HTMLElement, root: HTMLElement, styling: HTMLElement, canvas: HTMLCanvasElement, sketch: HTMLElement, tip: HTMLElement, host: MicrographHost) {
  let pictures: Picture[] = [];
  let nextId = 1;
  let st = blank();
  const kept = new Map<string, Kept>();
  /** Scales as the files gave them, to go back to. */
  const original = new Map<number, Pick<Picture, "pixel" | "unit" | "scaleFrom">>();
  /** Pictures whose particles were changed by hand since they were found. */
  const touched = new Set<number>();
  /** Where the picture is on the page. Null while something else is there. */
  let geometry: PlateGeometry | null = null;
  let drawnWith: Pick<FigureOptions, "widthCm" | "heightCm" | "fontPt" | "linePt" | "letter"> | null = null;
  /** The next click sets the middle of a diffraction pattern. */
  let centring = false;
  /** The line along the printed scale bar. */
  let ruler: { id: number; a: [number, number]; b: [number, number] } | null = null;
  let barTyped = "";
  let barUnit = "nm";
  /** What to say while particles are looked for. The page can be used meanwhile. */
  let working = "";
  /** Counts the searches, so that one that was overtaken by another leaves things alone. */
  let turn = 0;
  const searcher = createSearcher();
  const quit = () => {
    turn++;
    working = "";
    searcher.stop();
  };

  const current = (): Picture | undefined => pictures.find((p) => p.id === st.id) ?? pictures[0];
  const isPattern = (p: Picture) => p.unit === "1/nm";
  const measures = (p: Picture) => p.zUnit !== undefined;
  /** Tools that make sense on a picture. */
  const suits = (p: Picture, t: Tool) => (t === "level" || t === "area" ? measures(p) : t !== "particles" || !isPattern(p));
  const usable = (p: Picture, s: Shows) => s === "picture" || (s === "heights" ? measures(p) : false) || (s === "pattern" ? !isPattern(p) : s === "sizes" ? sizesFor(p, st.set).length > 0 : s === "profile" ? p.profile !== undefined : s === "radial");
  /** What is on screen now. What can't be drawn any more gives way to the picture. */
  const shows = (p: Picture): Shows => (usable(p, st.shows) ? st.shows : "picture");

  /* ---------- the picture and its parts ---------- */

  const full = (p: Picture): Rect => ({ x: 0, y: 0, width: p.width, height: p.height });
  /** The colour bar that belongs to what is on screen. */
  const keyOn = (p: Picture): Key | undefined => (st.key && measures(p) && shows(p) === "picture" ? { look: p.look, label: valueLabel(p) } : undefined);
  function roomFor(p: Picture | undefined, o: Pick<FigureOptions, "widthCm" | "heightCm" | "fontPt" | "letter">): number {
    const key = p && keyOn(p);
    if (!key) return 0;
    const g = plateFrame(o, 1);
    return keyRoom(key, g.bottom - g.top, o.fontPt);
  }
  const aspectNow = () => {
    if (!drawnWith) return 1;
    const g = plateFrame(drawnWith, roomFor(current(), drawnWith));
    return (g.right - g.left) / (g.bottom - g.top);
  };
  const partOf = (p: Picture, aspect = aspectNow()): Rect => cropFor(st.parts[p.id] ?? full(p), aspect, p.width, p.height);

  /** The part to work on: what is on screen, or what was asked for where a plot takes its place. */
  const inView = (p: Picture): Rect => (p === current() && geometry && shows(p) === "picture" ? geometry.crop : (st.parts[p.id] ?? full(p)));

  function fieldOf(p: Picture): Field {
    return isPattern(p) ? recorded(p) : transformed(p, squareOf(p, st.parts[p.id] ?? full(p)));
  }
  /** The part of a transform that is shown, in its pixels. */
  function patternPart(p: Picture, f: Field, aspect: number): Rect {
    const reach = reachOf(f);
    const w = st.parts[`${p.id} pattern`] ?? { x: -reach, y: -reach, width: 2 * reach, height: 2 * reach };
    return cropFor({ x: f.centre[0] + w.x / f.pixel, y: f.centre[1] + w.y / f.pixel, width: w.width / f.pixel, height: w.height / f.pixel }, aspect, f.width, f.height);
  }

  /** What the frame is filled from, and which part of it. */
  function scene(p: Picture, aspect: number): { source: Pick<Micrograph, "data" | "width" | "height" | "color">; look: Look; crop: Rect; pixel?: number; unit: Picture["unit"] } {
    if (shows(p) !== "pattern") return { source: p, look: p.look, crop: partOf(p, aspect), pixel: p.pixel, unit: p.unit };
    const f = fieldOf(p);
    return { source: f.shown, look: p.patternLook ?? patternLook(f), crop: patternPart(p, f, aspect), pixel: p.pixel && f.pixel, unit: "1/nm" };
  }

  function setPart(p: Picture, r: Rect | null): void {
    const key = shows(p) === "pattern" ? `${p.id} pattern` : String(p.id);
    if (!r) delete st.parts[key];
    else if (shows(p) === "pattern") {
      const f = fieldOf(p);
      st.parts[key] = { x: (r.x - f.centre[0]) * f.pixel, y: (r.y - f.centre[1]) * f.pixel, width: r.width * f.pixel, height: r.height * f.pixel };
    } else st.parts[key] = r;
    host.redraw();
  }

  function zoom(by: number, about?: [number, number]): void {
    const p = current();
    if (!p || !geometry) return;
    const { source, crop: c } = scene(p, aspectNow());
    const [x, y] = about ?? [c.x + c.width / 2, c.y + c.height / 2];
    const width = Math.max(c.width * by, 12);
    if (width >= source.width && (width / c.width) * c.height >= source.height) return setPart(p, null);
    const k = width / c.width;
    setPart(p, cropFor({ x: x - (x - c.x) * k, y: y - (y - c.y) * k, width, height: c.height * k }, aspectNow(), source.width, source.height));
  }

  function shift(dx: number, dy: number): void {
    const p = current();
    if (!p) return;
    const { source, crop: c } = scene(p, aspectNow());
    setPart(p, cropFor({ ...c, x: c.x + dx * c.width, y: c.y + dy * c.height }, aspectNow(), source.width, source.height));
  }

  /* ---------- spots, rings and crystals ---------- */

  function crystalOf(s: Settings): Crystal | null {
    if (s.crystal !== "own") return crystalNamed(s.crystal) ?? null;
    const v = s.cell.split(/[\s,;]+/).filter(Boolean).map(Number);
    if (![1, 3, 6].includes(v.length) || v.some((q) => !(q > 0)) || v.slice(3).some((q) => q >= 180)) return null;
    const [a, b = a, c = a, al = 90, be = 90, ga = 90] = v;
    return { name: s.called || "this crystal", source: "cell typed in by the user", cell: [a / 10, b / 10, c / 10, al, be, ga], centring: s.centring as Centring };
  }
  // the lattice of one crystal is asked for on every drawing
  const solved = new Map<string, Solution | null>();
  const spotsKey = (p: Picture) => p.spots.map((s) => `${sig(s.kx, 6)},${sig(s.ky, 6)}`).join(" ");
  function solutionFor(p: Picture, s: Settings): Solution | null {
    const c = crystalOf(s);
    if (!c || p.spots.length < 2 || !p.pixel) return null;
    const key = `${s.crystal} ${s.cell} ${s.centring} ${s.called} ${spotsKey(p)}`;
    if (!solved.has(key)) {
      if (solved.size > 40) solved.clear();
      solved.set(key, solve(c, p.spots.map(spotFrom)));
    }
    return solved.get(key)!;
  }
  let candidates: { key: string; found: { crystal: Crystal; text: string; note: string }[] } = { key: "", found: [] };

  function readSpots(p: Picture, s: Settings): { spots: (Spot & { plane?: Index | null; expected?: number })[]; solution?: Solution } {
    const solution = solutionFor(p, s) ?? undefined;
    const single = p.spots.length === 1 ? crystalOf(s) : null;
    return {
      solution,
      spots: p.spots.map((k, i) => {
        const spot = spotFrom(k);
        const plane = solution ? solution.planes[i] : single ? nameRings([spot.d], ringsOf(single))[0].plane : undefined;
        return { ...spot, plane, expected: plane ? spacing((solution?.crystal ?? single)!.cell, plane) : undefined };
      }),
    };
  }
  const ringsAt = (p: Picture, f = fieldOf(p)): number[] => p.rings ?? searchRings(f);
  function readRings(p: Picture, s: Settings): RingFound[] {
    const c = crystalOf(s);
    const ds = ringsAt(p).map((k) => 1 / k);
    return c ? nameRings(ds, ringsOf(c)) : ds.map((d) => ({ d }));
  }

  const latticeMarks = (p: Picture, f: Field, across: number): Mark[] => {
    if (!p.pixel) return [];
    if (st.set.rings) {
      return readRings(p, st.set).map((r, i): Mark => ({ shape: "circle", at: f.centre, r: 1 / r.d / f.pixel, dash: true, text: r.plane ? planeText(r.plane) : `${measured(r.d)} nm`, angle: 90 - 22 * (i % 4) }));
    }
    return readSpots(p, st.set).spots.flatMap((s): Mark[] => {
      const at = placeOf(f, s);
      const r = across * 0.016;
      return [
        { shape: "circle", at, r, text: s.plane ? planeText(s.plane) : `${measured(s.d)} nm`, angle: s.ky < -Math.abs(s.kx) * 0.4 ? 270 : 90 },
        { shape: "circle", at: placeOf(f, { kx: -s.kx, ky: -s.ky }), r },
      ];
    });
  };

  /* ---------- sizes ---------- */

  /** Only pictures of heights have heights to give. */
  const sizeOf = (p: Picture, s: Settings): SizeOf => (s.of === "height" && !isHeight(p) ? "size" : s.of);
  const measuredOn = (p: Picture, s: Settings) => {
    const of = sizeOf(p, s);
    return (q: Picture) => (of === "lines" ? q.lines.length : q.particles.length) > 0 && (of !== "height" || isHeight(q)) && isProbe(p) === isProbe(q);
  };
  const pool = (p: Picture, s: Settings): Picture[] => (s.pooled ? pictures.filter((q) => q === p || q.unit === "nm") : [p]).filter(measuredOn(p, s));
  const sizesFor = (p: Picture, s: Settings): number[] => sizesOn(pool(p, s), sizeOf(p, s));

  /** Make a measurement from what it was made with. */
  function compute({ tool, id, set }: Kept): { title: string; report: Report } | null {
    const p = pictures.find((q) => q.id === id);
    if (!p) return null;
    if (tool === "area") return measures(p) ? { title: p.name, report: areaOf(p) } : null;
    if (tool === "profile" && measures(p)) return p.profile ? { title: p.name, report: lineAnswer(p) } : null;
    if (!p.pixel) return null;
    if (tool === "particles" || tool === "distances") {
      const of = pool(p, set);
      const report = isPattern(p) ? null : sizeReport(of, sizeOf(p, set), set.curve);
      return report && { title: of.length > 1 ? `${of.length} pictures` : (of[0] ?? p).name, report };
    }
    if (tool === "profile") {
      const period = p.profile && !isPattern(p) ? periodOf(lineProfile(p, p.profile.a, p.profile.b, p.profile.wide)) : null;
      return period && { title: p.name, report: periodReport(p, period) };
    }
    if (tool === "lattice") {
      const f = fieldOf(p);
      const report = set.rings ? ringReport(p, readRings(p, set), crystalOf(set), f.step !== undefined) : latticeReport(p, { ...readSpots(p, set), step: f.step });
      return report && { title: p.name, report };
    }
    return null;
  }
  const keyOf = (k: Kept) => `${k.tool} ${k.set.pooled && (k.tool === "particles" || k.tool === "distances") ? "all" : k.id}${k.tool === "lattice" && k.set.rings ? " rings" : ""}`;

  /* ---------- the figure ---------- */

  function barFor({ source, look, crop, pixel }: ReturnType<typeof scene>): Bar | undefined {
    if (!st.bar.on || !pixel) return undefined;
    const at = st.bar.at as Corner;
    const length = positive(st.bar.length);
    const color = () => {
      // black or white, whichever stands out from what lies under the bar
      const [w, h] = [Math.min(crop.width, (length ?? barLength(crop.width * pixel)) / pixel), crop.height * 0.12];
      return brightness(source, { x: at[1] === "r" ? crop.x + crop.width - w : crop.x, y: at[0] === "b" ? crop.y + crop.height - h : crop.y, width: w, height: h }, look) > 0.55 ? "black" : "white";
    };
    return { length, at, text: st.bar.text, color: st.bar.color === "auto" ? color() : (st.bar.color as Bar["color"]) };
  }

  /** Marks that belong to the figure, on the picture itself. */
  function marksOn(p: Picture, across: number): Mark[] {
    const out: Mark[] = [];
    if (st.outlines) out.push(...p.particles.map((q): Mark => ({ shape: "outline", points: q.outline })));
    if (st.lengths) for (const l of p.lines) out.push({ shape: "line", from: l.a, to: l.b, ends: true, text: p.pixel ? lengthText(Math.hypot(l.b[0] - l.a[0], l.b[1] - l.a[1]) * p.pixel, p.unit) : undefined });
    if (st.line && p.profile) out.push({ shape: "line", from: p.profile.a, to: p.profile.b, wide: p.profile.wide > 3 ? p.profile.wide : undefined });
    if (isPattern(p) && st.named) out.push(...latticeMarks(p, fieldOf(p), across));
    return out;
  }

  /** Marks that help with the tool at hand and aren't part of the figure. */
  function aids(p: Picture, across: number): Mark[] {
    const out: Mark[] = [];
    const blue = "#7cc4ff";
    const what = shows(p);
    if (what === "picture" && st.tool === "lattice" && !isPattern(p)) {
      const s = squareOf(p, st.parts[p.id] ?? full(p));
      out.push({ shape: "outline", points: [s.x, s.y, s.x + s.width, s.y, s.x + s.width, s.y + s.height, s.x, s.y + s.height], color: blue, dash: true });
    }
    if (what === "picture" && isPattern(p) && st.tool === "lattice") out.push({ shape: "cross", at: fieldOf(p).centre, color: blue });
    if (what === "picture" && st.tool === "particles") for (const l of leftOn(p)) if (l.why !== "cut") out.push({ shape: "outline", points: around(l.x, l.y, 0.6 * l.size + 0.003 * across), color: "#ffb347", dash: true });
    const box = (r: Rect): Mark => ({ shape: "outline", points: corners(r), color: blue, dash: true });
    if (what === "picture" && st.tool === "level") out.push(...(p.level?.flat ?? []).map(box));
    if (what === "picture" && st.tool === "area" && p.area) out.push(box(p.area));
    if (what === "picture" && st.tool === "profile" && p.profile && !st.line) out.push({ shape: "line", from: p.profile.a, to: p.profile.b, color: blue });
    if (what === "picture" && st.tool === "scale" && ruler?.id === p.id) out.push({ shape: "line", from: ruler.a, to: ruler.b, ends: true, color: blue });
    if (st.tool === "lattice" && !st.named && (what === "pattern" || (what === "picture" && isPattern(p)))) out.push(...latticeMarks(p, fieldOf(p), across));
    return out;
  }

  // pictures for the figure are made anew only when something about them has changed
  const images = new Map<string, string>();
  const tags = new WeakMap<object, number>();
  let tagged = 0;
  function image(source: Pick<Micrograph, "data" | "width" | "height" | "color">, crop: Rect, look: Look, inches: number, dpi: number): string {
    const w = Math.max(1, Math.round(Math.min(crop.width, inches * dpi)));
    const h = Math.max(1, Math.round((w * crop.height) / crop.width));
    if (!tags.has(source.data)) tags.set(source.data, tagged++);
    const key = [tags.get(source.data), w, h, ...Object.values(crop).map((v) => v.toFixed(2)), ...Object.values(look)].join(" ");
    const had = images.get(key);
    if (had) return had;
    const c = el("canvas", { width: w, height: h });
    c.getContext("2d")!.putImageData(new ImageData(develop(source, crop, w, h, look), w, h), 0, 0);
    const href = c.toDataURL("image/png");
    if (images.size > 24) images.delete(images.keys().next().value!);
    images.set(key, href);
    return href;
  }

  /** The picture as a panel. Without `dpi` its pixels are left out, because they are painted behind the figure. */
  function plate(o: FigureOptions, dpi?: number): Plate | null {
    const p = current();
    if (!p || view()) return null;
    const room = roomFor(p, o);
    const g = plateFrame(o, room);
    const aspect = (g.right - g.left) / (g.bottom - g.top);
    const seen = scene(p, aspect);
    const { source, look, crop, pixel, unit } = seen;
    const inches = (g.right - g.left) / 72;
    const what = shows(p);
    const marks = what === "pattern" ? (st.named ? latticeMarks(p, fieldOf(p), crop.width) : []) : marksOn(p, crop.width);
    let inset: Plate["inset"];
    if (st.inset && what === "picture" && !isPattern(p)) {
      const f = fieldOf(p);
      const part = patternPart(p, f, 1);
      const size = 0.36;
      inset = { at: st.insetAt as Corner, size, crop: part, pixel: p.pixel && f.pixel, unit: "1/nm", bar: false, marks: st.named ? latticeMarks(p, f, part.width).map((m) => ({ ...m, text: undefined })) : [], href: image(f.shown, part, p.patternLook ?? patternLook(f), inches * size, dpi ?? 220) };
    }
    // places on a transform are counted from its middle, so that notes stay on their spots when the square changes
    const f = what === "pattern" ? fieldOf(p) : null;
    return { crop, href: dpi === undefined ? undefined : image(source, crop, look, inches, dpi), pixel, unit, bar: barFor(seen), marks, inset, ...(f && { counted: { from: f.centre, step: f.pixel } }), ...(what === "picture" && { part: { of: p.id, mark: st.placed } }), ...(room && { room, key: keyOn(p) }), title: `${isProbe(p) ? cap(`${what === "pattern" ? "Fourier transform of an " : ""}${probed(p)}`) : isPattern(p) ? "Electron diffraction pattern" : what === "pattern" ? "Fourier transform of a micrograph" : "Micrograph"}: ${p.name}` };
  }

  /** Paint the pixels behind the figure, where they can follow the pointer. */
  function paint(o: FigureOptions, g: PlateGeometry | null): void {
    geometry = g;
    drawnWith = o;
    const p = current();
    canvas.hidden = sketch.hidden = !g || !p;
    if (!g || !p) return;
    if (placing) placing.hidden = st.parts[p.id] === undefined;
    const { source, look, crop } = scene(p, aspectNow());
    const [w, h] = [g.right - g.left, g.bottom - g.top];
    Object.assign(canvas.style, { left: `${(100 * g.left) / g.width}%`, top: `${(100 * g.top) / g.height}%`, width: `${(100 * w) / g.width}%`, height: `${(100 * h) / g.height}%` });
    const wide = Math.min(Math.round((host.paper.clientWidth || 900) * Math.min(devicePixelRatio || 1, 2) * (w / g.width)), 1800);
    const tall = Math.max(1, Math.round((wide * h) / w));
    if (canvas.width !== wide || canvas.height !== tall) [canvas.width, canvas.height] = [wide, tall];
    canvas.getContext("2d")!.putImageData(new ImageData(develop(source, crop, wide, tall, look), wide, tall), 0, 0);
    overlay([]);
  }

  /** Draw what a tool needs over the figure. */
  function overlay(more: Mark[]): void {
    const p = current();
    if (!p || !geometry || !drawnWith) return void sketch.replaceChildren();
    const all = [...aids(p, geometry.crop.width), ...more];
    const { body } = renderPlate({ crop: geometry.crop, room: geometry.room, unit: "nm", marks: all, title: "" }, { ...drawnWith, letter: drawnWith.letter && "\u200b", id: "sketch-", notes: undefined });
    // every piece of text in it is escaped by renderPlate
    sketch.innerHTML = all.length ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${geometry.width} ${geometry.height}" font-family="Arial, Helvetica, sans-serif">${body}</svg>` : "";
  }

  /** The plot of what was measured, where that takes the place of the picture. */
  function view(): View | null {
    const p = current();
    if (!p) return null;
    const what = shows(p);
    const base = { ownUnit: true, from: [] };
    const ink = slot(0);
    if (what === "sizes") {
      const s = st.set;
      const sizes = sizesFor(p, s);
      const all = summary(sizes);
      if (!all) return null;
      const h = histogram(sizes, positive(st.width) ?? columnWidth(all));
      const width = h.width;
      const text = `${plusMinus(all.mean, all.sd)} nm (n = ${all.n})`;
      const columns: Series = { label: text, color: st.tint || ink.color, dash: "", columns: width, x: Float64Array.from(h.bins, (b) => b.from), y: Float64Array.from(h.bins, (b) => b.count) };
      const series = [columns];
      if (s.curve !== "none" && all.sd > 0) {
        const [a, b] = [Math.min(columns.x[0], all.mean - 3 * all.sd), Math.max(columns.x[columns.x.length - 1] + width, all.mean + 3 * all.sd)];
        const x = Float64Array.from({ length: 201 }, (_, i) => Math.max(0, a) + ((b - Math.max(0, a)) * i) / 200);
        series.push({ label: s.curve === "normal" ? "Normal distribution" : "Log-normal distribution", color: hasOldColours() ? slot(1).color : "#191919", dash: "", x, y: x.map((d) => bell(s.curve, all, width, d)) });
      }
      const of = pool(p, s);
      const kind = sizeOf(p, s);
      const probe = isProbe(p);
      const holes = probe && of.every(isDark);
      const title = kind === "height" && holes ? "Depth" : SIZE_NAME[kind];
      const simulated = of.every((q) => q.recorded.simulated);
      const things = kind === "lines" ? `distances on ${probe ? "images" : "micrographs"}` : `${title.toLowerCase()}s of the ${holes ? "holes" : "particles"}`;
      const where = probe ? `${of.length > 1 ? `${of.length} ` : "an "}${probed(p)}${of.length > 1 ? "s" : ""} of ${sampleOf(p)}` : `${of.length > 1 ? of.length : "a"} ${simulated ? "simulated " : ""}micrograph${of.length > 1 ? "s" : ""} of ${simulated ? "quantum dots" : "[sample]"}`;
      return {
        ...base,
        series,
        xLabel: `${title} (nm)`,
        yLabel: kind === "lines" ? "Number of distances" : `Number of ${holes ? "holes" : "particles"}`,
        hint: "Drag across the figure to zoom. Double-click to see everything.",
        caption: `Histogram of the ${things}${kind === "lines" ? ` of ${sampleOf(p)}` : ` in ${where}`}. The mean and standard deviation are ${plusMinus(all.mean, all.sd)} nm (n = ${all.n}).${series.length > 1 ? ` The line is a ${s.curve === "normal" ? "normal" : "log-normal"} distribution with the same mean and spread.` : ""}`,
      };
    }
    if (what === "heights") return heightsView(p);
    if (what === "profile" && measures(p)) return lineView(p);
    if (what === "profile") {
      const c = lineProfile(p, p.profile!.a, p.profile!.b, p.profile!.wide);
      const k = p.pixel ?? 1;
      return { ...base, series: [{ label: "Profile", ...ink, x: Float64Array.from(c.at, (v) => v * k), y: Float64Array.from(c.value) }], xLabel: p.pixel ? (isPattern(p) ? "Distance (nm^{-1})" : "Distance (nm)") : "Distance (pixels)", yLabel: "Brightness", caption: `Brightness along a line across ${isPattern(p) ? "an electron diffraction pattern" : "a micrograph"} of ${p.recorded.simulated ? "simulated quantum dots" : "[sample]"}.` };
    }
    if (what === "radial") {
      const f = fieldOf(p);
      const c = radial(f);
      const found = readRings(p, st.set);
      const ks = found.map((r) => 1 / r.d);
      const [x, y] = [Float64Array.from(c.at), Float64Array.from(c.value)];
      const labels = !st.named ? [] : found.map((r): FigureLabel => ({ x: 1 / r.d, y: valueAt({ x, y }, 1 / r.d), text: r.plane ? planeText(r.plane) : `${measured(r.d)} nm`, upright: true, weight: 1 }));
      const named = st.named && crystalOf(st.set) && found.some((r) => r.plane) ? ` Peaks are named after planes of ${crystalOf(st.set)!.name}.` : "";
      return {
        ...base,
        series: [{ label: "Mean", ...ink, x, y }],
        labels,
        view: ks.length ? [0.55 * ks[0], Math.min(1.2 * ks[ks.length - 1], c.at[c.at.length - 1])] : [0.15 * reachOf(f), reachOf(f)],
        xLabel: "1/d (nm^{-1})",
        yLabel: f.step ? "Strength of the transform" : "Brightness",
        caption: `Mean of the ${f.step ? "Fourier transform of a micrograph" : "electron diffraction pattern"} of ${p.recorded.simulated ? "simulated quantum dots" : "[sample]"} at each distance from its middle.${named}`,
      };
    }
    return null;
  }

  function caption(plate: Plate | null): string {
    const p = current();
    if (!p) return "";
    const own = view();
    if (own) return own.caption;
    const what = shows(p) === "pattern" ? "pattern" : "picture";
    const lattice = what === "pattern" || isPattern(p) || st.inset;
    const c = lattice && st.named && (st.set.rings || p.spots.length) ? crystalOf(st.set) : null;
    const named = c && (st.set.rings ? readRings(p, st.set).some((r) => r.plane) : solutionFor(p, st.set)) ? c.name : undefined;
    const bar = plate?.bar && plate.pixel ? (plate.bar.length ?? barLength(plate.crop.width * plate.pixel)) : undefined;
    return pictureCaption(p, { shows: what, bar, inset: st.inset && what === "picture" && !isPattern(p), key: plate?.key !== undefined, outlined: what === "picture" && st.outlines && p.particles.length ? (plate && p.particles.some((q) => outOf(plate.crop, q)) ? "some" : p.particles.length) : 0, named: what === "picture" && st.inset && !isPattern(p) ? undefined : named });
  }

  /* ---------- the list ---------- */

  const thumbs = new Map<number, { key: string; canvas: HTMLCanvasElement }>();
  function thumb(p: Picture): HTMLCanvasElement {
    const key = `${Object.values(p.look).join()} ${JSON.stringify(p.level)}`;
    const had = thumbs.get(p.id);
    if (had?.key === key) return had.canvas;
    const side = Math.min(p.width, p.height);
    const c = el("canvas", { width: 88, height: 88 });
    c.getContext("2d")!.putImageData(new ImageData(develop(p, { x: (p.width - side) / 2, y: (p.height - side) / 2, width: side, height: side }, 88, 88, p.look), 88, 88), 0, 0);
    thumbs.set(p.id, { key, canvas: c });
    return c;
  }

  function facts(p: Picture): string {
    const r = p.recorded;
    if (isProbe(p)) return [probed(p).replace(/ image$/, ""), r.mode, p.pixel && `${lengthText(p.width * p.pixel, p.unit).replace(" ", "\u00a0")} wide`, `${p.width}\u00a0\u00d7\u00a0${p.height} pixels`].filter(Boolean).join(", ");
    return [isPattern(p) ? "Diffraction" : r.method, r.voltage && `${sig(r.voltage)} kV`, r.magnification && `\u00d7${Math.round(r.magnification).toLocaleString("en")}`, p.pixel && `${sig(p.pixel)} ${isPattern(p) ? "nm^{-1}" : "nm"} per pixel`].filter(Boolean).join(", ");
  }

  function renderList(front: boolean): void {
    const mine = front ? current() : undefined;
    list.replaceChildren(
      ...pictures.map((p) => {
        const open = el("button", { type: "button", className: "thumb", onclick: () => show(p) }, thumb(p));
        open.setAttribute("aria-label", `Show ${p.name}`);
        open.setAttribute("aria-pressed", String(p === mine));
        const name = nameBox(p.name, `Name of the picture from ${p.source}`, p.source);
        name.oninput = () => (p.name = name.value);
        name.onchange = () => render(front);
        const remove = el("button", { type: "button", className: "remove", onclick: () => drop(p) }, "\u00d7");
        remove.setAttribute("aria-label", `Remove ${p.name}`);
        const said = facts(p);
        const li = el("li", { className: p === mine ? "" : "off" }, open, shownName(name), remove, el("div", { className: "more" }, el("span", {}, rich(said || `${p.width} \u00d7 ${p.height} pixels`))));
        if (!p.pixel) li.append(el("p", { className: "warn" }, "The size of a pixel isn\u2019t in this file. ", el("button", { type: "button", className: "quiet", onclick: () => show(p, "scale") }, "Set the scale")));
        if (p.others?.length) {
          const more = choice([["", "Open another channel\u2026"], ...p.others.map((l, k): [string, string] => [String(k), `${l.channel}${l.zUnit ? ` (${l.zUnit})` : ""}`])], "", `Another channel of ${p.name}`, (v) => {
            const q = channelOf(p, Number(v), nextId++);
            pictures.splice(pictures.indexOf(p) + 1, 0, q);
            host.update();
            show(q);
          });
          li.append(el("div", { className: "more" }, more));
        }
        const better = adviceFor(p);
        if (better) {
          const [why, what] = adviceText(better);
          li.append(el("p", { className: "warn" }, `${why} `, el("button", { type: "button", className: "quiet", onclick: () => {
            levelAs(p, better);
            host.update();
          } }, what)));
        }
        for (const w of p.warnings) li.append(el("p", { className: "warn" }, w));
        return li;
      }),
    );
  }

  /** Put a picture on screen. */
  function show(p: Picture, tool?: Tool): void {
    host.front();
    st.id = p.id;
    if (tool) [st.tool, st.shows] = [tool, "picture"];
    centring = false;
    host.switched();
    host.update(false);
  }

  function drop(p: Picture): void {
    pictures = pictures.filter((q) => q !== p);
    thumbs.delete(p.id);
    host.update();
  }

  /* ---------- the tools ---------- */

  const buttons = el("div", { className: "segments tools" });
  buttons.setAttribute("role", "group");
  buttons.setAttribute("aria-label", "What to measure on the picture");
  const switcher = el("div", { className: "row shows" });
  const form = el("div", { className: "form" });
  const answer = el("div", { className: "answer" });
  root.append(el("div", { className: "row head" }, el("h2", {}, "Measure"), buttons), switcher, form, answer);

  const check = (label: string, on: boolean, change: (on: boolean) => void) => {
    const box = el("input", { type: "checkbox", checked: on, onchange: () => change(box.checked) });
    return el("label", { className: "check" }, box, ` ${label}`);
  };
  /** A number box. It acts when it is left or on Enter, because searching takes a while. */
  const number = (value: string, label: string, change: (v: string) => void, placeholder = "") => {
    const box = el("input", { type: "number", step: "any", min: "0", value, placeholder });
    box.setAttribute("aria-label", label);
    box.onchange = () => change(box.value);
    return box;
  };
  const button = (text: string, click: () => void, className = "") => el("button", { type: "button", className, onclick: click }, text);

  function open(next: Tool | null): void {
    st.tool = next === st.tool ? null : next;
    centring = false;
    const p = current();
    if (p && st.tool) {
      // a plot that belongs to another tool would leave nothing to work on
      const mine: Partial<Record<Tool, Shows>> = { particles: "sizes", distances: "sizes", profile: "profile", area: "heights" };
      if (st.tool === "lattice" ? !["picture", "pattern", "radial"].includes(st.shows) : st.shows !== mine[st.tool] || st.shows === "sizes") st.shows = "picture";
      // the tip widens particles but doesn't raise them, so their heights come first
      if (st.tool === "particles" && (st.set.of === "lines" || (st.set.of === "size" && isHeight(p)))) st.set.of = isHeight(p) ? "height" : "size";
      if (st.tool === "distances") st.set.of = "lines";
    }
    host.switched();
    host.update();
  }

  function render(front: boolean): void {
    renderList(front);
    const p = current();
    root.hidden = styling.hidden = !front || !p;
    if (root.hidden) return;
    if (st.tool && !suits(p!, st.tool)) st.tool = null;
    segments(buttons, TOOLS.filter(([t]) => suits(p!, t)), st.tool, open);
    consider(p!);
    if (st.tool === "lattice" && p!.pixel) look(p!);
    renderSwitch(p!);
    renderStyle(p!);
    form.replaceChildren();
    if (st.tool === "level") form.append(...levelForm(p!, helpers()));
    else if (st.tool === "area") areaForm(p!);
    else if (st.tool === "particles") particlesForm(p!);
    else if (st.tool === "distances") distancesForm(p!);
    else if (st.tool === "profile") profileForm(p!);
    else if (st.tool === "lattice") latticeForm(p!);
    else if (st.tool === "scale") scaleForm(p!);
    result();
  }

  /** What the forms for measured heights need from this page. */
  const helpers = () => ({ field, button, pictures, done: () => host.update() });

  let thinking = 0;
  /** Find out in a quiet moment whether the picture could be levelled better. */
  function consider(p: Picture): void {
    if (adviceFor(p) !== undefined) return;
    clearTimeout(thinking);
    thinking = window.setTimeout(() => {
      if (!pictures.includes(p)) return;
      thinkAbout(p);
      if (adviceFor(p)) renderList(!root.hidden);
    }, 60);
  }

  /** What the tool at hand can put on the figure in place of the picture. */
  function renderSwitch(p: Picture): void {
    const ways: Shows[] = ["picture"];
    if (st.tool === "particles" || st.tool === "distances") ways.push("sizes");
    if (st.tool === "profile") ways.push("profile");
    if (st.tool === "area") ways.push("heights");
    if (st.tool === "lattice") {
      if (!isPattern(p)) ways.push("pattern");
      if (st.set.rings) ways.push("radial");
    }
    const can = ways.filter((w) => usable(p, w));
    switcher.hidden = can.length < 2;
    if (switcher.hidden) return;
    const now = shows(p);
    const name = (w: Shows) => (w === "picture" && isPattern(p) ? "Pattern" : SHOWS[w]);
    const to = (w: Shows) => {
      st.shows = w;
      host.switched();
      host.update();
    };
    const other = can.find((w) => w !== now)!;
    const wanted = now === "picture" ? can[can.length - 1] : other;
    const beside = button(`Put the ${inText(name(wanted))} in a panel beside this`, () => {
      const copy = structuredClone(st);
      host.beside(() => {
        st = { ...copy, id: p.id, shows: wanted };
      });
    }, "quiet");
    beside.id = "beside";
    switcher.replaceChildren(el("span", { className: "small" }, "On the figure"), el("div", { className: "segments" }, ...can.map((w) => segment(name(w), w === now, () => to(w)))), beside);
  }

  const say = (text: string, ...more: (Node | string)[]) => answer.append(el("p", { className: "small" }, text, ...more));
  const needsScale = () => say("The size of a pixel isn\u2019t known, so there are no lengths yet. ", button("Set the scale", () => open("scale"), "quiet"));

  function result(): void {
    answer.replaceChildren();
    const p = current();
    if (p) {
      if (working && st.tool === "particles") {
        const end = button("Stop", () => {
          searcher.stop();
          form.querySelector<HTMLElement>("#find")?.focus();
        }, "quiet");
        end.id = "stop";
        say(`${working} `, end);
      } else if (st.tool === "level") for (const t of levelTold(p)) say(t);
      else if (st.tool === "area") areaResult(p);
      else if (st.tool === "particles") particlesResult(p);
      else if (st.tool === "distances") distancesResult(p);
      else if (st.tool === "profile") profileResult(p);
      else if (st.tool === "lattice") latticeResult(p);
      else if (st.tool === "scale") scaleResult(p);
      if (st.tool) nameTables(answer, TOOLS.find(([t]) => t === st.tool)![1]);
      sayNew(st.tool ? spoken(answer) : "", "picture");
    }
    host.measured();
  }

  const again = () => {
    render(true);
    host.redraw();
  };

  function report(p: Picture): void {
    const mine: Kept = { tool: st.tool!, id: p.id, set: { ...st.set } };
    const r = compute(mine);
    if (!r) return;
    const key = keyOf(mine);
    if (kept.has(key)) kept.set(key, mine);
    const b = button("", () => {
      if (!kept.delete(key)) kept.set(key, { ...mine, set: { ...st.set } });
      tell();
      host.measured();
    }, "quiet");
    b.id = "keep-reading";
    const tell = () => (b.textContent = kept.has(key) ? "Take it out of the methods text" : "Add it to the methods text");
    tell();
    answer.append(...reportBlock(r.title, r.report, view() ? [] : [b]));
  }

  /* ---------- roughness ---------- */

  function areaForm(p: Picture): void {
    if (p.area) form.append(button("Use the whole picture again", () => {
      p.area = undefined;
      host.update();
    }));
  }

  function areaResult(p: Picture): void {
    say(p.area ? "The part in the blue box is measured. Drag to choose another." : "The whole picture is measured. Drag a box to measure a part of it, such as one flake or the ground beside it.");
    report(p);
  }

  /* ---------- particles ---------- */

  /** Draw the page anew, and leave what somebody is typing meanwhile where it is. */
  function keeping(work: () => void): void {
    const box = document.activeElement;
    const typed = box instanceof HTMLInputElement || box instanceof HTMLTextAreaElement ? box.value : undefined;
    work();
    if (!box || box.isConnected) return;
    const label = box.getAttribute("aria-label");
    const next = box.id ? document.getElementById(box.id) : [...document.querySelectorAll<HTMLElement>(box.tagName)].find((b) => label && b.getAttribute("aria-label") === label);
    if (typed !== undefined && next) (next as HTMLInputElement).value = typed;
    next?.focus({ preventScroll: true });
  }

  async function find(which: Picture[]): Promise<void> {
    quit();
    const mine = turn;
    const before: Pick<Picture, "particles" | "found">[] = [];
    const lost: Picture[] = [];
    for (const [i, p] of which.entries()) {
      working = which.length > 1 ? `Looking at picture ${i + 1} of ${which.length}\u2026` : "Looking for particles\u2026";
      result();
      // a part that isn't in view keeps what was found there
      const rect = inView(p);
      const got = await searcher.find({ m: p, rect, search: { ...p.search, dark: isDark(p) } });
      if (mine !== turn) return;
      if (!got) break;
      // it can have been removed meanwhile
      if (!pictures.includes(p)) continue;
      const { particles, ...found } = got;
      if (touched.has(p.id)) {
        before.push({ particles: p.particles, found: p.found });
        lost.push(p);
      }
      // so does one that the edge of that part cuts through: the search can't measure it now
      const others = p.particles.filter((q) => (q.byHand || crosses(rect, q, p)) && !particles.some((f) => holds(f, q.x, q.y) || holds(q, f.x, f.y)));
      const was = others.some((q) => !q.byHand) ? p.found : undefined;
      p.particles = [...others, ...particles];
      p.found = {
        ...found,
        left: [...(was?.left ?? []).filter((l) => l.size && outOf(rect, l)), ...found.left].filter((l) => !p.particles.some((q) => holds(q, l.x, l.y))),
        ...(was && { grain: Math.max(was.grain, found.grain), edge: was.edge.doubt > found.edge.doubt ? was.edge : found.edge, mended: (was.mended ?? 0) + (found.mended ?? 0) }),
      };
      touched.delete(p.id);
    }
    working = "";
    if (st.tool === "particles") host.switched();
    keeping(() => host.update());
    if (lost.length) host.offer("Particles were looked for again, and your changes by hand were replaced.", "Go back", () => {
      for (const [i, p] of lost.entries()) [p.particles, p.found] = [before[i].particles, before[i].found];
      host.update();
    });
  }

  function particlesForm(p: Picture): void {
    const k = p.pixel ?? 1;
    const unit = p.pixel ? "nm" : "pixels";
    const refresh = () => (p.particles.length || working ? void find([p]) : again());
    const eager = el("input", { type: "range", min: "-1", max: "1", step: "0.1", value: String(p.search.eager) });
    eager.setAttribute("aria-label", "Sensitivity");
    eager.onchange = () => {
      p.search = { ...p.search, eager: Number(eager.value) };
      refresh();
    };
    const limit = (which: "least" | "most", label: string) =>
      field(`${label} (${unit})`, number(p.search[which] ? sig(p.search[which]! * k, 4) : "", `${label} particle in ${unit}`, (v) => {
        p.search = { ...p.search, [which]: positive(v) && positive(v)! / k };
        refresh();
      }, "any"));
    const others = pictures.filter((q) => q.unit === "nm" && isProbe(q) === isProbe(p) && isHeight(q) === isHeight(p));
    const probe = isProbe(p);
    form.append(
      el("div", { className: "row" }, el("button", { type: "button", className: "primary", id: "find", onclick: () => void find([p]) }, p.particles.length ? "Find them again" : "Find the particles"), ...(others.length > 1 ? [button(others.length === 2 ? "Find them on both pictures" : `Find them on all ${others.length} pictures`, () => {
        for (const q of others) if (q !== p) q.search = { ...p.search, least: p.search.least && q.pixel && (p.search.least * k) / q.pixel, most: p.search.most && q.pixel && (p.search.most * k) / q.pixel };
        st.set.pooled = true;
        void find(others);
      })] : [])),
      field(probe ? "Look for" : "Contrast", choice(probe ? [["bright", "What stands out"], ["dark", "Holes"]] : [["dark", "Dark particles"], ["bright", "Bright particles"]], isDark(p) ? "dark" : "bright", "Contrast of the particles", (v) => {
        p.search = { ...p.search, dark: v === "dark" };
        refresh();
      })),
      ...(probe ? [] : [field("Shape", choice([["", "Read from the picture"], ["round", "Round, like balls"], ["flat", "Flat, like plates or cubes"]], p.search.shape ?? "", "Shape of the particles", (v) => {
        p.search = { ...p.search, shape: v === "round" || v === "flat" ? v : undefined };
        refresh();
      }))]),
      field("Sensitivity", eager),
      limit("least", "Smallest"),
      limit("most", "Largest"),
      check("Cut touching ones apart", p.search.split, (on) => {
        p.search = { ...p.search, split: on };
        refresh();
      }),
      check("Leave out clumps", p.search.noClumps, (on) => {
        p.search = { ...p.search, noClumps: on };
        refresh();
      }),
      check("Outlines on the figure", st.outlines, (on) => {
        st.outlines = on;
        host.redraw();
      }),
    );
  }

  /** Choices for the histogram and the numbers from it. */
  function sizeChoices(p: Picture): HTMLElement {
    const s = st.set;
    const many = pictures.filter((q) => q.pixel && q.unit === "nm" && measuredOn(p, s)(q));
    const kind = sizeOf(p, s);
    const change = (work: () => void) => {
      work();
      again();
    };
    const all = summary(sizesFor(p, s));
    const typed = positive(st.width);
    const drawn = typed && histogram(sizesFor(p, s), typed).width;
    return el(
      "div",
      { className: "fields" },
      ...(s.of === "lines" ? [] : [field("Size", choice([...(isHeight(p) ? [["height", isDark(p) ? "Depth" : "Height"] as [string, string]] : []), ["size", "Diameter"], ["long", "Length"], ["short", "Width"]], kind, "Which size", (v) => change(() => (s.of = v as SizeOf))))]),
      ...(many.length > 1 || s.pooled ? [field("From", choice([["one", "This picture"], ["all", many.length === 2 ? "Both pictures together" : `All ${many.length} pictures together`]], s.pooled ? "all" : "one", "Which pictures", (v) => change(() => (s.pooled = v === "all"))))] : []),
      field("Curve", choice([["none", "None"], ["normal", "Normal"], ["lognormal", "Log-normal"]], s.curve, "Curve in the histogram", (v) => change(() => (s.curve = v as Bell)))),
      field("Column width (nm)", number(st.width, "Width of the columns in nm", (v) => change(() => (st.width = v)), all ? sig(columnWidth(all)) : "")),
      ...(typed && drawn !== typed ? [el("p", { className: "small" }, `That would be more columns than can be told apart, so each is ${sig(drawn!)} nm wide.`)] : []),
      field("Colour of the columns", tint()),
    );
  }

  /** A colour for the histogram, such as the one that the sample has in the other panels. */
  function tint(): HTMLElement {
    const used = el("datalist", { id: "colours-in-use" }, ...host.colours().map((value) => el("option", { value })));
    const box = el("input", { type: "color", value: st.tint || slot(0).color });
    box.setAttribute("aria-label", "Colour of the columns");
    box.setAttribute("list", used.id);
    box.oninput = () => {
      st.tint = box.value;
      host.redraw();
    };
    return el("span", {}, box, used);
  }

  function particlesResult(p: Picture): void {
    if (!p.particles.length) return say(p.found ? `No particles were found in the part in view. Move the sensitivity to the right, ${isProbe(p) ? "check that the picture is level" : "check whether they are darker or brighter than the background"}, or click on one to add it.` : "The part of the picture in view is searched. Zoom in first to leave out a printed strip or a bad area.");
    say("Click on a particle to remove it or on a missed one to add it. Drag across one to draw a circle.");
    const left = leftOn(p).filter((l) => l.why !== "cut");
    if (left.length) {
      const n = (why: Left["why"]) => left.filter((l) => l.why === why).length;
      const parts = [[n("faint"), isProbe(p) ? "much lower than the others" : "much fainter than the others"], [n("small"), "smaller"], [n("large"), "larger"], [n("clump"), "several in one, or without a clear edge"]] as const;
      const more = p.search.eager < 1 && n("faint") > 0;
      say(`${left.length === 1 ? "One more spot wasn\u2019t counted and has" : `${left.length} more spots weren\u2019t counted and have`} a dashed circle: ${listed(parts.filter(([k]) => k).map(([k, text]) => `${k} ${text}`))}. Click on one to count it. `, ...(more ? [button(isProbe(p) ? "Count lower ones too" : "Count fainter ones too", () => {
        p.search = { ...p.search, eager: 1 };
        void find([p]);
      }, "quiet")] : []));
    }
    const crop = inView(p);
    const outside = p.particles.filter((q) => outOf(crop, q));
    if (outside.length) say(`${outside.length} of the ${p.particles.length} particles lie outside the part in view and count too. `, button("Remove those", () => {
      p.particles = p.particles.filter((q) => !outside.includes(q));
      again();
    }, "quiet"));
    if (!p.pixel) return needsScale();
    answer.append(sizeChoices(p));
    report(p);
  }

  /* ---------- distances ---------- */

  function distancesForm(p: Picture): void {
    form.append(
      check("Lengths on the figure", st.lengths, (on) => {
        st.lengths = on;
        host.redraw();
      }),
    );
    if (p.lines.length) form.append(button("Remove the last", () => {
      p.lines = p.lines.slice(0, -1);
      again();
    }), button("Remove all", () => {
      const before = p.lines;
      p.lines = [];
      again();
      host.offer("The lines were removed.", "Bring them back", () => {
        p.lines = before;
        host.update();
      });
    }));
  }

  function distancesResult(p: Picture): void {
    if (!p.lines.length) return say("Drag from one point to another on the picture. Click on a line to remove it.");
    if (!p.pixel) return needsScale();
    if (isPattern(p)) return say(`Lengths on a diffraction pattern are in nm\u207b\u00b9. Use Lattice to turn them into distances between planes.`);
    if (p.lines.length > 2 || st.set.pooled) answer.append(sizeChoices(p));
    report(p);
  }

  /* ---------- line profile ---------- */

  function profileForm(p: Picture): void {
    form.append(
      field("Width of the strip (pixels)", number(String(p.profile?.wide ?? st.wide), "Width of the strip in pixels", (v) => {
        st.wide = String(Math.min(Math.max(1, Math.round(Number(v) || 1)), 500));
        if (p.profile) p.profile = { ...p.profile, wide: Number(st.wide) };
        again();
      })),
      check("Line on the figure", st.line, (on) => {
        st.line = on;
        host.redraw();
      }),
    );
    if (p.profile) form.append(button("Remove the line", () => {
      p.profile = undefined;
      host.update();
    }));
  }

  function profileResult(p: Picture): void {
    if (!p.profile) return say(measures(p) ? "Drag a line across the edge of a step, a flake or a groove. The two levels beside the edge are found, and their distance is measured. On a grating, the period is measured." : "Drag a line across the picture. Its brightness can be plotted, and the distance between lattice fringes is measured along it.");
    if (measures(p)) return report(p);
    if (!p.pixel) return needsScale();
    if (isPattern(p)) return;
    if (!compute({ tool: "profile", id: p.id, set: st.set })) return say("There are no regular fringes along this line. To measure them, draw it at right angles across at least three of them, on a picture with high magnification.");
    report(p);
  }

  /* ---------- lattice ---------- */

  const looked = new WeakMap<Picture, string>();
  /** Find the spots when a pattern is looked at for the first time. */
  function look(p: Picture): void {
    if (p.spots.length || looked.has(p)) return;
    looked.set(p, "");
    p.spots = searchSpots(fieldOf(p)).map(({ kx, ky }) => ({ kx, ky }));
  }

  function latticeForm(p: Picture): void {
    if (!p.pixel) return;
    const s = st.set;
    const mode = (rings: boolean) => {
      s.rings = rings;
      if (!rings && st.shows === "radial") st.shows = "picture";
      host.switched();
      host.update();
    };
    const kind = el("div", { className: "segments" }, segment("Spots", !s.rings, () => mode(false)), segment("Rings", s.rings, () => mode(true)));
    kind.setAttribute("role", "group");
    kind.setAttribute("aria-label", "What the pattern is made of");
    form.append(
      kind,
      button(s.rings ? "Find the rings" : "Find the spots", () => {
        if (s.rings) p.rings = undefined;
        else p.spots = searchSpots(fieldOf(p)).map(({ kx, ky }) => ({ kx, ky }));
        again();
      }),
    );
    if (isPattern(p)) {
      const set = segment(centring ? "Now click the middle" : "Set the middle by hand", centring, () => {
        centring = !centring;
        again();
      });
      form.append(set);
    } else if (p.square) form.append(button("Largest square in view", () => {
      p.square = undefined;
      moved(p);
    }));
    form.append(check("Names on the figure", st.named, (on) => {
      st.named = on;
      host.redraw();
    }));
    if (!isPattern(p) && shows(p) === "picture") form.append(check("Transform as an inset", st.inset, (on) => {
      st.inset = on;
      again();
    }));
  }

  /** The square is somewhere else now, where the crystal may lie another way. */
  function moved(p: Picture): void {
    p.spots = searchSpots(fieldOf(p)).map(({ kx, ky }) => ({ kx, ky }));
    p.rings = undefined;
    again();
  }

  function latticeResult(p: Picture): void {
    if (!p.pixel) return needsScale();
    const f = fieldOf(p);
    const s = st.set;
    const rings = s.rings ? ringsAt(p, f) : [];
    const count = s.rings ? rings.length : p.spots.length;
    const where = isPattern(p) ? "the pattern" : "the transform";
    const what = s.rings ? "ring" : "spot";
    if (!isPattern(p) && shows(p) === "picture") say(`The square is transformed. Drag to choose another part, such as a single particle.${f.pattern && squareOf(p, st.parts[p.id] ?? full(p)).width === LARGEST && Math.max(p.width, p.height) > LARGEST ? ` At most ${LARGEST} pixels on a side are taken, so the rest of the picture isn\u2019t looked at. Click on it to move the square there.` : ""}`);
    if (!count) return say(s.rings ? `No clear rings were found. Click on one in ${where} to add it.` : `No clear spots were found. ${isPattern(p) ? "Click on one to add it." : "Choose a part with lattice fringes, or open the Fourier transform and click on a spot."}`);
    say(`Click on a ${what} in ${where} to remove it or on a missed one to add it.`);
    answer.append(s.rings ? ringTable(p, rings) : spotTable(p), crystalChoice(p, rings));
    report(p);
  }

  const cross = (label: string, click: () => void) => {
    const b = button("\u00d7", click, "remove");
    b.setAttribute("aria-label", label);
    return el("td", {}, b);
  };
  const compared = (d: number, plane?: Index | null, expected?: number): string[] => [plane ? planeText(plane) : "\u2014", expected ? measured(expected, 4) : "\u2014", expected ? `${d >= expected ? "+" : "\u2212"}${Math.abs(100 * (d / expected - 1)).toFixed(1)}%` : "\u2014"];

  function spotTable(p: Picture): HTMLElement {
    const { spots } = readSpots(p, st.set);
    const crystal = crystalOf(st.set);
    return table(
      ["", "d, nm", "Direction", ...(crystal ? ["Plane", "Expected, nm", "Off by"] : []), ""],
      spots.map((s, i) => el("tr", {}, ...[String(i + 1), measured(s.d, 4), `${s.angle.toFixed(1)}\u00b0`, ...(crystal ? compared(s.d, s.plane, s.expected) : [])].map((c) => el("td", {}, c)), cross(`Remove spot ${i + 1}`, () => {
        p.spots = p.spots.filter((_, j) => j !== i);
        again();
      }))),
    );
  }

  function ringTable(p: Picture, rings: number[]): HTMLElement {
    const crystal = crystalOf(st.set);
    return table(
      ["", "d, nm", ...(crystal ? ["Plane", "Expected, nm", "Off by"] : []), ""],
      readRings(p, st.set).map((r, i) => el("tr", {}, ...[String(i + 1), measured(r.d, 4), ...(crystal ? compared(r.d, r.plane, r.expected) : [])].map((c) => el("td", {}, c)), cross(`Remove ring ${i + 1}`, () => {
        p.rings = rings.filter((_, j) => j !== i);
        again();
      }))),
    );
  }

  /** The known crystals that fit best, for the user to choose from. */
  function fits(p: Picture, rings: number[]): typeof candidates.found {
    const s = st.set;
    const key = `${crystals().length} ${s.rings ? `rings ${rings.map((k) => sig(k, 6))}` : spotsKey(p)}`;
    if (candidates.key === key) return candidates.found;
    const found = s.rings
      ? identifyRings(crystals(), rings.map((k) => 1 / k)).slice(0, 6).map((r) => ({ crystal: r.crystal, text: `${r.hits} of ${rings.length} rings`, note: `distances off by ${sig(r.offD, 2)}%` }))
      : p.spots.length > 1 ? identify(crystals(), p.spots.map(spotFrom)).filter((r) => r.hits > 1).slice(0, 6).map((r) => ({ crystal: r.crystal, text: `${r.hits} of ${p.spots.length} spots`, note: `seen along ${planeText(r.zone, "[]")}, distances off by ${sig(r.offD, 2)}%, angles by ${sig(r.offAngle, 2)}\u00b0` })) : [];
    candidates = { key, found };
    return found;
  }

  function crystalChoice(p: Picture, rings: number[]): HTMLElement {
    const s = st.set;
    const best = fits(p, rings);
    const plain = (t: string) => t.replace(/[_^]\{([^{}]*)\}/g, "$1");
    const pick = choice([["", "None"], ...crystals().map((c): [string, string] => [c.name, plain(c.name)]), ["own", "Another, from its cell\u2026"]], s.crystal, "Compare with", (v) => {
      s.crystal = v;
      again();
    });
    pick.id = "crystal";
    const text = (label: string, value: string, hint: string, change: (v: string) => void) => {
      const box = el("input", { type: "text", value, placeholder: hint });
      box.onchange = () => {
        change(box.value);
        again();
      };
      return field(label, box);
    };
    const out = el("div", { className: "fields" }, field("Compare with", pick));
    if (s.crystal === "own") {
      out.append(
        text("Name", s.called, "InAs", (v) => (s.called = v)),
        text("Cell: a, b, c in \u00e5ngstr\u00f6m and \u03b1, \u03b2, \u03b3", s.cell, "6.058, or six numbers", (v) => (s.cell = v)),
        field("Lattice", choice([["P", "Primitive (P)"], ["I", "Body-centred (I)"], ["F", "Face-centred (F)"], ["C", "Base-centred (C)"], ["R", "Rhombohedral (R)"]], s.centring, "Lattice", (v) => {
          s.centring = v;
          again();
        })),
      );
      if (s.cell && !crystalOf(s)) out.append(el("p", { className: "small" }, "Give one number for a cubic cell, three for one with right angles, or all six."));
    }
    const chosen = crystalOf(s);
    if (chosen && !s.rings && p.spots.length > 1 && !solutionFor(p, s)) out.append(el("p", { className: "small" }, rich(`The spots don\u2019t fit ${chosen.name} in any direction.`)));
    if (!best.length) return out;
    const options = best.map((b) => {
      const radio = el("input", { type: "radio", name: "fits", checked: b.crystal.name === s.crystal });
      radio.onchange = () => {
        s.crystal = b.crystal.name;
        again();
        answer.querySelector<HTMLInputElement>("input[name=fits]:checked")?.focus();
      };
      return el("li", {}, el("label", { className: "check" }, radio, el("span", {}, rich(b.crystal.name), el("span", { className: "small" }, rich(` ${b.text}, ${b.note}`)))));
    });
    return el("div", { className: "fits" }, out, el("p", { className: "small" }, `Of ${crystals().length} known crystals, these fit best. Several often do, so choose the one that your sample can be.`), el("ul", {}, ...options));
  }

  /* ---------- scale ---------- */

  const UNITS: [string, string][] = [["nm", "nm"], ["um", "\u03bcm"], ["A", "\u00e5ngstr\u00f6m"], ["1/nm", "1/nm (diffraction)"], ["1/A", "1/\u00e5ngstr\u00f6m (diffraction)"]];

  function setScale(p: Picture, pixel: number | undefined, unit: Picture["unit"], from: Picture["scaleFrom"]): void {
    if (!original.has(p.id)) original.set(p.id, { pixel: p.pixel, unit: p.unit, scaleFrom: p.scaleFrom });
    // what was chosen on the pattern stays where it is on the picture
    if (p.pixel && pixel && unit === p.unit) {
      const k = unit === "1/nm" ? pixel / p.pixel : p.pixel / pixel;
      p.spots = p.spots.map((s) => ({ kx: s.kx * k, ky: s.ky * k }));
      p.rings = p.rings?.map((r) => r * k);
    } else {
      p.spots = [];
      p.rings = undefined;
      looked.delete(p);
    }
    if (unit !== p.unit) delete st.parts[`${p.id} pattern`];
    Object.assign(p, { pixel, unit, scaleFrom: from });
  }

  function scaleForm(p: Picture): void {
    const mine = ruler?.id === p.id ? ruler : null;
    const across = mine && Math.hypot(mine.b[0] - mine.a[0], mine.b[1] - mine.a[1]);
    const apply = () => {
      const v = toNm(Number(barTyped), barUnit);
      if (across && v) setScale(p, v.value / across, v.unit, "drawn");
      host.update();
    };
    const length = number(barTyped, "Length of the printed bar", (v) => {
      barTyped = v;
      apply();
    });
    length.id = "bar-length";
    form.append(
      field("Length of the printed bar", length),
      field("Unit", choice(UNITS, barUnit, "Unit of the bar", (v) => {
        barUnit = v;
        apply();
      })),
      field(`Or the size of a pixel (${isPattern(p) ? "nm\u207b\u00b9" : "nm"})`, number(p.pixel ? sig(p.pixel, 5) : "", "Size of a pixel", (v) => {
        setScale(p, positive(v), p.unit, positive(v) ? "typed" : undefined);
        host.update();
      })),
    );
    const first = original.get(p.id);
    if (first?.pixel && first.pixel !== p.pixel) form.append(button("Back to the scale in the file", () => {
      setScale(p, first.pixel, first.unit, first.scaleFrom);
      host.update();
    }));
    const same = pictures.filter((q) => q !== p && !q.pixel && q.width === p.width && q.height === p.height);
    if (p.pixel && same.length) form.append(button(`Use it for ${same.length === 1 ? "the other picture" : `${same.length} other pictures`} without a scale`, () => {
      for (const q of same) setScale(q, p.pixel, p.unit, p.scaleFrom);
      host.update();
    }));
  }

  function scaleResult(p: Picture): void {
    const mine = ruler?.id === p.id ? ruler : null;
    say("Drag along the bar that is printed on the picture, from end to end, and type its length. Zoom in first to hit the ends.");
    if (mine) say(`The line is ${sig(Math.hypot(mine.b[0] - mine.a[0], mine.b[1] - mine.a[1]), 4)} pixels long.${barTyped ? "" : " Now type the length of the bar."}`);
    if (p.pixel) say(`${{ file: "From the file", typed: "Typed in", drawn: "From the printed bar" }[p.scaleFrom ?? "file"]}: ${sig(p.pixel, 4)} ${isPattern(p) ? "nm\u207b\u00b9" : "nm"} per pixel. The whole picture is ${lengthText(p.width * p.pixel, p.unit).replace("^{-1}", "\u207b\u00b9")} wide.`);
  }

  /* ---------- how the picture is shown ---------- */

  const autos = new Map<string, Look>();
  function autoFor(p: Picture): Look {
    if (shows(p) === "pattern") return patternLook(fieldOf(p));
    if (measures(p)) return { ...heightLook(p), colors: p.look.colors };
    const had = autos.get(String(p.id));
    if (had) return had;
    const l = autoLook(p);
    autos.set(String(p.id), l);
    return l;
  }

  /** The choice to mark the part in view where another panel shows more of the picture, which only makes sense while a part is in view. */
  let placing: HTMLElement | null = null;

  function renderStyle(p: Picture): void {
    const plot = view() !== null;
    styling.replaceChildren();
    styling.hidden = plot;
    if (plot) return;
    const pattern = shows(p) === "pattern";
    const auto = autoFor(p);
    const [middle, span] = [(auto.black + auto.white) / 2, auto.white - auto.black];
    const now = () => (pattern ? (p.patternLook ?? auto) : p.look);
    const set = (l: Look) => {
      if (pattern) p.patternLook = l;
      else p.look = l;
      host.redraw();
    };
    const slider = (label: string, value: number, change: (v: number) => void) => {
      const s = el("input", { type: "range", min: "-100", max: "100", step: "1", value: String(Math.round(value)) });
      s.setAttribute("aria-label", label);
      s.oninput = () => change(Number(s.value));
      s.onchange = () => renderList(true);
      return field(label, s);
    };
    const l = now();
    const width = l.white - l.black;
    const at = { bright: ((middle - (l.black + l.white) / 2) / span) * 100, contrast: -(100 * Math.log(width / span)) / Math.log(6) };
    const move = () => {
      const w = span * 6 ** (-at.contrast / 100);
      const m = middle - (at.bright / 100) * span;
      set({ ...now(), black: m - w / 2, white: m + w / 2 });
    };
    const gamma = el("input", { type: "number", min: "0.2", max: "5", step: "0.1", value: sig(l.gamma, 2) });
    gamma.oninput = () => Number(gamma.value) > 0 && set({ ...now(), gamma: Math.min(Math.max(Number(gamma.value), 0.2), 5) });
    const colored = p.color && !pattern;
    const heights = measures(p) && !pattern;
    const zooms = el("div", { className: "segments" }, segment("\u2212", false, () => zoom(1.5)), segment("+", false, () => zoom(1 / 1.5)), segment("All", false, () => setPart(p, null)));
    zooms.children[0].setAttribute("aria-label", "Show more of the picture");
    zooms.children[1].setAttribute("aria-label", "Show a smaller part");
    for (const b of zooms.children) b.removeAttribute("aria-pressed");
    const bar = st.bar;
    const redo = (work: () => void) => {
      work();
      again();
    };
    const length = el("input", { type: "number", min: "0", step: "any", value: bar.length, placeholder: "auto" });
    length.oninput = () => {
      bar.length = length.value;
      host.redraw();
    };
    const known = p.pixel !== undefined;
    const twin = !pattern && host.others().some((o) => (o.id ?? pictures[0].id) === p.id);
    placing = twin ? check("Mark this part in the other panel", st.placed, (on) => {
      st.placed = on;
      host.redraw();
    }) : null;
    if (placing) placing.hidden = st.parts[p.id] === undefined;
    styling.append(
      el("fieldset", {}, el("legend", {}, "Part in view"), zooms),
      ...(placing ? [placing] : []),
      ...(heights ? colourForm(p, { ...helpers(), change: () => {
        host.redraw();
        renderList(true);
      } }) : []),
      ...(colored || heights ? [] : [slider("Brightness", at.bright, (v) => {
        at.bright = v;
        move();
      }), slider("Contrast", at.contrast, (v) => {
        at.contrast = v;
        move();
      }), el("div", { className: "pair" }, field("Gamma", gamma), el("button", { type: "button", className: "quiet", onclick: () => redo(() => set({ ...auto })) }, "Reset"))]),
      check("Invert", l.invert, (on) => redo(() => set({ ...now(), invert: on }))),
      ...(heights ? [check("Colour bar", st.key, (on) => redo(() => (st.key = on)))] : []),
      ...(known ? [check("Scale bar", bar.on, (on) => redo(() => (bar.on = on)))] : []),
      ...(known && bar.on
        ? [
            field(`Length of the bar (${shows(p) === "pattern" || isPattern(p) ? "nm\u207b\u00b9" : "nm"})`, length),
            field("Corner", choice([["br", "Bottom right"], ["bl", "Bottom left"], ["tr", "Top right"], ["tl", "Top left"]], bar.at, "Corner of the scale bar", (v) => {
              bar.at = v;
              host.redraw();
            })),
            field("Colour", choice([["auto", "To suit the picture"], ["white", "White"], ["black", "Black"], ["box", "Black on white"]], bar.color, "Colour of the scale bar", (v) => {
              bar.color = v;
              host.redraw();
            })),
            check("Write its length", bar.text, (on) => {
              bar.text = on;
              host.redraw();
            }),
          ]
        : []),
      ...(st.inset && !pattern && !isPattern(p) ? [field("Corner of the inset", choice([["tr", "Top right"], ["tl", "Top left"], ["br", "Bottom right"], ["bl", "Bottom left"]], st.insetAt, "Corner of the inset", (v) => {
        st.insetAt = v;
        host.redraw();
      }))] : []),
    );
  }

  /* ---------- the pointer ---------- */

  const paper = host.paper;
  type Drag = { mode: "zoom" | "move" | "line" | "circle" | "square" | "box"; from: [number, number]; to: [number, number]; screen: [number, number]; crop: Rect; far: boolean };
  let drag: Drag | null = null;

  function placeAt(e: { clientX: number; clientY: number }, crop = geometry!.crop): [number, number] {
    const g = geometry!;
    const r = paper.getBoundingClientRect();
    const [x, y] = [((e.clientX - r.left) / r.width) * g.width, ((e.clientY - r.top) / r.height) * g.height];
    return [crop.x + ((x - g.left) / (g.right - g.left)) * crop.width, crop.y + ((y - g.top) / (g.bottom - g.top)) * crop.height];
  }
  /** Pixels of the picture under one pixel of the screen. */
  const grain = () => (geometry!.crop.width * geometry!.width) / ((geometry!.right - geometry!.left) * paper.clientWidth);

  function modeOf(e: PointerEvent, p: Picture): Drag["mode"] {
    if (e.shiftKey || e.button === 1) return "move";
    if (shows(p) === "pattern") return "zoom";
    if (st.tool === "particles") return "circle";
    if (st.tool === "level" || st.tool === "area") return "box";
    if (st.tool === "distances" || st.tool === "profile" || st.tool === "scale") return "line";
    return st.tool === "lattice" && !isPattern(p) && p.pixel ? "square" : "zoom";
  }

  const boxOf = (d: Drag): Rect => ({ x: Math.min(d.from[0], d.to[0]), y: Math.min(d.from[1], d.to[1]), width: Math.abs(d.to[0] - d.from[0]), height: Math.abs(d.to[1] - d.from[1]) });
  function squareFrom(d: Drag, p: Picture): Rect {
    const side = Math.max(8, Math.min(Math.round(Math.max(Math.abs(d.to[0] - d.from[0]), Math.abs(d.to[1] - d.from[1]))), p.width, p.height));
    const at = (from: number, to: number, limit: number) => Math.min(Math.max(Math.round(to >= from ? from : from - side), 0), limit - side);
    return { x: at(d.from[0], d.to[0], p.width), y: at(d.from[1], d.to[1], p.height), width: side, height: side };
  }
  const corners = (r: Rect) => [r.x, r.y, r.x + r.width, r.y, r.x + r.width, r.y + r.height, r.x, r.y + r.height];
  function circleFrom(d: Drag): number[] {
    const [x, y] = [(d.from[0] + d.to[0]) / 2, (d.from[1] + d.to[1]) / 2];
    return around(x, y, Math.hypot(d.to[0] - d.from[0], d.to[1] - d.from[1]) / 2);
  }

  function tell(text: string | null, e?: PointerEvent): void {
    tip.hidden = !text;
    if (!text || !e) return;
    tip.replaceChildren(el("b", {}, rich(text)));
    const r = paper.getBoundingClientRect();
    const [x, y] = [e.clientX - r.left, e.clientY - r.top];
    tip.style.transform = `translate(${Math.max(0, Math.min(x + 14, r.width - tip.offsetWidth - 4))}px, ${Math.max(0, Math.min(y + 16, r.height - tip.offsetHeight - 4))}px)`;
  }

  /** What there is to say about the place under the pointer. */
  function under(p: Picture, x: number, y: number): string | null {
    const pattern = shows(p) === "pattern" || isPattern(p);
    if (pattern && p.pixel) {
      const f = fieldOf(p);
      const s = spotFrom({ kx: (x - f.centre[0]) * f.pixel, ky: (f.centre[1] - y) * f.pixel });
      return Number.isFinite(s.d) ? `d = ${measured(s.d)} nm, ${s.angle.toFixed(0)}\u00b0` : null;
    }
    if (st.tool === "particles") {
      const q = p.particles.find((o) => holds(o, x, y));
      if (q && isHeight(p)) return `${measured(heightsIn(p)[p.particles.indexOf(q)])} nm ${isDark(p) ? "deep" : "high"}${p.pixel ? `, ${sig(q.size * p.pixel)} nm wide` : ""}`;
      if (q) return p.pixel ? `${sig(q.size * p.pixel)} nm` : `${sig(q.size)} pixels`;
    }
    // what was measured there
    const [i, j] = [Math.floor(x), Math.floor(y)];
    if (measures(p) && i >= 0 && j >= 0 && i < p.width && j < p.height) return closed(`${measured(p.data[j * p.width + i])} ${p.zUnit}`.replace("-", "\u2212"));
    return null;
  }

  paper.addEventListener("pointerdown", (e) => {
    const p = current();
    if (!geometry || !p || (e.button !== 0 && e.button !== 1) || (working && st.tool === "particles")) return;
    const at = placeAt(e);
    drag = { mode: modeOf(e, p), from: at, to: at, screen: [e.clientX, e.clientY], crop: geometry.crop, far: false };
    paper.setPointerCapture(e.pointerId);
    if (e.button === 1) e.preventDefault();
  });
  paper.addEventListener("pointermove", (e) => {
    const p = current();
    if (!geometry || !p) return;
    if (!drag) return tell(under(p, ...placeAt(e)), e);
    drag.far ||= Math.hypot(e.clientX - drag.screen[0], e.clientY - drag.screen[1]) > 4;
    if (!drag.far) return;
    drag.to = placeAt(e, drag.crop);
    if (drag.mode === "move") {
      const { source } = scene(p, aspectNow());
      return setPart(p, cropFor({ ...drag.crop, x: drag.crop.x + drag.from[0] - drag.to[0], y: drag.crop.y + drag.from[1] - drag.to[1] }, aspectNow(), source.width, source.height));
    }
    const long = Math.hypot(drag.to[0] - drag.from[0], drag.to[1] - drag.from[1]);
    const color = "#7cc4ff";
    if (drag.mode === "zoom" || drag.mode === "box") overlay([{ shape: "outline", points: corners(boxOf(drag)), color }]);
    else if (drag.mode === "square") overlay([{ shape: "outline", points: corners(squareFrom(drag, p)), color }]);
    else if (drag.mode === "circle") overlay([{ shape: "outline", points: circleFrom(drag), color }]);
    else overlay([{ shape: "line", from: drag.from, to: drag.to, ends: true, color }]);
    if (drag.mode === "line" || drag.mode === "circle") tell(p.pixel && st.tool !== "scale" ? lengthText(long * p.pixel, p.unit) : `${sig(long)} pixels`, e);
    else tell(null);
  });
  paper.addEventListener("pointerup", () => {
    const [d, p] = [drag, current()];
    drag = null;
    // on a plot, the readout is not this one's
    if (!d) return;
    tell(null);
    if (!p || !geometry) return;
    if (d.far) dropped(d, p);
    else if (d.mode !== "move") clicked(p, ...d.from);
  });
  paper.addEventListener("pointercancel", () => {
    drag = null;
    tell(null);
    overlay([]);
  });
  paper.addEventListener("pointerleave", () => geometry && !drag && tell(null));
  paper.addEventListener("dblclick", () => {
    const p = current();
    // two clicks with a tool are two clicks
    if (geometry && p && (!st.tool || shows(p) === "pattern") && !(st.tool === "lattice")) setPart(p, null);
  });
  paper.addEventListener("wheel", (e) => {
    // without Ctrl the wheel scrolls the page
    if (!geometry || !e.ctrlKey) return;
    e.preventDefault();
    zoom(1.0015 ** Math.max(-300, Math.min(300, e.deltaY)), placeAt(e));
  }, { passive: false });
  paper.addEventListener("keydown", (e) => {
    if (!geometry || e.ctrlKey || e.altKey || e.metaKey) return;
    const p = current();
    const step: Record<string, [number, number]> = { ArrowLeft: [-0.1, 0], ArrowRight: [0.1, 0], ArrowUp: [0, -0.1], ArrowDown: [0, 0.1] };
    if (step[e.key]) shift(...step[e.key]);
    else if (e.key === "+" || e.key === "=") zoom(1 / 1.5);
    else if (e.key === "-") zoom(1.5);
    else if (e.key === "0" && p) setPart(p, null);
    else if (e.key === "Escape" && drag) {
      drag = null;
      overlay([]);
    } else return;
    e.preventDefault();
  });

  function dropped(d: Drag, p: Picture): void {
    const long = Math.hypot(d.to[0] - d.from[0], d.to[1] - d.from[1]);
    if (d.mode === "move") return;
    if (d.mode === "zoom") {
      const b = boxOf(d);
      const { source } = scene(p, aspectNow());
      if (Math.max(b.width, b.height) > 8 * grain()) setPart(p, cropFor({ ...b, width: Math.max(b.width, 1), height: Math.max(b.height, 1) }, aspectNow(), source.width, source.height));
      else overlay([]);
    } else if (d.mode === "box") {
      const b = boxOf(d);
      const [x, y] = [Math.max(0, Math.round(b.x)), Math.max(0, Math.round(b.y))];
      const r = { x, y, width: Math.min(p.width, Math.round(b.x + b.width)) - x, height: Math.min(p.height, Math.round(b.y + b.height)) - y };
      if (r.width < 4 || r.height < 4) return overlay([]);
      if (st.tool === "level") markFlat(p, r);
      else p.area = r;
      host.update();
    } else if (d.mode === "square") {
      p.square = squareFrom(d, p);
      moved(p);
    } else if (d.mode === "circle") {
      const q = measure(circleFrom(d), true);
      if (q) p.particles = [...p.particles.filter((o) => !holds(q, o.x, o.y)), q];
      touched.add(p.id);
      again();
    } else if (st.tool === "distances") {
      p.lines = [...p.lines, { a: d.from, b: d.to }];
      again();
    } else if (st.tool === "profile") {
      if (long >= 8) p.profile = { a: d.from, b: d.to, wide: Math.max(1, Number(st.wide) || 1) };
      host.update();
    } else if (st.tool === "scale") {
      ruler = { id: p.id, a: d.from, b: d.to };
      barTyped = "";
      again();
      root.querySelector<HTMLInputElement>("#bar-length")?.focus();
    }
  }

  function clicked(p: Picture, x: number, y: number): void {
    const near = 9 * grain();
    if (st.tool === "level" && markFlat(p, [x, y])) return host.update();
    if (st.tool === "particles" && shows(p) === "picture") {
      const hit = p.particles.find((q) => holds(q, x, y));
      if (hit) p.particles = p.particles.filter((q) => q !== hit);
      else {
        const sizes = p.particles.map((q) => q.size).sort((a, b) => a - b);
        const about = sizes[sizes.length >> 1] ?? p.found?.typical ?? Math.min(inView(p).width, inView(p).height) / 12;
        const q = particleAt(p, x, y, about, isDark(p), p.search.shape);
        if (!q) return host.problem("There is no clear edge around that place. Drag across the particle to draw a circle.");
        p.particles = [...p.particles, q];
      }
      touched.add(p.id);
      again();
    } else if (st.tool === "distances") {
      const off = (l: Picture["lines"][number]) => {
        const [dx, dy] = [l.b[0] - l.a[0], l.b[1] - l.a[1]];
        const t = Math.min(1, Math.max(0, ((x - l.a[0]) * dx + (y - l.a[1]) * dy) / (dx * dx + dy * dy || 1)));
        return Math.hypot(x - l.a[0] - t * dx, y - l.a[1] - t * dy);
      };
      const hit = p.lines.map((l) => ({ l, d: off(l) })).sort((a, b) => a.d - b.d)[0];
      if (hit && hit.d < near) {
        p.lines = p.lines.filter((l) => l !== hit.l);
        again();
      }
    } else if (st.tool === "lattice" && p.pixel) {
      if (centring && isPattern(p)) {
        p.centre = [x, y];
        p.centreBy = "hand";
        centring = false;
        return moved(p);
      }
      if (shows(p) === "picture" && !isPattern(p)) {
        const s = squareOf(p, st.parts[p.id] ?? full(p));
        const at = (v: number, limit: number) => Math.min(Math.max(Math.round(v - s.width / 2), 0), limit - s.width);
        p.square = { ...s, x: at(x, p.width), y: at(y, p.height) };
        return moved(p);
      }
      const f = fieldOf(p);
      if (st.set.rings) {
        const k = Math.hypot(x - f.centre[0], y - f.centre[1]) * f.pixel;
        const rings = ringsAt(p, f);
        const hit = rings.find((r) => Math.abs(r - k) < near * f.pixel);
        p.rings = hit ? rings.filter((r) => r !== hit) : [...rings, pickRing(f, k, near * f.pixel)].sort((a, b) => a - b);
      } else {
        const hit = p.spots.find((s) => [1, -1].some((way) => {
          const [a, b] = placeOf(f, { kx: way * s.kx, ky: way * s.ky });
          return Math.hypot(a - x, b - y) < 1.6 * near;
        }));
        const add = hit ? null : pickSpot(f, x, y, near);
        p.spots = hit ? p.spots.filter((s) => s !== hit) : add ? [...p.spots, { kx: add.kx, ky: add.ky }] : p.spots;
      }
      again();
    }
  }

  /** What the frame leaves out of a picture of another shape, where nobody has chosen a part of it. */
  function cutOff(p: Picture): string {
    const c = geometry?.crop;
    if (!c || shows(p) !== "picture" || st.parts[p.id]) return "";
    const lost = Math.round(100 * (1 - (c.width * c.height) / (p.width * p.height)));
    return lost < 2 ? "" : `The frame has another shape than this picture and cuts off ${lost}% of it, ${c.width < 0.99 * p.width ? "at the left and right" : "at the top and bottom"}. Another \u201cShape\u201d under \u201cSize and text\u201d changes that. `;
  }

  function hint(): string {
    const p = current();
    return p ? `${cutOff(p)}${howTo(p)}` : "";
  }
  function howTo(p: Picture): string {
    const more = " Shift and drag to move the picture, Ctrl and the wheel to zoom.";
    if (shows(p) === "pattern" || (isPattern(p) && st.tool === "lattice")) return `${centring ? "Click the middle of the pattern." : st.tool === "lattice" ? `Click on ${st.set.rings ? "rings" : "spots"} to add or remove them. Drag to zoom.` : "Drag to zoom."}${more}`;
    if (st.tool === "level") return `Drag a box over a part that is flat.${more}`;
    if (st.tool === "area") return `Drag a box over the part to measure.${more}`;
    if (st.tool === "particles") return `Click to add or remove a particle.${more}`;
    if (st.tool === "distances") return `Drag to measure a distance.${more}`;
    if (st.tool === "profile") return `Drag to draw the line.${more}`;
    if (st.tool === "scale") return `Drag along the printed bar.${more}`;
    if (st.tool === "lattice") return `Drag to choose the square to transform.${more}`;
    return "Drag to zoom in on a part, and double-click to see everything. Shift and drag to move the picture.";
  }

  /* ---------- for the page ---------- */

  function add(more: Micrograph[]): void {
    for (const m of more) pictures.push(asMeasured(pictureFrom(m, nextId++, autoLook(m))));
    st.id = pictures[pictures.length - more.length].id;
    st.shows = "picture";
  }

  const isRect = (v: unknown): v is Rect => typeof v === "object" && v !== null && ["x", "y", "width", "height"].every((k) => Number.isFinite((v as Record<string, unknown>)[k])) && (v as Rect).width > 0 && (v as Rect).height > 0;
  const oneOf = <T extends string>(v: string, of: readonly T[], other: T): T => (of.includes(v as T) ? (v as T) : other);
  function settingsFrom(v: unknown): Settings {
    const s = taken(settings(), v);
    return { ...s, of: oneOf(s.of, ["size", "long", "short", "lines", "height"], "size"), curve: oneOf(s.curve, ["none", "normal", "lognormal"], "none"), centring: oneOf(s.centring, ["P", "I", "F", "C", "R"], "P") };
  }

  return {
    render,
    add,
    plate,
    paint,
    overlay,
    view,
    caption,
    hint,
    /** What the panel shows, for a list of panels. */
    label(): string {
      const p = current();
      const what = p && shows(p);
      return p ? `${p.name}${what && what !== "picture" ? ` (${inText(SHOWS[what])})` : ""}` : "";
    },
    /** Which picture is on screen, and what of it, for the notes that stand on it. */
    stand(): string {
      const p = current();
      return `image ${p?.id ?? 0} ${p ? shows(p) : ""}`;
    },
    count: () => pictures.length,
    all: () => pictures,
    current,
    /** Height over width of what the panel shows, or null for a plot. */
    shape(): number | null {
      const p = current();
      if (!p || view()) return null;
      const f = shows(p) === "pattern" ? null : p;
      return f ? f.height / f.width : 1;
    },
    /** What a colour bar takes from the width and the height of a panel this wide, in points. */
    beside(width: number, fontPt: number, letter: boolean): [number, number] {
      const p = current();
      const shape = p ? p.height / p.width : 1;
      const room = roomFor(p, { widthCm: (width * 2.54) / 72, heightCm: (width * shape * 2.54) / 72, fontPt, letter: letter ? "a" : undefined });
      return [room, room && !letter ? 2 * KEY_PAD * fontPt : 0];
    },
    /** Settings from a file beside the picture. */
    tellAbout(p: Picture, about: { pixel?: number; unit?: Picture["unit"]; recorded: Picture["recorded"] }): void {
      p.recorded = { ...about.recorded, ...Object.fromEntries(Object.entries(p.recorded).filter(([, v]) => v !== undefined)) };
      if (about.pixel && !p.pixel) Object.assign(p, { pixel: about.pixel, unit: about.unit ?? "nm", scaleFrom: "file" });
    },
    /** Pictures that no panel shows yet. */
    next: (shown: Set<number | undefined>) => pictures.find((p) => !shown.has(p.id)),
    showing: (id: number) => {
      st.id = id;
    },
    swap(next?: MicrographState): MicrographState {
      const was = st;
      // a new panel looks like the one before it
      st = next ?? { ...blank(), bar: { ...was.bar }, set: { ...was.set } };
      return was;
    },
    reset(): void {
      pictures = [];
      kept.clear();
      touched.clear();
      original.clear();
      thumbs.clear();
      autos.clear();
      images.clear();
      ruler = null;
      quit();
      st = blank();
    },
    /** Take the pictures of saved work. */
    give(list: Picture[]): void {
      pictures = list;
      nextId = Math.max(nextId, ...list.map((p) => p.id + 1));
    },
    save: (whole: boolean) => structuredClone({ ...st, ...(whole && { kept: [...kept.values()] }) }),
    load(saved: unknown): void {
      st = blank();
      if (typeof saved !== "object" || saved === null) return;
      const s = saved as Record<string, unknown>;
      const { id: _i, tool: _t, parts: _p, bar, set: _s, ...plain } = st;
      Object.assign(st, taken(plain, s));
      // figures saved before there was such a mark stay as they were
      st.placed = s.placed === true;
      st.id = typeof s.id === "number" ? s.id : undefined;
      st.tool = TOOLS.find(([t]) => t === s.tool)?.[0] ?? null;
      st.shows = oneOf(st.shows, Object.keys(SHOWS) as Shows[], "picture");
      if (!/^#[\da-f]{6}$/i.test(st.tint)) st.tint = "";
      st.bar = taken(bar, s.bar);
      st.parts = Object.fromEntries(Object.entries(typeof s.parts === "object" && s.parts !== null ? s.parts : {}).filter((e): e is [string, Rect] => isRect(e[1])));
      st.set = settingsFrom(s.set);
      for (const k of Array.isArray(s.kept) ? s.kept : []) {
        const tool = TOOLS.find(([t]) => t === k?.tool)?.[0];
        if (!tool || typeof k.id !== "number") continue;
        const one: Kept = { tool, id: k.id, set: settingsFrom(k.set) };
        kept.set(keyOf(one), one);
      }
    },
    /** The measurement behind the plot that is on the figure. */
    onFigure(): Kept[] {
      const p = current();
      if (!p || !view()) return [];
      const what = shows(p);
      const tool: Tool = what === "sizes" ? (st.set.of === "lines" ? "distances" : "particles") : what === "profile" ? "profile" : what === "heights" ? "area" : "lattice";
      return [{ tool, id: p.id, set: { ...st.set, rings: what === "radial" || st.set.rings } }];
    },
    /** The answers whose plot is on the figure. */
    answers(): Report[] {
      return this.onFigure().flatMap((k) => compute(k)?.report ?? []);
    },
    /** What to write about the pictures on the figure and the measurements that were made on them. */
    written(shown: Kept[], on: Picture[]): { written: Written[]; about: Sentence[] } {
      const list = [...new Map([...kept, ...shown.map((k): [string, Kept] => [keyOf(k), k])]).values()];
      const used = new Set(on.filter((p) => pictures.includes(p)));
      const written = list.flatMap((k) => {
        const r = compute(k)?.report;
        const p = pictures.find((q) => q.id === k.id);
        if (r && p) for (const q of k.tool === "particles" || k.tool === "distances" ? pool(p, k.set) : [p]) used.add(q);
        return r ? { ...r.written, doubts: r.cautions } : [];
      });
      return { written, about: used.size ? aboutPictures([...used]) : [] };
    },
    /** What was measured on the picture, as columns. */
    sheets(letter?: string): Sheet[] {
      const p = current();
      if (!p || !["picture", "sizes"].includes(shows(p))) return [];
      const unit = p.pixel ? (isPattern(p) ? "1/nm" : "nm") : "pixels";
      const column = (label: string, values: number[]) => ({ label, color: "", dash: "", x: Float64Array.from(values, (_, i) => i + 1), y: Float64Array.from(values) });
      const s = st.set;
      const from = shows(p) === "sizes" ? pool(p, s) : [p];
      const measuredOn = from.flatMap((q): Sheet[] => {
        const j = q.pixel ?? 1;
        const named = from.length > 1 ? `${q.name}: ` : "";
        const sheet = (what: string, thing: string, values: number[], in_ = unit): Sheet => ({ series: [column(named + what, values)], xLabel: thing, yLabel: `${what} (${in_})`, letter });
        const out: Sheet[] = [];
        if (q.particles.length && !(shows(p) === "sizes" && s.of === "lines")) out.push(...(["size", "long", "short"] as const).map((o) => sheet(SIZE_NAME[o], "Particle", q.particles.map((r) => r[o] * j))), ...(isHeight(q) ? [sheet(isDark(q) ? "Depth" : "Height", "Particle", heightsIn(q), "nm")] : []), sheet("Roundness", "Particle", q.particles.map((r) => r.round), "1 for a circle"), sheet("x", "Particle", q.particles.map((r) => r.x * j)), sheet("y", "Particle", q.particles.map((r) => r.y * j)));
        if (q.lines.length && !(shows(p) === "sizes" && s.of !== "lines")) out.push(sheet("Distance", "Line", q.lines.map((l) => Math.hypot(l.b[0] - l.a[0], l.b[1] - l.a[1]) * j)));
        return out;
      });
      if (!measures(p) || (measuredOn.length && st.tool !== "area")) return measuredOn;
      if (st.tool === "area") return [roughnessSheet(pictures.filter((q) => valueLabel(q) === valueLabel(p)), letter)];
      return [valuesSheet(p, inView(p), letter)];
    },
  };
}
export type Micrographs = ReturnType<typeof createMicrographs>;
