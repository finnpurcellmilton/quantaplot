import type { Series } from "../core/figure";
import { absorbing, strongest, transfer, transferReport, type Transfer, type TransferInput } from "../core/fret";
import { toUnit } from "../core/process";
import { figure } from "../core/working";
import { SOLVENTS } from "../core/yield";
import { exampleTransfer } from "../example";
import { choice, el } from "./dom";
import { taken, type Parts, type ToolPanel, type View } from "./panel";
import type { Trace } from "../core/trace";

const num = (v: string) => (v.trim() === "" || !Number.isFinite(Number(v)) ? undefined : Number(v));

/** Energy transfer from a donor that emits to an acceptor that absorbs. */
export function transferTool(p: Parts): ToolPanel {
  const { host, form, answer, field, pick, options, say, show, refresh, again } = p;
  const start = () => ({
    donor: undefined as number | undefined,
    acceptor: undefined as number | undefined,
    /** How the strength of the acceptor's absorption is given. */
    by: "epsilon" as "epsilon" | "solution",
    epsilon: "",
    at: "",
    concentration: "",
    path: "1",
    phi: "",
    solvent: "",
    n: "",
    kappa: "0.6667",
    from: "",
    to: "",
    acceptors: "1",
    seen: "" as "" | "efficiency" | "lifetimes",
    efficiency: "",
    with: "",
    without: "",
    distance: "",
  });
  let set = start();
  /** What was typed about one pair isn't true of another. */
  const pair = { efficiency: "", with: "", without: "" };

  const donors = () => host.traces().filter((t) => t.kind === "emission");
  const acceptors = () => host.traces().filter((t) => t.kind === "absorption" || t.kind === "transmittance");
  const ready = () => donors().length > 0 && acceptors().length > 0;

  function input(): TransferInput & { donor: Trace; acceptor: Trace } {
    const [donor, acceptor] = [pick(set.donor, donors()), pick(set.acceptor, acceptors())];
    const share = num(set.efficiency);
    const [a, b] = [num(set.with), num(set.without)];
    const [lo, hi] = [num(set.from), num(set.to)];
    const micro = num(set.concentration);
    return {
      donor, acceptor,
      ...(set.by === "epsilon" ? { epsilon: { value: num(set.epsilon) ?? NaN, at: num(set.at) ?? strongest(acceptor).at } } : { solution: { concentration: (micro ?? NaN) * 1e-6, path: num(set.path) ?? 1 } }),
      phi: (num(set.phi) ?? NaN) / 100,
      n: num(set.n) ?? NaN,
      // two thirds, not 0.6667
      kappa: Math.abs((num(set.kappa) ?? NaN) - 2 / 3) < 0.0005 ? 2 / 3 : (num(set.kappa) ?? NaN),
      range: lo === undefined && hi === undefined ? undefined : [lo ?? -Infinity, hi ?? Infinity],
      acceptors: num(set.acceptors),
      efficiency: set.seen === "efficiency" && share !== undefined ? share / 100 : undefined,
      lifetimes: set.seen === "lifetimes" && a !== undefined && b !== undefined && a > 0 && b > 0 ? { with: a, without: b } : undefined,
      distance: num(set.distance),
    };
  }

  function build(): void {
    if (!ready()) return;
    const o = input();
    const box = (label: string, key: "epsilon" | "at" | "concentration" | "path" | "phi" | "n" | "kappa" | "from" | "to" | "acceptors" | "efficiency" | "with" | "without" | "distance", hint = "", shown = set[key]) => {
      const b = el("input", { type: "number", step: "any", value: shown, placeholder: hint });
      b.setAttribute("aria-label", label);
      b.oninput = () => {
        set[key] = b.value;
        refresh();
        host.redraw();
      };
      return field(label, b);
    };
    const n = box("Refractive index", "n");
    form.append(
      el("fieldset", {}, el("legend", {}, "Donor"), el("div", { className: "fields" },
        field("Its emission", choice(options(donors()), String(o.donor.id), "Emission of the donor", (v) => {
          Object.assign(set, pair, { donor: Number(v), phi: "", from: "", to: "" });
          again();
        })),
        box("Quantum yield (%)", "phi", "without acceptor"),
        box("From (nm)", "from", "start"),
        box("to (nm)", "to", "end"),
      )),
      el("fieldset", {}, el("legend", {}, "Acceptor"), el("div", { className: "fields" },
        field("Its absorption", choice(options(acceptors()), String(o.acceptor.id), "Absorption of the acceptor", (v) => {
          Object.assign(set, pair, { acceptor: Number(v), at: "", epsilon: "", concentration: "" });
          again();
        })),
        field("How strongly it absorbs", choice([["epsilon", "From its absorption coefficient"], ["solution", "From its concentration"]], set.by, "How the strength of the absorption is given", (v) => {
          set.by = v as typeof set.by;
          again();
        })),
        ...(set.by === "epsilon"
          ? [box("\u03b5 (M\u207b\u00b9 cm\u207b\u00b9)", "epsilon"), box("at (nm)", "at", "", set.at || String(Number(strongest(o.acceptor).at.toFixed(1))))]
          : [box("Concentration (\u03bcM)", "concentration"), box("Path length (cm)", "path")]),
      )),
      el("fieldset", {}, el("legend", {}, "Between them"), el("div", { className: "fields" },
        field("Solvent", choice([["", "Choose\u2026"], ...SOLVENTS.map(([s]): [string, string] => [s, s]), ["other", "Something else"]], set.solvent, "Solvent", (v) => {
          set.solvent = v;
          set.n = String(SOLVENTS.find(([s]) => s === v)?.[1] ?? "");
          again();
        })),
        n,
        box("Orientation factor \u03ba\u00b2", "kappa"),
        box("Acceptors for each donor", "acceptors"),
        field("Transfer that was measured", choice([["", "None"], ["efficiency", "Its efficiency"], ["lifetimes", "Lifetimes of the donor"]], set.seen, "Transfer that was measured", (v) => {
          set.seen = v as typeof set.seen;
          again();
        })),
        ...(set.seen === "efficiency" ? [box("Efficiency (%)", "efficiency")] : set.seen === "lifetimes" ? [box("Lifetime with acceptor (ns)", "with"), box("Lifetime without (ns)", "without")] : []),
        box("Efficiency at a distance of (nm)", "distance", "optional"),
      )),
    );
  }

  const nameOf = () => (SOLVENTS.some(([s, n]) => s === set.solvent && n === num(set.n)) ? set.solvent.toLowerCase() : "");

  function result(): void {
    if (!ready()) {
      say("This needs the emission of the donor and the absorption of the acceptor, each measured on its own.");
      answer.append(el("button", { type: "button", id: "example-transfer", onclick: example }, "Try simulated data"));
      return;
    }
    const o = input();
    const t = transfer(o);
    if (typeof t === "string") return say(t);
    show(`${o.donor.name} to ${o.acceptor.name}, energy transfer`, transferReport(o, t, nameOf()), { key: `transfer ${o.donor.id} ${o.acceptor.id}`, traces: [o.donor, o.acceptor] });
  }

  function view(): View | null {
    if (!ready()) return null;
    const o = input();
    // the shapes can be drawn before the numbers are known
    const drawn = { ...o, phi: o.phi > 0 && o.phi <= 1 ? o.phi : 1, n: o.n > 0 ? o.n : 1.4, kappa: 2 / 3, epsilon: { value: 1, at: strongest(o.acceptor).at }, solution: undefined };
    const t = transfer(drawn);
    const [f, a] = [toUnit(o.donor, "nm"), absorbing(o.acceptor)];
    const one = (y: Float64Array, to = 1) => {
      const top = y.reduce((m, v) => (v > m ? v : m), 0) || 1;
      return y.map((v) => (v / top) * to);
    };
    const series: Series[] = [
      { label: o.donor.name, ...host.look(o.donor), x: f.x, y: one(f.y) },
      { label: o.acceptor.name, ...host.look(o.acceptor), x: a.x, y: one(a.y) },
    ];
    if (typeof t !== "string") series.push({ label: "Overlap F\u03b5\u03bb^{4} (scaled)", color: "#6a4ce2", dash: "", fill: true, x: t.x, y: one((t as Transfer).product, 0.6) });
    const full = transfer(o);
    return {
      series,
      yLabel: "Normalised",
      ownUnit: true,
      from: [o.donor, o.acceptor],
      caption: `Emission of the donor and absorption of the acceptor in [solvent], each normalised to its maximum. The shaded area shows their spectral overlap${typeof full === "string" ? "." : `, for a F\u00f6rster distance of ${full.r0.toFixed(1)} nm (~{J} = ${figure(full.j, 3)} M^{\u22121} cm^{\u22121} nm^{4}).`}`,
    };
  }

  function example(): void {
    const first = Math.max(0, ...host.traces().map((t) => t.id));
    host.add(exampleTransfer());
    const added = host.traces().filter((t) => t.id > first);
    set = { ...start(), donor: added.find((t) => t.kind === "emission")?.id, acceptor: added.find((t) => t.kind === "absorption")?.id, epsilon: "95000", phi: "60", solvent: "Water", n: "1.333", acceptors: "1", seen: "lifetimes", with: "6.2", without: "14.5" };
    again();
  }

  return {
    form: build,
    result,
    view,
    dragFits: () => false,
    dragged() {},
    reset() {
      set = start();
    },
    state: (of) => ({ ...set, ...(of && { donor: of[0].id, acceptor: of[1].id }) }),
    load(saved) {
      set = taken(start(), saved);
    },
    swap(next) {
      const was = set;
      set = (next as typeof set | undefined) ?? start();
      return was;
    },
  };
}
