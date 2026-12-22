/** Make an element: `el("p", { className: "small" }, "text", child)`. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
}

export function choice(options: [string, string][], value: string, label: string, change: (v: string) => void): HTMLSelectElement {
  const s = el("select", { onchange: () => change(s.value) }, ...options.map(([v, text]) => new Option(text, v, false, v === value)));
  s.setAttribute("aria-label", label);
  return s;
}

export function segment(text: string, on: boolean, click: () => void): HTMLButtonElement {
  const b = el("button", { type: "button", textContent: text, onclick: click });
  b.setAttribute("aria-pressed", String(on));
  return b;
}

/** Text in which `_{}` and `^{}` become real sub- and superscripts. */
export function rich(text: string): DocumentFragment {
  const out = document.createDocumentFragment();
  let last = 0;
  for (const m of text.matchAll(/([_^])\{([^{}]*)\}/g)) {
    out.append(text.slice(last, m.index), el(m[1] === "_" ? "sub" : "sup", {}, m[2]));
    last = m.index + m[0].length;
  }
  out.append(text.slice(last));
  return out;
}
