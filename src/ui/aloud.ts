/** Tells people who can't see the page what has changed on it, in a line that only screen readers read out. */

import { plain } from "../core/ink";
import { $ } from "./now";

let waiting = 0;
const next = new Map<string, string>();
/** What was said last of things that are worked out again with every change. */
const said = new Map<string, string>();

/** Say this once the page has come to rest. Of several sentences `about` the same thing, only the last is said. */
export function say(text: string, about = text): void {
  next.delete(about);
  if (text) next.set(about, plain(text));
  clearTimeout(waiting);
  waiting = window.setTimeout(() => {
    const [line, words] = [$("say"), [...next.values()].join(" ")];
    next.clear();
    // the same words twice would be no change, and nobody would hear the second
    if (words) line.textContent = words === line.textContent ? `${words}\u00a0` : words;
  }, 400);
}

/** The same for what is worked out again with every change, and only worth saying when it has become something else. */
export function sayNew(text: string, about: string): void {
  if (said.get(about) === text) return;
  said.set(about, text);
  say(text, about);
}
