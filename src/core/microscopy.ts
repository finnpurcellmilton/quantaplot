import { doubt, type Spot } from "./fft";
import { list } from "./labels";
import { angleBetween, planeText, spacing, type Crystal, type Index, type Solution } from "./lattice";
import { lengthText, type Look, type Micrograph, type Rect } from "./micrograph";
import { SEARCH, type Finding, type Particle, type Search } from "./particles";
import type { Period } from "./profile";
import { plusMinus, summary, type Bell } from "./sizes";
import { CITE } from "./sources";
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
  centreBy?: "found" | "hand";
  /** Spots of the pattern in 1/nm from its middle; up is positive. */
  spots: { kx: number; ky: number }[];
  /** Rings that were chosen, in 1/nm from the middle. Without them, all that stand out are taken. */
  rings?: number[];
}

export const pictureFrom = (m: Micrograph, id: number, look: Look): Picture => {
  const { dark: _, ...search } = SEARCH;
  return { ...m, id, look, search, particles: [], lines: [], spots: [] };
};

/** Particles are dark where electrons are lost on the way through, and bright where scattered ones are collected. */
export const isDark = (p: Pick<Picture, "search" | "recorded">): boolean => p.search.dark ?? !(p.recorded.method === "STEM" || p.recorded.method === "SEM");

export type SizeOf = "size" | "long" | "short" | "lines";
export const SIZE_NAME: Record<SizeOf, string> = { size: "Diameter", long: "Length", short: "Width", lines: "Distance" };

/** The sizes on these pictures in nm. Pictures without a scale have none to give. */
export function sizesOn(pictures: Picture[], of: SizeOf): number[] {
  return pictures.flatMap((p) => {
    if (!p.pixel || p.unit !== "nm") return [];
    const k = p.pixel;
    return of === "lines" ? p.lines.map((l) => k * Math.hypot(l.b[0] - l.a[0], l.b[1] - l.a[1])) : p.particles.map((q) => k * q[of]);
  });
}

const sig = (v: number, n = 3) => String(Number(v.toPrecision(n)));
/** A measured value, which keeps its last zeros: 0.350 says more than 0.35. */
export const measured = (v: number, n = 3): string => (Math.abs(v) < 10 ** n && Math.abs(v) >= 1e-4 ? v.toPrecision(n) : sig(v, n));
const micrographs = (pictures: Pick<Picture, "recorded">[]) => {
  const methods = [...new Set(pictures.map((p) => p.recorded.method ?? "electron"))];
  return `${pictures.length === 1 ? (methods[0] === "electron" ? "an electron micrograph" : `${methods[0] === "SEM" || methods[0] === "STEM" ? "an" : "a"} ${methods[0]} micrograph`) : `${pictures.length} ${methods.length === 1 ? methods[0] : "electron"} micrographs`}`;
};

/** Reasons to doubt the scale itself. */
function scaleDoubts(pictures: Picture[]): string[] {
  const out: string[] = [];
  const by = (from: Picture["scaleFrom"]) => pictures.filter((p) => p.scaleFrom === from);
  if (by("typed").length) out.push("The size of a pixel was typed in, and every length depends on it.");
  if (by("drawn").length) out.push("The scale was drawn along the bar printed on the picture. Being a pixel or two off at either end changes every length by that share of the bar.");
  return out;
}

const CALIBRATION = "The scale that a microscope writes into its files is often off by a few percent, in the same direction for every picture taken with it. Compare it with a picture of a known lattice or grating before you compare sizes with those of others.";

