/** What the page does when the program itself makes a mistake: it says so, and goes on with the rest. */

import { el } from "./dom";

/** Where to report it, and the words that say what it was, such as "TypeError: x is undefined". */
const report = (e: unknown): (Node | string)[] => ["Please ", el("a", { href: "https://github.com/finnpurcellmilton/quantaplot/issues/new/choose", target: "_blank", rel: "noopener" }, "report it"), ` with these words: \u201c${String(e).slice(0, 300)}\u201d.`];

/** What stands in place of an answer. The error stays in the console, where the browser check looks for it. */
export function instead(e: unknown): HTMLElement {
  console.error(e);
  return el("p", { className: "warn" }, "This measurement stopped because of a mistake in the program. Your data are unchanged. ", ...report(e));
}

/** Do one part of the work. A mistake in it doesn't keep the parts after it from being done. */
export function attempt(part: () => void): void {
  try {
    part();
  } catch (e) {
    reportError(e);
  }
}

let line: HTMLElement | undefined;
/** Whatever nobody caught is told at the top of the page. Extensions of the browser make mistakes of their own. */
function tell(e: unknown, file = ""): void {
  if (/-extension:\/\//.test(`${file} ${(e as Error | undefined)?.stack}`) || (line?.isConnected && line.dataset.what === String(e))) return;
  line?.remove();
  const save = el("button", { type: "button", className: "link", onclick: () => document.getElementById("work")!.click() }, "Save your work");
  const close = el("button", { type: "button", className: "link", onclick: () => line!.remove() }, "Close this");
  line = el("p", { id: "mistake", className: "warn" }, "A mistake in the program stopped it half-way, so a part of this page may be out of date. Your data are unchanged. ", save, ", load the page again and open it. ", ...report(e), " ", close);
  line.dataset.what = String(e);
  line.setAttribute("role", "alert");
  document.querySelector("header")!.after(line);
}
// without an error of its own, it is only a note of the browser about boxes that changed their size
addEventListener("error", (e) => e.error && tell(e.error, e.filename));
addEventListener("unhandledrejection", (e) => tell(e.reason));
