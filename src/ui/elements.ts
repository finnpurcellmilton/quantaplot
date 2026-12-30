import type { FigureLabel } from "../core/figure";
import type { Points } from "../core/process";
import { valueAt } from "../core/process";
import type { Trace } from "../core/trace";
import { isCounted, isSurvey } from "../core/photo";
import { explainSurvey, surveyPeaks, surveyReport, suggestInSurvey } from "../core/surveyed";
import type { Report } from "../core/working";
import { elementsReport, explain, shallowText, symbolsIn } from "../core/elements";
import { sortedPeaks, suggestElements } from "../core/xrays";
import { choice, el, pointing, table } from "./dom";
import { taken, type Parts, type ToolPanel } from "./panel";

const markup = (name: string) => name.replace("\u2082", "_{2}");

/** What a spectrum says about its elements, whether X-rays or electrons were counted. */
interface Reading {
  /** The elements that would account for the peaks. */
  guesses: string[];
  peaks: { at: number; net: number }[];
  /** What was seen besides and isn't counted as a peak. */
  besides?: string;
  of(elements: string[]): Told;
}
interface Told {
  elements: { element: string; found: { at: number; net: number; name: string; main: boolean; /** Not worth a name on the figure. */ minor?: boolean; text: string }[]; absent: string[] }[];
  /** What each peak could be. */
  peaks: { at: string; net: string; fits: string }[];
  report(name: string, simulated: boolean): Report;
}

function xraysIn(t: Trace): Reading {
  const { clear: peaks, shallow } = sortedPeaks(t.x, t.y);
  const to = t.x[t.x.length - 1];
  return {
    peaks,
    besides: shallowText(shallow),
    guesses: suggestElements(peaks, to).map((g) => g.element),
    of(elements) {
      const e = explain(peaks, elements, to, shallow);
      return {
        elements: e.elements.map(({ element, found, absent }) => ({ element, found: found.map((f) => ({ at: f.peak.at, net: f.peak.net, name: markup(f.line.name), main: f.line.main, text: `${f.line.name} ${f.line.at.toFixed(2)}` })), absent: absent.map((l) => `${l.name} ${l.at.toFixed(2)}`) })),
        peaks: e.peaks.map((q) => ({ at: q.peak.at.toFixed(3), net: q.peak.net.toFixed(0), fits: q.fits.map((l) => `${l.element} ${l.name}`).join(", ") })),
        report: (name, simulated) => elementsReport(name, e, simulated),
      };
    },
  };
}

function electronsIn(t: Trace): Reading {
  const peaks = surveyPeaks(t);
  return {
    peaks,
    guesses: suggestInSurvey(t, peaks).map((e) => e.element),
    of(elements) {
      const e = explainSurvey(t, peaks, elements);
      return {
        elements: e.elements.map(({ element, found, absent }) => {
          const most = Math.max(...found.map((f) => f.peak.net));
          return { element, found: found.map((f) => ({ at: f.peak.at, net: f.peak.net, name: f.line.name, main: f.line.main, minor: f.line.second === true || (!f.line.main && f.peak.net < 0.12 * most), text: `${f.line.name}${f.line.second ? " (2nd)" : ""} ${f.peak.at.toFixed(0)}` })), absent: absent.map((l) => `${l.name} ${(l.at + e.moved).toFixed(0)}`) };
        }),
        peaks: e.peaks.map((q) => ({ at: q.peak.at.toFixed(0), net: Number(q.peak.net.toPrecision(3)).toLocaleString("en", { useGrouping: false }), fits: [...q.fits, ...q.others].map((l) => `${l.element} ${l.name}`).join(", ") || (q.why ?? "") })),
        report: (name) => surveyReport(name, e),
      };
    },
  };
}