export function sizeReport(pictures: Picture[], of: SizeOf, curve: Bell): Report | null {
  const s = summary(sizesOn(pictures, of));
  if (!s) return null;
  const used = pictures.filter((p) => (of === "lines" ? p.lines.length : p.particles.length) > 0);
  const name = SIZE_NAME[of].toLowerCase();
  const value = plusMinus(s.mean, s.sd);
  const pixels = [...new Set(used.map((p) => sig(p.pixel!, 4)))];
  const byHand = used.reduce((n, p) => n + p.particles.filter((q) => q.byHand).length, 0);
  const left = used.reduce((a, p) => ({ cut: a.cut + (p.found?.cut ?? 0), clumps: a.clumps + (p.found?.clumps ?? 0) }), { cut: 0, clumps: 0 });
  const across = s.median / Math.max(...used.map((p) => p.pixel!));
  const searched = used.filter((p) => p.found && p.particles.some((q) => !q.byHand));
  const shapes = [...new Set(searched.map((p) => p.search.shape))];
  // crowded or grainy pictures are searched in another way than the others
  const singly = searched.filter((p) => p.found!.singly).length;
  const mixed = singly > 0 && singly < searched.length;
  const mended = searched.reduce((n, p) => n + (p.found!.mended ?? 0), 0);
  const ways = [
    ...(!singly || mixed ? [`To find them${mixed ? ` on ${searched.length - singly} of the pictures` : ""}, the background was taken off, everything that differs from it by more than the noise was outlined, and outlines with a waist were cut there.${mended ? ` That went wrong for ${mended}, as it can where particles touch. ${mended === 1 ? "It was" : "They were"} outlined by the closed line along which the picture changes most from inside to outside.` : ""}`] : []),
    ...(singly ? [`${mixed ? "On the others the" : "The"} particles are crowded or the picture is grainy, so they were looked for one by one: around every spot, the closed line was taken along which the picture changes most from inside to outside. Where two of these overlapped, the clearer one was kept, and what is no clearer than the grain was left out.`] : []),
  ];
  const methods = [
    ...(!singly || mixed ? ["the outlines of particles on the micrographs were found from their contrast with the background, touching particles were divided at their waists", ...(mended ? [`where this failed (${mended} of them), the closed line around the particle along which the brightness changes most was taken`] : [])] : []),
    ...(singly ? [`${mixed ? "in crowded or grainy pictures each particle" : "each particle on the micrographs"} was outlined by the closed line around it along which the brightness changes most`] : []),
  ].join(", ");
  const doubt = Math.max(0, ...searched.map((p) => p.found!.edge.doubt));
  const cv = (100 * s.sd) / s.mean;
  const what = { size: "the diameter of a circle with the same area as its outline", long: "the longest distance across its outline", short: "the shortest distance across its outline", lines: "the length of a line drawn across it" }[of];
  const steps = [
    of === "lines"
      ? `${s.n} line${s.n === 1 ? " was" : "s were"} drawn by hand on ${micrographs(used)}.`
      : `${s.n} particle${s.n === 1 ? " was" : "s were"} outlined on ${micrographs(used)}${byHand ? `, ${byHand === s.n ? "all" : byHand} of them pointed out by hand` : ""}. The size of each is ${what}.`,
    ...(of !== "lines" && byHand < s.n ? [`${ways.join(" ")} The edge was then put where the mean profile of all edges has it, which takes the blur of the picture into account${shapes.length === 1 && shapes[0] ? (shapes[0] === "round" ? " and that round particles get thinner towards their rims" : " and that the particles are flat") : ", and the thinning of a ball towards its rim if there is any"}.`] : []),
    ...(of !== "lines" && left.cut + left.clumps ? [`Left out: ${[left.cut && `${left.cut} cut off by the edge of the picture`, left.clumps && `${left.clumps} that look like several particles in one${singly ? " or have no clear edge all around" : ""}`].filter(Boolean).join(" and ")}.`] : []),
    `Pixels were turned into nm with ${pixels.length === 1 ? `${pixels[0]} nm per pixel` : `the scale of each picture (${list(pixels)} nm per pixel)`}.`,
    `Mean = \u03a3d/n = ${measured(s.mean, 4)} nm. Standard deviation = \u221a(\u03a3(d \u2212 mean)^{2}/(n \u2212 1)) = ${measured(s.sd, 3)} nm, which is ${sig(cv, 2)}% of the mean.`,
    `The mean itself is known to \u00b1${sig(s.se, 2)} nm (standard deviation/\u221an), as far as chance goes.`,
    ...(curve === "lognormal" ? [`The curve is the log-normal one with the geometric mean, ${measured(s.gm, 3)} nm, and the geometric standard deviation, ${measured(s.gsd, 3)}, of the sizes.`] : curve === "normal" ? ["The curve is the normal one with this mean and standard deviation. It isn\u2019t fitted to the columns."] : []),
    ...(of === "size" ? [`Weighted by volume, the mean is ${measured(s.byVolume, 3)} nm (\u03a3d^{4}/\u03a3d^{3}). X-ray diffraction sees something closer to this, as large particles scatter most.`] : []),
  ];
  const cautions = [
    ...(of !== "lines" && s.n < 100 ? [`${s.n} particle${s.n === 1 ? " is" : "s are"} few for a size distribution. A few hundred, from several places on the grid, are usual.`] : []),
    ...(of !== "lines" && across < 16 ? [`The particles are only about ${Math.round(across)} pixels across, so each edge is uncertain by a good part of the size, which also makes the spread look wider. Pictures at a higher magnification would tell more.`] : []),
    ...(of !== "lines" && doubt > 0.025 ? [`The edges are too blurred or noisy to place them exactly, which leaves every size uncertain by about \u00b1${Math.round(100 * doubt)}%, in the same direction.${shapes.includes(undefined) ? " If you know whether the particles are round or flat, choose it under Shape." : ""}`] : []),
    ...(of !== "lines" && searched.some((p) => p.found!.grain > 0.15) ? ["The picture is noisy. Small particles may have been missed, which makes the mean too large."] : []),
    ...(of !== "lines" && singly ? ["In a crowded or grainy picture, a single outline can easily be 20% off. The mean is more reliable than the spread, which comes out wider than it is."] : []),
    ...(of !== "lines" && byHand < s.n ? ["Look at the outlines before you use these numbers. Click on a wrong one to remove it and on a missed particle to add it."] : []),
    ...scaleDoubts(used),
    CALIBRATION,
  ];
  const method: Sentence[] = [
    {
      text:
        of === "lines"
          ? "Distances on the micrographs were measured along lines drawn by hand."
          : `${methods[0].toUpperCase()}${methods.slice(1)}, and ${what} was taken as ${{ size: "the diameter", long: "the length", short: "the width", lines: "" }[of]} of each. Particles cut off by the edge of a picture and clumps were left out${byHand ? `, and ${byHand} of ${s.n} outlines were added by hand` : ""}.`,
    },
  ];
  if (s.n === 1) {
    const one = `${measured(s.mean, 3)} nm`;
    return {
      results: [{ name: SIZE_NAME[of], value: one, note: of === "lines" ? "" : "one particle" }],
      steps: [steps[0], steps.find((q) => q.startsWith("Pixels"))!],
      cautions: cautions.slice(of === "lines" ? 0 : 1),
      sources: [],
      written: { result: `The ${of === "lines" ? "distance" : `${name} of the particle`} is ${one}.`, method },
    };
  }
  return {
    results: [
      { name: `Mean ${name}`, value: `${value} nm`, note: `standard deviation, n = ${s.n}` },
      { name: "Median", value: `${measured(s.median, 3)} nm`, note: `from ${measured(s.min, 3)} to ${measured(s.max, 3)} nm` },
      { name: "Spread", value: `${sig(cv, 2)}%`, note: "standard deviation over mean" },
    ],
    steps,
    cautions,
    sources: [],
    written: { result: `The ${of === "lines" ? "distances have a mean" : `particles have a mean ${name}`} of ${value} nm (mean \u00b1 standard deviation, n = ${s.n}).`, method },
  };
}

