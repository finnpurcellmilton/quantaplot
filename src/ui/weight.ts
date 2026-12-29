import type { FigureLabel, Under } from "../core/figure";
import { list } from "../core/labels";
import { rateCurve, weighingOf, widthFor } from "../core/gravimetry";
import { countedFrom, dryAt, GONE, goneAt, leaving, leftAt, lossNear, lossReport, lossRows, molarMassOf, share, WET, wholeMass, type LossOptions, type LossRow } from "../core/losses";
import { doneOf } from "../core/prepare";
import { valueAt } from "../core/process";
import type { Trace } from "../core/trace";
import type { Spectrum } from "../core/types";
import { isHeat, KELVIN } from "../core/units";
import { figure, full } from "../core/working";
import { choice, copyable, el, pointing, rich, table } from "./dom";
import { drawnAt, nothingNear, taken, type Drawn, type Parts, type ToolPanel } from "./panel";

const dash = "\u2014";
const flat = (s: string) => s.replace(/[_^]\{([^{}]*)\}/g, "$1");
const degrees = (v: number | undefined | null, d = 1) => (v === undefined || v === null ? dash : v.toFixed(d).replace("-", "\u2212"));

export interface WeightTool extends ToolPanel {
  labels(plotted: Drawn[]): FigureLabel[];
  unders(plotted: Drawn[]): Under[];
  /** What is written on these curves, for the caption. */
  says(list: Trace[]): string;
}

