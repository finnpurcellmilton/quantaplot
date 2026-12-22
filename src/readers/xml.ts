/* Enough of XML for the files that chemistry and office programs write. It also runs where there is no DOMParser. */

export class Element {
  /** Without the prefix, so `c:ser` is `ser`. */
  readonly tag: string;
  /** Text directly inside, not inside the children. */
  text = "";
  readonly kids: Element[] = [];
  readonly #about: string;
  #attr?: Record<string, string>;

  constructor(name: string, about: string) {
    this.tag = name.slice(name.lastIndexOf(":") + 1);
    this.#about = about;
  }
  /** Most are never asked for, and a chart has thousands of elements. */
  get attr(): Record<string, string> {
    return (this.#attr ??= attributes(this.#about));
  }
}

const NAMED: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

export const unescape = (s: string): string =>
  s.includes("&")
    ? s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => {
        if (name) return NAMED[name] ?? all;
        const code = parseInt(hex ?? dec, hex ? 16 : 10);
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
      })
    : s;

export function attributes(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of s.matchAll(/([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) out[m[1].replace(/^.*:/, "")] = unescape(m[2] ?? m[3]);
  return out;
}

const TOKEN = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE(?:[^[>]|\[[\s\S]*?\])*>|<(\/?)([\w.:-]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/gi;

export function parseXml(s: string): Element {
  const root = new Element("", "");
  const open = [root];
  for (const m of s.matchAll(TOKEN)) {
    const top = open[open.length - 1];
    if (m[6] !== undefined) top.text += unescape(m[6]);
    else if (m[1] !== undefined) top.text += m[1];
    else if (m[3] === undefined) continue;
    else if (m[2]) {
      if (open.length > 1) open.pop();
    } else {
      const e = new Element(m[3], m[4]);
      top.kids.push(e);
      if (!m[5]) open.push(e);
    }
  }
  return root;
}

/** Follow a path of tags from an element, taking the first of each. */
export function down(e: Element | undefined, ...path: string[]): Element | undefined {
  for (const tag of path) e = e?.kids.find((k) => k.tag === tag);
  return e;
}

/** Every element with this tag, at any depth. */
export function every(e: Element | undefined, tag: string): Element[] {
  if (!e) return [];
  return e.kids.flatMap((k) => (k.tag === tag ? [k, ...every(k, tag)] : every(k, tag)));
}