export function periodReport(p: Picture, r: Period): Report {
  const d = r.d * p.pixel!;
  const se = r.se * p.pixel!;
  const [a, b] = [p.profile!.a, p.profile!.b];
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]) * p.pixel!;
  const value = `${measured(d, 3)} nm`;
  return {
    results: [{ name: "Distance from fringe to fringe", value, note: `${Math.floor(r.fringes)} fringes${r.clear < 0.35 ? ", hard to see" : ""}` }],
    steps: [
      `The brightness was read along the line, ${sig(length, 3)} nm long, as the mean over a strip ${p.profile!.wide} pixels wide.`,
      "Slow changes were taken off with a parabola. The strongest period in what is left was found with a Fourier transform, and then moved until its wave leaves the least behind.",
      `Period = ${sig(r.d, 4)} pixels \u00d7 ${sig(p.pixel!, 4)} nm = ${measured(d, 4)} nm. The noise allows \u00b1${sig(se, 1)} nm.`,
    ],
    cautions: [
      "This is the distance between planes only if the line runs at right angles to the fringes. At an angle of 10\u00b0 to that, it comes out 1.5% too long. The Lattice tool finds the direction by itself.",
      ...(r.fringes < 8 ? ["There are few fringes on this line. A longer one gives a better value."] : []),
      ...scaleDoubts([p]),
      CALIBRATION,
    ],
    sources: [],
    written: { result: `The lattice fringes are ${value} apart.`, method: [{ text: "Fringe spacings were taken from the period of the brightness along a line across the fringes." }] },
  };
}

