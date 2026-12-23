import { CAP, widthOf } from "./arial";
import type { Arrow, Bit, Equation, Part, Species, Word } from "./equation";
import { drawStructure, type Drawing, type Structure } from "./structure";

/*
 * Draws equations and reaction schemes. Letters, lines and structures keep the proportions of the ACS style, so that
 * they look like one drawing.
 */

const INK = "#191919";
const LINE = 0.06;
const SCRIPT = 0.75;
/** Size of the words over and under an arrow. */
const NOTE = 0.8;
const HEAD = { long: 0.62, half: 0.19, notch: 0.14 };

const r2 = (v: number) => String(Math.round(v * 100) / 100);
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Something with a place on the line. Heights are measured from the axis, the line that arrows lie on. */
interface Box {
  width: number;
  up: number;
  down: number;
  /** Text that stands under a drawing: how far under the axis it starts, and how much space it takes. */
  foot?: { from: number; down: number };
  /** Draw it with its left end at x and the axis at y. `from` puts the text under it level with that of its neighbours. */
  draw(x: number, y: number, from?: number): string;
}

/** Text on its baseline, 0 at the left. */
function text(words: Word[], size: number, bold = false): { width: number; up: number; down: number; draw(x: number, y: number): string } {
  const glyphs: { text: string; x: number; y: number; size: number; italic?: boolean }[] = [];
  let [x, up, down] = [0, CAP * size, 0];
  const put = (b: Bit, at = x, apart = 0) => {
    const s = b.script ? size * SCRIPT : size;
    const y = b.script === "sub" ? (0.24 + apart) * size : b.script === "super" ? -(0.38 + apart) * size : 0;
    glyphs.push({ text: b.text, x: at, y, size: s, italic: b.italic });
    up = Math.max(up, CAP * s - y);
    down = Math.max(down, y, y + (/[()[\]gjpqy,;\u03b2\u03b3\u03bc\u03c1\u03c6\u03c7\u03c8]/.test(b.text) ? 0.21 * s : 0));
    return widthOf(b.text, s, bold);
  };
  words.forEach((w, i) => {
    if (i) x += widthOf(" ", size);
    if (w.pre) {
      const wide = Math.max(...[w.pre.sup, w.pre.sub].map((t) => widthOf(t, size * SCRIPT)));
      for (const [t, script] of [[w.pre.sup, "super"], [w.pre.sub, "sub"]] as const) if (t) put({ text: t, script }, x + wide - widthOf(t, size * SCRIPT), 0.04);
      x += wide;
    }
    for (const b of w.bits) x += put(b);
  });
  return {
    width: x,
    up,
    down,
    draw: (dx, dy) => glyphs.map((g) => `<text x="${r2(g.x + dx)}" y="${r2(g.y + dy)}" font-size="${r2(g.size)}"${g.italic ? ' font-style="italic"' : ""}${bold ? ' font-weight="bold"' : ""}>${esc(g.text)}</text>`).join(""),
  };
}

/** Share words out over lines that aren't much longer than `most`. */
function wrapped(words: Word[], size: number, most: number): Word[][] {
  const lines: Word[][] = [];
  let width = 0;
  for (const w of words) {
    const own = text([w], size).width;
    const line = lines.at(-1);
    if (!line || width + own > most) {
      lines.push([w]);
      width = own;
    } else {
      line.push(w);
      width += own + widthOf(" ", size);
    }
  }
  return lines;
}

