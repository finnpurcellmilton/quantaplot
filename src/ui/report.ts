import { plainReport, type Report } from "../core/working";
import { el, rich } from "./dom";

/** What an answer comes to in one sentence, for people who can't see it. */
export function spoken(answer: HTMLElement): string {
  const results = [...answer.querySelectorAll(".results > div")].slice(0, 4).map((d) => `${d.querySelector("dt")!.textContent} ${d.querySelector("b")!.textContent}`);
  const cautions = answer.querySelectorAll(".warn").length;
  if (!results.length) return answer.querySelector(".warn, .small")?.textContent ?? "";
  // what stands above the results can be that a part marked just now holds nothing
  const first = answer.firstElementChild!;
  return `${first.matches("p") ? `${first.textContent} ` : ""}${results.join(", ")}${cautions ? `, with ${cautions === 1 ? "a caution" : `${cautions} cautions`}` : ""}.`;
}

/** An answer with its working, and a button that copies both. `more` goes beside that button, and cautions that are `above` aren't said again. */
export function reportBlock(title: string, r: Report, more: (Node | string)[] = [], above: string[] = []): HTMLElement[] {
  const list = el("dl", { className: "results" });
  for (const v of r.results) {
    const value = el("dd", {}, el("b", {}, rich(v.value)));
    if (v.note) value.append(el("span", {}, rich(v.note)));
    list.append(el("div", {}, el("dt", {}, rich(v.name)), value));
  }
  const copied = el("span", { className: "small" });
  copied.setAttribute("role", "status");
  const working = el("div", { className: "working" }, el("ol", {}, ...r.steps.map((s) => el("li", {}, rich(s)))));
  for (const s of r.sources) working.append(el("p", { className: "small" }, el("a", { href: s.url, target: "_blank", rel: "noreferrer" }, s.text)));
  const copy = el("button", { type: "button", className: "quiet", id: "copy-working" }, "Copy the result and working");
  copy.onclick = async () => {
    try {
      const html = el("div", {}, el("p", {}, el("b", {}, rich(title))), working.cloneNode(true) as HTMLElement);
      html.firstElementChild!.after(...r.results.map((v) => el("p", {}, rich(`${v.name}: ${v.value}${v.note ? ` (${v.note})` : ""}`))));
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/plain": new Blob([plainReport(title, r)], { type: "text/plain" }),
          "text/html": new Blob([html.innerHTML], { type: "text/html" }),
        }),
      ]);
      copied.textContent = "Copied.";
    } catch (e) {
      copied.textContent = `That didn't work: ${(e as Error).message}`;
    }
  };
  return [list, ...r.cautions.filter((c) => !above.includes(c)).map((c) => el("p", { className: "warn" }, rich(c))), el("h3", {}, "Working"), working, el("div", { className: "row" }, copy, ...more, copied)];
}
