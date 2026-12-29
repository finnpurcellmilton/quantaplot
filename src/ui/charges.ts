import { conventionOf } from "../core/voltammetry";
import { ANOTHER, converted, ELECTRODES, FERROCENE, GIVEN, givesOf, isElectric, RHE, turnedSo, voltsOf } from "../core/currents";
import { isImpedance } from "../core/impedance";
import { canRefer, canResist, canSpread, ohmsOf, setPrep, type Against, type Prep } from "../core/prepare";
import type { Points } from "../core/process";
import type { Trace } from "../core/trace";
import { choice, el } from "./dom";

/* What is put right in a voltammogram: the way its current points, the resistance and the electrode in its potentials, and the area behind its current. An impedance needs only the area. */

interface Tools {
  /** Change a step for all of these traces. */
  set(step: (t: Trace) => Prep): void;
  /** What they have in common, or undefined. */
  common<T>(of: (t: Trace) => T): T | undefined;
  field(label: string, control: HTMLElement): HTMLElement;
  all(): Trace[];
}

/** Electrodes whose potential depends on what is around them, or on whom one asks, so it has to be typed. */
const OTHERS = ["Hg/Hg_{2}SO_{4} (sat. K_{2}SO_{4})", "Ag/Ag^{+}", "Ag wire", "Pt wire", "Li/Li^{+}", ANOTHER];
const plain = (s: string) => (s === ANOTHER ? "Another electrode" : s.replace(/[_^]\{([^{}]*)\}/g, "$1"));

/** The ways of a curve that a trace belongs to. */
export const waysIn = (all: Trace[], t: Trace): Trace[] => (t.loop === undefined ? [t] : all.filter((o) => o.loop === t.loop));

/** Currents without a unit get this one, or are what the file says again. */
export function sayUnit(t: Trace, unit: string): void {
  const by = (GIVEN[unit]?.by ?? 1) / (GIVEN[t.yUnitSaid ?? ""]?.by ?? 1);
  const times = (v: Float64Array) => (by === 1 ? v : v.map((q) => Number((q * by).toPrecision(12))));
  const own = ({ y, errors }: Points) => ({ y: times(y), ...(errors && { errors: times(errors) }) });
  t.yUnit = GIVEN[unit]?.unit ?? "";
  if (unit in GIVEN) t.yUnitSaid = unit;
  else delete t.yUnitSaid;
  if (t.raw) {
    t.raw = { ...t.raw, ...own(t.raw) };
    // a blank was taken off in the same unit, whichever that is
    const blank = t.prep?.blank;
    setPrep(t, { ...t.prep, ...(blank && { blank: { ...blank, yUnit: t.yUnit, y: times(blank.y) } }) });
  } else Object.assign(t, own(t));
}

