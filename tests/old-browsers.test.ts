import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

/* What a browser says that is too old for the program. That it does so on the page is tried by lane "mistakes" of scripts/smoke.mjs. */

const text = (file: string) => readFileSync(join(import.meta.dirname, "..", file), "utf8");
const script = text("public/started.js");

/** Which elements are hidden once the page has loaded, where the program runs or doesn't. */
function loaded(runs: boolean) {
  const hidden: Record<string, boolean> = { ...(!runs && { "not-started": true }), "page-figure": false };
  const page: { onload?: () => void } = {};
  const getElementById = (id: string) => (id in hidden ? { removeAttribute: () => (hidden[id] = false), setAttribute: () => (hidden[id] = true) } : null);
  runInNewContext(script, { window: page, document: { getElementById } });
  page.onload!();
  return hidden;
}

describe("a browser that is too old", () => {
  it("shows the words in place of a start page on which nothing works", () => {
    expect(loaded(false)).toEqual({ "not-started": false, "page-figure": true });
    expect(loaded(true)).toEqual({ "page-figure": false });
  });

  it("can read the script that shows them", () => {
    expect(script.replace(/\/\*.*?\*\//s, "")).not.toMatch(/=>|`|\?\.|\?\?|\.\.\.|\b(let|const|class|async|await|import|export)\b/);
  });

  it("is told of the same versions on the page, in the README and in the guide", () => {
    const versions = (file: string) => ["Safari", "Firefox", "Chrome", "Edge"].map((name) => text(file).match(new RegExp(`${name} (\\d[\\d.]*\\d)`))?.[1]);
    expect(versions("index.html")).toEqual(["18.4", "127", "111", "111"]);
    for (const file of ["README.md", "docs/README.md"]) expect(versions(file), file).toEqual(versions("index.html"));
  });
});
