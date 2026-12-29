import type { FigureLabel, Reference, Series } from "../core/figure";
import { crystalReport, patternReport, sizeText, xrdPeakReport, assign, beneath, type Beneath, type Chosen, type SizeInput } from "../core/diffracted";
import { planeText, type Crystal } from "../core/lattice";
import { list } from "../core/labels";
import { DISTINCT } from "../core/palette";
import { calculated, farthest, linesOf, radiationOf } from "../core/powder";
import { fitPattern, type PatternFit, type PatternInput } from "../core/powderfit";
import { elementsIn, madeOf, matches, type Match } from "../core/powdermatch";
import { valueAt, type Points } from "../core/process";
import type { Trace } from "../core/trace";
import type { XUnit } from "../core/types";
import { convertX, toQ, toTwoTheta } from "../core/units";
import { asAngles, xrdPeaks, type XrdPeak } from "../core/xrdpeaks";
import { crystalNamed, crystals, ownCrystals } from "./book";
import { choice, el, pointing, rich, table } from "./dom";
import { ends } from "./ends";
import { nothingNear, taken, type Parts, type ToolPanel, type View } from "./panel";

const plain = (s: string) => s.replace(/[_^]\{([^{}]*)\}/g, "$1");
const sig = (v: number, digits: number) => String(Number(v.toPrecision(digits)));

export interface DiffractionTools {
  peaks: ToolPanel;
  crystals: ToolPanel;
  pattern: ToolPanel;
  /** Rows of lines for the crystals that were chosen, for a figure with this unit and wavelength. */
  references(unit: XUnit, wavelength: number): Reference[];
  labels(plotted: { trace: Trace; points: Points }[], unit: XUnit, wavelength: number): FigureLabel[];
  /** The crystals whose lines are on the figure. */
  chosen(): Crystal[];
  /** Tick these crystals for the pattern in the tools, as somebody who opens them wants to see them. */
  choose(names: string[]): void;
}

