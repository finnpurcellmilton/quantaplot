import { docx, onPage, plainText, runs, wordHtml, type Page, type Part, type Run } from "../core/docx";
import type { Source } from "../core/sources";
import { caption, fill, GAPS, methods, type About, type Shown } from "../core/writeup";
import type { Sentence, Written } from "../core/working";
import { version } from "../../package.json";
import { el } from "./dom";
import type { Trace } from "../core/trace";

export interface WriteupHost {
  /** The figure, or each of its panels. */
  shown(): Shown | Shown[];
  /** The measurements to describe, and every trace behind them and the figure. */
  measured(): { written: Written[]; traces: Trace[]; /** How the micrographs were taken. */ about: Sentence[] };
  figure(): Promise<{ png: Uint8Array; widthCm: number; heightCm: number; alt: string }>;
  save(blob: Blob, ext: string): void;
}

const FIELDS: [key: keyof About, label: string, hint: string][] = [
  ["sample", "Sample", "CdSe quantum dots"],
  ["medium", "Solvent or matrix", "toluene"],
  ["excitation", "Excitation (nm)", "400"],
  ["detection", "Detection (nm)", "590"],
  ["held", "How infrared samples were measured", "in KBr discs"],
];
const HEADING: Record<Part, string> = { figure: "Caption", results: "Results", methods: "Methods" };

