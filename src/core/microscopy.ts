import { heldAgainst } from "./handlines";
import { doubt, type Spot } from "./fft";
import { list } from "./labels";
import { angleBetween, planeText, spacing, type Crystal, type Index, type Solution } from "./lattice";
import { heightLook, isHeight, lengthText, type Look, type Micrograph, type Pixels, type Rect } from "./micrograph";
import { leftFor, runTogether, SEARCH, type Finding, type Left, type Particle, type Search } from "./particles";
import type { Curve, Period } from "./profile";
import { plusMinus, summary, type Bell } from "./sizes";
import { CITE } from "./sources";
import { AS_RECORDED, levelled, particleHeights, roughness, whole, type Heights, type Levelled, type Levelling, type Step } from "./surface";
import type { Report, Sentence } from "./working";

/* What was measured on micrographs, with the working behind it. */

export type Stretch = { a: [number, number]; b: [number, number] };

/** A micrograph with everything that was set and measured on it. Places are in its pixels. */
export interface Picture extends Micrograph {
  id: number;
  look: Look;
  /** How its Fourier transform is shown. */
  patternLook?: Look;
  /** Without `dark`, the kind of picture decides. */
  search: Omit<Search, "dark"> & { dark?: boolean };
  particles: Particle[];
  /** What the last search left out. */
  found?: Omit<Finding, "particles">;
  /** Distances that were drawn. */
  lines: Stretch[];
  profile?: Stretch & { wide: number };
  /** The square that is transformed. */
  square?: Rect;
  /** The middle of a diffraction pattern. */
  centre?: [number, number];
  /** Glow: no position of the turned pattern stood out, so the middle of the glow around the beam had to do. */
  centreBy?: "found" | "glow" | "hand";
  /** Spots of the pattern in 1/nm from its middle; up is positive. */
  spots: { kx: number; ky: number }[];
  /** Rings that were chosen, in 1/nm from the middle. Without them, all that stand out are taken. */
  rings?: number[];
  /** What was done to measured values, such as heights, and the values before that. `data` is what came out. */
  level?: Levelling;
  raw?: Pixels;
  ground?: Omit<Levelled, "data">;
  /** The part whose roughness is measured. Left out, all of the picture. */
  area?: Rect;
}

export const pictureFrom = (m: Micrograph, id: number, look: Look): Picture => {
  const { dark: _, ...search } = SEARCH;
  return { ...m, id, look, search, particles: [], lines: [], spots: [] };
};

/** From a scanning probe: its values are measured heights, voltages and so on, and not brightness. */
export const isProbe = (p: Pick<Picture, "recorded" | "zUnit">): boolean => p.zUnit !== undefined || p.recorded.method === "AFM" || p.recorded.method === "STM";

export const PLANE: Levelling = { surface: "plane", lines: "none" };

/** Level the heights of a picture anew, always from the values as they were recorded. */
export function relevel(p: Picture, how: Levelling): void {
  const raw = p.raw ?? p.data;
  const { data, ...ground } = levelled(raw, p.width, p.height, how);
  const recorded = how.surface === "none" && how.lines === "none";
  Object.assign(p, { raw, level: how, ground, data: recorded ? raw : data });
}

/** A picture whose values were measured gets its colours, and heights lose their tilt. */
export function asMeasured(p: Picture): Picture {
  if (p.zUnit === undefined) return p;
  relevel(p, isHeight(p) ? PLANE : AS_RECORDED);
  p.look = heightLook(p);
  p.search = { ...p.search, shape: "flat" };
  return p;
}

/** Particles are dark where electrons are lost on the way through, and bright where scattered ones are collected. */
export const isDark = (p: Pick<Picture, "search" | "recorded">): boolean => p.search.dark ?? !["STEM", "SEM", "AFM", "STM"].includes(p.recorded.method ?? "");

export type SizeOf = "size" | "long" | "short" | "lines" | "height";
export const SIZE_NAME: Record<SizeOf, string> = { size: "Diameter", long: "Length", short: "Width", lines: "Distance", height: "Height" };

const tall = new WeakMap<Particle[], { data: Pixels; dark: boolean; heights: number[] }>();
/** How far each particle stands above the ground around it, or how deep each hole is. */
export function heightsIn(p: Picture): number[] {
  const dark = isDark(p);
  const had = tall.get(p.particles);
  if (had?.data === p.data && had.dark === dark) return had.heights;
  const heights = particleHeights(dark ? Float32Array.from(p.data, (v) => -v) : p.data, p.width, p.height, p.particles);
  tall.set(p.particles, { data: p.data, dark, heights });
  return heights;
}

/** The sizes on these pictures in nm. Pictures without a scale have none to give. */
export function sizesOn(pictures: Picture[], of: SizeOf): number[] {
  return pictures.flatMap((p) => {
    if (of === "height") return isHeight(p) && p.particles.length ? heightsIn(p) : [];
    if (!p.pixel || p.unit !== "nm") return [];
    const k = p.pixel;
    return of === "lines" ? p.lines.map((l) => k * Math.hypot(l.b[0] - l.a[0], l.b[1] - l.a[1])) : p.particles.map((q) => k * q[of]);
  });
}

const sig = (v: number, n = 3) => String(Number(v.toPrecision(n)));
/** A measured value, which keeps its last zeros: 0.350 says more than 0.35. */
export const measured = (v: number, n = 3): string => (Math.abs(v) < 10 ** n && Math.abs(v) >= 1e-4 ? v.toPrecision(n) : sig(v, n));
/** Numbers that are compared with each other, with the same number of decimals. */
export function alike(values: number[], digits = 3): (v: number) => string {
  const top = Math.max(...values.map(Math.abs), 1e-9);
  const decimals = Math.min(6, Math.max(0, digits - 1 - Math.floor(Math.log10(top))));
  return (v) => {
    const s = v.toFixed(decimals);
    return Number(s) === 0 ? "0" : s.replace("-", "\u2212");
  };
}
const micrographs = (pictures: Pick<Picture, "recorded" | "zUnit">[]) => {
  if (pictures.every(isProbe)) return pictures.length === 1 ? `an ${probed(pictures[0])}` : `${pictures.length} ${new Set(pictures.map((p) => p.recorded.method)).size === 1 ? (pictures[0].recorded.method ?? "AFM") : "scanning probe"} images`;
  const methods = [...new Set(pictures.map((p) => p.recorded.method ?? "electron"))];
  return `${pictures.length === 1 ? (methods[0] === "electron" ? "an electron micrograph" : `${methods[0] === "SEM" || methods[0] === "STEM" ? "an" : "a"} ${methods[0]} micrograph`) : `${pictures.length} ${methods.length === 1 ? methods[0] : "electron"} micrographs`}`;
};

