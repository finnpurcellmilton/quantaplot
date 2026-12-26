import { atomsOf, atomsReport, atPercent, factorsIn, noAtoms, type Atom, type AtomLine, type Ways } from "../core/atoms";
import { symbolsIn } from "../core/elements";
import type { FigureLabel, Series } from "../core/figure";
import { list as words, yLabel } from "../core/labels";
import { coreIn, CORES, nameOf, type Core } from "../core/levels";
import { DISTINCT } from "../core/palette";
import { coreOf, isCounted, isSurvey, sampleOf } from "../core/photo";
import { valueAt } from "../core/process";
import { GROUND_NAME, type Ground } from "../core/shirley";
import { stretchOf } from "../core/stated";
import { DEEPER, linesIn, suggestInSurvey, surveyPeaks } from "../core/surveyed";
import type { Trace } from "../core/trace";
import { plain } from "../core/ink";
import { figure } from "../core/working";
import { baseName } from "../readers/columns";
import { choice, copyable, el, rich, table } from "./dom";
import { taken, type Parts, type ToolPanel, type View } from "./panel";

/** What was changed by hand for one line of one trace. */
interface Own {
  id: number;
  /** "C 1s". */
  name: string;
  range?: [number, number];
  ground?: string;
  off?: boolean;
}

const GROUNDS: [Ground, string][] = [["shirley", "Shirley"], ["tougaard", "Tougaard"], ["line", "A straight line"]];

