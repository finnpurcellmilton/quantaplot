import { fromPage, namedIn } from "../readers/named";
import type { Grid } from "../readers/table";
import { copiedTable } from "../core/docx";
import { sheetOf, tabbed, type Table } from "../core/tables";
import type { XUnit } from "../core/types";
import { SAFARI, toClipboard } from "./clipboard";

/** Make an element: `el("p", { className: "small" }, "text", child)`. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
}

/** A canvas to draw on, or null if it is larger than this browser can take: then it draws nothing, and doesn't say so by itself. */
export function sheet(width: number, height: number): CanvasRenderingContext2D | null {
  const context = el("canvas", { width, height }).getContext("2d", { willReadFrequently: true });
  context?.fillRect(0, 0, 1, 1);
  if (!context?.getImageData(0, 0, 1, 1).data[3]) return null;
  context.clearRect(0, 0, 1, 1);
  return context;
}

export function choice(options: [string, string][], value: string, label: string, change: (v: string) => void): HTMLSelectElement {
  const s = el("select", { onchange: () => change(s.value) }, ...options.map(([v, text]) => new Option(text, v, false, v === value)));
  s.setAttribute("aria-label", label);
  return s;
}

let named = 0;
/**
 * A box or a menu with its label. The name that it has itself says more than the label, which has little room. So that
 * people who say what they see are understood, it is called by the words on the screen first, and then by its own.
 */
export function field(label: string, control: HTMLElement): HTMLLabelElement {
  const words = el("span", {}, rich(label));
  const own = control.getAttribute("aria-label");
  if (own && !own.toLowerCase().startsWith(words.textContent.toLowerCase())) {
    // "named-" tells `leaving` that these change whenever the form is drawn
    for (const e of [words, control]) e.id ||= `named-${++named}`;
    control.setAttribute("aria-labelledby", `${words.id} ${control.id}`);
  }
  // the first end of a range begins a line, so that the other one stands beside it
  return el("label", { className: /\bfrom\b/i.test(label) ? "from" : "" }, words, control);
}

/** A name that can be changed in its place. A long one takes more lines, but it can't have line breaks of its own. */
export function nameBox(value: string, label: string, title = ""): HTMLTextAreaElement {
  const box = el("textarea", { className: "name", rows: 1, value, title, spellcheck: false });
  box.setAttribute("aria-label", label);
  box.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    box.blur();
  });
  // comes before what the list does with it
  box.addEventListener("input", () => {
    if (/[\r\n]/.test(box.value)) box.value = box.value.replace(/\s*[\r\n]+\s*/g, " ");
  });
  return box;
}

/**
 * The name as it looks on the figure, over the box, until the box is typed in: TiO\u2082 instead of TiO_{2}. Of long names
 * that begin alike, `short` is the part that tells them apart. The box always holds the whole name.
 */
export function shownName(box: HTMLTextAreaElement, short = box.value): HTMLElement {
  const full = box.value;
  const nice = el("span", { className: "nice" });
  nice.setAttribute("aria-hidden", "true");
  const whole = el("div", { className: "named" }, box, nice);
  const show = () => {
    const brief = full !== short && box.value === full;
    whole.classList.toggle("abbreviated", brief);
    nice.hidden = !brief && !/[_^]\{[^{}]*\}/.test(box.value);
    nice.replaceChildren(rich(brief ? short : box.value));
  };
  box.addEventListener("input", show);
  show();
  return whole;
}

/** A row of a table that the figure points at while the mouse or the keyboard is on it: where it lies, and how far up on a map. */
export function pointing(row: HTMLTableRowElement, unit: XUnit, x: number, y?: number): HTMLTableRowElement {
  Object.assign(row.dataset, { unit, x: String(x), ...(y !== undefined && { y: String(y) }) });
  return row;
}

export function segment(text: string, on: boolean, click: () => void): HTMLButtonElement {
  const b = el("button", { type: "button", textContent: text, onclick: click });
  b.setAttribute("aria-pressed", String(on));
  return b;
}

/**
 * A row of such buttons. Those that are there already stay, because leaving a text box can redraw the page between the
 * press and the release of the mouse, and a click on a button that was replaced in between is lost. The third part of a
 * choice says what it is for, which the page can show beside it.
 */
export function segments<T extends string>(row: HTMLElement, choices: (readonly [T, string, string?])[], on: T | null, click: (v: T) => void): void {
  const had = [...row.children] as HTMLButtonElement[];
  if (had.length !== choices.length || had.some((b, i) => b.textContent !== choices[i][1])) row.replaceChildren(...choices.map(([, text]) => segment(text, false, () => {})));
  row.classList.toggle("menu", on === null && choices.some((c) => c[2]));
  choices.forEach(([v, text, use], i) => {
    const b = row.children[i] as HTMLButtonElement;
    b.onclick = () => click(v);
    b.dataset.key = v;
    if (use) {
      b.dataset.use = b.title = use;
      b.setAttribute("aria-label", text);
      b.setAttribute("aria-description", use);
    }
    b.setAttribute("aria-pressed", String(v === on));
  });
}

/** Text in which `_{}` and `^{}` become real sub- and superscripts. */
export function rich(text: string): DocumentFragment {
  const out = document.createDocumentFragment();
  let last = 0;
  for (const m of text.matchAll(/([_^~]~?)\{([^{}]*)\}/g)) {
    const inside = m[1].includes("~") ? el("i", {}, m[2]) : m[2];
    out.append(text.slice(last, m.index), m[1][0] === "~" ? inside : el(m[1][0] === "_" ? "sub" : "sup", {}, inside));
    last = m.index + m[0].length;
  }
  out.append(text.slice(last));
  return out;
}

