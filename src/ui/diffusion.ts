import { byHDO, checkedBy, conditionsOf, decayOf, diffusionReport, doubtOf, inTens, shareText, sizeOf, withError } from "../core/diffusion";
import { dosySignals, factorsOf, kindsOf, twoKinds, type Decay, type Dosy } from "../core/dosy";
import type { Series } from "../core/figure";
import { italics } from "../core/ink";
import { slot } from "../core/palette";
import type { PlaneLayer } from "../core/planedraw";
import type { Trace } from "../core/trace";
import { list, lowered } from "../core/labels";
import { GAPS } from "../core/writeup";
import { SOLVENT } from "../core/shifts";
import { choice, copyable, el, pointing, rich, table } from "./dom";
import { keeping } from "./leaving";
import { bandAt, nothingNear, taken, type Parts, type ToolPanel, type View } from "./panel";
import { dosyOf } from "./planes";
import { treatDosy } from "./planesteps";

export interface DiffusionTool extends ToolPanel {
  /** Lines on the map at the coefficients of the molecules that are ticked. */
  kinds(): NonNullable<PlaneLayer["marks"]>;
  pointed(x: number, y: number): void;
}

type DosyTrace = Trace & { dosy: Dosy };

/** A signal that the user chose or changed, before the spectrum was moved. */
interface Part {
  from: number;
  to: number;
  /** Two kinds of molecules have a signal here. */
  two?: boolean;
  /** Its decay is on the plot. */
  on?: boolean;
}

interface Row {
  part: Part;
  at: number;
  from: number;
  to: number;
  areas: number[];
  decay: Decay | null;
}

interface Named {
  id: number;
  /** The shift of its strongest peak before the spectrum was moved. Work of older versions has only the coefficient. */
  at?: number;
  D: number;
  on?: boolean;
  text?: string;
}
type Kind = ReturnType<typeof kindsOf>[number];

