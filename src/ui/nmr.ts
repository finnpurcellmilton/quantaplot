import type { FigureLabel, Span } from "../core/figure";
import { impurities, withoutList, type NmrPeak } from "../core/nmrpeaks";
import { amountReport, assigned, countable, doubtsAbout, hasNmr, linesOf, offsetOf, paperText, placeIn, placeText, ppm, rowsOf, signalReport, STANDARDS, suggested, symbolOf, tally, withPart, type AmountInput, type Counted, type Listed, type NmrTrace, type SignalRow } from "../core/nmrsignals";
import type { NamedSignal } from "../core/crosspeaks";
import type { Points } from "../core/process";
import type { Trace } from "../core/trace";
import { copyLine } from "./report";
import { choice, copyable, el, pointing, rich, table } from "./dom";
import { afterLeaving } from "./leaving";
import { taken, type Parts, type ToolPanel } from "./panel";

export interface NmrTools {
  signals: ToolPanel;
  lines: ToolPanel;
  amount: ToolPanel;
  labels(plotted: { trace: Trace; points: Points }[]): FigureLabel[];
  spans(plotted: { trace: Trace; points: Points }[]): Span[];
  /** What is on the figure besides the spectra, for the caption. */
  marked(): { areas: boolean; shifts: boolean };
  /** The signals of a spectrum with what they were assigned to, if that was typed for any of them. */
  names(t: Trace): NamedSignal[];
}

const minus = (s: string) => s.replace(/-(?=\d)/g, "\u2212");

/** Text for a paper, in which the J of coupling constants is slanted as journals want it. */
export function slanted(text: string): DocumentFragment {
  const out = document.createDocumentFragment();
  text.split(/\bJ(?= = )/).forEach((part, i) => {
    if (i) out.append(el("i", {}, "J"));
    out.append(rich(part));
  });
  return out;
}

