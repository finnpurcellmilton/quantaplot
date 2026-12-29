import { el } from "./dom";

/* Buttons that put a symbol where the user was typing: into a title, the name of a trace, or a note. */

const SIGNS: [text: string, name: string][] = [
  ["\u03b1", "alpha"], ["\u03b2", "beta"], ["\u03b3", "gamma"], ["\u03b4", "delta"], ["\u0394", "Delta"], ["\u03b5", "epsilon"], ["\u03b8", "theta"], ["\u03bb", "lambda"], ["\u03bc", "mu"], ["\u03bd", "nu"], ["\u03c0", "pi"], ["\u03c3", "sigma"], ["\u03c4", "tau"], ["\u03a6", "Phi"], ["\u03a9", "Omega"],
  ["\u00c5", "angstrom"], ["\u00b0", "degree"], ["\u00b1", "plus or minus"], ["\u00d7", "times"], ["\u00b7", "middle dot"], ["\u2192", "arrow"], ["\u2248", "about"], ["\u2264", "at most"], ["\u2265", "at least"], ["\u2013", "dash of a range"], ["\u2212", "minus"],
];

type Field = HTMLInputElement | HTMLTextAreaElement;
const isField = (e: EventTarget | null): e is Field => e instanceof HTMLTextAreaElement || (e instanceof HTMLInputElement && e.type === "text");

/** `page` is where the fields are, and `first` the one to use before anything was typed. */
export function symbols(row: HTMLElement, page: HTMLElement, first: Field): void {
  let last: Field = first;
  page.addEventListener("focusin", (e) => {
    if (isField(e.target)) last = e.target;
  });
  const put = (before: string, after = "") => {
    // Safari has no checkVisibility before 17.4
    const field = last.isConnected && (last.checkVisibility?.() ?? true) ? last : first;
    const [from, to] = [field.selectionStart ?? field.value.length, field.selectionEnd ?? field.value.length];
    const chosen = field.value.slice(from, to);
    field.focus();
    field.setRangeText(before + (after ? chosen + after : ""), from, to, "end");
    // with nothing chosen, the next thing typed goes between the brackets
    if (after && !chosen) field.setSelectionRange(from + before.length, from + before.length);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const button = (label: string | Node, name: string, click: () => void) => {
    const b = el("button", { type: "button", title: name, onclick: click }, label);
    b.setAttribute("aria-label", name);
    // the text field keeps what is chosen in it
    b.onpointerdown = (e) => e.preventDefault();
    return b;
  };
  row.replaceChildren(
    ...SIGNS.map(([s, name]) => button(s, name, () => put(s))),
    button(el("span", {}, "x", el("sub", {}, "2")), "Subscript", () => put("_{", "}")),
    button(el("span", {}, "x", el("sup", {}, "2")), "Superscript", () => put("^{", "}")),
  );
}
