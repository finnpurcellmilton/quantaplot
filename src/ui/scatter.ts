import type { FigureLabel } from "../core/figure";
import { valueAt } from "../core/process";
import { cumulantReport, isWater, mv, nm, opticsOf, pd, sizeFrom, sizesReport, spread, zetaOf, zetaReport, type Model, type Optics, type Typed, type ZetaTyped } from "../core/scattered";
import { sampleOf, sizeBelow, sizePeaks, stepOf, type SizePeak } from "../core/sizing";
import type { Trace } from "../core/trace";
import { figure } from "../core/working";
import { choice, copyable, el } from "./dom";
import { taken, type Drawn, type Parts, type ToolPanel, type View } from "./panel";

/* The tools for light scattering: sizes and their peaks, the fit of a correlogram, and zeta potentials. */

const dash = "\u2014";
const flat = (s: string) => s.replace(/[_^]\{([^{}]*)\}/g, "$1");
const parse = (v: string): number | undefined => (v.trim() === "" || !Number.isFinite(Number(v)) ? undefined : Number(v));

export interface ScatterTools {
  sizes: ToolPanel;
  cumulants: ToolPanel;
  zeta: ToolPanel;
  labels(plotted: Drawn[]): FigureLabel[];
  /** What is written on these curves, for the caption. */
  says(list: Trace[]): string;
}

