import { capacity, type Span as Part } from "../core/calorimetry";
import type { FigureLabel, Under } from "../core/figure";
import { unitNow } from "../core/labels";
import { valueAt } from "../core/process";
import { rateOfRamp } from "../core/thermal";
import type { Trace } from "../core/trace";
import { crystalsOf, heatReport, heatRows, heatText, heatUnit, notListed, rowNear, usualName, WHOLE, type Extra, type HeatOptions, type HeatRow } from "../core/transitions";
import { isHeat, KELVIN } from "../core/units";
import { full } from "../core/working";
import { choice, copyable, el, pointing, rich, table } from "./dom";
import { drawnAt, nothingNear, taken, type Drawn, type Parts, type ToolPanel } from "./panel";

const dash = "\u2014";
const flat = (s: string) => s.replace(/[_^]\{([^{}]*)\}/g, "$1");
const degrees = (v: number | undefined, d = 1) => (v === undefined ? dash : v.toFixed(d).replace("-", "\u2212"));
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export interface HeatTool extends ToolPanel {
  labels(plotted: Drawn[]): FigureLabel[];
  unders(plotted: Drawn[]): Under[];
  /** What is written on these curves, for the caption. */
  says(list: Trace[]): string;
}

/** Peaks and glass transitions of DSC curves. */
export function heatTool(p: Parts): HeatTool {
  const { host, form, answer, field, check, number, pick, options, say, show, cut, again } = p;
  const start = () => ({
    trace: undefined as number | undefined,
    least: "2",
    rate: "",
    /** The temperature of the row that the working is for, in \u00b0C. */
    at: undefined as number | undefined,
    /** Names and what doesn't count hold for every curve that ran the same way. */
    named: [] as { at: number; down: boolean; name: string }[],
    out: [] as { at: number; down: boolean }[],
    hand: [] as { id: number; kind: Part["kind"]; from: number; to: number }[],
    polymer: "",
    whole: "",
    part: "100",
    write: "both" as "both" | "temps" | "heats" | "none",
    lines: true,
    drag: "zoom" as "zoom" | "peak" | "glass",
    on: false,
  });
  let set = start();
  let missed = "";

  const curves = () => host.traces().filter((t) => t.kind === "dsc" && isHeat(t.xUnit));
  const current = () => pick(set.trace, curves());
  const plus = (v: string) => (v.trim() !== "" && Number(v) > 0 ? Number(v) : undefined);
  const typedRate = (t: Trace) => (rateOfRamp(t) === undefined ? plus(set.rate) : undefined);

  function settings(t: Trace): HeatOptions {
    const mine = <T extends { down: boolean }>(all: T[]) => all.filter((q) => q.down === !!t.down);
    return {
      least: set.least.trim() !== "" && Number(set.least) >= 0 ? Number(set.least) : 2,
      hand: set.hand.filter((h) => h.id === t.id).map(({ kind, from, to }) => ({ kind, from, to })),
      names: mine(set.named).map(({ at, name }) => ({ at, name })),
      out: mine(set.out).map((q) => q.at),
      rate: typedRate(t),
    };
  }
  const rowsOf = (t: Trace) => heatRows(t, settings(t));
  /** The one that was asked for, or the largest peak. */
  function chosenIn(rows: HeatRow[]): HeatRow {
    const size = (r: HeatRow) => (r.out ? 0 : 1) * (r.peak ? 1 + r.peak.heat : 0.5);
    return (set.at === undefined ? undefined : rowNear(rows, set.at)) ?? rows.reduce((a, b) => (size(b) > size(a) ? b : a));
  }

  /** The heat of melting of a perfect crystal that was chosen or typed. */
  function wholeOf(): { heat: number; name: string; cite?: (typeof WHOLE)[string]["cite"] } | null {
    const known = Object.hasOwn(WHOLE, set.polymer) ? WHOLE[set.polymer] : undefined;
    if (known) return known;
    const heat = plus(set.whole);
    return set.polymer === "own" && heat ? { heat, name: "the polymer" } : null;
  }
  function extra(t: Trace, rows: HeatRow[]): Extra {
    const whole = unitNow(t) === "W/g" ? wholeOf() : null;
    const of = whole && crystalsOf(rows, !!t.down, whole.heat, Math.min(100, plus(set.part) ?? 100) / 100);
    return { rate: typedRate(t), unfinished: whole ? notListed(t, settings(t)).unfinished : null, ...(whole && of && { crystals: { of, name: whole.name, cite: whole.cite } }) };
  }

  function build(): void {
    if (!curves().length) return;
    set.on = true;
    const t = current();
    const box = (key: "least" | "rate" | "whole" | "part", label: string, hint = "") =>
      number(set[key], label, (v) => {
        set[key] = v;
        host.redraw();
      }, hint);
    form.append(
      field("DSC curve", choice(options(curves()), String(t.id), "DSC curve", (v) => {
        set.trace = Number(v);
        again();
      })),
    );
    if (rateOfRamp(t) === undefined) form.append(field("Heating rate (\u00b0C/min)", box("rate", "How fast the sample was heated or cooled, in \u00b0C per minute", "such as 10")));
    form.append(
      field("Smallest peak (% of the tallest)", box("least", "Smallest peak to list, in percent of the height of the tallest", "2")),
      field("On the figure", choice([["both", "Names and temperatures"], ["heats", "Temperatures and \u0394H"], ["temps", "Temperatures"], ["none", "Nothing"]], set.write, "What is written at the peaks", (v) => {
        set.write = v as typeof set.write;
        host.redraw();
      })),
      field("Dragging on the figure", choice([["zoom", "Zooms"], ["peak", "Marks a peak"], ["glass", "Marks a glass transition"]], set.drag, "What dragging does", (v) => {
        set.drag = v as typeof set.drag;
        host.redraw();
      })),
    );
    if (curves().some((c) => unitNow(c) === "W/g")) {
      form.append(field("Crystallinity of", choice([["", "Not needed"], ...Object.entries(WHOLE).map(([k, w]): [string, string] => [k, `${w.name}, ${w.heat} J/g`]), ["own", "Another polymer"]], set.polymer, "Polymer whose crystallinity is calculated", (v) => {
        set.polymer = v;
        again();
      })));
      if (set.polymer === "own") form.append(field("\u0394H\u00b0 of a perfect crystal (J/g)", box("whole", "Heat of melting of a crystal without gaps, in joules per gram", "from the literature")));
      if (set.polymer) form.append(field("Polymer in the sample (%)", box("part", "Share of the polymer in the sample by mass, in percent", "100")));
    }
    form.append(check("Draw the lines behind the numbers", set.lines, (on) => {
      set.lines = on;
      host.redraw();
    }));
    const mine = set.hand.filter((h) => h.id === t.id);
    const undo = (id: string, text: string, which: (h: { id: number }) => boolean) =>
      form.append(el("button", { type: "button", className: "quiet", id, onclick: () => {
        set.hand = set.hand.filter((h) => !which(h));
        again();
      } }, text));
    if (mine.length) undo("undo-limits", mine.length > 1 ? `Undo the ${mine.length} marked by hand` : "Undo the one marked by hand", (h) => h.id === t.id);
    if (set.hand.length > mine.length) undo("undo-all-limits", "Undo those of every curve", () => true);
  }

  const cellsOf = (r: HeatRow, t: Trace, rate: number): string[] => {
    const perGram = unitNow(t) === "W/g";
    return r.peak
      ? [degrees(r.peak.top), degrees(r.peak.onset), degrees(r.peak.end), heatText(r.peak.heat), dash]
      : [degrees(r.glass!.middle), degrees(r.glass!.onset), degrees(r.glass!.end), dash, perGram ? full(capacity(r.glass!.step, rate), 2) : dash];
  };
  const headsOf = (t: Trace) => {
    const unit = heatUnit(unitNow(t));
    return ["Temperature (\u00b0C)", "Onset (\u00b0C)", "End (\u00b0C)", `\u0394H${unit && ` (${unit})`}`, "\u0394c_{p} (J/(g \u00b7 K))"];
  };
  const rateNow = (t: Trace) => rateOfRamp(t) ?? typedRate(t) ?? NaN;

  function result(): void {
    if (!curves().length) return say("This needs a DSC curve against temperature. If you have one, check what it is set to in the list of traces.");
    const t = current();
    const rows = rowsOf(t);
    if (missed) answer.append(el("p", { className: "warn" }, missed));
    missed = "";
    if (!rows) return say("The file doesn\u2019t say how fast the sample was heated, which is needed for heats. Type the heating rate.");
    const more = p.strict ? [] : besides(t);
    if (!rows.length) answer.append(...more);
    if (!rows.length) return say(more.some((q) => q.className !== "small") ? "There is nothing else that can be measured here." : "No peak or glass transition stands out here. Lower the smallest peak, or choose what to mark under \u201cDragging on the figure\u201d and drag across it.");
    if (p.strict && set.at !== undefined && !rowNear(rows, set.at)) return say(nothingNear("peak or step", set.at, rows.map((r) => r.at), (v) => `${degrees(v)} \u00b0C`));
    const chosen = chosenIn(rows);
    const down = !!t.down;
    const mark = (r: HeatRow) => ({ at: r.at, down });
    const body = rows.map((r, i) => {
      const what = usualName(r, down);
      const where = `the ${what} at ${degrees(r.at)} \u00b0C`;
      const radio = el("input", { type: "radio", name: "band", checked: r === chosen });
      radio.setAttribute("aria-label", `Show the working for ${where}`);
      radio.onchange = () => {
        set.at = r.at;
        p.refresh();
        answer.querySelector<HTMLInputElement>("input[type=radio]:checked")?.focus();
      };
      const mine = (q: { at: number; down: boolean }) => q.down === down && rowNear(rows, q.at) === r;
      const name = el("input", { type: "text", value: r.name ?? "", size: 10, autocomplete: "off", spellcheck: false, placeholder: r.glass ? "Tg" : "name" });
      name.setAttribute("aria-label", `Name of ${where}`);
      name.dataset.event = String(i);
      name.onchange = () => {
        const v = name.value.trim();
        set.named = set.named.filter((n) => !mine(n));
        if (v) set.named.push({ ...mark(r), name: v });
        below();
        host.redraw();
        host.measured();
      };
      const counts = el("input", { type: "checkbox", checked: !r.out });
      counts.setAttribute("aria-label", `Count ${where}, in every curve that ran the same way`);
      counts.dataset.counts = String(i);
      counts.onchange = () => {
        set.out = set.out.filter((q) => !mine(q));
        if (!counts.checked) set.out.push(mark(r));
        p.refresh();
        host.redraw();
        answer.querySelector<HTMLInputElement>(`[data-counts="${i}"]`)?.focus();
      };
      return pointing(el("tr", {}, el("td", {}, radio), el("td", {}, counts), el("td", {}, name), el("td", {}, `${capital(what)}${r.hand ? " (by hand)" : ""}`), ...cellsOf(r, t, rateNow(t)).map((c) => el("td", {}, rich(c)))), "C", r.at);
    });
    const top = el("div", {}, table(["", "Counts", "Name", "What it is", ...headsOf(t)], body, "heat"), ...more);
    answer.append(top);
    /** The working and the other curves, which depend on the names. */
    function below(): void {
      cut(top);
      const all = rowsOf(t) ?? [];
      const r = rowNear(all, chosen.at);
      if (r) show(`${t.name}: ${r.name ?? usualName(chosen, down)} at ${degrees(chosen.at)} \u00b0C`, heatReport(t, r, extra(t, all)), { key: `heat ${t.id} ${chosen.at.toFixed(0)}`, traces: [t] });
      answer.append(...together(t));
    }
    below();
  }

  /** What the search found and left out. */
  function besides(t: Trace): HTMLElement[] {
    const { unfinished: u, early, settled } = notListed(t, settings(t));
    const out: HTMLElement[] = [];
    if (u) out.push(el("p", { className: "warn", id: "heat-unfinished" }, `The run ended in the middle of a peak${u.left < 0.98 ? ` near ${degrees(u.top)} \u00b0C` : ""}: the curve leaves its level at about ${degrees(u.from)} \u00b0C and isn\u2019t back when the run ends. The peak is ${u.exo ? "exothermic" : "endothermic"}, and its enthalpy can\u2019t be measured. Let the next run go on until the curve is level again, about ${t.down ? "20 \u00b0C lower" : "20 \u00b0C higher"} than the peak.`));
    for (const e of early) {
      out.push(el("p", { className: "warn heat-early" }, `There is also a step at ${degrees(e.at)} \u00b0C, ${Math.round(e.after)} s after the start, where a calorimeter is often still settling, so it isn\u2019t in the table. If it can be a glass transition, begin the next run about 50 \u00b0C ${t.down ? "above" : "below"} it. `, el("button", { type: "button", className: "quiet", onclick: () => {
        set.hand = [...set.hand, { id: t.id, kind: "glass", from: e.span.from, to: e.span.to }];
        set.at = e.at;
        again();
      } }, "Count it all the same")));
    }
    if (!early.length && !rowsOf(t)?.some((r) => r.glass)) out.push(el("p", { className: "small", id: "heat-settled" }, `Glass transitions aren\u2019t looked for ${t.down ? "above" : "below"} ${degrees(settled)} \u00b0C, in the first 100 s of the run, because a calorimeter is often still settling then. If one may lie there, look at the curve and mark it by hand.`));
    return out;
  }

  /** What every curve on the figure shows. */
  function together(t: Trace): HTMLElement[] {
    const mates = curves().filter((o) => (o.visible || o === t) && unitNow(o) === unitNow(t));
    const names = options(mates).map(([, n]) => n);
    const all = mates.flatMap((o, i) => {
      const rows = rowsOf(o)?.filter((r) => !r.out);
      return rows?.length ? [{ o, name: names[i], rows }] : [];
    });
    const out: HTMLElement[] = [];
    if (all.length > 1) {
      const body = all.flatMap(({ o, name, rows }) => rows.map((r) => [name, r.name ?? capital(usualName(r, !!o.down)), ...cellsOf(r, o, rateNow(o))]));
      out.push(el("h3", {}, "Every curve on the figure"), ...copyable(["Curve", "What", ...headsOf(t)], body, "heat-all"));
    }
    const shares = all.flatMap(({ o, name, rows }) => {
      const x = extra(o, rows).crystals?.of;
      return x ? [[name, heatText(x.melted), o.down ? dash : heatText(x.formed), x.share.toFixed(1)]] : [];
    });
    if (shares.length > 1) out.push(el("h3", {}, "Crystallinity"), ...copyable(["Curve", "\u0394H of melting, or of crystallisation on cooling (J/g)", "\u0394H of cold crystallisation (J/g)", "X_{c} (%)"], shares, "heat-crystals"));
    return out;
  }

  /** The figure can be in K. */
  const onAxis = (v: number) => (host.unit() === "K" ? v + KELVIN : v);
  const fromAxis = (v: number) => (host.unit() === "K" ? v - KELVIN : v);
  const drawnRows = (plotted: Drawn[]) =>
    plotted.flatMap(({ trace: t, points }, of) => (t.kind !== "dsc" || !isHeat(t.xUnit) ? [] : (rowsOf(t) ?? []).filter((r) => !r.out).map((r) => ({ t, points, of, r }))));

  return {
    form: build,
    result,
    view: () => null,
    dragFits: () => set.drag !== "zoom" && curves().length > 0,
    dragged(range) {
      const t = current();
      const [from, to] = range.map(fromAxis);
      const kind = set.drag === "glass" ? "glass" : "peak";
      const ends = [t.x[0], t.x[t.x.length - 1]].map((v) => (t.xUnit === "K" ? v - KELVIN : v));
      const [a, b] = [Math.max(from, ends[0]), Math.min(to, ends[1])];
      const was = set.hand;
      // a new choice takes the place of an older one that it covers for the most part
      set.hand = [...was.filter((h) => h.id !== t.id || Math.min(h.to, b) - Math.max(h.from, a) < 0.5 * Math.min(h.to - h.from, b - a)), { id: t.id, kind, from: a, to: b }];
      const made = b > a ? rowsOf(t)?.find((r) => r.hand && r.span.from === a && r.span.to === b) : undefined;
      if (made) set.at = made.at;
      else {
        set.hand = was;
        missed = kind === "peak" ? `Nothing stands out from a straight line between ${degrees(from)} and ${degrees(to)} \u00b0C in ${flat(t.name)}.` : `No step was found between ${degrees(from)} and ${degrees(to)} \u00b0C in ${flat(t.name)}. Drag from a straight part before the step to a straight part after it.`;
      }
      again();
    },
    reset() {
      set = start();
    },
    state(of) {
      const rows = (of && rowsOf(of[0])) || [];
      return { ...structuredClone(set), ...(of && { trace: of[0].id }), ...(rows.length && { at: chosenIn(rows).at }) };
    },
    load(saved) {
      set = taken(start(), saved);
      const good = (v: unknown, numbers: string[], more: (q: Record<string, unknown>) => boolean) => typeof v === "object" && v !== null && numbers.every((k) => Number.isFinite((v as Record<string, unknown>)[k])) && more(v as Record<string, unknown>);
      set.named = (set.named as unknown[]).filter((q) => good(q, ["at"], (o) => typeof o.name === "string" && typeof o.down === "boolean")) as typeof set.named;
      set.out = (set.out as unknown[]).filter((q) => good(q, ["at"], (o) => typeof o.down === "boolean")) as typeof set.out;
      set.hand = (set.hand as unknown[]).filter((q) => good(q, ["id", "from", "to"], (o) => o.kind === "peak" || o.kind === "glass")) as typeof set.hand;
      if (set.polymer !== "own" && !Object.hasOwn(WHOLE, set.polymer)) set.polymer = "";
    },
    swap(next) {
      const was = set;
      const { least, rate, named, out, hand, polymer, whole, part } = was;
      set = (next as typeof set | undefined) ?? { ...start(), ...structuredClone({ least, rate, named, out, hand, polymer, whole, part }) };
      return was;
    },
    says(all) {
      const rows = set.on && set.write !== "none" ? all.filter((t) => t.kind === "dsc" && isHeat(t.xUnit)).flatMap((t) => (rowsOf(t) ?? []).filter((r) => !r.out).map((r) => ({ r, unit: heatUnit(unitNow(t)) }))) : [];
      const [peaks, glass] = [rows.filter((q) => q.r.peak), rows.some((q) => q.r.glass)];
      if (!rows.length) return "";
      const heats = set.write !== "heats" || !peaks.length ? "" : peaks.every((q) => q.unit === "J/g") ? "enthalpies" : "heats";
      return `${[peaks.length && "peak", glass && "glass transition"].filter(Boolean).join(" and ")} temperatures in ${host.unit() === "K" ? "K" : "\u00b0C"}${!heats ? "" : glass ? `, and the ${heats} of the peaks` : ` and ${heats}`}`;
    },
    labels(plotted) {
      if (!set.on || set.write === "none") return [];
      return drawnRows(plotted).flatMap(({ t, points, of, r }): FigureLabel[] => {
        const x = onAxis(r.at);
        const y = valueAt(points, x);
        if (!Number.isFinite(y)) return [];
        const up = drawnAt(t, points);
        const degree = degrees(host.unit() === "K" ? x : r.at);
        const unit = heatUnit(unitNow(t)).replace("J/g", "J g^{\u22121}");
        const text = set.write === "heats" && r.peak ? `${degree}, ${heatText(r.peak.heat)}${unit && ` ${unit}`}` : set.write === "both" ? `${r.name ?? (r.glass ? "T_{g}" : "")} ${degree}`.trim() : degree;
        // a peak that points down is named under its tip
        const below = r.peak ? up(r.peak.base[0] + (r.peak.exo ? 1 : -1) * r.peak.height) < up(r.peak.base[0]) : false;
        return [{ x, y, text, below, of, weight: r.peak?.height ?? r.glass!.step }];
      });
    },
    unders(plotted) {
      if (!set.on || !set.lines) return [];
      const by = new Map<number, [number, number][][]>();
      for (const { t, points, of, r } of drawnRows(plotted)) {
        const up = drawnAt(t, points);
        const g = r.glass;
        const path: [number, number][] = r.peak
          ? [[r.peak.from, r.peak.base[0]], [r.peak.to, r.peak.base[1]]]
          : (() => {
              const line = (i: 0 | 1, x: number) => g!.lines[i][0] + g!.lines[i][1] * (x - g!.middle);
              // the tangent crosses the line at lower temperatures first, which is the end of the step on cooling
              const [a, b] = [Math.min(g!.onset, g!.end), Math.max(g!.onset, g!.end)];
              return [[g!.from, line(0, g!.from)], [a, line(0, a)], [b, line(1, b)], [g!.to, line(1, g!.to)]];
            })();
        by.set(of, [...(by.get(of) ?? []), path.map(([x, y]): [number, number] => [onAxis(x), up(y)])]);
      }
      return [...by].map(([of, paths]) => ({ of, paths }));
    },
  };
}
