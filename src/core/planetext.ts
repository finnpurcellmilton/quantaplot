import type { Dosy } from "./dosy";
import { italicNote, italics } from "./ink";
import { KIND_NAME, list, lowered } from "./labels";
import { nucleusText } from "./nmr";
import { onlySizes, type Plane } from "./plane";
import { SOLVENT } from "./shifts";
import { CITE } from "./sources";
import type { Recorded, Spectrum } from "./types";
import type { Sentence } from "./working";

/* What captions, methods and the list say about two-dimensional NMR spectra and about diffusion. */

type Known = Pick<Spectrum, "name" | "kind" | "recorded" | "plane" | "dosy">;

const unique = <T>(a: T[]): T[] => [...new Set(a)];
const solventText = (s: string | undefined, gap: string): string => (s ? (SOLVENT[s]?.text ?? s) : gap);
const either = (all: (string | undefined)[]): string => (all.every((v) => v !== undefined) ? unique(all).join(" or ") : "");
const an = (name: string) => `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name}`;

/** "^{1}H,^{13}C HSQC", "^{1}H,^{1}H COSY", "^{1}H DOSY" */
export function sortText(t: Pick<Known, "plane" | "dosy">): string {
  if (t.dosy) return `${nucleusText(t.dosy.nucleus)} DOSY`;
  const { nuclei, sort } = t.plane!;
  return `${nuclei.map(nucleusText).join(",")} ${sort === "2D" ? "correlation" : sort}`;
}

/** What a spectrum is, for the list: "HSQC, 500 MHz, CDCl₃". */
export function planeInShort(t: Pick<Known, "plane" | "dosy">): string {
  const [mhz, solvent, sort] = t.plane ? [t.plane.mhz[0], t.plane.solvent, t.plane.sort === "2D" ? `2D ${t.plane.nuclei.map(nucleusText).join(",")}` : t.plane.sort] : [t.dosy!.mhz, t.dosy!.solvent, "DOSY"];
  return [sort, mhz > 0 && `${Math.round(mhz)} MHz`, solvent && solventText(solvent, "")].filter(Boolean).join(", ");
}

/** The names of traces, with the experiment or what was measured behind those that are called the same, as all of one sample often are. */
export function namesApart(traces: Known[]): string[] {
  return traces.map((t) => {
    const twins = traces.filter((o) => o !== t && o.name === t.name);
    const what = t.dosy ? "DOSY" : t.plane ? t.plane.sort : twins.some((o) => o.kind !== t.kind) ? KIND_NAME[t.kind].replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase()) : "";
    return twins.length && what ? `${t.name}, ${what}` : t.name;
  });
}

/** The same for the key of a figure, where a name that all of them have says nothing. */
export function keyNames(traces: Known[]): string[] {
  const kinds = traces.map((t) => (t.dosy ? "DOSY" : t.plane?.sort ?? ""));
  const alike = traces.length > 1 && traces.every((t) => t.name === traces[0].name) && unique(kinds).length === traces.length && !kinds.includes("");
  return alike ? kinds : namesApart(traces);
}

/** The first sentence of a caption. */
export function planeCaption(traces: Known[], gaps: { sample: string; medium: string }): string {
  const about = traces.map((t) => (t.plane ? { mhz: t.plane.mhz[0], solvent: t.plane.solvent } : { mhz: t.dosy!.mhz, solvent: t.dosy!.solvent }));
  const fields = unique(about.filter((a) => a.mhz > 0).map((a) => Math.round(a.mhz)));
  const simulated = traces.length > 0 && traces.every((t) => t.recorded?.simulated);
  const of = simulated ? unique(traces.map((t) => t.name.replace(/ \(simulated\)$/, "").replace(/^.*? of /, ""))).map(lowered).join(" and ") : gaps.sample;
  return `${list(unique(traces.map(sortText)))} spectr${traces.length > 1 ? "a" : "um"} of ${of} in ${list(unique(about.map((a) => solventText(a.solvent, gaps.medium))))}${fields.length ? ` (${fields.join(" and ")} MHz${simulated ? ", simulated" : ""})` : ""}.`;
}

/** How the spectra were recorded: one sentence for each kind and instrument. */
export function planeRecorded(traces: Known[], gap: string): Sentence[] {
  const key = (t: Known) => `${sortText(t)} ${t.recorded?.instrument}`;
  return unique(traces.map(key)).flatMap((k): Sentence[] => {
    const mine = traces.filter((t) => key(t) === k);
    const r = mine.map((t): Recorded => t.recorded ?? {});
    const about = mine.map((t) => t.plane ?? t.dosy!);
    const mhz = unique(about.map((a) => (Array.isArray(a.mhz) ? a.mhz[0] : a.mhz)).map((v) => (v > 0 ? String(Math.round(v)) : "[frequency]"))).join(" and ");
    const scans = unique(r.flatMap((q) => q.scans ?? []));
    const pulses = either(r.map((q) => q.pulses));
    const wait = either(r.map((q) => q.wait));
    const rows = mine.map((t) => t.recorded?.increments ?? (t.plane?.fid && t.plane.fid.re.length / t.plane.fid.points)).filter((v): v is number => v !== undefined);
    const shares = unique(r.flatMap((q) => q.sampled ?? []));
    const of = mine[0].dosy ? `of the ${unique(mine.map((t) => t.dosy!.gradients.length)).join(" or ")} gradient strengths` : rows.length === mine.length ? `of the ${unique(rows).join(" or ")} increments` : "increment";
    const settings = [
      scans.length > 0 && `${scans.join(" or ")} scan${scans.length === 1 && scans[0] === 1 ? "" : "s"} for each ${of}`,
      shares.length > 0 && `non-uniform sampling of ${shares.join(" or ")}% of all increments`,
      pulses && `the pulse program ${pulses}`,
      wait && `${wait} between scans`,
    ].filter(Boolean) as string[];
    const name = r[0].instrument;
    return [{ text: `${sortText(mine[0])} spectra were recorded at ${mhz} MHz and ${either(r.map((q) => q.temperature)) || "[temperature]"} on ${name ? `${an(name)}${name.includes("[") ? "" : " spectrometer"}` : "[instrument]"} in ${unique(about.map((a) => solventText(a.solvent, gap))).join(" or ")}${settings.length ? `, with ${list(settings)}` : ""}.` }];
  });
}