function arrow(a: Arrow, L: number): Box {
  if (a.type === "equals") return onAxis(text([{ bits: [{ text: "=" }] }], L), L);
  const size = NOTE * L;
  const [over, under] = [a.over, a.under].map((w) => wrapped(w, size, 9 * L).map((l) => text(l, size)));
  const long = Math.max(2.6 * L, ...[...over, ...under].map((t) => t.width + 1.1 * L));
  const [gap, step] = [0.34 * L, 1.18 * size];
  const pair = a.type === "both" || a.type === "forward" || a.type === "back" ? 0.14 * L : a.type === "retro" ? 0.11 * L : 0;
  // from the axis to the first line, and then line by line
  const above = over.map((_, i) => -(gap + pair + (over.at(-1)?.down ?? 0) + (over.length - 1 - i) * step));
  const below = under.map((_, i) => gap + pair + CAP * size + i * step);
  const [head, half, notch] = [HEAD.long * L, HEAD.half * L, HEAD.notch * L];
  const pen = `stroke-width="${r2(Math.max(LINE * L, 0.5))}"`;
  return {
    width: long,
    up: over.length ? -above[0] + over[0].up : Math.max(half, pair + half),
    down: under.length ? below.at(-1)! + under.at(-1)!.down : Math.max(half, pair + half),
    draw(x, y) {
      let [lines, filled, dash] = ["", "", ""];
      /** A line with a head at its second end, or half a head for the arrows of an equilibrium. */
      const line = (from: number, to: number, at: number, side = 0) => {
        const way = Math.sign(to - from);
        lines += `M${r2(from)} ${r2(at)}L${r2(to - way * (head - notch))} ${r2(at)}`;
        filled += side
          ? `M${r2(to)} ${r2(at + (side * LINE * L) / 2)}L${r2(to - way * head)} ${r2(at - side * half)}L${r2(to - way * (head - notch))} ${r2(at + (side * LINE * L) / 2)}Z`
          : `M${r2(to)} ${r2(at)}L${r2(to - way * head)} ${r2(at - half)}L${r2(to - way * (head - notch))} ${r2(at)}L${r2(to - way * head)} ${r2(at + half)}Z`;
      };
      const [x0, x1] = [x, x + long];
      if (a.type === "right" || a.type === "no") line(x0, x1, y);
      else if (a.type === "left") line(x1, x0, y);
      else if (a.type === "dashed") {
        line(x0, x1, y);
        dash = ` stroke-dasharray="${r2(0.24 * L)} ${r2(0.16 * L)}"`;
      } else if (a.type === "resonance") {
        line((x0 + x1) / 2, x1, y);
        line((x0 + x1) / 2, x0, y);
      } else if (a.type === "retro") {
        const tip = 0.42 * L;
        lines += `M${r2(x0)} ${r2(y - pair)}L${r2(x1 - pair * 1.25)} ${r2(y - pair)}M${r2(x0)} ${r2(y + pair)}L${r2(x1 - pair * 1.25)} ${r2(y + pair)}M${r2(x1 - tip)} ${r2(y - tip * 0.8)}L${r2(x1)} ${r2(y)}L${r2(x1 - tip)} ${r2(y + tip * 0.8)}`;
      } else {
        const short = 0.24 * long;
        line(x0 + (a.type === "back" ? short : 0), x1 - (a.type === "back" ? short : 0), y - pair, 1);
        line(x1 - (a.type === "forward" ? short : 0), x0 + (a.type === "forward" ? short : 0), y + pair, -1);
      }
      if (a.type === "no") {
        const [mx, d] = [(x0 + x1 - head) / 2, 0.3 * L];
        lines += `M${r2(mx - d)} ${r2(y - d)}L${r2(mx + d)} ${r2(y + d)}M${r2(mx - d)} ${r2(y + d)}L${r2(mx + d)} ${r2(y - d)}`;
      }
      const middle = (t: { width: number }) => x + (long - t.width) / 2 + (a.type === "right" ? -0.15 * L : a.type === "left" ? 0.15 * L : 0);
      return (
        `<path d="${lines}" fill="none" stroke="currentColor" ${pen} stroke-linecap="${dash ? "butt" : "round"}" stroke-linejoin="round"${dash}/>` +
        (filled ? `<path d="${filled}"/>` : "") +
        over.map((t, i) => t.draw(middle(t), y + above[i])).join("") +
        under.map((t, i) => t.draw(middle(t), y + below[i])).join("")
      );
    },
  };
}

/** Text whose capitals are centred on the axis. */
function onAxis(t: ReturnType<typeof text>, L: number): Box {
  const drop = (CAP * L) / 2;
  return { width: t.width, up: t.up - drop, down: t.down + drop, draw: (x, y) => t.draw(x, y + drop) };
}

const beside = (list: Box[], gap: number): Box => ({
  width: list.reduce((s, b) => s + b.width, 0) + gap * Math.max(0, list.length - 1),
  up: Math.max(...list.map((b) => b.up)),
  down: Math.max(...list.map((b) => b.down)),
  foot: list.find((b) => b.foot)?.foot,
  draw(x, y, from) {
    let out = "";
    for (const b of list) {
      out += b.draw(x, y, from);
      x += b.width + gap;
    }
    return out;
  },
});

/** A structure that an equation speaks of by name. */
export interface Named {
  structure?: Structure;
  /** What stands under it. A number at the start is a compound number, and goes in bold. */
  under?: string;
}

