import { filterEdge, quietPart } from "../core/baseline";
import { firstWays, curveName, sameWay } from "../core/sweeps";
import { asMember, average, bareUnit, blankScale, canBlank, canCharge, canCorrect, canCut, canPrepare, canScatter, canShift, canSmooth, canSpike, canSpread, canTurn, canWeigh, canWhole, doneOf, prepare, setPrep, WINDOWS, type Blank, type Curve, type Prep, type Under } from "../core/prepare";
import { list as listed, scaledTitle, unitNow, unlike } from "../core/labels";
import { inStep } from "../core/process";
import { menuNames } from "../core/names";
import { namesApart } from "../core/planetext";
import { figure } from "../core/working";
import { isThermal, rateOfRamp, rateText } from "../core/thermal";
import type { Trace } from "../core/trace";
import { SINGLE, type Recorded, type Spectrum, type XUnit } from "../core/types";
import { isPhoton } from "../core/units";
import { isPhoto } from "../core/photo";
import { chargedForm, lineFor, matesOf } from "./charged";
import { chargeForm, waysIn } from "./charges";
import { choice, el, field } from "./dom";

export interface PrepareHost {
  /** Traces in the group on screen, hidden ones included. */
  traces(): Trace[];
  all(): Trace[];
  /** The numbers of some traces changed. */
  changed(which: Trace[]): void;
  add(...s: Spectrum[]): void;
  /** Is a trace drawn as points? Only those can have error bars. */
  dotted(t: Trace): boolean;
}

const UNIT: Partial<Record<XUnit, string>> = { nm: "nm", eV: "eV", "cm-1": "cm\u207b\u00b9", raman: "cm\u207b\u00b9", V: "V", C: "\u00b0C", K: "K", mins: "min", BE: "eV" };
const bare = (s: string) => s.replace(/[_^]\{([^{}]*)\}/g, "$1");
const EVERY = "every";
/** How many times the noise a spike has to stand above the readings beside it. */
const SPIKY = 15;
/**
 * What is suggested for the widest band. In Raman spectra glass and fluorescence often bend within a few hundred cm⁻¹,
 * and there a width that is too large does far more harm than one that is a little too small.
 */
const WIDEST: Partial<Record<XUnit, number>> = { nm: 60, eV: 0.25, "cm-1": 50, raman: 50 };
const short = (v: number, digits = 2) => Number(v.toPrecision(digits));

/** Blanks, dilutions, smoothing and averages, taken before anything is plotted or measured. */
/** What is plotted, with every way and cycle of a curve of which some are, so that a curve never holds two scales. */
const onFigure = (list: Trace[]): Trace[] => list.filter((t) => t.visible || (t.loop !== undefined && waysIn(list, t).some((w) => w.visible)));

