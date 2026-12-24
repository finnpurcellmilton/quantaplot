import { asMember, average, canPrepare, canShift, setPrep, WINDOWS, type Prep } from "../core/prepare";
import type { Trace } from "../core/trace";
import type { Recorded, Spectrum, XUnit } from "../core/types";
import { choice, el } from "./dom";

export interface PrepareHost {
  /** Traces in the group on screen, hidden ones included. */
  traces(): Trace[];
  all(): Trace[];
  /** The numbers of some traces changed. */
  changed(which: Trace[]): void;
  add(s: Spectrum): void;
}

const UNIT: Partial<Record<XUnit, string>> = { nm: "nm", eV: "eV", "cm-1": "cm\u207b\u00b9", raman: "cm\u207b\u00b9" };
const bare = (s: string) => s.replace(/[_^]\{([^{}]*)\}/g, "$1");
const EVERY = "every";

/** Blanks, dilutions, smoothing and averages, taken before anything is plotted or measured. */
export function createPrepare(root: HTMLDetailsElement, host: PrepareHost) {
  /** One trace, or all that are plotted. */
  let target = EVERY;
  /** What the last change had to say. */
  let notes: string[] = [];
  const inside = el("div", { className: "inside" });
  root.append(inside);
  root.ontoggle = () => render();

  const usable = () => host.traces().filter(canPrepare);
  function targets(): Trace[] {
    const list = usable();
    const one = list.find((t) => String(t.id) === target);
    if (one) return [one];
    const plotted = list.filter((t) => t.visible);
    // ranges are typed in the unit of the trace, so traces in other units have to wait their turn
    return plotted.filter((t) => t.xUnit === plotted[0].xUnit);
  }

  /** Change one step for every target, and work out again whatever was made with them. */
  function set(step: (t: Trace) => Prep): void {
    const list = targets();
    notes = [];
    for (const t of list) notes.push(...setPrep(t, { ...t.prep, ...step(t) }).map((n) => (list.length > 1 ? `${bare(t.name)}: ${n}` : n)));
    host.changed([...list, ...refresh(list)]);
  }

  /** Traces that had one of these taken off get the new version of it. */
  function refresh(list: Trace[]): Trace[] {
    return host.all().filter((t) => {
      const b = list.find((q) => q.id === t.prep?.blank?.id);
      if (!b) return false;
      setPrep(t, { ...t.prep, blank: { ...t.prep!.blank!, x: b.x, y: b.y } });
      return true;
    });
  }

  /** What all targets have in common, or undefined. */
  function common<T>(of: (t: Trace) => T): T | undefined {
    const [first, ...rest] = targets().map(of);
    return rest.every((v) => JSON.stringify(v) === JSON.stringify(first)) ? first : undefined;
  }

  const field = (label: string, control: HTMLElement) => el("label", {}, label, control);

  function pair(label: string, key: "level" | "keep", hint: [string, string]): HTMLElement {
    const now = common((t) => t.prep?.[key]);
    const mixed = !now && targets().some((t) => t.prep?.[key]);
    const boxes = [0, 1].map((i) => {
      const b = el("input", { type: "number", step: "any", value: now ? String(now[i]) : "", placeholder: mixed ? "differs" : hint[i] });
      b.setAttribute("aria-label", `${label}, ${i ? "to" : "from"}`);
      b.onchange = () => {
        const [a, c] = boxes.map((q) => (q.value.trim() === "" ? NaN : Number(q.value)));
        if (boxes.every((q) => q.value.trim() === "")) set(() => ({ [key]: undefined }));
        else if (key === "keep" && a !== c && !(Number.isNaN(a) && Number.isNaN(c))) set((t) => keepRange(t, a, c));
        else if (Number.isFinite(a) && Number.isFinite(c) && a !== c) set(() => ({ [key]: [Math.min(a, c), Math.max(a, c)] }));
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

  function render(): void {
    const list = usable();
    root.hidden = !list.length || list[0].xUnit === "name";
    if (root.hidden || !root.open) return;
    if (target !== EVERY && !list.some((t) => String(t.id) === target)) target = EVERY;
    const plotted = list.filter((t) => t.visible);
    if (target === EVERY && !plotted.length) target = String(list[0].id);
    const now = targets();
    const which = choice([...(plotted.length ? [[EVERY, plotted.length > 1 ? `Every plotted trace (${now.length === plotted.length || target !== EVERY ? plotted.length : now.length})` : "The plotted trace"] as [string, string]] : []), ...list.map((t): [string, string] => [String(t.id), bare(t.name)])], target, "Trace to prepare", (v) => {
      target = v;
      notes = [];
      render();
    });

    const light = !canShift(now[0]);
    // a blank with a blank of its own could go round in a circle
    const blanks = list.filter((t) => t.kind === now[0].kind && t.xUnit === now[0].xUnit && !t.prep?.blank && !(now.length === 1 && t === now[0]));
    const chosen = common((t) => t.prep?.blank?.id ?? (t.prep?.blank ? -1 : undefined));
    const gone = now.map((t) => t.prep?.blank).find((b) => b && !blanks.some((t) => t.id === b.id));
    const differs = chosen === undefined && now.some((t) => t.prep?.blank);
    const blank = choice(
      [["", differs ? "Differs" : "None"], ...(gone ? [["kept", bare(gone.name)] as [string, string]] : []), ...blanks.map((t): [string, string] => [String(t.id), bare(t.name)])],
      chosen === undefined ? "" : gone ? "kept" : String(chosen),
      light ? "Divide by a blank" : "Subtract a blank",
      (v) => {
        const b = blanks.find((t) => String(t.id) === v);
        if (v === "kept") return;
        // a blank isn't usually wanted on the figure as well
        if (b) b.visible = false;
        // with absorption and emission plotted together, a blank belongs to only one of them
        set((t) => (b && (t === b || t.kind !== b.kind) ? {} : { blank: b ? { id: b.id, name: b.name, kind: b.kind, yUnit: b.yUnit, times: t.prep?.blank?.times ?? 1, x: b.x, y: b.y } : undefined }));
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
    const smooth = choice([["", now.some((t) => t.prep?.smooth) && !common((t) => t.prep?.smooth) ? "Differs" : "Don't"], ...WINDOWS.map((n): [string, string] => [String(n), `${n} readings${units && step ? `, ${Number(((n - 1) * step).toPrecision(2))} ${units}` : ""}`])], String(common((t) => t.prep?.smooth) ?? ""), "Smooth over", (v) => set(() => ({ smooth: Number(v) || undefined })));

    const [lo, hi] = [now[0].x[0], now[0].x[now[0].x.length - 1]].map((v) => String(Number(v.toPrecision(5))));
    const form = el("div", { className: "form" }, field("Prepare", which), field(light ? "Divide by a blank" : "Subtract a blank", blank));
    if (!light && now.some((t) => t.prep?.blank)) form.append(field("Blank times", number("Multiply the blank by", common((t) => t.prep?.blank?.times), (v) => set((t) => (t.prep?.blank ? { blank: { ...t.prep.blank, times: v ?? 1 } } : {})))));
    if (!light) form.append(pair("Set to zero", "level", ["from", "to"]), field("Multiply by", number("Multiply by, for a dilution", common((t) => t.prep?.times), (v) => set(() => ({ times: v })))));
    form.append(field("Smooth over", smooth), pair("Keep only", "keep", [lo, hi]));

    const back = el("button", { type: "button", className: "quiet", id: "put-back", onclick: () => set(() => ({ blank: undefined, level: undefined, times: undefined, smooth: undefined, keep: undefined })) }, "Put back the recorded readings");
    back.disabled = !now.some((t) => t.prep);
    const mean = el("button", { type: "button", id: "average", onclick: () => mix(plotted) }, `Average the ${plotted.length} plotted traces`);
    const copy = el("button", { type: "button", id: "copy-trace", onclick: () => host.add(twin(now[0])) }, "Copy this trace");
    inside.replaceChildren(
      el("p", { className: "small" }, "These steps are taken before anything is plotted or measured, in the order they stand here, and are written into the methods text. The recorded readings are kept, so you can change or undo any of them."),
      form,
      ...notes.map((n) => el("p", { className: "warn" }, n)),
      el("div", { className: "row" }, ...(plotted.length > 1 ? [mean] : []), ...(now.length === 1 ? [copy] : []), back),
    );
  }

  function mix(list: Trace[]): void {
    const p = average(list);
    if (typeof p === "string") {
      notes = [p];
      return render();
    }
    const first = list[0];
    for (const t of list) t.visible = false;
    notes = [];
    host.add({ name: `Mean of ${list.length}`, source: "Average", kind: first.kind, ...p, xUnit: first.xUnit, yUnit: first.yUnit, xTitle: first.xTitle, yTitle: first.yTitle, recorded: agreed(list.map((t) => t.recorded)), warnings: [], averaged: list.map(asMember) } as Spectrum);
  }

  /** A second copy, to compare a trace before and after. */
  const twin = (t: Trace): Spectrum => {
    const { id: _, slot: __, color: ___, visible: ____, ...rest } = t;
    return { ...rest, name: `${t.name} (copy)`, ...(t.prep && { prep: { ...t.prep } }) } as Spectrum;
  };

  return {
    render,
    reset(): void {
      target = EVERY;
      notes = [];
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