/** Text under a structure. A compound number such as 2a is in bold, as journals set it. */
export function caption(under: string, L: number): Box | null {
  const lines = under.split("\n").map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return null;
  const rows = lines.map((l) => {
    const number = /^\(?\d{1,3}[a-z]?\)?(?=$|[\s,:.])(?!\s*%)/.exec(l)?.[0] ?? "";
    const words = (s: string): Word[] => (s ? [{ bits: bitsOf(s) }] : []);
    const [bold, rest] = [text(words(number), L, true), text(words(l.slice(number.length)), L)];
    return { bold, rest, width: bold.width + rest.width };
  });
  const width = Math.max(...rows.map((r) => r.width));
  const step = 1.22 * L;
  return {
    width,
    up: 0,
    down: CAP * L + step * (rows.length - 1) + Math.max(rows.at(-1)!.rest.down, 0.21 * L),
    draw: (x, y) => rows.map((r, i) => {
      const [from, base] = [x + (width - r.width) / 2, y + CAP * L + i * step];
      return r.bold.draw(from, base) + r.rest.draw(from + r.bold.width, base);
    }).join(""),
  };
}

/** Text in which only `_{}` and `^{}` mean something, as in names elsewhere on the page. */
function bitsOf(s: string): Bit[] {
  const out: Bit[] = [];
  let last = 0;
  for (const m of s.matchAll(/([_^])\{([^{}]*)\}/g)) {
    if (m.index > last) out.push({ text: s.slice(last, m.index) });
    out.push({ text: m[2], script: m[1] === "_" ? "sub" : "super" });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ text: s.slice(last) });
  return out;
}

/** A structure with its caption. The structure is centred on the axis, and not the two together. */
export function withCaption(d: Drawing, under: string, L: number): Box {
  const c = caption(under, L);
  const width = Math.max(d.width, c?.width ?? 0);
  const foot = c ? { from: d.height / 2 + 0.55 * L, down: c.down } : undefined;
  return {
    width,
    up: d.height / 2,
    down: foot ? foot.from + foot.down : d.height / 2,
    foot,
    draw: (x, y, from = foot?.from ?? 0) => `<g transform="translate(${r2(x + (width - d.width) / 2)} ${r2(y - d.height / 2)})">${d.svg}</g>${c ? c.draw(x + (width - c.width) / 2, y + from) : ""}`,
  };
}

function species(s: Species, L: number, find: (name: string) => Named | undefined): Box {
  const list: Box[] = [];
  const plain = (t: string) => onAxis(text([{ bits: [{ text: t }] }], L), L);
  if (s.structure === undefined) {
    if (s.coefficient) list.push(plain(s.coefficient));
    const tail = s.state + (s.mark ?? "");
    const words = tail && s.words.length ? [...s.words.slice(0, -1), { ...s.words.at(-1)!, bits: [...s.words.at(-1)!.bits, { text: tail }] }] : s.words;
    if (words.length) list.push(onAxis(text(words, L), L));
    return beside(list, 0.16 * L);
  }
  if (s.coefficient) list.push(plain(s.coefficient));
  const found = find(s.structure);
  if (found?.structure?.atoms.length) list.push(withCaption(drawStructure(found.structure, L), found.under ?? "", L));
  else {
    // a frame with the name keeps the place
    const t = text([{ bits: [{ text: s.structure }] }], L);
    const [w, h] = [t.width + 1.2 * L, 3 * L];
    list.push({ width: w, up: h / 2, down: h / 2, draw: (x, y) => `<rect class="missing" x="${r2(x)}" y="${r2(y - h / 2)}" width="${r2(w)}" height="${r2(h)}" fill="none" stroke="currentColor" stroke-width="0.5" stroke-dasharray="2 2"/>${t.draw(x + 0.6 * L, y + (CAP * L) / 2)}` });
  }
  if (s.state || s.mark) list.push(plain(s.state + (s.mark ?? "")));
  return beside(list, 0.3 * L);
}

/** Space between two neighbours. A plus sign needs more of it beside a drawing than beside text. */
function between(a: Part, b: Part, L: number): number {
  const drawn = [a, b].some((p) => p.kind === "species" && p.structure !== undefined);
  return (b.kind === "aside" ? 2.4 : [a, b].some((p) => p.kind === "plus") ? (drawn ? 0.9 : 0.4) : 0.55) * L;
}

export interface EquationStyle {
  /** Size of the letters, in points. */
  letterPt: number;
  /** Longer lines are broken before an arrow or a plus sign, in points. */
  most?: number;
}

