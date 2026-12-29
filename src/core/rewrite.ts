/** Writes a text again of which some was changed by hand: what was changed stays, and the rest follows the data. */

/** A stretch of the text as it stands on the page. */
export interface Stretch {
  /** The sentence as the program wrote it. Text that somebody added has none. */
  from?: string;
  /** It was changed by hand since. */
  own?: boolean;
}

/** What comes of a stretch, or a sentence that is new. `old` ones were changed by hand, and the program wouldn't write them any more. */
export type Next<T> = { stays: T; old?: true } | { comes: string };

/**
 * Paragraph by paragraph, what stands there and what the program would write `now`. `known` are the sentences that it wrote
 * the last time: one of those that isn't there any more was taken out by hand, and stays out.
 */
export function rewritten<T extends Stretch>(stands: T[][], now: string[][], known: ReadonlySet<string>): Next<T>[][] {
  const wanted = new Set(now.flat());
  const out = stands.map((p) => p.flatMap((s): Next<T>[] => (s.from === undefined || wanted.has(s.from) ? [{ stays: s }] : s.own ? [{ stays: s, old: true }] : [])));
  /** Behind which sentence the next one belongs. */
  let [row, at] = [-1, -1];
  const find = (text: string) => {
    for (let r = out.length - 1; r >= 0; r--) {
      const c = out[r].findLastIndex((q) => ("comes" in q ? q.comes : q.stays.from) === text);
      if (c >= 0) return [r, c];
    }
    return null;
  };
  for (const paragraph of now) {
    let home = paragraph.map(find).find((q) => q)?.[0];
    for (const text of paragraph) {
      const there = find(text);
      if (there) [row, at] = there;
      else if (!known.has(text)) {
        if (home === undefined) {
          out.splice(row + 1, 0, []);
          home = row + 1;
        }
        [row, at] = [home, home === row ? at + 1 : 0];
        out[row].splice(at, 0, { comes: text });
      }
    }
  }
  return out.filter((p) => p.length);
}
