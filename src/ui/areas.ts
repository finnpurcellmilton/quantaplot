import type { Trace } from "../core/trace";
import { el } from "./dom";
import type { Tool } from "./measure";

/*
 * What somebody works on. Most tools are for everybody. A few are for one field, and would only be in the way of the
 * others, so they stand under "More tools" until the field is ticked, or until the data ask for them. None is ever
 * out of reach. A new field goes into AREAS, and what it needs into FOR.
 */

export type Area = "light" | "complexes" | "porous" | "solids" | "dots";

const AREAS: [Area, string][] = [
  ["light", "Dyes and luminescence"],
  ["complexes", "Metal complexes"],
  ["porous", "MOFs and zeolites"],
  ["solids", "Semiconductors and photocatalysts"],
  ["dots", "Quantum dots"],
];

/** The tools that are for some fields only, with those fields. All others are for everybody. */
const FOR: Partial<Record<Tool, Area[]>> = {
  stokes: ["light", "complexes", "dots"],
  yield: ["light", "complexes", "dots"],
  transfer: ["light", "dots"],
  gap: ["solids", "porous", "dots"],
  g: ["complexes", "dots"],
  dots: ["dots"],
};

const KEY = "quantaplot-areas";
let chosen: ReadonlySet<string> = new Set();
try {
  chosen = new Set((localStorage.getItem(KEY) ?? "").split(" ").filter((a) => AREAS.some(([k]) => k === a)));
} catch {
  // this browser doesn't let the page keep anything
}

const heard: (() => void)[] = [];
/** Do this whenever a field is ticked or unticked. */
export const onAreas = (work: () => void): void => void heard.push(work);

function choose(area: Area, on: boolean): void {
  chosen = new Set(AREAS.map(([a]) => a).filter((a) => (a === area ? on : chosen.has(a))));
  try {
    chosen.size ? localStorage.setItem(KEY, [...chosen].join(" ")) : localStorage.removeItem(KEY);
  } catch {
    // then it holds for this visit
  }
  for (const work of heard) work();
}

/** Do these data ask for a tool, whatever somebody works on? Nobody records a CD spectrum or a diffuse reflectance for nothing. */
function asked(tool: Tool, list: Trace[]): boolean {
  const has = (...kinds: Trace["kind"][]) => list.some((t) => kinds.includes(t.kind));
  if (tool === "yield") return has("emission");
  if (tool === "stokes") return has("emission") && has("absorption");
  if (tool === "gap") return has("reflectance");
  return tool === "g" && has("cd", "g");
}

/** Is this tool for some fields only? */
export const isSpecial = (tool: Tool): boolean => FOR[tool] !== undefined;
/** Does this tool stand with those for everybody, for these data? */
export const inSight = (tool: Tool, list: Trace[]): boolean => !FOR[tool] || FOR[tool].some((a) => chosen.has(a)) || asked(tool, list);

/** The fields, each with a box to tick. They can be on the page more than once, and agree. */
export function areaBoxes(title: string, ...more: (Node | string)[]): HTMLElement {
  const boxes = AREAS.map(([area, name]) => {
    const box = el("input", { type: "checkbox", checked: chosen.has(area), onchange: () => choose(area, box.checked) });
    onAreas(() => (box.checked = chosen.has(area)));
    return el("label", { className: "check" }, box, ` ${name}`);
  });
  return el("fieldset", { className: "areas" }, el("legend", {}, title), ...boxes, ...more);
}
