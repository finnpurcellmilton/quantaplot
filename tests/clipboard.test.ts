import { afterEach, describe, expect, it, vi } from "vitest";

/* How copied text and pictures are handed over. That every button does it in time is tried on the page: lanes "writing" and "equations" of scripts/smoke.mjs. */

const HTML = "<p>Figure <!--[if supportFields]>SEQ Figure<![endif]-->1.</p>";
const refused = () => new DOMException("The request is not allowed by the user agent", "NotAllowedError");
const later = <T>(v: T) => new Promise<T>((done) => setTimeout(done, 30, v));

/** A browser as far as copying goes, and a click in it. Safari until version 26.5.2 is one that copies nothing once the click is over. */
async function browser(vendor: string, onlyInClick: boolean) {
  const copied: Record<string, string> = {};
  let [clicking, give] = [false, null as null | ((e: object) => void)];
  const allowed = () => clicking || !onlyInClick;
  vi.stubGlobal("document", {
    addEventListener: (_: string, f: (e: object) => void) => (give = f),
    removeEventListener: () => (give = null),
    execCommand: () => allowed() && give?.({ clipboardData: { setData: (type: string, v: string) => (copied[type] = v) }, preventDefault() {}, stopImmediatePropagation() {} }),
  });
  vi.stubGlobal("ClipboardItem", class { constructor(readonly kinds: Record<string, Promise<Blob>>) {} });
  const write = vi.fn(async ([{ kinds }]: { kinds: Record<string, Promise<Blob>> }[]) => {
    if (!allowed()) throw refused();
    for (const [type, blob] of Object.entries(kinds)) copied[type] = await blob.then((b) => b.text(), () => Promise.reject(refused()));
  });
  vi.stubGlobal("navigator", { vendor, clipboard: { write } });
  vi.resetModules();
  const page = await import("../src/ui/clipboard");
  const click = (work: (c: typeof page) => Promise<void>) => {
    clicking = true;
    setTimeout(() => (clicking = false));
    return work(page);
  };
  return { copied, write, click };
}
const safari = () => browser("Apple Computer, Inc.", true);

afterEach(() => vi.unstubAllGlobals());

describe("copying", () => {
  it("is asked for in Safari as long as the click lasts, though the picture is still being made", async () => {
    const { copied, click } = await safari();
    await click((c) => c.toClipboard(later(HTML), later("Figure 1.")));
    expect(copied).toEqual({ "text/html": HTML, "text/plain": "Figure 1." });
  });

  it("goes the older way elsewhere, which keeps the marks of Word", async () => {
    const { copied, write, click } = await browser("Google Inc.", false);
    await click((c) => c.toClipboard(later(HTML), "Figure 1."));
    expect(copied).toEqual({ "text/html": HTML, "text/plain": "Figure 1." });
    expect(write).not.toHaveBeenCalled();
  });

  it("says why a picture couldn't be made, and not that the browser refused", async () => {
    const fails = () => later(0).then(() => Promise.reject<string>(new Error("the figure has more dots than this browser can draw")));
    for (const { click } of [await safari(), await browser("", false)]) {
      await expect(click((c) => c.toClipboard(fails(), "Figure 1."))).rejects.toThrow("more dots");
      await expect(click((c) => c.copyMade({ "image/png": fails() }))).rejects.toThrow("more dots");
    }
  });

  it("goes on copying text in a browser that knows nothing newer, and says plainly that it is too old for pictures", async () => {
    const { copied, click } = await browser("", false);
    vi.stubGlobal("ClipboardItem", undefined);
    await click((c) => c.toClipboard(HTML, "Figure 1."));
    expect(copied["text/html"]).toBe(HTML);
    await expect(click((c) => c.copyMade({ "image/png": "" }))).rejects.toThrow("this browser is too old to copy it");
  });

  it("says that the browser refused where that is so", async () => {
    const { click } = await safari();
    await expect(click(async (c) => c.toClipboard(await later(HTML), "Figure 1."))).rejects.toThrow("not allowed");
  });
});