/** "AFM height image", "STM phase image". */
export const probed = (p: Pick<Picture, "recorded" | "zUnit" | "channel">): string => `${p.recorded.method ?? "AFM"} ${isHeight(p) ? "height " : p.channel ? `${plainChannel(p.channel)} ` : ""}image`;
/** "Phase, backwards" is the phase, and names that are made of letters stay as they are. */
const plainChannel = (c: string): string => {
  const s = c.replace(/, backwards$/, "");
  return /^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s;
};

/** Reasons to doubt the scale itself. */
function scaleDoubts(pictures: Picture[]): string[] {
  const out: string[] = [];
  const by = (from: Picture["scaleFrom"]) => pictures.filter((p) => p.scaleFrom === from);
  if (by("typed").length) out.push("The size of a pixel was typed in, and every length depends on it.");
  if (by("drawn").length) out.push("The scale was drawn along the bar printed on the picture. Being a pixel or two off at either end changes every length by that share of the bar.");
  return out;
}

const probeScale = (p: Picture) => `The height scale of an ${p.recorded.method ?? "AFM"} is as good as its last calibration, and errors of a few percent are common. Measure a step or grating of known height with the same scanner to check it.`;
const CALIBRATION = "The scale that a microscope writes into its files is often off by a few percent, in the same direction for every picture taken with it. Compare it with a picture of a known lattice or grating before you compare sizes with those of others.";

/**
 * How far one outline is off in a crowded or grainy picture, as a share of the size. In four out of five of 82 real
 * pictures of quantum dots that were also measured by hand, it was between 0.10 and 0.15, and nothing in a picture told
 * which. Taking it off the spread made some pictures better and others worse, so it is said instead.
 */
const OUTLINE_ERROR = 0.12;

