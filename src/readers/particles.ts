import { isWeight } from "../core/sizing";
import { tidy, type Kind, type Spectrum } from "../core/types";
import type { Pair } from "./columns";

/* Two columns of light scattering, copied from the program of an instrument or saved by another one: a size distribution or a correlogram. */

const SIZE = /^\s*(mean\s+)?((hydrodynamic|particle)\s+)?(size|diameter|radius)\b[^a-z]*(d\.|r\.)?\s?nm\b/i;
const RADIUS = /\bradius\b|\br\.\s?nm\b/i;
/** "Number (Percent) - Latex [Steady state]", "Intensity (%)" or "Mean Volume (Percent)". */
const SHARE = /^\s*(?:mean\s+)?(intensity|volume|number)\b[^a-z]*(?:%|percent)\)?\s*(?:[-\u2013:,]\s*)?(.*?)\s*(?:\[[^\]]*\])?\s*$/i;

const DELAY = /\b(delay|lag|correlation)\b/i;
const FIELD = /\bg\s*[_^]?[({]*2|\bcorrelation\b|\bcorrelogram\b|\bacf\b/i;

/** How many \u03bcs one of these is. */
const scale = (title: string): number => (/\bns\b/i.test(title) ? 1e-3 : /\bms\b/i.test(title) ? 1e3 : /\b(s|sec|seconds?)\b/i.test(title) && !/[\u00b5\u03bcu]s\b/i.test(title) ? 1e6 : 1);

/**
 * Some programs give g\u2082, which falls to 1, and others g\u2082 \u2212 1, which falls to 0. It is the second one here. Only the
 * first one begins above 1, so a curve that was cut off while it was still high isn't taken for it.
 */
export function lessOne(y: Float64Array): Float64Array {
  const tail = [...y.slice(-Math.max(3, Math.floor(y.length / 10)))].sort((a, b) => a - b);
  const last = tail[Math.floor(tail.length / 2)];
  return last > 0.8 && last < 1.2 && Math.max(...y) > Math.max(1, last) + 0.02 ? y.map((v) => v - 1) : y;
}

/** What the titles of two columns say, where they are those of light scattering. */
export function particleCurve(p: Pair): Spectrum | null {
  const [xTitle, yTitle] = [p.xTitle?.trim() || p.xHead, p.yTitle?.trim() || p.yHead];
  const share = SHARE.exec(yTitle);
  const w = share?.[1].toLowerCase() ?? "";
  if (share && isWeight(w) && SIZE.test(xTitle)) {
    const { x, y } = tidy(p.x, p.y);
    const own = p.source.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "");
    return { name: p.name === own && share[2] ? share[2] : p.name, source: p.source, kind: "psd", xUnit: "size", yUnit: w, x: RADIUS.test(xTitle) ? x.map((v) => 2 * v) : x, y, warnings: [] };
  }
  if (DELAY.test(xTitle) && FIELD.test(yTitle)) {
    const { x, y } = tidy(p.x, p.y);
    const by = scale(xTitle);
    return { name: p.name, source: p.source, kind: "acf", xUnit: "lag", yUnit: "", x: x.map((v) => v * by), y: lessOne(y), warnings: [] };
  }
  return null;
}

/** Numbers that the user says are sizes, a correlogram or zeta potentials, with what their titles say about the units. */
export function asParticles(t: Pick<Spectrum, "x" | "y" | "xTitle" | "yTitle" | "yUnit">, kind: Kind): Pick<Spectrum, "x" | "y" | "xUnit" | "yUnit"> & { xUnitGuessed: undefined } {
  const [xTitle, yTitle] = [t.xTitle ?? "", t.yTitle ?? ""];
  if (kind === "acf") return { x: t.x.map((v) => v * scale(xTitle)), y: lessOne(t.y), xUnit: "lag", yUnit: "", xUnitGuessed: undefined };
  if (kind === "zeta") return { x: /\(V\)|\[V\]/.test(xTitle) ? t.x.map((v) => v * 1000) : t.x, y: t.y, xUnit: "mV", yUnit: /%|percent/i.test(yTitle) ? "%" : /count/i.test(yTitle) ? "counts" : "", xUnitGuessed: undefined };
  const by = (RADIUS.test(xTitle) ? 2 : 1) * (/[\u00b5\u03bcu]m\b/.test(xTitle) ? 1000 : 1);
  const w = /\b(intensity|volume|number)\b/i.exec(yTitle)?.[1].toLowerCase() ?? "";
  return { x: by === 1 ? t.x : t.x.map((v) => v * by), y: t.y, xUnit: "size", yUnit: w, xUnitGuessed: undefined };
}
