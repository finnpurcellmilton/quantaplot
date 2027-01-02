import { textWidth } from "./ink";

/* Names in the key and along the horizontal axis of a bar chart: whole if there is any way, or else shortened so that they can still be told apart. */

/** What was done to names that are too long. */
export interface Shortened {
  /** What all of them begin with, where that is left out. */
  shared: string;
  /** Which ones are cut, by their place in the list. */
  cut: number[];
}

/** What stays together where a name is cut: a number, and a letter with what stands under or over it. */
const PIECE = /(?:\d+(?:[.,]\d+)*|[_^]\{[^{}]*\}|[^])(?:[_^]\{[^{}]*\})*/gu;
const pieces = (s: string): string[] => s.match(PIECE) ?? [];

/** What all names begin with, up to the end of a word. A number keeps the word before it, as in "pH 7". */
function sharedStart(names: string[]): string {
  const all = names.map(pieces);
  const first = all[0];
  const gap = (i: number) => /^[-_\s]$/.test(first[i] ?? "");
  let n = 0;
  if (names.length > 1) while (all.every((p) => n < p.length - 1 && p[n] === first[n])) n++;
  while (n && !gap(n - 1)) n--;
  if (all.some((p) => /^\d/.test(p[n]))) {
    while (n && gap(n - 1)) n--;
    while (n && !gap(n - 1)) n--;
  }
  return first.slice(0, n).join("");
}

/** Lay out names, and where some would be cut, do it again without what all of them begin with. */
function shorten<T extends { cut: number[] }>(names: string[], lay: (names: string[]) => T): T & Shortened {
  const whole = lay(names);
  const shared = whole.cut.length ? sharedStart(names) : "";
  if (!shared) return { ...whole, shared };
  const own = names.map((n) => n.slice(shared.length));
  // the page itself puts "(TGA)" or "(1st heating)" behind the name of a file
  return { ...lay(own.every((n) => /^\([^()]+\)$/.test(n)) ? own.map((n) => n.slice(1, -1)) : own), shared };
}

