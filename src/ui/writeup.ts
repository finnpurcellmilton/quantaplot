import { bracketed, docx, onPage, plainText, runs, USUAL_CM, wordHtml, type Page, type Part, type Run } from "../core/docx";
import { upright } from "../core/ink";
import { rewritten, type Stretch } from "../core/rewrite";
import type { Source } from "../core/sources";
import { checks, type Table } from "../core/tables";
import { captionLines, fill, GAPS, methods, type About, type Line, type Shown } from "../core/writeup";
import { toCheck, type Sentence, type Written } from "../core/working";
import { version } from "../../package.json";
import { base64, SAFARI, toClipboard } from "./clipboard";
import { el, rich, table, unrich } from "./dom";
import type { Lost } from "./panel";
import type { Trace } from "../core/trace";

export interface WriteupHost {
  /** The figure, or each of its panels. */
  shown(): Shown | Shown[];
  /** The measurements to describe, and every trace behind them and the figure. */
  measured(): { written: Written[]; traces: Trace[]; /** How the micrographs were taken. */ about: Sentence[]; lost: Lost[]; /** All names, in one text. */ names: string };
  figure(): Promise<{ png: Uint8Array; widthCm: number; heightCm: number; alt: string }>;
  /** Says what the file is called. */
  save(blob: Blob, ext: string): string;
}

const FIELDS: [key: keyof About, label: string, hint: string][] = [
  ["sample", "Sample", "CdSe quantum dots"],
  ["medium", "Solvent or matrix", "toluene"],
  ["excitation", "Excitation (nm)", "400"],
  ["pulse", "Excitation of the decays (nm)", "405"],
  ["detection", "Detection (nm)", "590"],
  ["held", "How infrared samples were measured", "in KBr discs"],
];
const HEADING: Record<Part, string> = { figure: "Caption", results: "Results", methods: "Methods" };

