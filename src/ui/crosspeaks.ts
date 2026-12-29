import { inOrder, nameFrom, nearness, pairsOf, pairsReport, pairsText, pairText, setApart, shiftText, type NamedSignal, type PairRow, type PlaneTrace } from "../core/crosspeaks";
import { nucleusText } from "../core/nmr";
import { assigned } from "../core/nmrsignals";
import { sameNucleus, tellsGroups } from "../core/plane";
import type { PlaneSpot } from "../core/planedraw";
import type { Trace } from "../core/trace";
import { copyLine } from "./report";
import { choice, copyable, el, pointing, rich, table } from "./dom";
import { keeping } from "./leaving";
import { taken, type Parts, type ToolPanel } from "./panel";

export interface CrossTool extends ToolPanel {
  /** The names of peaks on the figure. */
  spots(): PlaneSpot[];
  /** A place on the map was clicked. */
  pointed(x: number, y: number): void;
}

/** A peak that the user named or left out, with its place before the spectrum was moved. */
interface Marked {
  id: number;
  x: number;
  y: number;
  /** Its name is on the figure. */
  on?: boolean;
  /** An empty one where the name of its signals isn't wanted. */
  text?: string;
  /** Left out of the report. Where this isn't said, only that of the solvent is, and those that can be noise, ripples or halves. */
  skip?: boolean;
}

/** A share as a number of percent with two digits. */
const percentOf = (v: number) => String(Number((100 * v).toPrecision(2)));

/** What a peak of an edited spectrum belongs to, as the table says it. `out` are those that aren't reported. */
const groupText = (r: PairRow, out = false) => (r.unclear || (r.edge && out) ? "unclear" : (r.group ?? ""));

/** More rows than this are mostly noise, and nobody reads them. */
const MOST = 150;

