import type { Box } from "../core/figure";
import type { Board, FigureNote, NoteKind, Spot } from "../core/notes";
import { brightness } from "../core/palette";
import type { XUnit } from "../core/types";
import { convertX, isAngle, isPhoton, isTime } from "../core/units";
import type { StoredNote } from "../core/work";
import { say } from "./aloud";
import { choice, el } from "./dom";

export interface NoteItem extends StoredNote {
  id: number;
  /** The heights it had when the traces were scaled in other ways, for when they are scaled like that again. */
  known?: Record<string, (number | undefined)[]>;
}

export interface NotesHost {
  redraw(): void;
  /** Draw nothing but the figure again, while something on it moves. */
  quick(): void;
  /** The list changed. */
  changed(): void;
  /** Hide the readout, which would sit on top of a note being moved. */
  quiet(): void;
  /** Which kind of plot is on screen, or which picture. A note stays on the kind of plot that it was made for. */
  plot(): string;
  /** Is it a picture, and not a plot? */
  picture(): boolean;
  unit(): XUnit;
  /** Of the X-rays that angles are given for, in \u00c5. */
  wave(): number;
  /** How the traces are scaled. Heights only mean the same while this stays the same. */
  scale(): string;
  letterPt(): number;
  /** The middle of the place where a box of this size covers least, in points. */
  free(width: number, height: number): [number, number] | null;
  /** The highest point in view, in points. */
  summit(): [number, number] | null;
}

const NAMES: Record<NoteKind, string> = { text: "Text", arrow: "Arrow", box: "Box", ring: "Circle", part: "Shaded part", upright: "Vertical line", level: "Horizontal line" };
/** Those that say something about a value on an axis, which a picture doesn't have. */
const ON_AXES: ReadonlySet<NoteKind> = new Set(["part", "upright", "level"]);
/** Those with two corners. */
const cornered = (k: NoteKind) => k === "box" || k === "ring";
/** Which places move, along and up, when a handle of a box or circle is dragged: two corners as they were drawn, all of it, and the other two. */
const CORNERS: Record<number, [number, number]> = { 0: [0, 0], 1: [1, 1], 3: [0, 1], 4: [1, 0] };

const sameAxis = (a: XUnit, b: XUnit) => a === b || (isPhoton(a) && isPhoton(b)) || (isTime(a) && isTime(b)) || (isAngle(a) && isAngle(b));