export function createWriteup(root: HTMLDetailsElement, host: WriteupHost) {
  const about: About = {};
  /** Parts that the user has changed by hand. What was changed is left alone, and the rest goes on following the data. */
  const edited = new Set<Part>();
  /** The sentences and doubts that the program wrote last. One that isn't there any more was taken out by hand. */
  const known: Partial<Record<Part, Set<string>>> = {};
  /** The square brackets in names, which are no gaps. */
  let inNames = new Set<string>();
  /** Every source by its address, those in the text in the order of their numbers, and those whose numbers are fixed. */
  const named = new Map<string, Source>();
  let [sources, fixed]: Source[][] = [[], []];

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
      if (name === "methods") cite();
    };
    // the first click takes all of a yellow part, to type over it or to delete it, and the next one goes into it
    let taken: Element | null = null;
    text.onclick = (e) => {
      const m = (e.target as Element).closest("mark:not(.filled)");
      if (m && m !== taken && getSelection()?.isCollapsed) getSelection()!.selectAllChildren(m);
      taken = m;
    };
    const again = el("button", { type: "button", className: "quiet", hidden: true }, "Write it again");
    again.title = "Throw away your changes to this part and write it from the figure";
    again.onclick = () => {
      edited.delete(name);
      again.hidden = true;
      if (name === "methods") fixed = [];
      render();
    };
    const copy = el("button", { type: "button", className: "quiet", onclick: () => void send([name]) }, name === "figure" ? "Copy the figure and caption" : `Copy the ${HEADING[name].toLowerCase()}`);
    const box = el("section", { className: "part" }, el("div", { className: "row head" }, el("h3", {}, HEADING[name]), el("span", {}, again, copy)), text);
    return { box, text, again };
  };
  const parts: Record<Part, ReturnType<typeof part>> = { figure: part("figure"), results: part("results"), methods: part("methods") };
  const references = el("ol", { className: "small" });
  parts.methods.box.append(references);
  /** The tables under the results. They follow the data, whatever was changed in the text. */
  let tables: Table[] = [];
  const listed = el("div", { id: "tables" });
  parts.results.box.append(listed);

  /** What was in the text and can't be measured any more, which nobody would miss otherwise. */
  const gone = el("div", { id: "not-in-text" });
  const all = el("button", { type: "button", className: "primary", id: "copy-word", onclick: () => void send(["figure", "results", "methods"]) }, "Copy it all for Word");
  const save = el("button", { type: "button", id: "docx", onclick: () => void file() }, "Save as a Word file");
  const together = el("div", { className: "row" }, all, save);
  root.append(
    el(
      "div",
      { className: "inside" },
      together,
      status,
      el("p", { className: "small" }, "Written from your files and the settings of the figure. Yellow is what the files don\u2019t say, and what there is to check about a number. Click it to type over it, or to delete it. Change anything you like: your sentences stay as they are, and the others go on following the data. To describe a measurement, press \u201cAdd it to the methods text\u201d below its result."),
      fields,
      gone,
      parts.figure.box,
      parts.results.box,
      parts.methods.box,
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

  /** Text with its format, where it has one. */
  function formed({ text, script, italic }: Pick<Run, "text" | "script" | "italic">): Node | string {
    const inside = italic ? el("i", {}, String(text)) : String(text);
    return script ? el(script === "sub" ? "sub" : "sup", {}, inside) : inside;
  }

  function piece(r: Run): Node | string {
    if (!r.gap) return formed(r);
    const m = el("mark", {}, r.text);
    const key = (Object.keys(GAPS) as (keyof About)[]).find((k) => GAPS[k] === r.text);
    if (key) m.dataset.gap = key;
    return m;
  }

  function doubt(text: string): HTMLElement {
    const m = el("mark", {}, rich(toCheck(text)));
    m.dataset.doubt = text;
    return m;
  }

  function numbers(urls: string): HTMLElement {
    const n = el("sup");
    n.dataset.cites = urls;
    return n;
  }

  /** A sentence on the page. It keeps what the program wrote, to know later whether somebody changed it. */
  function sentence({ text, cites = [], doubts = [] }: Line): HTMLElement {
    for (const c of cites) named.set(c.url, c);
    const s = el("span", {}, ...runs(text, inNames).map(piece), ...(cites.length ? [numbers(cites.map((c) => c.url).join(" "))] : []), ...doubts.flatMap((d) => [" ", doubt(d)]), " ");
    s.dataset.from = text;
    return s;
  }

  /** What a sentence says as the program writes it: with the gaps that the fields fill, and without its doubts and the numbers of its sources. */
  function said(n: Node): string {
    if (n instanceof Text) return n.data;
    if (!(n instanceof HTMLElement) || n.dataset.cites !== undefined || (n.dataset.doubt !== undefined && n.className !== "filled")) return "";
    const key = n.dataset.gap as keyof About | undefined;
    if (key && [GAPS[key], about[key]?.trim()].includes(n.textContent)) return GAPS[key];
    const inside = [...n.childNodes].map(said).join("");
    return n.tagName === "SUB" ? `_{${inside}}` : n.tagName === "SUP" ? `^{${inside}}` : inside;
  }
  const isOwn = (s: HTMLElement) => said(s).replace(/\s+/g, " ").trim() !== upright(s.dataset.from!).replace(/\s+/g, " ").trim();

  const keysOf = (now: Line[][]) => new Set(now.flat().flatMap((l) => [l.text, ...(l.doubts ?? []).map((d) => `${l.text}\n${d}`)]));

  function write(name: Part, now: Line[][]): void {
    const { box, text } = parts[name];
    if (edited.has(name)) rewrite(text, now, known[name] ?? keysOf(now));
    else text.replaceChildren(...now.map((p) => el("p", {}, ...p.map(sentence))));
    known[name] = keysOf(now);
    box.hidden = !text.textContent.trim();
  }

  /** Write a part again of which some was changed by hand. */
  function rewrite(text: HTMLElement, now: Line[][], before: Set<string>): void {
    const lines = new Map(now.flat().map((l) => [l.text, l]));
    const here = (n: Node): Stretch & { node: Node } => ({ node: n, ...(n instanceof HTMLElement && n.dataset.from !== undefined && { from: n.dataset.from, own: isOwn(n) }) });
    const stands = [...text.childNodes].map((p) => (p instanceof HTMLElement && /^(P|DIV)$/.test(p.tagName) ? [...p.childNodes] : [p]).map(here));
    const next = rewritten(stands, now.map((p) => p.map((l) => l.text)), before).map((p) => p.map((q) => {
      if ("comes" in q) return sentence(lines.get(q.comes)!);
      const s = q.stays.node as HTMLElement;
      if (q.old) outdated(s);
      else if (q.stays.from !== undefined) doubts(s, lines.get(q.stays.from)!, before);
      return s;
    }));
    // where nothing comes or goes, the page isn't touched, or the place of the cursor would be lost
    if (JSON.stringify(next.map((p) => p.length)) === JSON.stringify(stands.map((p) => p.length)) && next.flat().every((n, i) => n === stands.flat()[i].node)) return;
    text.replaceChildren(...next.map((p) => el("p", {}, ...p)));
  }

  const behind = (s: HTMLElement, note: HTMLElement) => s.append(/\s$/.test(s.textContent) ? "" : " ", note, " ");

  /** The words of the user stay, but what they were about has changed. From here on the sentence is theirs alone. */
  function outdated(s: HTMLElement): void {
    delete s.dataset.from;
    behind(s, el("mark", {}, toCheck("this sentence was changed by hand, and the data or settings behind it have changed since.")));
  }

  /** Bring a sentence that stays the doubts that are new, and take away those that hold no more. */
  function doubts(s: HTMLElement, l: Line, before: Set<string>): void {
    const [there, now] = [[...s.querySelectorAll<HTMLElement>("[data-doubt]")], l.doubts ?? []];
    for (const m of there) if (!now.includes(m.dataset.doubt!) && m.className !== "filled") m.remove();
    for (const d of now) if (!there.some((m) => m.dataset.doubt === d) && !before.has(`${l.text}\n${d}`)) behind(s, doubt(d));
  }

  function render(): void {
    if (!root.open) return;
    const shown = host.shown();
    const { written, traces, about: pictures, lost, names } = host.measured();
    inNames = bracketed(names);
    gone.replaceChildren(...lost.map((q) => el("p", { className: "warn" }, el("b", {}, rich(q.what)), `: this was in the text and can\u2019t be measured any more. ${q.why} `, el("button", { type: "button", className: "undo", onclick: () => {
      q.forget();
      render();
    } }, "Leave it out"))));
    const { lines, tables: now } = methods(shown, traces, written, version, pictures);
    tables = now;
    listed.replaceChildren(...tables.flatMap((t, i) => [
      el("p", {}, el("b", {}, `Table ${i + 1}. `), rich(t.title ?? "")),
      table(t.head, [...t.rows, ...(t.foot ?? [])].map((r) => el("tr", {}, ...r.map((c) => el("td", {}, rich(c)))))),
      ...checks(t).map((d) => el("p", {}, el("mark", {}, rich(d)))),
    ]));
    listed.querySelectorAll("table").forEach((t, i) => t.setAttribute("aria-label", `Table ${i + 1}`));
    write("figure", [captionLines(shown, written)]);
    write("results", lines.results);
    write("methods", lines.methods);
    cite();
    for (const [key] of FIELDS) {
      labels[key].hidden = !root.querySelector(`[data-gap="${key}"]`);
      place(key);
    }
    fields.hidden = FIELDS.every(([key]) => labels[key].hidden);
    status.textContent = "";
  }

  /** Number the sources in the order in which the text names them, whoever wrote it. */
  function cite(): void {
    sources = [...fixed];
    for (const n of parts.methods.text.querySelectorAll<HTMLElement>("[data-cites]")) {
      const of = n.dataset.cites!.split(" ").flatMap((url) => named.get(url) ?? []);
      for (const s of of) if (!sources.some((q) => q.url === s.url)) sources.push(s);
      const now = of.map((s) => sources.findIndex((q) => q.url === s.url) + 1).sort((a, b) => a - b).join(",");
      if (n.textContent !== now) n.textContent = now;
    }
    references.replaceChildren(...sources.map((s) => el("li", {}, `${s.text}. `, el("a", { href: s.url, target: "_blank", rel: "noreferrer" }, s.url))));
  }

  /** Read a part back as it stands on the page, with the user's changes. */
  function read(name: Part): Run[][] {
    const out: Run[][] = [[]];
    const walk = (node: Node, script?: Run["script"], gap?: boolean, italic?: boolean): void => {
      if (node instanceof Text) {
        node.data.split("\n").forEach((text, i) => {
          if (i) out.push([]);
          if (text) out.at(-1)!.push({ text, script, italic, gap });
        });
        return;
      }
      if (!(node instanceof HTMLElement)) return;
      if (node.tagName === "BR") return void out.push([]);
      if ((node.tagName === "P" || node.tagName === "DIV") && out.at(-1)!.length) out.push([]);
      for (const c of node.childNodes) walk(c, node.tagName === "SUB" ? "sub" : node.tagName === "SUP" ? "super" : script, gap || (node.tagName === "MARK" && node.className !== "filled"), italic || node.tagName === "I");
    };
    for (const c of parts[name].text.childNodes) walk(c);
    for (const p of out) {
      // a yellow part that was taken out leaves a space too many
      let end = " ";
      for (const r of p) {
        r.text = (end + r.text).replace(/\s{2,}/g, " ").slice(1);
        end = r.text.slice(-1) || end;
      }
      while (p.length && !p.at(-1)!.text.trim()) p.pop();
      if (p.length) p.at(-1)!.text = p.at(-1)!.text.trimEnd();
    }
    return out.filter((p) => p.length);
  }

  async function page(which: Part[]): Promise<Page> {
    const figure = which.includes("figure") ? await host.figure() : { png: new Uint8Array(), widthCm: 0, heightCm: 0, alt: "" };
    return {
      ...figure,
      alt: fill(figure.alt, about),
      caption: which.includes("figure") ? read("figure").flatMap((p, i) => (i ? [{ text: " " }, ...p] : p)) : [],
      sections: (["results", "methods"] as const).filter((n) => which.includes(n) && !parts[n].box.hidden).map((n) => ({ heading: HEADING[n], paragraphs: read(n), ...(n === "results" && { tables }) })),
      sources: which.includes("methods") ? sources : [],
    };
  }

  function report(done: string, which: Part[], p: Page, copied: boolean): void {
    const { width, shrunk } = onPage(p);
    const yellow = which.filter((n) => !parts[n].box.hidden).flatMap((n) => [...parts[n].box.querySelectorAll("mark:not(.filled)")]);
    const checks = yellow.filter((m) => m.textContent.startsWith("[Check: ")).length;
    const still = [checks && `${checks} ${checks === 1 ? "thing" : "things"} to check`, yellow.length - checks && `${yellow.length - checks} ${yellow.length - checks === 1 ? "gap" : "gaps"} to fill in`].filter(Boolean);
    status.textContent = [
      done,
      still.length ? `Still in yellow: ${still.join(" and ")}.` : "",
      p.widthCm && !copied && shrunk ? "The figure is wider than the page, so it was made smaller, and its text with it. Choose a smaller size to keep the text as set." : "",
      p.widthCm && copied && width > USUAL_CM ? `The figure is ${Number(p.widthCm.toFixed(2))} cm wide, and a page in Word with the usual margins has room for ${USUAL_CM} cm. Choose \u201cWord page\u201d as the size under Settings if it sticks out.` : "",
    ].filter(Boolean).join(" ");
  }

  /** Do this, and say what came of it beside the button for these parts, as the end of the text can lie far below the window. */
  async function attempt(which: Part[], work: () => Promise<void>): Promise<void> {
    status.textContent = "";
    (which.length > 1 ? together : parts[which[0]].box.querySelector(".head")!).after(status);
    try {
      await work();
    } catch (e) {
      status.textContent = `That didn't work: ${(e as Error).message}.`;
    }
  }

  const send = (which: Part[]) =>
    attempt(which, async () => {
      const made = page(which);
      await toClipboard(made.then((p) => wordHtml(p, base64(p.png))), made.then(plainText));
      const plain = SAFARI && which.includes("figure") ? " Safari copies the number of the figure as plain text, so Word doesn\u2019t count it. \u201cSave as a Word file\u201d gives a number that Word counts." : "";
      report(`Copied. Paste it into Word.${plain}`, which, await made, true);
    });

  const file = (which: Part[] = ["figure", "results", "methods"]) =>
    attempt(which, async () => {
      const p = await page(which);
      const name = host.save(new Blob([docx(p)], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }), "docx");
      report(`Saved ${name} to your downloads.`, which, p, false);
    });

  /* ---------- saved work ---------- */

  /** A piece of text that was changed by hand. `gap` names the field that fills it, or is empty. */
  interface Piece {
    text: string;
    script?: "sub" | "super";
    italic?: boolean;
    gap?: string;
    filled?: boolean;
    /** The doubt that it is about, and the addresses of the sources whose numbers stand here. */
    doubt?: string;
    cites?: string;
  }
  /** A sentence, with what the program wrote in its place, or text between two of them. */
  interface Saved {
    from?: string;
    pieces: Piece[];
  }
  interface SavedPart {
    known: string[];
    text: Saved[][];
  }

  function pieces(name: Part): SavedPart {
    const own = (n: Node): Piece[] => {
      if (n instanceof HTMLBRElement) return [{ text: "\n" }];
      if (!(n instanceof HTMLElement)) return n instanceof Text ? [{ text: n.data }] : [];
      const { gap = "", doubt, cites } = n.dataset;
      if (cites !== undefined) return [{ text: n.textContent, cites }];
      if (n.tagName === "MARK") return [{ text: unrich(n), gap, filled: n.className === "filled", ...(doubt !== undefined && { doubt }) }];
      if (n.tagName === "SUB" || n.tagName === "SUP") return [{ text: n.textContent, script: n.tagName === "SUB" ? "sub" : "super", ...(n.querySelector("i") && { italic: true }) }];
      if (n.tagName === "I") return [{ text: n.textContent, italic: true }];
      return [...n.childNodes].flatMap(own);
    };
    const saved = (n: Node): Saved => ({ ...(n instanceof HTMLElement && n.dataset.from !== undefined && { from: n.dataset.from }), pieces: own(n) });
    const text = [...parts[name].text.childNodes].map((p) => (p instanceof HTMLElement && p.dataset.from === undefined && p.childNodes.length ? [...p.childNodes] : [p]).map(saved).filter((s) => s.pieces.length));
    return { known: [...(known[name] ?? [])], text: text.filter((p) => p.length) };
  }

  const written = ({ text, script, italic, gap, filled, doubt, cites }: Piece): Node | string => {
    if (cites !== undefined) return numbers(String(cites));
    if (gap === undefined) return formed({ text, script, italic });
    const m = el("mark", { className: filled ? "filled" : "" }, rich(String(text)));
    if (Object.hasOwn(GAPS, gap)) m.dataset.gap = gap;
    if (doubt !== undefined) m.dataset.doubt = String(doubt);
    return m;
  };

  const stretch = (s: Saved): HTMLElement => {
    const e = el("span", {}, ...s.pieces.map(written));
    if (s.from !== undefined) e.dataset.from = String(s.from);
    return e;
  };

  const reset = () => {
    edited.clear();
    fixed = [];
    for (const name of Object.keys(parts) as Part[]) {
      parts[name].again.hidden = true;
      delete known[name];
    }
    for (const [key] of FIELDS) {
      labels[key].querySelector("input")!.value = "";
      delete about[key];
    }
  };

  return {
    render,
    reset,
    save: () => ({ open: root.open, about: { pulse: "", ...about }, edited: Object.fromEntries([...edited].map((name) => [name, pieces(name)])), sources: edited.has("methods") ? sources : undefined }),
    load(saved: unknown): void {
      reset();
      const s = (saved ?? {}) as { open?: unknown; about?: Record<string, unknown>; edited?: Record<string, Piece[][] | SavedPart>; sources?: Source[] };
      const list = (s.sources ?? []).filter((q) => /^https:\/\//.test(q.url));
      for (const q of list) named.set(q.url, q);
      for (const [key] of FIELDS) {
        // versions before 0.35 had one field for the excitation of spectra and decays
        const v = s.about?.[key] ?? (key === "pulse" ? s.about?.excitation : undefined);
        labels[key].querySelector("input")!.value = about[key] = typeof v === "string" ? v : "";
      }
      for (const name of Object.keys(parts) as Part[]) {
        const text = s.edited?.[name];
        if (!text) continue;
        edited.add(name);
        parts[name].again.hidden = false;
        if (!Array.isArray(text)) {
          known[name] = new Set(text.known);
          parts[name].text.replaceChildren(...text.text.map((p) => el("p", {}, ...p.map(stretch))));
          continue;
        }
        // versions before 0.35 didn't keep which sentences were changed, and only their list has the right numbers
        parts[name].text.replaceChildren(...text.map((p) => el("p", {}, ...p.map(written))), el("p", {}, el("mark", {}, toCheck("this part was changed by hand in an older version of Quantaplot, and may not fit the data any more."))));
        if (name === "methods") fixed = list;
      }
      cite();
      // going back a step leaves the card as it is
      if (typeof s.open === "boolean") root.open = s.open;
    },
  };
}