export function sizeReport(pictures: Picture[], of: SizeOf, curve: Bell): Report | null {
  const s = summary(sizesOn(pictures, of));
  if (!s) return null;
  const up = of === "height";
  // without a scale a picture has no sizes to give
  const used = pictures.filter((p) => (up || (p.pixel && p.unit === "nm")) && (of === "lines" ? p.lines.length : p.particles.length) > 0);
  const probe = used.every(isProbe);
  const holes = up && used.every(isDark);
  const [title, name] = holes ? ["Depth", "depth"] : [SIZE_NAME[of], SIZE_NAME[of].toLowerCase()];
  const thing = holes ? "hole" : "particle";
  const value = plusMinus(s.mean, s.sd);
  const pixels = [...new Set(used.flatMap((p) => (p.pixel ? sig(p.pixel, 4) : [])))];
  const byHand = used.reduce((n, p) => n + p.particles.filter((q) => q.byHand).length, 0);
  const left = (...why: Left["why"][]) => used.reduce((n, p) => n + leftFor(p.found, ...why), 0);
  const across = up ? (summary(used.flatMap((p) => p.particles.map((q) => q.size)))?.median ?? 0) : s.median / Math.max(...used.map((p) => p.pixel!));
  const searched = used.filter((p) => p.found && p.particles.some((q) => !q.byHand));
  const shapes = [...new Set(searched.map((p) => p.search.shape))];
  // crowded or grainy pictures are searched in another way than the others
  const singly = searched.filter((p) => p.found!.singly).length;
  const divided = searched.filter((p) => p.search.split).length;
  const parted = searched.every((p) => p.search.noClumps);
  /** "6 nm" when all pictures were searched with the same typed limit. */
  const typed = (which: "least" | "most"): string | undefined => {
    const all = [...new Set(searched.map((p) => (p.search[which] && p.pixel ? `${sig(p.search[which]! * p.pixel, 3)} nm` : "")))];
    return all.length === 1 ? all[0] || undefined : "the limit typed for the picture";
  };
  const [smallest, largest] = [typed("least"), typed("most")];
  const limits = [smallest && `smaller than ${smallest}`, largest && `larger than ${largest}`].filter(Boolean).join(" or ");
  const mixed = singly > 0 && singly < searched.length;
  const mended = searched.reduce((n, p) => n + (p.found!.mended ?? 0), 0);
  const ways = [
    ...(!singly || mixed ? [`To find them${mixed ? ` on ${searched.length - singly} of the pictures` : ""}, the background was subtracted, everything that differs from it by more than the noise was outlined${divided === searched.length ? ", and outlines with a waist were cut there" : divided ? `, and on ${divided} of the pictures outlines with a waist were cut there` : ". Those that touch weren\u2019t cut apart"}.${mended ? ` That went wrong for ${mended}, as it can where particles touch. ${mended === 1 ? "It was" : "They were"} outlined by the closed line along which the picture changes most from inside to outside.` : ""}`] : []),
    ...(singly ? [`${mixed ? "On the others the" : "The"} particles are crowded or the picture is grainy, so they were looked for one by one: around every spot, the closed line was taken along which the picture changes most from inside to outside. Where two of these overlapped, the clearer one was kept, and what is no clearer than the grain was left out.`] : []),
  ];
  const methods = [
    ...(!singly || mixed ? [`${thing}s on the ${probe ? "images" : "micrographs"} were outlined by their ${holes ? "depth below" : probe ? "height above" : "contrast with"} the ${holes ? "surface" : probe ? "substrate" : "background"}`, ...(divided ? [`touching ${thing}s were separated at the necks between them`] : []), ...(mended ? [`where this failed (${mended} ${thing}${mended === 1 ? "" : "s"}), the closed contour of the steepest ${probe ? "height" : "brightness"} gradient was taken as the outline`] : [])] : []),
    ...(singly ? [`each ${thing} on ${mixed ? "crowded or noisy" : "the"} ${probe ? "images" : "micrographs"} was outlined by the closed contour of the steepest ${probe ? "height" : "brightness"} gradient around it`] : []),
  ].join(", ");
  // what doesn't rise above the noise by as much as the search asks for, as a share of the usual height
  const lost = Math.min(1, Math.max(0, ...searched.map((p) => 1.4 * (3 - p.search.eager) * p.found!.grain)));
  const doubt = Math.max(0, ...searched.map((p) => p.found!.edge.doubt));
  const cv = (100 * s.sd) / s.mean;
  // the errors of outlines add to the spread of the sizes, while a height hardly depends on where the outline is
  const loose = singly > 0 && !up && of !== "lines" && s.n > 1;
  const hand = up || of === "lines" ? null : heldAgainst(used);
  const percent = (share: number) => `${sig(100 * Math.abs(share), Math.abs(share) < 0.1 ? 1 : 2)}%`;
  const less = Math.sqrt(Math.max(0, cv ** 2 - (100 * OUTLINE_ERROR) ** 2));
  const what = { size: "the diameter of a circle with the same area as its outline (area-equivalent diameter)", long: "the longest distance across its outline (maximum Feret diameter)", short: "the shortest distance across its outline (minimum Feret diameter)", lines: "the length of a line drawn across it", height: holes ? "how far its deepest point lies below the background around it" : "how far its highest point stands above the background around it" }[of];
  const steps = [
    of === "lines"
      ? `${s.n} line${s.n === 1 ? " was" : "s were"} drawn by hand on ${micrographs(used)}.`
      : `${s.n} ${thing}${s.n === 1 ? " was" : "s were"} outlined on ${micrographs(used)}${byHand ? `, ${byHand === s.n ? "all" : byHand} of them pointed out by hand` : ""}. The ${up ? name : "size"} of each is ${what}.`,
    ...(of !== "lines" && byHand < s.n ? [`${ways.join(" ")}${up ? "" : probe && shapes.every((q) => q === "flat") ? " The outlines lie at about half of the height." : ` The edge was then put where the mean profile of all edges has it, which takes the blur of the picture into account${shapes.length === 1 && shapes[0] ? (shapes[0] === "round" ? " and that round particles get thinner towards their rims" : " and that the particles are flat") : ", and the thinning of a ball towards its rim if there is any"}.`}`] : []),
    ...(up ? [`The background is the median of all heights in a ring around the ${thing}, where no other one lies. The ${holes ? "deepest" : "highest"} point is read off a curved surface through the 25 pixels around it, so that noise counts less. In ${thing}s less than 12 pixels wide it is a single pixel.`] : []),
    ...(of !== "lines" && left("cut", "clump", "small", "large", "faint")
      ? [`Left out: ${list([
          left("cut") && `${left("cut")} cut off at the edge`,
          left("clump") && `${left("clump")} that look like several particles in one${singly ? " or have no clear edge all around" : ""}`,
          left("small") && `${left("small")} smaller than ${smallest ?? "about a third of the usual size"}`,
          left("large") && `${left("large")} ${largest ? `larger than ${largest}` : "more than 2.5 times as wide as most"}`,
          left("faint") && `${left("faint")} much ${probe ? (holes ? "shallower" : "lower") : "fainter"} than the others`,
        ].filter((q) => typeof q === "string"))}.`]
      : []),
    ...(of !== "lines" && searched.length && !parted ? ["What looks like several particles in one was measured as one."] : []),
    ...(up ? [] : [`Pixels were turned into nm with ${pixels.length === 1 ? `${pixels[0]} nm per pixel` : `the scale of each picture (${list(pixels)} nm per pixel)`}.`]),
    `Mean = \u03a3d/n = ${measured(s.mean, 4)} nm. Standard deviation = \u221a(\u03a3(d \u2212 mean)^{2}/(n \u2212 1)) = ${measured(s.sd, 3)} nm, which is ${sig(cv, 2)}% of the mean.`,
    `The mean itself is known to \u00b1${sig(s.se, 2)} nm (standard deviation/\u221an), as far as chance goes.`,
    ...(hand ? [`${hand.n} of the particles also have a line drawn across them by hand. Each outline was compared with its line, along the line. On average the outlines are ${percent(hand.larger)} ${hand.larger < 0 ? "smaller" : "larger"} (\u00b1${percent(hand.se)}), and beyond that a single one is ${percent(hand.scatter)} off (standard deviation).`] : []),
    ...(curve === "lognormal" ? [`The curve is the log-normal one with the geometric mean, ${measured(s.gm, 3)} nm, and the geometric standard deviation, ${measured(s.gsd, 3)}, of the sizes.`] : curve === "normal" ? ["The curve is the normal one with this mean and standard deviation. It isn\u2019t fitted to the columns."] : []),
    ...(of === "size" && !probe ? [`Weighted by volume, the mean is ${measured(s.byVolume, 3)} nm (\u03a3d^{4}/\u03a3d^{3}). X-ray diffraction sees something closer to this, as large particles scatter most.`] : []),
  ];
  // what somebody left out on purpose needs no warning
  // and specks of a few pixels are noise
  const tiny = smallest ? 0 : used.reduce((n, p) => n + (p.found?.left ?? []).filter((q) => q.why === "small" && q.size >= 5).length, 0);
  const missed = left("faint") + tiny;
  const many = (n: number, share: number) => of !== "lines" && n >= Math.max(3, share * s.n);
  const cautions = [
    ...(many(missed, 0.05) ? [`${missed} ${left("faint") ? (probe ? (holes ? "shallower" : "lower") : "fainter") : "smaller"}${left("faint") && tiny ? " or smaller" : ""} spots weren\u2019t counted. They can be grain or dirt, but if they are ${thing}s, the mean is too large. Move the sensitivity to the right${tiny ? " and type a smallest size" : ""} to count them.`] : []),
    ...(!largest && of !== "lines" && left("large") ? [`${left("large")} large spot${left("large") === 1 ? " was" : "s were"} left out, more than 2.5 times as wide as most ${thing}s. If ${left("large") === 1 ? "it is a single one" : "they are single ones"} and not ${left("large") === 1 ? "a heap" : "heaps"}, the mean is too small. Click on ${left("large") === 1 ? "it" : "them"} to count ${left("large") === 1 ? "it" : "them"}.`] : []),
    ...(many(left("clump"), 0.1) ? [`${left("clump")} that look like several ${thing}s in one were left out. If large ones touch each other more often than small ones, the mean is too small.`] : []),
    ...(of !== "lines" && s.n < 100 ? [`${s.n} ${thing}${s.n === 1 ? " is" : "s are"} few for a size distribution. A few hundred, from several places on the ${probe ? "sample" : "grid"}, are usual.`] : []),
    ...(up && across < 8 ? [`The ${thing}s are only about ${Math.round(across)} pixels across, so their ${holes ? "deepest" : "highest"} points may lie between pixels. A scan of a smaller area would tell more.`] : []),
    ...(up ? [holes ? "The tip may be too wide to reach the bottom of narrow holes. Then they are deeper than this." : "Where particles lie close together, the tip doesn\u2019t reach the substrate between them, and they seem too low. Soft ones are pressed flat by the tip."] : []),
    ...(probe && !up && of !== "lines" ? ["The tip is felt along with the particles and makes them look wider than they are, often by 5 to 20 nm. It doesn\u2019t change how high they are, so for round particles take the height as the diameter."] : []),
    ...(!up && of !== "lines" && across < 16 ? [`The particles are only about ${Math.round(across)} pixels across, so each edge is uncertain by a good part of the size, which also makes the spread look wider. Pictures at a higher magnification would tell more.`] : []),
    ...(!probe && of !== "lines" && searched.some((p) => runTogether(p.found!.edge)) ? ["The particles lie so close together that hardly any background shows between them, and their edges can\u2019t be placed exactly. Sizes can come out up to 10% too small."] : []),
    ...(!probe && of !== "lines" && doubt > 0.025 ? [`The edges are too blurred or noisy to place them exactly, which leaves every size uncertain by about \u00b1${Math.round(100 * doubt)}%, in the same direction.${shapes.includes(undefined) ? " If you know whether the particles are round or flat, choose it under Shape." : ""}`] : []),
    ...(of !== "lines" && lost > 0.35 ? [`The picture is noisy. What is less than ${Math.round(20 * lost) * 5}% as ${probe ? (holes ? "deep" : "high") : "strong"} as most ${thing}s is lost in the grain${probe ? "" : ", and so are round particles that are smaller than the others by as much"}. If there are any, the mean is too large.`] : []),
    ...(loose && !hand
      ? [`In crowded or grainy pictures, a single outline is typically 10 to 15% too large or too small. The mean hardly suffers, but the spread comes out wider than it is. ${less > 0.4 * cv ? `The ${sig(cv, 2)}% found here may be nearer ${sig(less, 2)}%` : `The ${sig(cv, 2)}% found here is hardly more than such errors make by themselves, so the particles may be much more alike`}. For a better value, draw lines across 20 or more particles with the Distances tool, large and small ones as they come.`]
      : []),
    ...(hand && Math.abs(hand.larger) > Math.max(0.03, 2 * hand.se) ? [`The outlines are ${percent(hand.larger)} ${hand.larger < 0 ? "smaller" : "larger"} than the lines drawn by hand across the same particles, which is more than chance explains. Look at both before you trust the mean.`] : []),
    ...(hand && hand.scatter > 0.5 * (cv / 100) ? [`Single outlines are ${percent(hand.scatter)} off from the lines drawn by hand, and this makes the spread of ${sig(cv, 2)}% wider than it is. The spread of the lines is closer to the truth, if they were drawn across large and small particles as they came.`] : []),
    ...(of !== "lines" && byHand < s.n ? ["Look at the outlines before you use these numbers. Click on a wrong one to remove it and on a missed particle to add it."] : []),
    ...(up ? [] : scaleDoubts(used)),
    probe ? probeScale(used[0]) : CALIBRATION,
  ];
  const method: Sentence[] = [
    {
      text:
        of === "lines"
          ? `Distances on the ${probe ? "images" : "micrographs"} were measured manually, along lines drawn across them.`
          : `${methods[0].toUpperCase()}${methods.slice(1)}, and ${{ size: "the area-equivalent circular diameter was taken as the diameter of each", long: "the maximum Feret diameter was taken as the length of each", short: "the minimum Feret diameter was taken as the width of each", lines: "", height: `the ${name} of each was measured from the ${holes ? "surface" : "substrate"} around it to its ${holes ? "deepest" : "highest"} point` }[of]}. ${holes ? "Holes" : "Particles"} cut off by the edge of the image${searched.length && !parted ? "" : " and aggregates"} were excluded${limits ? `, as were ${thing}s ${limits}` : ""}${byHand ? `, and ${byHand} of ${s.n} outlines were added manually` : ""}.${hand ? ` Compared with lines drawn manually across ${hand.n} of the particles, the outlines were ${percent(hand.larger)} ${hand.larger < 0 ? "smaller" : "larger"} on average, with a standard deviation of ${percent(hand.scatter)} between single particles, which contributes to the standard deviation of the sizes.` : loose ? ` The standard deviation of the sizes includes the errors of single outlines, which are typically 10 to 15% on crowded or noisy ${probe ? "images" : "micrographs"}.` : ""}`,
      ...(probe && !holes && of !== "lines" && { cites: [CITE.pcc6] }),
    },
  ];
  const sources = probe && !holes && of !== "lines" ? [CITE.pcc6] : [];
  if (s.n === 1) {
    const one = `${measured(s.mean, 3)} nm`;
    return {
      results: [{ name: title, value: one, note: of === "lines" ? "" : `one ${thing}` }],
      steps: [steps[0], ...steps.filter((q) => /^(Pixels|The background) /.test(q))],
      cautions: cautions.slice(of === "lines" ? 0 : 1),
      sources,
      written: { result: `The ${of === "lines" ? "distance" : `${name} of the ${thing}`} is ${one}.`, method },
    };
  }
  return {
    results: [
      { name: `Mean ${name}`, value: `${value} nm`, note: `standard deviation, n = ${s.n}` },
      { name: "Median", value: `${measured(s.median, 3)} nm`, note: `from ${measured(s.min, 3)} to ${measured(s.max, 3)} nm` },
      { name: "Spread", value: `${sig(cv, 2)}%`, note: `standard deviation over mean${loose || (hand && hand.scatter > 0.5 * (cv / 100)) ? ", with the errors of the outlines" : ""}` },
    ],
    steps,
    cautions,
    sources,
    written: { result: `The ${of === "lines" ? "distances have a mean" : `${thing}s have a mean ${name}`} of ${value} nm (mean \u00b1 standard deviation, ~{n} = ${s.n}).`, method },
  };
}