/** The list of peaks of a two-dimensional spectrum. `names` gives the signals of another one with what they were assigned to. */
export function crossTool(p: Parts, names: (t: Trace) => NamedSignal[]): CrossTool {
  const { host, form, answer, field, check, pick, options, say, show, again } = p;
  const start = () => ({
    trace: undefined as number | undefined,
    marked: [] as Marked[],
    /** Of equal nuclei: only pairs that are there on both sides of the diagonal. */
    both: true,
    order: "shift" as "shift" | "height",
    /** Peaks take the names of their signals, which they didn't up to version 0.34. */
    given: true,
  });
  let set = start();
  /** The table of ripples stays open while they are gone through. */
  let ripplesOpen = false;

  const maps = () => host.traces().filter((t): t is Trace & PlaneTrace => t.plane !== undefined);
  const current = () => pick(set.trace, maps()) as Trace & PlaneTrace;
  /** The peaks to go through, without so many ripples that they push others out. */
  const all = (t: Trace & PlaneTrace): PairRow[] => {
    const rows = pairsOf(t, host.least(t), undefined, maps()).filter((r) => !set.both || r.both !== false);
    const most = new Set([...rows.filter((r) => !r.ripple), ...rows.filter((r) => r.ripple)].slice(0, MOST));
    return rows.filter((r) => most.has(r));
  };
  /** The peak that a mark belongs to: the nearest one, as two can be close to each other. */
  function peakOf(t: PlaneTrace, rows: PairRow[], m: Marked): PairRow | undefined {
    const { nuclei, how } = t.plane;
    const far = (r: PairRow) => Math.max(Math.abs(m.x + how.moved[0] - r.x) / nearness(nuclei[0]), Math.abs(m.y + how.moved[1] - r.y) / nearness(nuclei[1]));
    const best = rows.reduce<PairRow | undefined>((a, b) => (a && far(a) <= far(b) ? a : b), undefined);
    return best && far(best) < 1 ? best : undefined;
  }
  /** Every peak with its mark, worked out once for each list of them. */
  let paired: { marks: Marked[]; id: number; key: string; of: Map<string, Marked> } | undefined;
  const placeKey = (r: PairRow) => `${r.x} ${r.y}`;
  function markOf(t: Trace & PlaneTrace, r: PairRow): Marked | undefined {
    const key = `${host.least(t)} ${set.both} ${JSON.stringify(t.plane.how)}`;
    if (paired?.marks !== set.marked || paired.id !== t.id || paired.key !== key) {
      const mine = set.marked.filter((m) => m.id === t.id);
      const rows = mine.length ? all(t) : [];
      paired = { marks: set.marked, id: t.id, key, of: new Map(mine.flatMap((m) => { const q = peakOf(t, rows, m); return q ? [[placeKey(q), m]] : []; })) };
    }
    return paired.of.get(placeKey(r));
  }
  function mark(t: Trace & PlaneTrace, r: PairRow, to: Partial<Marked>): void {
    const had = markOf(t, r);
    const { moved } = t.plane.how;
    const now = { ...(had ?? { id: t.id, x: r.x - moved[0], y: r.y - moved[1] }), ...to };
    set.marked = [...set.marked.filter((m) => m !== had), ...(now.on || now.text !== undefined || now.skip !== undefined ? [now] : [])];
  }
  /** What peaks are called by the names that were typed for the signals along the axes. */
  function namer(t: Trace & PlaneTrace, rows: PairRow[]): (r: PairRow) => string {
    const [across, up] = host.along(t).map((s) => (s ? names(s) : []));
    return (r) => (across.length || up.length ? nameFrom(r, rows, t.plane, [across, up]) : "");
  }
  const skipped = (r: PairRow, m?: Marked) => m?.skip ?? setApart(r);
  /** The peaks that are reported. */
  const listed = (t: Trace & PlaneTrace) => inOrder(all(t).filter((r) => !skipped(r, markOf(t, r))), sameNucleus(t.plane));
  /** Those near the ends of the upper axis, ripples and halves that aren't. */
  const doubted = (t: Trace & PlaneTrace) => inOrder(all(t).filter((r) => (r.edge || r.ripple || r.half) && !r.solvent && skipped(r, markOf(t, r))), sameNucleus(t.plane));

  function makeForm(): void {
    if (!maps().length) return;
    const t = current();
    form.append(
      field("Spectrum", choice(options(maps()), String(t.id), "Spectrum", (v) => {
        set.trace = Number(v);
        again();
      })),
      field("Order", choice([["shift", "By their shifts"], ["height", "Highest first"]], set.order, "Order of the list", (v) => {
        set.order = v as typeof set.order;
        p.rebuild();
      })),
    );
    if (sameNucleus(t.plane)) form.append(check("Only pairs on both sides of the diagonal", set.both, (on) => {
      set.both = on;
      again();
    }));
  }

  function result(): void {
    if (!maps().length) return say("This needs a two-dimensional spectrum.");
    const t = current();
    const { nuclei } = t.plane;
    const same = sameNucleus(t.plane);
    const found = all(t);
    if (!found.length) return say(same && set.both ? "No pair of peaks was found on both sides of the diagonal above the lowest contour. Lower that in the settings of the figure, or untick the box above." : "No peak was found above the lowest contour. Lower that in the settings of the figure.");
    const edited = tellsGroups(t.plane);
    const given = namer(t, found);
    const rows = set.order === "height" ? found : inOrder(found, same);
    const box = (which: PairRow[], label: string, key: string, get: (m: Marked | undefined, r: PairRow) => boolean, to: (on: boolean) => Partial<Marked>) => {
      const b = el("input", { type: "checkbox", checked: which.length > 0 && which.every((r) => get(markOf(t, r), r)) });
      b.setAttribute("aria-label", label);
      b.dataset.key = key;
      b.onchange = () => {
        for (const r of which) mark(t, r, to(b.checked));
        keeping(again);
      };
      return b;
    };
    const lineOf = (r: PairRow) => {
      const where = pairText(r, nuclei);
      const key = `${r.x.toFixed(3)} ${r.y.toFixed(2)}`;
      const m = markOf(t, r);
      const name = el("input", { type: "text", value: m?.text ?? given(r), className: "short", autocomplete: "off" });
      name.setAttribute("aria-label", `Name of the peak at ${where}`);
      name.dataset.key = `name ${key}`;
      if (setApart(r)) name.placeholder = r.solvent ? "Solvent" : r.ripple ? "Ripple?" : r.half ? "One bond?" : "Noise?";
      name.onchange = () => {
        // whoever types a name wants to see it on the figure
        const typed = name.value.trim();
        mark(t, r, { text: typed === given(r) ? undefined : typed, ...(typed && { on: true }) });
        keeping(again);
      };
      return pointing(el(
        "tr", { className: skipped(r, m) ? "off" : "" },
        el("td", {}, shiftText(r.x, nuclei[0])), el("td", {}, shiftText(r.y, nuclei[1])),
        ...(edited ? [el("td", {}, rich(groupText(r, skipped(r, m))))] : []),
        el("td", {}, `${percentOf(Math.abs(r.share))}${!edited && r.share < 0 ? " (down)" : ""}`),
        el("td", {}, name),
        el("td", {}, box([r], `Name the peak at ${where} on the figure`, `on ${key}`, (q) => q?.on === true, (on) => ({ on: on || undefined }))),
        el("td", {}, box([r], `Report the peak at ${where}`, `use ${key}`, (q) => !skipped(r, q), (on) => ({ skip: on === !setApart(r) ? undefined : !on }))),
      ), "ppm", r.x, r.y);
    };
    const reported = listed(t);
    const outside = doubted(t).filter((r) => r.edge && !r.ripple);
    const halves = doubted(t).filter((r) => r.half && !r.ripple);
    const solvents = rows.filter((r) => r.solvent && skipped(r, markOf(t, r))).length;
    // ripples have a table of their own, so that they don't hide the peaks among them
    const ripples = rows.filter((r) => r.ripple && !r.solvent && skipped(r, markOf(t, r)));
    const main = rows.filter((r) => !ripples.includes(r));
    const lone = same && set.both ? pairsOf(t, host.least(t)).filter((r) => r.both === false).length : 0;
    const everyone = el("label", { className: "check" }, box(reported, "Name every peak on the figure", "every", (q) => q?.on === true, (on) => ({ on: on || undefined })), " On the figure");
    say(`${main.length} ${same ? (main.length === 1 ? "pair" : "pairs") : main.length === 1 ? "peak" : "peaks"} above the lowest contour${rows.length === MOST ? ", the strongest ones" : ""}.${lone ? ` ${lone} more ${lone === 1 ? "is" : "are"} on one side of the diagonal only.` : ""} ${host.tool() === "cross" ? "Click a peak on the map to name it on the figure." : ""}${rows.some((r) => given(r) && markOf(t, r)?.text === undefined) ? " Names that you typed for the signals of the spectra along the axes are filled in." : ""}${solvents ? ` ${solvents > 1 ? "Those of the solvent aren" : "That of the solvent isn"}\u2019t reported unless you tick ${solvents > 1 ? "them" : "it"}.` : ""}${outside.length ? ` ${outside.length} near the ends of the vertical axis can be noise. ${outside.length > 1 ? "They aren" : "It isn"}\u2019t reported unless you tick ${outside.length > 1 ? "them" : "it"}.` : ""}${halves.length ? ` ${halves.length} can be ${halves.length > 1 ? "halves of pairs" : "half of a pair"} over one bond, which the ${halves[0].half} spectrum shows as one peak. ${halves.length > 1 ? "They aren" : "It isn"}\u2019t reported unless you tick ${halves.length > 1 ? "them" : "it"}.` : ""}`);
    const [a, b] = nuclei.map(nucleusText);
    const head = [`${a}, ppm`, same ? `with ${b}, ppm` : `${b}, ppm`, ...(edited ? ["Group"] : []), "Height, %", "Name"];
    answer.append(table([...head, everyone, "Report"], main.map(lineOf), "cross-peaks"));
    if (ripples.length) {
      const fold = el("details", { open: ripplesOpen, id: "ripples" }, el("summary", {}, `${ripples.length === 1 ? "A weak peak that can be a ripple" : `${ripples.length} weak peaks that can be ripples`} of a much higher one`), el("p", { className: "small" }, "They aren\u2019t reported unless you tick them."), table([...head, "On the figure", "Report"], ripples.map(lineOf), "ripple-peaks"));
      fold.ontoggle = () => void (ripplesOpen = fold.open);
      answer.append(fold);
    }
    const nameOf = (r: PairRow) => markOf(t, r)?.text ?? assigned(given(r));
    const plain = reported.map((r) => [shiftText(r.x, nuclei[0]), shiftText(r.y, nuclei[1]), ...(edited ? [groupText(r)] : []), percentOf(r.share), nameOf(r)]);
    answer.append(copyable([`${a}, ppm`, `${b}, ppm`, ...(edited ? ["Group"] : []), "Height, %", "Name"], plain, "cross-copy")[1]);
    const line = el("p", { id: "cross-text" }, rich(pairsText(t, reported, nameOf)));
    const report = pairsReport(t, reported, nameOf, doubted(t));
    const copied = el("span", { className: "small" });
    copied.setAttribute("role", "status");
    const copy = el("button", { type: "button", id: "copy-cross", onclick: async () => {
      try {
        await copyLine(line, report.cautions);
        copied.textContent = "Copied. Paste it into Word.";
      } catch (e) {
        copied.textContent = `That didn't work: ${(e as Error).message}`;
      }
    } }, "Copy for a paper");
    answer.append(el("h3", {}, "For a paper"), line, el("div", { className: "row" }, copy, copied));
    if (reported.length) show(`${t.name}, ${same ? "pairs" : "cross peaks"}`, report, { key: `cross ${t.id}`, traces: [t] });
  }

  return {
    form: makeForm,
    result,
    view: () => null,
    dragFits: () => false,
    dragged: () => {},
    reset: () => void (set = start()),
    state: (of) => (of ? { ...set, trace: of[0].id } : set),
    load(saved) {
      set = taken(start(), saved);
      const isRow = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
      // on a figure of older work, a peak without a name keeps its shifts
      const older = !isRow(saved) || saved.given !== true;
      set.given = true;
      set.marked = (set.marked as unknown[]).filter(isRow).flatMap((m): Marked[] => ([m.id, m.x, m.y].every(Number.isFinite) ? [{ id: m.id as number, x: m.x as number, y: m.y as number, ...(m.on === true && { on: true }), ...(typeof m.text === "string" ? { text: m.text } : older && m.on === true && { text: "" }), ...(typeof m.skip === "boolean" && { skip: m.skip }) }] : []));
    },
    swap(next) {
      const was = set;
      set = (next as typeof set) ?? start();
      return was;
    },
    spots() {
      if (!set.marked.some((m) => m.on)) return [];
      return maps().filter((t) => t.visible).flatMap((t) => {
        const mine = set.marked.filter((m) => m.id === t.id && m.on);
        if (!mine.length) return [];
        const rows = pairsOf(t, host.least(t), undefined, maps());
        const given = namer(t, rows);
        const { how, nuclei } = t.plane;
        return mine.map((m): PlaneSpot => {
          const found = peakOf(t, rows, m);
          const r = found ?? { x: m.x + how.moved[0], y: m.y + how.moved[1] };
          return { x: r.x, y: r.y, text: (m.text ?? (found && assigned(given(found)))) || (sameNucleus(t.plane) ? pairText(r, nuclei) : `${shiftText(r.x, nuclei[0])}, ${shiftText(r.y, nuclei[1])}`) };
        });
      });
    },
    pointed(x, y) {
      const t = maps().length ? current() : undefined;
      if (!t) return;
      const same = sameNucleus(t.plane);
      const view = host.view();
      if (!view) return;
      // the nearest one as it looks on the figure, and not further off than a finger is wide
      const far = (r: PairRow) => Math.min(...(same ? [[r.x, r.y], [r.y, r.x]] : [[r.x, r.y]]).map(([a, b]) => Math.hypot((a - x) / view.x, (b - y) / view.y)));
      const best = all(t).sort((a, b) => far(a) - far(b))[0];
      if (!best || far(best) > 0.04) return;
      mark(t, best, { on: markOf(t, best)?.on ? undefined : true });
      again();
    },
  };
}