export function createNotes(host: NotesHost) {
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const paper = $("paper");
  let items: NoteItem[] = [];
  let nextId = 1;
  let geometry: Board | null = null;
  let grips: { key: string; item: NoteItem; end: number; at: HTMLElement }[] = [];
  /** Those in the list. */
  let listed: NoteItem[] = [];

  /** Those on the plot that is on screen, whose axis can show them. */
  const here = () => items.filter((n) => n.on === host.plot() && sameAxis(n.unit, host.unit()));
  const across = (n: NoteItem, x: number) => (n.unit === host.unit() ? x : convertX(x, n.unit, host.unit(), host.wave()));
  const back = (n: NoteItem, x: number) => (n.unit === host.unit() ? x : convertX(x, host.unit(), n.unit, host.wave()));
  const title = (n: NoteItem) => (n.text.trim() ? `${NAMES[n.kind].toLowerCase()} \u201c${n.text.trim().split("\n")[0].replace(/[_^]\{([^{}]*)\}/g, "$1")}\u201d` : NAMES[n.kind].toLowerCase());

  /** The value that a place stands at, if it's known for the way the traces are scaled now. */
  const heightAt = (n: NoteItem, k: number, scale: string) => (n.scale === scale ? n.at[k].y : n.known?.[scale]?.[k]);

  function drawn(): FigureNote[] {
    const scale = host.scale();
    const picture = host.picture();
    return here().map((n) => ({
      kind: n.kind,
      text: n.text,
      color: n.color,
      // on the greys of a picture, bright letters have a dark rim and dark ones a bright rim
      light: picture && brightness(n.color ?? "#ffffff") > 0.2,
      size: (host.letterPt() * n.size) / 100,
      heads: n.heads,
      dashed: n.dashed,
      at: n.at.map((s, k) => {
        const y = heightAt(n, k, scale);
        return { x: across(n, s.x), ...(y !== undefined ? { y } : { share: s.share ?? 0.5 }) };
      }),
    }));
  }

  /* ---------- the list ---------- */

  const number = (value: number) => String(Number(value.toPrecision(5)));

  function list(): void {
    const mine = (listed = here());
    $("note-list").replaceChildren(
      ...mine.map((n) => {
        const words = el("textarea", { rows: Math.min(3, n.text.split("\n").length), value: n.text, placeholder: n.kind === "text" ? "Text" : "Name, if you like", className: "name" });
        words.setAttribute("aria-label", `Text of the ${NAMES[n.kind].toLowerCase()}`);
        words.oninput = () => {
          n.text = words.value;
          words.rows = Math.min(3, n.text.split("\n").length);
          host.redraw();
        };
        const color = el("input", { type: "color", value: n.color ?? (n.kind === "part" ? "#5b7fa8" : host.picture() ? "#ffffff" : "#191919") });
        color.setAttribute("aria-label", `Colour of the ${title(n)}`);
        color.oninput = () => {
          n.color = color.value;
          host.redraw();
        };
        const remove = el("button", { type: "button", className: "remove", onclick: () => take(n) }, "\u00d7");
        remove.setAttribute("aria-label", `Remove the ${title(n)}`);

        const size = el("input", { type: "range", min: "50", max: "250", step: "5", value: String(n.size) });
        size.setAttribute("aria-label", `Size of the letters of the ${title(n)}`);
        const letters = el("span", {});
        const tell = () => (letters.textContent = `${((host.letterPt() * n.size) / 100).toFixed(1)} pt`);
        tell();
        size.oninput = () => {
          n.size = Number(size.value);
          tell();
          host.redraw();
        };

        const more: HTMLElement[] = [];
        if (n.kind === "arrow") more.push(choice([["end", "One point"], ["both", "Two points"], ["none", "No point"]], n.heads, `Points of the ${title(n)}`, (v) => ((n.heads = v as NoteItem["heads"]), host.redraw())));
        if (n.kind !== "text" && n.kind !== "part") {
          const dashed = el("input", { type: "checkbox", checked: n.dashed });
          dashed.onchange = () => ((n.dashed = dashed.checked), host.redraw());
          more.push(el("label", { className: "check" }, dashed, " Dashed"));
        }
        // a place typed in is exact, where one dragged to isn't
        const box = (k: number, label: string) => {
          const i = el("input", { type: "number", step: "any", value: number(n.kind === "level" ? (n.at[k].y ?? NaN) : across(n, n.at[k].x)) });
          i.setAttribute("aria-label", `${label} of the ${title(n)}`);
          i.dataset.place = `${n.id} ${k}`;
          i.onchange = () => {
            const v = Number(i.value);
            if (i.value === "" || !Number.isFinite(v)) return;
            if (n.kind === "level") {
              n.at[k] = { x: n.at[k].x, y: v, share: n.at[k].share };
              n.scale = host.scale();
              n.known = undefined;
            } else n.at[k].x = back(n, v);
            host.redraw();
          };
          return i;
        };
        const places = n.kind === "part" ? ["From", box(0, "Beginning"), "to", box(1, "End")] : n.kind === "upright" || n.kind === "level" ? ["At", box(0, "Place")] : [];
        return el("li", {}, words, color, remove, el("div", { className: "more" }, size, letters), ...(places.length || more.length ? [el("div", { className: "more" }, ...places, ...more)] : []));
      }),
    );
    offer();
  }

  /** The buttons that add one. */
  function offer(): void {
    for (const b of $("note-kinds").children as Iterable<HTMLButtonElement>) {
      b.disabled = geometry === null;
      b.hidden = host.picture() && ON_AXES.has(b.dataset.kind as NoteKind);
    }
  }

  /** The numbers in the list, after something was dragged. */
  function tellPlaces(): void {
    for (const i of $("note-list").querySelectorAll<HTMLInputElement>("[data-place]")) {
      const [id, k] = i.dataset.place!.split(" ").map(Number);
      const n = items.find((q) => q.id === id);
      const v = n && (n.kind === "level" ? n.at[k].y : across(n, n.at[k].x));
      if (v !== undefined && document.activeElement !== i) i.value = number(v);
    }
  }

  function take(n: NoteItem): void {
    items = items.filter((o) => o !== n);
    say(`The ${title(n)} is removed.`);
    host.changed();
  }

  /* ---------- adding one ---------- */

  const spot = (g: Board, [x, y]: [number, number]): Spot => ({ x: g.toX(x), ...(g.toY && { y: g.toY(y) }), share: (g.bottom - y) / (g.bottom - g.top) });

  function add(kind: NoteKind): void {
    const g = geometry;
    if (!g) return;
    const [w, h] = [g.right - g.left, g.bottom - g.top];
    const middle: [number, number] = [g.left + w / 2, g.top + h / 2];
    const picture = host.picture();
    let at: [number, number][];
    if (picture) {
      // each one a little further down than the one before, so that they don't hide each other
      const side = Math.min(w, h);
      const by = ((here().length % 6) - 1) * side * 0.06;
      const [x, y] = [middle[0] + by, middle[1] + by];
      at = kind === "text" ? [[x, y - side * 0.25]] : kind === "arrow" ? [[x - side * 0.2, y - side * 0.2], [x - side * 0.03, y - side * 0.03]] : [[x - side * 0.14, y - side * 0.14], [x + side * 0.14, y + side * 0.14]];
    } else if (cornered(kind)) {
      const [x, y] = host.summit() ?? middle;
      const [a, b] = [Math.min(Math.max(x, g.left + w * 0.1), g.right - w * 0.1), Math.min(Math.max(y, g.top + h * 0.13), g.bottom - h * 0.13)];
      at = [[a - w * 0.08, b - h * 0.11], [a + w * 0.08, b + h * 0.11]];
    } else if (kind === "text") at = [host.free(host.letterPt() * 3, host.letterPt() * 1.4) ?? middle];
    else if (kind === "arrow") {
      // at first it points to the highest point, from where there is space
      const [x, y] = host.summit() ?? middle;
      const side = x > g.left + w * 0.6 ? -1 : 1;
      const down = y > g.top + h * 0.2 ? -1 : 1;
      at = [[x + side * w * 0.18, y + down * h * (down < 0 ? 0.12 : 0.1)], [x + side * w * 0.025, y + down * h * 0.02]];
    } else if (kind === "part") at = [[g.left + w * 0.4, middle[1]], [g.left + w * 0.55, middle[1]]];
    else at = [middle];
    const n: NoteItem = { id: nextId++, on: host.plot(), kind, text: kind === "text" ? "Text" : "", size: 100, heads: "end", dashed: kind === "upright" || kind === "level", unit: host.unit(), scale: host.scale(), at: at.map((p) => spot(g, p)) };
    if (kind === "part") n.at.sort((a, b) => a.x - b.x);
    items.push(n);
    host.changed();
    const words = $("note-list").lastElementChild?.querySelector("textarea");
    words?.focus();
    words?.select();
  }

  $("note-kinds").replaceChildren(...(Object.keys(NAMES) as NoteKind[]).map((k) => {
    const b = el("button", { type: "button", onclick: () => add(k) }, NAMES[k]);
    b.dataset.kind = k;
    return b;
  }));

  /* ---------- moving them on the figure ---------- */

  const place = (h: HTMLElement, b: Box, g: Board) =>
    Object.assign(h.style, { left: `${(100 * b.x) / g.width}%`, top: `${(100 * b.y) / g.height}%`, width: `${(100 * b.width) / g.width}%`, height: `${(100 * b.height) / g.height}%` });

  /** Lay handles over the notes in the figure that was just drawn, and remember where on it they stand. */
  function overlay(g: Board | null): void {
    geometry = g;
    const mine = g ? here() : [];
    const wanted: typeof grips = [];
    const scale = host.scale();
    mine.forEach((n, i) => {
      const p = g!.notes?.[i];
      if (!p || p.hidden) return;
      if (n.scale !== scale && g!.toY) {
        // the traces are scaled in another way now, so the note keeps its height on the paper and gets the value there,
        // unless it has been on this scale before
        const was = n.at.map((s) => s.y);
        n.at.forEach((s, k) => (s.y = heightAt(n, k, scale) ?? g!.toY!(p.ends[k]?.[1] ?? g!.top)));
        if (n.scale !== undefined) n.known = { ...n.known, [n.scale]: was };
        n.scale = scale;
      } else n.at.forEach((s, k) => p.ends[k] && n.kind !== "part" && n.kind !== "upright" && (s.share = Number(((g!.bottom - p.ends[k][1]) / (g!.bottom - g!.top)).toFixed(5))));
      const ends = cornered(n.kind) ? [0, 1, 3, 4, 2] : n.kind === "arrow" ? [0, 1, 2] : n.kind === "part" ? [0, 1, 2] : [0];
      for (const end of ends) {
        // a corner out of view has no handle
        const [cx, cy] = cornered(n.kind) && end !== 2 ? [p.ends[CORNERS[end][0]][0], p.ends[CORNERS[end][1]][1]] : [0, 0];
        if (cornered(n.kind) && end !== 2 && (cx < g!.left - 1 || cx > g!.right + 1 || cy < g!.top - 1 || cy > g!.bottom + 1)) continue;
        const key = `${n.id} ${end}`;
        const had = grips.find((q) => q.key === key);
        const at = had?.at ?? grip(n, end);
        const f = 7 / (paper.clientWidth / g!.width || 1);
        const [[x0, y0], [x1, y1]] = [p.ends[0], p.ends[1] ?? p.ends[0]];
        const dot = (x: number, y: number): Box => ({ x: x - f, y: y - f, width: 2 * f, height: 2 * f });
        const b: Box =
          n.kind === "text" ? p.box!
          : cornered(n.kind) && end !== 2 ? dot(cx, cy)
          : cornered(n.kind) ? dot(Math.min(Math.max((x0 + x1) / 2, g!.left), g!.right), Math.min(Math.max((y0 + y1) / 2, g!.top), g!.bottom))
          : n.kind === "arrow" ? (end === 0 ? dot(x0, y0) : end === 1 ? dot(x1, y1) : dot((x0 + x1) / 2, (y0 + y1) / 2))
          : n.kind === "part" ? (end === 2 ? dot((x0 + x1) / 2, g!.bottom - 2.5 * f) : { x: (end ? x1 : x0) - f * 0.6, y: g!.top, width: f * 1.2, height: g!.bottom - g!.top })
          : n.kind === "upright" ? { x: x0 - f * 0.6, y: g!.top, width: f * 1.2, height: g!.bottom - g!.top }
          : { x: g!.left, y: y0 - f * 0.6, width: g!.right - g!.left, height: f * 1.2 };
        at.className = `grip ${n.kind === "text" ? "words" : b.width === b.height ? "dot" : b.width > b.height ? "level" : "upright"}`;
        at.setAttribute("aria-label", `${title(n)}${cornered(n.kind) && end !== 2 ? ", a corner" : n.kind === "arrow" ? [", the tail", ", the point", ""][end] : n.kind === "part" ? [", its beginning", ", its end", ""][end] : ""}. Arrow keys move it, Delete removes it.`);
        place(at, b, g!);
        if (!had) paper.append(at);
        wanted.push({ key, item: n, end, at });
      }
    });
    for (const q of grips) if (!wanted.some((w) => w.at === q.at)) q.at.remove();
    grips = wanted;
    // a tool that draws a plot of its own has other notes on it, or none
    const now = here();
    if (now.length !== listed.length || now.some((n, i) => n !== listed[i])) list();
    else offer();
    tellPlaces();
  }

  /** Move an end of a note, or all of it, by so many points. */
  function shift(n: NoteItem, end: number, from: [number, number][], dx: number, dy: number, g: Board): void {
    const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
    const all = end === 2 || n.at.length === 1;
    // all of it stops at the frame together, so that it keeps its shape; what is partly out of view already can go on
    if (all) {
      const [xs, ys] = [from.map((p) => p[0]), from.map((p) => p[1])];
      dx = clamp(dx, Math.min(0, g.left - Math.min(...xs)), Math.max(0, g.right - Math.max(...xs)));
      dy = clamp(dy, Math.min(0, g.top - Math.min(...ys)), Math.max(0, g.bottom - Math.max(...ys)));
    }
    n.at = n.at.map((s, k) => {
      if (cornered(n.kind)) {
        const [i, j] = all ? [k, k] : CORNERS[end];
        if (k !== i && k !== j) return s;
        const to = spot(g, [from[k][0] + dx, from[k][1] + dy]);
        const inside = spot(g, [clamp(from[k][0] + dx, g.left, g.right), clamp(from[k][1] + dy, g.top, g.bottom)]);
        const { x, ...up } = all ? to : inside;
        const { x: _, ...was } = s;
        return { ...(k === j ? up : was), x: k === i ? back(n, x) : s.x };
      }
      if (!all && k !== end) return s;
      const to = spot(g, [clamp(from[k][0] + dx, g.left, g.right), clamp(from[k][1] + dy, g.top, g.bottom)]);
      if (n.kind === "part" || n.kind === "upright") return { ...s, x: back(n, to.x) };
      return { ...to, x: n.kind === "level" ? s.x : back(n, to.x) };
    });
    n.scale = host.scale();
    n.known = undefined;
  }

  function grip(n: NoteItem, end: number): HTMLElement {
    const h = el("div", { tabIndex: 0 });
    h.setAttribute("role", "button");
    let from: { x: number; y: number; ends: [number, number][]; k: number; g: Board; moved: boolean } | null = null;
    const endsOf = (g: Board) => g.notes![here().indexOf(n)].ends.map((p): [number, number] => [...p]);
    h.onpointerenter = () => host.quiet();
    h.onpointerdown = (e) => {
      e.stopPropagation();
      if (e.button !== 0 || !geometry) return;
      from = { x: e.clientX, y: e.clientY, ends: endsOf(geometry), k: paper.clientWidth / geometry.width, g: geometry, moved: false };
      h.setPointerCapture(e.pointerId);
    };
    h.onpointermove = (e) => {
      e.stopPropagation();
      if (!from) return;
      const [dx, dy] = [e.clientX - from.x, e.clientY - from.y];
      if (!from.moved && Math.hypot(dx, dy) < 3) return;
      from.moved = true;
      shift(n, end, from.ends, dx / from.k, dy / from.k, from.g);
      host.quick();
    };
    h.onpointerup = (e) => {
      e.stopPropagation();
      const moved = from?.moved;
      from = null;
      if (moved) return host.redraw();
      // a click on it goes to its text
      const i = here().indexOf(n);
      const words = $("note-list").children[i]?.querySelector("textarea");
      words?.scrollIntoView({ block: "nearest" });
      words?.focus();
    };
    h.onpointercancel = () => {
      from = null;
      host.redraw();
    };
    h.ondblclick = (e) => e.stopPropagation();
    h.onkeydown = (e) => {
      const step = e.shiftKey ? 10 : 1;
      const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (by && geometry) {
        shift(n, end, endsOf(geometry), by[0], by[1], geometry);
        host.redraw();
      } else if (e.key === "Delete" || e.key === "Backspace") take(n);
      else return;
      e.stopPropagation();
      e.preventDefault();
    };
    return h;
  }

  return {
    drawn,
    overlay,
    list,
    count: () => here().length,
    /** How many of a kind don't say what they mark. */
    unnamed: (kind: NoteKind) => here().filter((n) => n.kind === kind && !n.text.trim()).length,
    reset(): void {
      items = [];
    },
    /** Go over to the notes of another panel, or to none, and hand back these. */
    swap(next: NoteItem[] = []): NoteItem[] {
      const was = items;
      items = next;
      return was;
    },
    /** For saving, without those on pictures that are gone. */
    save: (stands: (on: string) => boolean = () => true): StoredNote[] => items.filter((n) => stands(n.on)).map(({ id: _, known: __, ...n }) => ({ ...n, at: n.at.map((s) => ({ ...s })) })),
    load(saved: StoredNote[] = []): void {
      items = saved.map((n) => ({ ...n, at: n.at.map((s) => ({ ...s })), id: nextId++ }));
    },
  };
}