/** The tools for NMR spectra. They share one state, as they are about the same signals. */
export function nmrTools(p: Parts): NmrTools {
  const { host, form, answer, field, number, pick, options, say, show, again } = p;
  const start = () => ({
    trace: undefined as number | undefined,
    /** Signals that the user changed. For other spectra, the program lists what it finds. */
    lists: [] as { id: number; items: Listed[] }[],
    counted: [] as ({ id: number } & Counted)[],
    /** Where the signal that the working is for begins. */
    at: undefined as number | undefined,
    /** The areas are on the figure once this tool was opened. */
    used: false,
    on: "areas" as "areas" | "curves" | "none",
    /** The same for nuclei whose areas say nothing, such as carbon. */
    over: "shifts" as "shifts" | "none",
    drag: "zoom" as "zoom" | "mark",
    least: "5",
    /** Peaks with their shift on the figure, before the spectrum was moved. */
    named: [] as { id: number; at: number }[],
    amount: { sample: undefined as number | undefined, n: "", standard: undefined as number | undefined, name: "", nStandard: "", concentration: "", dots: "", mgSample: "", gSample: "", mgStandard: "", gStandard: "", purity: "100" },
  });
  let set = start();
  /** The table of weak signals stays open while they are gone through. */
  let weakOpen = false;

  const spectra = () => host.traces().filter(hasNmr);
  const current = () => pick(set.trace, spectra()) as Trace & NmrTrace;
  const countedOf = (t: Trace): Counted | undefined => set.counted.find((c) => c.id === t.id);
  /** The structure on the figure is of the only proton spectrum there. */
  const compoundOf = (t: Trace & NmrTrace) => (t.nmr.nucleus === "1H" && spectra().filter((q) => q.nmr!.nucleus === "1H").length === 1 ? host.compound() : undefined);
  const listOf = (t: Trace & NmrTrace): Listed[] => set.lists.find((l) => l.id === t.id)?.items ?? suggested(t, countedOf(t), compoundOf(t));
  const rows = (t: Trace & NmrTrace): SignalRow[] => rowsOf(t, listOf(t), countedOf(t), compoundOf(t));
  function keepList(t: Trace, items: Listed[]): void {
    const there = new Set(spectra().map((q) => q.id));
    set.lists = [...set.lists.filter((l) => l.id !== t.id && there.has(l.id)), { id: t.id, items }];
  }

  const later = (work: () => void) => afterLeaving(answer, work);

  const traceField = () =>
    field("Spectrum", choice(options(spectra()), String(current().id), "Spectrum", (v) => {
      Object.assign(set, { trace: Number(v), at: undefined });
      again();
    }));

  /** Says that a known peak isn't where it belongs, with a button that puts it there. */
  function placeHint(t: Trace & NmrTrace): void {
    if (t.nmr.how.by) return;
    const m = placeIn(t);
    const said = m && placeText(t, m);
    if (!m || !said || said.right) return;
    const b = el("button", { type: "button", id: "set-reference", onclick: () => host.placed(t, m.by, m.name, m.should) }, `Move it to ${m.should.toFixed(2)}`);
    answer.append(el("p", { className: "hint-row" }, el("span", {}, rich(said.text)), " ", b));
  }

  /* ---------- signals ---------- */

  function signalsForm(): void {
    if (!spectra().length) return;
    const t = current();
    form.append(
      traceField(),
      countable(t.nmr.nucleus)
        ? field("On the figure", choice([["areas", "Areas under the signals"], ["curves", "Areas, and lines that rise with them"], ["none", "Nothing"]], set.on, "What to show on the figure", (v) => {
            set.on = v as typeof set.on;
            host.redraw();
          }))
        : field("On the figure", choice([["shifts", "Shifts over the signals"], ["none", "Nothing"]], set.over, "What to show on the figure", (v) => {
            set.over = v as typeof set.over;
            host.redraw();
          })),
      field("Dragging on the plot", choice([["zoom", "Zooms"], ["mark", "Marks a signal"]], set.drag, "What dragging does", (v) => {
        set.drag = v as typeof set.drag;
        host.redraw();
      })),
    );
    if (set.lists.some((l) => l.id === t.id)) {
      form.append(el("button", { type: "button", className: "quiet", id: "find-signals", onclick: () => {
        set.lists = set.lists.filter((l) => l.id !== t.id);
        set.counted = set.counted.filter((c) => c.id !== t.id);
        again();
      } }, "Find the signals again"));
    }
  }

  function change(t: Trace & NmrTrace, row: SignalRow, to: Partial<Listed>): void {
    const items = listOf(t).map((s) => (s.from === row.item.from && s.to === row.item.to ? { ...s, ...to } : s));
    keepList(t, items);
  }

  function signalsResult(): void {
    if (!spectra().length) return say("This needs an NMR spectrum.");
    const t = current();
    set.used = true;
    placeHint(t);
    const all = rows(t);
    if (!all.length) return say("No signal stands out clearly from the noise. Choose \u201cMarks a signal\u201d and drag across one on the plot.");
    const { nucleus } = t.nmr;
    const H = nucleus === "1H";
    const [counts, couples] = [countable(nucleus), nucleus !== "13C"];
    const picked = all.find((r) => r.item.from === set.at) ?? all.filter((r) => !r.item.skip).reduce<SignalRow | undefined>((a, b) => (a && a.at > b.at ? a : b), undefined) ?? all[0];
    /** The weak ones that aren't counted would make the table long, so they have one of their own. */
    const idle = all.filter((r) => r.weak && r.item.skip && !r.known);
    const line = (r: SignalRow) => {
      const where = `${minus(r.at.toFixed(H ? 3 : 2))}`;
      const key = r.item.from.toFixed(5);
      const box = <K extends keyof HTMLElementTagNameMap>(e: HTMLElementTagNameMap[K], name: string, label: string) => {
        e.dataset.key = `${name} ${key}`;
        e.setAttribute("aria-label", label);
        return e;
      };
      const radio = box<"input">(el("input", { type: "radio", name: "band", checked: r === picked }), "pick", `Show the working for ${where} ppm`);
      radio.onchange = () => {
        set.at = r.item.from;
        later(p.refresh);
      };
      const kind = box<"input">(el("input", { type: "text", value: r.kind, className: "short", spellcheck: false, autocomplete: "off" }), "kind", `Pattern of the signal at ${where} ppm`);
      kind.onchange = () => {
        change(t, r, { kind: kind.value.trim() || undefined });
        later(again);
      };
      const n = box<"input">(el("input", { type: "number", min: "0", step: "any", value: r.n.toFixed(2), className: "short" }), "n", `Number of ${symbolOf(nucleus)} of the signal at ${where} ppm`);
      n.onchange = () => {
        const v = Number(n.value);
        if (v > 0 && r.area > 0) set.counted = [...set.counted.filter((c) => c.id !== t.id), { id: t.id, from: r.item.from, to: r.item.to, n: v }];
        later(again);
      };
      const note = box<"input">(el("input", { type: "text", value: r.item.note ?? "", className: "short", autocomplete: "off", placeholder: r.known ? `${r.known.name.replace(/[_^]\{([^{}]*)\}/g, "$1")}${r.item.skip ? "" : "?"}` : "" }), "note", `What the signal at ${where} ppm comes from`);
      note.onchange = () => {
        change(t, r, { note: note.value.trim() || undefined });
        later(again);
      };
      const use = box<"input">(el("input", { type: "checkbox", checked: !r.item.skip }), "use", `Count the signal at ${where} ppm`);
      use.onchange = () => {
        change(t, r, { skip: !use.checked || undefined });
        later(again);
      };
      const remove = box<"button">(el("button", { type: "button", className: "remove" }, "\u00d7"), "remove", `Remove the signal at ${where} ppm`);
      remove.onclick = () => {
        keepList(t, listOf(t).filter((s) => s.from !== r.item.from));
        again();
      };
      const row = pointing(el("tr", { className: r.item.skip ? "off" : "" }, el("td", {}, radio), el("td", {}, where)), "ppm", r.at);
      if (couples) row.append(el("td", {}, kind), el("td", {}, r.m.J.length && !/\bm\b|\bs\b/.test(r.kind) ? r.m.J.map((j) => j.toFixed(1)).join(", ") : "\u2014"));
      if (counts) row.append(el("td", {}, n));
      row.append(el("td", {}, note), el("td", {}, use), el("td", {}, remove));
      return row;
    };
    const head = ["", "ppm", ...(couples ? ["Pattern", "J, Hz"] : []), ...(counts ? [`Number of ${symbolOf(nucleus)}`] : []), "Assigned to", "Count", ""];
    const inTable = (which: SignalRow[], id: string) => table(head, [...which].sort((a, b) => b.at - a.at).map(line), id);
    answer.append(inTable(all.filter((r) => !idle.includes(r)), "nmr-signals"));
    const compound = compoundOf(t);
    if (counts) say(countedOf(t) ? `Areas follow from the signal whose number you typed.` : `The numbers of ${symbolOf(nucleus)} are ${compound ? "the ones that fit the structure on the figure best" : "a guess"}. Type the right one for a signal that you are sure of, and the others follow.`);
    if (compound) say(tally(all, compound));
    const doubts = doubtsAbout(t, all);
    answer.append(...doubts.map((d) => el("p", { className: "warn" }, rich(d))));
    if (idle.length) {
      const count = el("button", { type: "button", id: "count-weak" }, idle.length === 1 ? "Count it" : `Count all ${idle.length}`);
      count.onclick = () => {
        keepList(t, listOf(t).map((s) => (idle.some((r) => r.item.from === s.from) ? { ...s, skip: undefined } : s)));
        again();
      };
      const fold = el("details", { open: weakOpen, id: "weak-signals" }, el("summary", {}, idle.length === 1 ? "The weak signal" : `The ${idle.length} weak signals`), inTable(idle, "nmr-weak"), el("div", { className: "row" }, count));
      fold.ontoggle = () => void (weakOpen = fold.open);
      answer.append(fold);
    }
    // those that aren't counted because they are so small are often the very ones
    const own = all.filter((r) => !r.known && !idle.includes(r));
    const could = impurities(linesOf(t).peaks, nucleus, t.nmr.solvent, offsetOf(t)).filter((i) => own.some((r) => i.at.some((q) => q >= r.from && q <= r.to)));
    const none = withoutList(nucleus, t.nmr.solvent);
    if (none) say(none);
    if (could.length) {
      const details = el("details", {}, el("summary", {}, `Peaks that could come from ${could.length === 1 ? "a common impurity" : "common impurities"}`));
      details.append(el("ul", {}, ...could.map((i) => el("li", {}, rich(`${i.name.replace(/^((?:n|tert)-)?(\w)/, (_, by = "", first) => by + first.toUpperCase())}: ${i.at.map((q) => minus(q.toFixed(H ? 2 : 1))).join(", ")} ppm`)))), el("p", { className: "small" }, "All its known peaks are there, but they can also be from the sample. Untick a signal under \u201cCount\u201d to leave it out."));
      answer.append(details);
    }
    const text = paperText(t, all);
    const copied = el("span", { className: "small" });
    copied.setAttribute("role", "status");
    const words = el("p", { id: "nmr-text" }, slanted(text));
    const copy = el("button", { type: "button", id: "copy-nmr" }, "Copy for a paper");
    copy.onclick = async () => {
      try {
        await copyLine(words, doubts);
        copied.textContent = "Copied. Paste it into Word.";
      } catch (e) {
        copied.textContent = `That didn't work: ${(e as Error).message}`;
      }
    };
    answer.append(el("h3", {}, "For a paper"), words, el("div", { className: "row" }, copy, copied));
    const r = signalReport(t, all, picked, countedOf(t), compoundOf(t));
    if (r) show(`${t.name}, signal at ${ppm(picked.at, nucleus)}`, r, { key: `nmr ${t.id}`, traces: [t], above: doubts });
  }

  /* ---------- peaks ---------- */

  const shareOf = () => Math.min(100, Math.max(0.05, Number(set.least) || 5)) / 100;
  const near = (t: NmrTrace) => (t.nmr.nucleus === "1H" ? 0.0015 : 0.02);
  const isNamed = (t: Trace & NmrTrace, q: NmrPeak) => set.named.some((k) => k.id === t.id && Math.abs(k.at + t.nmr.how.moved - q.at) < near(t));
  const digitsOf = (t: NmrTrace) => (t.nmr.nucleus === "1H" ? 2 : 1);

  function linesForm(): void {
    if (!spectra().length) return;
    form.append(
      traceField(),
      field("Smallest peak (% of the tallest)", number(set.least, "Smallest peak to list, in percent of the tallest", (v) => {
        set.least = v;
        host.redraw();
      })),
    );
  }

  function linesResult(): void {
    if (!spectra().length) return say("This needs an NMR spectrum.");
    const t = current();
    placeHint(t);
    const { nucleus, mhz } = t.nmr;
    const { peaks, noise } = linesOf(t, shareOf());
    if (!peaks.length) return say("No peak stands out clearly from the noise.");
    const tall = Math.max(...peaks.map((q) => q.height));
    const tick = (which: NmrPeak[], on: boolean) => {
      set.named = set.named.filter((k) => k.id !== t.id || !which.some((q) => Math.abs(k.at + t.nmr.how.moved - q.at) < near(t)));
      if (on) set.named.push(...which.map((q) => ({ id: t.id, at: q.at - t.nmr.how.moved })));
      later(again);
    };
    const box = (which: NmrPeak[], label: string, key: string) => {
      const b = el("input", { type: "checkbox", checked: which.every((q) => isNamed(t, q)) });
      b.setAttribute("aria-label", label);
      b.dataset.key = key;
      b.onchange = () => tick(which, b.checked);
      return b;
    };
    const down = [...peaks].reverse();
    const cells = down.map((q) => [minus(q.at.toFixed(nucleus === "1H" ? 3 : 2)), minus((q.at * mhz).toFixed(1)), (q.down ? "\u2212" : "") + ((100 * q.height) / tall).toFixed(1), q.width.toFixed(1), (q.height / noise).toFixed(0)]);
    const head = ["ppm", "Hz", "Height, %", "Width, Hz", "Over the noise"];
    answer.append(
      el("p", { className: "small" }, `${peaks.length} peaks.`),
      table([...head, el("label", { className: "check" }, box(peaks, "Name every peak on the figure", "all"), " On the figure")], down.map((q, i) => pointing(el("tr", {}, ...cells[i].map((c) => el("td", {}, c)), el("td", {}, box([q], `Name ${cells[i][0]} ppm on the figure`, q.at.toFixed(4)))), "ppm", q.at)), "nmr-peaks"),
      copyable(head, cells, "nmr-peaks-copy")[1],
    );
  }

  /* ---------- amounts ---------- */

  function amountForm(): void {
    if (!spectra().length) return;
    const t = current();
    const a = set.amount;
    const symbol = symbolOf(t.nmr.nucleus);
    const all = [...rows(t)].sort((q, r) => r.at - q.at);
    const signal = (key: "sample" | "standard", label: string) => {
      const c = choice([["", "Choose\u2026"], ...all.map((r): [string, string] => [r.item.from.toFixed(5), `${minus(r.at.toFixed(2))} ppm (${r.item.note ?? r.kind})`])], a[key] === undefined ? "" : a[key]!.toFixed(5), label, (v) => {
        a[key] = v ? Number(v) : undefined;
        again();
      });
      return c;
    };
    const known = STANDARDS.find((s) => s.name === a.name);
    const box = (key: Exclude<keyof typeof a, "sample" | "standard" | "name">, label: string, hint = "") => number(a[key], label, (v) => (a[key] = v), hint);
    const which = choice([["", "Another substance"], ...STANDARDS.map((s): [string, string] => [s.name, s.name])], a.name, "Internal standard", (v) => {
      a.name = v;
      const s = STANDARDS.find((q) => q.name === v);
      a.nStandard = s ? String(s.signals[0].n) : "";
      a.gStandard = s ? String(s.mass) : "";
      again();
    });
    form.append(
      traceField(),
      el("fieldset", {}, el("legend", {}, "What you measure"), el("div", { className: "fields" }, field("Signal", signal("sample", "Signal of the sample")), field(`Its number of ${symbol} in a molecule`, box("n", `Number of ${symbol} in a molecule of the sample`)))),
      el("fieldset", {}, el("legend", {}, "Internal standard"), el("div", { className: "fields" }, field("Substance", which), field("Signal", signal("standard", "Signal of the standard")), field(`Its number of ${symbol} in a molecule`, box("nStandard", `Number of ${symbol} in a molecule of the standard`))), ...(known ? [el("p", { className: "small" }, rich(known.signals.map((s) => `${s.n} ${symbol}: ${s.about}`).join("; ")))] : [])),
      el("fieldset", {}, el("legend", {}, "For a concentration"), el("div", { className: "fields" }, field("Standard in the tube (mmol/L)", box("concentration", "Concentration of the standard, in mmol/L")), field("Quantum dots in the tube (\u03bcmol/L)", box("dots", "Concentration of quantum dots, in \u03bcmol/L", "if there are any")))),
      el("fieldset", {}, el("legend", {}, "For a purity"), el("div", { className: "fields" }, field("Sample (mg)", box("mgSample", "Mass of the sample, in mg")), field("Its molar mass (g/mol)", box("gSample", "Molar mass of the sample, in g/mol")), field("Standard (mg)", box("mgStandard", "Mass of the standard, in mg")), field("Its molar mass (g/mol)", box("gStandard", "Molar mass of the standard, in g/mol")), field("Its purity (%)", box("purity", "Purity of the standard, in percent")))),
    );
  }

  function amountResult(): void {
    if (!spectra().length) return say("This needs an NMR spectrum.");
    const t = current();
    const a = set.amount;
    const n = (v: string) => (v.trim() !== "" && Number(v) > 0 ? Number(v) : undefined);
    const report = () => {
      const all = rows(t);
      const find = (at?: number) => all.find((r) => at !== undefined && Math.abs(r.item.from - at) < 1e-4);
      const [s, r] = [find(a.sample), find(a.standard)];
      const missing = [...(s ? [] : ["the signal that you measure"]), ...(n(a.n) ? [] : [`how many ${symbolOf(t.nmr.nucleus)} it stands for`]), ...(r ? [] : ["the signal of the standard"]), ...(n(a.nStandard) ? [] : [`how many ${symbolOf(t.nmr.nucleus)} that one stands for`])];
      if (!s || !r || missing.length) return missing;
      const weights = [a.mgSample, a.gSample, a.mgStandard, a.gStandard, a.purity].map(n);
      const o: AmountInput = {
        sample: { row: s, n: n(a.n)! },
        standard: { row: r, n: n(a.nStandard)!, name: a.name ? a.name.charAt(0).toLowerCase() + a.name.slice(1) : "" },
        rows: all,
        concentration: n(a.concentration),
        dots: n(a.dots),
        ...(weights.every((w) => w !== undefined) && { weighed: { sample: weights[0]!, sampleMass: weights[1]!, standard: weights[2]!, standardMass: weights[3]!, purity: weights[4]! } }),
      };
      return amountReport(t, o);
    };
    const r = report();
    if (Array.isArray(r)) return say(`Add a weighed amount of a substance with a simple spectrum to the tube, and compare its signal with that of your sample. Still needed: ${r.join("; ")}.`);
    show(`${t.name}, quantitative NMR`, r, { key: `amount ${t.id}`, traces: [t] });
  }

  /* ---------- on the figure ---------- */

  /** Spectra whose areas are to be on the figure: the one in the tool, and those whose list was changed. */
  const listed = (t: Trace) => set.used && (t.id === current()?.id || set.lists.some((l) => l.id === t.id));
  const withAreas = (t: Trace & NmrTrace) => set.on !== "none" && countable(t.nmr.nucleus) && listed(t);
  const withShifts = (t: Trace & NmrTrace) => set.over !== "none" && !countable(t.nmr.nucleus) && listed(t);

  function spans(plotted: { trace: Trace; points: Points }[]): Span[] {
    return plotted.flatMap(({ trace: t }, of) => {
      if (!hasNmr(t) || !withAreas(t)) return [];
      return rows(t).filter((r) => !r.item.skip).map((r) => ({ from: r.from, to: r.to, of, text: minus(r.n.toFixed(2)), ...(set.on === "curves" && { curve: true }) }));
    });
  }

  function labels(plotted: { trace: Trace; points: Points }[]): FigureLabel[] {
    return plotted.flatMap(({ trace: t, points }, of): FigureLabel[] => {
      if (!hasNmr(t)) return [];
      // one by one, because a spectrum can have too many readings to hand over at once
      const highest = (y: ArrayLike<number>) => Array.prototype.reduce.call(y, (m, v) => ((v as number) > (m as number) ? v : m), -Infinity) as number;
      const by = highest(points.y) / highest(t.y);
      const top = (from: number, to: number) => {
        let [best, at] = [-Infinity, (from + to) / 2];
        for (let i = 0; i < points.x.length; i++) if (points.x[i] >= from && points.x[i] <= to && points.y[i] > best) [best, at] = [points.y[i], points.x[i]];
        return { x: at, y: best };
      };
      const mine = set.named.filter((k) => k.id === t.id);
      // over a line that points down, the text stands on the baseline beside it
      const step = (down?: true) => (down ? 30 / (t.nmr.mhz || 1) : t.x.length > 1 ? 2.5 * (t.x[1] - t.x[0]) : 0);
      const text = (at: number) => minus(at.toFixed(digitsOf(t)));
      const over = withShifts(t) ? rows(t).filter((r) => !r.item.skip && !r.item.note && !mine.some((k) => k.at + t.nmr.how.moved >= r.from && k.at + t.nmr.how.moved <= r.to)).map((r) => ({ ...top(r.at - step(r.down), r.at + step(r.down)), x: r.at, text: text(r.at), upright: true, of, weight: r.area * by })) : [];
      const shifts = mine.length ? linesOf(t, 0.0005).peaks.filter((q) => isNamed(t, q)).map((q) => ({ ...top(q.at - step(q.down), q.at + step(q.down)), x: q.at, text: text(q.at), upright: true, of, weight: q.height * by })) : [];
      const notes = set.used ? listOf(t).filter((s) => s.note && !s.skip).map((s) => ({ ...top(s.from + t.nmr.how.moved, s.to + t.nmr.how.moved), text: assigned(s.note!), of })) : [];
      return [...shifts, ...over, ...notes].filter((l) => Number.isFinite(l.y));
    });
  }

  const shared = {
    view: () => null,
    dragFits: () => false,
    dragged: () => {},
    reset: () => void (set = start()),
    load(saved: unknown) {
      set = taken(start(), saved);
      const a = (saved as { amount?: unknown } | undefined)?.amount;
      set.amount = taken(start().amount, a);
      const isRow = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
      set.lists = (set.lists as unknown[]).filter(isRow).flatMap((l) => (typeof l.id === "number" && Array.isArray(l.items) ? [{ id: l.id, items: l.items.filter(isRow).flatMap((s): Listed[] => (Number.isFinite(s.from) && Number.isFinite(s.to) && (s.from as number) < (s.to as number) ? [{ from: s.from as number, to: s.to as number, ...(typeof s.kind === "string" && { kind: s.kind }), ...(typeof s.note === "string" && { note: s.note }), ...(s.skip === true && { skip: true }) }] : [])) }] : []));
      set.counted = set.counted.filter((c) => isRow(c) && [c.id, c.from, c.to, c.n].every(Number.isFinite) && c.n > 0);
      set.named = set.named.filter((c) => isRow(c) && Number.isFinite(c.id) && Number.isFinite(c.at));
    },
    swap(next?: unknown) {
      const was = set;
      set = (next as typeof set) ?? start();
      return was;
    },
  };
  const state = (of?: Trace[]) => (of ? { ...set, trace: of[0].id } : set);
  /** The other two only write it out for a measurement that is made again later. */
  const own = (of?: Trace[]) => (of ? state(of) : {});
  const whole = (saved: unknown) => {
    if (typeof saved === "object" && saved !== null && "lists" in saved) shared.load(saved);
  };
  return {
    signals: {
      ...shared,
      state,
      form: signalsForm,
      result: signalsResult,
      dragFits: () => set.drag === "mark" && spectra().length > 0,
      dragged([from, to]) {
        const t = current();
        const by = t.nmr.how.moved;
        keepList(t, withPart(listOf(t), from - by, to - by));
        set.at = from - by;
        again();
      },
    },
    // one state, which the first tool saves for all three
    lines: { ...shared, state: own, load: whole, reset: () => {}, swap: () => undefined, form: linesForm, result: linesResult },
    amount: { ...shared, state: own, load: whole, reset: () => {}, swap: () => undefined, form: amountForm, result: amountResult },
    labels,
    spans,
    names: (t) => (hasNmr(t) && set.lists.some((l) => l.id === t.id && l.items.some((s) => s.note?.trim())) ? rows(t).map((r) => ({ from: r.from, to: r.to, text: r.item.skip ? "" : r.item.note?.trim() ?? "" })) : []),
    marked: () => {
      const shownNow = spectra().filter((t) => t.visible);
      return { areas: shownNow.some(withAreas), shifts: shownNow.some(withShifts) || set.named.some((k) => shownNow.some((t) => t.id === k.id)) };
    },
  };
}
