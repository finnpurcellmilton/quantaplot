/** How a table was read, and reading it again the way that the user says. */

import { withScans } from "../core/scan";
import { setPrep } from "../core/prepare";
import { firstWays } from "../core/sweeps";
import type { Spectrum } from "../core/types";
import { groupOf } from "../core/units";
import { openFile, readPasted } from "../readers";
import { type Leaf, leavesOf, leavesOfText, readBy, wayFor } from "../readers/byhand";
import { sheetAsIs } from "../readers/table";
import { chooseTraces } from "./choose";
import { el } from "./dom";
import { askHow, forgetFor } from "./reading";
import type { Trace } from "../core/trace";
import { setGroup } from "./figure";
import { update } from "./list";
import { inGroup, now, UNIT_NAME } from "./now";
import { add } from "./opening";
import { problem } from "./pages";
import { goAlong } from "./panels";
import { anything, chooseScale, filled, firstGroup } from "./scale";

/** A file that is open, to be read again. */
export interface Source {
  name: string;
  bytes(): Promise<Uint8Array>;
  /** Does it hold lines or sheets that can be read by hand? */
  table?: boolean;
}
/** They stay as long as the page does. */
export const files = new Map<number, Source>();
export const leavesFrom = async (f: Source, bytes: Uint8Array): Promise<Leaf[] | null> => (f.name === PASTED ? leavesOfText(new TextDecoder().decode(bytes), "Pasted") : leavesOf(bytes, f.name).catch(() => null));
export const PASTED = "what you pasted";
export const sourceOf = (f: Source): string => (f.name === PASTED ? "Pasted" : f.name);

/** Tell that a file couldn't be read, with a way to say how it should be. */
export function unread(text: string, file: number): void {
  const p = problem(text);
  const b = el("button", { type: "button", className: "undo", onclick: async () => (await sayHow(file)) && p.remove() }, "Say how to read it");
  p.querySelector("span")!.append(" ", b);
}

/** Show how a file was read, and read it again as the user says. */
async function sayHow(file: number): Promise<boolean> {
  const f = files.get(file)!;
  let bytes: Uint8Array;
  try {
    bytes = await f.bytes();
  } catch {
    problem(`${f.name} can't be read any more. It was moved or changed since you opened it. Open it again.`);
    return false;
  }
  const leaves = await leavesFrom(f, bytes);
  if (!leaves) {
    problem(`${f.name} holds no table that can be read by hand.`);
    return false;
  }
  const from = (n: number) => now.traces.filter((t) => t.opened?.file === n);
  const mine = from(file);
  const ending = (s: string) => /\.[^.]*$/.exec(s.toLowerCase())?.[0];
  const others = [...files].filter(([n, o]) => n !== file && o.table && o.name !== PASTED && ending(o.name) === ending(f.name) && from(n).length);
  const guessed = mine.find((t) => t.xUnitGuessed);
  const remarks = [...(guessed ? [`The file doesn't say what the positions are. ${UNIT_NAME[guessed.xUnit] === "unknown" ? "They aren\u2019t known" : `${UNIT_NAME[guessed.xUnit]} was a guess`}.`] : []), ...mine.flatMap((t) => t.warnings)];
  const said = await askHow({ leaves, file: f.name, source: sourceOf(f), now: firstWays(mine), remarks, said: mine.some((t) => t.opened?.said), others: others.length, unitName: (u) => UNIT_NAME[u] });
  if (!said) return false;
  if (said === "auto") {
    forgetFor(leaves, f.name);
    const o = f.name === PASTED ? readPasted(new TextDecoder().decode(bytes)) : await openFile(bytes, f.name);
    const some = "traces" in o ? o.traces : "collection" in o ? (await chooseTraces(f.name, o.collection)).some : [];
    if (!some.length) return false;
    readAgain(file, mine, some);
  } else {
    // a table that lies on its side is there as it stands too, and either takes the place of the other
    const sheet = leaves[said.way.leaf].title;
    const same = (s?: string) => !s || !sheet || s === sheet || sheetAsIs(s) === sheet || s === sheetAsIs(sheet);
    readAgain(file, mine.filter((t) => same(t.at?.sheet)), said.traces, "now");
    if (said.also && said.kept) {
      const strange: string[] = [];
      for (const [n, o] of others) {
        const more = await o.bytes().then((b) => leavesFrom(o, b)).catch(() => null);
        const same = more && wayFor(more, o.name, [said.kept])?.flatMap((w) => readBy(more, w, o.name));
        if (same?.length) readAgain(n, from(n), same, "now");
        else strange.push(o.name);
      }
      if (strange.length) problem(`Not like ${f.name}, and left as ${strange.length > 1 ? "they were" : "it was"}: ${strange.slice(0, 5).join(", ")}${strange.length > 5 ? ` and ${strange.length - 5} more` : ""}.`);
    }
  }
  if (!filled() && anything()) setGroup(firstGroup());
  now.unsaved = true;
  update();
  return true;
}

