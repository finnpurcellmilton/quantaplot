/** The whole of the figure as one object, for saved work, undo and drafts, and putting it back. */

import type { Normalise } from "../core/process";
import { couldWide } from "../core/units";
import type { Plot, Work } from "../core/work";
import { ownCrystals, setCrystals } from "./book";
import { finishDrawing } from "./figure";
import { forgetAlso, update } from "./list";
import { inGroup, NEW_WORK, NEWER, now, OWN_CONTROLS, select, several, SHARED_CONTROLS } from "./now";
import { pageNow, problem, turn } from "./pages";
import { controlsNow, each, leavePanel, type PanelState, setControls } from "./panels";
import { anything, filled, firstGroup } from "./scale";
import { style } from "./styling";
import { chemistry, measure, micrographs, notes, structures, writeup } from "./tools";

export function snapshot(): Work {
  const pieces = chemistry.save();
  return { ...(pieces && { chemistry: { ...pieces, shown: pageNow() === "chemistry" } }), ...figureWork() };
}

export function figureWork(): Work {
  // the caption is written anew with the drawing, and would be a change of its own if that came later
  finishDrawing();
  return {
    traces: now.traces.map((t) => ({ ...t })),
    pictures: micrographs.all().map((p) => ({ ...p })),
    ...plotNow(true),
    ...(ownCrystals().length && { crystals: ownCrystals() }),
    text: structuredClone(writeup.save()),
    name: now.workName,
    ...(several() && { panels: each((i) => ({ ...plotNow(false), wide: now.panels[i].wide, ...(i && now.panels[i].inset && { inset: now.panels[i].inset }), visible: now.traces.filter((t) => t.visible).map((t) => t.id) })), active: now.active, whole: now.whole }),
  };
}

/** The settings of the panel at hand, for saving. The rest of the figure's settings go with the one on screen. */
const plotNow = (first: boolean): Plot => ({
  controls: { ...(now.borrowed ?? controlsNow(OWN_CONTROLS)), ...(first && controlsNow(SHARED_CONTROLS)) },
  view: { group: now.group, unit: now.unit, range: now.range, normalise: now.normalise, normaliseChosen: now.normaliseChosen, aside: now.kept ?? undefined, ...(Object.keys(now.heights).length && { heights: now.heights }), ...(now.onRight.size && { right: [...now.onRight] }), ...(now.gap && { gap: now.gap }), ...(Object.keys(now.parked).length && { parked: now.parked }) },
  notes: notes.save((on) => !on.startsWith("image ") || micrographs.all().some((p) => p.id === Number(on.split(" ")[1]))),
  structures: structures.save(),
  measure: structuredClone(measure.save(first)),
  ...(micrographs.count() && { micrograph: micrographs.save(first) }),
});

/** Put saved settings on the page. Afterwards they are those of the panel on screen. */
async function restorePlot(p: Plot): Promise<void> {
  setControls({ ...NEWER, xlog: couldWide(p.view.unit), ...p.controls });
  ({ group: now.group, unit: now.unit, range: now.range, normaliseChosen: now.normaliseChosen, gap: now.gap } = p.view);
  [now.heights, now.onRight, now.halfGap, now.parked] = [p.view.heights ?? {}, new Set(p.view.right), ["", ""], p.view.parked ?? {}];
  notes.load(p.notes);
  now.normalise = [...select("norm").options].some((o) => o.value === p.view.normalise) ? (p.view.normalise as Normalise) : "none";
  if (anything() && !filled()) {
    now.group = firstGroup();
    now.unit = inGroup()[0]?.xUnit ?? "other";
    now.range = undefined;
  }
  await structures.load(p.structures);
  measure.load(p.measure);
  micrographs.load(p.micrograph);
  now.kept = measure.tool() ? (p.view.aside ?? null) : null;
}

export async function restoreWork(w: Work): Promise<void> {
  now.restoring = true;
  try {
    await restoreFigure(w);
  } finally {
    now.restoring = false;
  }
  const { chemistry: pieces } = w;
  await chemistry.load(pieces).catch(() => void problem("The equations and structures couldn't be restored."));
  turn(pieces && (pieces.shown || !anything()) ? "chemistry" : "figure");
  update();
  now.unsaved = false;
}

/** Put a figure back that was removed. The equations on the other page stay as they are, since they may have changed by now. */
export const bringBack = (before: Work): Promise<void> => restoreWork({ ...before, chemistry: snapshot().chemistry });

export async function restoreFigure(w: Work): Promise<void> {
  forgetAlso();
  measure.reset();
  micrographs.reset();
  micrographs.give(w.pictures);
  setCrystals(w.crystals ?? []);
  [now.panels, now.active, now.whole, now.kept] = [[], 0, false, null];
  now.traces = w.traces;
  now.nextId = Math.max(now.nextId, ...now.traces.map((t) => t.id + 1));
  now.workName = w.name ?? NEW_WORK;
  try {
    // the other panels first, so that the one that was on screen ends up there
    const states: PanelState[] = [];
    const seen = new Set(now.traces.filter((t) => t.visible).map((t) => t.id));
    for (const p of w.panels ?? []) {
      for (const t of now.traces) t.visible = p.visible.includes(t.id);
      await restorePlot(p);
      states.push(leavePanel());
    }
    if (states.length > 1) {
      now.panels = states.map((state, i) => ({ wide: w.panels![i].wide, state, ...(i && w.panels![i].inset && { inset: w.panels![i].inset }) }));
      now.active = Math.min(Math.max(w.active ?? 0, 0), now.panels.length - 1);
    }
    for (const t of now.traces) t.visible = seen.has(t.id);
    await restorePlot(w);
    now.whole = several() && w.whole === true;
    now.wideNow = now.panels[now.active]?.wide ?? false;
    now.styled = style().join();
    writeup.load(w.text);
  } catch {
    measure.reset();
    problem("The traces were restored, but not everything that was set on them.");
  }
}

/** All of the figure as it is, apart from the numbers of the traces and pictures, which are never changed in place. */
export function apart<T>(v: T): T {
  if (Array.isArray(v)) return v.map(apart) as T;
  if (typeof v !== "object" || v === null || Object.getPrototypeOf(v) !== Object.prototype) return v;
  return Object.fromEntries(Object.entries(v).map(([k, o]) => [k, apart(o)])) as T;
}