/** How many atoms of each element a sample shows. */
export function atomsTool(p: Parts): ToolPanel {
  const { host, form, answer, field, say, show, again } = p;
  const start = () => ({
    /** A trace of the sample that is on screen. */
    trace: undefined as number | undefined,
    from: "" as string,
    /** The line on the plot. */
    line: "",
    deeper: String(DEEPER),
    factors: "",
    drag: "range" as "range" | "zoom",
    /** Elements that were typed for a survey. */
    elements: [] as { id: number; text: string }[],
    own: [] as Own[],
  });
  let set = start();
  const guessed = new WeakMap<Float64Array, string[]>();

  const counted = () => host.traces().filter(isCounted);
  /** One trace of each sample, those with something on the figure first. */
  function samples(): Trace[] {
    const all = new Map<string, Trace>();
    for (const t of counted()) if (!all.has(sampleOf(t))) all.set(sampleOf(t), t);
    const seen = new Set(counted().filter((t) => t.visible).map(sampleOf));
    return [...all].sort(([a], [b]) => Number(seen.has(b)) - Number(seen.has(a))).map(([, t]) => t);
  }
  const current = (): Trace => {
    const all = samples();
    const t = counted().find((q) => q.id === set.trace);
    return all.find((q) => t && sampleOf(q) === sampleOf(t)) ?? all[0];
  };
  const nameOfSample = (t: Trace): string => [t.photo?.sample, t.photo?.at].filter(Boolean).join(", ") || baseName(t.source);

  const narrow = (t: Trace): { trace: Trace; core: Core }[] =>
    counted().filter((q) => sampleOf(q) === sampleOf(t) && !isSurvey(q)).flatMap((q) => {
      const core = coreOf(q);
      return core ? [{ trace: q, core }] : [];
    });
  const surveyOf = (t: Trace): Trace | undefined => counted().find((q) => sampleOf(q) === sampleOf(t) && isSurvey(q));
  /** Two narrow regions make a composition, and otherwise a survey does. */
  const fromSurvey = (t: Trace): boolean => {
    const [some, survey] = [new Set(narrow(t).map((q) => q.core.element)).size, surveyOf(t)];
    if (!survey) return false;
    return set.from === "survey" || !some || (set.from !== "regions" && some < 2);
  };

  function suggested(t: Trace): string[] {
    let had = guessed.get(t.y);
    if (!had) guessed.set(t.y, (had = suggestInSurvey(t, surveyPeaks(t)).map((e) => e.element)));
    return had;
  }
  /** The surveys of one sample at many depths or times. They are searched for the same elements, so that each has a value at every one. */
  const levelsOf = (t: Trace): Trace[] => (t.photo?.sample && t.photo.at ? counted().filter((q) => q.source === t.source && q.photo?.sample === t.photo!.sample && q.photo?.at && isSurvey(q)) : [t]);
  function typed(t: Trace): string {
    const own = set.elements.find((e) => e.id === t.id);
    if (own) return own.text;
    const levels = levelsOf(t);
    const said = set.elements.findLast((e) => levels.some((q) => q.id === e.id));
    if (said) return said.text;
    const once = seenOnce(t).map((q) => q.element);
    return [...new Set(levels.flatMap(suggested))].filter((e) => !once.includes(e)).join(", ");
  }
  /** Elements that one survey out of many shows and the others don't, which is more likely a mistake. The first and the last can: carbon lies on top, and what is underneath comes last. */
  function seenOnce(t: Trace): { element: string; at: Trace }[] {
    const levels = levelsOf(t);
    if (levels.length < 4) return [];
    const each = levels.map(suggested);
    return each.slice(1, -1).flatMap((some, i) => some.filter((e) => each.filter((q) => q.includes(e)).length === 1).map((element) => ({ element, at: levels[i + 1] })));
  }
  /** The lines of a survey to use, one for each element, or the ones that were named. */
  function named(t: Trace): { cores: Core[]; unknown: string[] } {
    const cores: Core[] = [];
    const unknown: string[] = [];
    for (const word of typed(t).split(/[,;\n]+/).map((w) => w.trim()).filter(Boolean)) {
      const line = coreIn(word);
      if (line) cores.push(line);
      else {
        const found = symbolsIn(word);
        unknown.push(...found.unknown);
        for (const e of found.known) {
          const best = linesIn(e, t).find((l) => !l.auger);
          const core = best && CORES.get(e)?.find((c) => c.shell === best.name);
          if (core) cores.push(core);
          else unknown.push(e);
        }
      }
    }
    return { cores: cores.filter((c, i) => cores.findIndex((q) => nameOf(q) === nameOf(c)) === i), unknown };
  }

  const ownOf = (t: Trace, core: Core): Own | undefined => set.own.find((o) => o.id === t.id && o.name === nameOf(core));
  const change = (l: AtomLine, more: Partial<Own>) => {
    const [t, name] = [l.trace as Trace, nameOf(l.core)];
    set.own = [...set.own.filter((o) => o.id !== t.id || o.name !== name), { ...(ownOf(t, l.core) ?? { id: t.id, name }), ...more }];
    again();
  };
  /** All lines of the sample, and whether each one counts. */
  function linesOf(t: Trace): { line: AtomLine; used: boolean }[] {
    const survey = fromSurvey(t) ? surveyOf(t)! : null;
    const all = survey ? named(survey).cores.map((core) => ({ trace: survey, core })) : narrow(t);
    const had = new Set<string>();
    return all.map(({ trace, core }) => {
      const own = ownOf(trace, core);
      // one line of each element is enough, and the first is the one that was chosen for it
      const used = own?.off === undefined ? !had.has(core.element) : !own.off;
      if (used) had.add(core.element);
      return { line: { trace, core, range: own?.range ?? stretchOf(trace, core, survey ? [core.at - 4, core.at + 7] : undefined), ground: (own?.ground ?? "shirley") as Ground }, used };
    });
  }
  const ways = (): Ways => {
    const { own } = factorsIn(set.factors, coreIn);
    return { deeper: Number(set.deeper) > 0 && Number(set.deeper) <= 2 ? Number(set.deeper) : DEEPER, ...(own.size && { own }) };
  };
  const solve = (t: Trace): { all: ReturnType<typeof linesOf>; atoms: Atom[]; why: string | null } => {
    const all = linesOf(t);
    const used = all.filter((q) => q.used).map((q) => q.line);
    const why = noAtoms(used, ways());
    return { all, atoms: why ? [] : atomsOf(used, ways()), why };
  };
  /** A sample can have the same region twice. */
  const keyOf = (l: AtomLine) => `${nameOf(l.core)} ${(l.trace as Trace).id}`;
  const lineNamed = (l: AtomLine, all: { line: AtomLine }[]) => (all.filter((q) => nameOf(q.line.core) === nameOf(l.core)).length > 1 ? l.trace.name : nameOf(l.core));
  const chosen = (all: { line: AtomLine; used: boolean }[]) => all.find((q) => keyOf(q.line) === set.line) ?? all.find((q) => q.used) ?? all[0];

  function build(): void {
    if (!counted().length) return;
    const t = current();
    const all = linesOf(t);
    const one = chosen(all)?.line;
    const survey = surveyOf(t);
    form.append(
      field("Sample", choice(samples().map((q): [string, string] => [String(q.id), plain(nameOfSample(q))]), String(t.id), "Sample", (v) => {
        set.trace = Number(v);
        host.whole();
        again();
      })),
    );
    if (survey && narrow(t).length) {
      form.append(field("Areas from", choice([["regions", "The narrow regions"], ["survey", "The survey"]], fromSurvey(t) ? "survey" : "regions", "Areas from", (v) => {
        set.from = v;
        host.whole();
        again();
      })));
    }
    if (survey && fromSurvey(t)) {
      const box = el("input", { type: "text", value: typed(survey), id: "atom-elements", autocomplete: "off", spellcheck: false });
      box.onchange = () => {
        set.elements = [...set.elements.filter((e) => e.id !== survey.id), ...(box.value.trim() ? [{ id: survey.id, text: box.value }] : [])];
        again();
      };
      form.append(field("Elements, or lines such as Mg 2p", box));
    }
    if (one) {
      const end = (i: 0 | 1, label: string) => {
        const box = el("input", { type: "number", step: "any", value: String(one.range[i]) });
        box.setAttribute("aria-label", label);
        box.onchange = () => {
          const now: [number, number] = [...one.range];
          now[i] = Number(box.value);
          if (now[1] > now[0]) change(one, { range: now });
          else again();
        };
        return box;
      };
      form.append(
        field("Line on the plot", choice(all.map((q): [string, string] => [keyOf(q.line), lineNamed(q.line, all)]), keyOf(one), "Line on the plot", (v) => {
          set.line = v;
          host.whole();
          again();
        })),
        field(`Background under ${nameOf(one.core)}`, choice(GROUNDS, one.ground, "Background", (v) => change(one, { ground: v }))),
        field("Area from (eV)", end(0, "Area from")),
        field("to (eV)", end(1, "Area to")),
      );
      if (ownOf(one.trace as Trace, one.core)?.range) form.append(el("button", { type: "button", className: "quiet", onclick: () => change(one, { range: undefined }) }, "Suggest a range"));
    }
    form.append(
      field("Dragging on the plot", choice([["range", "Sets the range of this line"], ["zoom", "Zooms"]], set.drag, "What dragging does", (v) => {
        set.drag = v as typeof set.drag;
        host.redraw();
      })),
    );
    const factors = el("input", { type: "text", value: set.factors, placeholder: "such as C 1s 0.296, O 1s 0.711", id: "atom-factors", autocomplete: "off", spellcheck: false });
    factors.onchange = () => {
      set.factors = factors.value;
      again();
    };
    const deeper = el("input", { type: "number", step: "0.05", min: "0", max: "2", value: set.deeper });
    deeper.setAttribute("aria-label", "Power of the kinetic energy for the escape depth");
    deeper.onchange = () => {
      set.deeper = deeper.value;
      again();
    };
    const more = el("details", { open: set.factors !== "" || Number(set.deeper) !== DEEPER }, el("summary", {}, "Factors"));
    more.append(
      el("p", { className: "small" }, "The areas are divided by cross sections, the transmission of the analyser if the file holds it, and the escape depth. If your instrument comes with sensitivity factors that cover all of this, type them here, and they are used instead."),
      el("div", { className: "form" }, field("Factors of your instrument", factors), field("Escape depth goes as this power of the kinetic energy", deeper)),
    );
    form.append(el("div", { className: "wide" }, more));
  }

  function result(): void {
    if (!counted().length) return say("This needs photoelectron spectra.");
    const t = current();
    const { all, atoms, why } = solve(t);
    const { unread } = factorsIn(set.factors, coreIn);
    if (unread.length) answer.append(el("p", { className: "warn" }, `${unread.join(", ")}: not read. Write a line and its factor, such as C 1s 0.296.`));
    const survey = fromSurvey(t) ? surveyOf(t) : undefined;
    const unknown = survey ? named(survey).unknown : [];
    if (unknown.length) answer.append(el("p", { className: "warn" }, `${unknown.join(", ")}: no element or line that this survey can show.`));
    const once = survey && !set.elements.some((e) => levelsOf(survey).some((q) => q.id === e.id)) ? seenOnce(survey) : [];
    if (once.length) answer.append(el("p", { className: "warn", id: "atoms-once" }, `${once.map((q) => `${q.element} (${plain(nameOfSample(q.at))})`).join(", ")}: found in one survey of this series and in no other, so left out. Add ${once.length === 1 ? "it" : "them"} to the elements above if you expect ${once.length === 1 ? "it" : "them"}.`));
    if (!all.length) return say(survey ? "Type the elements whose lines the survey shows." : "No region of this sample has the name of a line, such as \u201cC 1s\u201d. Rename the traces, or use a survey.");
    const on = chosen(all).line;
    const rows = all.map(({ line, used }) => {
      const name = lineNamed(line, all);
      const a = atoms.find((q) => q.line === line);
      const radio = el("input", { type: "radio", name: "atom", checked: line === on });
      radio.setAttribute("aria-label", `Show ${name} on the plot`);
      radio.onchange = () => {
        set.line = keyOf(line);
        host.whole();
        again();
        answer.querySelector<HTMLInputElement>("#atoms input[type=radio]:checked")?.focus();
      };
      const box = el("input", { type: "checkbox", checked: used });
      box.setAttribute("aria-label", `Count ${name}`);
      box.dataset.line = name;
      box.onchange = () => {
        change(line, { off: !box.checked });
        answer.querySelector<HTMLInputElement>(`#atoms [data-line="${name}"]`)?.focus();
      };
      const cells = a ? [figure(a.area, 4), figure(a.factor, 3), atPercent(a, true)] : ["\u2014", "\u2014", "\u2014"];
      return el("tr", {}, el("td", {}, radio), el("td", {}, name), el("td", {}, `${line.range[0].toFixed(1)}\u2013${line.range[1].toFixed(1)}`), ...cells.map((c) => el("td", {}, rich(c))), el("td", {}, box));
    });
    answer.append(table(["Plot", "Line", "Range, eV", "Area", "Divided by", "Atoms, %", "Count"], rows, "atoms"));
    if (why) return say(why);
    if (!atoms.length) return say("Tick at least one line.");
    say("The errors come from the counting of electrons alone. The factors add 10 to 20% of each value, so compare samples that were measured alike.");
    const behind = [...new Set(atoms.map((a) => a.line.trace as Trace))];
    const report = () => {
      const now = solve(t).atoms;
      return now.length ? atomsReport(nameOfSample(t), now, ways()) : null;
    };
    const r = report();
    if (r) show(`${nameOfSample(t)}, composition`, r, { key: `atoms ${t.id}`, traces: behind, again: report });
    if (!p.strict) others(t);
  }

  /** The composition of every sample, as a table to copy. */
  function others(t: Trace): void {
    const all = samples().slice(0, 60);
    if (all.length < 2) return;
    const each = all.map((q) => ({ q, atoms: q === t ? solve(t).atoms : solve(q).atoms }));
    const elements = [...new Set(each.flatMap(({ atoms }) => atoms.map((a) => a.line.core.element)))];
    if (!elements.length) return;
    const rows = each.map(({ q, atoms }) => [nameOfSample(q), ...elements.map((e) => {
      const a = atoms.find((v) => v.line.core.element === e);
      return a ? atPercent(a) : "\u2014";
    })]);
    answer.append(el("h3", {}, "All samples, at.%"), ...copyable(["Sample", ...elements], rows, "all-atoms"));
  }

  function view(): View | null {
    if (!counted().length) return null;
    const t = current();
    const { all, atoms } = solve(t);
    if (!all.length) return null;
    const on = chosen(all).line;
    const trace = on.trace as Trace;
    const survey = isSurvey(trace);
    const shown = survey ? atoms : atoms.filter((a) => a.line === on);
    const series: Series[] = [];
    const labels: FigureLabel[] = [];
    atoms.forEach((a, i) => {
      if (!shown.includes(a)) return;
      const color = DISTINCT[i % DISTINCT.length];
      const { x, y, ground } = a.under;
      series.push({ label: `${nameOf(a.line.core)}, ${atPercent(a)}%`, color, dash: "", x, y, over: ground, shade: true, unnamed: true });
      series.push({ label: `Background under ${nameOf(a.line.core)}`, color, dash: "4 2", x, y: ground, unnamed: true });
      labels.push({ x: a.top, y: valueAt({ x, y }, a.top), text: `${nameOf(a.line.core)} ${atPercent(a)}%`, weight: a.area, upright: survey });
    });
    series.push({ label: trace.name, color: "#191919", dash: "", x: trace.x, y: trace.y });
    const margin = 0.12 * (on.range[1] - on.range[0]);
    const ground = words([...new Set(shown.map((a) => GROUND_NAME[a.line.ground]))]);
    const what = `X-ray photoelectron spectrum of ${t.recorded?.simulated ? "simulated " : ""}${nameOfSample(t)}`;
    return {
      yLabel: yLabel(["xps"], "none", false, [trace.yUnit]),
      series,
      labels,
      range: on.range,
      view: survey ? [trace.x[0], trace.x[trace.x.length - 1]] : [Math.max(trace.x[0], on.range[0] - margin), Math.min(trace.x[trace.x.length - 1], on.range[1] + margin)],
      ownUnit: true,
      high: !survey,
      hint: set.drag === "range" ? `Drag across ${nameOf(on.core)} to set its range. Double-click to see everything.` : undefined,
      from: [...new Set(atoms.map((a) => a.line.trace as Trace))],
      caption: survey ? `Survey ${what}, with the areas (tinted) that atomic percentages were worked out from.` : `${nameOf(on.core)} region of the ${what}, with its area (tinted) above a ${ground || "background"} (dashed).`,
    };
  }

  return {
    form: build,
    result,
    view,
    dragFits: () => set.drag === "range",
    dragged(range) {
      const one = chosen(linesOf(current()));
      if (one) change(one.line, { range: [Number(range[0].toFixed(2)), Number(range[1].toFixed(2))] });
    },
    reset() {
      set = start();
    },
    state: (of) => ({ ...structuredClone(set), ...(of && { trace: of[0].id }) }),
    load(saved) {
      set = taken(start(), saved);
      if (!["", "regions", "survey"].includes(set.from)) set.from = "";
      if (set.drag !== "zoom") set.drag = "range";
      const objects = (v: unknown[]) => v.filter((q): q is Record<string, unknown> => typeof q === "object" && q !== null);
      set.elements = objects(set.elements).flatMap((e) => (typeof e.id === "number" && typeof e.text === "string" ? [{ id: e.id, text: e.text }] : []));
      set.own = objects(set.own).flatMap((o): Own[] => {
        if (typeof o.id !== "number" || typeof o.name !== "string") return [];
        const range = Array.isArray(o.range) && o.range.length === 2 && o.range.every(Number.isFinite) && o.range[1] > o.range[0] ? (o.range as [number, number]) : undefined;
        return [{ id: o.id, name: o.name, ...(range && { range }), ...(GROUNDS.some(([g]) => g === o.ground) && { ground: o.ground as string }), ...(typeof o.off === "boolean" && { off: o.off }) }];
      });
    },
    swap(next) {
      const was = set;
      set = (next as typeof set | undefined) ?? start();
      return was;
    },
  };
}