/** The way back from `rich`: the text of a piece of the page with its `_{}` and `^{}`. */
export function unrich(n: Node): string {
  const inside = n instanceof Text ? n.data : [...n.childNodes].map(unrich).join("");
  return n instanceof HTMLElement && (n.tagName === "SUB" || n.tagName === "SUP") ? `${n.tagName === "SUB" ? "_" : "^"}{${inside}}` : inside;
}

/** Long words in a head can be parted, so that they don't make their column wide. What is copied has them whole. */
const parted = (head: string): string => head.replace(/(Capaci)(?=tance)|(Concen)(?=tration)|(Contri)(?=bution)/g, "$&\u00ad");
/** A table that scrolls sideways where it doesn't fit. Text in it can have sub- and superscripts. */
export const table = (head: (string | Node)[], body: HTMLElement[], id = ""): HTMLElement =>
  el("div", { className: "scroll" }, el("table", { id }, el("thead", {}, el("tr", {}, ...head.map((h) => el("th", {}, typeof h === "string" ? rich(parted(h)) : h)))), el("tbody", {}, ...body)));

/** The columns with these heads go below the one before them where the table is too wide for the page, such as "Area %" below "Area". */
export function stacked(t: HTMLTableElement, second: (head: string) => boolean): void {
  const below = [...t.rows[0].cells].map((c, i) => i > 0 && second(unrich(c)));
  const place = below.map(((n) => (under: boolean) => (under ? n : ++n))(0));
  t.classList.add("stacked");
  t.style.setProperty("--columns", String(Math.max(...place)));
  // it isn't laid out as a table there, and still is one
  t.setAttribute("role", "table");
  for (const part of t.children) part.setAttribute("role", "rowgroup");
  for (const row of t.rows) {
    row.setAttribute("role", "row");
    [...row.cells].forEach((c, i) => {
      c.setAttribute("role", c.tagName === "TH" ? "columnheader" : "cell");
      c.style.setProperty("--column", String(place[i]));
      if (below[i]) c.className = "below";
      else if (below[i + 1]) c.className = "above";
    });
  }
}

/** Call each table by the heading above it, or else by this, so that a screen reader can tell them apart. */
export function nameTables(part: HTMLElement, by: string): void {
  for (const t of part.querySelectorAll("table:not([aria-label])")) {
    const above = (t.closest(".scroll") ?? t).previousElementSibling;
    t.setAttribute("aria-label", above?.matches("h3") ? above.textContent : by);
  }
}

/** What makes a bar chart of a table, once the page is ready for that. */
export const barTables: { make?: (grid: Grid) => void } = {};

/** A button that copies something, and what says that it did. */
export function copier(label: string, copy: () => Promise<void>, done: string, props: Partial<HTMLButtonElement> = {}): [button: HTMLElement, said: HTMLElement] {
  const said = el("span", { className: "small" });
  said.setAttribute("role", "status");
  const button = el("button", { type: "button", ...props }, label);
  button.onclick = async () => {
    try {
      await copy();
      said.textContent = done;
    } catch (e) {
      said.textContent = `That didn't work: ${(e as Error).message}`;
    }
  };
  return [button, said];
}

/** One for a table. Word gets a table, Excel numbers to count with, and other programs plain text. */
export const copying = (of: () => Table, id = ""): [copy: HTMLElement, said: HTMLElement] =>
  copier("Copy the table", () => {
    const t = of();
    return toClipboard(copiedTable(t, SAFARI), tabbed(sheetOf(t)));
  }, "Copied. Paste it into Excel or Word.", { className: "quiet", ...(id && { id }) });

/** What there is to doubt in the answer that this is a part of, as it stands there. What is about one sample says which. */
const doubtsAround = (part: HTMLElement): string[] =>
  [...(part.closest("#answer")?.querySelectorAll<HTMLElement>(".warn:not([hidden]), #others-doubts > .small") ?? [])].map((p) =>
    `${p.dataset.of ? `${p.dataset.of}: ` : ""}${[...p.childNodes].filter((n) => !(n instanceof HTMLButtonElement)).map(unrich).join("").trim()}`);

/** A value and its error, which stays in one piece: a narrow column breaks them into two lines, and never into three. */
export const valued = (text: string): Node[] => text.split(/(\u00b1 \S+)/).map((part, i) => (i % 2 ? el("span", { className: "unbroken" }, rich(part)) : rich(part)));

/** A table of plain text with a button that copies it for Excel or Word, and one that draws it as bars where it has names. */
export function copyable(head: string[], rows: string[][], id: string): HTMLElement[] {
  const [copy, copied] = copying(() => ({ head, rows, doubts: doubtsAround(copy) }));
  const grid = fromPage(head.map((h, c) => [h, ...rows.map((r) => r[c]?.trim() ?? "")]));
  const chart = barTables.make && namedIn(grid) ? [el("button", { type: "button", className: "quiet", onclick: () => barTables.make!(grid) }, "Make a bar chart")] : [];
  return [table(head, rows.map((r) => el("tr", {}, ...r.map((c) => el("td", {}, ...valued(c))))), id), el("div", { className: "row" }, copy, ...chart, copied)];
}
