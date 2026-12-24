import { el } from "./dom";

/* PDF files are made by the browser's own print window, which puts the letters into the file as text with their font. */

let frame: HTMLIFrameElement | undefined;
/** Gives the page its own title back. */
let restore = () => {};

/** Print a drawing on a page of exactly its size. `title` becomes the name of the file. */
export async function printDrawing(svg: string, title: string): Promise<void> {
  const size = /<svg[^>]*? width="([\d.]+(?:cm|pt|mm))" height="([\d.]+(?:cm|pt|mm))"/.exec(svg);
  if (!size) throw new Error("the drawing has no size");
  frame?.remove();
  frame = el("iframe", { className: "printing", title: "The page to be printed" });
  frame.setAttribute("aria-hidden", "true");
  document.body.append(frame);
  const page = frame.contentWindow!;
  const doc = frame.contentDocument!;
  doc.title = title;
  doc.body.innerHTML = svg; // the drawings escape their text
  // the policy of the page allows rules that a script makes, and no others
  const sheet = new (page as Window & typeof globalThis).CSSStyleSheet();
  sheet.insertRule(`@page { size: ${size[1]} ${size[2]}; margin: 0; }`);
  sheet.insertRule("html, body { margin: 0; padding: 0; }");
  // out of the flow it can't start a second page, when its height was rounded up
  sheet.insertRule(`svg { position: fixed; left: 0; top: 0; width: ${size[1]}; height: ${size[2]}; -webkit-print-color-adjust: exact; print-color-adjust: exact; }`);
  doc.adoptedStyleSheets = [sheet];
  await Promise.all([...doc.querySelectorAll("image")].map((i) => (i as SVGImageElement & { decode?(): Promise<void> }).decode?.().catch(() => {})));
  // browsers name the file after the page around it
  restore();
  const own = document.title;
  document.title = title;
  const back = (restore = () => {
    // a second file can be on its way by the time this one is done
    if (restore === back) document.title = own;
  });
  page.addEventListener("afterprint", back, { once: true });
  // let the page say what to do first, because it stands still while the window is open
  await new Promise((done) => setTimeout(done, 60));
  page.focus();
  page.print();
  setTimeout(back, 1000);
}

/** What to do in the window that opens. */
export const PRINTING = "In the window that opens, choose \u201cSave as PDF\u201d as the printer. The page has exactly the size of the drawing.";