export function createPrepare(root: HTMLDetailsElement, host: PrepareHost) {
  /** One trace, or all that are plotted. */
  let target = EVERY;
  /** What the last change had to say. */
  let notes: string[] = [];
  /** An absorption spectrum that was chosen for the inner filter effect, while the wavelength of excitation is still to be typed. */
  let waiting: number | undefined;
  /** The part that was kept because of the filter's edge, by trace, so that it goes again with the baseline. */
  const started = new Map<number, [number, number]>();
  const charges = chargeForm();
  const charged = chargedForm();
  /** The name of a trace, or of the curve that it is a way of. */
  const nameOf = (t: Trace) => bare(t.loop === undefined ? t.name : curveName(t.name));
  /** Traces to choose from. */
  const menuOf = (all: Trace[]): [string, string][] => menuNames(namesApart(all.map((t) => ({ ...t, name: nameOf(t) })))).map((name, i) => [String(all[i].id), name]);
  const inside = el("div", { className: "inside" });
  root.append(inside);
  root.ontoggle = () => render();

  const usable = () => host.traces().filter(canPrepare);
  function targets(): Trace[] {
    const list = usable();
    const one = list.find((t) => String(t.id) === target);
    if (one) return waysIn(list, one);
    const plotted = onFigure(list);
    // ranges are typed in the unit of the trace, so traces in other units have to wait their turn
    return plotted.filter((t) => t.xUnit === plotted[0].xUnit);
  }

  /** Change one step for every target, and work out again whatever was made with them. */
  function set(step: (t: Trace) => Prep): void {
    const list = targets();
    notes = [];
    const several = firstWays(list).length > 1;
    for (const t of list) notes.push(...setPrep(t, { ...t.prep, ...step(t) }).map((n) => (several ? `${nameOf(t)}: ${n}` : n)));
    // the ways of a curve say the same, but for the numbers in it
    notes = notes.filter((n, i) => notes.findIndex((o) => o.replace(/[\d.]+/g, "") === n.replace(/[\d.]+/g, "")) === i);
    // a charge moves every line of a sample, whether or not it is on the figure
    const mates = matesOf(list, host.all()).filter((t) => "charge" in step(t));
    for (const t of mates) setPrep(t, { ...t.prep, charge: step(t).charge });
    host.changed([...list, ...mates, ...refresh(list)]);
  }

  const blankOf = (b: Trace, times: number): Blank => ({ id: b.id, name: b.name, kind: b.kind, yUnit: b.yUnit, times, x: b.x, y: b.y, ...(doneOf(b).response && { corrected: true }) });
  /** A voltammogram is subtracted way by way, as it was recorded, since the potentials of both are put right afterwards. */
  const blankFor = (t: Trace, b: Trace, times: number): Blank | undefined => {
    if (!canCharge(b)) return blankOf(b, times);
    const way = sameWay(t, waysIn(host.all(), b).map((w) => ({ ...(w.raw ?? w), down: w.down, cycle: w.cycle })));
    return way ? { ...blankOf(b, times), name: nameOf(b), ...way } : undefined;
  };
  const curveOf = (c: Trace): Curve => ({ id: c.id, name: c.name, xUnit: c.xUnit, x: c.x, y: c.y });

  /** Traces that had one of these taken off, or were corrected with it, get the new version of it. */
  function refresh(list: Trace[]): Trace[] {
    return host.all().filter((t) => {
      const now = (of: { id?: number } | undefined) => of && list.find((q) => q.id === of.id && q !== t);
      const { blank, response, inner } = t.prep ?? {};
      const [b, r, i] = [now(blank), now(response), now(inner)];
      if ((!b || canCharge(b)) && !r && !i) return false;
      setPrep(t, { ...t.prep, ...(b && !canCharge(b) && { blank: blankOf(b, blank!.times) }), ...(r && { response: { ...response!, ...curveOf(r) } }), ...(i && { inner: { ...inner!, ...curveOf(i) } }) });
      return true;
    });
  }

  /** What all targets have in common, or undefined. */
  function common<T>(of: (t: Trace) => T, among = targets()): T | undefined {
    const [first, ...rest] = among.map(of);
    return rest.every((v) => JSON.stringify(v) === JSON.stringify(first)) ? first : undefined;
  }


  const rangeIn = (t: Trace, key: "level" | "keep" | "under") => (key !== "under" ? t.prep?.[key] : t.prep?.under?.way === "scatter" ? t.prep.under.range : undefined);

  function pair(label: string, key: "level" | "keep" | "under", hint: [string, string]): HTMLElement {
    const now = common((t) => rangeIn(t, key), key === "under" ? targets().filter(canScatter) : undefined);
    const mixed = !now && targets().some((t) => rangeIn(t, key));
    const boxes = [0, 1].map((i) => {
      const b = el("input", { type: "number", step: "any", value: now ? String(now[i]) : "", placeholder: mixed ? "differs" : hint[i] });
      b.setAttribute("aria-label", `${label}, ${i ? "to" : "from"}`);
      b.onchange = () => {
        const [a, c] = boxes.map((q) => (q.value.trim() === "" ? NaN : Number(q.value)));
        if (boxes.every((q) => q.value.trim() === "")) set(() => ({ [key]: undefined }));
        else if (key === "keep" && a !== c && !(Number.isNaN(a) && Number.isNaN(c))) set((t) => keepRange(t, a, c));
        else if (Number.isFinite(a) && Number.isFinite(c) && a !== c) {
          const range: [number, number] = [Math.min(a, c), Math.max(a, c)];
          set((t) => (key === "under" ? (canScatter(t) ? { under: { way: "scatter", range } } : {}) : { [key]: range }));
        }
      };
      return b;
    });
    const units = UNIT[targets()[0].xUnit];
    return el("div", { className: "range" }, el("span", {}, `${label}${units ? ` (${units})` : ""}`), el("div", {}, boxes[0], "to", boxes[1]));
  }

  /** An end that was left empty is the end of the recording. */
  function keepRange(t: Trace, a: number, c: number): Prep {
    const x = (t.raw ?? t).x;
    const ends = [Number.isNaN(a) ? x[0] : a, Number.isNaN(c) ? x[x.length - 1] : c];
    return { keep: [Math.min(...ends), Math.max(...ends)] };
  }

  /** The detector and the inner filter effect, for light that was sent out. */
  function corrections(now: Trace[]): HTMLElement[] {
    const others = host.all().filter((t) => isPhoton(t.xUnit) && !now.includes(t) && !now.some((q) => q.id === t.prep?.response?.id || q.id === t.prep?.inner?.id));
    /** A menu of traces, with one that has been removed since. */
    const which = (key: "response" | "inner", from: Trace[], label: string, change: (t: Trace | undefined) => void) => {
      const chosen = common((t) => t.prep?.[key]?.id ?? (t.prep?.[key] ? -1 : undefined));
      const gone = now.map((t) => t.prep?.[key]).find((c) => c && !from.some((t) => t.id === c.id));
      const value = key === "inner" && waiting !== undefined ? String(waiting) : chosen === undefined ? "" : gone ? "kept" : String(chosen);
      const menu = [["", chosen === undefined && now.some((t) => t.prep?.[key]) ? "Differs" : "None"], ...(gone ? [["kept", bare(gone.name)]] : []), ...menuOf(from)] as [string, string][];
      return choice(menu, value, label, (v) => v !== "kept" && change(from.find((t) => String(t.id) === v)));
    };
    const out: HTMLElement[] = [];
    const response = common((t) => t.prep?.response?.divide);
    out.push(field("Correct for the detector with", which("response", others, "Correct for the detector with", (r) => {
      if (r) r.visible = false;
      set((t) => (canCorrect(t) ? { response: r && { ...curveOf(r), divide: t.prep?.response?.divide ?? false } } : {}));
    })));
    if (now.some((t) => t.prep?.response)) {
      out.push(field("This curve is", choice([["times", "Correction factors, to multiply by"], ["divide", "The detector\u2019s response, to divide by"]], response ? "divide" : "times", "What the curve for the detector is", (v) => set((t) => (t.prep?.response ? { response: { ...t.prep.response, divide: v === "divide" } } : {})))));
    }

    // a normalised spectrum says nothing of how much light the solution takes away
    const absorptions = others.filter((t) => t.kind === "absorption" && !scaledTitle(t));
    const inner = common((t) => t.prep?.inner && { path: t.prep.inner.path, cell: t.prep.inner.cell, fixed: t.prep.inner.fixed });
    const any = now.some((t) => t.prep?.inner);
    if (absorptions.length || any) {
      out.push(field("Correct the inner filter effect with", which("inner", absorptions, "Correct the inner filter effect with", (a) => {
        waiting = a && now.some((t) => canCorrect(t) && !(t.prep?.inner?.fixed ?? t.fixed)) ? a.id : undefined;
        if (waiting === undefined) set((t) => (canCorrect(t) ? { inner: a && { path: 1, cell: 1, ...t.prep?.inner, ...curveOf(a), fixed: (t.prep?.inner?.fixed ?? t.fixed)! } } : {}));
        else render();
      })));
    }
    if (any || waiting !== undefined) {
      const kinds = new Set(now.filter(canCorrect).map((t) => t.kind));
      const other = kinds.size > 1 ? "The other wavelength" : kinds.has("excitation") ? "Emission at" : "Excitation at";
      const box = (label: string, said: string, value: number | undefined, change: (v: number) => void) => {
        const b = el("input", { type: "number", step: "any", min: "0", value: value === undefined ? "" : String(value), placeholder: any ? "differs" : "" });
        b.setAttribute("aria-label", said);
        b.onchange = () => Number(b.value) > 0 && change(Number(b.value));
        return field(label, b);
      };
      const each = (to: { path?: number; cell?: number; fixed?: number }) => set((t) => (t.prep?.inner ? { inner: { ...t.prep.inner, ...to } } : {}));
      out.push(box(`${other} (nm)`, `${other}, in nm`, inner?.fixed, (fixed) => {
        const a = absorptions.find((t) => t.id === waiting);
        waiting = undefined;
        if (a) set((t) => (canCorrect(t) ? { inner: { path: 1, cell: 1, ...curveOf(a), fixed } } : {}));
        else each({ fixed });
      }));
      if (any) {
        out.push(
          box("Absorbance measured over (cm)", "Path of the light where the absorbance was measured, in cm", inner?.path, (path) => each({ path })),
          box("Fluorescence cell, along the beam (cm)", "Width of the fluorescence cell along the beam, in cm", inner?.cell, (cell) => each({ cell })),
        );
      }
    }
    return out;
  }

  /** The mass of a sample in thermal analysis, and which way its heat flow points. */
  function weighed(now: Trace[]): HTMLElement[] {
    const out: HTMLElement[] = [];
    const heat = now.filter((t) => t.kind === "dsc");
    if (heat.length) {
      const flipped = heat.filter((t) => t.prep?.flip).length;
      const turn = el("input", { type: "checkbox", id: "turn-heat", checked: flipped === heat.length, indeterminate: flipped > 0 && flipped < heat.length, onchange: () => set((t) => (t.kind === "dsc" && canTurn(t) ? { flip: turn.checked || undefined } : {})) });
      out.push(el("label", { className: "check" }, turn, "Invert the heat flow, if melting shows as exothermic"));
    }
    const box = (label: string, said: string, key: "mass" | "whole", hint: string, can: (t: Trace) => boolean) => {
      const value = common((t) => t.prep?.[key]);
      const b = el("input", { type: "number", step: "any", id: key, value: value === undefined ? "" : String(value), placeholder: value === undefined && now.some((t) => t.prep?.[key] !== undefined) ? "differs" : hint });
      b.setAttribute("aria-label", said);
      b.onchange = () => {
        const v = b.value.trim() === "" ? undefined : Number(b.value);
        if (v === undefined || (Number.isFinite(v) && (key === "whole" || v > 0))) set((t) => (can(t) ? { [key]: v } : {}));
      };
      return field(label, b);
    };
    if (now.some(canWeigh)) {
      const file = common((t) => t.recorded?.mass);
      out.push(box("Mass of the sample (mg)", "Mass of the sample in milligrams", "mass", file ? `file: ${file.replace(/ mg$/, "")}` : heat.length ? "for W/g" : "for mg", canWeigh));
    }
    if (now.some(canWhole)) out.push(box(`100% at (${UNIT[now[0].xUnit]})`, "Temperature at which the mass is taken as 100%", "whole", "the start", canWhole));
    return out;
  }

  /** Where the filter against the laser ends, for Raman spectra that were recorded across its edge and not cut yet. */
  const edges = (now: Trace[]): number[] =>
    now.flatMap((t) => {
      const at = t.xUnit === "raman" && canSmooth(t) && !t.prep?.keep ? filterEdge(t.raw ?? t) : null;
      return at === null ? [] : [Math.ceil(at)];
    });

  /** A curve that is subtracted under the bands. */
  function baselines(now: Trace[]): HTMLElement[] {
    const [smooth, scatter] = [now.some((t) => canSmooth(t)), now.some(canScatter)];
    if (!smooth && !scatter) return [];
    // emission can't have its scattered light subtracted. It doesn't differ from absorption where every spectrum that can has it
    const ways = [...new Set(now.flatMap((t) => t.prep?.under?.way ?? []))];
    const way = ways.length === 1 ? common((t) => t.prep?.under?.way, ways[0] === "scatter" ? now.filter(canScatter) : now) : undefined;
    const units = UNIT[now[0].xUnit];
    const span = (t: Trace): [number, number] => {
      const { x } = t.raw ?? t;
      return [x[0], x[x.length - 1]];
    };
    const widest = (t: Trace) => WIDEST[t.xUnit] ?? short((span(t)[1] - span(t)[0]) / 20, 1);
    /** The fifth of the spectrum with the longest wavelengths, where the least is absorbed. */
    const quiet = (t: Trace): [number, number] => {
      const [a, b] = span(t);
      return t.xUnit === "nm" ? quietPart(a, b) : [short(a, 4), short(a + (b - a) / 5, 4)];
    };
    const out: HTMLElement[] = [
      field("Subtract a baseline", choice([["", way === undefined && now.some((t) => t.prep?.under) ? "Differs" : "None"], ...(scatter ? [["scatter", "Scattered light, a power of the wavelength"] as [string, string]] : []), ...(smooth ? [["smooth", "A smooth curve under the bands"] as [string, string]] : [])], way ?? "", "Subtract a baseline", (v) => {
        const from = v === "smooth" ? edges(now) : [];
        set((t): Prep => {
          const under: Under | undefined = v === "smooth" && canSmooth(t) ? { way: "smooth", width: widest(t) } : v === "scatter" && canScatter(t) ? { way: "scatter", range: quiet(t) } : undefined;
          const had = started.get(t.id);
          started.delete(t.id);
          if (had && t.prep?.keep && String(had) === String(t.prep.keep)) return { under, keep: undefined };
          const at = from.length && t.xUnit === "raman" && !t.prep?.keep ? Math.max(...from) : undefined;
          if (at === undefined) return { under };
          started.set(t.id, [at, span(t)[1]]);
          return { under, keep: started.get(t.id) };
        });
        if (from.length) {
          notes.push(`Below ${Math.max(...from)} cm\u207b\u00b9 the spectrum falls away, as at the edge of the filter that keeps out the light of the laser. That part would bend the baseline, so it was left out. You can change this under \u201cKeep only\u201d.`);
          render();
        }
      })),
    ];
    if (way === "smooth") {
      const width = common((t) => (t.prep?.under?.way === "smooth" ? t.prep.under.width : undefined));
      const b = el("input", { type: "number", step: "any", min: "0", value: width === undefined ? "" : String(width), placeholder: "differs" });
      b.setAttribute("aria-label", "Width of the widest band");
      b.onchange = () => Number(b.value) > 0 && set((t) => (canSmooth(t) ? { under: { way: "smooth", width: Number(b.value) } } : {}));
      out.push(field(`Widest band${units ? ` (${units})` : ""}`, b));
    }
    if (way === "scatter") out.push(pair("Where nothing is absorbed", "under", ["start", "end"]));
    return out;
  }

  /** The recorded readings with the curve that is taken off, to see whether it runs where it should. */
  function apart(t: Trace): void {
    const { under } = prepare(t, t.raw ?? t, { ...t.prep, level: undefined, times: undefined, smooth: undefined });
    if (!under) return;
    const before = prepare(t, t.raw ?? t, { ...t.prep, under: undefined, level: undefined, times: undefined, smooth: undefined });
    const { prep: _, raw: __, averaged: ___, ...rest } = twin(t) as Trace;
    // the copies are only for looking at, so the next change isn't meant for them
    target = String(t.id);
    host.add({ ...rest, name: `${t.name}, before`, x: before.x, y: before.y } as Spectrum);
    host.add({ ...rest, name: `${t.name}, baseline`, ...under } as Spectrum);
  }

  function render(): void {
    const list = usable();
    root.hidden = !list.length || list[0].xUnit === "name" || (!canCut(list[0]) && !list.some(canSpread) && !list.some((t) => t.prep));
    if (root.hidden || !root.open) return;
    if (target !== EVERY && !list.some((t) => String(t.id) === target)) target = EVERY;
    const plotted = onFigure(list);
    if (target === EVERY && !plotted.length) target = String(list[0].id);
    const now = targets();
    const many = firstWays(plotted).length;
    const which = choice([...(plotted.length ? [[EVERY, many > 1 ? `Every plotted trace (${now.length === plotted.length || target !== EVERY ? many : now.length})` : "The plotted trace"] as [string, string]] : []), ...menuOf(firstWays(list))], target, "Trace to prepare", (v) => {
      target = v;
      notes = [];
      waiting = undefined;
      charges.reset();
      charged.reset();
      render();
    });

    const light = !canShift(now[0]);
    // a thermobalance gives a mass and a heat flow, and only the second can have a blank
    const lead = now.find(canBlank) ?? now[0];
    const divided = !canShift(lead);
    // a blank with a blank of its own could go round in a circle
    const alike = list.filter((t) => t.kind === lead.kind && t.xUnit === lead.xUnit && !t.prep?.blank && (t.kind !== "dsc" || !t.down === !lead.down) && firstWays(list).includes(t) && !(firstWays(now).length === 1 && now.includes(t)));
    const blanks = alike.filter((t) => blankScale(lead, t) !== undefined && scaledTitle(t) === scaledTitle(lead));
    const chosen = common((t) => t.prep?.blank?.id ?? (t.prep?.blank ? -1 : undefined));
    const gone = now.map((t) => t.prep?.blank).find((b) => b && !blanks.some((t) => t.id === b.id));
    const differs = chosen === undefined && now.some((t) => t.prep?.blank);
    const blank = choice(
      [["", differs ? "Differs" : "None"], ...(gone ? [["kept", bare(gone.name)] as [string, string]] : []), ...menuOf(blanks).map(([id, name], i): [string, string] => [id, `${name}${blankScale(lead, blanks[i]) === 1 ? "" : ` (converted from ${blanks[i].yUnit} to ${lead.yUnit})`}`])],
      chosen === undefined ? "" : gone ? "kept" : String(chosen),
      divided ? "Divide by a blank" : "Subtract a blank",
      (v) => {
        const b = blanks.find((t) => String(t.id) === v);
        if (v === "kept") return;
        // a blank isn't usually wanted on the figure as well
        const ways = b ? waysIn(host.all(), b) : [];
        for (const w of ways) w.visible = false;
        // with absorption and emission plotted together, or two detectors, a blank belongs to only one of them
        set((t) => (b && (ways.includes(t) || t.kind !== b.kind || blankScale(t, b) === undefined) ? {} : { blank: b && blankFor(t, b, t.prep?.blank?.times ?? 1) }));
      },
    );
    const number = (label: string, value: number | undefined, change: (v: number | undefined) => void) => {
      const b = el("input", { type: "number", step: "any", value: value === undefined ? "" : String(value), placeholder: "1" });
      b.setAttribute("aria-label", label);
      b.onchange = () => {
        const v = b.value.trim() === "" ? undefined : Number(b.value);
        if (v === undefined || Number.isFinite(v)) change(v);
      };
      return b;
    };
    const step = now[0].x.length > 1 ? (now[0].x[now[0].x.length - 1] - now[0].x[0]) / (now[0].x.length - 1) : 0;
    const units = UNIT[now[0].xUnit];
    const smooth = choice([["", now.some((t) => t.prep?.smooth) && !common((t) => t.prep?.smooth) ? "Differs" : "None"], ...WINDOWS.map((n): [string, string] => [String(n), `${n} readings${units && step ? `, ${Number(((n - 1) * step).toPrecision(2))} ${units}` : ""}`])], String(common((t) => t.prep?.smooth) ?? ""), "Smoothing (Savitzky\u2013Golay)", (v) => set(() => ({ smooth: Number(v) || undefined })));

    const [lo, hi] = [now[0].x[0], now[0].x[now[0].x.length - 1]].map((v) => String(Number(v.toPrecision(5))));
    const form = el("div", { className: "form" }, field("Trace", which));
    if (now.some(canSpike)) {
      const has = now.filter((t) => t.prep?.spikes).length;
      const spikes = el("input", { type: "checkbox", id: "spikes", checked: has > 0 && has === now.filter(canSpike).length, onchange: () => set((t) => (canSpike(t) ? { spikes: spikes.checked ? SPIKY : undefined } : {})) });
      form.append(el("label", { className: "check" }, spikes, "Remove spikes from cosmic rays"));
    }
    if (now.some(canCorrect)) form.append(...corrections(now));
    // what corrects a trace is one of the others, and there is none while all of them are chosen
    const correct = now.filter(canCorrect);
    if (correct.length && correct.length < now.length) form.append(el("p", { className: "small" }, "To correct emission for the inner filter effect or the detector, choose it next to \u201cTrace\u201d first. Then the others are offered here."));
    const blanked = now.some(canBlank);
    if (blanked) form.append(field(divided ? "Divide by a blank" : lead.kind === "dsc" ? "Subtract an empty pan" : "Subtract a blank", blank));
    const other = alike.filter((t) => !blanks.includes(t)).map(nameOf);
    if (blanked && other.length) form.append(el("p", { className: "small" }, `In another unit, or in none, and so no blank for this: ${listed(other.length > 4 ? [...other.slice(0, 3), `${other.length - 3} more`] : other)}.`));
    if (!divided && now.some((t) => t.prep?.blank)) form.append(field("Blank times", number("Multiply the blank by", common((t) => t.prep?.blank?.times), (v) => set((t) => (t.prep?.blank ? { blank: { ...t.prep.blank, times: v ?? 1 } } : {})))));
    form.append(...charged.build(now, { set, common, field, all: host.all }), ...charges.build(now, { set, common, field, all: host.all }), ...weighed(now), ...baselines(now));
    if (!light) form.append(pair("Set to zero", "level", ["start", "end"]), field("Multiply by", number(now[0].kind === "dsc" ? "Multiply by, for a calibration" : "Multiply by, for a dilution", common((t) => t.prep?.times), (v) => set(() => ({ times: v })))));
    const cuts = now.every(canCut);
    if (cuts) form.append(field("Smoothing (Savitzky\u2013Golay)", smooth), pair("Keep only", "keep", [lo, hi]));

    const back = el("button", { type: "button", className: "quiet", id: "put-back", onclick: () => set(() => ({ charge: undefined, spikes: undefined, response: undefined, inner: undefined, blank: undefined, flip: undefined, resistance: undefined, down: undefined, against: undefined, area: undefined, mass: undefined, whole: undefined, under: undefined, level: undefined, times: undefined, smooth: undefined, keep: undefined })) }, "Put back the recorded readings");
    back.disabled = !now.some((t) => t.prep);
    const mean = el("button", { type: "button", id: "average", onclick: () => mix(plotted) }, `Average the ${plotted.length} plotted traces`);
    const see = el("button", { type: "button", id: "see-baseline", onclick: () => apart(now[0]) }, "Plot what was subtracted");
    const copy = el("button", { type: "button", id: "copy-trace", onclick: () => host.add(...twins(now)) }, "Copy this trace");
    inside.replaceChildren(
      el("p", { className: "small" }, "These steps are taken before anything is plotted or measured, in the order they stand here, and are written into the methods text. The recorded readings are kept, so you can change or undo any of them."),
      form,
      ...(cuts ? [] : [el("p", { className: "small" }, "The readings of an impedance spectrum are left as they are. \u201cFit a circuit\u201d under Measure can leave some of them out.")]),
      ...(waiting === undefined ? [] : [el("p", { className: "warn" }, "The file doesn\u2019t say at which wavelength this was excited. Type it in, and the correction is made.")]),
      ...[...charged.notes(), ...notes].map((n) => el("p", { className: "warn" }, n)),
      el("div", { className: "row" }, ...(cuts && plotted.length > 1 && !plotted.some((t) => t.loop) ? [mean] : []), ...(firstWays(now).length === 1 ? [copy] : []), ...(now.length === 1 && now[0].prep?.under ? [see] : []), back),
    );
  }

  function mix(list: Trace[]): void {
    const mean = unlike(list) ? "Only traces in the same unit can be averaged." : new Set(list.map((t) => !!t.down)).size > 1 ? "A heating run and a cooling run can\u2019t be averaged." : average(list);
    if (typeof mean === "string") {
      notes = [mean];
      return render();
    }
    // a spectrum has too many readings to show a bar at each
    const { errors, ...p } = mean;
    const barred = p.x.length <= SINGLE && list.every((t) => host.dotted(t));
    const first = list[0];
    const recorded = agreed(list.map((t) => t.recorded)) ?? {};
    // the times of the readings don\u2019t outlast this, but how fast the sample was heated has to
    const rates = isThermal(first.kind) ? new Set(list.map((t) => rateText(rateOfRamp(t) ?? NaN))) : new Set<string>();
    if (rates.size === 1 && ![...rates][0].includes("NaN")) [recorded.scan] = rates;
    for (const t of list) t.visible = false;
    notes = [];
    // the mean reaches only as far as all of them do
    const [from, to] = [Math.min(...list.map((t) => t.x[0])), Math.max(...list.map((t) => t.x[t.x.length - 1]))];
    const step = (p.x[p.x.length - 1] - p.x[0]) / (p.x.length - 1);
    const short = p.x[0] - from > 1.5 * step || to - p.x[p.x.length - 1] > 1.5 * step;
    const unit = bareUnit(first.xUnit) && ` ${bareUnit(first.xUnit)}`;
    const warnings = short ? [`This mean covers only ${figure(p.x[0])} to ${figure(p.x[p.x.length - 1])}${unit}, where all ${list.length} traces have readings. Together they go from ${figure(from)} to ${figure(to)}${unit}.`] : [];
    // between the readings of a spectrum little can happen, but points are measurements of their own
    if (barred && list.some((t) => !inStep(t, first))) warnings.push(`These traces don\u2019t all have readings at the same places. The mean stands at those of ${first.name}. Where another trace has none, its value was read off the straight line between the two beside it.`);
    host.add({ name: `Mean of ${list.length}`, source: "Average", kind: first.kind, ...p, ...(barred && { errors, given: "sd" }), xUnit: first.xUnit, yUnit: unitNow(first), xTitle: first.xTitle, yTitle: first.yTitle, ...(first.down !== undefined && { down: first.down }), ...(first.exo && { exo: first.exo }), ...(Object.keys(recorded).length && { recorded }), warnings, averaged: list.map(asMember) } as Spectrum);
  }

  /** A second copy, to compare a trace before and after. */
  const twin = (t: Trace): Spectrum => {
    const { id: _, slot: __, color: ___, visible: ____, ...rest } = t;
    return { ...rest, name: `${t.name} (copy)`, ...(t.prep && { prep: { ...t.prep } }) } as Spectrum;
  };

  /** A curve that runs back is copied with all of its ways. */
  const twins = (list: Trace[]): Spectrum[] =>
    list.map((t) => (t.loop === undefined ? twin(t) : { ...twin(t), name: `${curveName(t.name)} (copy)${t.name.slice(curveName(t.name).length)}`, loop: `${t.loop} (copy)` }));

  /**
   * Prepare traces like another one. What belongs to one sample alone isn't carried over: its mass, the resistance of its
   * cell, and the light that it absorbs itself. The charge of a sample is found from the same line in its own spectra.
   */
  function like(from: Trace, which: Trace[]): void {
    const { mass: _, resistance: __, inner: ___, blank, charge, ...rest } = from.prep ?? {};
    const b = blank && host.all().find((t) => t.id === blank.id);
    for (const t of which) {
      const { mass, resistance, inner } = t.prep ?? {};
      const off = blank && (b && canCharge(b) ? blankFor(t, b, blank.times) : blank);
      const line = charge && isPhoto(t) ? lineFor(charge.line, t, host.all(), []) : null;
      setPrep(t, { ...structuredClone(rest), ...(line && { charge: { ...charge!, at: line.at } }), ...(off && off.id !== t.id && blankScale(t, off) !== undefined && { blank: off }), ...(mass !== undefined && { mass }), ...(resistance !== undefined && { resistance }), ...(inner && { inner }) });
    }
  }

  return {
    render,
    like,
    reset(): void {
      charges.reset();
      charged.reset();
      target = EVERY;
      notes = [];
      waiting = undefined;
    },
  };
}

/** What every recording says the same about itself. */
function agreed(all: (Recorded | undefined)[]): Recorded | undefined {
  const [first, ...rest] = all;
  if (!first) return undefined;
  const same = Object.fromEntries(Object.entries(first).filter(([k, v]) => rest.every((r) => r?.[k as keyof Recorded] === v)));
  return Object.keys(same).length ? same : undefined;
}