/** Without what looks lost in front of the mark for what is left out. */
const trimmed = (s: string): string => s.replace(/[-\s,;:(]+$/, "");

/** A name cut before `tail`, which stands at its end, until it `fits`. */
export function cutTo(name: string, tail: string, fits: (s: string) => boolean): string {
  const own = pieces(name.slice(0, name.length - tail.length));
  const text = (n: number) => `${trimmed(own.slice(0, n).join(""))}\u2026${tail}`;
  // the longest that fits, found by halving, because a figure with many long names needs this very often
  let [short, long] = [1, own.length + 1];
  while (long - short > 1) {
    const n = (short + long) >> 1;
    if (fits(text(n))) short = n;
    else long = n;
  }
  return text(short);
}

/** Whether what is left of two names that were cut, given in the parts around each "\u2026", could be the same name. */
const alike = (p: string[], q: string[]): boolean =>
  p.length === q.length && p.every((s, i) => (i && i === p.length - 1 ? s.endsWith(q[i]) || q[i].endsWith(s) : s.startsWith(q[i]) || q[i].startsWith(s)));

const gap = (s: string | undefined): boolean => /^[-\s_/,;:(]$/.test(s ?? "");
/** More letters than this without a gap are several words, and a formula such as CdSe is one. */
const WORDS = 14;
/** Whether a word begins at this piece. Names without gaps have their words by capital letters. */
function begins(own: string[], n: number): boolean {
  if (!n || gap(own[n - 1])) return true;
  if (!/^\p{Lu}/u.test(own[n] ?? "") || !/[\p{Ll}\d]$/u.test(own[n - 1])) return false;
  let [from, to] = [n, n];
  while (from && !gap(own[from - 1]) && n - from <= WORDS) from--;
  while (to < own.length && !gap(own[to]) && to - n <= WORDS) to++;
  return to - from > WORDS;
}

/** Where the word begins that a piece belongs to. A number, and a letter that stands alone as in "batch A", take the word before them along. */
function wordOf(own: string[], n: number): number {
  let from = Math.min(n, own.length - 1);
  if (/^\d/.test(own[n] ?? "") || (/^\p{L}/u.test(own[n] ?? "") && begins(own, n) && !/^\p{Ll}/u.test(own[n + 1] ?? ""))) {
    while (from && gap(own[from - 1])) from--;
    if (from) from--;
  }
  while (!begins(own, from)) from--;
  return from;
}

/** A name around the piece `n` of it, with the word that this belongs to. */
function around(own: string[], n: number, room: number, fits: (s: string) => boolean): string {
  let from = wordOf(own, n);
  while (from < n && textWidth(own.slice(from, n + 1).join("")) > 0.6 * room) from++;
  const lead = from ? "\u2026" : "";
  const rest = own.slice(from).join("");
  return fits(lead + rest) ? lead + rest : lead + cutTo(rest, "", (s) => fits(lead + s));
}

/** A name around several pieces of it, each with as much of its word as there is room for, such as "BatchA\u2026Run01\u2026". */
function across(own: string[], places: number[], fits: (s: string) => boolean): string {
  const spans = places.map((n): [number, number] => [n, n + 1]);
  const text = (): string => {
    let [out, end] = ["", 0];
    for (const [from, to] of spans) {
      if (from > end) out = `${trimmed(out)}\u2026`;
      out += own.slice(Math.max(from, end), to).join("");
      end = Math.max(end, to);
    }
    return end < own.length ? `${trimmed(out)}\u2026` : out;
  };
  const grow = (s: [number, number], side: 0 | 1, by: -1 | 1, more: () => boolean) => {
    while (more()) {
      s[side] += by;
      if (fits(text())) continue;
      s[side] -= by;
      return;
    }
  };
  for (const s of spans) grow(s, 0, -1, () => s[0] > wordOf(own, s[0]));
  for (const s of spans) grow(s, 1, 1, () => s[1] < own.length && !gap(own[s[1]]) && !begins(own, s[1]));
  for (const s of [...spans].reverse()) grow(s, 1, 1, () => s[1] < own.length);
  return text();
}

/** Names that differ, but are cut to the same `texts`, cut again around the places where they part. `room` is in ems. */
function apart(names: string[], texts: string[], room: (i: number) => number, fits: (s: string, i: number) => boolean): string[] {
  const own = names.map(pieces);
  const places = names.map((): number[] => []);
  let now = texts;
  // some that part there can still be the same, and part further on as well
  for (let round = 0; round < 6; round++) {
    const twins = twinsIn(names, now);
    let any = false;
    now = now.map((t, i) => {
      const first = Math.min(...twins[i].map((k) => {
        const at = own[i].findIndex((p, j) => p !== own[k][j]);
        return at < 0 ? own[i].length - 1 : at;
      }));
      if (first === Infinity || places[i].includes(first)) return t;
      any = true;
      places[i] = [...places[i], first].sort((a, b) => a - b);
      return places[i].length > 1 ? across(own[i], places[i], (s) => fits(s, i)) : around(own[i], first, room(i), (s) => fits(s, i));
    });
    if (!any) break;
  }
  return now;
}

/** For each name the others that differ from it, but could be the same as it is written in `texts`. */
function twinsIn(names: string[], texts: string[]): number[][] {
  const left = texts.map((t, i) => (t === names[i] ? undefined : t.split("\u2026")));
  return names.map((n, i) => left.flatMap((q, k) => (q && left[i] && names[k] !== n && alike(left[i], q) ? [k] : [])));
}

/** Names in at most `lines` lines that are `room` ems long. */
export function fitNames(names: string[], room: number, lines: number): Shortened & { rows: string[][] } {
  return shorten(names, (list) => {
    const broken = (n: string, wide = room) => wrapped(n, wide, lines, FILE_WORD);
    const lay = (wide: number) => list.map((n) => broken(n, wide));
    const count = (rows: (string[] | null)[]) => rows.reduce((n, r) => n + (r?.length ?? Infinity), 0);
    const most = lay(room);
    if (!most.includes(null)) return { rows: ([0.4, 0.5, 0.6, 0.7, 0.8, 0.9].map((k) => lay(k * room)).find((rows) => count(rows) === count(most)) ?? most) as string[][], cut: [] };
    const cut = (n: string, tail: string) => [tail, ""].map((t) => cutTo(n, t, (s) => broken(s) !== null)).find((s) => broken(s)) ?? cutTo(n, "", () => false);
    // what stands in brackets at the end tells curves of one file apart
    const short = list.map((n, i) => {
      const tail = / \([^()]+\)$/.exec(n)?.[0] ?? "";
      return most[i] ? n : cut(n, textWidth(tail) < 0.6 * room * lines ? tail : "");
    });
    // names that begin alike and are cut to the same are cut in the middle
    const texts = short.map((s, i) => {
      if (most[i] || !short.some((q, k) => q === s && list[k] !== list[i])) return s;
      const own = pieces(list[i]);
      let from = own.length - 1;
      while (from > 1 && textWidth(own.slice(from - 1).join("")) < 0.5 * room * lines) from--;
      return cut(list[i], own.slice(from).join(""));
    });
    const told = apart(list, texts, () => room, (s) => (broken(s) ?? ["\u2026"])[0] !== "\u2026");
    return { rows: told.map((s) => broken(s) ?? [s]), cut: most.flatMap((r, i) => (r ? [] : [i])) };
  });
}

/** What a menu in the narrowest column shows of a name while it is closed, in ems. */
const MENU = 18;

/** A single name for a button, which has room for less than a menu. */
export const buttonName = (name: string): string => (textWidth(name) > 0.8 * MENU ? cutTo(name, "", (s) => textWidth(s) <= 0.8 * MENU) : name);

/**
 * Names for a menu, which cuts the end off a long one while it is closed. That is where the names of files differ, so what
 * all of them begin with is left out, and others that begin alike are cut in the middle. Those that can't be told apart
 * in this way stay whole.
 */
export function menuNames(names: string[]): string[] {
  const { rows, shared } = fitNames(names, MENU, 1);
  const start = (s: string) => pieces(s).slice(0, MENU).join("");
  const short = names.map((n, i) => (shared ? `\u2026${rows[i][0]}` : names.some((o) => o !== n && start(o) === start(n)) ? rows[i][0] : n));
  const twins = twinsIn(names, short);
  return short.map((s, i) => (twins[i].length ? names[i] : s));
}

/* Names along an axis: side by side in one or more lines, or turned where they are too long for that. */

export interface NameRow extends Shortened {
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

/** Words, which end at spaces, hyphens and slashes. One with a subscript stays whole, and so do a number below zero and one with its error. */
const WORD = /(?:[_^]\{[^{}]*\}| \u00b1 |(?<![^\s(=])-(?=\d)|[^\s\-/])+[-/]*\s*|[-/]+\s*/g;
/** In the names of files, underscores stand for spaces. */
const FILE_WORD = /(?:[_^]\{[^{}]*\}| \u00b1 |(?<![^\s(=_])-(?=\d)|[^\s\-/_\u2026])+(?:[-/\u2026]|_(?!\{))*\s*|(?:[-/\u2026]|_(?!\{))+\s*/g;

/** Break a name between words. Null when a word is too long. */
function wrapped(name: string, room: number, most = MOST, word = WORD): string[] | null {
  if (!name.trim()) return [""];
  const words = name.match(word) ?? [name];
  const lines: string[] = [];
  for (const w of words) {
    const last = lines.at(-1);
    if (last !== undefined && textWidth((last + w).trimEnd()) <= room) lines[lines.length - 1] = last + w;
    else lines.push(w);
  }
  const out = lines.map((l) => l.trim()).filter(Boolean);
  return out.length && out.length <= most && out.every((l) => textWidth(l) <= room) ? out : null;
}

/** `wide` is the width of the plot, `left` the space to its left, and `tall` the most that names may take up. */
export const layNames = (names: string[], a: { small: number; wide: number; left: number; tall: number }): NameRow => shorten(names, (list) => layRow(list, a));

function layRow(names: string[], a: { small: number; wide: number; left: number; tall: number }): Omit<NameRow, "shared"> {
  const pitch = a.wide / names.length;
  const flat = names.map((n) => wrapped(n, pitch / a.small - 0.35));
  if (flat.every((l) => l !== null) && Math.max(...flat.map((l) => l.length)) * LINE * a.small < a.tall) return { rows: flat, cut: [], turn: 0, height: a.small * (1 + (Math.max(...flat.map((l) => l.length)) - 1) * LINE) };
  if (pitch < a.small * 1.5) return turned(names, 90, pitch, a);
  // upright is harder to read, but better than a name that is cut off
  const [slanting, upright] = ([45, 90] as const).map((turn) => turned(names, turn, pitch, a));
  return upright.cut.length < slanting.cut.length ? upright : slanting;
}

function turned(names: string[], turn: 45 | 90, pitch: number, a: { small: number; left: number; tall: number }): Omit<NameRow, "shared"> {
  const lean = turn === 90 ? 1 : Math.SQRT1_2;
  // it ends under its bars and starts further left and down, which has to be on the paper
  const most = names.map((_, i) => Math.min((a.tall / lean) / a.small, turn === 90 ? Infinity : (a.left + (i + 0.5) * pitch) / lean / a.small));
  const cut = names.map((n, i) => (textWidth(n) <= most[i] ? n : cutTo(n, "", (s) => textWidth(s) <= most[i])));
  const rows = apart(names, cut, (i) => most[i], (s, i) => textWidth(s) <= most[i]).map((n) => [n]);
  return { rows, cut: rows.flatMap(([s], i) => (s === names[i] ? [] : [i])), turn, height: Math.max(...rows.map(([n]) => textWidth(n))) * a.small * lean + (turn === 90 ? 0 : a.small * 0.75) };
}