/** The spots of a pattern, with the crystal that they are compared with. */
export interface Reading {
  spots: (Spot & { plane?: Index | null; expected?: number })[];
  /** The finest step of the pattern in 1/nm, for a Fourier transform. */
  step?: number;
  solution?: Solution;
}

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
  const off = (d: number) => (r.step ? doubt(d, r.step) : undefined);
  const side = r.step ? 1 / r.step : 0;
  const said = own.slice(0, 4).map((q) => `${measured(q.d, 3)} nm${q.plane ? ` for ${planeText(q.plane)}` : ""}`);
  return {
    results: [
      ...own.slice(0, 3).map((q, i) => ({ name: own.length > 1 ? `Spacing ${i + 1}` : "Spacing", value: `${measured(q.d, 3)} nm`, note: [q.plane && planeText(q.plane), off(q.d) && `\u00b1${sig(off(q.d)!, 1)}`].filter(Boolean).join(", ") })),
      ...(second && angle !== undefined ? [{ name: `Angle between 1 and ${own.indexOf(second) + 1}`, value: `${angle.toFixed(1)}\u00b0`, note: s && first.plane && second.plane ? `${angleOf(s, first.plane, second.plane).toFixed(1)}\u00b0 in ${s.crystal.name}` : "" }] : []),
    ],
    steps: [
      transform
        ? `A square ${sig(side, 3)} nm wide was transformed (two-dimensional Fourier transform, faded out towards its edges). Regular fringes become a pair of spots on either side of the middle.`
        : `The middle of the diffraction pattern was ${p.centreBy === "hand" ? "set by hand" : "found by turning the pattern by 180\u00b0 and laying it over itself"}.`,
      `A spot at a distance k from the middle stands for planes that are d = 1/k apart. The first is at ${sig(1 / first.d, 4)} nm^{\u22121}: d = 1/${sig(1 / first.d, 4)} = ${measured(first.d, 4)} nm.${own.length < r.spots.length ? " Spots at twice, three or four times the distance of another one belong to the same planes." : ""}`,
      ...(transform ? [`The pattern has steps of 1/${sig(side, 3)} nm, so a spacing is known to about half a step: \u00b1d^{2}/(2 \u00d7 ${sig(side, 3)} nm) = \u00b1${sig(off(first.d)!, 1)} nm. A larger square makes the steps finer.`] : []),
      ...(s ? [`${s.crystal.name}, seen along ${planeText(s.zone, "[]")}, has planes with these spacings and directions: ${s.hits} of ${s.planes.length} spots fit, with distances off by ${sig(s.offD, 2)}% and angles by ${sig(s.offAngle, 2)}\u00b0. (${s.crystal.source}.)`] : []),
    ],
    cautions: [
      ...(s && s.hits < 3 ? ["Two spots fit many crystals. A third one that isn\u2019t their sum or double says much more."] : []),
      ...(s ? ["Crystals with nearly the same spacings can\u2019t be told apart this way. Composition (EDX) or X-ray diffraction has to decide between them."] : []),
      ...(s && Math.abs(s.scale - 1) > 0.015 ? [`All spacings are ${sig(100 * Math.abs(s.scale - 1), 2)}% ${s.scale > 1 ? "longer" : "shorter"} than in this crystal. That can be the calibration of the microscope as well as another crystal.`] : []),
      ...scaleDoubts([p]),
      ...(s ? [] : [CALIBRATION]),
    ],
    sources: s?.crystal.source.includes("Open Database") ? [CITE.cod] : [],
    written: {
      result: `${transform ? "The Fourier transform of the lattice image" : "The electron diffraction pattern"} shows spacings of ${list(said)}${s ? `, as expected for ${s.crystal.name} seen along ${planeText(s.zone, "[]")}` : ""}.`,
      method: [
        { text: transform ? "Lattice spacings were taken from the positions of the spots in Fourier transforms of the micrographs." : "Lattice spacings were taken from the distances of the spots from the middle of the diffraction pattern." },
        ...(s ? [{ text: `They were compared with the structure of ${s.crystal.name} (${s.crystal.source}).`, cites: s.crystal.source.includes("Open Database") ? [CITE.cod] : [] }] : []),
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
      transform ? "The strength of the Fourier transform was averaged around its middle, at every distance from it." : `The brightness was averaged around the middle of the pattern, which was ${p.centreBy === "hand" ? "set by hand" : "found by turning the pattern by 180\u00b0 and laying it over itself"}, at every distance from it.`,
      `A ring at a distance k from the middle stands for planes that are d = 1/k apart. The first is at ${sig(1 / rings[0].d, 4)} nm^{\u22121}: d = ${measured(rings[0].d, 4)} nm.`,
      ...(crystal ? [`${crystal.name} accounts for ${fit.length} of ${rings.length} rings${fit.length ? `, which are ${sig(Math.abs(off), 2)}% ${off >= 0 ? "wider" : "narrower"} in d on average` : ""}. (${crystal.source}.)`] : []),
    ],
    cautions: [
      ...(crystal && fit.length < 3 ? ["One or two rings fit many crystals. Look for the ones that should be there and aren\u2019t."] : []),
      ...scaleDoubts([p]),
      ...(transform ? [] : ["The camera length written into the file is often off by a few percent. A pattern of gold taken on the same day settles it."]),
    ],
    sources: crystal?.source.includes("Open Database") ? [CITE.cod] : [],
    written: {
      result: `The ${transform ? "Fourier transform" : "electron diffraction pattern"} shows rings at ${list(rings.slice(0, 6).map((r) => `${measured(r.d, 3)} nm${r.plane ? ` ${planeText(r.plane)}` : ""}`))}${crystal && fit.length > 1 ? `, as expected for ${crystal.name}` : ""}.`,
      method: [{ text: `Lattice spacings were taken from the rings in the mean of the ${transform ? "Fourier transform" : "diffraction pattern"} around its middle.` }, ...(crystal ? [{ text: `They were compared with the structure of ${crystal.name} (${crystal.source}).`, cites: crystal.source.includes("Open Database") ? [CITE.cod] : [] }] : [])],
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

/** What the methods say about how micrographs were taken and shown. */
export function aboutPictures(pictures: Picture[]): Sentence[] {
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
  out.push({ text: `Brightness and contrast were adjusted over the whole of each picture${curved.length ? `, ${curved.length === pictures.length ? "" : "in some of them "}with a gamma of ${list([...new Set(curved.map((p) => sig(p.look.gamma, 2)))])}` : ""}.` });
  return out;
}

/** "TEM micrograph of [sample]. Scale bar, 50 nm." */
export function pictureCaption(p: Picture, o: { shows: "picture" | "pattern"; bar?: number; inset: boolean; /** How many particles are outlined, or "some" when others lie outside the part shown. */ outlined: number | "some"; named?: string }): string {
  const of = p.recorded.simulated ? "simulated quantum dots" : "[sample]";
  const kind = p.unit === "1/nm" ? "Electron diffraction pattern" : o.shows === "pattern" ? `Fourier transform of a ${p.recorded.method ?? "electron"} micrograph` : `${p.recorded.method ?? "Electron"} micrograph`;
  return [
    `${kind} of ${of}.`,
    o.outlined ? `The ${o.outlined === "some" ? "" : `${o.outlined} `}particles that were measured are outlined.` : "",
    o.inset ? "The inset is the Fourier transform of the picture." : "",
    o.named ? `Spots and rings are named after planes of ${o.named}.` : "",
    o.bar ? `Scale bar, ${lengthText(o.bar, o.shows === "pattern" ? "1/nm" : p.unit)}.` : "",
  ].filter(Boolean).join(" ");
}
