import type { Dosy } from "./dosy";
import { list } from "./labels";
import { nucleusText } from "./nmr";
import type { Plane } from "./plane";
import { SOLVENT } from "./shifts";
import { CITE } from "./sources";
import type { Recorded, Spectrum } from "./types";
import type { Sentence } from "./working";

/* What captions, methods and the list say about two-dimensional NMR spectra and about diffusion. */

type Known = Pick<Spectrum, "name" | "recorded" | "plane" | "dosy">;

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

/** The names of spectra, with the experiment behind those that are called the same, as all of one sample often are. */
export function namesApart(traces: Known[]): string[] {
  return traces.map((t) => (traces.some((o) => o !== t && o.name === t.name) ? `${t.name}, ${t.dosy ? "DOSY" : t.plane?.sort ?? ""}`.replace(/, $/, "") : t.name));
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
  const of = simulated ? unique(traces.map((t) => t.name.replace(/ \(simulated\)$/, "").replace(/^.*? of /, ""))).join(" and ") : gaps.sample;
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
    const rows = mine.map((t) => t.plane?.fid && t.plane.fid.re.length / t.plane.fid.points).filter((v): v is number => v !== undefined);
    const settings = [
      scans.length > 0 && `${scans.join(" or ")} scans for each of the ${mine[0].dosy ? `${unique(mine.map((t) => t.dosy!.gradients.length)).join(" or ")} gradient strengths` : rows.length === mine.length ? `${unique(rows).join(" or ")} increments` : "increments"}`,
      pulses && `the pulse program ${pulses}`,
      wait && `${wait} between scans`,
    ].filter(Boolean) as string[];
    const name = r[0].instrument;
    return [{ text: `${sortText(mine[0])} spectra were recorded at ${mhz} MHz and ${either(r.map((q) => q.temperature)) || "[temperature]"} on ${name ? `${an(name)}${name.includes("[") ? "" : " spectrometer"}` : "[instrument]"} in ${unique(about.map((a) => solventText(a.solvent, gap))).join(" or ")}${settings.length ? `, with ${list(settings)}` : ""}.` }];
  });
}

const both = (moved: [number, number]) => moved[0] !== 0 || moved[1] !== 0;

function planeSteps(p: Plane): string[] {
  const { how, fid } = p;
  const own = how.from === "signal" && fid;
  const sizes = own && fid.mode === "size";
  return [
    own ? `The recorded signals were multiplied by ${sizes ? "a squared sine along both axes" : p.sort === "HMBC" ? "a squared sine and, along the waits, by a squared cosine" : "a squared cosine along both axes"}, filled up with zeros and Fourier transformed twice${sizes ? ", and the size of the result is shown" : p.sort === "HMBC" ? ", corrected for the phase of the axis upwards, and the size along the other axis is shown" : ", and corrected for their phases"}.` : "",
    how.even ? "Only what the spectrum has on both sides of its diagonal is shown." : "",
    how.by ? `Chemical shifts are given relative to ${how.by}.` : both(how.moved) ? "Chemical shifts are given relative to [reference]." : "",
  ].filter(Boolean);
}

/** The equation and the numbers that go into it, for diffusion. */
export function dosySteps(d: Dosy): Sentence[] {
  const { how } = d;
  const ms = (s: number) => `${Number((s * 1e3).toPrecision(4))} ms`;
  const kind = `${d.way === "single" ? "single" : "pairs of bipolar"} ${d.shape === "sine" ? "half-sine" : "rectangular"} pulses`;
  const g = d.gradients.map((v) => Math.abs(v) * (how.strength ?? 1) * 100).sort((a, b) => a - b);
  return [
    { text: `The spectra were Fourier transformed${how.broaden > 0 ? ` with ${how.broaden} Hz of line broadening` : ""}, corrected for one common phase${how.flat ? " and freed of a smooth baseline" : ""}.` },
    { text: `Diffusion coefficients D come from fits of I = I_{0} exp(\u2212D(\u03b3g\u03b4)^{2}\u0394\u2032) to the ${d.gradients.length} spectra, with gradients g from ${g[0].toFixed(1)} to ${g[g.length - 1].toFixed(1)} G/cm (mean over the pulse), \u03b4 = ${ms(d.pulse)} and \u0394 = ${ms(d.wait)}. \u0394\u2032 is \u0394 with the correction for ${kind}.`, cites: [CITE.stejskal, CITE.sinnaeve] },
    ...(how.scaledBy ? [{ text: `The gradients were calibrated with ${how.scaledBy}.` }] : []),
    ...(how.by ? [{ text: `Chemical shifts are given relative to ${how.by}.` }] : []),
  ];
}

/** What was done to the recorded signals. */
export function planeTreated(traces: Known[]): Sentence[] {
  const out: Sentence[] = [];
  const said = traces.map((t) => (t.plane ? planeSteps(t.plane).map((text): Sentence => ({ text })) : dosySteps(t.dosy!)));
  const key = (s: Sentence[]) => s.map((q) => q.text).join(" ");
  for (const text of unique(said.map(key)).filter(Boolean)) {
    const own = traces.filter((_, i) => key(said[i]) === text);
    const sentences = said.find((s) => key(s) === text)!;
    const alone = own.length === traces.length;
    out.push(...sentences.map((s, i) => (alone || i ? s : { ...s, text: `For ${list(unique(own.map(sortText)))} spectra, ${s.text.charAt(0).toLowerCase()}${s.text.slice(1)}` })));
  }
  return out;
}