export function periodReport(p: Picture, r: Period): Report {
  const d = r.d * p.pixel!;
  const se = r.se * p.pixel!;
  const [a, b] = [p.profile!.a, p.profile!.b];
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]) * p.pixel!;
  const value = `${measured(d, 3)} nm`;
  const probe = isProbe(p);
  return {
    results: [{ name: probe ? "Period" : "Distance from fringe to fringe", value, note: `${Math.floor(r.fringes)} ${probe ? "of them on the line" : "fringes"}${r.clear < 0.35 ? ", hard to see" : ""}` }],
    steps: [
      `The ${valueName(p)} was read along the line, ${sig(length, 3)} nm long, as the mean over a strip ${p.profile!.wide} pixels wide.`,
      "Slow changes were subtracted as a parabola. The strongest period in what is left was found with a Fourier transform, and then moved until its wave leaves the least behind.",
      `Period = ${sig(r.d, 4)} pixels \u00d7 ${sig(p.pixel!, 4)} nm = ${measured(d, 4)} nm. The noise allows \u00b1${sig(se, 1)} nm.`,
    ],
    cautions: [
      `This is the ${probe ? "period" : "distance between planes"} only if the line runs at right angles to the ${probe ? "pattern" : "fringes"}. At an angle of 10\u00b0 to that, it comes out 1.5% too long. The Lattice tool finds the direction by itself.`,
      ...(r.fringes < 8 ? [`There are few ${probe ? "periods" : "fringes"} on this line. A longer one gives a better value.`] : []),
      ...scaleDoubts([p]),
      probe ? "The scale across the picture is as good as the last calibration of the scanner, and errors of a few percent are common. A grating of known period tells." : CALIBRATION,
    ],
    sources: [],
    written: probe
      ? { result: `The pattern has a period of ${value}.`, method: [{ text: `Periods were determined from ${valueName(p)} profiles across the pattern, by Fourier transform and least-squares refinement.` }] }
      : { result: `The lattice fringe spacing is ${value}.`, method: [{ text: "Lattice fringe spacings were determined from the period of brightness profiles across the fringes, by Fourier transform and least-squares refinement." }] },
  };
}

/** What the numbers of a picture are: brightness, height, phase. */
export const valueName = (p: Pick<Picture, "recorded" | "zUnit" | "channel">): string => (!isProbe(p) ? "brightness" : isHeight(p) ? "height" : p.channel ? plainChannel(p.channel) : "signal");
/** The same with its unit, for an axis. */
export const valueLabel = (p: Pick<Picture, "recorded" | "zUnit" | "channel">): string => {
  const n = valueName(p);
  return `${n[0].toUpperCase()}${n.slice(1)}${p.zUnit ? ` (${p.zUnit})` : ""}`;
};