/** Draw it. Returns the content of a group, with its top left corner at 0, 0. */
export function drawEquation(e: Equation, { letterPt: L, most = Infinity }: EquationStyle, find: (name: string) => Named | undefined = () => undefined): Drawing {
  /** A row: boxes with the space before each. */
  type Row = { boxes: { box: Box; gap: number; arrow: boolean }[]; broken: boolean };
  const rows: Row[] = [];
  for (const line of e.lines) {
    let row: Row = { boxes: [], broken: false };
    rows.push(row);
    let width = 0;
    let before: Part | undefined;
    // a sign stays with what follows it
    const units: Part[][] = [];
    for (const p of line.parts) {
      const last = units.at(-1);
      if (last && p.kind === "species" && last.at(-1)!.kind !== "species") last.push(p);
      else units.push([p]);
    }
    for (const unit of units) {
      const boxes = unit.map((p, i) => ({
        box: p.kind === "plus" ? onAxis(text([{ bits: [{ text: "+" }] }], L), L) : p.kind === "arrow" ? arrow(p, L) : p.kind === "aside" ? onAxis(text(p.words, L), L) : species(p, L, find),
        gap: i ? between(unit[i - 1], p, L) : before ? between(before, p, L) : 0,
        arrow: p.kind === "arrow",
      }));
      before = unit.at(-1);
      const wide = boxes.reduce((s, b) => s + b.box.width + b.gap, 0);
      if (row.boxes.length && width + wide > most) {
        row = { boxes: [], broken: true };
        rows.push(row);
        width = 0;
      }
      if (!row.boxes.length) boxes[0].gap = 0;
      row.boxes.push(...boxes);
      width += wide;
    }
  }
  if (!rows.length) return { svg: "", width: 0, height: 0 };

  /** How far the arrow of a row is from its left end. Lines with one arrow each are lined up by it. */
  const lead = rows.map((r) => {
    const i = r.boxes.findIndex((b) => b.arrow);
    return i < 1 || r.broken || r.boxes.filter((b) => b.arrow).length > 1 ? null : r.boxes.slice(0, i).reduce((s, b) => s + b.gap + b.box.width, 0);
  });
  const align = rows.length > 1 && lead.every((v) => v !== null);
  const far = align ? Math.max(...lead.map((v) => v!)) : 0;

  let [y, width, out] = [0, 0, ""];
  rows.forEach((r, k) => {
    if (k) y += 0.9 * L;
    y += Math.max(...r.boxes.map((b) => b.box.up));
    let x = align ? far - lead[k]! : 0;
    // the compound numbers of a row are level
    const feet = r.boxes.flatMap((b) => b.box.foot ?? []);
    const from = feet.length ? Math.max(...feet.map((f) => f.from)) : undefined;
    for (const { box, gap } of r.boxes) {
      x += gap;
      out += box.draw(x, y, from);
      x += box.width;
    }
    width = Math.max(width, x);
    y += Math.max(...r.boxes.map((b) => b.box.down), ...feet.map((f) => from! + f.down));
  });
  const pad = LINE * L;
  return { svg: `<g transform="translate(${r2(pad)} ${r2(pad)})" fill="${INK}" color="${INK}">${out}</g>`, width: width + 2 * pad, height: y + 2 * pad };
}

/** One structure with what stands under it, as a drawing of its own. */
export function drawAlone(s: Structure, under: string, letterPt: number): Drawing {
  const b = withCaption(drawStructure(s, letterPt), under, letterPt);
  return { svg: `<g fill="${INK}" color="${INK}">${b.draw(0, b.up)}</g>`, width: b.width, height: b.up + b.down };
}

/** A picture file by itself, at its printed size. */
export function picture(d: Drawing, title: string, background: boolean): { svg: string; widthCm: number; heightCm: number } {
  const [w, h] = [Math.max(d.width, 1), Math.max(d.height, 1)];
  const cm = (pt: number) => (pt * 2.54) / 72;
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${cm(w).toFixed(3)}cm" height="${cm(h).toFixed(3)}cm" viewBox="0 0 ${r2(w)} ${r2(h)}" font-family="Arial, Helvetica, 'Liberation Sans', sans-serif"><title>${esc(title)}</title>${background ? `<rect width="100%" height="100%" fill="#fff"/>` : ""}${d.svg}</svg>`,
    widthCm: cm(w),
    heightCm: cm(h),
  };
}
