import type { Remembered } from "../core/palette";
import { el } from "./dom";

/* Styles that are used again, called looks here: the size, letters, lines, frame and colours of a figure, without its data. They stay in this browser. */

export interface Look {
  /** By the name of their control. */
  controls: Record<string, string | boolean>;
  /** How the traces are drawn, in the order they are plotted in. */
  traces: Remembered[];
  /** The rest of that figure, as in other panels, for samples of the same name. */
  others?: Remembered[];
}

export const KEY = "quantaplot-looks";

function kept(): Record<string, Look> {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    if (typeof all !== "object" || all === null) return {};
    return Object.fromEntries(Object.entries(all as Record<string, Partial<Look>>).flatMap(([name, l]) => (l && typeof l.controls === "object" && Array.isArray(l.traces) ? [[name, l as Look]] : [])));
  } catch {
    return {}; // nothing is kept, or this browser doesn't allow it
  }
}

export function createLooks(root: HTMLElement, host: { now(): Look; use(l: Look): void; /** The look of the figure in a saved file. */ read(f: File): Promise<Look> }): void {
  const names = el("ul", { className: "items" });
  const name = el("input", { type: "text", placeholder: "Name, such as Thesis" });
  name.setAttribute("aria-label", "Name for the style of this figure");
  const said = el("p", { className: "small" });
  said.setAttribute("role", "status");
  const picker = el("input", { type: "file", accept: ".quantaplot", hidden: true });

  function save(all: Record<string, Look>): boolean {
    try {
      localStorage.setItem(KEY, JSON.stringify(all));
      return true;
    } catch {
      said.textContent = "This browser doesn't let the page keep anything. Save the work instead, and take the style from that file later.";
      return false;
    }
  }
  function list(): void {
    names.replaceChildren(
      ...Object.entries(kept()).map(([n, l]) => {
        const use = el("button", { type: "button", className: "quiet open", onclick: () => (host.use(l), (said.textContent = `This figure has the style \u201c${n}\u201d now.`)) }, n);
        use.setAttribute("aria-label", `Use the style ${n}`);
        const remove = el("button", { type: "button", className: "remove", onclick: () => {
          const { [n]: _, ...rest } = kept();
          if (save(rest)) said.textContent = `\u201c${n}\u201d was removed.`;
          list();
        } }, "\u00d7");
        remove.setAttribute("aria-label", `Remove the style ${n}`);
        return el("li", {}, use, remove);
      }),
    );
  }
  const keep = () => {
    const n = name.value.trim();
    if (!n) return name.focus();
    const had = Object.hasOwn(kept(), n);
    if (save({ ...kept(), [n]: host.now() })) {
      said.textContent = had ? `\u201c${n}\u201d is the style of this figure now.` : `Saved as \u201c${n}\u201d.`;
      name.value = "";
    }
    list();
  };
  // a handler that gives back false keeps the key from the box
  name.onkeydown = (e) => {
    if (e.key === "Enter") keep();
  };
  picker.onchange = async () => {
    const file = picker.files![0];
    picker.value = "";
    if (!file) return;
    try {
      host.use(await host.read(file));
      said.textContent = `This figure has the style of ${file.name} now.`;
    } catch (e) {
      said.textContent = (e as Error).message;
    }
  };
  root.append(
    names,
    el("div", { className: "row" }, name, el("button", { type: "button", onclick: keep }, "Save this style")),
    el("button", { type: "button", className: "quiet", onclick: () => picker.click() }, "Take the style of saved work"),
    picker,
    said,
    el("p", { className: "small" }, "A style is the size, text, lines, frame, legend and colours. It is kept in this browser."),
  );
  list();
  // changed somewhere else, such as on another page of this browser
  addEventListener("storage", list);
}