/* ---------- heights ---------- */

/** What was done to level a picture, for the methods text. Empty when nothing was. */
export function levellingText(how: Levelling): string {
  const flat = how.flat?.length ? "the regions marked as flat" : "the background";
  const first = { none: "", plane: `a plane fitted to ${flat} was subtracted`, bow: `a second-order polynomial surface fitted to ${flat} was subtracted`, wave: `a third-order polynomial surface fitted to ${flat} was subtracted` }[how.surface];
  const second = { none: "", match: "the scan lines were aligned by the median of the differences between neighbouring lines", level: `the scan lines were aligned to the same height of ${flat}`, slope: `a straight line fitted to ${flat} was subtracted from every scan line`, bow: `a second-order polynomial fitted to ${flat} was subtracted from every scan line` }[how.lines];
  // the same words needn't come twice
  return [first, first && how.lines !== "none" && how.flat?.length ? second.replace(flat, "these regions") : second].filter(Boolean).join(", and ");
}

/** What was taken off, for the page: the tilt in degrees, and how even the ground is now. */
export function levelNotes(p: Picture): string[] {
  const g = p.ground;
  if (!g || !p.level || (p.level.surface === "none" && p.level.lines === "none")) return [];
  const slope = p.pixel && isHeight(p) ? (180 / Math.PI) * Math.atan(Math.hypot(...g.tilt) / p.pixel) : 0;
  return [
    ...(slope > 0.0005 ? [`A tilt of ${sig(slope, 2)}\u00b0 was subtracted.`] : []),
    `${p.level.flat?.length ? "The background in the boxes" : `The background, which is ${Math.round(100 * g.ground)}% of the picture,`} lies at zero and varies by \u00b1${sig(g.spread, 2)} ${p.zUnit} (standard deviation).`,
  ];
}

/** Degrees stand right behind their number, unlike other units. */
export const closed = (s: string) => s.replace(/(\d) \u00b0/g, "$1\u00b0");
const closeUp = (r: Report): Report => ({ ...r, results: r.results.map((q) => ({ ...q, value: closed(q.value), note: q.note && closed(q.note) })), steps: r.steps.map(closed), cautions: r.cautions.map(closed), written: { result: closed(r.written.result), method: r.written.method } });

export const stepReport = (p: Picture, s: Step, c: Curve): Report => closeUp(aboutStep(p, s, c));
/** A line across a surface without a clear step or period. */
export const lineReport = (p: Picture, c: Curve): Report => closeUp(aboutLine(p, c));
/** The roughness of an area, and the levels that stand out in it. */
export const areaReport = (p: Picture, h: Heights): Report => closeUp(aboutArea(p, h));

function aboutStep(p: Picture, s: Step, c: Curve): Report {
  const value = `${measured(Math.abs(s.height), 3)} ${p.zUnit}`;
  const [a, b] = [p.profile!.a, p.profile!.b];
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]) * (p.pixel ?? 1);
  const unit = p.pixel ? "nm" : "pixels";
  const two = s.edges.length === 2;
  const kind = two ? (s.height > 0 ? "raised part" : "groove") : "step";
  const scale = isHeight(p);
  const at = s.edges.map((e) => sig(e * (p.pixel ?? 1), 3));
  return {
    results: [
      { name: two ? (s.height > 0 ? "Height" : "Depth") : "Step height", value, note: `${kind}, \u00b1${sig(s.se, 1)} ${p.zUnit} from the scatter` },
      ...(two && p.pixel ? [{ name: "Width", value: `${measured((s.edges[1] - s.edges[0]) * p.pixel, 3)} nm`, note: "from edge to edge" }] : []),
      reliefOf(p, c),
    ],
    steps: [
      `The ${valueName(p)} was read along the line, ${sig(length, 3)} ${unit} long, as the mean over a strip ${p.profile!.wide} pixel${p.profile!.wide === 1 ? "" : "s"} wide.`,
      `The ${two ? "edges are" : "edge is"} where ${two ? "two levels" : "a level on either side"} with a common slope leave the least behind: at ${list(at)} ${unit}.`,
      `Two parallel lines were fitted to the readings on ${two ? "the background on both sides and on the part between the edges" : "either side"}. Readings near ${two ? "the edges" : "the edge"} were left out, as the tip rounds ${two ? "them" : "it"} off. ${s.ground.length} readings are on ${two ? "the background" : "one level"} and ${s.top.length} on the other${two ? " level" : ""}.`,
      `The distance between the lines is ${measured(Math.abs(s.height), 4)} \u00b1 ${sig(s.se, 1)} ${p.zUnit}. ${s.slope ? `The slope that they share is ${sig(s.slope / (p.pixel ?? 1), 2).replace("-", "\u2212")} ${p.zUnit} per ${p.pixel ? "nm" : "pixel"}.` : "There is no clear slope along the line, so both were taken as level."}`,
    ],
    cautions: [
      "This is one line across one edge. Repeat it at a few places and give the mean and the spread. The levels under Roughness use all pixels in a box at once.",
      ...(two && (s.edges[1] - s.edges[0]) * (p.pixel ?? 1) < 60 && s.height < 0 ? ["A tip may be too wide to reach the bottom of a narrow groove. Then it is deeper than this."] : []),
      ...(scale && Math.abs(s.height) < 2 ? ["The first layer on another material often measures 0.3 to 1 nm more than its thickness, because water lies under it and the tip is drawn to the two materials differently. Steps from layer to layer don\u2019t have this error."] : []),
      ...(p.level && p.level.lines !== "none" && p.level.lines !== "match" ? ["The scan lines were levelled one by one. Lines with hardly any background may have been moved, so look at the picture along the line."] : []),
      ...(scale ? [probeScale(p)] : []),
    ],
    sources: [CITE.iso5436],
    written: {
      result: `The ${two && s.height > 0 ? "height of the raised part" : two ? "depth of the groove" : "step height"} is ${value}.`,
      method: [{ text: `Step heights were determined from ${valueName(p)} profiles across the edges, as the distance between two parallel lines fitted to the levels on either side, with the region next to the edge excluded.`, cites: [CITE.iso5436] }],
    },
  };
}

function reliefOf(p: Picture, c: Curve): Report["results"][number] {
  const [low, high] = [Math.min(...c.value), Math.max(...c.value)];
  return { name: "Highest minus lowest", value: `${measured(high - low, 3)} ${p.zUnit}`, note: "along the line" };
}

