import { againstOf, ampsText, AMPERES, fittingUnit, isDensity, isMeasured } from "../core/currents";
import type { FigureLabel, Series, Under } from "../core/figure";
import { canSpread } from "../core/prepare";
import { backOf, coefficientOf, currentsLike, LEVELS, potentialOf, rateFit, rateOf, ratePoint, rateReport, redoxOf, redoxReport, type About, type RatePoint, type Redox, type RedoxRow } from "../core/redox";
import { menuNames } from "../core/names";
import { DISTINCT } from "../core/palette";
import { curveName, firstWays } from "../core/sweeps";
import type { Trace } from "../core/trace";
import type { Couple, RedoxPeak } from "../core/voltammetry";
import { waysIn } from "./charges";
import { choice, copyable, el, pointing, rich, table } from "./dom";
import { drawnAt, nothingNear, taken, type Drawn, type Parts, type ToolPanel, type View } from "./panel";

const dash = "\u2014";
const flat = (s: string) => s.replace(/[_^]\{([^{}]*)\}/g, "$1");
const plain = (v: string) => (v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined);
const plus = (v: string) => ((plain(v) ?? 0) > 0 ? plain(v) : undefined);
const volts = (v: number | undefined, d = 3) => (v === undefined ? dash : v.toFixed(d).replace("-", "\u2212"));

export interface RedoxTools {
  peaks: ToolPanel & { labels(plotted: Drawn[]): FigureLabel[]; unders(plotted: Drawn[]): Under[] };
  rates: ToolPanel;
}

