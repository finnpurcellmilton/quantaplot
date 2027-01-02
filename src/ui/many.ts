import { isCounted, isPhoto, regionName } from "../core/photo";
import { against, cellText, columnsOf, farOff, headOf, meanAndSpread, notOfAll, oddOnes, shareDoubts, spreadText, waysTold, type Column, type Outcome, type Shared } from "../core/many";
import { italicName } from "../core/ink";
import { KIND_NAME, list as words, toolInText } from "../core/labels";
import { buttonName } from "../core/names";
import { askedInShort, inShort } from "../core/prepare";
import { curveName, firstWays } from "../core/sweeps";
import { csvOf, sheetOf, type Table as Listed } from "../core/tables";
import type { Trace } from "../core/trace";
import type { Kind, Spectrum, XUnit } from "../core/types";
import { family } from "../core/units";
import { type Sentence, type Written } from "../core/working";
import { absorptionsIn, isYield, notSamples, yieldOf, type YieldSettings } from "../core/yields";
import { fromPage, namedIn } from "../readers/named";
import { waysIn } from "./charges";
import { barTables, choice, copying, el, rich, valued } from "./dom";

/* The same measurements on many files, with one table of what came out. */

/** One measurement that is repeated. */
interface Step {
  id: number;
  tool: string;
  /** The settings, with what the program chose for the first trace written out where all need the same. */
  state: Record<string, unknown>;
  /** The settings as they stood in the panel, to know them again. */
  said: string;
  /** The trace that it was set up on. */
  from: number;
  /** Where the peak is that was measured, and the same in words. */
  at?: unknown;
  where?: string;
}

/** Settings for one trace alone. */
interface Own {
  id: number;
  step: number;
  state: Record<string, unknown>;
}

interface Table {
  /** Which traces belong in it. */
  kind: Kind;
  /** What the positions are: a run over the time has nothing in common with one over the temperature. */
  axis: string;
  down: boolean;
  channel?: string;
  /** For photoelectron spectra: the region, "Ti 2p". */
  region?: string;
  yUnit?: string;
  scanned: boolean;
  steps: Step[];
  /** Ids of traces that don't count. */
  out: number[];
  own: Own[];
  mean: boolean;
  /** Describe it in the methods text. */
  told: boolean;
}

/** Files that were chosen for a table and gave nothing. */
interface Lost {
  name: string;
  why: string;
}

export interface Repeat extends Outcome {
  method?: Sentence[];
  excited?: Written["excited"];
}

/** What the page does for this card. */
export interface ManyPage {
  /** Open files as traces like these, prepared like them and off the figure. There is one for each kind. */
  open(files: File[], like: Trace[]): Promise<{ lost: Lost[]; from: { name: string; traces: Trace[] }[]; /** The file whose traces were chosen, where the same were taken from the next ones. */ after?: string }>;
  /** Prepare these traces like the first one of their kind. */
  prepare(like: Trace[], which: Trace[]): void;
  save(name: string, text: string): void;
  /** There is something new to save. */
  changed(): void;
  /** Put these traces on the figure. */
  reveal(which: Trace[]): void;
}

export interface ManyHost {
  traces(): Trace[];
  /** Traces that a measurement may need besides its own. */
  beside(): Trace[];
  /** Make a measurement of a trace, away from the page. */
  attempt(tool: string, state: object, of: Trace[]): Repeat;
  /** Open a tool with these settings on a trace. */
  show(tool: string, state: object): void;
  /** Whether Series can take these, and open it with them, leaving out the others. */
  compares(t: Trace): boolean;
  compare(counting: Trace[], others: Trace[]): void;
  add(spectra: Spectrum[]): void;
  name(tool: string): string;
  /** The place of a peak in words, or nothing for a tool that has none. */
  where(tool: string, at: number, t: Trace): string;
  unitName(u: XUnit): string;
  /** What is told in the methods text changed. */
  told(): void;
  page: ManyPage;
}

/** What only changes how a measurement looks on the page. */
const LOOKS = new Set(["trace", "drag", "all", "write", "lines", "on", "cells", "prompt", "names", "named", "show", "shown", "near"]);
/** Names of peaks count, because they go into the results. */
const NAMED = new Set(["runs", "heat", "weight"]);
/** For these tools the program chooses something for the first trace that has to be the same for all, or the columns wouldn't match. */
const SAME: Record<string, string[]> = { bands: ["n", "shape", "baseline"], formula: ["near"], life: ["n", "shape"], circuit: ["layout", "cpe", "diffusion"], states: ["way", "ways"], dots: ["otherwise"], peaks: [], runs: ["at"], heat: ["at"], weight: ["at"], redox: ["at", "cycle"], tafel: ["reaction"], battery: ["per"], xpeaks: ["at"] };
const MODELS: Record<string, [string, string]> = { bands: ["band", "bands"], life: ["lifetime", "lifetimes"], states: ["state", "states"] };
/** So long may the page be busy at a time, in ms. */
const TURN = 30;

const flat = (s: string) => s.replace(/[_^]\{([^{}]*)\}/g, "$1");
const nameOf = (t: Trace) => (t.loop === undefined ? t.name : curveName(t.name));
const asYield = (state: object) => state as YieldSettings;
/** What there is to say of a trace that isn't measured by itself. */
const NOTHING: Repeat = { results: [], doubts: [] };
const sentence = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);
const plural = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

/** The settings of a tool that change its numbers. */
const settingsOf = (tool: string, state: object): Record<string, unknown> => Object.fromEntries(Object.entries(state).filter(([k, v]) => v !== undefined && !(LOOKS.has(k) && !(k === "named" && NAMED.has(tool)) && !(k === "prompt" && v === null))));