function aboutLine(p: Picture, c: Curve): Report {
  const r = reliefOf(p, c);
  return {
    results: [r],
    steps: [`The ${valueName(p)} was read along the line as the mean over a strip ${p.profile!.wide} pixel${p.profile!.wide === 1 ? "" : "s"} wide. There is no single clear step along it and nothing that repeats regularly.`],
    cautions: ["The longer the line, the more this grows. Roughness, over an area, says more about a surface.", ...(isHeight(p) ? [probeScale(p)] : [])],
    sources: [],
    written: { result: `The ${valueName(p)} varies by ${r.value} along the line (maximum minus minimum).`, method: [{ text: `Profiles of the ${valueName(p)} were extracted along lines on the images${p.profile!.wide > 1 ? `, averaged over a width of ${p.profile!.wide} pixels` : ""}.` }] },
  };
}

function aboutArea(p: Picture, h: Heights): Report {
  const r = roughness(p.data, p.width, p.height, p.area, isHeight(p) ? p.pixel : undefined);
  const part = whole(p.area, p.width, p.height);
  const unit = p.zUnit;
  const side = (n: number) => (p.pixel ? lengthText(n * p.pixel, p.unit) : `${n} pixels`);
  const size = `${side(part.width)} \u00d7 ${side(part.height)}`;
  const n = (q: number, digits = 3) => measured(q, digits).replace("-", "\u2212");
  const v = (q: number) => `${n(q)} ${unit}`;
  const height = isHeight(p);
  const l3 = alike(h.levels.map((l) => l.at));
  const [a, b] = h.levels.length > 1 ? [...h.levels].sort((q, w) => w.area - q.area).slice(0, 2).sort((q, w) => q.at - w.at) : [];
  const from = p.area ? "in the box" : "in the picture";
  const how = p.level && levellingText(p.level);
  return {
    results: [
      { name: "Sq", value: v(r.Sq), note: "root mean square roughness, also called Rq or RMS" },
      { name: "Sa", value: v(r.Sa), note: "mean roughness, also called Ra" },
      { name: "Sz", value: v(r.Sz), note: "highest minus lowest point" },
      ...(b ? [{ name: "Between the levels", value: v(b.at - a.at), note: `from ${l3(a.at)} to ${l3(b.at)} ${unit}, the ${h.levels.length > 2 ? "two largest" : "two"} peaks among the ${height ? "heights" : "values"}` }] : []),
    ],
    steps: [
      `All ${r.n.toLocaleString("en")} pixels ${from} were used, ${size}.${how ? ` Before that, ${how}.` : " The picture was not levelled."}`,
      `The mean ${valueName(p)} is ${n(r.mean)} ${unit}. Sa is the mean distance from it, and Sq the root of the mean squared distance. The highest point lies ${v(r.Sp)} above it (Sp) and the lowest ${v(r.Sv)} below (Sv).`,
      `Skewness Ssk = ${sig(r.Ssk, 2).replace("-", "\u2212")}: above zero, peaks stand out, and below, holes do. Kurtosis Sku = ${sig(r.Sku, 2)}: 3 for heights that follow a bell curve, and more with a few extreme ones.`,
      ...(r.Sdr !== undefined ? [`The surface is ${sig(r.Sdr, 2)}% larger than the area below it (Sdr), as far as this scan resolves it.`] : []),
      ...(h.levels.length > 1 ? [`${h.levels.length} levels stand out among the ${height ? "heights" : "values"}: ${list(h.levels.map((l) => `${l3(l.at)} ${unit} (${Math.round(l.area)}% of the area)`))}. Each is the middle of the upper half of its peak.`] : []),
    ],
    cautions: [
      "Roughness grows with the size of the area, and it depends on the levelling and the tip. Compare only pictures of the same size with the same number of points, levelled in the same way, and give the size with the value.",
      ...(p.level?.surface === "none" && height ? ["The picture isn\u2019t levelled, so the tilt of the sample counts as roughness. Use Level first."] : []),
      ...(h.levels.length > 1 ? ["The area has more than one level. For the roughness of one of them, drag a box over that alone."] : []),
      ...(p.ground && r.Sq < 1.3 * p.ground.noise ? [`Most of this is noise: neighbouring pixels differ by \u00b1${sig(p.ground.noise, 2)} ${unit} by chance.`] : []),
      ...(height ? [probeScale(p)] : []),
    ],
    sources: [CITE.iso25178],
    written: {
      result: `The root mean square roughness ~{Sq} is ${v(r.Sq)} over an area of ${size}.${b ? ` The two main levels are ${v(b.at - a.at)} apart.` : ""}`,
      method: [{ text: `The root mean square roughness ~{Sq} was calculated from the ${height ? "heights" : "values"} of all pixels in the area${b ? `, and the distance between levels from the maxima of the ${height ? "height distribution" : "distribution of the values"}` : ""}.`, cites: [CITE.iso25178] }],
    },
  };
}

/** The spots of a pattern, with the crystal that they are compared with. */
export interface Reading {
  spots: (Spot & { plane?: Index | null; expected?: number })[];
  /** The finest step of the pattern in 1/nm, for a Fourier transform. */
  step?: number;
  solution?: Solution;
}

const centreText = (p: Picture): string => ({ hand: "set by hand", glow: "taken from the glow around the beam", found: "found by turning the pattern by 180\u00b0 and laying it over itself" })[p.centreBy ?? "found"];
const glowDoubt = (p: Picture): string[] => (p.centreBy === "glow" ? ["The spots or rings were too faint to find the middle of the pattern from them, so it was taken from the glow around the beam. A beam stop can move that by a few pixels, which blurs rings and hides faint ones. Look at the cross on the picture, and set the middle by hand if it is off."] : []);