/** The peaks of voltammograms, and how they grow with the scan rate. */
export function redoxTools(p: Parts): RedoxTools {
  const { host, form, answer, field, check, number, say, show, again } = p;
  const start = () => ({
    trace: undefined as number | undefined,
    under: "best" as "best" | "line",
    /** Lines that were put under peaks by hand. They hold for every curve that has a peak there. */
    typed: [] as { e: number; ox: boolean; range: [number, number] }[],
    /** The potential of the row that the working is for, and its cycle. */
    at: undefined as number | undefined,
    cycle: undefined as number | undefined,
    write: "peaks" as "peaks" | "half" | "none",
    lines: true,
    drag: "zoom" as "zoom" | "ox" | "red",
    ferrocene: "",
    below: "4.8",
    on: false,
  });
  let set = start();
  let missed = "";
  const known = new Map<string, { of: Float64Array[]; r: Redox }>();

  const curves = () => firstWays(host.traces().filter((t) => t.kind === "cv"));
  const nameOf = (t: Trace) => (t.loop === undefined ? t.name : curveName(t.name));
  const waysOf = (t: Trace) => waysIn(host.traces(), t);
  const seen = (t: Trace) => waysOf(t).some((w) => w.visible);
  const current = () => curves().find((t) => t.id === set.trace) ?? curves().find(seen) ?? curves()[0];

  /** Finding peaks takes a moment, so they are kept until the readings change. */
  function redox(t: Trace): Redox {
    const ways = waysOf(t);
    const some = ways.some((w) => w.visible);
    const sign = t.prep?.down === undefined ? undefined : t.prep.down ? -1 : 1;
    const key = JSON.stringify([t.id, set.under, set.typed, sign, some && ways.map((w) => w.visible)]);
    const had = known.get(key);
    if (had && had.of.length === 2 * ways.length && had.of.every((v, i) => v === (i % 2 ? ways[i >> 1].y : ways[i >> 1].x))) return had.r;
    if (known.size > 200) known.clear();
    const r = redoxOf(ways, { under: set.under, typed: set.typed, sign }, (i) => !some || ways[i].visible);
    known.set(key, { of: ways.flatMap((w) => [w.x, w.y]), r });
    return r;
  }
  /** The row that was asked for, or the one whose peaks stand out most. */
  const nearIn = (rows: RedoxRow[]): RedoxRow[] =>
    set.at === undefined ? [] : rows.filter((r) => Math.abs(potentialOf(r) - set.at!) < 0.06).sort((a, b) => Number(b.cycle === set.cycle) - Number(a.cycle === set.cycle) || Math.abs(potentialOf(a) - set.at!) - Math.abs(potentialOf(b) - set.at!));
  function chosenIn(rows: RedoxRow[], energy = false): RedoxRow {
    const high = (r: RedoxRow) => (r.couple ? 1e3 : 1) * Math.max(r.ox?.height ?? 0, r.red?.height ?? 0);
    const near = nearIn(rows)[0];
    if (near) return near;
    if (energy) {
      // a HOMO follows from the first oxidation, and a LUMO from the first reduction
      const best = rows.reduce((a, b) => (high(b) > 1.02 * high(a) ? b : a));
      const isOx = (r: RedoxRow) => (r.couple ? r.couple.first === "ox" : !!r.ox);
      const like = rows.filter((r) => isOx(r) === isOx(best) && r.cycle === best.cycle && Math.max(r.ox?.height ?? 0, r.red?.height ?? 0) > 0.1 * Math.max(best.ox?.height ?? 0, best.red?.height ?? 0));
      return like.reduce((a, b) => ((potentialOf(b) < potentialOf(a)) === isOx(best) ? b : a));
    }
    return rows.reduce((a, b) => (high(b) > 1.02 * high(a) ? b : a));
  }
  function about(t: Trace): About {
    const against = againstOf(t);
    const own = /^Fc/.test(against ?? "") ? 0 : plain(set.ferrocene);
    return {
      name: nameOf(t), density: isDensity(t), measured: isMeasured(t), scan: t.recorded?.scan, against, corrected: t.prep?.resistance !== undefined,
      ...(own !== undefined && { energy: { ferrocene: own, below: Number(set.below) } }),
    };
  }

  function build(): void {
    if (!curves().length) return;
    set.on = true;
    const t = current();
    form.append(
      field("Voltammogram", choice(menuNames(curves().map(nameOf)).map((name, i) => [String(curves()[i].id), flat(name)]), String(t.id), "Voltammogram", (v) => {
        set.trace = Number(v);
        again();
      })),
      field("Measure currents from", choice([["best", "Automatic (each peak)"], ["line", "A straight line"]], set.under, "What peak currents are measured from", (v) => {
        set.under = v as typeof set.under;
        again();
      })),
      field("On the figure", choice([["peaks", "Potentials of the peaks"], ["half", "Half-wave potentials"], ["none", "Nothing"]], set.write, "What is written on the figure", (v) => {
        set.write = v as typeof set.write;
        host.redraw();
      })),
      field("Dragging on the figure", choice([["zoom", "Zooms"], ["ox", "Sets an anodic baseline"], ["red", "Sets a cathodic baseline"]], set.drag, "What dragging does", (v) => {
        set.drag = v as typeof set.drag;
        host.redraw();
      })),
    );
    if (!/^Fc/.test(againstOf(t) ?? "")) form.append(field("E\u00bd of ferrocene (V)", number(set.ferrocene, "Half-wave potential of ferrocene on the same scale, in V, for the energies of HOMO and LUMO", (v) => (set.ferrocene = v), "for HOMO")));
    form.append(
      field("Ferrocene lies at", choice(LEVELS.map((v): [string, string] => [String(v), `\u2212${v} eV`]), set.below, "Energy of ferrocene against the vacuum", (v) => {
        set.below = v;
        p.refresh();
      })),
      check("Draw the lines under the peaks", set.lines, (on) => {
        set.lines = on;
        host.redraw();
      }),
    );
    if (set.typed.length) form.append(el("button", { type: "button", className: "quiet", id: "undo-lines", onclick: () => {
      set.typed = [];
      again();
    } }, set.typed.length > 1 ? `Undo the ${set.typed.length} lines set by hand` : "Undo the line set by hand"));
  }

  function result(): void {
    if (!curves().length) return say("This needs a voltammogram. If you have one, check what it is set to in the list of traces.");
    const t = current();
    const r = redox(t);
    if (missed) answer.append(el("p", { className: "warn" }, missed));
    missed = "";
    if (!r.rows.length) return say("No peak stands out in this voltammogram. A blank subtracted under \u201cPrepare the data\u201d can bring a small one out.");
    if (r.over) answer.append(el("p", { className: "small" }, "Here oxidation gives a negative current, and the peaks were read accordingly. Under \u201cPrepare the data\u201d you can invert the current, or say that oxidation gives a positive one."));
    if (p.strict && set.at !== undefined && !nearIn(r.rows).length) return say(nothingNear("peak", set.at, r.rows.map(potentialOf), (v) => `${volts(v, 2)} V`));
    const a = about(t);
    const chosen = chosenIn(r.rows, a.energy !== undefined);
    const c = currentsLike(r.peaks, a);
    const cycles = new Set(r.rows.map((q) => q.cycle)).size > 1;
    const cells = (q: RedoxRow) => [
      volts(q.ox?.e), volts(q.red?.e), volts(q.couple?.half), q.couple ? (1000 * q.couple.apart).toFixed(0) : dash, q.ox ? c.number(q.ox.height) : dash, q.red ? c.number(q.red.height) : dash,
      q.couple ? backOf(q.couple).value.toFixed(2) : dash,
    ];
    const unit = c.unit && ` (${c.unit})`;
    const heads = ["E_{pa} (V)", "E_{pc} (V)", "E_{1/2} (V)", "\u0394E_{p} (mV)", `i_{pa}${unit}`, `i_{pc}${unit}`, "i_{p}, reverse/forward"];
    const body = r.rows.map((q) => {
      const where = `${volts(potentialOf(q))} V${cycles ? `, cycle ${q.cycle}` : ""}`;
      const radio = el("input", { type: "radio", name: "band", checked: q === chosen });
      radio.setAttribute("aria-label", `Show the working for ${where}`);
      radio.onchange = () => {
        [set.at, set.cycle] = [potentialOf(q), q.cycle];
        p.refresh();
        answer.querySelector<HTMLInputElement>("input[type=radio]:checked")?.focus();
      };
      return pointing(el("tr", {}, el("td", {}, radio), ...[...(cycles ? [String(q.cycle)] : []), ...cells(q)].map((v) => el("td", {}, v))), "V", potentialOf(q));
    });
    answer.append(table(["", ...(cycles ? ["Cycle"] : []), ...heads].map((h) => (h ? rich(h) : h)), body, "redox"));
    if (r.others) answer.append(el("p", { className: "small" }, `${r.others} more ${r.others > 1 ? "peaks stand out less. They are" : "peak stands out less. It is"} most likely noise, and left out.`));
    const at = potentialOf(chosen);
    show(`${nameOf(t)}: ${chosen.couple ? "redox couple" : "peak"} at ${volts(at, 2)} V`, redoxReport(a, r, chosen), { key: `redox ${t.id} ${chosen.cycle} ${at.toFixed(2)}`, traces: waysOf(t) });
    answer.append(...together(t, chosen));
  }

  /** The same couple in every voltammogram on the figure. */
  function together(t: Trace, chosen: RedoxRow): HTMLElement[] {
    const mates = curves().filter((o) => seen(o) && o.yUnit === t.yUnit && isDensity(o) === isDensity(t));
    if (mates.length < 2) return [];
    const all = mates.map((o) => ({ o, row: alike(redox(o).rows, chosen) }));
    const peaks = all.flatMap(({ row }) => [row?.ox, row?.red].filter((q): q is RedoxPeak => q !== undefined));
    const c = currentsLike(peaks, about(t));
    const unit = c.unit && ` (${c.unit})`;
    return [
      el("h3", {}, "In every voltammogram"),
      ...copyable(["Voltammogram", "E_{pa} (V)", "E_{pc} (V)", "E_{1/2} (V)", "\u0394E_{p} (mV)", `i_{pa}${unit}`, `i_{pc}${unit}`], all.map(({ o, row }) => [nameOf(o), volts(row?.ox?.e), volts(row?.red?.e), volts(row?.couple?.half), row?.couple ? (1000 * row.couple.apart).toFixed(0) : dash, row?.ox ? c.number(row.ox.height) : dash, row?.red ? c.number(row.red.height) : dash]), "redox-all"),
    ];
  }

  /** The peaks of each way on the figure, with where it is drawn. */
  function onFigure(plotted: Drawn[]): { of: number; q: RedoxPeak; row: RedoxRow; up: (y: number) => number }[] {
    return plotted.flatMap(({ trace, points }, of) => {
      if (trace.kind !== "cv") return [];
      const ways = waysOf(trace);
      const way = ways.indexOf(trace);
      return redox(ways[0]).rows.flatMap((row) => [row.ox, row.red].flatMap((q) => (q?.way === way ? [{ of, q, row, up: drawnAt(trace, points) }] : [])));
    });
  }

  const peaks: RedoxTools["peaks"] = {
    form: build,
    result,
    view: () => null,
    dragFits: () => set.drag !== "zoom" && curves().length > 0,
    dragged(range) {
      const t = current();
      const rows = redox(t).rows;
      const ox = set.drag === "ox";
      const all = rows.flatMap((r) => (ox ? r.ox : r.red) ?? []);
      const chosen = rows.length ? chosenIn(rows, about(t).energy !== undefined) : undefined;
      // the line belongs to the peak that was chosen, or to the one that comes next after it
      const target = (ox ? chosen?.ox : chosen?.red) ?? all.sort((a, b) => Math.abs(a.e - (range[0] + range[1]) / 2) - Math.abs(b.e - (range[0] + range[1]) / 2))[0];
      if (!target) missed = `There is no ${ox ? "oxidation" : "reduction"} here to put a line under.`;
      else {
        const was = set.typed;
        set.typed = [...was.filter((q) => q.ox !== ox || Math.abs(q.e - target.e) >= 0.03), { e: target.e, ox, range }];
        if (!redox(t).peaks.some((q) => q.typed && q.ox === ox && Math.abs(q.e - target.e) < 0.03)) {
          set.typed = was;
          missed = `A line through the current from ${volts(range[0], 2)} to ${volts(range[1], 2)} V would run above the peak, so nothing was changed.`;
        }
      }
      again();
    },
    reset() {
      set = start();
    },
    state(of) {
      const rows = of ? redox(of[0]).rows : [];
      const one = rows.length ? chosenIn(rows, !!of && about(of[0]).energy !== undefined) : undefined;
      return { ...structuredClone(set), ...(of && { trace: of[0].id }), ...(one && { at: potentialOf(one), cycle: one.cycle }) };
    },
    load(saved) {
      set = taken(start(), saved);
      set.typed = (set.typed as unknown[]).filter((q): q is (typeof set.typed)[number] => {
        const v = q as { e?: unknown; ox?: unknown; range?: unknown } | null;
        return v !== null && typeof v === "object" && Number.isFinite(v.e) && typeof v.ox === "boolean" && Array.isArray(v.range) && v.range.length === 2 && v.range.every(Number.isFinite);
      });
      // until 0.34 the first peak dying away was a choice of its own, which what suits each peak does now
      if (set.under !== "line") set.under = "best";
      if (!LEVELS.map(String).includes(set.below)) set.below = "4.8";
    },
    swap(next) {
      const was = set;
      const { under, typed, ferrocene, below } = was;
      set = (next as typeof set | undefined) ?? { ...start(), ...structuredClone({ under, typed, ferrocene, below }) };
      return was;
    },
    labels(plotted) {
      if (!set.on || set.write === "none") return [];
      const all = onFigure(plotted);
      const out: { label: FigureLabel; ox: boolean; x: number }[] = [];
      const put = (x: number, y: number, below: boolean, ox: boolean, of: number) => {
        // one number says it for all curves that have a peak there
        if (Number.isFinite(y) && !out.some((q) => q.ox === ox && Math.abs(q.x - x) < 0.08)) out.push({ ox, x, label: { x, y, text: volts(x), below, of } });
      };
      if (set.write === "half") {
        for (const { q, row, of, up } of all.sort((a, b) => b.q.height - a.q.height)) if (row.couple && q === (row.couple.first === "ox" ? row.ox : row.red)) put(row.couple.half, up(q.top), up(q.top) < up(q.base[q.base.length - 1][1]), true, of);
      } else for (const { q, of, up } of all.sort((a, b) => b.q.height - a.q.height)) put(q.e, up(q.top), up(q.top) < up(q.base[q.base.length - 1][1]), q.ox, of);
      return out.map((q) => q.label);
    },
    unders(plotted) {
      if (!set.on || !set.lines) return [];
      const by = new Map<number, [number, number][][]>();
      for (const { of, q, up } of onFigure(plotted)) {
        const base = q.base.map(([x, y]): [number, number] => [x, up(y)]);
        by.set(of, [...(by.get(of) ?? []), base, [base[base.length - 1], [q.e, up(q.top)]]]);
      }
      return [...by].map(([of, paths]) => ({ of, paths }));
    },
  };

  /* ---------- scan rates ---------- */

  const fresh = () => ({
    peak: "ox" as "ox" | "red",
    plot: "root" as "root" | "log",
    n: "1",
    amount: "",
    area: "",
    /** Scan rates that were typed, in mV/s, by trace. */
    typed: {} as Record<string, string>,
  });
  let how = fresh();

  /** The row of another curve that belongs to the same reaction. */
  function alike(rows: RedoxRow[], chosen: RedoxRow): RedoxRow | undefined {
    const at = potentialOf(chosen);
    const near = rows.filter((r) => Math.abs(potentialOf(r) - at) < 0.1 && (!chosen.couple || r.couple));
    return near.sort((a, b) => Number(b.cycle === chosen.cycle) - Number(a.cycle === chosen.cycle) || Math.abs(potentialOf(a) - at) - Math.abs(potentialOf(b) - at))[0];
  }
  const rateNow = (t: Trace): number | undefined => {
    const typed = plus(how.typed[t.id] ?? "");
    return typed !== undefined ? typed / 1000 : (rateOf(nameOf(t)) ?? rateOf(t.recorded?.scan));
  };
  /** The curves on the figure that go together, with the peak of each. */
  function measured(): { t: Trace; rate?: number; q?: RedoxPeak; couple?: Couple }[] {
    const list = curves().filter(seen);
    if (!list.length) return [];
    const t = list.find((o) => o === current()) ?? list[0];
    const rows = redox(t).rows;
    if (!rows.length) return [];
    const chosen = chosenIn(rows);
    return list.filter((o) => o.yUnit === t.yUnit && isDensity(o) === isDensity(t)).map((o) => {
      const row = o === t ? chosen : alike(redox(o).rows, chosen);
      return { t: o, rate: rateNow(o), q: how.peak === "ox" ? row?.ox : row?.red, couple: row?.couple };
    });
  }
  /** The resistance that was taken out of a curve, for its currents as they are now. */
  const ohmsIn = (t: Trace) => (t.prep?.resistance ?? 0) * (t.prep?.area && canSpread(t) ? t.prep.area : 1);
  const pointsNow = (): RatePoint[] => measured().flatMap(({ t, rate, q, couple }) => (rate !== undefined && q ? [ratePoint(nameOf(t), rate, q, couple, ohmsIn(t))] : []));
  const areaOf = (t: Trace): number | undefined => plus(how.area) ?? plus((t.recorded?.area ?? "").replace(/ cm\u00b2$/, ""));
  function setup() {
    const t = curves().find(seen);
    return t && { density: isDensity(t), ox: how.peak === "ox", n: plus(how.n) ?? 1, amount: plus(how.amount), area: areaOf(t) };
  }

  const rates: ToolPanel = {
    form() {
      const list = measured();
      if (!list.length) return;
      const t = list[0].t;
      const box = (key: "n" | "amount" | "area", label: string, hint: string) =>
        number(how[key], label, (v) => {
          how[key] = v;
          host.redraw();
        }, hint);
      form.append(
        field("Peak", choice([["ox", "Oxidation"], ["red", "Reduction"]], how.peak, "Which peak", (v) => {
          how.peak = v as typeof how.peak;
          again();
        })),
        field("Plot", choice([["root", "Current against \u221av"], ["log", "log i against log v"]], how.plot, "What to plot", (v) => {
          how.plot = v as typeof how.plot;
          again();
        })),
        field("Electrons", box("n", "How many electrons are exchanged", "1")),
        field("Concentration (mmol/L)", box("amount", "Concentration of the substance, in mmol per litre", "for D")),
      );
      if (!isDensity(t)) form.append(field("Electrode (cm\u00b2)", box("area", "Area of the electrode, in square centimetres", t.recorded?.area ? `file: ${t.recorded.area.replace(/ cm\u00b2$/, "")}` : "for D")));
    },
    result() {
      const list = measured();
      if (list.length < 3) return say("This needs voltammograms of the same solution at three scan rates or more, all of them on the figure, with a peak in each.");
      const c = currentsLike(list.flatMap(({ q }) => q ?? []), about(list[0].t));
      const body = list.map(({ t, rate, q }) => {
        const b = el("input", { type: "number", step: "any", min: "0", value: how.typed[t.id] ?? "", placeholder: rate === undefined ? "mV/s" : String(Number((1000 * rate).toPrecision(4))) });
        b.setAttribute("aria-label", `Scan rate of ${nameOf(t)}, in mV/s`);
        b.onchange = () => {
          if (b.value.trim() === "") delete how.typed[t.id];
          else how.typed[t.id] = b.value;
          again();
        };
        return el("tr", {}, el("td", {}, rich(nameOf(t))), el("td", {}, b), el("td", {}, volts(q?.e)), el("td", {}, q ? c.number(q.height) : dash));
      });
      answer.append(table(["Voltammogram", "Scan rate (mV/s)", "Peak at (V)", rich(`Peak current${c.unit && ` (${c.unit})`}`)], body, "rates"));
      const given = setup();
      const r = given && rateReport(pointsNow(), given);
      if (!r) return say(list.some((q) => q.rate === undefined) ? "Type the scan rates that aren\u2019t known yet." : "Three different scan rates are needed.");
      if (!plus(how.amount) || !(isDensity(list[0].t) || areaOf(list[0].t))) say("For the diffusion coefficient, type the concentration and the area of the electrode.");
      show("Peak current against scan rate", r, { key: `rates ${how.peak} ${list.map((q) => q.t.id).join(" ")}`, traces: list.flatMap((q) => waysOf(q.t)) });
    },
    view(): View | null {
      const [points, a] = [pointsNow(), setup()];
      const f = rateFit(points);
      if (!f || !a) return null;
      const log = how.plot === "log";
      const u = fittingUnit(Math.max(...points.map((q) => q.i)), a.density);
      const unit = isMeasured(curves().find(seen)!) ? ampsText(u, a.density) : "";
      const by = unit ? AMPERES[u] : 1;
      const sorted = [...points].sort((p1, p2) => p1.rate - p2.rate);
      const x = Float64Array.from(sorted, (q) => (log ? Math.log10(q.rate) : Math.sqrt(q.rate)));
      const y = Float64Array.from(sorted, (q) => (log ? Math.log10(q.i / by) : q.i / by));
      const [from, to] = [log ? x[0] : 0, x[x.length - 1]];
      const pad = 0.05 * (to - from);
      const mean = (v: Float64Array) => v.reduce((s, q) => s + q, 0) / v.length;
      const [m, b] = log ? [f.power, mean(y) - f.power * mean(x)] : [f.slope / by, f.intercept / by];
      const line = Float64Array.of(from, to + pad);
      const what = a.ox ? "Anodic" : "Cathodic";
      const D = coefficientOf(f, a, points);
      const series: Series[] = [
        { label: `${what} peak`, color: DISTINCT[a.ox ? 0 : 1], dash: "", x, y, marks: "points", names: sorted.map((q) => q.name) },
        { label: log ? `Slope ${f.power.toFixed(2)}` : `Fit, R^{2} = ${f.r2.toFixed(4)}`, color: "#191919", dash: "3 2", x: line, y: line.map((v) => m * v + b) },
      ];
      return {
        series, xLabel: log ? "log (v / V s^{\u22121})" : "v^{1/2} (V^{1/2} s^{\u22121/2})", yLabel: log ? `log (i_{p}${unit && ` / ${unit}`})` : `Peak current${unit && ` (${unit})`}`, ownUnit: true, high: log,
        view: log ? [from - pad, to + pad] : [0, to + pad], from: measured().flatMap((q) => waysOf(q.t)),
        caption: `${log ? "Logarithm of the" : "Randles\u2013\u0160ev\u010d\u00edk plot of the"} ${a.ox ? "anodic" : "cathodic"} peak current of [sample] in [solvent] against ${log ? "that of the scan rate" : "the square root of the scan rate"}. The dashed line is a linear fit${log ? ` with a slope of ${f.power.toFixed(2)}` : D === null ? "" : `, which gives ~{D} ${D.least ? "\u2265" : "="} ${D.value}`}.`,
        hint: "Point at a dot to see which voltammogram it is from.",
      };
    },
    dragFits: () => false,
    dragged() {},
    reset() {
      how = fresh();
    },
    // which peak is followed, and from which line it is measured, is set in the other tool
    state: (of) => ({ ...structuredClone(how), ...(of && { peaks: peaks.state([measured()[0].t]) }) }),
    load(saved) {
      how = taken(fresh(), saved);
      const { peaks: found } = (saved ?? {}) as { peaks?: unknown };
      if (found) peaks.load(found);
      how.typed = Object.fromEntries(Object.entries(how.typed ?? {}).filter(([, v]) => typeof v === "string"));
    },
    swap(next) {
      const was = how;
      how = (next as typeof how | undefined) ?? structuredClone(was);
      return was;
    },
  };
  return { peaks, rates };
}