/** The tools for powder X-ray diffraction. They share one state, as they are about the same pattern. */
export function diffractionTools(p: Parts): DiffractionTools {
  const { host, form, answer, field, check, number, pick, options, say, show, again } = p;
  const start = () => ({
    trace: undefined as number | undefined,
    K: "0.9",
    /** What the diffractometer adds to every width, in degrees. Empty for the usual value. */
    instrument: "",
    least: "2",
    /** The peak that the working is for, in degrees. */
    at: undefined as number | undefined,
    /** Peaks with their angle on the figure. */
    named: [] as { id: number; at: number }[],
    /** What each pattern was found to be. */
    chosen: [] as { id: number; name: string }[],
    elements: "",
    names: "lines" as "lines" | "planes" | "none",
    size: "5",
    range: undefined as [number, number] | undefined,
    terms: "6",
    height: false,
    strain: false,
    loose: false,
    parts: true,
    drag: "fit" as "fit" | "zoom",
  });
  let set = start();

  const patterns = () => host.traces().filter((t) => t.kind === "xrd");
  const current = () => pick(set.trace, patterns());
  const sizes = (): SizeInput => ({ K: Number(set.K) > 0 ? Number(set.K) : 0.9, instrument: set.instrument.trim() !== "" && Number(set.instrument) >= 0 ? Math.min(Number(set.instrument), 2) : 0.1, known: set.instrument.trim() !== "" });
  const chosen = (t: Trace): Crystal[] => set.chosen.filter((c) => c.id === t.id).flatMap((c) => crystalNamed(c.name) ?? []);
  /** Those of several patterns, each once. */
  const together = (list: Trace[]): Crystal[] => [...new Set(list.flatMap(chosen))];
  const onFigure = () => patterns().filter((t) => t.visible);
  /** A crystal has the same colour in every plot, and it isn't that of a pattern, also of one that isn't ticked. */
  function colorOf(c: Crystal): string {
    const used = new Set(patterns().map((t) => host.look(t).color));
    const free = DISTINCT.filter((color) => !used.has(color));
    const own = free.length ? free : DISTINCT;
    return own[together(patterns()).indexOf(c) % own.length];
  }
  const endOf = (t: Trace) => {
    const { x } = asAngles(t);
    return [x[0], x[x.length - 1]] as [number, number];
  };

  const traceField = () =>
    field("Pattern", choice(options(patterns()), String(current().id), "Pattern", (v) => {
      Object.assign(set, { trace: Number(v), at: undefined, range: undefined });
      again();
    }));
  const sizeFields = () => [
    field("Shape factor K", number(set.K, "Shape factor K, or Scherrer constant", (v) => (set.K = v))),
    field("Instrumental broadening (\u00b0)", number(set.instrument, "Instrumental broadening: the width of a line from the diffractometer alone, in degrees", (v) => (set.instrument = v), "0.1")),
  ];

  /* ---------- peaks and sizes ---------- */

  const listed = (t: Trace, fit = xrdPeaks(t)): XrdPeak[] => fit.peaks.filter((q) => q.share * 100 >= (Number(set.least) || 0));
  const isNamed = (t: Trace, at: number) => set.named.some((q) => q.id === t.id && Math.abs(q.at - at) < 0.1);

  function peaksForm(): void {
    if (!patterns().length) return;
    form.append(
      traceField(),
      field("Smallest peak (% of the strongest)", number(set.least, "Smallest peak to list, in percent of the strongest", (v) => {
        set.least = v;
        host.redraw();
      })),
      ...sizeFields(),
    );
  }

  const looked = new WeakMap<Float64Array, { key: string; near: Match[] }>();
  /** Which lines lie under a peak of this pattern, for the crystals that were ticked or else for the one that comes nearest. */
  function underneath(t: Trace): (q: XrdPeak) => Beneath | undefined {
    const [pattern, fit, ticked] = [asAngles(t), xrdPeaks(t), chosen(t)];
    // lines run together where they are wide
    if (!ticked.length && !fit.peaks.some((q) => q.width > 1.5)) return () => undefined;
    const some = ticked.length ? ticked : crystals().filter((c) => madeOf(c, elementsIn(set.elements)));
    const key = [pattern.radiation.first, pattern.radiation.second, ...some.map((c) => c.name)].join("|");
    let had = looked.get(t.y);
    if (had?.key !== key) {
      const near = matches(pattern, pattern.radiation, some, fit, { rough: true });
      looked.set(t.y, (had = { key, near: ticked.length ? near : near.slice(0, 1).filter((m) => m.alike > 0.7) }));
    }
    const { near } = had;
    return (q) => {
      const each = near.map((match) => beneath(q, fit.peaks, { crystal: match.crystal, match }, pattern.radiation));
      return each.find((b) => b.hump) ?? each.find((b) => b.planes.length) ?? each[0];
    };
  }

  function peaksResult(): void {
    if (!patterns().length) return say("This needs a diffraction pattern.");
    const t = current();
    const peaks = listed(t);
    if (!peaks.length) return say("No peak stands out clearly from the background of this pattern.");
    const { radiation } = asAngles(t);
    const under = underneath(t);
    const largest = (some: XrdPeak[]) => some.reduce((a, b) => (b.area > a.area ? b : a));
    // the largest, unless several lines run together there or it isn't one of the crystal
    const single = peaks.filter((q) => under(q)?.planes.length === 1);
    const top = largest(peaks), lines = under(top);
    const main = lines && (lines.hump || !lines.planes.length) && single.length ? largest(single) : top;
    // from sample to sample a line moves by more than it does in one pattern
    const reach = p.strict ? 0.5 : 0.1;
    const near = peaks.filter((q) => set.at !== undefined && Math.abs(q.at - set.at) < reach).sort((a, b) => Math.abs(a.at - set.at!) - Math.abs(b.at - set.at!))[0];
    if (p.strict && set.at !== undefined && !near) return say(nothingNear("peak", set.at, peaks.map((q) => q.at), (v) => `${v.toFixed(1)}\u00b0`));
    const mine = near ?? main;
    const o = sizes();
    const tick = (which: XrdPeak[], on: boolean, focus: string) => {
      set.named = set.named.filter((q) => q.id !== t.id || !which.some((b) => Math.abs(b.at - q.at) < 0.1));
      if (on) set.named.push(...which.map((b) => ({ id: t.id, at: b.at })));
      again();
      answer.querySelector<HTMLInputElement>(`[data-peak="${focus}"]`)?.focus();
    };
    const box = (which: XrdPeak[], label: string, key: string) => {
      const b = el("input", { type: "checkbox", checked: which.every((q) => isNamed(t, q.at)) });
      b.setAttribute("aria-label", label);
      b.dataset.peak = key;
      b.onchange = () => tick(which, b.checked, key);
      return b;
    };
    const rows = peaks.map((q) => {
      const where = `${q.at.toFixed(2)}\u00b0`;
      const radio = el("input", { type: "radio", name: "band", checked: q === mine });
      radio.setAttribute("aria-label", `Show the working for ${where}`);
      radio.onchange = () => {
        set.at = q.at;
        p.refresh();
        answer.querySelector<HTMLInputElement>("input[type=radio]:checked")?.focus();
      };
      const cells = [q.at.toFixed(2), sig(q.d, 4), q.width.toFixed(q.width < 1 ? 3 : 2), sig(100 * q.share, 2), sizeText(q, radiation, o, under(q)?.hump)];
      return pointing(el("tr", {}, el("td", {}, radio), ...cells.map((c) => el("td", {}, c)), el("td", {}, box([q], `Name ${where} on the figure`, q.at.toFixed(2)))), "2theta", q.at);
    });
    answer.append(table(["", "2\u03b8, \u00b0", "d, \u00c5", "FWHM, \u00b0", "Area, %", "Size, nm", el("label", { className: "check" }, box(peaks, "Name every peak on the figure", "all"), " On the figure")], rows, "xrd-peaks"));
    show(`${t.name}, peak at ${mine.at.toFixed(1)}\u00b0`, xrdPeakReport(t.name, mine, xrdPeaks(t).peaks, radiation, o, underneath(t)(mine)), { key: `xrd ${t.id} ${mine.at.toFixed(1)}`, traces: [t] });
  }

  /* ---------- which crystal ---------- */

  const found = new WeakMap<Float64Array, Map<string, Match[]>>();
  function matching(t: Trace, known: Crystal[]): Match[] {
    const pattern = asAngles(t);
    const elements = elementsIn(set.elements);
    const key = [pattern.radiation.first, pattern.radiation.second, elements, known.map((c) => c.name), chosen(t).map((c) => c.name), ownCrystals().map((c) => c.name)].join("|");
    const had = found.get(t.y) ?? new Map<string, Match[]>();
    found.set(t.y, had);
    let list = had.get(key);
    if (!list) {
      // those that were chosen are always compared
      list = matches(pattern, pattern.radiation, crystals().filter((c) => madeOf(c, elements) || known.includes(c) || chosen(t).includes(c)), xrdPeaks(t), { known });
      had.set(key, list);
    }
    return list;
  }

  function choose(t: Trace, name: string, on: boolean): void {
    const there = new Set(patterns().map((q) => q.id));
    set.chosen = set.chosen.filter((c) => there.has(c.id) && !(c.id === t.id && c.name === name));
    if (on) set.chosen.push({ id: t.id, name });
    if (on && set.names === "none") set.names = "lines";
  }

  function crystalsForm(): void {
    if (!patterns().length) return;
    const elements = el("input", { type: "text", value: set.elements, placeholder: "any", id: "only-elements", autocomplete: "off", spellcheck: false });
    elements.onchange = () => {
      set.elements = elements.value;
      p.refresh();
    };
    form.append(
      traceField(),
      field("Elements in the sample, such as Cd Se O", elements),
      field("On the figure", choice([["lines", "Lines of the crystals under the plot"], ["planes", "Lines, and planes over the peaks"], ["none", "Nothing"]], set.names, "What to show on the figure", (v) => {
        set.names = v as typeof set.names;
        host.redraw();
      })),
    );
  }

  const cellText = (m: Match) => (Math.abs(m.scale - 1) < 0.0005 ? "" : `, cell ${sig(100 * Math.abs(m.scale - 1), 2)}% ${m.scale > 1 ? "larger" : "smaller"}`);

  const crystalRow = (t: Trace, note = (_: Match) => "") => (m: Match): HTMLElement => {
    const { name, source } = m.crystal;
    const box = el("input", { type: "checkbox", checked: chosen(t).includes(m.crystal) });
    box.dataset.crystal = name;
    box.onchange = () => {
      choose(t, name, box.checked);
      again();
      answer.querySelector<HTMLInputElement>(`[data-crystal="${CSS.escape(name)}"]`)?.focus();
    };
    const row = el("li", {}, el("label", { className: "check" }, box, el("span", {}, rich(name), el("span", { className: "small" }, ` ${(100 * m.alike).toFixed(0)}% alike${cellText(m)}${note(m)}`))));
    row.title = source;
    return row;
  };

  function crystalsResult(): void {
    if (!patterns().length) return say("This needs a diffraction pattern.");
    const t = current();
    const all = matching(t, []);
    if (!all.length) return say(elementsIn(set.elements).length ? "None of the known crystals is made of only these elements. Open a CIF file to add one." : "This pattern is too short to compare.");
    const ticked = chosen(t);
    const top = all.filter((m, i) => i < 6 || ticked.includes(m.crystal));
    // what the ticked ones leave over; a crystal that is in the first list already is marked there
    const more = ticked.length ? matching(t, ticked).filter((m) => m.alike > 0.4).slice(0, 4) : [];
    const others = more.filter((m) => !top.some((k) => k.crystal === m.crystal));
    const block = el("div", { className: "fits" }, el("p", { className: "small" }, `Of ${all.length} crystals, these come nearest to the pattern and need the smallest change of their cell. Several often do, so tick the one that your sample can be.`), el("ul", {}, ...top.map(crystalRow(t, (m) => (more.some((k) => k.crystal === m.crystal) ? "; fits what is left over" : "")))));
    if (ticked.length) {
      if (others.length) block.append(el("p", { className: "small" }, "What the ticked ones leave over could be from these as well:"), el("ul", {}, ...others.map(crystalRow(t))));
      else if (!more.length) block.append(el("p", { className: "small" }, "What the ticked ones leave over fits none of the others clearly."));
    } else {
      const same = together(patterns());
      if (same.length) block.append(el("button", { type: "button", className: "quiet", id: "same-crystals", onclick: () => (same.forEach((c) => choose(t, c.name, true)), again()) }, `Tick ${plain(list(same.map((c) => c.name)))}, as for the other patterns`));
    }
    const other = choice([["", "Choose\u2026"], ...crystals().filter((c) => c.atoms?.length && !ticked.includes(c)).map((c): [string, string] => [c.name, plain(c.name)])], "", "Another crystal", (v) => {
      if (v) choose(t, v, true);
      again();
    });
    other.id = "another-crystal";
    block.append(el("div", { className: "fields" }, field("Another crystal", other)), el("p", { className: "small" }, "To compare with one that isn\u2019t here, open its CIF file, for example from the Crystallography Open Database."));
    answer.append(block);
    if (!ticked.length) return;

    const nm = el("input", { type: "number", min: "1", max: "500", step: "any", value: set.size });
    nm.setAttribute("aria-label", "Crystallite size in nm");
    nm.oninput = () => (set.size = nm.value);
    const add = el("button", { type: "button", id: "add-calculated" }, "Add");
    add.onclick = () => {
      const size = Math.min(500, Math.max(1, Number(set.size) || 5));
      const [a, b] = endOf(t);
      host.add(ticked.map((c) => ({ ...calculated(c, asAngles(t).radiation, size, [Math.max(3, Math.floor(a)), Math.min(150, Math.ceil(b))]), source: "Quantaplot" })));
    };
    answer.append(el("div", { className: "row" }, el("label", { className: "inline" }, "Add the calculated pattern of crystals ", nm, " nm across"), add));

    const report = () => {
      const now = matching(t, []);
      const mine = ticked.map((crystal): Chosen => ({ crystal, match: now.find((m) => m.crystal === crystal) }));
      return crystalReport(t.name, mine, xrdPeaks(t).peaks.filter((q) => q.share > 0.01), now.filter((m) => !ticked.includes(m.crystal)), asAngles(t).radiation, endOf(t));
    };
    const r = report();
    const rows = assign(xrdPeaks(t).peaks, ticked.map((crystal) => ({ crystal, match: all.find((m) => m.crystal === crystal) })), asAngles(t).radiation, endOf(t)[1]);
    if (rows.length) {
      const details = el("details", {}, el("summary", {}, `All ${rows.length} peaks and the planes behind them`));
      details.append(table(["2\u03b8, \u00b0", "d, \u00c5", "Area, %", "Planes"], rows.map(({ peak, by }) => el("tr", {}, ...[peak.at.toFixed(2), sig(peak.d, 4), sig(100 * peak.share, 2)].map((c) => el("td", {}, c)), el("td", {}, rich(by.map((b) => `${b.hkl}${ticked.length > 1 ? ` ${b.crystal}` : ""}`).join(", ") || "\u2014")))), "xrd-planes"));
      answer.append(details);
    }
    show(t.name, r, { key: `crystals ${t.id}`, traces: [t] });
  }

  /* ---------- the whole pattern ---------- */

  /** From a little before the first line of the chosen crystals, as the rise towards the beam is hard to fit, to where lines lie too close together. */
  function rangeOf(t: Trace, which: Crystal[]): [number, number] {
    const [a, b] = endOf(t);
    if (set.range && set.range[1] > a && set.range[0] < b) return [Math.max(a, set.range[0]), Math.min(b, set.range[1])];
    const { radiation } = asAngles(t);
    const to = Math.min(b, farthest(radiation));
    const first = Math.min(...which.flatMap((c) => linesOf(c, radiation, to).filter((l) => l.height > 0.03).slice(0, 1).map((l) => toTwoTheta(l.q, radiation.first))));
    const strong = xrdPeaks(t).peaks.filter((q) => q.share > 0.2).map((q) => q.width).sort((x, y) => x - y);
    const from = Math.max(a, first - 3 - 1.5 * (strong[strong.length >> 1] ?? 0));
    return [from < to - 5 ? from : a, to];
  }

  const input = (t: Trace, which: Crystal[]): PatternInput => ({ crystals: which, range: rangeOf(t, which), terms: Math.min(12, Math.max(0, Math.round(Number(set.terms)) || 0)), instrument: sizes().instrument, height: set.height, strain: set.strain, loose: set.loose && which.length === 1 });

  /** The last few fits of a pattern, so that going back and forth doesn't fit again. */
  const fitted = new WeakMap<Float64Array, Map<string, PatternFit | null>>();
  function fitOf(t: Trace, o: PatternInput): PatternFit | null {
    const pattern = asAngles(t);
    const key = JSON.stringify([pattern.radiation, { ...o, crystals: o.crystals.map((c) => c.name) }]);
    const had = fitted.get(t.y) ?? new Map<string, PatternFit | null>();
    if (!had.has(key)) {
      if (had.size > 3) had.delete(had.keys().next().value!);
      fitted.set(t.y, had.set(key, fitPattern(pattern, pattern.radiation, o)));
    }
    return had.get(key)!;
  }

  function patternForm(): void {
    if (!patterns().length || !chosen(current()).length) return;
    const t = current();
    const range = rangeOf(t, chosen(t));
    const [from, to] = ends(["Fit from, in degrees", "Fit to, in degrees"], range, (v) => v.toFixed(1), (now) => {
      set.range = now;
      again();
    }, { step: "0.5" });
    const toggle = (key: "height" | "strain" | "loose" | "parts") => (on: boolean) => {
      set[key] = on;
      again();
    };
    const terms = el("input", { type: "number", min: "0", max: "12", step: "1", value: set.terms });
    terms.setAttribute("aria-label", "Terms of the background");
    const redo = (box: HTMLInputElement, key: "terms" | "K" | "instrument") => {
      box.oninput = null;
      box.onchange = () => {
        set[key] = box.value;
        again();
      };
      return box;
    };
    form.append(
      traceField(),
      field("Fit from (\u00b0)", from),
      field("to (\u00b0)", to),
      field("Terms of the background", redo(terms, "terms")),
      field("Shape factor K", redo(number(set.K, "Shape factor K, or Scherrer constant", () => {}), "K")),
      field("Instrumental broadening (\u00b0)", redo(number(set.instrument, "Instrumental broadening: the width of a line from the diffractometer alone, in degrees", () => {}, "0.1"), "instrument")),
      field("Dragging on the figure", choice([["fit", "Sets the range to fit"], ["zoom", "Zooms"]], set.drag, "What dragging does", (v) => {
        set.drag = v as typeof set.drag;
        host.redraw();
      })),
      check("Sample displacement (too high or too low)", set.height, toggle("height")),
      check("Microstrain (spacings differ within the crystals)", set.strain, toggle("strain")),
      ...(chosen(t).length === 1 ? [check("Preferred orientation (every line with an intensity of its own)", set.loose, toggle("loose"))] : [check("Show the part of each crystal", set.parts, toggle("parts"))]),
    );
    if (set.range) form.append(el("button", { type: "button", className: "quiet", onclick: () => ((set.range = undefined), again()) }, "Suggest a range"));
  }

  function patternResult(): void {
    if (!patterns().length) return say("This needs a diffraction pattern.");
    if (!chosen(current()).length) return say("First choose what the sample is made of, under \u201cIdentify phases\u201d. The fit then finds the cell, the crystallite size and how much there is of each.");
    const t = current();
    const o = input(t, chosen(t));
    const fit = fitOf(t, o);
    if (!fit) return say(o.loose ? "This crystal has too many lines to give each an intensity of its own. Untick \u201cPreferred orientation\u201d, or fit a shorter range." : "There are too few readings to fit in this range.");
    show(`${t.name}, fit of the whole pattern`, patternReport(t.name, fit, o, sizes(), o.height ? null : fitOf(t, { ...o, height: true })), { key: `pattern ${t.id}`, traces: [t] });
  }

  function patternView(): View | null {
    if (!patterns().length || !chosen(current()).length) return null;
    const t = current();
    const o = input(t, chosen(t));
    const fit = fitOf(t, o);
    const whole = asAngles(t);
    const series: Series[] = [{ label: t.name, ...host.look(t), x: whole.x, y: whole.y }];
    if (fit) {
      if (fit.phases.length > 1 && set.parts) fit.phases.forEach((f) => series.push({ label: f.crystal.name, color: colorOf(f.crystal), dash: "", unnamed: true, x: fit.x, y: f.part.map((v, i) => v + fit.under[i]) }));
      series.push({ label: "Fit", color: "#191919", dash: "", x: fit.x, y: fit.total }, { label: "Background", color: "#6b7280", dash: "3 2", x: fit.x, y: fit.under });
    }
    const top = fit?.phases.map((f) => f.lines.reduce((m, l) => Math.max(m, l.strength), 1e-30)) ?? [];
    const range = o.range!;
    return {
      series,
      yLabel: "Intensity (a.u.)",
      range,
      view: [Math.max(whole.x[0], range[0] - 1), Math.min(whole.x[whole.x.length - 1], range[1] + 1)],
      ownUnit: true,
      residuals: fit ? { x: fit.x, y: fit.residuals } : undefined,
      references: fit?.phases.map((f, k) => ({ name: f.crystal.name, color: colorOf(f.crystal), lines: f.lines.map((l) => ({ x: l.at, height: l.strength / top[k], text: l.hkl })) })),
      from: [t],
      caption: `X-ray diffraction pattern of [sample]${fit ? ` with a ${o.loose ? "Pawley" : "Rietveld"} fit (black) and its background (dashed). Bars mark the reflections of ${list(fit.phases.map((f) => f.crystal.name))}. The difference curve below is in units of its standard deviation` : ""}.`,
      hint: set.drag === "fit" ? "Drag across the part to fit. Double-click to see the whole pattern." : undefined,
    };
  }

  /* ---------- on the figure ---------- */

  const still = { view: () => null, dragFits: () => false, dragged: () => {}, reset: () => {} };
  /** The three tools save one state between them. A measurement on its own needs all of it. */
  const stateOf = (of?: Trace[]) => ({ ...structuredClone(set), ...(of && { trace: of[0].id }) });
  function load(saved: unknown): void {
    set = taken(start(), saved);
    set.named = (set.named as unknown[]).filter((q): q is { id: number; at: number } => typeof q === "object" && q !== null && typeof (q as { id?: unknown }).id === "number" && typeof (q as { at?: unknown }).at === "number");
    set.chosen = (set.chosen as unknown[]).filter((c): c is { id: number; name: string } => typeof c === "object" && c !== null && typeof (c as { id?: unknown }).id === "number" && typeof (c as { name?: unknown }).name === "string");
  }
  const beside = {
    state: (of?: Trace[]) => (of ? stateOf(of) : {}),
    load: (saved: unknown) => {
      if (typeof saved === "object" && saved !== null && Object.keys(saved).length) load(saved);
    },
    swap: () => undefined,
  };

  return {
    peaks: {
      form: peaksForm,
      result: peaksResult,
      ...still,
      ...beside,
      state(of?: Trace[]) {
        const all = of ? listed(of[0]) : [];
        const one = all.find((q) => set.at !== undefined && Math.abs(q.at - set.at) < 0.1) ?? (all.length ? all.reduce((a, b) => (b.area > a.area ? b : a)) : undefined);
        return of ? { ...stateOf(of), ...(one && { at: one.at }) } : {};
      },
    },
    crystals: {
      form: crystalsForm,
      result: crystalsResult,
      ...still,
      reset: () => (set = start()),
      state: stateOf,
      load,
      swap(next) {
        const was = set;
        set = (next as typeof set | undefined) ?? start();
        return was;
      },
    },
    pattern: {
      form: patternForm,
      result: patternResult,
      ...still,
      ...beside,
      view: patternView,
      dragFits: () => set.drag === "fit" && patterns().length > 0 && chosen(current()).length > 0,
      dragged(range) {
        set.range = range;
        again();
      },
    },
    references(unit, wavelength) {
      if (set.names === "none") return [];
      return together(onFigure()).map((c) => ({
        name: c.name,
        color: colorOf(c),
        lines: linesOf(c, { ...(radiationOf(patterns()[0] ?? {})), first: wavelength, guessed: undefined }, 175).map((l) => ({ x: convertX(l.q, "q", unit, wavelength), height: l.height, text: planeText(l.hkl) })),
      }));
    },
    labels(plotted, unit, wavelength) {
      const out: FigureLabel[] = plotted.flatMap(({ trace: t, points }, of) => {
        if (!set.named.some((q) => q.id === t.id)) return [];
        const own = asAngles(t).radiation.first;
        return listed(t).filter((q) => isNamed(t, q.at)).flatMap((q): FigureLabel[] => {
          const x = convertX(toQ(q.at, own), "q", unit, wavelength);
          const y = valueAt(points, x);
          return Number.isFinite(y) ? [{ x, y, text: unit === "q" ? x.toFixed(2) : `${x.toFixed(1)}\u00b0`, upright: true, of, weight: q.area }] : [];
        });
      });
      if (set.names !== "planes") return out;
      // the planes of a crystal go on the first pattern that has it
      const done = new Set<Crystal>();
      return [...out, ...plotted.flatMap(({ trace: t, points }, of) => {
        const fresh = chosen(t).filter((c) => !done.has(c));
        if (!fresh.length) return [];
        const { radiation } = asAngles(t);
        const fits = matching(t, []);
        return fresh.flatMap((c) => linesOf(c, radiation, endOf(t)[1], fits.find((m) => m.crystal === c)?.scale ?? 1).filter((l) => l.height > 0.04).flatMap((l): FigureLabel[] => {
          done.add(c);
          const x = convertX(l.q, "q", unit, wavelength);
          const y = valueAt(points, x);
          return Number.isFinite(y) ? [{ x, y, text: planeText(l.hkl), upright: true, of, weight: l.height }] : [];
        }));
      })];
    },
    chosen: () => (set.names === "none" ? [] : together(onFigure())),
    choose(names) {
      if (patterns().length) for (const n of names) choose(current(), n, true);
    },
  };
}
