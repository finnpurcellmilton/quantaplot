import type { Box } from "../core/figure";
import type { Figure, Inset } from "../core/panels";
import { el } from "./dom";

/* Moving and sizing the insets in the picture of the whole figure. */

export interface InsetsHost {
  inset(i: number): Inset | undefined;
  set(i: number, part: Partial<Inset>): void;
  /** Click on one to work on it. */
  open(i: number): void;
}

/** The smallest and largest width of an inset, as a share of the panel around it. */
export const SIZES = [0.2, 0.8];

export function createInsets(paper: HTMLElement, host: InsetsHost) {
  let handles: { i: number; at: HTMLElement }[] = [];
  let figure: Figure | null = null;
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

  function place(h: HTMLElement, b: Box): void {
    const f = figure!;
    Object.assign(h.style, { left: `${(100 * b.x) / f.width}%`, top: `${(100 * b.y) / f.height}%`, width: `${(100 * b.width) / f.width}%`, height: `${(100 * b.height) / f.height}%` });
  }
  /** The box moved by so many points, but not off the plot. */
  function moved(i: number, dx: number, dy: number): Box {
    const [b, a] = [figure!.boxes[i], figure!.areas[i]];
    return { ...b, x: clamp(b.x + dx, a.x, a.x + a.width - b.width), y: clamp(b.y + dy, a.y, a.y + a.height - b.height) };
  }
  const middle = (i: number, b: Box): [number, number] => {
    const a = figure!.areas[i];
    return [(b.x + b.width / 2 - a.x) / a.width, (b.y + b.height / 2 - a.y) / a.height].map((v) => Number(v.toFixed(4))) as [number, number];
  };

  function handle(i: number): HTMLElement {
    const corner = el("i", { className: "corner" });
    const h = el("div", { tabIndex: 0, className: "grip inset" }, corner);
    h.setAttribute("role", "button");
    h.setAttribute("aria-label", "Inset. Enter opens it, arrow keys move it, plus and minus change its size.");
    let from: { x: number; y: number; k: number; sizing: boolean; moved: boolean; box: Box } | null = null;
    /** Its size, as a share of the panel around it, when it is this wide in points. */
    const sizeFor = (width: number) => clamp((host.inset(i)!.size * width) / figure!.boxes[i].width, SIZES[0], SIZES[1]);
    h.onpointerdown = (e) => {
      e.stopPropagation();
      if (e.button !== 0 || !figure) return;
      from = { x: e.clientX, y: e.clientY, k: paper.clientWidth / figure.width, sizing: e.target === corner, moved: false, box: figure.boxes[i] };
      h.setPointerCapture(e.pointerId);
    };
    h.onpointermove = (e) => {
      if (!from || !figure) return;
      const [dx, dy] = [e.clientX - from.x, e.clientY - from.y];
      if (!from.moved && Math.hypot(dx, dy) < 3) return;
      from.moved = true;
      if (from.sizing) {
        const b = figure.boxes[i];
        const width = b.width * (sizeFor(b.width + Math.max(dx, (dy * b.width) / b.height) / from.k) / host.inset(i)!.size);
        from.box = { ...b, width, height: (width * b.height) / b.width };
      } else from.box = moved(i, dx / from.k, dy / from.k);
      place(h, from.box);
    };
    h.onpointerup = () => {
      const f = from;
      from = null;
      if (!f) return;
      if (!f.moved) return host.open(i);
      // the corner that wasn't dragged stays where it is
      host.set(i, f.sizing ? { size: Number(sizeFor(f.box.width).toFixed(3)), at: middle(i, f.box) } : { at: middle(i, f.box) });
    };
    // the click that ends a drag would open the panel below. One without a pointer comes from a screen reader
    h.onclick = (e) => {
      e.stopPropagation();
      if (!e.detail) host.open(i);
    };
    h.onpointercancel = () => {
      from = null;
      if (figure) place(h, figure.boxes[i]);
    };
    h.onkeydown = (e) => {
      if (!figure) return;
      const step = e.shiftKey ? 10 : 2;
      const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (by) host.set(i, { at: middle(i, moved(i, by[0], by[1])) });
      else if (e.key === "+" || e.key === "=" || e.key === "-") host.set(i, { size: clamp(host.inset(i)!.size + (e.key === "-" ? -0.02 : 0.02), SIZES[0], SIZES[1]) });
      else if (e.key === "Enter" || e.key === " ") host.open(i);
      else return;
      e.stopPropagation();
      e.preventDefault();
    };
    return h;
  }

  return {
    /** Lay handles over the insets of the figure that was just drawn. */
    overlay(f: Figure | null): void {
      figure = f;
      const wanted = f ? f.boxes.flatMap((_, i) => (host.inset(i) ? [i] : [])) : [];
      for (const h of handles) if (!wanted.includes(h.i)) h.at.remove();
      handles = wanted.map((i) => handles.find((h) => h.i === i) ?? { i, at: handle(i) });
      for (const { i, at } of handles) {
        place(at, f!.boxes[i]);
        if (!at.isConnected) paper.append(at);
      }
    },
  };
}