/** The steps in which a sample loses mass on a thermobalance. */
export function weightTool(p: Parts): WeightTool {
  const { host, form, answer, field, check, number, pick, options, say, show, cut, again } = p;
  const start = () => ({
    trace: undefined as number | undefined,
    least: "1",
    /** Of the compound, as a number or as a formula. */
    molar: "",
    /** Where the rest is read, in \u00b0C. */
    end: "",
    at: undefined as number | undefined,
    named: [] as { at: number; name: string }[],
    out: [] as number[],
    hand: [] as { id: number; from: number; to: number }[],
    write: "loss" as "loss" | "both" | "temps" | "none",
    lines: true,
    drag: "zoom" as "zoom" | "one",
    on: false,
  });
  let set = start();
  let missed = "";

  const curves = () => host.traces().filter((t) => t.kind === "tga" && isHeat(t.xUnit));
  const current = () => pick(set.trace, curves());
  const plain = (v: string) => (v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined);

  const settings = (t: Trace): LossOptions => ({
    least: (plain(set.least) ?? 0) > 0 ? Number(set.least) : 1,
    hand: set.hand.filter((h) => h.id === t.id).map(({ from, to }) => ({ from, to })),
    names: set.named,
    out: set.out,
  });
  const rowsOf = (t: Trace) => lossRows(t, settings(t));
  function chosenIn(rows: LossRow[]): LossRow {
    const size = (r: LossRow) => (r.out ? 0 : Math.abs(r.of.loss));
    return (set.at === undefined ? undefined : lossNear(rows, set.at)) ?? rows.reduce((a, b) => (size(b) > size(a) ? b : a));
  }

  function build(): void {
    if (!curves().length) return;
    set.on = true;
    const t = current();
    const molar = el("input", { type: "text", value: set.molar, autocomplete: "off", spellcheck: false, placeholder: "146.1, or CaC2O4\u00b7H2O" });
    molar.setAttribute("aria-label", "Molar mass of the compound in grams per mole, or its formula");
    molar.id = "molar";
    molar.oninput = () => {
      set.molar = molar.value;
      p.refresh();
    };
    form.append(
      field("TGA curve", choice(options(curves()), String(t.id), "TGA curve", (v) => {
        set.trace = Number(v);
        again();
      })),
      field("Smallest step (% of the mass)", number(set.least, "Smallest change in mass to list, in percent", (v) => {
        set.least = v;
        host.redraw();
      }, "1")),
      field("Residue at (\u00b0C)", number(set.end, "Temperature at which the residue is read, in \u00b0C", (v) => (set.end = v), weighingOf(t).x.at(-1)!.toFixed(0))),
      field(doneOf(t).whole === undefined ? "Molar mass or formula" : "Molar mass or formula of what is 100% now", molar),
      field("On the figure", choice([["loss", "Losses"], ["both", "Losses and temperatures"], ["temps", "Temperatures"], ["none", "Nothing"]], set.write, "What is written at the steps", (v) => {
        set.write = v as typeof set.write;
        host.redraw();
      })),
      field("Dragging on the figure", choice([["zoom", "Zooms"], ["one", "Sets the ends of a step"]], set.drag, "What dragging does", (v) => {
        set.drag = v as typeof set.drag;
        host.redraw();
      })),
      check("Mark the steps", set.lines, (on) => {
        set.lines = on;
        host.redraw();
      }),
    );
    const without = curves().filter((c) => (c.visible || c === t) && !slopeOf(c));
    if (without.length) form.append(el("button", { type: "button", id: "add-dtg", onclick: () => addSlopes(without) }, `${without.length > 1 ? "Add the DTG curves" : "Add the DTG curve"}${host.traces().some((o) => o.visible && o.kind === "dsc") ? " in place of the heat flow" : ""}`));
    const mine = set.hand.filter((h) => h.id === t.id);
    if (mine.length) form.append(el("button", { type: "button", className: "quiet", id: "undo-limits", onclick: () => {
      set.hand = set.hand.filter((h) => h.id !== t.id);
      again();
    } }, mine.length > 1 ? `Undo the ${mine.length} steps set by hand` : "Undo the step set by hand"));
  }

  // "steel (TGA)" becomes "steel (DTG)"
  const slopeName = (t: Trace) => (/\(TGA\b.*\)$/.test(t.name) ? t.name.replace(/\(TGA\b(.*\))$/, "(DTG$1") : `${t.name} (DTG)`);
  const slopeOf = (t: Trace) => host.traces().find((o) => o.kind === "dtg" && o.name === slopeName(t) && o.source === t.source);
  /** How fast the mass falls, as a curve of its own on the axis on the right. */
  function addSlopes(list: Trace[]): void {
    host.add(list.map((t): Spectrum => {
      const slope = widthFor(weighingOf(t));
      return { name: slopeName(t), source: t.source, kind: "dtg", ...rateCurve(t, slope), xUnit: t.xUnit, yUnit: "%/C", slope, ...(t.recorded && { recorded: t.recorded }), warnings: [] };
    }));
  }

  function result(): void {
    if (!curves().length) return say("This needs a TGA curve against temperature. If you have one, check what it is set to in the list of traces.");
    const t = current();
    const rows = rowsOf(t);
    if (missed) answer.append(el("p", { className: "warn" }, missed));
    missed = "";
    const mg = wholeMass(t);
    const molar = molarMassOf(set.molar);
    if (set.molar.trim() && molar === undefined) say("This is neither a number nor a formula that can be read. Write it as in CuSO4\u00b75H2O.");
    if (!rows.length) {
      say(`The mass changes by less than ${settings(t).least}% in any step. Lower the smallest step, or choose \u201cSets the ends of a step\u201d and drag across it.`);
      return void answer.append(...ends(t));
    }
    if (p.strict && set.at !== undefined && !lossNear(rows, set.at)) return say(nothingNear("step", set.at, rows.map((r) => r.at), (v) => `${degrees(v, 0)} \u00b0C`));
    const chosen = chosenIn(rows);
    const body = rows.map((r, i) => {
      const { of } = r;
      const where = `the step at ${degrees(r.at, 0)} \u00b0C`;
      const radio = el("input", { type: "radio", name: "band", checked: r === chosen });
      radio.setAttribute("aria-label", `Show the working for ${where}`);
      radio.onchange = () => {
        set.at = r.at;
        p.refresh();
        answer.querySelector<HTMLInputElement>("input[type=radio]:checked")?.focus();
      };
      const name = el("input", { type: "text", value: r.name ?? "", size: 10, autocomplete: "off", spellcheck: false, placeholder: "name" });
      name.setAttribute("aria-label", `Name of ${where}`);
      name.dataset.step = String(i);
      name.onchange = () => {
        const v = name.value.trim();
        set.named = set.named.filter((n) => lossNear(rows, n.at) !== r);
        if (v) set.named.push({ at: r.at, name: v });
        below();
        host.redraw();
        host.measured();
      };
      const counts = el("input", { type: "checkbox", checked: !r.out });
      counts.setAttribute("aria-label", `Count ${where}, in every curve`);
      counts.dataset.counts = String(i);
      counts.onchange = () => {
        set.out = set.out.filter((at) => lossNear(rows, at) !== r);
        if (!counts.checked) set.out.push(r.at);
        p.refresh();
        host.redraw();
        answer.querySelector<HTMLInputElement>(`[data-counts="${i}"]`)?.focus();
      };
      const lost = molar && (of.loss / 100) * molar;
      const least = leastOf(r);
      const cells = [
        `${degrees(r.stage.from, 0)} to ${degrees(r.stage.to, 0)}${r.hand ? " (by hand)" : ""}`,
        least + share(of.loss),
        ...(mg ? [least + full((of.loss * mg) / 100)] : []),
        ...(lost ? [`${least}${lost.toFixed(1)}${lost > 0 && !least && leaving(lost)[0] ? ` (${leaving(lost)[0].text}?)` : ""}`] : []),
        degrees(of.onset),
        degrees(of.fastest),
        degrees(of.end),
      ];
      return pointing(el("tr", {}, el("td", {}, radio), el("td", {}, counts), el("td", {}, name), ...cells.map((c) => el("td", {}, rich(c)))), "C", of.fastest);
    });
    const top = table(["", "Counts", "Name", "Step (\u00b0C)", "Loss", ...(mg ? ["Loss (mg)"] : []), ...(molar ? ["Loss (g/mol)"] : []), "Onset (\u00b0C)", "DTG peak (\u00b0C)", "End (\u00b0C)"], body, "weight");
    answer.append(top);
    function below(): void {
      cut(top);
      const all = rowsOf(t);
      const r = lossNear(all, chosen.at);
      const end = plain(set.end);
      if (r) show(`${t.name}: ${r.name ?? "step"} at ${degrees(chosen.at, 0)} \u00b0C`, lossReport(t, all, r, { molar: molarMassOf(set.molar), ...(end !== undefined && { end }) }), { key: `weight ${t.id}`, traces: [t] });
      answer.append(...ends(t));
    }
    below();
  }

  /** What was lost by a step that goes on beyond the curve is more than what the curve shows. */
  const leastOf = ({ of }: LossRow): string => (of.running === undefined && of.begun === undefined ? "" : of.loss < 0 ? "\u2264 " : "\u2265 ");

  /** What is left, and where the first few % are gone, for every curve on the figure. */
  function ends(t: Trace): HTMLElement[] {
    const mates = curves().filter((o) => o.visible || o === t);
    const names = options(mates).map(([, n]) => n);
    const at = plain(set.end);
    let wet = false;
    const body = mates.flatMap((o, i) => {
      const left = leftAt(o, at);
      const mg = wholeMass(o);
      const all = rowsOf(o).filter((r) => !r.out);
      const row = (name: string, from: number | undefined, whole: number, steps: LossRow[]) => [name, ...goneAt(o, from).map((v) => degrees(v)), steps.map((r) => leastOf(r) + share((100 * r.of.loss) / whole)).join(", ") || dash, left ? `${share((100 * left.mass) / whole)} at ${degrees(left.at, 0)} \u00b0C` : dash, ...(mates.some(wholeMass) ? [left && mg ? full((left.mass * mg) / 100) : dash] : [])];
      const dry = dryAt(o, rowsOf(o));
      wet ||= !!dry;
      return [row(names[i], undefined, 100, all), ...(dry ? [row(`${names[i]}, with 100% at ${degrees(dry.at, 0)} \u00b0C`, dry.at, dry.mass, all.filter((r) => r.stage.from > dry.at - 1))] : [])];
    });
    // where a heating curve begins, a part can be gone already, or the balance hadn't settled
    const others = mates.flatMap((o, i) => {
      const { mass } = countedFrom(o);
      return doneOf(o).whole === undefined && mass > 0 && Math.abs(mass - 100) > 0.5 ? [`${share(mass)}${mates.length > 1 ? ` for ${names[i]}` : ""}`] : [];
    });
    const how = "type a temperature in \u201c100% at\u201d under \u201cPrepare the data\u201d.";
    const notes = [
      ...(wet ? [["weight-wet", `Something leaves below ${WET} \u00b0C here. If that is water or a solvent, use the row with 100% after it. To draw the curve like that too, ${how}`]] : []),
      ...(others.length ? [["weight-start", `What is lost is counted from the start of the curve, where the mass is ${list(others)}. To count from another place, ${how}`]] : []),
    ].map(([id, text]) => el("p", { className: "warn", id }, rich(text)));
    return [el("h3", {}, mates.length > 1 ? "Every curve on the figure" : "The whole curve"), ...copyable(["Curve", ...GONE.map((v) => `${v}% lost by (\u00b0C)`), "Steps", "Residue", ...(mates.some(wholeMass) ? ["Residue (mg)"] : [])], body, "weight-all"), ...notes];
  }

  const onAxis = (v: number) => (host.unit() === "K" ? v + KELVIN : v);
  const fromAxis = (v: number) => (host.unit() === "K" ? v - KELVIN : v);
  const drawnRows = (plotted: Drawn[]) => plotted.flatMap(({ trace: t, points }, of) => (t.kind !== "tga" || !isHeat(t.xUnit) ? [] : rowsOf(t).filter((r) => !r.out).map((r) => ({ t, points, of, r }))));

  return {
    form: build,
    result,
    view: () => null,
    dragFits: () => set.drag !== "zoom" && curves().length > 0,
    dragged(range) {
      const t = current();
      const { x } = weighingOf(t);
      const [a, b] = [Math.max(fromAxis(range[0]), x[0]), Math.min(fromAxis(range[1]), x[x.length - 1])];
      const was = set.hand;
      set.hand = [...was.filter((h) => h.id !== t.id || Math.min(h.to, b) - Math.max(h.from, a) < 0.5 * Math.min(h.to - h.from, b - a)), { id: t.id, from: a, to: b }];
      const made = b > a ? rowsOf(t).find((r) => r.hand && r.stage.from === a && r.stage.to === b) : undefined;
      if (made) set.at = made.at;
      else {
        set.hand = was;
        missed = `The mass of ${flat(t.name)} doesn\u2019t change between ${degrees(a, 0)} and ${degrees(b, 0)} \u00b0C.`;
      }
      again();
    },
    reset() {
      set = start();
    },
    state(of) {
      const rows = of ? rowsOf(of[0]) : [];
      return { ...structuredClone(set), ...(of && { trace: of[0].id }), ...(rows.length && { at: chosenIn(rows).at }) };
    },
    load(saved) {
      set = taken(start(), saved);
      const numbers = (v: unknown, keys: string[]) => typeof v === "object" && v !== null && keys.every((k) => Number.isFinite((v as Record<string, unknown>)[k]));
      set.named = (set.named as unknown[]).filter((n) => numbers(n, ["at"]) && typeof (n as { name?: unknown }).name === "string") as typeof set.named;
      set.out = set.out.filter((v) => Number.isFinite(v));
      set.hand = (set.hand as unknown[]).filter((h) => numbers(h, ["id", "from", "to"])) as typeof set.hand;
    },
    swap(next) {
      const was = set;
      const { least, molar, end, named, out, hand } = was;
      set = (next as typeof set | undefined) ?? { ...start(), ...structuredClone({ least, molar, end, named, out, hand }) };
      return was;
    },
    says(all) {
      if (!set.on || set.write === "none" || !all.some((t) => t.kind === "tga" && isHeat(t.xUnit) && rowsOf(t).some((r) => !r.out))) return "";
      const degree = `DTG peak temperatures in ${host.unit() === "K" ? "K" : "\u00b0C"}`;
      const wholes = [...new Set(all.filter((t) => t.kind === "tga" && isHeat(t.xUnit)).map((t) => (doneOf(t).whole === undefined ? "initial mass" : `mass at ${figure(doneOf(t).whole!)} ${t.xUnit === "K" ? "K" : "\u00b0C"}`)))];
      return set.write === "temps" ? degree : `mass changes in % of the ${wholes.length === 1 ? wholes[0] : "mass taken as 100%"}${set.write === "both" ? `, with ${degree}` : ""}`;
    },
    labels(plotted) {
      if (!set.on || set.write === "none") return [];
      return drawnRows(plotted).flatMap(({ points, of, r }): FigureLabel[] => {
        const x = onAxis(r.at);
        const y = valueAt(points, x);
        const lost = share(-r.of.loss).replace(/^(?=\d)/, "+");
        const degree = `${degrees(host.unit() === "K" ? x : r.at, 0)} ${host.unit() === "K" ? "K" : "\u00b0C"}`;
        const text = `${r.name ? `${r.name} ` : ""}${set.write === "temps" ? degree : set.write === "loss" ? lost : `${lost}, ${degree}`}`;
        return Number.isFinite(y) ? [{ x, y, text, of, weight: Math.abs(r.of.loss) }] : [];
      });
    },
    unders(plotted) {
      if (!set.on || !set.lines) return [];
      const by = new Map<number, [number, number][][]>();
      for (const { t, points, of, r } of drawnRows(plotted)) {
        const up = drawnAt(t, points);
        const { from, to, fastest, before, after } = r.of;
        // the levels before and after, joined where the mass falls fastest
        const path = ([[from, before], [fastest, before], [fastest, after], [to, after]] as const).map(([x, y]): [number, number] => [onAxis(x), up(y)]);
        by.set(of, [...(by.get(of) ?? []), path]);
      }
      return [...by].map(([of, paths]) => ({ of, paths }));
    },
  };
}
