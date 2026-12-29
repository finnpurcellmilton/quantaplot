import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { describe, expect, test } from "vitest";
import { guideFor } from "../src/ui/guide";

/* The guide is read on GitHub, where a link that leads nowhere shows no error. */

const ROOT = join(import.meta.dirname, "..");
const pages = ["README.md", "CHANGELOG.md", "CONTRIBUTING.md", "SECURITY.md", "public/vendor/openreadout/README.md", ...["docs", "validation"].flatMap((d) => readdirSync(join(ROOT, d)).filter((f) => f.endsWith(".md")).map((f) => `${d}/${f}`))];
const text = (page: string) => readFileSync(join(ROOT, page), "utf8");
/** The names that GitHub gives to headings. */
const anchors = (page: string) => [...text(page).matchAll(/^#+ (.+)$/gm)].map(([, h]) => h.trim().toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, "").replaceAll(" ", "-"));

describe("the guide", () => {
  test.each(pages)("%s has no link that leads nowhere", (page) => {
    for (const [, to] of text(page).replace(/`[^`\n]*`/g, "").matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^https?:/.test(to)) continue;
      const [file, anchor] = to.split("#");
      const target = file ? normalize(join(dirname(page), file)).replaceAll("\\", "/") : page;
      expect(existsSync(join(ROOT, target)), `${page}: ${to}`).toBe(true);
      if (anchor) expect(anchors(target), `${page}: ${to}`).toContain(anchor);
    }
  });

  test("every kind of plot has a page there", () => {
    const groups = [...text("src/ui/now.ts").match(/const GROUP_NAME[^{]*\{(.*?)\};/)![1].matchAll(/(?:"([^"]+)"|(\w+)): "/g)].map(([, a, b]) => a ?? b);
    expect(groups).toContain("photon");
    for (const g of [...groups, "nmr 1H", "2d 1H 13C", "dosy 1H", "chemistry", ""]) {
      const [file, anchor] = guideFor(g).split("/docs/")[1].split("#");
      expect(pages).toContain(`docs/${file}`);
      if (g) expect(file, g).not.toBe("README.md");
      if (anchor) expect(anchors(`docs/${file}`)).toContain(anchor);
    }
  });
});
