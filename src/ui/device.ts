import { AMPERES, ampsText, fittingUnit, isDensity, isMeasured } from "../core/currents";
import { cellIn, cellReport, efficiency, type About, type Cell } from "../core/device";
import { curveName } from "../core/sweeps";
import type { Trace } from "../core/trace";
import { figure } from "../core/working";
import { waysIn } from "./charges";
import { choice, copyable, el } from "./dom";
import { taken, type Parts, type ToolPanel } from "./panel";

const flat = (s: string) => s.replace(/[_^]\{([^{}]*)\}/g, "$1");
const dash = "\u2014";

/** Solar cells and photodiodes, from their current against the voltage under light. */
export function deviceTool(p: Parts): ToolPanel {
  const { host, form, answer, field, number, say, show, again } = p;
  const start = () => ({ trace: undefined as number | undefined, light: "100" });
  let set = start();
  const sweeps = () => host.traces().filter((t) => t.kind === "iv" && isMeasured(t));
  /** The same sweep in the other direction. */
  const mates = (t: Trace) => waysIn(host.traces(), t).filter((o) => o !== t && o.down !== t.down);
  const cellOf = (t: Trace) => cellIn(t, mates(t));
  const usable = () => sweeps().filter((t) => typeof cellOf(t) !== "string");
  const nameOf = (t: Trace) => (t.loop === undefined ? t.name : curveName(t.name));
  /** "from high to low voltage" */
  const wayOf = (t: Trace) => (t.down === undefined || t.loop === undefined ? undefined : t.down ? "from high to low voltage" : "from low to high voltage");
  const listed = (t: Trace) => `${flat(nameOf(t))}${wayOf(t) ? (t.down ? ", down" : ", up") : ""}`;
  const best = (list: Trace[]) => list.reduce((a, b) => ((cellOf(b) as Cell).power > (cellOf(a) as Cell).power ? b : a));
  const current = () => {
    const list = usable();
    const seen = list.filter((t) => t.visible);
    return list.find((t) => t.id === set.trace) ?? (list.length ? best(seen.length ? seen : list) : undefined);
  };
  const about = (t: Trace): About => ({ name: nameOf(t), density: isDensity(t), light: Number(set.light) > 0 ? Number(set.light) : 100, scan: t.recorded?.scan, way: wayOf(t) });

  return {
    form() {
      const t = current();
      if (!t) return;
      form.append(
        field("Sweep", choice(usable().map((o): [string, string] => [String(o.id), listed(o)]), String(t.id), "Sweep to measure", (v) => {
          set.trace = Number(v);
          again();
        })),
        field("Light (mW/cm\u00b2)", number(set.light, "Power of the light on each square centimetre, in milliwatts", (v) => (set.light = v), "100")),
      );
    },
    result() {
      const t = current();
      if (!t) {
        const first = sweeps().find((o) => o.visible) ?? sweeps()[0];
        return say(first ? (cellOf(first) as string) : host.traces().some((o) => o.kind === "iv" && !isMeasured(o)) ? "The file doesn\u2019t say what the current is in. Choose its unit in the list on the left." : "This needs the current of a device in A against its voltage, recorded under light.");
      }
      const c = cellOf(t);
      const [mate] = mates(t);
      const other = mate ? cellOf(mate) : undefined;
      if (typeof c !== "string") show(listed(t), cellReport(c, about(t), typeof other === "string" ? undefined : other), { key: `device ${t.id}`, traces: waysIn(host.traces(), t) });
      const rows = usable().filter((o) => o.visible && isDensity(o) === isDensity(t)).map((o) => ({ o, c: cellOf(o) as Cell }));
      if (rows.length < 2) return;
      const u = fittingUnit(Math.max(...rows.map((q) => q.c.short)), isDensity(t));
      const I = isDensity(t) ? "J" : "I";
      answer.append(
        el("h3", {}, "Every sweep on the figure"),
        ...copyable(
          ["Sweep", "V_{oc} (V)", `${I}_{sc} (${ampsText(u, isDensity(t))})`, "Fill factor (%)", ...(isDensity(t) ? ["Efficiency (%)"] : [])],
          rows.map(({ o, c }) => [listed(o), c.open.toFixed(3), figure(c.short / AMPERES[u]), (100 * c.fill).toFixed(1), ...(isDensity(t) ? [(100 * (efficiency(c, about(o)) ?? NaN)).toFixed(2).replace("NaN", dash)] : [])]),
          "device-all",
        ),
      );
    },
    view: () => null,
    dragFits: () => false,
    dragged() {},
    reset() {
      set = start();
    },
    state: (of) => ({ ...set, ...(of && { trace: set.trace ?? current()?.id }) }),
    load(saved) {
      set = taken(start(), saved);
    },
    swap(next) {
      const was = set;
      set = (next as typeof set | undefined) ?? { ...start(), light: was.light };
      return was;
    },
  };
}
