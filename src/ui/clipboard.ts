import { el } from "./dom";

export function base64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * Safari, and the browsers of iPhones and iPads, which have its engine. It cleans all HTML that a page copies, which takes
 * out the marks that Word knows its own equations and numbers by.
 */
export const SAFARI = /^Apple/.test(navigator.vendor);

/** Something to copy, or the promise of it. */
type Made<T> = T | Promise<T>;

/**
 * Copy with the newer clipboard interface, which takes what is still being made. Safari lets a page copy only as long as
 * the click lasts, so call this before anything is waited for.
 */
export async function copyMade(kinds: Record<string, Made<BlobPart>>): Promise<void> {
  if (typeof ClipboardItem === "undefined") throw new Error("this browser is too old to copy it. Save it as a file instead");
  const blobs = Object.fromEntries(Object.entries(kinds).map(([type, v]) => [type, Promise.resolve(v).then((b) => new Blob([b], { type }))]));
  try {
    await navigator.clipboard.write([new ClipboardItem(blobs)]);
  } catch (e) {
    // where something couldn't be made, the browser only says that it didn't copy
    await Promise.all(Object.values(blobs));
    throw e;
  }
}

/**
 * Put HTML on the clipboard as it is. The newer interface cleans HTML in other browsers too, so there it is only used where
 * the older one, which needs everything to be made, doesn't work.
 */
export async function toClipboard(html: Made<string>, text: Made<string>): Promise<void> {
  if (SAFARI) return copyMade({ "text/html": html, "text/plain": text });
  const [page, words] = await Promise.all([html, text]);
  let taken = false;
  const give = (e: ClipboardEvent) => {
    e.clipboardData!.setData("text/html", page);
    e.clipboardData!.setData("text/plain", words);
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
  if (!taken) await copyMade({ "text/html": page, "text/plain": words });
}

/** A line as papers print it, with a button that copies it for Word. */
export function forPaper(line: HTMLElement, id: string): HTMLElement[] {
  const copied = el("span", { className: "small" });
  copied.setAttribute("role", "status");
  const copy = el("button", { type: "button", id }, "Copy for a paper");
  copy.onclick = async () => {
    try {
      await toClipboard(line.outerHTML, line.textContent!);
      copied.textContent = "Copied. Paste it into Word.";
    } catch (e) {
      copied.textContent = `That didn't work: ${(e as Error).message}`;
    }
  };
  return [el("h3", {}, "For a paper"), line, el("div", { className: "row" }, copy, copied)];
}