export function createMany(root: HTMLDetailsElement, host: ManyHost) {
  let tables: Table[] = [];
  let nextStep = 1;
  let problems = false;
  let notes: string[] = [];
  let lost: Lost[] = [];
  const inside = el("div", { className: "inside" });
  root.append(inside);
  root.ontoggle = () => render();

  /* ---------- which traces, and with which settings ---------- */

  const belongs = (t: Trace, k: Table) => t.kind === k.kind && family(t.xUnit) === k.axis && !t.calculated && (t.scan !== undefined) === k.scanned && (k.kind !== "dsc" || !!t.down === k.down) && (k.kind !== "xps" || (isCounted(t) && regionName(t) === k.region)) && (k.kind !== "chrom" || (t.channel === k.channel && t.yUnit === k.yUnit));
  /** The reference of a quantum yield is no sample, and neither is a solvent that was taken off the others. */
  const apart = (k: Table, s: Step, t: Trace): boolean => s.tool === "yield" && ([s, ...k.own.filter((o) => o.step === s.id)].some((o) => notSamples(asYield(o.state)).includes(t.id)) || host.traces().some((o) => o.prep?.blank?.id === t.id));
  const rowsOf = (k: Table): Trace[] => firstWays(host.traces().filter((t) => belongs(t, k) && !(k.steps.length && k.steps.every((s) => apart(k, s, t)))));
  const tableFor = (t: Trace): Table | undefined => tables.find((k) => belongs(t, k));
  const ownOf = (k: Table, t: Trace, s: Step) => k.own.find((o) => o.id === t.id && o.step === s.id);

  /** The settings of a step for one trace. What was set by hand on the first one holds for the others too. */
  function stateFor(k: Table, s: Step, t: Trace): Record<string, unknown> {
    const own = ownOf(k, t, s);
    if (own) return { ...own.state, trace: t.id };
    const state: Record<string, unknown> = { ...s.state, trace: t.id };
    if (s.tool === "yield") return { ...yieldOf(asYield(state), t, host.traces()) };
    for (const key of ["hand", "chosen"]) {
      const list = state[key];
      if (!Array.isArray(list) || list.some((h) => h?.id === t.id)) continue;
      state[key] = [...list, ...list.filter((h) => h?.id === s.from).map((h) => ({ ...h, id: t.id }))];
    }
    return state;
  }

  /** The absorption that goes with the emission in this row, for a quantum yield. */
  function darkOf(k: Table, t: Trace): Trace | undefined {
    const s = k.steps.find((q) => q.tool === "yield" && !apart(k, q, t));
    const id = s && asYield(stateFor(k, s, t)).sample[0]?.absorption;
    return id === undefined ? undefined : host.traces().find((o) => o.id === id);
  }

  /* ---------- working it out ---------- */

  const numbers = new WeakMap<object, number>();
  let counted = 0;
  const idOf = (v: object) => numbers.get(v) ?? numbers.set(v, ++counted).get(v)!;
  /** Everything that an answer depends on. Long lists are known by which ones they are, as they are never changed in place. */
  const key = (tool: string, state: object, of: Trace[]) => JSON.stringify([tool, state, tool === "yield" && of.map((t) => t.name), of.map(({ color: _, slot: __, style: ___, name: ____, visible: _____, ...t }) => t)], (_, v) => (ArrayBuffer.isView(v) ? idOf(v) : v));
  const known = new Map<string, Repeat>();
  let waiting: number | undefined;

  const groupOf = (t: Trace, tool: string, state: object): Trace[] => {
    const ways = waysIn(host.traces(), t);
    // what is on the figure doesn't matter, but which cycles of a curve were chosen does
    const mine = ways.some((w) => w.visible) ? ways : ways.map((w) => ({ ...w, visible: true }));
    return [...mine, ...(tool === "yield" ? besideYield(asYield(state)) : host.beside()).filter((o) => !ways.includes(o))];
  };
  /** The spectra that a yield is made from. Where the absorbance is missing, all that there are, to say why none was taken. */
  const besideYield = ({ sample, reference }: YieldSettings): Trace[] => {
    const ids = [...sample, ...reference].flatMap((d) => [d.emission, d.absorption]);
    const any = sample.some((d) => d.absorption === undefined);
    return host.traces().filter((o) => ids.includes(o.id) || (any && absorptionsIn([o]).length));
  };

  interface Job {
    key: string;
    run(): Repeat;
  }
  const jobFor = (k: Table, s: Step, t: Trace): Job => {
    const state = stateFor(k, s, t);
    const of = groupOf(t, s.tool, state);
    return { key: key(s.tool, state, of), run: () => host.attempt(s.tool, state, of) };
  };

  /** Do what is still to do, a little at a time, so that the page stays quick. */
  function work(jobs: Job[], total: number): void {
    clearTimeout(waiting);
    if (!jobs.length) return;
    waiting = window.setTimeout(() => {
      const until = performance.now() + TURN;
      while (jobs.length && performance.now() < until) {
        const j = jobs.shift()!;
        if (!known.has(j.key)) known.set(j.key, j.run());
      }
      if (!jobs.length) {
        render();
        // the methods text can only count what was measured
        if (tables.some((k) => k.told)) host.told();
        return;
      }
      const busy = inside.querySelector("#many-busy");
      if (busy) busy.textContent = `Measured ${total - jobs.length} of ${total}\u2026`;
      work(jobs, total);
    }, 0);
  }

  let turn: number | undefined;
  /**
   * A tool can list every trace on the figure in one table, but it explains only the one that was chosen. This says what
   * there is to doubt about the others. `said` is what the tool says about the chosen one.
   */
  function mates(tool: string, raw: object, full: Record<string, unknown>, t: Trace, said: string[]): HTMLElement {
    const root = el("div", { id: "others-doubts" });
    const k = tableOf(t);
    const step: Step = { id: 0, ...stepFrom(tool, raw, full, t) };
    const mine = waysIn(host.traces(), t);
    const others = rowsOf(k).filter((q) => q.id !== t.id && !mine.includes(q) && waysIn(host.traces(), q).some((w) => w.visible));
    const jobs = others.map((q) => jobFor(k, step, q));
    const left = jobs.filter((j) => !known.has(j.key));
    const tell = () => {
      const own = notOfAll([said, ...jobs.map((j) => known.get(j.key)!.doubts)]).slice(1);
      const notes = others.flatMap((q, i) => {
        const failed = known.get(jobs[i].key)!.failed;
        const text = [...(failed === undefined ? [] : [`The same couldn\u2019t be measured here. ${sentence(failed)}`]), ...own[i]];
        return text.length ? [el("p", { className: "warn" }, el("b", {}, rich(nameOf(q))), ": ", rich(text.join(" ")))] : [];
      });
      root.replaceChildren(...notes.slice(0, 6), ...(notes.length > 6 ? [el("p", { className: "small" }, `${notes.length - 6} more need a look. \u201cDo the same for many files\u201d shows them all.`)] : []));
    };
    clearTimeout(turn);
    if (!left.length) tell();
    else {
      root.append(el("p", { className: "small" }, "The others are still being checked."));
      const go = () => {
        if (!root.isConnected) return;
        const until = performance.now() + TURN;
        while (left.length && performance.now() < until) {
          const j = left.shift()!;
          if (!known.has(j.key)) known.set(j.key, j.run());
        }
        if (left.length) turn = window.setTimeout(go, 0);
        else tell();
      };
      turn = window.setTimeout(go, 0);
    }
    return root;
  }

  /* ---------- adding to a table ---------- */

  const tableOf = (t: Trace): Table => ({ kind: t.kind, axis: family(t.xUnit), down: !!t.down, ...(t.channel !== undefined && { channel: t.channel }), ...(isPhoto(t) && { region: regionName(t) }), yUnit: t.yUnit, scanned: t.scan !== undefined, steps: [], out: [], own: [], mean: false, told: false });
  function addStep(tool: string, raw: object, full: Record<string, unknown>, t: Trace): void {
    let k = tableFor(t);
    if (!k) tables.push((k = tableOf(t)));
    k.steps.push({ id: nextStep++, ...stepFrom(tool, raw, full, t) });
  }
  function stepFrom(tool: string, raw: object, full: Record<string, unknown>, t: Trace): Omit<Step, "id"> {
    const state: Record<string, unknown> = { ...structuredClone(raw) };
    for (const q of SAME[tool] ?? []) if (full[q] !== undefined) state[q] = full[q];
    const where = typeof state.at === "number" ? host.where(tool, state.at, t) : "";
    return { tool, state, said: JSON.stringify(settingsOf(tool, raw)), from: t.id, ...(where && { at: state.at, where }) };
  }

  /** The buttons under the answer that is on the page, as they are now. */
  let offers: { at: HTMLElement; now(): HTMLElement[] } | undefined;
  function offer(tool: string, raw: object, full: () => object, t: Trace): HTMLElement {
    const now = () => choices(tool, raw, full, t);
    offers = { at: el("span", { className: "for-many" }, ...now()), now };
    return offers.at;
  }

  /** The spectrum that a sample's absorbance was chosen from by hand is no setting for all, and stays when these change. */
  function paired(s: Step, o: Own): Own[] {
    const [t, { sample }] = [host.traces().find((q) => q.id === o.id), asYield(o.state)];
    const byName = t && t.id !== s.from && yieldOf(asYield(s.state), t, host.traces()).sample;
    return byName && JSON.stringify(sample) !== JSON.stringify(byName) ? [{ ...o, state: { ...s.state, sample } }] : [];
  }
  const onlyPaired = (k: Table, o: Own): boolean => {
    const s = k.steps.find((q) => q.id === o.step)!;
    const rest = (state: object) => JSON.stringify({ ...settingsOf(s.tool, state), sample: 0 });
    return s.tool === "yield" && rest(o.state) === rest(s.state);
  };

  /** Put it into the table, or change what is there. */
  function choices(tool: string, raw: object, full: () => object, t: Trace): HTMLElement[] {
    const k = tableFor(t);
    const now = JSON.stringify(settingsOf(tool, raw));
    const button = (id: string, text: string, click: () => void) => el("button", { type: "button", className: "quiet", id, onclick: () => {
      click();
      root.open = true;
      changed();
      root.scrollIntoView({ block: "nearest" });
      root.querySelector("summary")?.focus({ preventScroll: true });
    } }, text);
    const fresh = () => stepFrom(tool, raw, full() as Record<string, unknown>, t);
    if (!k) return [button("to-many", "Do the same for many files", () => addStep(tool, raw, full() as Record<string, unknown>, t))];
    const same = k.steps.filter((s) => s.tool === tool);
    if (!same.length) return [button("to-many", "Add it to the table of many files", () => addStep(tool, raw, full() as Record<string, unknown>, t))];
    const is = (s: Step) => (ownOf(k, t, s) ? JSON.stringify(settingsOf(tool, ownOf(k, t, s)!.state)) === now : now === JSON.stringify(settingsOf(tool, stateFor(k, s, t))) || (s.said === now && s.from === t.id));
    if (same.some(is)) return [el("span", { className: "small" }, "It is in the table of many files.")];
    // the one that measures the nearest peak is the one that is meant
    const at = (raw as { at?: unknown }).at;
    const off = (s: Step) => (typeof at === "number" && typeof s.at === "number" ? Math.abs(s.at - at) : 0);
    const s = [...same].sort((a, b) => off(a) - off(b))[0];
    return [
      button("many-all", "Use these settings for the whole table", () => {
        const before = [{ id: s.from, step: s.id, state: s.state }, ...k.own.filter((o) => o.step === s.id)];
        Object.assign(s, { at: undefined, where: undefined }, fresh());
        k.own = [...k.own.filter((o) => o.step !== s.id), ...(s.tool === "yield" ? before.flatMap((o) => paired(s, o)) : [])];
      }),
      button("many-one", `Use them only for ${buttonName(flat(nameOf(t)))}`, () => {
        k.own = [...k.own.filter((o) => o.id !== t.id || o.step !== s.id), { id: t.id, step: s.id, state: { ...structuredClone(raw) } }];
      }),
      button("many-more", "Add as more columns", () => addStep(tool, raw, full() as Record<string, unknown>, t)),
    ];
  }

  /* ---------- the card ---------- */

  function details(s: Step): string {
    const state = s.tool === "states" ? (s.state.way as Step["state"]) : s.state;
    const range = Array.isArray(state.range) && state.range.length === 2 ? (state.range as number[]) : undefined;
    const span = range && `from ${range.map((v) => Number(v.toPrecision(4))).join(" to ")}`;
    const n = Array.isArray(state.rows) && state.rows.length ? state.rows.length : Number(state.n);
    const parts = [
      ...(s.tool === "peaks" && s.where === undefined ? ["the main one of each"] : []),
      ...(s.tool === "gap" ? [String(s.state.transition), span ? `${span} eV` : "range suggested for each"] : []),
      ...(MODELS[s.tool] && n > 0 ? [s.state.shape && s.tool === "life" ? "a smooth spread" : plural(n, ...MODELS[s.tool])] : []),
      ...(s.tool === "formula" ? [String(s.state.formula)] : []),
      ...(s.tool === "yield" ? againstWhat(asYield(s.state)) : []),
      ...(s.tool !== "gap" && span ? [span] : []),
    ];
    return parts.length ? `, ${parts.join(", ")}` : "";
  }

  /** What a quantum yield is measured against, and at which wavelength. */
  const againstWhat = (q: YieldSettings): string[] => [
    `against ${words(q.reference.flatMap((d) => host.traces().find((t) => t.id === d.emission) ?? []).map((t) => flat(t.name)))}`,
    ...(q.excitation ? [`at ${q.excitation} nm`] : []),
    ...(q.from || q.to ? [`from ${q.from || "the start"} to ${q.to || "the end"}`] : []),
  ];

  /** Its name, with the peak where there is more than one of the same tool. */
  const called = (k: Table, s: Step): string => {
    const near = s.where && s.state.at !== undefined ? ` near ${s.where}` : "";
    return `${host.name(s.tool)}${k.steps.some((o) => o !== s && o.tool === s.tool) ? near || (s.tool === "peaks" ? ", the main one" : "") : ""}`;
  };

  function stepRow(k: Table, s: Step): HTMLElement {
    const remove = el("button", { type: "button", className: "remove", onclick: () => {
      k.steps = k.steps.filter((o) => o !== s);
      k.own = k.own.filter((o) => o.step !== s.id);
      if (!k.steps.length) tables = tables.filter((o) => o !== k);
      changed();
    } }, "\u00d7");
    remove.setAttribute("aria-label", `Take ${host.name(s.tool)} out of the table`);
    const of = s.where === undefined ? [] : [": ", choice([["near", `the one near ${s.where}`], ["main", "the main one of each"]], s.state.at === undefined ? "main" : "near", `Which peak of each trace, for ${host.name(s.tool)}`, (v) => {
      if (v === "near") s.state.at = s.at;
      else delete s.state.at;
      changed();
    })];
    return el("li", {}, el("span", {}, host.name(s.tool), ...of, details(s)), " ", remove);
  }

  function changed(): void {
    host.page.changed();
    render();
    host.told();
  }

  interface Row {
    t: Trace;
    done: (Repeat | undefined)[];
    counts: boolean;
    remarks: string[];
    failed: boolean;
  }

  /** The absorbance and the area behind a quantum yield differ from sample to sample, and their mean says nothing. */
  const isResult = (k: Table, c: Column): boolean => k.steps[c.of].tool !== "yield" || c.unit === "%";

  /** The rows with their remarks, the columns, and what holds for all. */
  function made(k: Table): { rows: Row[]; columns: Column[]; far: Set<number>[]; shared: (Shared & { of?: string })[]; jobs: Job[] } {
    const jobs: Job[] = [];
    const rows = rowsOf(k).map((t): Row => {
      const done = k.steps.map((s) => {
        if (apart(k, s, t)) return NOTHING;
        const j = jobFor(k, s, t);
        const had = known.get(j.key);
        if (!had) jobs.push(j);
        return had;
      });
      return { t, done, counts: !k.out.includes(t.id), remarks: [], failed: done.some((d) => d?.failed !== undefined) };
    });
    const counting = rows.filter((r) => r.counts);
    const columns = columnsOf(rows.map((r) => r.done));
    const { shared, own } = shareDoubts(counting.map((r) => [...new Set(r.done.flatMap((d) => d?.doubts ?? []))]));
    const far = columns.map((c) => (isResult(k, c) ? farOff(c.cells.map((q, i) => (rows[i].counts ? q : undefined))) : new Set<number>()));
    const odd = oddOnes(counting.map(({ t }) => ({ name: flat(nameOf(t)), x: t.x, y: t.y, ...(t.hertz && { ends: [t.hertz[0], t.hertz[t.hertz.length - 1]] as [number, number] }) })), counting[0] ? host.unitName(counting[0].t.hertz ? "Hz" : counting[0].t.xUnit) : "");
    counting.forEach((r, i) => {
      const at = rows.indexOf(r);
      const off = columns.filter((_, c) => far[c].has(at));
      r.remarks = [
        ...r.done.flatMap((d, s) => (d?.failed === undefined ? [] : [`${k.steps.length > 1 ? `${called(k, k.steps[s])}: not measured` : "Not measured"}. ${sentence(d.failed)}`])),
        ...(off.length ? [`Far from the others: ${words([...new Set(off.map((c) => c.name))])}.`] : []),
        ...odd[i],
        ...own[i],
      ];
    });
    return { rows, columns, far, shared: shared.map((s) => ({ ...s, ...(s.from !== undefined && { of: flat(nameOf(counting[s.from].t)) }) })), jobs };
  }

  /** A doubt that holds for most of them. */
  const ofMany = (s: { text: string; n: number; of?: string }, all: number) => `For ${s.n >= all ? "all" : `${s.n} of ${all}`}${s.of === undefined ? "" : `, here with the numbers of ${s.of}`}: ${s.text}`;
  const kindName = (k: Table) => `${KIND_NAME[k.kind]}${k.kind === "dsc" ? (k.down ? ", cooling" : ", heating") : ""}${k.channel ? `, ${k.channel}` : ""}${k.region ? `, ${k.region}` : ""}`;

  function section(k: Table): { parts: HTMLElement[]; jobs: Job[] } {
    const all = made(k);
    const { rows, columns, far, shared, jobs } = all;
    const counting = rows.filter((r) => r.counts);
    const failed = counting.filter((r) => r.failed).length;
    const doubtful = counting.filter((r) => !r.failed && r.remarks.length).length;
    const measured = counting.length - failed;
    const lead = rows.find((r) => r.t.id === k.steps[0].from)?.t ?? rows[0]?.t;
    const yields = k.steps.some((s) => s.tool === "yield");
    const leads = lead ? [lead, darkOf(k, lead)].filter((t) => t !== undefined) : [];
    const parts: HTMLElement[] = [];
    if (tables.length > 1) parts.push(el("h3", {}, kindName(k)));
    parts.push(el("ol", { className: "steps" }, ...k.steps.map((s) => stepRow(k, s))));
    if (yields) parts.push(el("p", { className: "small" }, "The absorbance of each sample is read from the absorption spectrum with its name, such as \u201cDots 2 h absorption\u201d for \u201cDots 2 h emission\u201d. Where none fits, click the name of the sample, choose the spectrum, and use it only for that one."));

    if (lead) {
      const picker = el("input", { type: "file", multiple: true, hidden: true, className: "many-files", onchange: async () => {
        const files = [...picker.files!];
        picker.value = "";
        const got = await host.page.open(files, leads);
        lost = got.lost;
        const wanted = (t: Trace) => belongs(t, k) || (yields && absorptionsIn([t]).length > 0);
        const others = got.from.filter((f) => !f.traces.some(wanted)).map((f) => f.name);
        const n = others.length;
        notes = [
          ...(got.after === undefined ? [] : [`Of files with a choice of traces, the same ones were taken as from ${got.after}.`]),
          ...(n ? [`${words(n > 5 ? [...others.slice(0, 5), `${n - 5} more`] : others)} ${n > 1 ? "hold" : "holds"} nothing for this table (${flat(kindName(k))}). ${n > 1 ? "Their" : "Its"} traces are in the list.`] : []),
        ];
        render();
      } });
      const how = leads.map(inShort);
      const like = `like ${words([...new Set(leads.map((t) => flat(nameOf(t))))])}`;
      const done = how.map((h) => flat(h) || "as recorded");
      const made = `${like}${new Set(how).size > 1 ? ` (emission: ${done[0]}; absorption: ${done[1]})` : how[0] ? ` (${done[0]})` : ", as recorded"}`;
      parts.push(el("div", { className: "row" }, el("button", { type: "button", id: "many-add", onclick: () => picker.click() }, "Add files\u2026"), picker, el("span", { className: "small" }, `They are prepared ${made}, and stay off the figure until you tick them in the list.`)));
      const other = rows.map((r) => [r.t, ...(leads.length > 1 ? [darkOf(k, r.t)] : [])].flatMap((t, i) => (t && inShort(t) !== how[i] && askedInShort(t) !== askedInShort(leads[i]) ? [t] : []))).filter((o) => o.length);
      if (other.length) parts.push(el("div", { className: "row" }, el("span", { className: "small" }, `${other.length} of ${rows.length} ${other.length > 1 ? "are" : "is"} prepared in another way than ${like.slice(5)}.`), el("button", { type: "button", className: "quiet", id: "many-prepare", onclick: () => host.page.prepare(leads, other.flat()) }, `Prepare all ${like}`)));
    }

    const status = el("p", { id: "many-status" });
    status.setAttribute("role", "status");
    if (jobs.length) status.append(el("span", { id: "many-busy" }, `Measured ${rows.length * k.steps.length - jobs.length} of ${rows.length * k.steps.length}\u2026`));
    else status.textContent = `${measured === counting.length ? (counting.length === 1 ? "The one trace was" : `All ${counting.length} were`) : `${measured} of ${counting.length} were`} measured.${failed ? ` ${failed} couldn\u2019t be.` : ""}${doubtful ? ` ${doubtful} ${doubtful > 1 ? "need" : "needs"} a look.` : failed || counting.length < 2 ? "" : " Nothing stands out."}`;
    parts.push(status);
    if (!jobs.length) for (const s of shared) parts.push(el("p", { className: "warn" }, rich(ofMany(s, measured))));

    const flagged = rows.filter((r) => r.counts && r.remarks.length);
    const shown = problems && flagged.length && !jobs.length ? flagged : rows;
    if (flagged.length && flagged.length < rows.length && !jobs.length) {
      const only = el("input", { type: "checkbox", id: "many-only", checked: problems, onchange: () => {
        problems = only.checked;
        render();
        inside.querySelector<HTMLElement>("#many-only")?.focus();
      } });
      parts.push(el("label", { className: "check" }, only, ` Show only the ${flagged.length === 1 ? "one" : flagged.length} with a remark`));
    }

    const several = k.steps.length > 1 && columns.length;
    const spans = k.steps.map((_, i) => columns.filter((c) => c.of === i).length);
    const wide = columns.length + 1;
    const body = shown.flatMap((r) => {
      const i = rows.indexOf(r);
      const name = flat(nameOf(r.t));
      const counts = el("input", { type: "checkbox", checked: r.counts, onchange: () => {
        k.out = k.out.filter((id) => id !== r.t.id);
        if (!counts.checked) k.out.push(r.t.id);
        changed();
        inside.querySelector<HTMLElement>(`[data-row="${r.t.id}"]`)?.focus();
      } });
      counts.dataset.row = String(r.t.id);
      counts.setAttribute("aria-label", `Count ${name}`);
      const look = el("button", { type: "button", className: "link", title: "Show it, with its working", onclick: () => {
        const s = k.steps[Math.max(0, r.done.findIndex((d) => d?.failed !== undefined))];
        host.page.reveal([r.t]);
        host.show(s.tool, stateFor(k, s, r.t));
      } }, rich(nameOf(r.t)));
      const own = k.own.filter((o) => o.id === r.t.id);
      const dark = yields ? darkOf(k, r.t) : undefined;
      const back = own.length ? [el("span", {}, own.every((o) => onlyPaired(k, o)) ? "Its absorbance was chosen by hand. " : "Has settings of its own. "), el("button", { type: "button", className: "link", onclick: () => {
        k.own = k.own.filter((o) => o.id !== r.t.id);
        changed();
      } }, "Undo")] : [];
      const state = r.counts ? (r.failed ? "failed" : "") : "out";
      return [el("tr", { className: state },
        el("td", {}, counts), el("th", { scope: "row" }, look, ...(dark && dark.name !== r.t.name ? [el("div", { className: "small" }, "with ", rich(dark.name))] : [])),
        ...columns.map((c, n) => el("td", { className: far[n].has(i) ? "far" : "" }, ...(c.cells[i] ? valued(cellText(c.cells[i])) : [r.done[c.of] ? "\u2014" : "\u2026"])))),
      ...(r.remarks.length || back.length ? [note(state, wide, ...r.remarks.flatMap((q) => [rich(q), " "]), ...back)] : [])];
    });
    const gone = lost.flatMap((l) => [el("tr", { className: "failed" }, el("td", {}), el("th", { scope: "row" }, l.name), ...columns.map(() => el("td", {}, "\u2014"))), note("failed", wide, `Not opened. ${sentence(l.why)}`)]);
    const foot = k.mean && !jobs.length ? [el("tfoot", {}, el("tr", {}, el("td", {}), el("th", { scope: "row" }, meanOf(counting.length)), ...columns.map((c) => el("td", {}, ...valued(isResult(k, c) ? meanText(c, rows) : "")))))] : [];
    const head = el("thead", {},
      ...(several ? [el("tr", {}, el("th"), el("th"), ...k.steps.flatMap((s, i) => (spans[i] ? [el("th", { colSpan: spans[i], className: "over" }, called(k, s))] : [])))] : []),
      el("tr", {}, el("th", {}, "Counts"), el("th", {}, "Sample"), ...columns.map((c) => el("th", {}, rich(c.name), ...(c.unit ? [" ", el("span", { className: "in-unit" }, rich(`(${c.unit})`))] : [])))));
    if (rows.length || gone.length) parts.push(el("div", { className: "scroll many", onscroll: pushed }, el("table", { className: "many-table" }, head, el("tbody", {}, ...body, ...(tables[0] === k ? gone : [])), ...foot)));
    else parts.push(el("p", { className: "small" }, "No trace of this kind is left."));

    const [copy, copied] = copying(() => listed(k, all), "many-copy");
    const save = el("button", { type: "button", className: "quiet", id: "many-save", onclick: () => host.page.save("results.csv", csvOf(sheetOf(listed(k, all)))) }, "Save the table (CSV)");
    const mean = el("input", { type: "checkbox", id: "many-mean", checked: k.mean, onchange: () => {
      k.mean = mean.checked;
      changed();
      inside.querySelector<HTMLElement>("#many-mean")?.focus();
    } });
    if (!jobs.length && measured) {
      parts.push(
        el("label", { className: "check" }, mean, " They are repeats, so add the mean and standard deviation"),
        el("div", { className: "row" }, copy, save, ...charts(columns, rows), ...compared(k, rows), el("button", { type: "button", className: "quiet", id: "many-tell", onclick: () => {
          k.told = !k.told;
          changed();
        } }, k.told ? "Remove it from the methods text" : "Add it to the methods text"), copied),
      );
    }
    return { parts, jobs };
  }

  /** The names stay in sight, and once there are numbers below them, the table shows an edge there. */
  const pushed = (e: Event): void => {
    const box = e.target as HTMLElement;
    box.classList.toggle("pushed", box.scrollLeft > (box.querySelector<HTMLElement>("tbody td")?.offsetWidth ?? 0));
  };

  /** What there is to say about a sample stands under it, where it can be read however many columns there are. */
  const note = (look: string, wide: number, ...text: (Node | string)[]) => el("tr", { className: `note ${look}` }, el("td", {}), el("td", { colSpan: wide }, el("div", { className: "remarks" }, ...text)));

  const meanOf = (n: number) => `Mean \u00b1 standard deviation of ${n}`;
  function meanText(c: Column, rows: Row[]): string {
    const m = meanAndSpread(c.cells.filter((_, i) => rows[i].counts));
    return m ? spreadText(m) : "";
  }

  /** On to Series without choosing the samples there again, where it would take others than those that count. */
  function compared(k: Table, rows: Row[]): HTMLElement[] {
    const [counting, others] = [true, false].map((q) => rows.filter((r) => r.counts === q).map((r) => r.t));
    // it can read a band again, but not a quantum yield
    if (counting.length < 2 || !host.compares(counting[0]) || k.steps.every((s) => s.tool === "yield") || (!others.length && counting.every((t) => t.visible))) return [];
    return [el("button", { type: "button", className: "quiet", id: "many-series", onclick: () => {
      host.page.reveal(counting);
      host.compare(counting, others);
    } }, `Use the ${counting.length} counted samples in Series`)];
  }

  /** One column as bars, or against what the names say was changed. */
  function charts(columns: Column[], rows: Row[]): HTMLElement[] {
    const grid = (c: Column) => {
      const mine = rows.flatMap((r, i) => (r.counts && c.cells[i] ? [{ name: flat(nameOf(r.t)), cell: c.cells[i]! }] : []));
      return fromPage([["Sample", ...mine.map((q) => q.name)], [flat(headOf(c)), ...mine.map((q) => String(q.cell.n))], ...(mine.some((q) => q.cell.err !== undefined) ? [["\u00b1", ...mine.map((q) => String(q.cell.err ?? ""))]] : [])]);
    };
    const able = barTables.make ? columns.filter((c) => namedIn(grid(c))) : [];
    if (!able.length || rows.length < 2) return [];
    const which = choice(able.map((c, i) => [String(i), flat(headOf(c))]), "0", "Column to draw", () => {});
    const chosen = () => able[Number(which.value)];
    const counting = rows.filter((r) => r.counts);
    const named = (list: Row[]) => list.map((r) => flat(nameOf(r.t)));
    const plot = () => against(named(counting), { ...chosen(), cells: chosen().cells.filter((_, i) => rows[i].counts) }, named(counting.filter((r) => r.remarks.length || r.done.some((d) => d?.doubts.length))));
    const by = plot()?.by;
    return [el("span", { className: "with" }, el("button", { type: "button", className: "quiet", id: "many-bars", onclick: () => barTables.make!(grid(chosen())) }, "Bar chart of"), which,
      ...(by ? [el("button", { type: "button", className: "quiet", id: "many-against", title: "Repeats become their mean with the standard deviation", onclick: () => host.add(plot()!.traces) }, `or plot it against ${by}`)] : []))];
  }

  function render(): void {
    clearTimeout(waiting);
    if (offers?.at.isConnected) offers.at.replaceChildren(...offers.now());
    const mine = tables.filter((k) => rowsOf(k).length);
    root.hidden = !mine.length;
    if (root.hidden) inside.replaceChildren();
    if (root.hidden || !root.open) return;
    // so many answers are more than any table has, and the oldest are of no use any more
    if (known.size > 20_000) known.clear();
    const made = mine.map(section);
    const places = [...inside.querySelectorAll(".many")].map((e) => [e.scrollLeft, e.scrollTop]);
    inside.replaceChildren(
      el("p", { className: "small" }, "Each measurement is made on every trace with the same settings. Click a name to see that one with its working. If you change something there, you can use it for that one only, or for all."),
      ...notes.map((n) => el("p", { className: "warn" }, n)),
      ...made.flatMap((m) => m.parts),
    );
    // what is read in a long table stays where it is while more is measured, and when a sample is left out
    if (places.length === mine.length) inside.querySelectorAll(".many").forEach((e, i) => e.scrollTo(...(places[i] as [number, number])));
    const jobs = made.flatMap((m) => m.jobs);
    work(jobs, jobs.length);
  }

  /** The table to take away, as it stands on the page: the samples that count, and what there is to check about them. */
  function listed(k: Table, { rows, columns, shared }: ReturnType<typeof made>): Listed {
    const counting = rows.filter((r) => r.counts);
    const heads = columns.map(headOf);
    // two peaks have the same columns, over which the page says which is which
    const twice = (h: string) => heads.indexOf(h) !== heads.lastIndexOf(h);
    return {
      head: ["Sample", ...columns.map((c, i) => `${twice(heads[i]) ? `${called(k, k.steps[c.of])}: ` : ""}${headOf({ ...c, name: italicName(c.name) })}`)],
      rows: counting.map((r) => [nameOf(r.t), ...columns.map((c) => cellText(c.cells[rows.indexOf(r)]) || "\u2014")]),
      doubts: shared.map((s) => ofMany(s, counting.filter((r) => !r.failed).length)),
      remarks: counting.map((r) => r.remarks.join(" ")),
      ...(k.mean && { foot: [[meanOf(counting.length), ...columns.map((c) => (isResult(k, c) ? meanText(c, rows) : ""))]] }),
    };
  }

  /** For the methods text: that all were treated alike, and how. */
  function written(): { written: Written[]; traces: Trace[] } {
    const out = tables.filter((k) => k.told).flatMap((k): { w: Written; traces: Trace[] }[] => {
      const all = made(k);
      const { rows, columns } = all;
      const gave = (d: Repeat | undefined) => d !== undefined && d.failed === undefined;
      const counting = rows.filter((r) => r.counts && r.done.some(gave));
      if (!counting.length) return [];
      const method = k.steps.flatMap((_, i) => waysTold(counting.flatMap((r) => (gave(r.done[i]) ? [r.done[i]!.method ?? []] : []))));
      const means = k.mean ? k.steps.flatMap((s, i) => {
        const each = columns.flatMap((c) => (c.of === i && isResult(k, c) && meanText(c, rows) ? [`${italicName(c.name)}, ${meanText(c, rows)}${c.unit === "%" ? "%" : c.unit && ` ${c.unit}`}`] : []));
        return each.length ? [`${k.steps.length > 1 ? `${called(k, s)}: ` : ""}${each.join("; ")}`] : [];
      }) : [];
      const n = counting.length;
      const other = [...new Set(k.own.flatMap((o) => (onlyPaired(k, o) ? [] : (counting.find((r) => r.t.id === o.id)?.t ?? []))))].map(nameOf);
      const what = `esults for ${n === 1 ? "one sample" : `${n} samples`} (${words([...new Set(k.steps.map((s) => toolInText(host.name(s.tool))))])})`;
      const traces = [...new Set(counting.flatMap((r) => [r.t, ...k.steps.flatMap((s) => (s.tool === "yield" && !apart(k, s, r.t) ? besideYield(asYield(stateFor(k, s, r.t))) : []))]))];
      const lit = counting.flatMap((r) => r.done.flatMap((d) => (gave(d) && d!.excited) || []));
      // where they differ, there is no one wavelength to tell
      const excited = lit.length && lit.every((q) => q.at === lit[0].at) ? { at: lit[0].at, of: traces.filter((t) => lit.some((q) => (q.of as Trace[]).some((o) => o.id === t.id))) } : undefined;
      return [{
        w: {
          result: `The r${what} are listed in Table [number].${means.length ? ` Means and standard deviations are: ${means.join(". ")}.` : ""}`,
          table: { ...listed(k, all), title: `R${what}.` },
          method: [...method, ...(n > 1 ? [{ text: `All ${n} samples were analysed in the same way${other.length ? `, except for ${words(other)}, for which the settings were adjusted` : ""}.` }] : [])],
          excited,
        },
        traces,
      }];
    });
    return { written: out.map((o) => o.w), traces: out.flatMap((o) => o.traces) };
  }

  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
  const objects = (v: unknown) => (Array.isArray(v) ? v.filter(isObject) : []);

  return {
    render,
    offer,
    mates,
    written,
    save: () => structuredClone(tables),
    /** Saved tables, without what doesn't look like one. `can` says which tools there are. */
    load(saved: unknown, can: (tool: string) => boolean): void {
      tables = objects(saved).flatMap((k): Table[] => {
        const steps = objects(k.steps).flatMap((s): Step[] => (typeof s.tool === "string" && can(s.tool) && isObject(s.state) && (s.tool !== "yield" || isYield(s.state)) && typeof s.id === "number" ? [{ id: s.id, tool: s.tool, state: s.state, said: String(s.said ?? ""), from: Number(s.from), ...(typeof s.where === "string" && { at: s.at, where: s.where }) }] : []));
        if (!steps.length || typeof k.kind !== "string" || !(k.kind in KIND_NAME)) return [];
        return [{
          kind: k.kind as Kind, axis: String(k.axis), down: k.down === true, ...(typeof k.channel === "string" && { channel: k.channel }), ...(typeof k.region === "string" && { region: k.region }), ...(typeof k.yUnit === "string" && { yUnit: k.yUnit }), scanned: k.scanned === true, steps,
          out: Array.isArray(k.out) ? k.out.filter((v): v is number => typeof v === "number") : [],
          own: objects(k.own).flatMap((o) => (typeof o.id === "number" && typeof o.step === "number" && isObject(o.state) && !(steps.some((s) => s.id === o.step && s.tool === "yield") && !isYield(o.state)) ? [{ id: o.id, step: o.step, state: o.state }] : [])),
          mean: k.mean === true, told: k.told === true,
        }];
      });
      nextStep = 1 + Math.max(0, ...tables.flatMap((k) => k.steps.map((s) => s.id)));
      [notes, lost, problems] = [[], [], false];
    },
    /** Go over to the tables of another panel of the figure. */
    swap(next: unknown): unknown {
      const was = tables;
      tables = (next as Table[] | undefined) ?? [];
      nextStep = 1 + Math.max(0, ...tables.flatMap((k) => k.steps.map((s) => s.id)));
      [notes, lost] = [[], []];
      return was;
    },
    reset(): void {
      tables = [];
      known.clear();
      [notes, lost, problems] = [[], [], false];
    },
  };
}