function planeSteps(p: Plane, r: Recorded = {}): string[] {
  const { how, fid } = p;
  const own = how.from === "signal" && fid;
  const done = !own ? "" : fid.mode === "size"
    ? "a squared-sine window function in both dimensions, zero-filled and Fourier transformed. The spectrum is shown in magnitude mode"
    : onlySizes(p.sort)
      ? "a squared-sine window function in the direct dimension and a squared-cosine window function in the indirect dimension, zero-filled and Fourier transformed. The spectrum was phase-corrected in the indirect dimension and is shown in magnitude mode in the direct dimension"
      : "a squared-cosine window function in both dimensions, zero-filled, Fourier transformed and phase-corrected";
  return [
    own ? `The data were multiplied by ${done}.` : r.simulated ? "" : `The data were processed with ${r.software ?? "[software]"}.`,
    how.even ? "The spectrum was symmetrised about its diagonal by keeping the smaller of each two mirrored values." : "",
  ].filter(Boolean);
}

/** The equation and the numbers that go into it, for diffusion. */
export function dosySteps(d: Dosy): Sentence[] {
  const { how } = d;
  const ms = (s: number) => `${Number((s * 1e3).toPrecision(4))} ms`;
  const kind = `${d.way === "single" ? "single" : "bipolar pairs of"} ${d.shape === "sine" ? "half-sine" : "rectangular"} gradient pulses`;
  const known = (k: "pulse" | "wait", gap: string) => (d.unknown?.includes(k) ? gap : ms(d[k]));
  // a usual strength that stands in for one that the file doesn't say is no measurement
  const strong = d.guessed && how.strength === undefined;
  const g = d.gradients.map((v) => Math.abs(v) * (how.strength ?? 1) * 100).sort((a, b) => a - b);
  return [
    { text: `The FIDs were ${how.broaden > 0 ? `multiplied by an exponential window function (line broadening ${how.broaden} Hz) and ` : ""}Fourier transformed. The spectra were phase-corrected with the same phase${how.flat ? ", and a polynomial baseline was subtracted from each" : ""}.` },
    { text: `Diffusion coefficients ~{D} were obtained from fits of the Stejskal\u2013Tanner equation, ${italics("I = I_{0} exp(\u2212D(\u03b3g\u03b4)^{2}~{\u0394}\u2032)")}, to the ${d.gradients.length} spectra, with gradient strengths ~{g} from ${strong ? "[weakest]" : g[0].toFixed(1)} to ${strong ? "[strongest]" : g[g.length - 1].toFixed(1)} G/cm (mean over the pulse), a ${d.way === "bipolar" ? "total " : ""}gradient pulse length ~{\u03b4} of ${known("pulse", "[pulse length]")} and a diffusion time ~{\u0394} of ${known("wait", "[diffusion time]")}. ~{\u0394}\u2032 is ~{\u0394} corrected for the finite length of ${kind}.`, cites: [CITE.stejskal, CITE.sinnaeve] },
    ...(how.scaledBy ? [{ text: `The gradients were calibrated with ${italicNote(how.scaledBy)}.`, ...(how.scaledBy.startsWith("HDO") && { cites: [CITE.mills] }) }] : []),
  ];
}

/** How the shifts were set. */
const placed = (t: Known): string => {
  const { by } = (t.plane ?? t.dosy!).how;
  return by ? `Chemical shifts are given relative to ${by}.` : t.recorded?.simulated ? "" : "Chemical shifts are given in ppm relative to [reference].";
};

/** What was done to the recorded signals. */
export function planeTreated(traces: Known[]): Sentence[] {
  const out: Sentence[] = [];
  const key = (s: Sentence[]) => s.map((q) => q.text).join(" ");
  const say = (said: Sentence[][]) => {
    for (const text of unique(said.map(key)).filter(Boolean)) {
      const own = traces.filter((_, i) => key(said[i]) === text);
      const sentences = said.find((s) => key(s) === text)!;
      const alone = own.length === traces.length;
      out.push(...sentences.map((s, i) => (alone || i ? s : { ...s, text: `For ${list(unique(own.map(sortText)))} spectra, ${s.text.charAt(0).toLowerCase()}${s.text.slice(1)}` })));
    }
  };
  say(traces.map((t) => (t.plane ? planeSteps(t.plane, t.recorded).map((text): Sentence => ({ text })) : dosySteps(t.dosy!))));
  say(traces.map((t) => (placed(t) ? [{ text: placed(t) }] : [])));
  return out;
}
