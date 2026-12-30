import type { Parting } from "../core/chromatogram";
import type { FigureLabel, Under } from "../core/figure";
import { list } from "../core/labels";
import { valueAt } from "../core/process";
import { across, areaUnit, atLeast, drifting, integrated, leftOut, peakNear, peakTable, reach, runReport, runRows, saidDown, type RunOptions, type RunRow } from "../core/runs";
import type { Trace } from "../core/trace";
import { figure } from "../core/working";
import { choice, copyable, el, pointing, rich, stacked, table } from "./dom";
import { drawnAt, nothingNear, taken, type Drawn, type Parts, type ToolPanel } from "./panel";


const dash = "\u2014";
const flat = (s: string) => s.replace(/[_^]\{([^{}]*)\}/g, "$1");
const CELLS = { area: "Areas", share: "Areas in % of all peaks", t: "Retention times (min)" } as const;

export interface RunsTool extends ToolPanel {
  labels(plotted: Drawn[]): FigureLabel[];
  /** The lines under the peaks. */
  unders(plotted: Drawn[]): Under[];
  /** The peaks of a run, for other tools that need an area. */
  rows(t: Trace): RunRow[];
  /** How the peaks of these runs were found, in a sentence or two. */
  how(list: Trace[]): string;
}

/** The peaks of chromatograms: their areas and what else is asked of them. */
export function runsTool(p: Parts): RunsTool {
  const { host, form, answer, field, check, number, pick, options, say, show, cut, again } = p;
  const start = () => ({
    trace: undefined as number | undefined,
    parting: "suit" as Parting,
    least: "1",
    from: "",
    to: "",
    dead: "",
    column: "",
    /** The peak that the working is for. */
    at: undefined as number | undefined,
    /** Names count for every run, and so do the times of peaks that aren't to be counted, such as that of the solvent. */
    named: [] as { t: number; name: string }[],
    out: [] as number[],
    hand: [] as { id: number; from: number; to: number }[],
    write: "both" as "both" | "name" | "time" | "every" | "none",
    lines: true,
    drag: "zoom" as "zoom" | "one" | "all",
    cells: "area" as keyof typeof CELLS,
    /** The peaks are on the figure from the first time that somebody looked at them. */
    on: false,
  });
  let set = start();
  /** What came of the last thing that was dragged, if it wasn't a peak. */
  let missed = "";

  const runs = () => host.traces().filter((t) => t.kind === "chrom");
  const current = () => pick(set.trace, runs());
  /** Those on the figure that were measured in the same way as this one. */
  const alike = (t: Trace) => runs().filter((o) => (o.visible || o === t) && o.yUnit === t.yUnit && o.channel === t.channel);
  const plus = (v: string) => (v.trim() !== "" && Number(v) > 0 ? Number(v) : undefined);

  function settings(t: Trace): RunOptions {
    const [from, to] = [plus(set.from) ?? -Infinity, plus(set.to) ?? Infinity];
    return {
      parting: set.parting,
      least: set.least.trim() !== "" && Number(set.least) >= 0 ? Number(set.least) : 1,
      ...((from > -Infinity || to < Infinity) && to > from && { range: [Math.max(from, t.x[0]), Math.min(to, t.x[t.x.length - 1])] as [number, number] }),
      hand: set.hand.filter((h) => h.id === t.id).map((h) => [h.from, h.to]),
      out: set.out,
      names: set.named,
      dead: plus(set.dead),
      column: plus(set.column),
    };
  }
  const rowsOf = (t: Trace) => runRows(t, settings(t));
  /** The one that was asked for, or the largest, where a peak with a name comes before others and the solvent last. */
  function chosenIn(rows: RunRow[]): RunRow {
    const rank = (r: RunRow) => (r.out ? 0 : r.flat ? 1 : r.name ? 3 : 2);
    return (set.at === undefined ? undefined : peakNear(rows, set.at)) ?? rows.reduce((a, b) => (rank(b) > rank(a) || (rank(b) === rank(a) && b.area > a.area) ? b : a));
  }

  function build(): void {
    if (!runs().length) return;
    set.on = true;
    const t = current();
    const box = (key: "least" | "from" | "to" | "dead" | "column", label: string, hint = "") =>
      number(set[key], label, (v) => {
        set[key] = v;
        host.redraw();
      }, hint);
    const mine = set.hand.filter((h) => h.id === t.id);
    form.append(
      field("Chromatogram", choice(options(runs()), String(t.id), "Chromatogram", (v) => {
        set.trace = Number(v);
        again();
      })),
      field("Overlapping peaks", choice([["suit", "Automatic (drop or skim)"], ["drop", "Perpendicular drop"], ["valley", "Valley to valley"]], set.parting, "How overlapping peaks are separated", (v) => {
        set.parting = v as Parting;
        again();
      })),
      field("Smallest peak (% of the tallest)", box("least", "Smallest peak to list, in percent of the height of the tallest", "1")),
      field("Peaks from (min)", box("from", "Look for peaks from, in minutes", t.x[0].toFixed(1))),
      field("to (min)", box("to", "Look for peaks to, in minutes", t.x[t.x.length - 1].toFixed(1))),
      field("Dead time t\u2080 (min)", box("dead", "When a substance that the column doesn't hold back comes out, in minutes", "for k")),
      field("Column length (mm)", box("column", "Length of the column in millimetres", "for H")),
      field("On the figure", choice([["both", "Names and times"], ["name", "Names"], ["time", "Times"], ["every", "Names and times, on every run"], ["none", "Nothing"]], set.write, "What is written over the peaks", (v) => {
        set.write = v as typeof set.write;
        host.redraw();
      })),
      field("Dragging on the figure", choice([["zoom", "Zooms"], ["one", "Sets the ends of a peak"], ["all", "Sets the ends in every run"]], set.drag, "What dragging does", (v) => {
        set.drag = v as typeof set.drag;
        host.redraw();
      })),
      check("Draw the lines under the peaks", set.lines, (on) => {
        set.lines = on;
        host.redraw();
      }),
    );
    const undo = (id: string, text: string, which: (h: { id: number }) => boolean) =>
      form.append(el("button", { type: "button", className: "quiet", id, onclick: () => {
        set.hand = set.hand.filter((h) => !which(h));
        again();
      } }, text));
    if (mine.length) undo("undo-limits", mine.length > 1 ? `Undo the ${mine.length} peaks set by hand` : "Undo the peak set by hand", (h) => h.id === t.id);
    if (set.hand.length > mine.length) undo("undo-all-limits", "Undo those of every run", () => true);
  }

  /** Give a peak a name, or take its name away. */
  function rename(rows: RunRow[], r: RunRow, name: string): void {
    set.named = set.named.filter((n) => n.name !== name && !(r.name === n.name && peakNear(rows, n.t) === r));
    if (name) set.named.push({ t: r.t, name });
  }

  function result(): void {
    if (!runs().length) return say("This needs a chromatogram.");
    const t = current();
    const rows = rowsOf(t);
    if (missed) answer.append(el("p", { className: "warn" }, missed));
    missed = "";
    const down = saidDown(t, settings(t));
    if (!rows.length) return say(down ? `No peak that points up stands out clearly from the noise here. ${down}` : "No peak stands out clearly from the noise here. Lower the smallest height, or choose \u201cSets the ends of a peak\u201d and drag across it.");
    if (p.strict && set.at !== undefined && !peakNear(rows, set.at)) return say(nothingNear("peak", set.at, rows.map((q) => q.t), (v) => `${v.toFixed(2)} min`));
    const unit = areaUnit(t.yUnit);
    const chosen = chosenIn(rows);
    const made = rows.some((r) => r.maker);
    const held = rows.some((r) => r.k !== undefined);
    const body = rows.map((r, i) => {
      const where = `${r.t.toFixed(2)} min`;
      const radio = el("input", { type: "radio", name: "band", checked: r === chosen });
      radio.setAttribute("aria-label", `Show the working for the peak at ${where}`);
      radio.onchange = () => {
        set.at = r.t;
        p.refresh();
        answer.querySelector<HTMLInputElement>("input[type=radio]:checked")?.focus();
      };
      const name = el("input", { type: "text", value: r.name ?? "", size: 12, autocomplete: "off", spellcheck: false, placeholder: "name" });
      name.setAttribute("aria-label", `Name of the peak at ${where}`);
      name.dataset.peak = String(i);
      name.onchange = () => {
        rename(rows, r, name.value.trim());
        // the box that was clicked or tabbed to next has to stay, so only what is below the table is made again
        below();
        host.redraw();
        host.measured();
      };
      const counts = el("input", { type: "checkbox", checked: !r.out });
      counts.setAttribute("aria-label", `Count the peak at ${where}, in every run`);
      counts.dataset.counts = String(i);
      counts.onchange = () => {
        set.out = set.out.filter((at) => peakNear(rows, at) !== r);
        if (!counts.checked) set.out.push(r.t);
        p.refresh();
        host.redraw();
        answer.querySelector<HTMLInputElement>(`[data-counts="${i}"]`)?.focus();
      };
      const cells = [
        `${r.t.toFixed(3)}${r.hand ? " (by hand)" : ""}`,
        `${drifting(r) ? "~ " : ""}${atLeast(r, r.area)}`,
        r.share?.toFixed(2) ?? dash,
        atLeast(r, r.height),
        r.half?.toFixed(3) ?? dash,
        r.plates ? figure(r.plates, 3) : dash,
        r.tailing?.toFixed(2) ?? dash,
        r.resolution?.toFixed(2) ?? dash,
        ...(held ? [r.k?.toFixed(2) ?? dash] : []),
        r.noise ? figure(r.noise.ratio, 3) : dash,
        ...(made ? [r.maker ? figure(r.maker.area) : dash] : []),
      ];
      return pointing(el("tr", {}, el("td", {}, radio), el("td", {}, counts), el("td", {}, name), ...cells.map((c) => el("td", {}, rich(c)))), "min", r.t);
    });
    const head = ["", "Counts", "Name", "t_{R} (min)", `Area${unit && ` (${unit})`}`, "Area %", `Height${t.yUnit && ` (${t.yUnit})`}`, "W_{\u00bd} (min)", "N", "A_{s}", "R_{s}", ...(held ? ["k"] : []), "S/N", ...(made ? ["Instrument\u2019s area"] : [])];
    const top = table(head, body, "runs");
    stacked(top.querySelector("table")!, (h) => h === "Area %" || h === "A_{s}" || h === (held ? "k" : "S/N"));
    const under = el("div", { id: "runs-more", className: "answer" });
    answer.append(top);
    const small = leftOut(t, settings(t));
    const rest = small.many ? el("p", { className: "small", id: "runs-rest" }, `${small.many === 1 ? "1 smaller peak isn\u2019t" : `${small.many} smaller peaks aren\u2019t`} in the table${small.share >= 0.005 ? `, with ${small.share < 0.1 ? small.share.toFixed(2) : small.share.toFixed(1)}% of all areas together` : ""}. Set the smallest peak to 0 to list ${small.many === 1 ? "it" : "them"}.`) : null;
    const loose = rows.filter((r) => !r.out && drifting(r)).length;
    const drift = loose ? el("p", { className: "small", id: "runs-drift" }, `~ The baseline isn\u2019t clear under ${loose === 1 ? "one peak" : `${loose} peaks`}, so ${loose === 1 ? "its area depends" : "their areas depend"} on where the line ends. Select a peak to read more.`) : null;
    /** The working and the other runs, which depend on the names. */
    function below(): void {
      cut(top);
      const plain = peakTable(t, rowsOf(t));
      answer.append(copyable(plain.head, plain.body, "runs-copy")[1]);
      if (drift) answer.append(drift);
      if (rest) answer.append(rest);
      if (down) answer.append(el("p", { className: "small", id: "runs-down" }, down));
      const now = rowsOf(t);
      const one = peakNear(now, chosen.t);
      if (one) show(`${t.name}: ${one.name ?? "peak"} at ${chosen.t.toFixed(2)} min`, runReport(t, now, one, settings(t)), { key: `runs ${t.id} ${chosen.t.toFixed(2)}`, traces: [t] });
      under.replaceChildren(...together(t, one ?? chosen));
      if (under.childElementCount) answer.append(under);
    }
    below();
  }

  /** The same peak in all of the runs on the figure, and all peaks that have names. */
  function together(t: Trace, chosen: RunRow): HTMLElement[] {
    const mates = alike(t);
    if (mates.length < 2) return [];
    const names = options(mates).map(([, n]) => n);
    const all = mates.map((o, i) => ({ name: names[i], rows: rowsOf(o) }));
    const unit = areaUnit(t.yUnit);
    const same = across(all, chosen.t, chosen.name);
    const out: HTMLElement[] = [];
    if (same?.rsd) {
      const body = same.rows.map(({ run, row }) => (row ? [run, row.t.toFixed(3), atLeast(row, row.area), row.share?.toFixed(2) ?? dash, atLeast(row, row.height), row.resolution?.toFixed(2) ?? dash] : [run, "not found", dash, dash, dash, dash]));
      out.push(
        el("h3", {}, `${chosen.name ?? `The peak at ${same.name}`} in every run`),
        ...copyable(["Run", "t_{R} (min)", `Area${unit && ` (${unit})`}`, "Area %", `Height${t.yUnit && ` (${t.yUnit})`}`, "R_{s}"], [...body, ["Mean", same.mean.t.toFixed(3), figure(same.mean.area), "", figure(same.mean.height), ""], ["RSD (%)", same.rsd.t.toFixed(2), same.rsd.area.toFixed(2), "", same.rsd.height.toFixed(2), ""]], "runs-same"),
        el("p", { className: "small" }, "RSD is the standard deviation in % of the mean. It says how well repeats agree, so leave only repeats on the figure to read it."),
      );
    }
    const titles = [...new Set(all.flatMap((r) => r.rows.flatMap((q) => (q.name && !q.out ? [q.name] : []))))];
    if (titles.length > 1) {
      const holder = el("div");
      const fill = () => {
        const cell = (r: RunRow | undefined) => (!r ? dash : set.cells === "area" ? atLeast(r, r.area) : set.cells === "share" ? (r.share?.toFixed(2) ?? dash) : r.t.toFixed(3));
        holder.replaceChildren(...copyable(["Run", ...titles], all.map((r) => [r.name, ...titles.map((n) => cell(r.rows.find((q) => q.name === n)))]), "runs-all"));
      };
      fill();
      out.push(
        el("h3", {}, "All named peaks"),
        el("div", { className: "row" }, choice(Object.entries(CELLS), set.cells, "What the table of all named peaks shows", (v) => {
          set.cells = v as keyof typeof CELLS;
          fill();
        })),
        holder,
      );
    }
    return out;
  }

  return {
    form: build,
    result,
    view: () => null,
    dragFits: () => set.drag !== "zoom" && runs().length > 0,
    dragged([from, to]) {
      const t = current();
      const none: string[] = [];
      for (const o of set.drag === "all" ? alike(t) : [t]) {
        const [a, b] = [Math.max(from, o.x[0]), Math.min(to, o.x[o.x.length - 1])];
        if (!(b > a)) continue;
        const was = set.hand;
        // a new choice takes the place of an older one that it covers for the most part
        set.hand = [...was.filter((h) => h.id !== o.id || Math.min(h.to, b) - Math.max(h.from, a) < 0.5 * Math.min(h.to - h.from, b - a)), { id: o.id, from: a, to: b }];
        if (rowsOf(o).some((r) => r.hand && r.from <= b && r.to >= a)) continue;
        set.hand = was;
        none.push(flat(o.name));
      }
      if (none.length) missed = `Nothing rises above a straight line from ${from.toFixed(2)} to ${to.toFixed(2)} min in ${list(none)}.`;
      const made = rowsOf(t).find((r) => r.hand && r.from <= to && r.to >= from);
      if (made) set.at = made.t;
      again();
    },
    reset() {
      set = start();
    },
    state(of) {
      const rows = of ? rowsOf(of[0]) : [];
      return { ...structuredClone(set), ...(of && { trace: of[0].id }), ...(rows.length && { at: chosenIn(rows).t }) };
    },
    load(saved) {
      set = taken(start(), saved);
      const numbers = <T extends string>(v: unknown, keys: T[]): v is Record<T, number> => typeof v === "object" && v !== null && keys.every((k) => Number.isFinite((v as Record<string, unknown>)[k]));
      set.named = (set.named as unknown[]).filter((n): n is { t: number; name: string } => numbers(n, ["t"]) && typeof (n as { name?: unknown }).name === "string");
      set.out = set.out.filter((at) => Number.isFinite(at));
      set.hand = (set.hand as unknown[]).filter((o) => numbers(o, ["id", "from", "to"])) as typeof set.hand;
      if (!["suit", "drop", "valley"].includes(set.parting)) set.parting = "suit";
      if (!(set.cells in CELLS)) set.cells = "area";
    },
    swap(next) {
      const was = set;
      // the same runs have the same peaks in a new panel, such as one for the calibration beside them
      const { parting, least, from, to, dead, column, named, out, hand } = was;
      set = (next as typeof set | undefined) ?? { ...start(), ...structuredClone({ parting, least, from, to, dead, column, named, out, hand }) };
      return was;
    },
    rows: rowsOf,
    how: (of) => integrated(set.parting, of.some((t) => rowsOf(t).some((r) => r.hand))),
    labels(plotted) {
      if (!set.on || set.write === "none") return [];
      const all = plotted.flatMap(({ trace: t, points }, of) =>
        t.kind !== "chrom" ? [] : rowsOf(t).flatMap((r) => {
          const text = set.write === "time" ? r.t.toFixed(2) : set.write === "name" ? r.name : r.name ? `${r.name} ${r.t.toFixed(2)}` : r.t.toFixed(2);
          const y = valueAt(points, r.t);
          return text && !r.out && Number.isFinite(y) ? [{ r, label: { x: r.t, y, text, upright: true, of, weight: r.height } }] : [];
        }),
      );
      if (set.write === "every") return all.map((q) => q.label);
      // each name is needed once, at the run that is highest on the page
      const kept: typeof all = [];
      for (const q of all.sort((a, b) => b.label.y - a.label.y)) {
        const wide = (r: RunRow) => r.half ?? (r.to - r.from) / 3;
        if (kept.some((k) => k.label.of !== q.label.of && (q.r.name ? k.r.name === q.r.name && Math.abs(k.r.t - q.r.t) < reach(q.r.t) : Math.abs(k.r.t - q.r.t) < Math.max(wide(k.r), wide(q.r))))) continue;
        kept.push(q);
      }
      return kept.map((q) => q.label);
    },
    unders(plotted) {
      if (!set.on || !set.lines) return [];
      return plotted.flatMap(({ trace: t, points }, of): Under[] => {
        if (t.kind !== "chrom") return [];
        const up = drawnAt(t, points);
        const paths = rowsOf(t).filter((r) => !r.out).flatMap((r): [number, number][][] => [
          [[r.from, up(r.base[0])], [r.to, up(r.base[1])]],
          // straight down where two peaks are parted
          ...([[r.joined[0], r.from, r.base[0]], [r.joined[1], r.to, r.base[1]]] as const).flatMap(([cut, x, base]): [number, number][][] => (cut ? [[[x, valueAt(points, x)], [x, up(base)]]] : [])),
        ]);
        return paths.length ? [{ of, paths }] : [];
      });
    },
  };
}
