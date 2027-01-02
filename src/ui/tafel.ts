import { againstOf, AMPERES, ampsText, fittingUnit, isDensity, isMeasured, voltsLabel } from "../core/currents";
import type { Series } from "../core/figure";
import { list as words } from "../core/labels";
import { rateOf } from "../core/redox";
import { reached, REACTIONS, riseOf, slopeText, startsAt, tafelOf, tafelReport, type About, type Reaction, type Rise, type Tafel } from "../core/tafel";
import { curveName } from "../core/sweeps";
import type { Trace } from "../core/trace";
import { tidy } from "../core/types";
import { figure } from "../core/working";
import { exampleCatalysts } from "../example-cv";
import { waysIn } from "./charges";
import { choice, copyable, el } from "./dom";
import { ends } from "./ends";
import { taken, type Parts, type ToolPanel, type View } from "./panel";

const dash = "\u2014";
const plain = (v: string): number | undefined => (v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined);
/** So few readings are steady currents that were taken one by one, and are drawn as points. */
const SINGLE = 40;

/** How easily a catalyst drives a reaction: its overpotential at a current, and its Tafel slope. */
export function tafelTool(p: Parts): ToolPanel {
  const { host, form, answer, field, number, options, wholeNames, say, show, again } = p;
  const start = () => ({
    trace: undefined as number | undefined,
    /** The way of the curve was chosen on which the reaction gets slower. */
    back: false,
    reaction: "" as "" | Reaction,
    /** For a reaction that isn't in the list: the potential at which it would run without a loss, in V. */
    volts: "",
    /** In mA/cm\u00b2. */
    level: "10",
    /** The currents between which to fit, in A or A/cm\u00b2, and which of the two that was. */
    range: undefined as [number, number] | undefined,
    unit: "",
    show: "line" as "line" | "none",
    drag: "fit" as "fit" | "zoom",
  });
  let set = start();
  const known = new WeakMap<Float64Array, Map<string, { rise: Rise | string; tafel: Tafel | null }>>();

  const curves = () => host.traces().filter((t) => t.kind === "cv");
  const unitNow = (t: Trace): string => (isDensity(t) ? "A/cm2" : t.yUnit);
  /** Where the current is highest tells an oxidation from a reduction. */
  const seenIn = (t: Trace): Reaction => {
    const size = (i: number) => Math.abs(t.y[i]);
    return size(t.y.length - 1) >= size(0) ? "oer" : "her";
  };
  /** Was it recorded in the direction in which the reaction gets faster? */
  const faster = (t: Trace): boolean => t.down === undefined || t.down === REACTIONS[set.reaction || seenIn(t)].up < 0;
  const current = (): Trace | undefined => {
    const all = curves();
    const chosen = all.find((t) => t.id === set.trace);
    // a table over many files has the first way of each curve, which can be the other one
    if (chosen) return [chosen, ...waysIn(all, chosen).filter((o) => o.cycle === chosen.cycle)].find((o) => faster(o) !== set.back) ?? chosen;
    const seen = all.some((t) => t.visible) ? all.filter((t) => t.visible) : all;
    return seen.find(faster) ?? seen[0];
  };
  const reactionOf = (t: Trace): Reaction => set.reaction || seenIn(t);
  const rangeFor = (t: Trace) => (set.range && set.unit === unitNow(t) ? set.range : undefined);
  /** What is found in a curve is kept until its readings change, as all of this is asked for several times. */
  function found(t: Trace): { rise: Rise | string; tafel: Tafel | null } {
    const [up, range] = [REACTIONS[reactionOf(current()!)].up, rangeFor(t)];
    const volts = voltsFor(t);
    const key = JSON.stringify([up, range, volts]);
    const mine = known.get(t.y) ?? known.set(t.y, new Map()).get(t.y)!;
    const rise = mine.get(key)?.rise ?? riseOf(t, up);
    if (!mine.has(key)) mine.set(key, { rise, tafel: typeof rise === "string" ? null : tafelOf(rise, range, volts) });
    return mine.get(key)!;
  }
  const level = () => (plain(set.level)! > 0 ? plain(set.level)! : 10) / 1000;
  const voltsFor = (t: Trace) => startsAt(reactionOf(current()!), againstOf(t), plain(set.volts));
  const about = (t: Trace, name: string): About => ({
    name, density: isDensity(t), measured: isMeasured(t), reaction: reactionOf(current()!), against: againstOf(t), volts: voltsFor(t), level: level(),
    corrected: t.prep?.resistance !== undefined, rate: rateOf(t.recorded?.scan) ?? rateOf(t.name),
  });
  /** The chosen curve, and those on the figure that were recorded the same way round. */
  const together = (t: Trace): Trace[] => curves().filter((o) => o === t || (o.visible && unitNow(o) === unitNow(t) && (o.down === undefined || t.down === undefined || o.down === t.down)));
  /** The name of a curve says it, as long as only one way of it is there. */
  const namesOf = (all: Trace[]): string[] => {
    const short = all.map((t) => (t.loop === undefined ? t.name : curveName(t.name)));
    return new Set(short).size === all.length ? short : wholeNames(all);
  };
  const unitFor = (t: Trace): string => {
    const { rise, tafel } = found(t);
    const top = typeof rise === "string" ? 0 : rise.z.reduce((m, v) => Math.max(m, v), 0);
    return isMeasured(t) ? fittingUnit(isDensity(t) ? Math.max(level(), tafel?.to ?? 0) : top, isDensity(t)) : "";
  };
  const change = (range: [number, number] | undefined) => {
    [set.range, set.unit] = [range, range ? unitNow(current()!) : ""];
    again();
  };

  /** What is missing, and simulated data to see what the tool does. */
  function lacking(why: string): void {
    say(why);
    answer.append(el("button", { type: "button", id: "example-tafel", onclick: () => {
      const first = Math.max(0, ...host.traces().map((t) => t.id));
      host.add(exampleCatalysts());
      set = { ...start(), trace: host.traces().find((t) => t.id > first)?.id };
      again();
    } }, "Try simulated data"));
  }

  return {
    form() {
      const t = current();
      if (!t) return;
      const [u, { tafel }] = [unitFor(t), found(t)];
      const by = AMPERES[u] ?? 1;
      const reaction = reactionOf(t);
      form.append(
        field("Curve", choice(options(curves()), String(t.id), "Curve to measure", (v) => {
          set.trace = Number(v);
          set.back = !faster(curves().find((o) => o.id === set.trace)!);
          again();
        })),
        field("Reaction", choice((Object.keys(REACTIONS) as Reaction[]).map((r): [string, string] => [r, REACTIONS[r].name]), reaction, "Reaction on the electrode", (v) => {
          if (REACTIONS[v as Reaction].up !== REACTIONS[reaction].up) set.back = false;
          set.reaction = v as Reaction;
          again();
        })),
      );
      const box = (key: "volts" | "level", label: string, hint: string) => number(set[key], label, (v) => {
        set[key] = v;
        host.redraw();
      }, hint);
      if (REACTIONS[reaction].volts === undefined) form.append(field("Equilibrium potential (V)", box("volts", "Potential at which the reaction would run without any loss, in V, on the scale of the curve", "for \u03b7")));
      if (isDensity(t)) form.append(field("Overpotential at (mA/cm\u00b2)", box("level", "Current density at which the overpotential is given, in milliamperes per square centimetre", "10")));
      if (tafel || set.range) {
        const unit = u && ` (${ampsText(u, isDensity(t)).replace(" cm^{\u22122}", "/cm\u00b2")})`;
        const [from, to] = ends(["Current at which the fit begins", "Current at which the fit ends"], rangeFor(t) ?? (tafel ? [tafel.from, tafel.to] : undefined), (v) => String(Number((v / by).toPrecision(3))), change, { read: (v) => Number(v) * by, above: 0 });
        form.append(field(`Fit from${unit}`, from), field(`to${unit}`, to));
      }
      form.append(
        field("On the figure", choice([["line", "The Tafel plot"], ["none", "The curves"]], set.show, "What the figure shows", (v) => {
          set.show = v as typeof set.show;
          again();
        })),
      );
      if (set.show === "line") form.append(field("Dragging on the figure", choice([["fit", "Sets the range of the fit"], ["zoom", "Zooms"]], set.drag, "What dragging does", (v) => {
        set.drag = v as typeof set.drag;
        host.redraw();
      })));
      if (set.range) form.append(el("button", { type: "button", className: "quiet", onclick: () => change(undefined) }, "Suggest a range"));
    },
    result() {
      const t = current();
      if (!t) return lacking("This needs the current of a catalyst against the potential. If you have it, check what it is set to in the list of traces.");
      const all = together(t);
      const names = namesOf(all);
      const { rise } = found(t);
      if (typeof rise === "string") return p.strict ? say(rise) : lacking(rise);
      const back = waysIn(host.traces(), t).find((o) => o !== t && o.down !== t.down && (o.cycle === t.cycle || t.cycle === undefined));
      const other = back && found(back).rise;
      const r = tafelReport(rise, about(t, names[all.indexOf(t)]), rangeFor(t), typeof other === "string" ? undefined : other);
      if (typeof r === "string") return say(r);
      show(names[all.indexOf(t)], r, { key: `tafel ${t.id}`, traces: waysIn(host.traces(), t) });
      if (all.length < 2) return;
      const u = unitFor(t);
      const unit = u && ` (${ampsText(u, isDensity(t))})`;
      const at = `${figure(1000 * level())} mA cm^{\u22122}`;
      const loss = all.every((o) => voltsFor(o) !== undefined);
      const body = all.map((o, i) => {
        const { rise: one, tafel: f } = found(o);
        const e = typeof one === "string" || !isDensity(o) ? undefined : reached(one, level())?.e;
        const shown = e === undefined ? dash : loss ? (1000 * REACTIONS[reactionOf(t)].up * (e - voltsFor(o)!)).toFixed(0) : e.toFixed(3);
        return [names[i], ...(isDensity(t) ? [shown.replace("-", "\u2212")] : []), f ? slopeText(f) : dash, f ? `${figure(f.from / (AMPERES[u] ?? 1), 2)}\u2013${figure(f.to / (AMPERES[u] ?? 1), 2)}` : dash];
      });
      answer.append(
        el("h3", {}, "Every curve on the figure"),
        ...copyable(["Curve", ...(isDensity(t) ? [loss ? `\u03b7 at ${at} (mV)` : `E at ${at} (V)`] : []), "Tafel slope (mV/decade)", `Fitted between${unit}`], body, "tafel-all"),
        el("p", { className: "small" }, rangeFor(t) ? "All of them are fitted over the range that you set." : "Each is fitted where its slope is lowest and steady."),
      );
    },
    view(): View | null {
      const t = current();
      if (!t || set.show === "none" || !found(t).tafel) return null;
      const u = unitFor(t);
      const by = AMPERES[u] ?? 1;
      const { up } = REACTIONS[reactionOf(t)];
      const all = together(t).filter((o) => found(o).tafel);
      const loss = all.every((o) => voltsFor(o) !== undefined);
      const names = namesOf(all);
      const J = isDensity(t) ? "j" : "i";
      const height = (o: Trace, e: number) => (loss ? up * (e - voltsFor(o)!) : e);
      const series = all.flatMap((o, i): Series[] => {
        const { rise, tafel: f } = found(o) as { rise: Rise; tafel: Tafel };
        const at = Array.from(rise.z.keys()).filter((k) => k >= rise.start && rise.z[k] > 0);
        const points = tidy(at.map((k) => Math.log10(rise.z[k] / by)), at.map((k) => height(o, rise.e[k])));
        const line = Float64Array.of(Math.log10(f.from / by) - 0.3, Math.log10(f.to / by) + 0.3);
        return [
          { label: names[i], suffix: ` (${slopeText(f)} mV/decade)`, color: host.look(o).color, dash: "", ...points, ...(points.x.length <= SINGLE && { marks: "points" as const }) },
          { label: "Fit", unnamed: true, color: "#191919", dash: "4 2", x: line, y: line.map((v) => height(o, f.at1 + up * f.slope * (v + Math.log10(by)))) },
        ];
      });
      const fits = all.map((o) => found(o).tafel!);
      const ends = series.map((s) => s.x[s.x.length - 1]);
      const one = found(t).tafel!;
      return {
        series, high: true, ownUnit: true, from: all,
        range: [Math.log10(one.from / by), Math.log10(one.to / by)],
        view: [Math.log10(Math.min(...fits.map((f) => f.from)) / by) - 0.7, Math.max(...ends) + 0.05],
        xLabel: `log (${J}${u && ` / ${ampsText(u, isDensity(t))}`})`,
        yLabel: loss ? "Overpotential \u03b7 (V)" : voltsLabel(all),
        hint: "The dashed lines are the fits. Their slope is the Tafel slope.",
        caption: `Tafel plot${all.length > 1 ? "s" : ""} of ${all.length > 1 ? "[samples]" : "[sample]"} in [electrolyte]: the ${loss ? "overpotential" : "potential"} against the logarithm of the current${isDensity(t) ? " density" : ""}. The dashed line${all.length > 1 ? "s are linear fits" : " is a linear fit"} with ${all.length > 1 ? "Tafel slopes" : "a Tafel slope"} of ${words(fits.map(slopeText))} mV/decade.`,
      };
    },
    dragFits: () => set.drag === "fit" && set.show === "line" && curves().length > 0,
    dragged([a, b]) {
      const t = current();
      if (!t) return;
      const by = AMPERES[unitFor(t)] ?? 1;
      change([a, b].map((v) => Number((by * 10 ** v).toPrecision(3))) as [number, number]);
    },
    reset() {
      set = start();
    },
    state(of) {
      const t = of && current();
      return { ...structuredClone(set), ...(t && { trace: set.trace ?? t.id, reaction: reactionOf(t) }) };
    },
    load(saved) {
      set = taken(start(), saved);
      if (!(set.reaction in REACTIONS)) set.reaction = "";
    },
    swap(next) {
      const was = set;
      const { reaction, volts, level } = was;
      set = (next as typeof set | undefined) ?? { ...start(), reaction, volts, level };
      return was;
    },
  };
}
