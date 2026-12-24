import { plain, textWidth } from "./ink";

/* Names along the horizontal axis of a bar chart: side by side in one or more lines, or turned where they are too long for that. */

export interface NameRow {
  /** The lines of each name. */
  rows: string[][];
  /** How far they are turned, in degrees. */
  turn: 0 | 45 | 90;
  /** What they take up under the axis, in points. */
  height: number;
}

const LINE = 1.18;
/** More lines than this are hard to read. */
const MOST = 3;

/** Break a name at spaces, and after hyphens and slashes. Null when a word is too long. */
function wrapped(name: string, room: number): string[] | null {
  // a word with a subscript stays whole
  const words = name.match(/(?:[_^]\{[^{}]*\}|[^\s\-/])+[-/]*\s*|[-/]+\s*/g) ?? [name];
  const lines: string[] = [];
  for (const w of words) {
    const last = lines.at(-1);
    if (last !== undefined && textWidth((last + w).trimEnd()) <= room) lines[lines.length - 1] = last + w;
    else lines.push(w);
  }
  const out = lines.map((l) => l.trim()).filter(Boolean);
  return out.length && out.length <= MOST && out.every((l) => textWidth(l) <= room) ? out : null;
}

/** `wide` is the width of the plot, `left` the space to its left, and `tall` the most that names may take up. */
export function layNames(names: string[], a: { small: number; wide: number; left: number; tall: number }): NameRow {
  const pitch = a.wide / names.length;
  const flat = names.map((n) => wrapped(n, pitch / a.small - 0.35));
  if (flat.every((l) => l !== null) && Math.max(...flat.map((l) => l.length)) * LINE * a.small < a.tall) return { rows: flat, turn: 0, height: a.small * (1 + (Math.max(...flat.map((l) => l.length)) - 1) * LINE) };
  if (pitch < a.small * 1.5) return turned(names, 90, pitch, a);
  // upright is harder to read, but better than a name that is cut off
  const [slanting, upright] = ([45, 90] as const).map((turn) => turned(names, turn, pitch, a));
  const cut = (r: NameRow) => r.rows.filter(([n]) => n.endsWith("\u2026")).length;
  return cut(upright) < cut(slanting) ? upright : slanting;
}

function turned(names: string[], turn: 45 | 90, pitch: number, a: { small: number; left: number; tall: number }): NameRow {
  const lean = turn === 90 ? 1 : Math.SQRT1_2;
  const rows = names.map((n, i) => {
    // it ends under its bars and starts further left and down, which has to be on the paper
    const most = Math.min((a.tall / lean) / a.small, turn === 90 ? Infinity : (a.left + (i + 0.5) * pitch) / lean / a.small);
    if (textWidth(n) <= most) return [n];
    let s = plain(n);
    while (s.length > 1 && textWidth(`${s}\u2026`) > most) s = s.slice(0, -1);
    return [`${s.trimEnd()}\u2026`];
  });
  return { rows, turn, height: Math.max(...rows.map(([n]) => textWidth(n))) * a.small * lean + (turn === 90 ? 0 : a.small * 0.75) };
}