const minus = (s: string) => s.replace(/-(?=\d)/g, "\u2212");
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** Coefficients of diffusion for every signal, and the sizes that follow from them. */
export function diffusionTool(p: Parts): DiffusionTool {
  const { host, form, answer, field, number, pick, options, say, show, again } = p;
  const start = () => ({
    trace: undefined as number | undefined,
    plot: "map" as "map" | "decay",
    lists: [] as { id: number; items: Part[] }[],
    /** Where the signal that the working is for begins. */
    at: undefined as number | undefined,
    temperature: "",
    viscosity: "",
    /** Kinds of molecules with a line on the map, or a name. */
    named: [] as Named[],
  });
  let set = start();

  const series = () => host.traces().filter((t): t is DosyTrace => t.dosy !== undefined);
  const current = () => pick(set.trace, series()) as DosyTrace;
  const digits = (t: DosyTrace) => (t.dosy.nucleus === "1H" ? 2 : 1);

  /** What the program finds. The strongest signals of different speeds are on the plot of decays at first. */
  function suggested(t: DosyTrace): Part[] {
    const { rows } = dosyOf(t);
    const { moved } = t.dosy.how;
    const found = dosySignals(t.dosy, rows);
    // those whose D is hardly known are in the table too, and it says how uncertain they are
    const sure = found.filter((s) => s.decay && s.decay.species[0].error < 0.5 * s.decay.species[0].D);
    const chosen: typeof found = [];
    for (const s of [...sure].sort((a, b) => Math.max(...b.areas) - Math.max(...a.areas))) {
      const D = s.decay!.species[0].D;
      if (chosen.length < 4 && chosen.every((q) => Math.abs(q.decay!.species[0].D / D - 1) > 0.12)) chosen.push(s);
    }
    return found.map((s) => ({ from: s.from - moved, to: s.to - moved, ...(chosen.includes(s) && { on: true }) }));
  }
  const partsOf = (t: DosyTrace): Part[] => set.lists.find((l) => l.id === t.id)?.items ?? suggested(t);
  function rowsOf(t: DosyTrace): Row[] {
    const { rows } = dosyOf(t);
    const { moved } = t.dosy.how;
    return partsOf(t).map((part) => {
      const [from, to] = [part.from + moved, part.to + moved];
      let [at, top] = [(from + to) / 2, -Infinity];
      const y = rows.y[t.dosy.gradients.reduce((best, g, i, all) => (i < rows.y.length && Math.abs(g) < Math.abs(all[best]) ? i : best), 0)];
      for (let k = 0; k < rows.x.length; k++) if (rows.x[k] >= from && rows.x[k] <= to && y[k] > top) [at, top] = [rows.x[k], y[k]];
      return { part, at, from, to, ...decayOf(t.dosy, rows, from, to, part.two ? 2 : 1) };
    });
  }
  function keep(t: DosyTrace, items: Part[]): void {
    const there = new Set(series().map((q) => q.id));
    set.lists = [...set.lists.filter((l) => l.id !== t.id && there.has(l.id)), { id: t.id, items: items.sort((a, b) => a.from - b.from) }];
  }
  const change = (t: DosyTrace, row: Row, to: Partial<Part>) => keep(t, partsOf(t).map((q) => (q.from === row.part.from && q.to === row.part.to ? { ...q, ...to } : q)));
  const later = keeping;
  /** The signal that was chosen, which can begin a little elsewhere once the spectrum was treated in another way. */
  const asked = (all: Row[]) => bandAt(all, set.at, (r) => r.part.from, digits(current()) === 2 ? 0.05 : 0.5);
  const picked = (all: Row[]) => asked(all) ?? all.filter((r) => r.decay && r.part.on).sort((a, b) => Math.max(...b.areas) - Math.max(...a.areas))[0] ?? all.find((r) => r.decay);
  const kindsIn = (t: DosyTrace): Kind[] => kindsOf(dosyOf(t).map.peaks, t.dosy.mhz).slice(0, 26);
  const strongest = (k: Kind) => k.peaks.reduce((a, q) => (q.height > a.height ? q : a));
  /** What is known of each kind. It stays with the peak that it was given for, as D changes when the gradients are calibrated. */
  function namesOf(t: DosyTrace, kinds: Kind[]): (Named | undefined)[] {
    const out: (Named | undefined)[] = kinds.map(() => undefined);
    const near = t.dosy.nucleus === "1H" ? 0.01 : 0.1;
    const own = set.named.filter((k) => k.id === t.id);
    const give = (k: Named, far: (q: Kind) => number, most: number) => {
      const best = kinds.map((q, i) => ({ i, off: far(q) })).filter(({ i, off }) => !out[i] && off < most).sort((a, b) => a.off - b.off)[0];
      if (best) out[best.i] = k;
    };
    for (const k of own) if (k.at !== undefined) give(k, (q) => Math.min(...q.peaks.map((v) => Math.abs(v.x - t.dosy.how.moved - k.at!))), near);
    for (const k of own) if (k.at === undefined) give(k, (q) => Math.abs(k.D / q.D - 1), 0.06);
    return out;
  }
  const colorOf = (i: number) => slot(i).color;

  function makeForm(): void {
    if (!series().length) return;
    const t = current();
    const c = conditionsOf(t.dosy, { temperature: set.temperature, viscosity: "" });
    form.append(
      field("Experiment", choice(options(series()), String(t.id), "Diffusion experiment", (v) => {
        Object.assign(set, { trace: Number(v), at: undefined });
        again();
      })),
      field("On the figure", choice([["map", "Map of shifts and D"], ["decay", "Decay of the ticked signals"]], set.plot, "What to show on the figure", (v) => {
        set.plot = v as typeof set.plot;
        again();
      })),
      field("Temperature (K)", number(set.temperature, "Temperature of the sample, in kelvin", (v) => (set.temperature = v), t.dosy.temperature ? t.dosy.temperature.toFixed(1) : "")),
      field("Viscosity (mPa s)", number(set.viscosity, "Viscosity of the solvent, in millipascal seconds", (v) => (set.viscosity = v), c.viscosity ? `${(1000 * c.viscosity).toPrecision(3)}, ${(SOLVENT[t.dosy.solvent ?? ""]?.text ?? t.dosy.solvent ?? "").replace(/[_^]\{([^{}]*)\}/g, "$1")}` : "")),
    );
    if (set.lists.some((l) => l.id === t.id)) form.append(el("button", { type: "button", className: "quiet", id: "find-diffusing", onclick: () => {
      set.lists = set.lists.filter((l) => l.id !== t.id);
      again();
    } }, "Find the signals again"));
  }

  function result(): void {
    if (!series().length) return say("This needs a diffusion experiment, a series of spectra with gradients of different strengths.");
    const t = current();
    const d = t.dosy;
    const all = rowsOf(t);
    const c = conditionsOf(d, set);
    const now = picked(all);
    const dp = digits(t);
    if (p.strict && set.at !== undefined && !asked(all)) return say(nothingNear("signal", set.at, all.map((r) => r.at), (v) => `${minus(v.toFixed(dp))} ppm`));
    const input = (e: HTMLInputElement, key: string, label: string) => {
      e.dataset.key = key;
      e.setAttribute("aria-label", label);
      return e;
    };

    const checked = checkedBy(d, all, c);
    const doubt = checked && doubtOf(d, checked);
    if (doubt) answer.append(el("p", { className: "warn", id: "hdo" }, rich(`${doubt} `), el("button", { type: "button", className: "undo", id: "calibrate-hdo", onclick: () => {
      treatDosy(t, { strength: Math.sqrt(checked.D / checked.should), scaledBy: byHDO(checked) });
      host.changed(t);
    } }, "Calibrate with HDO")));

    /* ---------- the signals ---------- */

    const body = [...all].sort((a, b) => b.at - a.at).map((r) => {
      const where = `${minus(r.at.toFixed(dp))} ppm`;
      const key = r.part.from.toFixed(4);
      const radio = input(el("input", { type: "radio", name: "band", checked: r === now }), `pick ${key}`, `Show the working for ${where}`);
      radio.onchange = () => {
        set.at = r.part.from;
        later(again);
      };
      const two = input(el("input", { type: "checkbox", checked: r.part.two === true }), `two ${key}`, `Two kinds of molecules at ${where}`);
      two.onchange = () => {
        change(t, r, { two: two.checked || undefined });
        set.at = r.part.from;
        later(again);
      };
      const on = input(el("input", { type: "checkbox", checked: r.part.on === true }), `on ${key}`, `Decay at ${where} on the plot`);
      on.onchange = () => {
        change(t, r, { on: on.checked || undefined });
        later(again);
      };
      const remove = el("button", { type: "button", className: "remove", onclick: () => {
        keep(t, partsOf(t).filter((q) => q.from !== r.part.from));
        again();
      } }, "\u00d7");
      remove.setAttribute("aria-label", `Remove the signal at ${where}`);
      const { species = [], slow } = r.decay ?? {};
      return pointing(el("tr", {}, el("td", {}, radio), el("td", {}, minus(r.at.toFixed(dp))), el("td", {}, species.map((s) => withError(s.D, s.error)).join("; ") || "\u2014"), el("td", {}, slow ? shareText(slow) : "\u2014"), el("td", {}, two), el("td", {}, on), el("td", {}, remove)), "ppm", r.at);
    });
    answer.append(table(["", "ppm", "D, 10^{\u221210} m^{2}/s", "Slow, %", "Two kinds", "On the plot", ""], body, "diffusion"));
    const shared = all.filter((r) => !r.part.two && twoKinds(factorsOf(d).slice(0, r.areas.length), r.areas, r.decay)).map((r) => minus(r.at.toFixed(dp))).reverse();
    if (shared.length) answer.append(el("p", { className: "small" }, `One D doesn\u2019t fit well at ${list(shared)} ppm, as if two kinds of molecules had a signal there. Its value then lies between theirs. Tick \u201cTwo kinds\u201d to get both, such as free and bound ligand.`));
    const [from, to] = ["Begin of the signal, in ppm", "End of the signal, in ppm"].map((label) => input(el("input", { type: "number", step: "any" }), label, label));
    const add = el("button", { type: "button", id: "add-diffusing", onclick: () => {
      const [a, b] = [from, to].map((q) => (q.value.trim() === "" ? NaN : Number(q.value))).sort((q, r) => q - r);
      if (!(b > a)) return;
      const { moved } = d.how;
      keep(t, [...partsOf(t).filter((q) => q.to < a - moved || q.from > b - moved), { from: a - moved, to: b - moved, on: true }]);
      set.at = a - moved;
      again();
    } }, "Add");
    answer.append(el("div", { className: "row place" }, "A signal from ", from, " to ", to, " ppm ", add));

    /* ---------- the kinds of molecules ---------- */

    const kinds = kindsIn(t);
    if (kinds.length) {
      const names = namesOf(t, kinds);
      const cells = kinds.map((k, i) => {
        const size = sizeOf(k.D, d, c);
        return [names[i]?.text ?? LETTERS[i], withError(k.D, k.error), size.diameter?.toPrecision(3) ?? "\u2014", size.mass === undefined ? "\u2014" : String(Number(size.mass.toPrecision(2))), k.peaks.slice().sort((a, b) => b.x - a.x).map((q) => minus(q.x.toFixed(dp))).filter((v, j, l) => l.indexOf(v) === j).slice(0, 8).join(", ") + (k.peaks.length > 8 ? "\u2026" : "")];
      });
      const change = (i: number, to: { on?: boolean; text?: string }) => {
        const had = names[i];
        const next: Named = { ...had, id: t.id, at: strongest(kinds[i]).x - d.how.moved, D: kinds[i].D, ...to };
        set.named = [...set.named.filter((k) => k !== had), ...(next.on || next.text ? [next] : [])];
        later(again);
      };
      answer.append(
        el("h3", {}, "Molecules"),
        table(["Name", "D, 10^{\u221210} m^{2}/s", "Diameter, nm", "Molar mass, g/mol", "Signals, ppm", "On the map"], kinds.map((_, i) => {
          const name = input(el("input", { type: "text", value: names[i]?.text ?? "", placeholder: LETTERS[i], className: "short", autocomplete: "off" }), `kind ${i}`, `Name of molecule ${LETTERS[i]}`);
          name.onchange = () => change(i, { text: name.value.trim() || undefined, ...(name.value.trim() && { on: true }) });
          const on = input(el("input", { type: "checkbox", checked: names[i]?.on === true }), `line ${i}`, `Line at the D of ${cells[i][0]} on the map`);
          on.onchange = () => change(i, { on: on.checked || undefined });
          return el("tr", {}, el("td", {}, name), ...cells[i].slice(1).map((v) => el("td", {}, v)), el("td", {}, on));
        }), "molecules-found"),
        copyable(["Name", "D, 10^{\u221210} m^{2}/s", "Diameter, nm", "Molar mass, g/mol", "Signals, ppm"], cells, "molecules-copy")[1],
      );
      if (!c.viscosity) say(c.temperature ? "For diameters, type the viscosity of the solvent, or choose the solvent under \u201cProcess the 2D spectrum\u201d." : "For diameters, type the temperature of the sample.");
      else say(`Diameters are those of balls that move as fast, with ligands and solvent that move along. Molar masses are estimates for small molecules without heavy atoms. Where signals of two molecules overlap, their peaks have a D between those of the two, and can look like a third molecule.`);
    }

    const vague = [...new Set(dosyOf(t).map.vague.map((v) => minus(v.toFixed(dp))))];
    if (vague.length) say(`Not on the map, because their D is too uncertain: ${vague.length > 12 ? `${vague.slice(0, 12).join(", ")} and ${vague.length - 12} more` : list(vague)} ppm. Stronger gradients or more scans would tell.`);

    /* ---------- the working ---------- */

    if (!now?.decay) return say("No decay could be fitted. Choose another part of the spectrum.");
    show(`${t.name}, signal at ${minus(now.at.toFixed(dp))} ppm`, diffusionReport(t.dosy, now, { areas: now.areas, decay: now.decay }, c, checked), { key: `diffusion ${t.id} ${now.part.from.toFixed(3)}`, traces: [t], ...(doubt && { above: [doubt] }) });
  }

  /** Areas against the strength of the gradients, on a logarithmic axis on which one kind of molecule gives a straight line. */
  function view(): View | null {
    if (set.plot !== "decay" || !series().length) return null;
    const t = current();
    const all = rowsOf(t).filter((r) => r.decay && r.part.on);
    if (!all.length) return null;
    const b = factorsOf(t.dosy).map((v) => v / 1e9);
    const top = Math.max(...b);
    const lines: Series[] = [...all].sort((a, c) => c.decay!.species[0].D - a.decay!.species[0].D).flatMap((r, i): Series[] => {
      const { species } = r.decay!;
      const whole = species.reduce((s, q) => s + q.height, 0);
      const x = Float64Array.from({ length: 121 }, (_, k) => (top * k) / 120);
      const name = `${minus(r.at.toFixed(digits(t)))} ppm: ${species.map((s) => inTens(s.D)).join(" and ")}`;
      return [
        { label: name, color: colorOf(i), dash: "", x: Float64Array.from(b.slice(0, r.areas.length)), y: Float64Array.from(r.areas, (v) => (v > 0 ? v / whole : NaN)), marks: "points" },
        { label: name, color: colorOf(i), dash: "", x, y: x.map((v) => species.reduce((s, q) => s + q.height * Math.exp(-q.D * v * 1e9), 0) / whole), unnamed: true },
      ];
    });
    const least = Math.min(...lines.flatMap((s) => Array.from(s.y).filter((v) => v > 0)));
    return {
      series: lines,
      unit: "other",
      scale: "decay",
      yLog: least < 0.3,
      yView: least < 0.3 ? [Math.max(1e-3, 0.7 * least), 1.3] : [0, 1.08],
      view: [0, 1.03 * top],
      xLabel: "(\u03b3g\u03b4)^{2}\u0394\u2032 (10^{9} s m^{\u22122})",
      yLabel: "I/I_{0}",
      ownUnit: true,
      from: [t],
      hint: "Each line is a fit. The numbers in the legend are D in 10\u207b\u00b9\u2070 m\u00b2/s. Tick the signals to show in the table below.",
      caption: `Decay of the ${t.dosy.nucleus === "1H" ? "^{1}H" : t.dosy.nucleus.replace(/^(\d+)/, "^{$1}")} NMR signals of ${t.recorded?.simulated ? lowered(t.name.replace(/ \(simulated\)$/, "").replace(/^.*? of /, "")) : GAPS.sample} in ${t.dosy.solvent ? (SOLVENT[t.dosy.solvent]?.text ?? t.dosy.solvent) : GAPS.medium} with increasing gradient strength ~{g}. Lines are fits of the Stejskal\u2013Tanner equation, ${italics("I = I_{0} exp(\u2212D(\u03b3g\u03b4)^{2}~{\u0394}\u2032)")}${all.some((r) => r.part.two) ? ", or of the sum of two such decays" : ""}. The legend gives ~{D} in 10^{\u221210} m^{2}/s.`,
    };
  }

  return {
    form: makeForm,
    result,
    view,
    dragFits: () => false,
    dragged: () => {},
    reset: () => void (set = start()),
    state: (of) => (of ? { ...set, trace: of[0].id, at: picked(rowsOf(of[0] as DosyTrace))?.part.from } : set),
    load(saved) {
      set = taken(start(), saved);
      if (set.plot !== "decay") set.plot = "map";
      const isRow = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
      set.lists = (set.lists as unknown[]).filter(isRow).flatMap((l) => (typeof l.id === "number" && Array.isArray(l.items) ? [{ id: l.id, items: l.items.filter(isRow).flatMap((s): Part[] => (Number.isFinite(s.from) && Number.isFinite(s.to) && (s.from as number) < (s.to as number) ? [{ from: s.from as number, to: s.to as number, ...(s.two === true && { two: true }), ...(s.on === true && { on: true }) }] : [])) }] : []));
      set.named = (set.named as unknown[]).filter(isRow).flatMap((k) => (Number.isFinite(k.id) && (k.D as number) > 0 ? [{ id: k.id as number, D: k.D as number, ...(Number.isFinite(k.at) && { at: k.at as number }), ...(k.on === true && { on: true }), ...(typeof k.text === "string" && k.text && { text: k.text }) }] : []));
    },
    swap(next) {
      const was = set;
      set = (next as typeof set) ?? start();
      return was;
    },
    kinds() {
      if (!set.named.some((k) => k.on)) return [];
      return series().filter((t) => t.visible).flatMap((t) => {
        const kinds = kindsIn(t);
        const names = namesOf(t, kinds);
        return kinds.flatMap((k, i) => (names[i]?.on ? [{ y: Math.log10(k.D), text: names[i].text ?? LETTERS[i], color: "#5b6472" }] : []));
      });
    },
    pointed(x) {
      if (!series().length) return;
      const near = rowsOf(current()).filter((r) => x > r.from - 0.03 && x < r.to + 0.03).sort((a, b) => Math.abs(a.at - x) - Math.abs(b.at - x))[0];
      if (!near) return;
      set.at = near.part.from;
      again();
    },
  };
}