export function latticeReport(p: Picture, r: Reading): Report | null {
  if (!r.spots.length) return null;
  // planes make spots at twice and three times the distance too, which say nothing new
  const order = (q: Spot) => r.spots.some((o) => between(o, q) < 2.5 && [2, 3, 4].some((n) => Math.abs(o.d / q.d / n - 1) < 0.03));
  const own = r.spots.filter((q) => !order(q));
  const [first] = own;
  const second = own.find((q) => between(first, q) > 4);
  const transform = r.step !== undefined;
  const s = r.solution;
  const angle = second ? between(first, second) : undefined;
  const side = r.step ? 1 / r.step : 0;
  const said = own.slice(0, 4).map((q) => `${measured(q.d, 3)} nm${q.plane ? ` for ${planeText(q.plane)}` : ""}`);
  return {
    results: [
      ...own.slice(0, 3).map((q, i) => ({ name: own.length > 1 ? `Spacing ${i + 1}` : "Spacing", value: `${measured(q.d, 3)} nm`, note: q.plane ? planeText(q.plane) : "" })),
      ...(second && angle !== undefined ? [{ name: `Angle between 1 and ${own.indexOf(second) + 1}`, value: `${angle.toFixed(1)}\u00b0`, note: s && first.plane && second.plane ? `${angleOf(s, first.plane, second.plane).toFixed(1)}\u00b0 in ${s.crystal.name}` : "" }] : []),
    ],
    steps: [
      transform
        ? `A square ${sig(side, 3)} nm wide was transformed (two-dimensional Fourier transform, faded out towards its edges). Regular fringes become a pair of spots on either side of the middle.`
        : `The middle of the diffraction pattern was ${centreText(p)}.`,
      `A spot at a distance k from the middle stands for planes that are d = 1/k apart. The first is at ${sig(1 / first.d, 4)} nm^{\u22121}: d = 1/${sig(1 / first.d, 4)} = ${measured(first.d, 4)} nm.${own.length < r.spots.length ? " Spots at twice, three or four times the distance of another one belong to the same planes." : ""}`,
      ...(transform ? [`The pattern has steps of 1/${sig(side, 3)} nm. Half a step is \u00b1d^{2}/(2 \u00d7 ${sig(side, 3)} nm) = \u00b1${sig(doubt(first.d, r.step!), 1)} nm, and a larger square makes the steps finer. An error in the scale of the picture comes on top: if that is 2%, it makes \u00b1${sig(0.02 * first.d, 1)} nm.`] : []),
      ...(s ? [`${s.crystal.name}, seen along ${planeText(s.zone, "[]")}, has planes with these spacings and directions: ${s.hits} of ${s.planes.length} spots fit, with distances off by ${sig(s.offD, 2)}% and angles by ${sig(s.offAngle, 2)}\u00b0. (${s.crystal.source}.)`] : []),
    ],
    cautions: [
      ...(s && s.hits < s.planes.length ? [`${s.planes.length - s.hits} of the ${s.planes.length} spots ${s.planes.length - s.hits === 1 ? "doesn\u2019t" : "don\u2019t"} fit ${s.crystal.name}. Another crystal may explain all of them, or two may lie on top of each other.`] : []),
      ...(transform ? [] : glowDoubt(p)),
      ...(s && s.hits < 3 ? ["Two spots fit many crystals. A third one that isn\u2019t their sum or double says much more."] : []),
      ...(s ? ["Crystals with nearly the same spacings can\u2019t be told apart this way. Composition (EDX) or X-ray diffraction has to decide between them."] : []),
      ...(s && Math.abs(s.scale - 1) > 0.015 ? [`All spacings are ${sig(100 * Math.abs(s.scale - 1), 2)}% ${s.scale > 1 ? "longer" : "shorter"} than in this crystal. That can be the calibration of the microscope as well as another crystal.`] : []),
      ...scaleDoubts([p]),
      ...(s ? [] : [CALIBRATION]),
    ],
    sources: s?.crystal.source.includes("Open Database") ? [CITE.cod] : [],
    written: {
      result: `${transform ? "The Fourier transform of the lattice image" : "The electron diffraction pattern"} shows ${said.length > 1 ? "lattice spacings" : "a lattice spacing"} of ${list(said)}${!s ? "" : s.hits === s.planes.length ? `, as expected for ${s.crystal.name} along the ${planeText(s.zone, "[]")} zone axis` : `. ${s.hits} of the ${s.planes.length} spots match ${s.crystal.name} along the ${planeText(s.zone, "[]")} zone axis`}.`,
      method: [
        { text: transform ? "Lattice spacings were determined from the positions of the spots in Fourier transforms of the micrographs." : "Lattice spacings were determined from the distances of the spots from the centre of the diffraction pattern." },
        ...(s ? [{ text: `Spots were indexed with the crystal structure of ${s.crystal.name} (${s.crystal.source}).`, cites: s.crystal.source.includes("Open Database") ? [CITE.cod] : [] }] : []),
      ],
    },
  };
}

const between = (a: Spot, b: Spot): number => {
  const cos = Math.abs(a.kx * b.kx + a.ky * b.ky) / (Math.hypot(a.kx, a.ky) * Math.hypot(b.kx, b.ky));
  return (Math.acos(Math.min(1, cos)) * 180) / Math.PI;
};
const angleOf = (s: Solution, a: Index, b: Index): number => {
  const v = angleBetween(s.crystal.cell, a, b);
  return Math.min(v, 180 - v);
};

/** A ring that was measured, and the planes of a crystal that belong to it. */
export interface RingFound {
  d: number;
  plane?: Index;
  expected?: number;
}

export function ringReport(p: Picture, rings: RingFound[], crystal: Crystal | null, transform: boolean): Report | null {
  if (!rings.length) return null;
  const fit = rings.filter((r) => r.plane);
  const off = fit.length ? (100 * fit.reduce((n, r) => n + (r.d / r.expected! - 1), 0)) / fit.length : 0;
  return {
    results: rings.slice(0, 4).map((r, i) => ({ name: `Ring ${i + 1}`, value: `${measured(r.d, 3)} nm`, note: r.plane ? planeText(r.plane) : "" })),
    steps: [
      transform ? "The strength of the Fourier transform was averaged around its middle, at every distance from it." : `The brightness was averaged around the middle of the pattern, which was ${centreText(p)}, at every distance from it.`,
      `A ring at a distance k from the middle stands for planes that are d = 1/k apart. The first is at ${sig(1 / rings[0].d, 4)} nm^{\u22121}: d = ${measured(rings[0].d, 4)} nm.`,
      ...(crystal ? [`${crystal.name} accounts for ${fit.length} of ${rings.length} rings${fit.length ? `, which are ${sig(Math.abs(off), 2)}% ${off >= 0 ? "wider" : "narrower"} in d on average` : ""}. (${crystal.source}.)`] : []),
    ],
    cautions: [
      ...(crystal && fit.length < rings.length ? [`${rings.length - fit.length} of the ${rings.length} rings ${rings.length - fit.length === 1 ? "doesn\u2019t" : "don\u2019t"} fit ${crystal.name}. Another crystal may explain all of them, or the sample may hold more than one.`] : []),
      ...(transform ? [] : glowDoubt(p)),
      ...(crystal && fit.length < 3 ? ["One or two rings fit many crystals. Look for the ones that should be there and aren\u2019t."] : []),
      ...scaleDoubts([p]),
      ...(transform ? [] : ["The camera length written into the file is often off by a few percent. A pattern of gold taken on the same day settles it."]),
    ],
    sources: crystal?.source.includes("Open Database") ? [CITE.cod] : [],
    written: {
      result: `The ${transform ? "Fourier transform" : "electron diffraction pattern"} shows ${rings.length > 1 ? "rings for lattice spacings" : "a ring for a lattice spacing"} of ${list(rings.slice(0, 6).map((r) => `${measured(r.d, 3)} nm${r.plane ? ` ${planeText(r.plane)}` : ""}`))}${!crystal || !fit.length || rings.length === 1 ? "" : fit.length === rings.length ? `, as expected for ${crystal.name}` : `. ${fit.length} of the ${rings.length} rings match ${crystal.name}`}.`,
      method: [{ text: `Lattice spacings were determined from the maxima in the rotational average of the ${transform ? "Fourier transform" : "diffraction pattern"}.` }, ...(crystal ? [{ text: `Rings were indexed with the crystal structure of ${crystal.name} (${crystal.source}).`, cites: crystal.source.includes("Open Database") ? [CITE.cod] : [] }] : [])],
    },
  };
}

