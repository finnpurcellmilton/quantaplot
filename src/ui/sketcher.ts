import { BOND, drawStructure, type Structure } from "../core/structure";
import { addAtom, atomAt, beside, bestAngle, bondAt, centre, chain, change, charge, EMPTY, extend, flip, join, merge, move, near, relabel, remove, ring, rotate, whole, zigzag, type Kind, type Sketch, type Target } from "../core/sketch";
import { build, complete, readStructure, tidied, type Chemistry } from "../readers/molecule";
import { el } from "./dom";
import { keysHere } from "./mac";

/** A place to draw a structure, in the style in which it is printed. */
export interface Sketcher {
  root: HTMLElement;
  /** Start from a structure, or from an empty page. */
  set(s: Structure | null): void;
  /** Put this in place of what is drawn, as a step that can be undone. */
  replace(s: Structure): void;
  structure(): Structure;
  focus(): void;
}

type Tool =
  | { does: "select" | "erase" | "chain" | "label" }
  | { does: "bond"; kind: Kind }
  | { does: "ring"; size: number; aromatic: boolean }
  | { does: "atom"; symbol: string }
  | { does: "charge"; by: number };

const polygon = (n: number, r = 7.2, from = -90) => Array.from({ length: n }, (_, k) => [10 + r * Math.cos(((from + (360 * k) / n) * Math.PI) / 180), 10 + r * Math.sin(((from + (360 * k) / n) * Math.PI) / 180)].map((v) => v.toFixed(1)).join(" "));
const closed = (n: number, from = -90) => `<path d="M${polygon(n, 7.2, from).join("L")}Z"/>`;
const ICONS = {
  select: '<path d="M5 3v12.5l3.3-3 2.2 4.8 2-.9-2.2-4.7H15z"/>',
  erase: '<path d="M7.5 16 3.6 12.1a1 1 0 0 1 0-1.4l6.9-6.9a1 1 0 0 1 1.4 0l4.6 4.6a1 1 0 0 1 0 1.4L10.3 16zM7 7.3l6 6M7.5 16H17"/>',
  undo: '<path d="M7.5 4 4 7.5 7.5 11M4 7.5h7.5a4.5 4.5 0 0 1 0 9H8"/>',
  redo: '<path d="M12.5 4 16 7.5 12.5 11M16 7.5H8.5a4.5 4.5 0 0 0 0 9H12"/>',
  single: '<path d="M4 14.5 16 5.5"/>',
  double: '<path d="M3.5 12.8 14.8 4.3M5.3 15.8l11.3-8.5"/>',
  triple: '<path d="M4 14.5 16 5.5M2.6 11.8l11.3-8.5M6.1 16.7l11.3-8.5"/>',
  wedge: '<path d="M3.5 15 15.4 4.2l2 3.2z" fill="currentColor"/>',
  hash: '<path d="m5.4 13.6.6 1M8 11.4l1.1 1.8M10.5 9.1l1.6 2.6M13 6.7l2.1 3.4M15.3 4.3l2.6 4.2"/>',
  wavy: '<path d="M3 15c.3-2.6 2-2.7 2.7-1.7s2.3.9 2.6-1.7 2-2.7 2.7-1.7 2.3.9 2.6-1.7 2-2.7 3.2-1.4"/>',
  chain: '<path d="m2 13 4-5 4 5 4-5 4 5"/>',
  benzene: `${closed(6)}<circle cx="10" cy="10" r="3.7"/>`,
  ring6: closed(6),
  ring5: closed(5),
  ring4: closed(4, -135),
  ring3: closed(3),
  ring7: closed(7),
  tidy: '<path d="M10 2.5v3M10 14.5v3M2.5 10h3M14.5 10h3M5 5l1.8 1.8M13.2 13.2 15 15M5 15l1.8-1.8M13.2 6.8 15 5"/>',
  across: '<path d="M10 3v14M7.5 6v8L2.5 14zM12.5 6v8l5 0z"/>',
  down: '<path d="M3 10h14M6 7.5h8L14 2.5zM6 12.5h8l0 5z"/>',
  turn: '<path d="M15.5 10a5.5 5.5 0 1 1-2-4.2M14 2.5v3.6h-3.6"/>',
  fit: '<path d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4"/>',
  clear: '<path d="M4 5.5h12M8 5.5V3.5h4v2M5.5 5.5l.7 11h7.6l.7-11M8.5 8.5v5M11.5 8.5v5"/>',
};
const icon = (name: keyof typeof ICONS) => `<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${ICONS[name]}</svg>`;

