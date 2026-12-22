import type { Baseline, Shape } from "../core/bandfit";
import type { FigureLabel, Series } from "../core/figure";
import { yLabel } from "../core/labels";
import { axisOf, bandsInWords, inWords, overlap, overlapReport, rSquared, toFit, unitName, usualShape, type Overlap, type OverlapInput } from "../core/overlap";
import { DISTINCT } from "../core/palette";
import { valueAt } from "../core/process";
import type { Trace } from "../core/trace";
import { isTime, isInfrared } from "../core/units";
import { figure } from "../core/working";
import { choice, copyable, el, rich, table } from "./dom";
import { taken, type Parts, type ToolPanel, type View } from "./panel";

const SHAPES: [Shape, string][] = [
  ["gauss", "Gaussian"],
  ["lorentz", "Lorentzian"],
  ["voigt", "Pseudo-Voigt, a mixture of both"],
];

/** Overlapping bands taken apart. */
export function bandTool(p: Parts): ToolPanel {
  const { host, form, answer, field, pick, options, say, show, again } = p;
  const start = () => ({
    trace: undefined as number | undefined,
    /** Empty lets the program choose what is usual for this kind of spectrum. */
    shape: "",
    baseline: "level" as Baseline,
    n: undefined as number | undefined,
    range: undefined as [number, number] | undefined,
    /** Positions to start from, as typed. */
    at: "",
    drag: "fit" as "fit" | "zoom",
    /** Show every plotted trace in one table. */
    all: false,
  });
  let set = start();
  const known = new Map<string, { y: Float64Array; r: Overlap | string }>();

  const list = () => host.traces().filter((t) => !isTime(t.xUnit) && t.kind !== "ht");
  const current = () => pick(set.trace, list());
  /** Decimal commas can't be told from commas between numbers, so a comma always separates. */
  const typed = () => set.at.split(/[^\d.eE+-]+/).filter(Boolean).map(Number).filter(Number.isFinite);

  const input = (t: Trace, s = set): OverlapInput => ({
    trace: t,
    shape: SHAPES.some(([k]) => k === s.shape) ? (s.shape as Shape) : usualShape(t),
    baseline: s.baseline,
    n: s.n,
    range: s.range,
    at: typed(),
  });

  /** Fitting takes a moment, so answers are kept until something they depend on changes. */
  function solve(o: OverlapInput): Overlap | string {
    const { trace, n, ...rest } = o;
    const key = JSON.stringify([(trace as Trace).id, trace.kind, trace.xUnit, rest]);
    let had = known.get(key);
    if (had?.y !== trace.y) {
      if (known.size > 100) known.clear();
      known.set(key, (had = { y: trace.y, r: overlap({ ...o, n: undefined }) }));
    }
    const r = had!.r;
    return typeof r === "string" || !n || rest.at?.length || !r.fits[n - 1] ? r : { ...r, chosen: n - 1 };
  }

  function build(): void {
    if (!list().length) return;
    const t = current();
    const r = solve(input(t));
    const range = typeof r === "string" ? set.range : r.range;
    const u = unitName(axisOf(t));
    const units = u ? ` (${u.replace(/\^\{(.*)\}/, "\u207b\u00b9")})` : "";
    const end = (i: 0 | 1, label: string) => {
      const box = el("input", { type: "number", step: "any", value: range ? String(Number(range[i].toPrecision(5))) : "" });
      box.setAttribute("aria-label", label);
      box.onchange = () => {
        const now: [number, number] = [...(range ?? [0, 0])];
        now[i] = Number(box.value);
        if (now[1] > now[0]) set.range = now;
        again();
      };
      return box;
    };
    const at = el("input", { type: "text", value: set.at, placeholder: u === "eV" ? "optional, such as 2.05, 2.31" : "optional, such as 1580, 1620" });
    at.setAttribute("aria-label", "Positions to start from");
    at.onchange = () => {
      set.at = at.value;
      again();
    };
    form.append(
      field("Trace", choice(options(list()), String(t.id), "Trace to fit", (v) => {
        set.trace = Number(v);
        set.n = set.range = undefined;
        set.at = "";
        again();
      })),
      field("Shape", choice(SHAPES, input(t).shape, "Shape of the bands", (v) => {
        set.shape = v;
        again();
      })),
      field("Baseline", choice([["none", "None"], ["level", "Flat"], ["line", "A straight line"]], set.baseline, "Baseline", (v) => {
        set.baseline = v as Baseline;
        again();
      })),
      field("Dragging on the plot", choice([["fit", "Sets the range to fit"], ["zoom", "Zooms"]], set.drag, "What dragging does", (v) => {
        set.drag = v as "fit" | "zoom";
        host.redraw();
      })),
      field(`Fit from${units}`, end(0, "Fit from")),
      field(`to${units}`, end(1, "Fit to")),
      field(`Start from bands at${units}`, at),
    );
    if (set.range) form.append(el("button", { type: "button", className: "quiet", onclick: () => ((set.range = undefined), again()) }, "Suggest a range"));
  }

  function result(): void {
    if (!list().length) return say("This needs a spectrum.");
    const t = current();
    const o = input(t);
    const r = solve(o);
    if (typeof r === "string") return say(r);
    if (r.fits.length > 1) {
      say(`${r.seen ? `${r.seen === 1 ? "One band" : `${r.seen} bands`} can be seen here` : "No band can be seen here"}${set.n ? "" : `, so ${r.chosen ? `${r.chosen + 1} are` : "one is"} fitted`}. More bands always fit better. Take the fewest that leave no waves in the residuals and that you can explain.`);
      answer.append(models(r));
    }
    // the settings of this moment, with the readings of the moment it is written
    const again = () => {
      const now = solve(o);
      return typeof now === "string" ? null : overlapReport(o, now);
    };
    show(`${t.name}, fitted bands`, overlapReport(o, r), { key: `bands-fit ${t.id}`, traces: [t], again });
    series(o, r);
  }

  /** One, two, three … bands side by side, to choose from. */
  function models(r: Overlap): HTMLElement {
    const u = unitName(r.unit);
    const body = r.fits.map((f, i) => {
      const radio = el("input", { type: "radio", name: "bands", checked: i === r.chosen });
      radio.setAttribute("aria-label", `Use ${bandsInWords(i + 1, f.shape)}`);
      radio.onchange = () => {
        set.n = i + 1;
        again();
        answer.querySelector<HTMLInputElement>("input[type=radio]:checked")?.focus();
      };
      const where = f.bands.map((b) => (r.unit === "eV" ? b.x.v.toFixed(2) : b.x.v.toFixed(0))).join(", ");
      const left = f.alike > 0.8 ? "Run in waves" : f.alike > 0.4 ? "Slight waves" : "Like noise";
      return el("tr", {}, el("td", {}, radio), ...[String(i + 1), where, rSquared(f), left].map((c) => el("td", {}, rich(c))));
    });
    return table(["", "Bands", `Positions${u ? `, ${u}` : ""}`, "R^{2}", "Residuals"], body, "band-models");
  }

  /** Every plotted trace fitted the same way, for comparing samples. */
  function series(o: OverlapInput, now: Overlap): void {
    const others = list().filter((t) => t.visible && axisOf(t) === axisOf(o.trace));
    if (others.length < 2) return;
    if (!set.all) {
      answer.append(el("button", { type: "button", id: "fit-all", onclick: () => ((set.all = true), again()) }, `Fit all ${others.length} plotted traces this way`));
      return;
    }
    const n = now.fits[now.chosen].bands.length;
    const u = unitName(now.unit);
    const wide = now.unit === "eV" ? "meV" : u;
    const of = (i: number) => (n > 1 ? `Band ${i + 1}` : "Band");
    const head = ["Sample", ...Array.from({ length: n }, (_, i) => [`${of(i)}${u ? `, ${u}` : ""}`, `FWHM${wide ? `, ${wide}` : ""}`, n > 1 ? "Area (share)" : "Area"]).flat(), "R^{2}"];
    const rows = others.map((t) => {
      const r = t === o.trace ? now : solve({ ...o, trace: t, n });
      const f = typeof r === "string" ? null : (r.fits[r.chosen] ?? null);
      if (typeof r === "string" || f?.bands.length !== n) return [t.name, ...head.slice(1).map(() => "\u2014")];
      const plain = (s: string) => s.replace(` ${u}`, "").replace(" meV", "");
      return [t.name, ...f.bands.flatMap((b) => [plain(inWords(b, r.unit).at), plain(inWords(b, r.unit).width), `${figure(b.area, 3)}${n > 1 ? ` (${(100 * b.share).toFixed(0)}%)` : ""}`]), rSquared(f)];
    });
    answer.append(el("h3", {}, "All plotted traces"), ...copyable(head, rows, "all-bands"));
    say(`Each was fitted with the same shape, baseline and number of bands, ${set.range ? "over the same range" : "over the range suggested for it"}.`);
  }

  function view(): View | null {
    if (!list().length) return null;
    const t = current();
    const o = input(t);
    const r = solve(o);
    const data = toFit(t);
    const kind = t.kind === "transmittance" || t.kind === "reflectance" ? "absorption" : t.kind;
    const label = kind === "other" && t.yTitle ? t.yTitle : yLabel([kind], "none");
    const hint = set.drag === "fit" ? "Drag across the bands to fit. Double-click to see everything." : undefined;
    const what = `${isInfrared(t) ? "Infrared" : { absorption: "Absorption", emission: "Emission", excitation: "Excitation", cd: "CD" }[kind as string] ?? "Measured"} spectrum of [sample] in [solvent]`;
    const series: Series[] = [{ label: t.name, ...host.look(t), ...data }];
    if (typeof r === "string") return { series, yLabel: label, range: null, ownUnit: true, hint, caption: `${what}.`, from: [t] };
    const f = r.fits[r.chosen];
    const u = unitName(r.unit);
    const taken = DISTINCT.indexOf(series[0].color);
    const colors = DISTINCT.filter((_, i) => i !== taken);
    if (f.baseline !== "none") series.push({ label: "Baseline", color: "#6b7280", dash: "1 2", x: f.x, y: f.under });
    const labels = f.bands.map((b, i): FigureLabel => {
      const where = b.x.v.toFixed(r.unit === "eV" ? 2 : 0);
      const curve = { x: f.x, y: f.parts[i].map((v, k) => v + f.under[k]) };
      // dashes stop where the band has died away, or those of all bands would pile up along the baseline
      const seen = { x: f.x, y: curve.y.map((v, k) => (Math.abs(f.parts[i][k]) < 0.004 * Math.abs(b.height.v) ? NaN : v)) };
      series.push({ label: `${f.bands.length > 1 ? `Band ${i + 1}` : "Band"}, ${where} ${u}`.trim(), color: i < colors.length ? colors[i] : "#6b7280", dash: "4 2", unnamed: true, ...seen });
      return { x: b.x.v, y: valueAt(curve, Math.min(Math.max(b.x.v, f.x[0]), f.x[f.x.length - 1])), text: where, below: b.height.v < 0 };
    });
    series.push({ label: "Fit", color: "#191919", dash: "", x: f.x, y: f.total });
    const [lo, hi] = [data.x[0], data.x[data.x.length - 1]];
    const margin = 0.15 * (r.range[1] - r.range[0]);
    return {
      series,
      yLabel: label,
      range: r.range,
      view: [Math.max(lo, r.range[0] - margin), Math.min(hi, r.range[1] + margin)],
      ownUnit: true,
      residuals: { x: f.x, y: f.residuals },
      labels,
      hint,
      caption: `${what}, fitted with ${bandsInWords(f.bands.length, f.shape)} (dashed)${{ none: "", level: " on a constant baseline", line: " on a straight baseline" }[f.baseline]}. The black line is ${f.bands.length > 1 ? "their sum, and the numbers are their positions" : "the fit, and the number is the position of the band"}${u ? ` in ${u}` : ""}. The strip below shows the residuals in standard deviations.`,
      from: [t],
    };
  }

  return {
    form: build,
    result,
    view,
    dragFits: () => set.drag === "fit",
    dragged(range) {
      set.range = range;
      again();
    },
    reset() {
      set = start();
      known.clear();
    },
    state(of) {
      if (!of) return { ...set };
      const r = solve(input(of[0] as Trace));
      return { ...set, trace: of[0].id, ...(typeof r !== "string" && !typed().length && { n: r.chosen + 1 }) };
    },
    load(saved) {
      set = taken(start(), saved);
      if (!["none", "level", "line"].includes(set.baseline)) set.baseline = "level";
    },
    swap(next) {
      const was = set;
      set = (next as typeof set | undefined) ?? start();
      return was;
    },
  };
}
