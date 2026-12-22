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

/** A table that scrolls sideways where it doesn't fit. Text in it can have sub- and superscripts. */
export const table = (head: (string | Node)[], body: HTMLElement[], id = ""): HTMLElement =>
  el("div", { className: "scroll" }, el("table", { id }, el("thead", {}, el("tr", {}, ...head.map((h) => el("th", {}, typeof h === "string" ? rich(h) : h)))), el("tbody", {}, ...body)));

/** A table of plain text with a button that copies it for Excel or Word. */
export function copyable(head: string[], rows: string[][], id: string): HTMLElement[] {
  const copied = el("span", { className: "small" });
  copied.setAttribute("role", "status");
  const flat = (s: string) => s.replace(/[_^]\{([^{}]*)\}/g, "$1");
  const copy = el("button", { type: "button", className: "quiet" }, "Copy the table");
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText([head, ...rows].map((r) => r.map(flat).join("\t")).join("\n"));
      copied.textContent = "Copied. Paste it into Excel or Word.";
    } catch (e) {
      copied.textContent = `That didn't work: ${(e as Error).message}`;
    }
  };
  return [table(head, rows.map((r) => el("tr", {}, ...r.map((c) => el("td", {}, rich(c))))), id), el("div", { className: "row" }, copy, copied)];
}