export function createWriteup(root: HTMLDetailsElement, host: WriteupHost) {
  const about: About = {};
  /** Parts that the user has changed by hand, which are then left alone. */
  const edited = new Set<Part>();
  let sources: Source[] = [];

  const status = el("p", { className: "small" });
  status.setAttribute("role", "status");
  const labels = {} as Record<keyof About, HTMLElement>;
  const fields = el(
    "div",
    { className: "fields" },
    ...FIELDS.map(([key, label, hint]) => {
      const box = el("input", { type: "text", placeholder: `such as ${hint}` });
      box.oninput = () => {
        about[key] = box.value;
        place(key);
      };
      return (labels[key] = el("label", {}, label, box));
    }),
  );

  const part = (name: Part) => {
    const text = el("div", { className: "text" });
    text.contentEditable = "plaintext-only";
    if (text.contentEditable !== "plaintext-only") text.contentEditable = "true";
    text.setAttribute("role", "textbox");
    text.setAttribute("aria-multiline", "true");
    text.setAttribute("aria-label", HEADING[name]);
    text.oninput = () => {
      edited.add(name);
      again.hidden = false;
      // a gap that has been typed over is a gap no longer
      for (const m of text.querySelectorAll("mark")) if (!/^\[.*\]$/s.test(m.textContent)) m.className = "filled";
    };
    const again = el("button", { type: "button", className: "quiet", hidden: true }, "Write it again");
    again.title = "Throw away your changes to this part and write it from the figure";
    again.onclick = () => {
      edited.delete(name);
      again.hidden = true;
      render();
    };
    const copy = el("button", { type: "button", className: "quiet", onclick: () => void send([name]) }, name === "figure" ? "Copy the figure and caption" : `Copy the ${HEADING[name].toLowerCase()}`);
    const box = el("section", { className: "part" }, el("div", { className: "row head" }, el("h3", {}, HEADING[name]), el("span", {}, again, copy)), text);
    return { box, text, again };
  };
  const parts: Record<Part, ReturnType<typeof part>> = { figure: part("figure"), results: part("results"), methods: part("methods") };
  const references = el("ol", { className: "small" });
  parts.methods.box.append(references);

  const all = el("button", { type: "button", className: "primary", id: "copy-word", onclick: () => void send(["figure", "results", "methods"]) }, "Copy it all for Word");
  const save = el("button", { type: "button", id: "docx", onclick: () => void file() }, "Save as a Word file");
  root.append(
    el(
      "div",
      { className: "inside" },
      el("p", { className: "small" }, "Written from your files and the settings of the figure. Fill in the yellow gaps, which are things the files don\u2019t say, and change anything you like. To describe a measurement, add it from its working."),
      fields,
      parts.figure.box,
      parts.results.box,
      parts.methods.box,
      el("div", { className: "row" }, all, save),
      status,
    ),
  );
  root.ontoggle = render;

  /** Show what was typed into a field wherever its gap is, in edited parts too. */
  function place(key: keyof About): void {
    const value = about[key]?.trim();
    for (const m of root.querySelectorAll<HTMLElement>(`[data-gap="${key}"]`)) {
      m.textContent = value || GAPS[key];
      m.className = value ? "filled" : "";
    }
  }

  function piece(r: Run): Node | string {
    if (r.script) return el(r.script === "sub" ? "sub" : "sup", {}, r.text);
    if (!r.gap) return r.text;
    const m = el("mark", {}, r.text);
    const key = (Object.keys(GAPS) as (keyof About)[]).find((k) => GAPS[k] === r.text);
    if (key) m.dataset.gap = key;
    return m;
  }

  function render(): void {
    if (!root.open) return;
    const shown = host.shown();
    const { written, traces, about: pictures } = host.measured();
    const m = methods(shown, traces, written, version, pictures);
    const write = (name: Part, paragraphs: string[]) => {
      parts[name].box.hidden = !paragraphs.length;
      if (!edited.has(name)) parts[name].text.replaceChildren(...paragraphs.map((p) => el("p", {}, ...runs(p).map(piece))));
    };
    write("figure", [caption(shown)]);
    write("results", m.results);
    write("methods", m.methods);
    // the numbers in edited text belong to the list as it was
    if (!edited.has("methods")) {
      sources = m.sources;
      cite();
    }
    for (const [key] of FIELDS) {
      labels[key].hidden = !root.querySelector(`[data-gap="${key}"]`);
      place(key);
    }
    fields.hidden = FIELDS.every(([key]) => labels[key].hidden);
    status.textContent = "";
  }

  const cite = () => references.replaceChildren(...sources.map((s) => el("li", {}, `${s.text}. `, el("a", { href: s.url, target: "_blank", rel: "noreferrer" }, s.url))));

  /** Read a part back as it stands on the page, with the user's changes. */
  function read(name: Part): Run[][] {
    const out: Run[][] = [[]];
    const walk = (node: Node, script?: Run["script"], gap?: boolean): void => {
      if (node instanceof Text) {
        node.data.split("\n").forEach((text, i) => {
          if (i) out.push([]);
          if (text) out.at(-1)!.push({ text, script, gap });
        });
        return;
      }
      if (!(node instanceof HTMLElement)) return;
      if (node.tagName === "BR") return void out.push([]);
      if ((node.tagName === "P" || node.tagName === "DIV") && out.at(-1)!.length) out.push([]);
      for (const c of node.childNodes) walk(c, node.tagName === "SUB" ? "sub" : node.tagName === "SUP" ? "super" : script, gap || (node.tagName === "MARK" && node.className !== "filled"));
    };
    for (const c of parts[name].text.childNodes) walk(c);
    return out.filter((p) => p.some((r) => r.text.trim()));
  }

  async function page(which: Part[]): Promise<Page> {
    const figure = which.includes("figure") ? await host.figure() : { png: new Uint8Array(), widthCm: 0, heightCm: 0, alt: "" };
    return {
      ...figure,
      alt: fill(figure.alt, about),
      caption: which.includes("figure") ? read("figure").flatMap((p, i) => (i ? [{ text: " " }, ...p] : p)) : [],
      sections: (["results", "methods"] as const).filter((n) => which.includes(n) && !parts[n].box.hidden).map((n) => ({ heading: HEADING[n], paragraphs: read(n) })),
      sources: which.includes("methods") ? sources : [],
    };
  }

  function report(done: string, p: Page): void {
    const gaps = [p.caption, ...p.sections.flatMap((s) => s.paragraphs)].flat().filter((r) => r.gap).length;
    status.textContent = [
      done,
      gaps ? `${gaps} ${gaps === 1 ? "gap is" : "gaps are"} still to fill in, in yellow.` : "",
      p.widthCm && onPage(p).shrunk ? "The figure is wider than the page, so it was made smaller, and its text with it. Choose a smaller size to keep the text as set." : "",
    ].filter(Boolean).join(" ");
  }

  async function attempt(work: () => Promise<void>): Promise<void> {
    status.textContent = "";
    try {
      await work();
    } catch (e) {
      status.textContent = `That didn't work: ${(e as Error).message}.`;
    }
  }

  const send = (which: Part[]) =>
    attempt(async () => {
      const p = await page(which);
      await toClipboard(wordHtml(p, base64(p.png)), plainText(p));
      report("Copied. Paste it into Word.", p);
    });

  const file = () =>
    attempt(async () => {
      const p = await page(["figure", "results", "methods"]);
      host.save(new Blob([docx(p)], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }), "docx");
      report("Saved figure.docx to your downloads.", p);
    });

  /* ---------- saved work ---------- */

  /** A piece of text that was changed by hand. `gap` names the field that fills it, or is empty. */
  interface Piece {
    text: string;
    script?: "sub" | "super";
    gap?: string;
    filled?: boolean;
  }

  function pieces(name: Part): Piece[][] {
    const own = (n: Node): Piece[] => {
      if (n instanceof HTMLElement && n.tagName === "MARK") return [{ text: n.textContent, gap: n.dataset.gap ?? "", filled: n.className === "filled" }];
      if (n instanceof HTMLElement && (n.tagName === "SUB" || n.tagName === "SUP")) return [{ text: n.textContent, script: n.tagName === "SUB" ? "sub" : "super" }];
      if (n instanceof HTMLBRElement) return [{ text: "\n" }];
      return n instanceof Text ? [{ text: n.data }] : [...n.childNodes].flatMap(own);
    };
    return [...parts[name].text.childNodes].map(own).filter((p) => p.length);
  }

  const written = ({ text, script, gap, filled }: Piece): Node | string => {
    if (script) return el(script === "sub" ? "sub" : "sup", {}, String(text));
    if (gap === undefined) return String(text);
    const m = el("mark", { className: filled ? "filled" : "" }, String(text));
    if (Object.hasOwn(GAPS, gap)) m.dataset.gap = gap;
    return m;
  };

  const reset = () => {
    edited.clear();
    for (const p of Object.values(parts)) p.again.hidden = true;
  };

  return {
    render,
    reset,
    save: () => ({ open: root.open, about, edited: Object.fromEntries([...edited].map((name) => [name, pieces(name)])), sources: edited.has("methods") ? sources : undefined }),
    load(saved: unknown): void {
      reset();
      const s = (saved ?? {}) as { open?: unknown; about?: Record<string, unknown>; edited?: Record<string, Piece[][]>; sources?: Source[] };
      for (const [key] of FIELDS) {
        const v = s.about?.[key];
        labels[key].querySelector("input")!.value = about[key] = typeof v === "string" ? v : "";
      }
      for (const name of Object.keys(parts) as Part[]) {
        const text = s.edited?.[name];
        if (!text) continue;
        edited.add(name);
        parts[name].again.hidden = false;
        parts[name].text.replaceChildren(...text.map((p) => el("p", {}, ...p.map(written))));
      }
      if (edited.has("methods")) sources = (s.sources ?? []).filter((q) => /^https:\/\//.test(q.url));
      cite();
      root.open = s.open === true;
    },
  };
}

function base64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * Put HTML on the clipboard as it is. The newer clipboard interface cleans HTML first, which takes out
 * the marks that Word numbers a caption by, so it is only used where the older one doesn't work.
 */
async function toClipboard(html: string, text: string): Promise<void> {
  let taken = false;
  const give = (e: ClipboardEvent) => {
    e.clipboardData!.setData("text/html", html);
    e.clipboardData!.setData("text/plain", text);
    e.preventDefault();
    e.stopImmediatePropagation();
    taken = true;
  };
  document.addEventListener("copy", give, { capture: true });
  try {
    document.execCommand("copy");
  } finally {
    document.removeEventListener("copy", give, { capture: true });
  }
  if (!taken) await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([text], { type: "text/plain" }) })]);
}
