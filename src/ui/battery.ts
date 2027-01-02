import { batteryReport, curveOf, cyclesFrom, cyclesOf, efficiencyOf, firstOf, halvesIn, keptIn, someOf, steadyOnes, unitOf, type Cycle, type First, type Per, type Unit } from "../core/battery";
import type { Series } from "../core/figure";
import { list as words } from "../core/labels";
import { ordered, rampOf } from "../core/palette";
import type { Trace } from "../core/trace";
import type { Cycling } from "../core/types";
import { figure, full } from "../core/working";
import { exampleBattery } from "../example-battery";
import { choice, copyable, el } from "./dom";
import { val } from "./now";
import { taken, type Parts, type ToolPanel, type View } from "./panel";

const dash = "\u2014";
const plus = (v: string | undefined): number | undefined => (Number(v) > 0 && Number.isFinite(Number(v)) ? Number(v) : undefined);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const WHOLE = /^\d+$/;
type Cell = Trace & { cycling: Cycling };
const isCell = (t: Trace): t is Cell => t.kind === "bat" && t.cycling !== undefined;

/** What came out of a battery each time it was charged and discharged. */
export function batteryTool(p: Parts): ToolPanel {
  const { host, form, answer, field, number, pick, options, wholeNames, say, show, again, refresh } = p;
  const start = () => ({
    trace: undefined as number | undefined,
    /** Empty while the program chooses: for each gram where the file says how many there are. */
    per: "" as "" | Per,
    /** In mg and cm\u00b2, by trace. They are replaced and never changed. */
    mass: {} as Record<string, string>,
    area: {} as Record<string, string>,
    first: "" as "" | First,
    /** The cycles to compare for the retention. */
    against: "",
    until: "",
    show: "curves" as "curves" | "cycles" | "time",
    /** Which cycles are drawn, such as "1, 2, 10". */
    shown: "",
  });
  let set = start();
  /** Halves of a long test take a moment to find, and its readings are never changed in place. */
  const known = new WeakMap<object, ReturnType<typeof halvesIn>>();
  const found = (t: Cell) => known.get(t.cycling) ?? known.set(t.cycling, halvesIn(t)).get(t.cycling)!;

  const cells = () => host.traces().filter(isCell);
  const current = () => (cells().length ? (pick(set.trace, cells()) as Cell) : undefined);
  /** The chosen cell, and the others on the figure. */
  const together = (t: Cell): Cell[] => cells().filter((o) => o === t || o.visible);
  const inFile = (t: Trace, per: Per): string => (per === "gram" ? (t.recorded?.mass ?? "").replace(/ mg$/, "") : (t.recorded?.area ?? "").replace(/ cm\u00b2$/, ""));
  const typedFor = (per: Per) => (per === "gram" ? set.mass : set.area);
  const sizeOf = (t: Trace, per: Per): number | undefined => (per === "cell" ? undefined : (plus(typedFor(per)[t.id]) ?? plus(inFile(t, per))));
  const perNow = (): Per => set.per || (current() && plus(inFile(current()!, "gram")) ? "gram" : "cell");
  const firstFor = (t: Cell): First => set.first || firstOf(found(t).halves).first;
  const cyclesIn = (t: Cell): Cycle[] => cyclesOf(found(t).halves, firstFor(t));
  const cycleAt = (v: string): number | undefined => (WHOLE.test(v.trim()) ? Number(v) : undefined);
  const compared = () => ({ against: cycleAt(set.against), until: cycleAt(set.until) });
  /** One unit for all cells of a plot or a table. Those whose mass isn\u2019t known can\u2019t be in it. */
  function unitFor(all: Cell[]): { per: Per; unit: Unit; by(t: Trace): number | undefined } {
    const per = all.some((t) => sizeOf(t, perNow()) !== undefined) ? perNow() : "cell";
    const highest = all.reduce((m, t) => cyclesIn(t).reduce((a, c) => Math.max(a, c.out.amount), m), 0);
    const unit = unitOf(per, 1, highest);
    return { per, unit, by: (t) => (per === "cell" ? unit.by : sizeOf(t, per) === undefined ? undefined : unitOf(per, sizeOf(t, per), highest).by) };
  }
  const cameIn = (t: Cell) => (firstFor(t) === "charge" ? "discharge" : "charge");

  /** What is missing, and simulated data to see what the tool does. */
  function lacking(why: string): void {
    say(why);
    if (p.strict) return;
    answer.append(el("button", { type: "button", id: "example-battery", onclick: () => {
      const before = Math.max(0, ...host.traces().map((t) => t.id));
      host.add(exampleBattery());
      set = { ...start(), trace: host.traces().find((t) => t.id > before)?.id };
      again();
    } }, "Try simulated data"));
  }

  function curves(t: Cell, cycles: Cycle[]): View {
    const { per, unit, by } = unitFor([t]);
    const { numbers, wrong } = cyclesFrom(set.shown);
    const some = numbers.filter((n) => n <= cycles.length && n > 0);
    const drawn = some.length ? some : someOf(cycles);
    const missing = [...numbers.filter((n) => !some.includes(n)).map(String), ...wrong];
    const ramp = rampOf(val("colors"));
    const series = drawn.flatMap((n, k): Series[] => {
      const c = cycles[n - 1];
      const color = drawn.length > 1 ? ordered(k, drawn.length, ramp) : host.look(t).color;
      return [c.into, c.out].map((h, second): Series => {
        const { x, y } = curveOf(t, h);
        return { label: `Cycle ${n}`, color, dash: "", x: x.map((v) => v * by(t)!), y, ...(second && { unnamed: true }) };
      });
    });
    return {
      series, from: [t], ownUnit: true, high: true, scale: "curves",
      view: [0, 1.03 * series.reduce((m, s) => s.x.reduce((a, b) => Math.max(a, b), m), 0)],
      xLabel: `${per === "cell" ? "Capacity" : per === "gram" ? "Specific capacity" : "Areal capacity"} (${unit.unit})`,
      yLabel: "Cell voltage (V)",
      hint: "The rising line of each cycle is its charge, and the falling one its discharge.",
      ...(missing.length && { warning: `There ${missing.length > 1 ? "are no cycles" : "is no cycle"} ${words(missing)} in this recording. Its last one is ${cycles.length}.` }),
      caption: `Charge and discharge curves of [sample] in ${drawn.length > 1 ? "cycles" : "cycle"} ${words(drawn.map(String))}: the cell voltage against the ${per === "cell" ? "capacity" : per === "gram" ? "capacity per mass of the active material" : "capacity per area of the electrode"}.`,
    };
  }

  function course(all: Cell[]): View {
    const { per, unit, by } = unitFor(all);
    const drawn = all.filter((t) => by(t) !== undefined && cyclesIn(t).length);
    const names = wholeNames(all);
    const alone = drawn.length === 1;
    const ways = [...new Set(drawn.map(cameIn))];
    const what = `${ways.length === 1 ? capital(ways[0]) : "Reversible"} capacity`;
    const series = drawn.flatMap((t): Series[] => {
      const cycles = cyclesIn(t);
      const { color } = host.look(t);
      const x = Float64Array.from(cycles, (c) => c.n);
      const shape = drawn.indexOf(t) % 4;
      return [
        { label: alone ? what : names[all.indexOf(t)], color, dash: "", x, y: Float64Array.from(cycles, (c) => c.out.amount * by(t)!), marks: "points", shape },
        { label: alone ? "Coulombic efficiency" : `${names[all.indexOf(t)]}, efficiency`, color, dash: "", x, y: Float64Array.from(cycles, (c) => 100 * efficiencyOf(c)), marks: "points", shape, hollow: true, right: true, unnamed: !alone },
      ];
    });
    const last = drawn.reduce((m, t) => Math.max(m, cyclesIn(t).length), 1);
    const lost = all.filter((t) => !drawn.includes(t)).map((t) => names[all.indexOf(t)]);
    return {
      series, from: drawn, ownUnit: true, scale: "cycles",
      view: [0, last + Math.max(1, 0.03 * last)],
      // how much is lost is seen only from zero on, and the efficiency needs the space above
      yView: [0, 1.35 * drawn.reduce((m, t) => cyclesIn(t).reduce((a, c) => Math.max(a, c.out.amount * by(t)!), m), 0)],
      xLabel: "Cycle number",
      yLabel: `${what} (${unit.unit})`,
      right: "Coulombic efficiency (%)",
      hint: "Filled symbols are the capacity, and hollow ones the coulombic efficiency, on the right.",
      ...(lost.length && { warning: `${words(lost)} ${lost.length > 1 ? "aren\u2019t" : "isn\u2019t"} drawn here, as ${lost.length > 1 ? "they have" : "it has"} no whole cycle${per === "cell" ? "" : ` or no ${per === "gram" ? "mass" : "area"} yet`}.` }),
      caption: `${what} (filled symbols, left axis) and coulombic efficiency (hollow symbols, right axis) of [sample] against the cycle number.${per === "gram" ? " Capacities are per mass of the active material." : per === "area" ? " Capacities are per area of the electrode." : ""}`,
    };
  }

  return {
    form() {
      const t = current();
      if (!t) return;
      const per = perNow();
      const auto = firstOf(found(t).halves);
      form.append(
        field("Cell", choice(options(cells()), String(t.id), "Cell to measure", (v) => {
          set.trace = Number(v);
          again();
        })),
        field("Capacity of", choice([["cell", "The whole cell"], ["gram", "Each gram"], ["area", "Each cm\u00b2"]], per, "What the capacity is given for", (v) => {
          set.per = v as Per;
          again();
        })),
      );
      if (per !== "cell") {
        const file = inFile(t, per);
        const box = number(typedFor(per)[t.id] ?? "", per === "gram" ? "Mass of the active material in this cell, in milligrams" : "Area of the electrode in this cell, in square centimetres", (v) => {
          if (per === "gram") set.mass = { ...set.mass, [t.id]: v };
          else set.area = { ...set.area, [t.id]: v };
          host.redraw();
        }, plus(file) ? `file: ${file}` : "needed");
        form.append(field(per === "gram" ? "Active material (mg)" : "Electrode (cm\u00b2)", box));
      }
      form.append(field("A cycle begins with", choice([["", `Automatic (${auto.first}, as ${auto.why})`], ["charge", "The charge"], ["discharge", "The discharge"]], set.first, "What a cycle begins with", (v) => {
        set.first = v as typeof set.first;
        again();
      })));
      const cycles = cyclesIn(t);
      if (cycles.length > 1) {
        const { base, end } = keptIn(cycles, compared());
        const box = (key: "against" | "until", label: string, hint: number) => number(set[key], label, (v) => void (set[key] = v), `cycle ${hint}`);
        form.append(
          field("Retention from", box("against", "Early cycle that a later one is compared with", base.n)),
          field("to", box("until", "Later cycle that is compared with it", end.n)),
        );
      }
      if (!cycles.length) return;
      form.append(field("On the figure", choice([["curves", "Voltage against capacity"], ["cycles", "Capacity of each cycle"], ["time", "Voltage against time"]], set.show, "What the figure shows", (v) => {
        set.show = v as typeof set.show;
        again();
      })));
      if (set.show === "curves" && cycles.length > 1) {
        const box = el("input", { type: "text", value: set.shown, placeholder: someOf(cycles).join(", ") });
        box.setAttribute("aria-label", "Cycles to draw, such as 1, 2, 10");
        box.onchange = () => {
          set.shown = box.value;
          host.redraw();
          refresh();
        };
        form.append(field("Cycles to draw", box));
      }
    },
    result() {
      const t = current();
      if (!t) return lacking("This needs the recording of a battery cycler, with the time, the voltage and the current. If you have one, check what it is set to in the list of traces.");
      const all = together(t);
      const names = wholeNames(all);
      const per = perNow();
      const r = batteryReport(t, found(t), { name: names[all.indexOf(t)], per, size: sizeOf(t, per), first: firstFor(t), ...compared() });
      if (typeof r === "string") return say(r);
      show(names[all.indexOf(t)], r, { key: `battery ${t.id}`, traces: [t] });
      const cycles = cyclesIn(t);
      const one = unitFor([t]);
      const by = one.by(t)!;
      const went = firstFor(t);
      if (all.length > 1) {
        const { per: of, unit, by: each } = unitFor(all);
        const body = all.map((o, i) => {
          const mine = cyclesIn(o);
          const f = each(o);
          if (!mine.length) return [names[i], "0", dash, dash, dash, dash];
          const { kept } = keptIn(mine, compared());
          const later = steadyOnes(mine).map(efficiencyOf);
          return [names[i], String(mine.length), f === undefined ? dash : full(mine[0].out.amount * f, 4), (100 * efficiencyOf(mine[0])).toFixed(1), later.length ? (100 * (later.reduce((a, b) => a + b, 0) / later.length)).toFixed(2) : dash, kept === undefined ? dash : (100 * kept).toFixed(1)];
        });
        answer.append(
          el("h3", {}, "Every cell on the figure"),
          ...copyable(["Cell", "Cycles", `Capacity, cycle 1 (${unit.unit})`, "CE, cycle 1 (%)", "CE after that (%)", "Retention (%)"], body, "battery-all"),
          el("p", { className: "small" }, `CE is the coulombic efficiency. Its mean leaves out a cycle in which the current changed. The retention is that of the ${set.until ? "chosen" : "last"} cycle of each cell.${of === "cell" || all.every((o) => each(o) !== undefined) ? "" : ` A line stands where the ${of === "gram" ? "mass" : "area"} isn\u2019t known. Choose the cell above to type it.`}`),
        );
      }
      const rows = cycles.map((c) => {
        const [q, d] = went === "charge" ? [c.into, c.out] : [c.out, c.into];
        return [String(c.n), full(q.amount * by, 4), full(d.amount * by, 4), (100 * efficiencyOf(c)).toFixed(2), ((100 * d.energy) / q.energy).toFixed(1), figure(c.out.amps * by, 3)];
      });
      answer.append(
        el("h3", {}, "Every cycle"),
        ...copyable(["Cycle", `Charge (${one.unit.unit})`, `Discharge (${one.unit.unit})`, "Coulombic efficiency (%)", "Energy efficiency (%)", `Current (${one.unit.amps})`], rows, "battery-cycles"),
        el("p", { className: "small" }, `The energy efficiency is the energy of the discharge over that of the charge in the same cycle. The current is that of the ${cameIn(t)}.`),
      );
    },
    view(): View | null {
      const t = current();
      if (!t || set.show === "time") return null;
      const cycles = cyclesIn(t);
      if (!cycles.length) return null;
      return set.show === "curves" ? curves(t, cycles) : course(together(t));
    },
    dragFits: () => false,
    dragged() {},
    reset() {
      set = start();
    },
    state(of) {
      const t = of && current();
      return { ...structuredClone(set), ...(t && { trace: t.id, per: perNow(), first: firstFor(t) }) };
    },
    load(saved) {
      set = taken(start(), saved);
      if (!["", "cell", "gram", "area"].includes(set.per)) set.per = "";
      if (!["", "charge", "discharge"].includes(set.first)) set.first = "";
      if (!["curves", "cycles", "time"].includes(set.show)) set.show = "curves";
    },
    swap(next) {
      const was = set;
      set = (next as typeof set | undefined) ?? { ...start(), per: was.per, mass: was.mass, area: was.area };
      return was;
    },
  };
}