/** The planes of a crystal behind each ring: the strongest that fits within `tolerance`. */
export function nameRings(ds: number[], planes: { hkl: Index; d: number; strength: number }[], tolerance = 0.03): RingFound[] {
  return ds.map((d) => {
    const near = planes.filter((r) => Math.abs(r.d / d - 1) <= tolerance && r.strength > 0.003);
    const best = near.sort((a, b) => b.strength / (1 + 40 * Math.abs(b.d / d - 1)) - a.strength / (1 + 40 * Math.abs(a.d / d - 1)))[0];
    return best ? { d, plane: best.hkl, expected: best.d } : { d };
  });
}

export const expectedAt = (c: Crystal, h: Index | null | undefined): number | undefined => (h ? spacing(c.cell, h) : undefined);

/** What the methods say about how pictures were taken and shown. */
export function aboutPictures(pictures: Picture[]): Sentence[] {
  const [probes, others] = [pictures.filter(isProbe), pictures.filter((p) => !isProbe(p))];
  return [...(others.length ? aboutMicrographs(others) : []), ...(probes.length ? aboutProbes(probes) : [])];
}

function aboutProbes(pictures: Picture[]): Sentence[] {
  const out: Sentence[] = [];
  const real = pictures.filter((p) => !p.recorded.simulated);
  if (real.length < pictures.length) out.push({ text: `${real.length ? "Some of the AFM images are" : pictures.length > 1 ? "The AFM images are" : "The AFM image is"} simulated, an example that comes with Quantaplot.` });
  const seen = new Set<string>();
  for (const p of real) {
    const { method, instrument, mode, rate } = p.recorded;
    const on = instrument ? `${/^[aeiou]|^NT/i.test(instrument) ? "an" : "a"} ${instrument}${/microscope/i.test(instrument) ? "" : " microscope"}` : "[microscope]";
    seen.add(`${method ?? "AFM"} images were recorded on ${on}${method === "STM" ? " at [bias] V and [current] nA" : ` in ${mode ?? "[tapping mode]"} with [type of probe]`}, with ${p.width} points per line${rate ? ` at a scan rate of ${sig(rate, 2)} Hz` : ""}.`);
  }
  out.push(...[...seen].map((text) => ({ text })));
  if (real.length) out.push({ text: "Samples were prepared by [drop-casting a dilute dispersion onto freshly cleaved mica]." });
  const ways = [...new Set(pictures.flatMap((p) => (p.level && levellingText(p.level)) || []))];
  const [plain] = ways;
  if (ways.length === 1) out.push({ text: `To level the images, ${plain}.` });
  else if (ways.length) out.push({ text: `The images were levelled in ${["two", "three", "four"][ways.length - 2] ?? ways.length} ways: ${ways.join("; or ")}.` });
  const curved = pictures.filter((p) => p.look.gamma !== 1);
  if (curved.length) out.push({ text: `The colour scale is nonlinear, with a gamma of ${list([...new Set(curved.map((p) => sig(p.look.gamma, 2)))])}.` });
  return out;
}

function aboutMicrographs(pictures: Picture[]): Sentence[] {
  const out: Sentence[] = [];
  const real = pictures.filter((p) => !p.recorded.simulated);
  if (real.length < pictures.length) out.push({ text: `${real.length ? "Some of the micrographs are" : pictures.length > 1 ? "The micrographs are" : "The micrograph is"} simulated, an example that comes with Quantaplot.` });
  const seen = new Set<string>();
  for (const p of real) {
    const { method, instrument, voltage, detector } = p.recorded;
    const what = p.unit === "1/nm" ? "Electron diffraction patterns" : `${method ?? "[TEM or SEM]"} micrographs`;
    const on = instrument ? `${/^[aeiou]|^(?:FEI|SEM)\b/i.test(instrument) ? "an" : "a"} ${instrument}${/microscope/i.test(instrument) ? "" : " microscope"}` : "[microscope]";
    const text = `${what} were recorded on ${on} at ${voltage ? `${sig(voltage, 3)} kV` : "[voltage] kV"}${detector ? ` with ${/^[aeiou]/i.test(detector) ? "an" : "a"} ${detector}${/detector|camera/i.test(detector) ? "" : method === "TEM" || !method ? " camera" : " detector"}` : ""}.`;
    if (!seen.has(text)) out.push({ text });
    seen.add(text);
  }
  if (real.length) out.push({ text: "Samples were prepared by [drop-casting a dilute dispersion onto a carbon-coated copper grid]." });
  const curved = pictures.filter((p) => p.look.gamma !== 1);
  out.push({ text: `Brightness and contrast were adjusted uniformly over the whole of each micrograph${curved.length ? `, ${curved.length === pictures.length ? "" : "in some of them "}with a gamma of ${list([...new Set(curved.map((p) => sig(p.look.gamma, 2)))])}` : ""}.` });
  return out;
}

/** What a caption calls the sample. */
export const sampleOf = (p: Pick<Picture, "recorded" | "zUnit">): string => (!p.recorded.simulated ? "[sample]" : isProbe(p) ? "a simulated sample" : "simulated nanoparticles");

/** "TEM micrograph of [sample]. Scale bar, 50 nm." */
export function pictureCaption(p: Picture, o: { shows: "picture" | "pattern"; bar?: number; inset: boolean; /** A colour bar stands beside the picture. */ key?: boolean; /** How many particles are outlined, or "some" when others lie outside the part shown. */ outlined: number | "some"; named?: string }): string {
  const of = sampleOf(p);
  const probe = isProbe(p);
  const kind = probe ? (o.shows === "pattern" ? `Fourier transform of an ${probed(p)}` : `${probed(p)}`) : p.unit === "1/nm" ? "Electron diffraction pattern" : o.shows === "pattern" ? `Fourier transform of a ${p.recorded.method ?? "electron"} micrograph` : `${p.recorded.method ?? "Electron"} micrograph`;
  return [
    `${kind} of ${of}.`,
    o.outlined === 1 ? "The measured particle is outlined." : o.outlined ? `The ${o.outlined === "some" ? "" : `${o.outlined} `}measured particles are outlined.` : "",
    o.inset ? `The inset is the Fourier transform of the ${probe ? "image" : "micrograph"}.` : "",
    o.named ? `Spots and rings are labelled with the Miller indices of ${o.named}.` : "",
    probe && !o.key && o.shows === "picture" ? `${closed(`The colour scale spans ${sig(p.look.white - p.look.black, 3)} ${p.zUnit}`).trim()}.` : "",
    o.bar ? `Scale bar, ${lengthText(o.bar, o.shows === "pattern" ? "1/nm" : p.unit)}.` : "",
  ].filter(Boolean).join(" ");
}
