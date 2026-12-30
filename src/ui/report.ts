import { YELLOW } from "../core/docx";
import { plainReport, toCheck, type Report } from "../core/working";
import { toClipboard } from "./clipboard";
import { copier, el, rich } from "./dom";

/** What an answer comes to in one sentence, for people who can't see it. */
export function spoken(answer: HTMLElement): string {
  const results = [...answer.querySelectorAll(".results > div")].slice(0, 4).map((d) => `${d.querySelector("dt")!.textContent} ${d.querySelector("b")!.textContent}`);
  const cautions = answer.querySelectorAll(".warn").length;
  if (!results.length) return answer.querySelector(".warn, .small")?.textContent ?? "";
  // what stands above the results can be that a part marked just now holds nothing
  const first = answer.firstElementChild!;
  return `${first.matches("p") ? `${first.textContent} ` : ""}${results.join(", ")}${cautions ? `, with ${cautions === 1 ? "a caution" : `${cautions} cautions`}` : ""}.`;
}

const shown = (text: string, tag: "p" | "b" = "p") => el(tag, {}, rich(text));
/** What there is to doubt, for the clipboard: in yellow, behind the numbers that it is about. */
const inYellow = (doubts: string[]) => doubts.map((d) => `<p><span style="${YELLOW}">${shown(toCheck(d)).innerHTML}</span></p>`).join("");

/** A line as papers print it, with a button that copies it for Word, and what there is to doubt about it. */
export const forPaper = (line: HTMLElement, id: string, doubts: string[] = []): HTMLElement[] => [
  el("h3", {}, "For a paper"), line,
  el("div", { className: "row" }, ...copier("Copy for a paper", () => toClipboard(line.outerHTML + inYellow(doubts), [line, ...doubts.map((d) => shown(toCheck(d)))].map((e) => e.textContent).join("\n")), "Copied. Paste it into Word.", { id })),
];

/** Whether the working is folded away. It is open at first, and after that it stays as it was left, also on the next visit. */
const KEY = "quantaplot-working-folded";
let folded = false;
try {
  folded = localStorage.getItem(KEY) !== null;
} catch {
  // this browser doesn't let the page keep anything
}
function fold(to: boolean): void {
  if (to === folded) return;
  folded = to;
  try {
    to ? localStorage.setItem(KEY, "1") : localStorage.removeItem(KEY);
  } catch {
    // then it holds for this visit
  }
}

/** A value with its number first. An error and its unit, or a unit of several words, are smaller, so that they stay beside it. */
function weighed(value: string): Node[] {
  const [, number, rest] = /^([\d\u2212-][^\s(]*(?: \u00d7 10\^\{[^{}]*\})?) (.+)$/.exec(value) ?? [];
  const long = value.replace(/[_^]\{([^{}]*)\}/g, "$1").length > 15 && !/\d/.test((rest ?? "").replace(/[_^]\{[^{}]*\}/g, ""));
  return number && (rest.startsWith("\u00b1 ") || long) ? [rich(`${number} `), el("small", {}, rich(rest))] : [rich(value)];
}

/**
 * An answer in two parts: what came out, with the cautions and a button that copies it with the working, and that working.
 * `more` goes before that button, and cautions that are `above` aren't said again.
 */
export function reportBlock(title: string, r: Report, more: (Node | string)[] = [], above: string[] = []): [HTMLElement[], HTMLElement[]] {
  const list = el("dl", { className: "results" });
  for (const v of r.results) {
    const value = el("dd", {}, el("b", {}, ...weighed(v.value)));
    if (v.note) value.append(el("span", {}, rich(v.note)));
    // a whole list, such as the bands for a report, is read and not looked at
    list.append(el("div", { className: v.value.length > 45 ? "long" : "" }, el("dt", {}, rich(v.name)), value));
  }
  const lines = [el("ol", {}, ...r.steps.map((s) => el("li", {}, rich(s)))), ...r.sources.map((s) => el("p", { className: "small" }, el("a", { href: s.url, target: "_blank", rel: "noreferrer" }, s.text)))];
  const working = el("details", { className: "working", open: !folded }, el("summary", {}, `Working (${r.steps.length} ${r.steps.length === 1 ? "step" : "steps"})`), ...lines);
  working.ontoggle = () => fold(!working.open);
  const [copy, copied] = copier("Copy the result and working", () => {
    const came = [el("p", {}, shown(title, "b")), ...r.results.map((v) => shown(`${v.name}: ${v.value}${v.note ? ` (${v.note})` : ""}`))];
    return toClipboard(came.map((p) => p.outerHTML).join("") + inYellow(r.cautions) + lines.map((l) => l.outerHTML).join(""), plainReport(title, r));
  }, "Copied.", { className: "quiet", id: "copy-working" });
  return [
    [list, ...r.cautions.filter((c) => !above.includes(c)).map((c) => el("p", { className: "warn" }, rich(c))), el("div", { className: "acts" }, ...more, copy), copied],
    [working],
  ];
}