export function chargeForm() {
  /** What was asked for while a number for it is missing. */
  let asked: string | undefined;

  function build(now: Trace[], { set, common, field, all }: Tools): HTMLElement[] {
    const impeded = now.some((t) => isImpedance(t.kind));
    if (!impeded && !now.some((t) => isElectric(t.kind))) return [];
    const out: HTMLElement[] = [];
    const box = (label: string, said: string, value: number | undefined, change: (v: number | undefined) => void, hint = "", id = "") => {
      const b = el("input", { type: "number", step: "any", value: value === undefined ? "" : String(value), placeholder: hint, id });
      b.setAttribute("aria-label", said);
      b.onchange = () => {
        const v = b.value.trim() === "" ? undefined : Number(b.value);
        if (v === undefined || Number.isFinite(v)) change(v);
      };
      return field(label, b);
    };
    const file = common((t) => t.recorded?.area);
    const density = (label: string, said: string, hint: string) => box(label, said, common((t) => t.prep?.area), (area) => set((t) => (canSpread(t) ? { area } : {})), file ? `file: ${file.replace(/ cm\u00b2$/, "")}` : hint, "area");
    if (impeded) return now.some(canSpread) ? [density("Area of the electrode (cm\u00b2)", "Area to multiply the impedance by, in square centimetres", "for \u03a9 cm\u00b2")] : [];

    const flipped = now.filter((t) => t.prep?.flip).length;
    /** What oxidation gives in the file, as the curve looks: a positive current, a negative one, or nobody knows. */
    const looks = new Map(now.map((t) => [t, conventionOf(waysIn(all(), t)) * (t.prep?.flip ? -1 : 1)]));
    const gives = (t: Trace) => givesOf(t.prep, looks.get(t)!);
    const given = common((t) => (t.kind === "cv" ? gives(t) : 0));
    const turn = el("input", { type: "checkbox", id: "turn-current", checked: flipped === now.length, indeterminate: flipped > 0 && flipped < now.length, onchange: () => set((t) => (t.kind === "cv" ? turnedSo(gives(t), looks.get(t)!, turn.checked, t.prep?.resistance) : { flip: turn.checked || undefined })) });
    out.push(el("label", { className: "check" }, turn, given ? `Turn the current over, so that oxidation points ${given > 0 ? "down" : "up"}` : "Turn the current over"));
    if (now.some((t) => t.kind === "cv")) out.push(field("Oxidation gives", choice([...(given ? [] : [["", "Differs"] as [string, string]]), ["1", "A positive current"], ["-1", "A negative current"]], given ? String(given) : "", "Which current oxidation gives in the file", (v) => {
      const way = v === "-1" ? -1 : 1;
      // what was turned over for the wrong reason is turned back
      if (v) set((t) => (t.kind === "cv" ? turnedSo(way, looks.get(t)!, way < 0 && Boolean(t.prep?.flip || t.prep?.resistance), t.prep?.resistance) : {}));
    })));

    if (now.some((t) => canResist(t))) {
      const differs = common((t) => t.prep?.resistance) === undefined && now.some((t) => t.prep?.resistance);
      const units = [...new Set(now.filter(canResist).map(ohmsOf))];
      const perArea = units.some((u) => u.includes("cm"));
      out.push(box(`Resistance to take out (${units.join(" or ").replace("^{2}", "\u00b2")})`, `Resistance between the working and the reference electrode, in ohms${perArea ? units.length > 1 ? ", or in ohms times square centimetres for a current density" : " times square centimetres" : ""}`, common((t) => t.prep?.resistance), (v) => {
        // E \u2212 IR needs a current that is positive for oxidation, so it is turned over, unless it was turned back by hand
        set((t) => (canResist(t) ? turnedSo(gives(t), looks.get(t)!, Boolean(t.prep?.flip || ((v ?? 0) > 0 && gives(t) < 0 && !t.prep?.down)), v) : {}));
      }, differs ? "differs" : "0", "resistance"));
      const resisted = now.filter((t) => canResist(t) && t.prep?.resistance);
      if (resisted.some((t) => !looks.get(t))) out.push(el("p", { className: "small" }, "These curves don\u2019t show which way oxidation points. If it isn\u2019t what \u201cOxidation gives\u201d says, choose the other there. Otherwise the resistance is taken out the wrong way."));
      // work that was saved before 0.35 can have the resistance the wrong way round
      else if (resisted.some((t) => looks.get(t) !== gives(t))) out.push(el("p", { className: "warn", id: "looks-turned" }, "The curve looks as if oxidation pointed the other way. If that is so, the resistance was taken out the wrong way. Choose what \u201cOxidation gives\u201d in the file."));
      if (perArea) out.push(el("p", { className: "small" }, "For a current density, type the resistance in \u03a9 times the area of the electrode in cm\u00b2: 20 \u03a9 at an electrode of 0.07 cm\u00b2 is 1.4 \u03a9 cm\u00b2."));
    }

    if (now.some(canRefer)) {
      const from = common((t) => t.prep?.against?.from ?? t.recorded?.reference ?? "");
      const now1 = common((t) => t.prep?.against);
      const to = asked ?? (now1 && now1.to !== now1.from ? now1.to : "");
      const known = [...ELECTRODES.map((e) => e.name), ...OTHERS];
      const names = [...(from && !known.includes(from) ? [from] : []), ...known];
      /** What the file says of the electrode that it names. */
      const inFile = (f: string | undefined): number | undefined => {
        const v = f && f === common((t) => t.recorded?.reference) ? parseFloat(common((t) => t.recorded?.referenceAt) ?? "") : NaN;
        return Number.isFinite(v) ? v : undefined;
      };
      const change = (f: string, t: string, more: { pH?: number; fc?: number; at?: number } = {}) => {
        const how = { pH: now1?.pH, ...(now1?.to === FERROCENE && { fc: -now1.shift }), ...(f === from && { at: now1?.at }), file: inFile(f), ...more };
        const next = t ? converted(f, t, how) : undefined;
        asked = t && !next && (t === FERROCENE || (how.at ?? how.file ?? voltsOf(f)) !== undefined) ? t : undefined;
        set((q) => (canRefer(q) ? { against: next ?? said(q, f, how.at) } : {}));
      };
      /** Naming the electrode that the file names already is no step. */
      const said = (q: Trace, f: string, at?: number): Against | undefined => (f === (q.recorded?.reference ?? "") && at === undefined ? undefined : converted(f, "", { at }));
      const list = (names: string[]): [string, string][] => names.map((n) => [n, plain(n)]);
      out.push(field("Measured against", choice([["", from === undefined ? "Differs" : "Not said"], ...list(names)], from ?? "", "Electrode that the potentials were measured against", (v) => change(v, to))));
      const file = inFile(from);
      if (from) out.push(box("Its potential against SHE (V)", "Potential of that electrode against the standard hydrogen electrode, in V", now1?.at, (at) => change(from, to, { at }), file === undefined ? (voltsOf(from)?.toFixed(3) ?? "if you know it") : `file: ${file}`, "electrode-volts"));
      const volts = (now1?.at ?? file ?? voltsOf(from ?? "")) !== undefined;
      const targets = [...(volts ? [...ELECTRODES.map((e) => e.name).filter((n) => n !== from), RHE] : []), FERROCENE];
      out.push(field("Give them against", choice([["", "The same"], ...list(targets)], targets.includes(to) ? to : "", "Electrode to give the potentials against", (v) => change(from ?? "", v))));
      if (from !== undefined && !volts) out.push(el("p", { className: "small", id: "which-electrode" }, `${from === "" ? "Choose what they were measured against" : `${from === "Ag/AgCl" ? "Which Ag/AgCl electrode was it? Its potential depends on the filling. " : ""}Choose the electrode in the list or type its potential`}, and you can give them against RHE, SHE and others.`));
      if (to === RHE) out.push(box("pH of the solution", "pH of the solution", now1?.pH, (pH) => pH !== undefined && change(from ?? "", RHE, { pH }), "0 to 14", "ph"));
      if (to === FERROCENE) out.push(box("E\u00bd of ferrocene (V)", "Half-wave potential of ferrocene as measured, in V", now1?.to === FERROCENE ? -now1.shift : undefined, (fc) => fc !== undefined && change(from ?? "", FERROCENE, { fc }), "as measured", "ferrocene"));
      if (to && to !== FERROCENE && [now1?.at === undefined ? from : "", to].some((e) => e?.startsWith("Hg/HgO"))) out.push(el("p", { className: "small" }, "Hg/HgO is taken to lie at 0.108 V against SHE in 1 M NaOH and 0.105 V in 1 M KOH, as calculated and measured (doi 10.1021/acscatal.2c05655). Many papers use 0.098 or 0.14 V, so their overpotentials can differ by up to 32 mV."));
      if (asked) out.push(el("p", { className: "warn" }, asked === RHE ? "Type the pH, and the potentials are converted." : "Type the half-wave potential that ferrocene has in the same solution, and the potentials are converted. \u201cRedox peaks\u201d under Measure gives it to you."));
    }

    if (now.some(canSpread)) out.push(density(now.some((t) => t.kind === "cv") ? "Area of the electrode (cm\u00b2)" : "Area of the device (cm\u00b2)", "Area to divide the current by, in square centimetres", "for a density"));
    return out;
  }

  return { build, reset: () => void (asked = undefined) };
}
