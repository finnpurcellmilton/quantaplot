import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { describe, expect, test } from "vitest";
import { guideFor } from "../src/ui/guide";

/* The guide is read on GitHub, where a link that leads nowhere shows no error. */

const ROOT = join(import.meta.dirname, "..");
const pages = ["README.md", "CHANGELOG.md", "CONTRIBUTING.md", "AGENTS.md", "SECURITY.md", "public/vendor/openreadout/README.md", ...["docs", "validation"].flatMap((d) => readdirSync(join(ROOT, d)).filter((f) => f.endsWith(".md")).map((f) => `${d}/${f}`))];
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

  test("scripts/pictures.mjs makes every picture that is shown, and no others", () => {
    const made = [...text("scripts/pictures.mjs").matchAll(/^ {2}async "?([\w-]+)"?\(\) \{$/gm)].map(([, name]) => `${name}.png`).sort();
    const shown = pages.flatMap((page) => [...text(page).matchAll(/!\[[^\]]*\]\((?:docs\/)?([\w-]+\.png)\)/g)].map(([, file]) => file));
    expect(made.length).toBeGreaterThan(30);
    expect([...new Set(shown)].sort()).toEqual(made);
    expect(readdirSync(join(ROOT, "docs")).filter((f) => f.endsWith(".png")).sort()).toEqual(made);
  });

  test("AGENTS.md names only files, words and commands that are there", () => {
    const code = ["src", "tests", "scripts"].flatMap((d) => readdirSync(join(ROOT, d), { recursive: true, encoding: "utf8" }).filter((f) => /\.(ts|mjs)$/.test(f)).map((f) => text(`${d}/${f}`))).join("\n");
    const { scripts } = JSON.parse(text("package.json"));
    const there = (name: string) => {
      const command = /npm (?:run )?(\S+)/.exec(name)?.[1];
      if (command) return command in scripts;
      if (["", "src"].some((folder) => existsSync(join(ROOT, folder, name)))) return true;
      return !/\.(ts|mjs|md|txt)$/.test(name) && code.includes(name.replace(/\(.*/, ""));
    };
    const names = [...text("AGENTS.md").matchAll(/`([^`]+)`/g)].map(([, name]) => name.replace(/^npx vitest run /, "")).filter((name) => !name.startsWith("npx ") && !name.includes("*"));
    expect(names.length).toBeGreaterThan(50);
    expect(names.filter((name) => !there(name))).toEqual([]);
  });

  test("formats that were never tried with a real file are marked on the start page and in the README", () => {
    const rows = [...text("docs/files.md").matchAll(/^\| ([^*|][^|]*) \| ([^|]+) \| ([^|]*) ?\|/gm)].map(([, who, files, tried]) => ({ who: `${who} ${files}`, none: tried.trim() === "none yet" }));
    const untried = rows.filter((r) => r.none).map((r) => r.who).join("; ");
    const list = text("index.html").match(/<dl>.*<\/dl>/s)![0];
    const marked = [...list.matchAll(/([.\w]+)\)?\*/g), ...text("README.md").matchAll(/(\w+)\\\*/g)].map((m) => m[1]);
    expect(marked.length).toBeGreaterThan(12);
    expect(marked.filter((name) => !untried.includes(name))).toEqual([]);
    // and no ending in the list lacks the mark, unless the table has it in another row too
    const others = rows.filter((r) => !r.none).map((r) => r.who).join("; ");
    const endings = [...untried.matchAll(/`(\.[\w-]+)`/g)].map((m) => m[1]).filter((e) => !others.includes(`\`${e}\``));
    expect(endings.filter((e) => new RegExp(`\\${e}\\b(?!\\)?\\*)`).test(list))).toEqual([]);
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