export function scatterTools(p: Parts): ScatterTools {
  const { host, form, answer, field, number, pick, options, say, show, again } = p;

  /** The curves that repeat this measurement, itself among them. */
  const repeatsOf = (t: Trace, list: Trace[]) => {
    const mine = list.filter((o) => sampleOf(flat(o.name)) === sampleOf(flat(t.name)) && o.yUnit === t.yUnit && (o.visible || o === t));
    return mine.length > 1 ? mine : [t];
  };
  const chooser = (label: string, list: Trace[], t: Trace, change: (id: number) => void) => field(label, choice(options(list), String(t.id), label, (v) => {
    change(Number(v));
    again();
  }));
  /** Rows for each sample that was measured more than once. */
  function repeated(list: Trace[], heads: string[], numbers: (t: Trace) => (number | undefined)[], id: string): HTMLElement[] {
    const samples = new Map<string, Trace[]>();
    for (const t of list) samples.set(sampleOf(flat(t.name)), [...(samples.get(sampleOf(flat(t.name))) ?? []), t]);
    const several = [...samples].filter(([, m]) => m.length > 1);
    if (!several.length) return [];
    const body = several.map(([name, m]) => {
      const cells = m.map(numbers);
      return [name, String(m.length), ...heads.map((_, i) => {
        const v = cells.map((c) => c[i]).filter((q): q is number => Number.isFinite(q));
        return v.length > 1 ? spread(v) : dash;
      })];
    });
    return [el("h3", {}, "Repeats, as mean \u00b1 standard deviation"), ...copyable(["Sample", "Runs", ...heads], body, id)];
  }

  /* ---------- size distributions ---------- */

  const sizesStart = () => ({ trace: undefined as number | undefined, write: "peaks" as "peaks" | "none", on: false });
  let sizes = sizesStart();
  const spreads = () => host.traces().filter((t) => t.kind === "psd" && t.xUnit === "size");

  const sizesPanel: ToolPanel = {
    form() {
      const list = spreads();
      if (!list.length) return;
      sizes.on = true;
      form.append(
        chooser("Size distribution", list, pick(sizes.trace, list), (id) => (sizes.trace = id)),
        field("On the figure", choice([["peaks", "Sizes of the peaks"], ["none", "Nothing"]], sizes.write, "What is written at the peaks", (v) => {
          sizes.write = v as typeof sizes.write;
          host.redraw();
        })),
      );
    },
    result() {
      const list = spreads();
      if (!list.length) return say("This needs a distribution of particle sizes. If you have one, check what it is set to in the list of traces.");
      const t = pick(sizes.trace, list);
      const mates = repeatsOf(t, list);
      show(t.name, sizesReport(t, mates), { key: `sizes ${t.id}`, traces: [t, ...mates.filter((o) => o !== t)], again: () => sizesReport(t, mates) });
      const all = list.filter((o) => o.visible || o === t);
      if (all.length < 2) return;
      const names = options(all).map(([, n]) => n);
      const row = (o: Trace) => {
        const peaks = sizePeaks(o);
        return [o.sizing?.mean, o.sizing?.pdi, peaks[0]?.mean, peaks[0]?.sd, sizeBelow(o, 50)];
      };
      const size = (v: number | undefined) => (Number.isFinite(v) ? nm(v!) : dash);
      const body = all.map((o, i) => {
        const [mean, pdi, , , half] = row(o);
        return [names[i], o.yUnit || dash, size(mean), pdi === undefined ? dash : pd(pdi), sizePeaks(o).slice(0, 3).map((q) => `${nm(q.mean)}${q.sd > 0 ? ` \u00b1 ${nm(q.sd)}` : ""} (${q.area.toFixed(0)}%)`).join(", ") || dash, size(half)];
      });
      answer.append(el("h3", {}, "Every curve on the figure"), ...copyable(["Curve", "Counted by", "Z-average (nm)", "PdI", "Peaks (nm)", "D50 (nm)"], body, "sizes-all"));
      answer.append(...repeated(all.filter((o) => o.yUnit === t.yUnit), ["Z-average (nm)", "PdI", "Main peak (nm)"], row, "sizes-repeats"));
      const steps = new Set(all.map((o) => stepOf(o.x).toFixed(2)));
      if (steps.size > 1) answer.append(el("p", { className: "warn" }, "These distributions have classes of different widths, so the heights of their curves can\u2019t be compared. Their sizes can. Scale the curves to their highest value to show them together."));
    },
    view: () => null,
    dragFits: () => false,
    dragged() {},
    reset: () => void (sizes = sizesStart()),
    state: (of) => ({ ...sizes, ...(of && { trace: of[0].id }) }),
    load: (saved) => void (sizes = taken(sizesStart(), saved)),
    swap(next) {
      const was = sizes;
      sizes = (next as typeof sizes | undefined) ?? sizesStart();
      return was;
    },
  };

  /* ---------- correlograms ---------- */

  const KEYS: [keyof Optics, string, string][] = [["temperature", "Temperature (\u00b0C)", "Temperature of the sample in \u00b0C"], ["viscosity", "Viscosity (mPa\u00b7s)", "Viscosity of the liquid in mPa\u00b7s, which is the same as cP"], ["index", "Refractive index", "Refractive index of the liquid"], ["angle", "Scattering angle (\u00b0)", "Angle between the laser and the detector, in degrees"], ["wavelength", "Laser (nm)", "Wavelength of the laser in nm"]];
  const fitStart = () => ({ trace: undefined as number | undefined, temperature: "", viscosity: "", index: "", angle: "", wavelength: "", until: "", drag: "zoom" as "zoom" | "end" });
  let fit = fitStart();
  const grams = () => host.traces().filter((t) => t.kind === "acf" && t.xUnit === "lag");
  const typed = (): Typed => Object.fromEntries(KEYS.map(([k]) => [k, parse(fit[k])]).filter(([, v]) => v !== undefined));
  const until = () => {
    const v = parse(fit.until);
    return v !== undefined && v > 0 ? v : undefined;
  };

  const cumulantsPanel: ToolPanel = {
    form() {
      const list = grams();
      if (!list.length) return;
      const t = pick(fit.trace, list);
      const o = opticsOf(t);
      const box = (key: keyof typeof fit & string, label: string, hint: string, placeholder: string) =>
        field(label, number(String(fit[key] ?? ""), hint, (v) => {
          Object.assign(fit, { [key]: v });
          host.redraw();
        }, placeholder));
      form.append(chooser("Correlogram", list, t, (id) => (fit.trace = id)));
      for (const [k, label, hint] of KEYS) form.append(box(k, label, hint, o[k] === undefined ? "needed" : figure(o[k]!, 4)));
      form.append(
        box("until", "Fit until (\u03bcs)", "The last delay that is fitted, in \u03bcs", "found"),
        field("Dragging on the plot", choice([["zoom", "Zooms"], ["end", "Sets where the fit ends"]], fit.drag, "What dragging does", (v) => {
          fit.drag = v as typeof fit.drag;
          host.redraw();
        })),
      );
    },
    result() {
      const list = grams();
      if (!list.length) return say("This needs a correlogram, the curve that dynamic light scattering measures. If you have one, check what it is set to in the list of traces.");
      const t = pick(fit.trace, list);
      const [use, end] = [typed(), until()];
      const r = cumulantReport(t, use, end);
      if (!r) return say("No decay could be fitted here. A correlogram has to start above zero and fall.");
      show(t.name, r, { key: `cumulants ${t.id}`, traces: [t], again: () => cumulantReport(t, use, end) });
      const all = list.filter((o) => o.visible || o === t);
      if (all.length < 2) return;
      const names = options(all).map(([, n]) => n);
      const fits = new Map(all.map((o) => [o, sizeFrom(o, use, end)]));
      const body = all.map((o, i) => {
        const f = fits.get(o);
        return [names[i], f?.diameter === undefined ? dash : nm(f.diameter), f ? pd(f.pdi) : dash, o.sizing?.mean === undefined ? dash : nm(o.sizing.mean), o.sizing?.pdi === undefined ? dash : pd(o.sizing.pdi), f ? figure(f.intercept, 3) : dash];
      });
      answer.append(el("h3", {}, "Every curve on the figure"), ...copyable(["Curve", "Diameter (nm)", "PdI", "In the file (nm)", "PdI in the file", "Intercept"], body, "cumulants-all"));
      answer.append(...repeated(all, ["Diameter (nm)", "PdI"], (o) => [fits.get(o)?.diameter, fits.get(o)?.pdi], "cumulants-repeats"));
    },
    view(): View | null {
      const list = grams();
      if (!list.length) return null;
      const t = pick(fit.trace, list);
      const f = sizeFrom(t, typed(), until());
      if (!f) return null;
      const { color } = host.look(t);
      const n = 200;
      const x = Float64Array.from({ length: n + 1 }, (_, i) => f.from * (f.to / f.from) ** (i / n));
      return {
        series: [
          { label: t.name, color, dash: "", x: t.x, y: t.y, width: 2 },
          { label: "Fit (cumulants)", color: "#191919", dash: "4 2", x, y: x.map((v) => Math.exp(2 * f.at(v))) },
        ],
        yLabel: "g_{2} \u2212 1",
        xLog: true,
        from: [t],
        range: null,
        hint: "The dashed line covers the part that is fitted.",
        caption: `Correlogram of [sample] in [solvent] from dynamic light scattering. The dashed line is a fit by the method of cumulants${f.diameter !== undefined ? `, which gives a hydrodynamic diameter of ${nm(f.diameter)} nm and a polydispersity index of ${pd(f.pdi)}` : ""}.`,
      };
    },
    dragFits: () => fit.drag === "end" && grams().length > 0,
    dragged([, to]) {
      fit.until = String(Number(to.toPrecision(4)));
      again();
    },
    reset: () => void (fit = fitStart()),
    state: (of) => ({ ...fit, ...(of && { trace: of[0].id }) }),
    load: (saved) => void (fit = taken(fitStart(), saved)),
    swap(next) {
      const was = fit;
      const { trace: _, ...same } = was;
      fit = (next as typeof fit | undefined) ?? { ...fitStart(), ...same };
      return was;
    },
  };

  /* ---------- zeta potentials ---------- */

  const MODELS: [Model, string][] = [["file", "The value in the file"], ["smoluchowski", "Smoluchowski (large particles, salt)"], ["huckel", "H\u00fcckel (small particles, no salt)"], ["henry", "Henry (in between)"]];
  const zetaStart = () => ({ trace: undefined as number | undefined, model: "file" as Model, viscosity: "", permittivity: "", diameter: "", salt: "", temperature: "", write: "" as "" | "means" | "none", on: false });
  let zeta = zetaStart();
  const charges = () => host.traces().filter((t) => t.kind === "zeta" && t.xUnit === "mV");
  const asked = (): ZetaTyped => ({ model: zeta.model, ...Object.fromEntries((["temperature", "viscosity", "permittivity", "diameter", "salt"] as const).map((k) => [k, parse(zeta[k])])) });
  const valueOf = (t: Trace) => {
    const v = zetaOf(t, asked());
    return typeof v === "string" ? undefined : v;
  };

  const zetaPanel: ToolPanel = {
    form() {
      const list = charges();
      if (!list.length) return;
      zeta.on = true;
      const t = pick(zeta.trace, list);
      form.append(chooser("Measurement", list, t, (id) => (zeta.trace = id)));
      const moves = list.some((o) => o.sizing?.mobility !== undefined);
      if (!moves) zeta.model = "file";
      else {
        form.append(field("Worked out with", choice(MODELS, zeta.model, "Equation that turns the mobility into a zeta potential", (v) => {
          zeta.model = v as Model;
          again();
        })));
        if (zeta.model !== "file") {
          const box = (key: "temperature" | "viscosity" | "permittivity" | "diameter" | "salt", label: string, hint: string, placeholder: string) =>
            field(label, number(zeta[key], hint, (v) => {
              zeta[key] = v;
              host.redraw();
            }, placeholder));
          const now = zetaOf(t, { ...asked(), model: "smoluchowski" });
          const known = typeof now === "string" ? undefined : now;
          if (t.sizing?.temperature === undefined) form.append(box("temperature", "Temperature (\u00b0C)", "Temperature of the sample in \u00b0C", "needed"));
          form.append(box("viscosity", "Viscosity (mPa\u00b7s)", "Viscosity of the liquid in mPa\u00b7s", known ? figure(known.viscosity!) : "needed"), box("permittivity", "Relative permittivity", "Relative permittivity of the liquid", isWater(t.sizing?.liquid) && known ? figure(known.permittivity!) : "needed"));
          if (zeta.model === "henry") form.append(box("diameter", "Diameter (nm)", "Diameter of the particles in nm", "needed"), box("salt", "Salt, 1:1 (mM)", "Concentration of a salt with single charges in mM", "needed"));
        }
      }
      form.append(field("On the figure", choice([["means", "Mean values"], ["none", "Nothing"]], meansNow(list.filter((o) => o.visible)) ? "means" : "none", "What is written at the curves", (v) => {
        zeta.write = v as typeof zeta.write;
        host.redraw();
      })));
    },
    result() {
      const list = charges();
      if (!list.length) return say("This needs a distribution of zeta potentials. If you have one, check what it is set to in the list of traces.");
      const t = pick(zeta.trace, list);
      const [mates, use] = [repeatsOf(t, list), asked()];
      const r = zetaReport(t, use, mates);
      if (typeof r === "string") return say(r);
      show(t.name, r, { key: `zeta ${t.id}`, traces: [t, ...mates.filter((o) => o !== t)], again: () => {
        const v = zetaReport(t, use, mates);
        return typeof v === "string" ? null : v;
      } });
      const all = list.filter((o) => o.visible || o === t);
      if (all.length < 2) return;
      const names = options(all).map(([, n]) => n);
      const body = all.map((o, i) => {
        const v = valueOf(o);
        return [names[i], v ? mv(v.zeta) : dash, v && Number.isFinite(v.sd) ? mv(v.sd) : dash, o.sizing?.mobility === undefined ? dash : figure(o.sizing.mobility, 3), o.sizing?.conductivity === undefined ? dash : figure(o.sizing.conductivity, 3)];
      });
      answer.append(el("h3", {}, "Every curve on the figure"), ...copyable(["Curve", "Zeta potential (mV)", "Width (mV)", "Mobility (\u03bcm\u00b7cm/(V\u00b7s))", "Conductivity (mS/cm)"], body, "zeta-all"));
      answer.append(...repeated(all, ["Zeta potential (mV)", "Mobility (\u03bcm\u00b7cm/(V\u00b7s))"], (o) => [valueOf(o)?.zeta, o.sizing?.mobility], "zeta-repeats"));
    },
    view: () => null,
    dragFits: () => false,
    dragged() {},
    reset: () => void (zeta = zetaStart()),
    state: (of) => ({ ...zeta, ...(of && { trace: of[0].id }) }),
    load(saved) {
      zeta = taken(zetaStart(), saved);
      if (!MODELS.some(([m]) => m === zeta.model)) zeta.model = "file";
    },
    swap(next) {
      const was = zeta;
      const { trace: _t, on: _o, ...same } = was;
      zeta = (next as typeof zeta | undefined) ?? { ...zetaStart(), ...same };
      return was;
    },
  };

  /* ---------- on the figure ---------- */

  /** Peaks with a smaller share, in %, are listed but not named on the figure. */
  const NAMED = 5;
  /** With more samples than this, their names would cover the figure, and the table says the same. */
  const MANY = 5;
  function together<T extends { trace: Trace }>(plotted: T[]): (T & { of: number })[][] {
    const groups = new Map<string, (T & { of: number })[]>();
    plotted.forEach((q, of) => {
      const key = `${q.trace.kind} ${q.trace.yUnit} ${sampleOf(flat(q.trace.name))}`;
      groups.set(key, [...(groups.get(key) ?? []), { ...q, of }]);
    });
    return [...groups.values()];
  }
  /** The peaks that more than half of the runs have at about the same size, the largest of each first. */
  function samePeaks(runs: SizePeak[][]): SizePeak[][] {
    const groups: { of: Set<number>; peaks: SizePeak[] }[] = [];
    for (const { q, i } of runs.flatMap((l, i) => l.map((q) => ({ q, i }))).sort((a, b) => b.q.area - a.q.area)) {
      const near = groups.find((g) => !g.of.has(i) && Math.abs(Math.log(q.mean / g.peaks[0].mean)) < Math.log(1.6));
      if (near) near.of.add(i), near.peaks.push(q);
      else groups.push({ of: new Set([i]), peaks: [q] });
    }
    return groups.filter((g) => g.of.size > runs.length / 2).map((g) => g.peaks);
  }
  function meansNow(list: Trace[]): boolean {
    return zeta.on && (zeta.write === "means" || (zeta.write === "" && together(list.filter((t) => t.kind === "zeta").map((trace) => ({ trace }))).length <= MANY));
  }

  return {
    sizes: sizesPanel,
    cumulants: cumulantsPanel,
    zeta: zetaPanel,
    labels(plotted) {
      const at = (of: number, x: number, text: string, weight: number): FigureLabel[] => {
        const y = valueAt(plotted[of].points, x);
        return Number.isFinite(y) ? [{ x, y, text, of, weight }] : [];
      };
      const out: FigureLabel[] = [];
      for (const runs of together(plotted)) {
        const [{ trace: t }] = runs;
        // the runs of one sample have one label, on the curve that is highest there
        const highest = (x: number) => runs.reduce((a, b) => (valueAt(b.points, x) > valueAt(a.points, x) ? b : a)).of;
        if (t.kind === "psd" && sizes.on && sizes.write !== "none") {
          for (const same of samePeaks(runs.map((r) => sizePeaks(r.trace).filter((q) => q.area >= NAMED)))) {
            const [q] = same;
            out.push(...at(highest(q.mode), q.mode, `${same.length > 1 ? spread(same.map((s) => s.mean)) : nm(q.mean)} nm`, q.area));
          }
        }
        if (t.kind === "zeta" && meansNow(plotted.map((q) => q.trace))) {
          const v = runs.flatMap((r) => valueOf(r.trace)?.zeta ?? []);
          let top = 0;
          for (let i = 1; i < t.y.length; i++) if (t.y[i] > t.y[top]) top = i;
          if (v.length) out.push(...at(highest(t.x[top]), t.x[top], `${v.length > 1 ? spread(v) : mv(v[0])} mV`, 1));
        }
      }
      return out;
    },
    says(list) {
      const runs = together(list.map((trace) => ({ trace }))).some((r) => r.length > 1) ? ", with the standard deviation of repeats" : "";
      if (list.some((t) => t.kind === "psd") && sizes.on && sizes.write !== "none") return `the mean diameters of the peaks${runs}`;
      if (list.some((t) => t.kind === "zeta") && meansNow(list)) return `the mean zeta potentials${runs}`;
      return "";
    },
  };
}
