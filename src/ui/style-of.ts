import { curveName } from "../core/sweeps";
import type { Trace, TraceStyle } from "../core/trace";
import { choice, el, segment } from "./dom";

/* How one trace is drawn: its line, its points, the axis it is measured on, and its place in the order. */

export interface StyleHost {
  /** The width of the other lines, in points. */
  width(): string;
  redraw(): void;
  update(): void;
  /** Are the values of a table drawn as bars, and not as points? */
  bars(): boolean;
  /** Which axis it is on, or null where the plot has only one. */
  right(t: Trace): boolean | null;
  toRight(t: Trace, on: boolean): void;
  /** Can it go further up or down in the list? */
  can(t: Trace, by: -1 | 1): boolean;
  move(t: Trace, by: -1 | 1): void;
}

const SHAPES: [string, string][] = [["", "Automatic shape"], ["0", "\u25cf Circles"], ["1", "\u25a0 Squares"], ["2", "\u25b2 Triangles"], ["3", "\u25c6 Diamonds"]];

export function styleOf(t: Trace, host: StyleHost): HTMLElement {
  const set = (part: Partial<TraceStyle>) => {
    const all = Object.entries({ ...t.style, ...part }).filter(([, v]) => v !== undefined && v !== false);
    t.style = all.length ? Object.fromEntries(all) : undefined;
    host.redraw();
  };
  const s = t.style ?? {};
  const named = t.loop === undefined ? t.name : curveName(t.name);
  const line = choice([["", "Automatic line"], ["solid", "Solid"], ["dashed", "Dashed"], ["dotted", "Dotted"], ["dashdot", "Dash and dot"]], s.line ?? "", `Line of ${named}`, (v) => set({ line: (v || undefined) as TraceStyle["line"] }));
  const width = el("input", { type: "number", min: "0.25", max: "10", step: "0.25", value: s.width === undefined ? "" : String(s.width), placeholder: host.width() });
  width.setAttribute("aria-label", `Width of the line of ${named}, in points`);
  width.oninput = () => set({ width: Number(width.value) >= 0.1 ? Number(width.value) : undefined });
  const marks = choice([["", "Automatic"], ["line", "Line"], ["points", "Points"], ["both", "Points and line"]], s.marks ?? "", `Draw ${named} as`, (v) => set({ marks: (v || undefined) as TraceStyle["marks"] }));
  const shape = choice(SHAPES, s.shape === undefined ? "" : String(s.shape), `Points of ${named}`, (v) => set({ shape: v === "" ? undefined : Number(v) }));
  const check = (label: string, key: "hollow" | "shade") => {
    const c = el("input", { type: "checkbox", checked: s[key] === true });
    c.onchange = () => set({ [key]: c.checked || undefined });
    return el("label", { className: "check" }, c, ` ${label}`);
  };
  const step = (text: string, label: string, by: -1 | 1) => {
    const b = el("button", { type: "button", className: "quiet", disabled: !host.can(t, by), onclick: () => host.move(t, by) }, text);
    b.setAttribute("aria-label", label);
    b.dataset.step = `${t.id} ${by}`;
    return b;
  };
  const right = host.right(t);
  const fill = choice([["", "Filled"], ["tint", "Tinted, with an outline"], ["open", "Only an outline"], ["stripes", "Striped"]], s.fill ?? "", `Bars of ${named}`, (v) => set({ fill: (v || undefined) as TraceStyle["fill"] }));
  const axis = el("div", { className: "segments" }, segment("Left axis", right === false, () => host.toRight(t, false)), segment("Right axis", right === true, () => host.toRight(t, true)));
  const usual = el("button", { type: "button", className: "quiet", onclick: () => ((t.color = t.style = undefined), host.update()) }, "As it was");
  usual.setAttribute("aria-label", `Give ${named} its usual look back`);
  return el(
    "div", { className: "look" },
    ...(t.cells
      ? [el("div", { className: "line" }, ...(host.bars() ? [fill] : [shape, check("Hollow points", "hollow")]))]
      : [el("div", { className: "line" }, line, width, "pt"), el("div", { className: "line" }, marks, shape), el("div", { className: "line" }, check("Hollow points", "hollow"), check("Tint the area", "shade"))]),
    ...(right === null ? [] : [axis]),
    el("div", { className: "line" }, step("\u2191", `Move ${named} up`, -1), step("\u2193", `Move ${named} down`, 1), usual),
  );
}