/** Put traces that were read again in the place of those that were there, with their looks and the names that the user gave them. */
function readAgain(file: number, old: Trace[], fresh: Spectrum[], said?: "now"): void {
  const key = (t: Trace) => [t.at?.sheet, t.at?.from, t.at?.y, t.down, t.cycle].join("|");
  // spectra one below the other stand in the same columns, and take turns
  const had = new Map<string, Trace[]>();
  for (const t of old) had.set(key(t), [...(had.get(key(t)) ?? []), t]);
  const first = now.traces.findIndex((t) => old.includes(t));
  now.traces = now.traces.filter((t) => !old.includes(t));
  const count = now.traces.length;
  add(withScans(fresh));
  const mine = now.traces.splice(count);
  for (const t of mine) {
    const was = had.get(key(t))?.shift();
    const name = t.name;
    if (was) {
      const renamed = was.opened && was.name !== was.opened.name;
      now.onRight.delete(t.id);
      Object.assign(t, { id: was.id, visible: was.visible, ...(was.slot !== undefined && groupOf(was) === groupOf(t) && { slot: was.slot }), ...(was.color && { color: was.color }), ...(was.style && { style: was.style }), ...(renamed && { name: was.name }) });
      // what was done to the readings still makes sense if they are of the same kind
      if (was.prep && was.kind === t.kind && was.xUnit === t.xUnit && was.yUnit === t.yUnit) setPrep(t, was.prep);
    }
    t.opened = { file, batch: old[0]?.opened?.batch ?? file, name, ...(said && { said }) };
  }
  now.traces.splice(first < 0 ? count : first, 0, ...mine);
  chooseScale();
  // a panel that showed some of the old ones, none of which is left, shows what this one does
  for (const { state } of now.panels) {
    if (!state || !old.some((t) => state.visible.has(t.id)) || mine.some((t) => state.visible.has(t.id))) continue;
    for (const t of mine) if (t.visible) state.visible.add(t.id);
  }
  for (const kind of new Set(old.map(groupOf))) goAlong(mine, kind);
}

/** Traces of a file that something was guessed about, left out of, or said about by the user. */
const inDoubt = (t: Trace): boolean => t.xUnitGuessed === true || t.warnings.length > 0 || t.opened?.said !== undefined || (t.kind === "other" && !t.yTitle && !t.cells);

/** The way to the window that shows how a file was read, in the row of its first trace in the list. */
export function readingOf(t: Trace, always = false): HTMLElement | null {
  const file = t.opened && files.get(t.opened.file);
  if (!file?.table || t.cells) return null;
  const mine = inGroup().filter((o) => o.opened?.file === t.opened!.file);
  if (!always && (mine[0] !== t || !mine.some(inDoubt))) return null;
  const b = el("button", { type: "button", className: "quiet", onclick: () => void sayHow(t.opened!.file) }, "How it was read");
  b.setAttribute("aria-label", `How ${file.name} was read`);
  if (always) return b;
  return el("p", { className: "small done" }, ...(t.opened!.said === "before" ? ["Read the way you set for files like this. "] : []), b);
}
