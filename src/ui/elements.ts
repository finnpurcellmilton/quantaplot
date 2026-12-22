import type { FigureLabel } from "../core/figure";
import type { Points } from "../core/process";
import { valueAt } from "../core/process";
import type { Trace } from "../core/trace";
import { elementsReport, explain, symbolsIn, type Explained } from "../core/elements";
import { suggestElements, xrayPeaks, type Guess, type XrayPeak } from "../core/xrays";
import { choice, el, table } from "./dom";
import { taken, type Parts, type ToolPanel } from "./panel";

const markup = (name: string) => name.replace("\u2082", "_{2}");

/** Which elements an EDX spectrum shows, and their names on the figure. */
export function elementsTool(p: Parts): ToolPanel & { labels(plotted: { trace: Trace; points: Points }[]): FigureLabel[] } {
  const { host, form, answer, field, pick, options, say, show, again } = p;
  const start = () => ({
    trace: undefined as number | undefined,
    /** The elements that were chosen for each spectrum, as text such as "Cd Se". */
    chosen: [] as { id: number; text: string }[],
    names: "line" as "line" | "element" | "none",
  });
  let set = start();
  const known = new WeakMap<Float64Array, { peaks: XrayPeak[]; guesses: Guess[] }>();

  function seen(t: Trace): { peaks: XrayPeak[]; guesses: Guess[] } {
    let had = known.get(t.y);
    if (!had) {
      const peaks = xrayPeaks(t.x, t.y);
      known.set(t.y, (had = { peaks, guesses: suggestElements(peaks, t.x[t.x.length - 1]) }));
    }
    return had;
  }
  const chosenOf = (t: Trace): string[] => symbolsIn(set.chosen.find((c) => c.id === t.id)?.text ?? "").known;
  const choose = (t: Trace, elements: string[]) => {
    set.chosen = [...set.chosen.filter((c) => c.id !== t.id), ...(elements.length ? [{ id: t.id, text: elements.join(" ") }] : [])];
  };
  const spectra = () => host.traces().filter((t) => t.kind === "edx");
  const current = () => pick(set.trace, spectra());
  const explained = (t: Trace, elements = chosenOf(t)): Explained => explain(seen(t).peaks, elements, t.x[t.x.length - 1]);

  function build(): void {
    if (!spectra().length) return;
    const t = current();
    const other = el("input", { type: "text", placeholder: "such as Te, Zn", id: "add-element", autocomplete: "off", spellcheck: false });
    const add = () => {
      const { known: more, unknown } = symbolsIn(other.value);
      if (!more.length && !unknown.length) return;
      choose(t, [...new Set([...chosenOf(t), ...more])]);
      again();
      if (unknown.length) answer.prepend(el("p", { className: "warn" }, `${unknown.join(", ")}: not the symbol of an element from Be to U.`));
      form.querySelector<HTMLInputElement>("#add-element")?.focus();
    };
    other.onchange = add;
    form.append(
      field("Spectrum", choice(options(spectra()), String(t.id), "Spectrum", (v) => {
        set.trace = Number(v);
        again();
      })),
      field("Add an element", other),
      field("On the figure", choice([["line", "Element and line, Cd L\u03b1"], ["element", "Element only, Cd"], ["none", "No names"]], set.names, "Names on the figure", (v) => {
        set.names = v as typeof set.names;
        host.redraw();
      })),
    );
  }

  function result(): void {
    if (!spectra().length) return say("This needs an EDX spectrum.");
    const t = current();
    const { peaks, guesses } = seen(t);
    if (!peaks.length) return say("No peak stands out clearly from the background of this spectrum.");
    const to = t.x[t.x.length - 1];
    const chosen = chosenOf(t);
    const list = [...new Set([...guesses.map((g) => g.element), ...chosen])];
    const all = explain(peaks, list, to);
    const rows = all.elements.map(({ element, found, absent }) => {
      const box = el("input", { type: "checkbox", checked: chosen.includes(element) });
      box.setAttribute("aria-label", element);
      box.dataset.element = element;
      box.onchange = () => {
        choose(t, box.checked ? [...chosen, element] : chosen.filter((e) => e !== element));
        again();
        answer.querySelector<HTMLInputElement>(`[data-element="${element}"]`)?.focus();
      };
      const seenAs = found.map((f) => `${f.line.name} ${f.line.at.toFixed(2)}`).join(", ") || "no clear peak";
      return el("tr", {}, el("td", {}, el("label", { className: "check" }, box, ` ${element}`)), el("td", {}, seenAs), el("td", {}, absent.map((l) => `${l.name} ${l.at.toFixed(2)}`).join(", ") || "\u2014"));
    });
    const ticks = el("div", { className: "row" });
    if (guesses.some((g) => !chosen.includes(g.element))) {
      ticks.append(el("button", { type: "button", id: "all-elements", onclick: () => (choose(t, [...new Set([...chosen, ...guesses.map((g) => g.element)])]), again()) }, "Tick all that are suggested"));
    }
    if (chosen.length) ticks.append(el("button", { type: "button", className: "quiet", onclick: () => (choose(t, []), again()) }, "Untick all"));
    answer.append(
      el("p", { className: "small" }, "These elements would account for the peaks. Tick the ones that you judge to be there. They are then named on the figure and in the text."),
      table(["Element", "Peaks found at (keV)", "Expected but not found"], rows, "elements"),
      ticks,
    );
    const now = explained(t);
    const others = el("details", {}, el("summary", {}, `All ${peaks.length} peaks and what they could be`));
    others.append(table(["keV", "Counts above background", "Fits the lines of"], now.peaks.map((q) => el("tr", {}, el("td", {}, q.peak.at.toFixed(3)), el("td", {}, q.peak.net.toFixed(0)), el("td", {}, q.fits.map((l) => `${l.element} ${l.name}`).join(", ") || "\u2014"))), "xray-peaks"));
    answer.append(others);
    if (!chosen.length) return;
    const report = () => {
      const mine = chosenOf(t);
      return mine.length ? elementsReport(t.name, explained(t, mine), Boolean(t.recorded?.simulated)) : null;
    };
    const r = report();
    if (r) show(t.name, r, { key: `elements ${t.id}`, traces: [t], again: report });
  }

  return {
    form: build,
    result,
    view: () => null,
    dragFits: () => false,
    dragged: () => {},
    reset() {
      set = start();
    },
    state: (of) => ({ ...structuredClone(set), ...(of && { trace: of[0].id }) }),
    load(saved) {
      set = taken(start(), saved);
      set.chosen = (set.chosen as unknown[]).filter((c): c is { id: number; text: string } => typeof c === "object" && c !== null && typeof (c as { id?: unknown }).id === "number" && typeof (c as { text?: unknown }).text === "string");
    },
    swap(next) {
      const was = set;
      set = (next as typeof set | undefined) ?? start();
      return was;
    },
    labels(plotted) {
      if (set.names === "none") return [];
      return plotted.flatMap(({ trace: t, points }, of) => {
        if (t.kind !== "edx") return [];
        return explained(t).elements.flatMap(({ element, found }) => {
          const named = set.names === "line" ? found : found.filter((f) => f.line.main);
          return named.flatMap(({ peak, line }): FigureLabel[] => {
            const y = valueAt(points, peak.at);
            return Number.isFinite(y) ? [{ x: peak.at, y, text: set.names === "line" ? `${element} ${markup(line.name)}` : element, upright: set.names === "line", of, weight: peak.net }] : [];
          });
        });
      });
    },
  };
}