const GROUPS = ["OMe", "OH", "SH", "NH2", "NO2", "CN", "CF3", "CO2H", "CO2Me", "CHO", "SO3-", "NMe3+", "Me", "Et", "tBu", "Ph", "Boc", "Ts", "OTf", "PPh2", "R", "R1", "R2", "X"];
const DRAW = "Click for a bond, or drag to give it a direction. Click a bond to change it.";
const EDGE = 26;
/** Pixels to a bond when there is space enough. */
const USUAL = 38;

export function createSketcher(ocl: Chemistry, changed: (s: Structure) => void): Sketcher {
  let now: Sketch = EMPTY;
  let made: Structure = complete(ocl, [], []);
  let past: Sketch[] = [];
  let future: Sketch[] = [];
  let tool: Tool = { does: "bond", kind: { order: 1 } };
  const chosen = new Set<number>();
  /** What the pointer is over. */
  let over: { atom: number; bond: number; x: number; y: number } | null = null;
  const view = { k: USUAL, x: 0, y: 0 };

  const sheet = el("div", { className: "sheet", tabIndex: 0 });
  sheet.setAttribute("role", "application");
  const space = el("div", { className: "space" }, sheet);
  const hint = el("p", { className: "small hint" });
  const tools = el("div", { className: "sketch-tools" });
  const root = el("div", { className: "sketcher" }, tools, space, hint);

  /* ---------- the tools ---------- */

  const buttons: { button: HTMLButtonElement; tool: Tool; say: string }[] = [];
  const group = (label: string, ...list: HTMLElement[]) => {
    const g = el("div", { className: "group" }, ...list);
    g.setAttribute("role", "group");
    g.setAttribute("aria-label", label);
    tools.append(g);
  };
  const button = (label: string, look: string, click: () => void) => {
    const b = el("button", { type: "button", title: label, onclick: click });
    b.setAttribute("aria-label", label);
    if (look in ICONS) b.innerHTML = icon(look as keyof typeof ICONS);
    else b.textContent = look;
    return b;
  };
  const pick = (label: string, look: string, t: Tool, say: string) => {
    const b = button(label, look, () => {
      tool = t;
      if (t.does !== "select") chosen.clear();
      show();
    });
    buttons.push({ button: b, tool: t, say });
    return b;
  };
  const bond = (order: Kind["order"], stereo?: Kind["stereo"]): Tool => ({ does: "bond", kind: { order, stereo } });
  const undo = button(keysHere("Go back a step (Ctrl+Z)"), "undo", () => step(past, future));
  const redo = button(keysHere("Do it again (Ctrl+Y)"), "redo", () => step(future, past));
  group(
    "Edit",
    pick("Select and move", "select", { does: "select" }, "Drag to move an atom or bond, or around several to select them. Double-click selects the whole molecule."),
    pick("Rub out", "erase", { does: "erase" }, "Click or drag over what should go."),
    undo,
    redo,
  );
  group(
    "Bonds",
    pick("Single bond", "single", bond(1), DRAW),
    pick("Double bond", "double", bond(2), `${DRAW} On a double bond, it leaves open whether it is E or Z.`),
    pick("Triple bond", "triple", bond(3), DRAW),
    pick("Bond towards you", "wedge", bond(1, "up"), "Click or drag from the stereocentre. Click a wedge to turn it round."),
    pick("Bond away from you", "hash", bond(1, "down"), "Click or drag from the stereocentre. Click a wedge to turn it round."),
    pick("Wavy bond, either way", "wavy", bond(1, "wavy"), "For a stereocentre that is mixed or not known. Click or drag from it."),
    pick("Chain", "chain", { does: "chain" }, "Drag to draw a chain. The number of carbons shows at its end."),
  );
  const cycle = (size: number, aromatic = false): Tool => ({ does: "ring", size, aromatic });
  const ON = "Click an atom or a bond to join it on, or an empty place.";
  group("Rings", pick("Benzene ring", "benzene", cycle(6, true), ON), ...[6, 5, 4, 3, 7].map((n) => pick(`Ring of ${n}`, `ring${n}`, cycle(n), ON)));
  group("Atoms", ...["C", "N", "O", "S", "P", "F", "Cl", "Br", "I", "H"].map((s) => pick(s, s, { does: "atom", symbol: s }, `Click an atom to make it ${s}, or drag from an atom for a new one. You can also press the letter over an atom, with L for Cl and B for Br.`)));
  group(
    "Labels and charges",
    pick("Label or other element", "Abc", { does: "label" }, "Click an atom and type an element, or a group such as CO2H, OMe or Ph."),
    pick("Positive charge", "+", { does: "charge", by: 1 }, "Click an atom to make it more positive."),
    pick("Negative charge", "\u2212", { does: "charge", by: -1 }, "Click an atom to make it more negative."),
  );
  const some = () => (chosen.size > 1 ? chosen : new Set(now.atoms.keys()));
  group(
    "The whole drawing",
    button("Tidy up", "tidy", () => {
      commit(tidied(ocl, now));
      fit();
    }),
    button("Turn it by 30\u00b0", "turn", () => commit(rotate(now, some(), Math.PI / 6))),
    button("Turn it over, left to right", "across", () => commit(flip(now, some(), true))),
    button("Turn it over, top to bottom", "down", () => commit(flip(now, some(), false))),
    button("Fit it to the page", "fit", () => fit()),
    button("Clear", "clear", () => commit(EMPTY)),
  );

  /* ---------- drawing it ---------- */

  const px = (x: number, y: number): [number, number] => [x * view.k + view.x, y * view.k + view.y];
  const at = (e: PointerEvent | MouseEvent): [number, number] => {
    const b = sheet.getBoundingClientRect();
    return [(e.clientX - b.left - view.x) / view.k, (e.clientY - b.top - view.y) / view.k];
  };

  function fit(): void {
    const [w, h] = [sheet.clientWidth || 600, sheet.clientHeight || 360];
    const d = drawStructure(made, 1 / BOND);
    view.k = d.width ? Math.max(6, Math.min(USUAL, (w - 2 * EDGE) / d.width, (h - 2 * EDGE) / d.height)) : USUAL;
    const [ox, oy] = d.origin ?? [0, 0];
    view.x = (w - d.width * view.k) / 2 + ox * view.k;
    view.y = (h - d.height * view.k) / 2 + oy * view.k;
    show();
  }

  function zoom(by: number, x: number, y: number): void {
    const k = Math.min(Math.max(view.k * by, 6), 90);
    view.x = x - ((x - view.x) * k) / view.k;
    view.y = y - ((y - view.y) * k) / view.k;
    view.k = k;
    show();
  }

  const round = (v: number) => v.toFixed(1);
  const dot = (a: { x: number; y: number }, name: string, r = 0.34) => {
    const [x, y] = px(a.x, a.y);
    return `<circle class="${name}" cx="${round(x)}" cy="${round(y)}" r="${round(r * view.k)}"/>`;
  };
  const line = (a: [number, number], b: [number, number], name: string) => {
    const [p, q] = [px(...a), px(...b)];
    return `<path class="${name}" d="M${round(p[0])} ${round(p[1])}L${round(q[0])} ${round(q[1])}"/>`;
  };
  const place = (i: number, s = now): [number, number] => [s.atoms[i].x, s.atoms[i].y];

  /** The frame of what is selected, with a handle to turn it. */
  function frame(s = now): { box: [number, number, number, number]; handle: [number, number] } | null {
    if (chosen.size < 2) return null;
    const list = [...chosen].map((i) => px(...place(i, s)));
    const [x0, x1] = [Math.min(...list.map((p) => p[0])) - 14, Math.max(...list.map((p) => p[0])) + 14];
    const [y0, y1] = [Math.min(...list.map((p) => p[1])) - 14, Math.max(...list.map((p) => p[1])) + 14];
    return { box: [x0, y0, x1 - x0, y1 - y0], handle: [(x0 + x1) / 2, y0 > 24 ? y0 - 16 : y1 + 16] };
  }

  /** `shown` is what is on screen while something is dragged, before it becomes part of the drawing. */
  function show(shown: Sketch = now, more = ""): void {
    const same = shown.atoms.length === now.atoms.length && shown.bonds === now.bonds;
    // hydrogens don't change while something is only moved
    const s = shown === now ? made : same ? { ...made, atoms: made.atoms.map((a, i) => ({ ...a, x: shown.atoms[i].x, y: shown.atoms[i].y })) } : complete(ocl, shown.atoms, shown.bonds);
    const d = drawStructure(s, view.k / BOND);
    const [ox, oy] = d.origin ?? [0, 0];
    let under = "";
    for (const i of chosen) if (shown.atoms[i]) under += dot(shown.atoms[i], "chosen");
    for (const b of shown.bonds) if (chosen.has(b.a) && chosen.has(b.b)) under += line(place(b.a, shown), place(b.b, shown), "chosen");
    if (over && !drag) {
      if (over.atom >= 0) under += dot(now.atoms[over.atom], "over");
      else if (over.bond >= 0) under += line(place(now.bonds[over.bond].a), place(now.bonds[over.bond].b), "over");
    }
    for (const a of s.atoms) if (a.crowded) under += dot(a, "crowded", 0.42);
    const f = tool.does === "select" ? frame(shown) : null;
    if (f) more += `<rect class="frame" x="${round(f.box[0])}" y="${round(f.box[1])}" width="${round(f.box[2])}" height="${round(f.box[3])}"/><circle class="handle" cx="${round(f.handle[0])}" cy="${round(f.handle[1])}" r="6"/>`;
    if (over && !drag && tool.does === "ring") {
      // where the ring would go
      const next = ring(now, target(), tool.size, tool.aromatic);
      for (const b of next.bonds.slice(now.bonds.length)) more += line([next.atoms[b.a].x, next.atoms[b.a].y], [next.atoms[b.b].x, next.atoms[b.b].y], "ghost");
    }
    sheet.innerHTML = `<svg width="100%" height="100%" font-family="Arial, Helvetica, sans-serif" aria-hidden="true">${under}<g transform="translate(${round(view.x - ox)} ${round(view.y - oy)})">${d.svg}</g>${more}</svg>`; // drawStructure escapes its text
    for (const b of buttons) {
      const mine = JSON.stringify(b.tool) === JSON.stringify(tool);
      b.button.setAttribute("aria-pressed", String(mine));
      if (mine) hint.textContent = b.say;
    }
    const crowded = made.atoms.find((a) => a.crowded);
    hint.classList.toggle("bad", !!crowded);
    if (crowded) hint.textContent = `The ${crowded.symbol} in the red circle has too many bonds.`;
    undo.disabled = !past.length;
    redo.disabled = !future.length;
    sheet.setAttribute("aria-label", `Drawing${made.formula ? `, ${made.formula}` : ""}. Paste SMILES here, or use the tools with the mouse.`);
  }

  function refresh(): void {
    made = complete(ocl, now.atoms, now.bonds);
    for (const i of chosen) if (i >= now.atoms.length) chosen.clear();
    show();
    changed(made);
  }
  function commit(next: Sketch): void {
    if (next === now) return show();
    past.push(now);
    if (past.length > 200) past.shift();
    future = [];
    now = next;
    if (next.atoms.length < past.at(-1)!.atoms.length) chosen.clear();
    over = null;
    refresh();
  }
  function step(from: Sketch[], to: Sketch[]): void {
    const next = from.pop();
    if (!next) return;
    to.push(now);
    now = next;
    chosen.clear();
    over = null;
    refresh();
  }

  /* ---------- the pointer ---------- */

  type Drag =
    | { does: "move"; x: number; y: number; next: Sketch }
    | { does: "turn"; x: number; y: number; next: Sketch }
    | { does: "frame"; x: number; y: number; keep: Set<number> }
    | { does: "draw"; from: number; x: number; y: number; to?: { angle: number } | { atom: number } }
    | { does: "chain"; from: number; x: number; y: number; corners: [number, number][] }
    | { does: "erase"; next: Sketch };
  let drag: Drag | null = null;
  let start: [number, number] = [0, 0];

  const find = (x: number, y: number) => {
    // on a small drawing a finger or mouse still has to hit
    const slack = Math.max(1, 14 / view.k / 0.35);
    const atom = atomAt(now, x, y, Math.min(0.35 * slack, 0.5));
    return { atom, bond: atom < 0 ? bondAt(now, x, y, Math.min(0.24 * slack, 0.4)) : -1, x, y };
  };
  const target = (): Target => (over!.atom >= 0 ? { atom: over!.atom } : over!.bond >= 0 ? { bond: over!.bond } : { x: over!.x, y: over!.y });
  const hydrogens = (s: Sketch, i: number) => complete(ocl, s.atoms, s.bonds).atoms[i].h;
  const snap = (v: number) => (Math.round((v * 12) / Math.PI) * Math.PI) / 12;

  sheet.onpointerdown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    sheet.focus({ preventScroll: true });
    const [x, y] = at(e);
    start = [e.clientX, e.clientY];
    over = find(x, y);
    const { atom, bond } = over;
    sheet.setPointerCapture(e.pointerId);
    if (tool.does === "select") {
      const f = frame();
      const b = sheet.getBoundingClientRect();
      if (f && Math.hypot(e.clientX - b.left - f.handle[0], e.clientY - b.top - f.handle[1]) < 11) {
        drag = { does: "turn", x, y, next: now };
        return;
      }
      const hit = atom >= 0 ? [atom] : bond >= 0 ? [now.bonds[bond].a, now.bonds[bond].b] : [];
      if (!hit.length) {
        drag = { does: "frame", x, y, keep: new Set(e.shiftKey ? chosen : []) };
        if (!e.shiftKey) chosen.clear();
      } else {
        if (!hit.every((i) => chosen.has(i))) {
          if (!e.shiftKey) chosen.clear();
          for (const i of hit) chosen.add(i);
        } else if (e.shiftKey) for (const i of hit) chosen.delete(i);
        drag = { does: "move", x, y, next: now };
      }
    } else if (tool.does === "erase") {
      drag = { does: "erase", next: now };
      rub(x, y);
    } else if (tool.does === "chain") drag = { does: "chain", from: atom, x: atom < 0 ? x : now.atoms[atom].x, y: atom < 0 ? y : now.atoms[atom].y, corners: [] };
    else if (tool.does === "bond" || tool.does === "atom") drag = { does: "draw", from: atom, x: atom < 0 ? x : now.atoms[atom].x, y: atom < 0 ? y : now.atoms[atom].y };
    show(drag && "next" in drag ? drag.next : now);
  };

  /** Rub out what is under the pointer. It is one step to go back, however much was rubbed out. */
  function rub(x: number, y: number): void {
    if (drag?.does !== "erase") return;
    const s = drag.next;
    const atom = atomAt(s, x, y, 0.3);
    const bond = atom < 0 ? bondAt(s, x, y, 0.2) : -1;
    if (atom < 0 && bond < 0) return;
    drag.next = remove(s, new Set(atom < 0 ? [] : [atom]), new Set(bond < 0 ? [] : [bond]));
  }

  sheet.onpointermove = (e) => {
    const [x, y] = at(e);
    if (!drag) {
      const next = find(x, y);
      const same = over && over.atom === next.atom && over.bond === next.bond && tool.does !== "ring";
      over = next;
      if (!same) show();
      return;
    }
    const far = Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 5;
    if (drag.does === "erase") {
      rub(x, y);
      show(drag.next);
    } else if (!far) return;
    else if (drag.does === "move") {
      drag.next = move(now, chosen, x - drag.x, y - drag.y);
      show(drag.next);
    } else if (drag.does === "turn") {
      const c = centre(now, chosen);
      const by = Math.atan2(y - c[1], x - c[0]) - Math.atan2(drag.y - c[1], drag.x - c[0]);
      drag.next = rotate(now, chosen, e.shiftKey ? by : snap(by), c);
      show(drag.next);
    } else if (drag.does === "frame") {
      const [x0, x1, y0, y1] = [Math.min(x, drag.x), Math.max(x, drag.x), Math.min(y, drag.y), Math.max(y, drag.y)];
      chosen.clear();
      for (const i of drag.keep) chosen.add(i);
      now.atoms.forEach((a, i) => a.x >= x0 && a.x <= x1 && a.y >= y0 && a.y <= y1 && chosen.add(i));
      const [p, q] = [px(x0, y0), px(x1, y1)];
      show(now, `<rect class="lasso" x="${round(p[0])}" y="${round(p[1])}" width="${round(q[0] - p[0])}" height="${round(q[1] - p[1])}"/>`);
    } else if (drag.does === "chain") {
      const from = bondFrom(drag.from);
      drag.corners = zigzag(drag.x, drag.y, x, y, from);
      const all: [number, number][] = [[drag.x, drag.y], ...drag.corners];
      const [tx, ty] = px(...all.at(-1)!);
      const n = drag.corners.length + (drag.from < 0 ? 1 : 0);
      show(now, `${all.slice(1).map((c, k) => line(all[k], c, "ghost")).join("")}<text class="count" x="${round(tx + 10)}" y="${round(ty - 8)}">${n}</text>`);
    } else {
      const hit = atomAt(now, x, y, 0.4, drag.from);
      const v = e.shiftKey ? Math.atan2(y - drag.y, x - drag.x) : snap(Math.atan2(y - drag.y, x - drag.x));
      drag.to = hit >= 0 ? { atom: hit } : { angle: v };
      const end: [number, number] = hit >= 0 ? place(hit) : [drag.x + Math.cos(v), drag.y + Math.sin(v)];
      show(now, line([drag.x, drag.y], end, "ghost"));
    }
  };
  /** Direction of the first bond of an atom, if it has any. */
  const bondFrom = (i: number): number | undefined => {
    const j = near(now, i)[0];
    return j === undefined ? undefined : Math.atan2(now.atoms[j].y - now.atoms[i].y, now.atoms[j].x - now.atoms[i].x);
  };

  sheet.onpointerup = (e) => {
    if (e.button !== 0) return;
    const d = drag;
    drag = null;
    const [x, y] = at(e);
    if (!d) return click(e);
    if (d.does === "move" || d.does === "turn") {
      if (d.next === now) return show();
      const joined = merge(d.next);
      if (joined !== d.next) chosen.clear();
      commit(joined);
    } else if (d.does === "frame") show();
    else if (d.does === "erase") commit(d.next);
    else if (d.does === "chain") {
      if (!d.corners.length) return show();
      const from = d.from < 0 ? addAtom(now, d.x, d.y, "C") : now;
      commit(chain(from, d.from < 0 ? now.atoms.length : d.from, d.corners));
    } else if (!d.to) click(e);
    else {
      const symbol = tool.does === "atom" ? tool.symbol : "C";
      const kind: Kind = tool.does === "bond" ? tool.kind : { order: 1 };
      const base = d.from < 0 ? addAtom(now, d.x, d.y, "C") : now;
      const from = d.from < 0 ? now.atoms.length : d.from;
      commit("atom" in d.to ? join(base, from, d.to.atom, kind) : extend(base, from, d.to.angle, kind, symbol));
    }
    over = find(x, y);
    show();
  };
  sheet.onpointercancel = () => {
    drag = null;
    refresh();
  };
  sheet.onpointerleave = () => {
    if (drag) return;
    over = null;
    show();
  };

  function click(e: PointerEvent): void {
    const [x, y] = at(e);
    over = find(x, y);
    const { atom, bond } = over;
    if (tool.does === "ring") commit(ring(now, target(), tool.size, tool.aromatic));
    else if (tool.does === "charge") {
      if (atom >= 0) commit(charge(now, atom, tool.by));
    } else if (tool.does === "label") {
      if (atom >= 0) ask(atom, now);
      else if (bond < 0) ask(now.atoms.length, addAtom(now, x, y, "C"));
    } else if (tool.does === "atom") {
      if (atom >= 0) commit(relabel(now, atom, tool.symbol, hydrogens));
      else if (bond < 0) commit(addAtom(now, x, y, tool.symbol));
    } else if (tool.does === "bond") {
      if (atom >= 0) commit(extend(now, atom, bestAngle(now, atom, tool.kind.order), tool.kind));
      else if (bond >= 0) commit(change(now, bond, tool.kind));
      else commit(extend(addAtom(now, x, y, "C"), now.atoms.length, -Math.PI / 6, tool.kind));
    }
    over = find(x, y);
    show();
  }

  sheet.ondblclick = (e) => {
    if (tool.does !== "select") return;
    const { atom, bond } = find(...at(e));
    const i = atom >= 0 ? atom : bond >= 0 ? now.bonds[bond].a : -1;
    if (i < 0) return;
    chosen.clear();
    for (const k of whole(now, i)) chosen.add(k);
    show();
  };
  sheet.addEventListener(
    "wheel",
    (e) => {
      if (!e.ctrlKey && !e.metaKey) return; // the page scrolls
      e.preventDefault();
      const b = sheet.getBoundingClientRect();
      zoom(Math.exp(-e.deltaY / 400), e.clientX - b.left, e.clientY - b.top);
    },
    { passive: false },
  );

  /* ---------- labels ---------- */

  function ask(i: number, s: Sketch): void {
    const [x, y] = px(s.atoms[i].x, s.atoms[i].y);
    const a = s.atoms[i];
    const box = el("input", { type: "text", className: "label", value: a.symbol === "C" && !a.custom ? "" : a.symbol, maxLength: 24, spellcheck: false });
    box.setAttribute("aria-label", "Element or group for this atom");
    box.setAttribute("list", "sketch-groups");
    const list = el("datalist", { id: "sketch-groups" }, ...GROUPS.map((g) => new Option(g)));
    Object.assign(box.style, { left: `${Math.min(Math.max(x - 45, 4), sheet.clientWidth - 100)}px`, top: `${Math.min(Math.max(y - 17, 4), sheet.clientHeight - 40)}px` });
    let done = false;
    const end = (keep: boolean) => {
      if (done) return;
      done = true;
      box.remove();
      list.remove();
      if (keep && (box.value.trim() || i < now.atoms.length)) commit(relabel(s, i, box.value, hydrogens));
      else show();
      sheet.focus({ preventScroll: true });
    };
    box.onkeydown = (e) => {
      e.stopPropagation();
      if (e.key === "Enter" || e.key === "Escape") {
        e.preventDefault();
        end(e.key === "Enter");
      }
    };
    box.onblur = () => end(true);
    space.append(box, list);
    box.focus();
    box.select();
  }

  /* ---------- the keyboard ---------- */

  const LETTERS: Record<string, string> = { c: "C", n: "N", o: "O", s: "S", p: "P", f: "F", h: "H", i: "I", l: "Cl", b: "Br", r: "R" };
  sheet.onkeydown = (e) => {
    const k = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      if (k === "z") step(...((e.shiftKey ? [future, past] : [past, future]) as [Sketch[], Sketch[]]));
      else if (k === "y") step(future, past);
      else if (k === "a") {
        tool = buttons[0].tool;
        for (const i of now.atoms.keys()) chosen.add(i);
        show();
      } else return;
      e.preventDefault();
      return;
    }
    if (e.altKey) return;
    const { atom, bond } = over ?? { atom: -1, bond: -1 };
    if (e.key === "Delete" || e.key === "Backspace") {
      if (chosen.size) commit(remove(now, chosen));
      else if (atom >= 0) commit(remove(now, new Set([atom])));
      else if (bond >= 0) commit(remove(now, new Set(), new Set([bond])));
    } else if (atom >= 0 && LETTERS[k]) commit(relabel(now, atom, LETTERS[k], hydrogens));
    else if (atom >= 0 && (k === "+" || k === "-")) commit(charge(now, atom, k === "+" ? 1 : -1));
    else if (atom >= 0 && k === "a") commit(ring(now, { atom }, 6, true));
    else if (atom >= 0 && /^[123]$/.test(k)) commit(extend(now, atom, bestAngle(now, atom, Number(k) as Kind["order"]), { order: Number(k) as Kind["order"] }));
    else if (atom >= 0 && e.key === "Enter") ask(atom, now);
    else if (bond >= 0 && /^[123]$/.test(k)) commit(join(now, now.bonds[bond].a, now.bonds[bond].b, { order: Number(k) as Kind["order"] }));
    else if (bond >= 0 && "whya".includes(k) && k.length === 1) commit(k === "a" ? ring(now, { bond }, 6, true) : change(now, bond, { order: 1, stereo: ({ w: "up", h: "down", y: "wavy" } as const)[k as "w"] }));
    else return;
    e.preventDefault();
    if (over) over = find(over.x, over.y);
    show();
  };
  sheet.addEventListener("copy", (e) => {
    if (!now.atoms.length) return;
    const part = chosen.size ? remove(now, new Set([...now.atoms.keys()].filter((i) => !chosen.has(i)))) : now;
    const m = build(ocl, part.atoms, part.bonds);
    part.atoms.forEach((_, i) => m.setAtomMapNo(i, 0, false));
    e.clipboardData!.setData("text/plain", m.toIsomericSmiles());
    e.preventDefault();
  });
  sheet.addEventListener("paste", (e) => {
    const text = e.clipboardData?.getData("text/plain") ?? "";
    if (!text.trim()) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      const s = readStructure(ocl, text);
      commit(beside(now, s));
      fit();
    } catch (error) {
      hint.textContent = (error as Error).message;
    }
  });

  let size = "";
  new ResizeObserver(() => {
    const next = `${sheet.clientWidth} ${sheet.clientHeight}`;
    if (next === size || !sheet.clientWidth) return;
    size = next;
    fit();
  }).observe(sheet);
  show();

  return {
    root,
    replace(s) {
      chosen.clear();
      commit({ atoms: s.atoms, bonds: s.bonds });
      fit();
    },
    set(s) {
      past = [];
      future = [];
      now = s ? { atoms: s.atoms.map((a) => ({ ...a })), bonds: s.bonds.map((b) => ({ ...b })) } : EMPTY;
      chosen.clear();
      over = null;
      refresh();
      fit();
    },
    structure: () => made,
    focus: () => sheet.focus({ preventScroll: true }),
  };
}