/** Which elements an EDX spectrum or an XPS survey shows, and their names on the figure. */
export function elementsTool(p: Parts): ToolPanel & { labels(plotted: { trace: Trace; points: Points }[]): FigureLabel[] } {
  const { host, form, answer, field, pick, options, say, show, again } = p;
  const start = () => ({
    trace: undefined as number | undefined,
    /** The elements that were chosen for each spectrum, as text such as "Cd Se". */
    chosen: [] as { id: number; text: string }[],
    names: "line" as "line" | "element" | "none",
  });
  let set = start();
  // a correction for charge moves the energies and leaves the counts
  const known = new WeakMap<Float64Array, { x: Float64Array; reading: Reading }>();

  function seen(t: Trace): Reading {
    let had = known.get(t.y);
    if (had?.x !== t.x) known.set(t.y, (had = { x: t.x, reading: t.kind === "edx" ? xraysIn(t) : electronsIn(t) }));
    return had.reading;
  }
  const chosenOf = (t: Trace): string[] => symbolsIn(set.chosen.find((c) => c.id === t.id)?.text ?? "").known;
  const choose = (t: Trace, elements: string[]) => {
    set.chosen = [...set.chosen.filter((c) => c.id !== t.id), ...(elements.length ? [{ id: t.id, text: elements.join(" ") }] : [])];
  };
  const has = (t: Trace) => t.kind === "edx" || (isCounted(t) && isSurvey(t));
  const spectra = () => host.traces().filter(has);
  const current = () => pick(set.trace, spectra());

  function build(): void {
    if (!spectra().length) return;
    const t = current();
    const xrays = t.kind === "edx";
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
      field("On the figure", choice([["line", xrays ? "Element and line, Cd L\u03b1" : "Element and line, Cd 3d"], ["element", "Element only, Cd"], ["none", "No names"]], set.names, "Names on the figure", (v) => {
        set.names = v as typeof set.names;
        host.redraw();
      })),
    );
  }

  function result(): void {
    if (!spectra().length) return say("This needs an EDX spectrum, or a survey from XPS.");
    const t = current();
    const { peaks, guesses, of, besides } = seen(t);
    const unit = t.kind === "edx" ? "keV" : "eV";
    if (!peaks.length) return say(`No peak stands out clearly from the background of this spectrum. ${besides ?? ""}`.trim());
    const chosen = chosenOf(t);
    const list = [...new Set([...guesses, ...chosen])];
    const rows = of(list).elements.map(({ element, found, absent }) => {
      const box = el("input", { type: "checkbox", checked: chosen.includes(element) });
      box.setAttribute("aria-label", element);
      box.dataset.element = element;
      box.onchange = () => {
        choose(t, box.checked ? [...chosen, element] : chosen.filter((e) => e !== element));
        again();
        answer.querySelector<HTMLInputElement>(`[data-element="${element}"]`)?.focus();
      };
      const seenAs = found.map((f) => f.text).join(", ") || "no clear peak";
      return el("tr", {}, el("td", {}, el("label", { className: "check" }, box, ` ${element}`)), el("td", {}, seenAs), el("td", {}, absent.join(", ") || "\u2014"));
    });
    const ticks = el("div", { className: "row" });
    if (guesses.some((g) => !chosen.includes(g))) {
      ticks.append(el("button", { type: "button", id: "all-elements", onclick: () => (choose(t, [...new Set([...chosen, ...guesses])]), again()) }, "Tick all that are suggested"));
    }
    if (chosen.length) ticks.append(el("button", { type: "button", className: "quiet", onclick: () => (choose(t, []), again()) }, "Untick all"));
    answer.append(
      el("p", { className: "small" }, "These elements would account for the peaks. Tick the ones that you judge to be there. ", ...(t.visible ? ["They are then named on the figure and in the text."] : ["They are then named in the text, and on the figure when it shows this spectrum. ", el("button", { type: "button", className: "link", id: "show-spectrum", onclick: () => host.reveal(t) }, "Show it there")])),
      table(["Element", `Peaks found at (${unit})`, "Expected but not found"], rows, "elements"),
      ticks,
    );
    const others = el("details", {}, el("summary", {}, `All ${peaks.length} peaks and what they could be`));
    others.append(table([unit, t.kind === "edx" ? "Counts above background" : "Height above background", "Fits the lines of"], of(chosen).peaks.map((q) => pointing(el("tr", {}, el("td", {}, q.at), el("td", {}, q.net), el("td", {}, q.fits || "\u2014")), t.xUnit, Number(q.at))), "xray-peaks"));
    answer.append(others);
    if (!chosen.length) {
      if (besides) say(besides);
      return;
    }
    show(t.name, of(chosen).report(t.photo?.sample || t.name, Boolean(t.recorded?.simulated)), { key: `elements ${t.id}`, traces: [t] });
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
        const mine = has(t) ? chosenOf(t) : [];
        return (mine.length ? seen(t).of(mine).elements : []).flatMap(({ element, found }) => {
          const named = set.names === "line" ? found.filter((f) => !f.minor) : found.filter((f) => f.main);
          return named.flatMap(({ at, net, name }): FigureLabel[] => {
            const y = valueAt(points, at);
            return Number.isFinite(y) ? [{ x: at, y, text: set.names === "line" ? `${element} ${name}` : element, upright: set.names === "line", of, weight: net }] : [];
          });
        });
      });
    },
  };
}

