import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

/* An icon is a mask over a plain square, so a button whose drawing is missing shows that square. */

const UI = join(import.meta.dirname, "../src/ui");
const text = (file: string) => readFileSync(join(UI, file), "utf8");
const rules = text("icons.css");
const all = (s: string, r: RegExp) => [...s.matchAll(r)].map((m) => m[1]);
/** The keys in the table of tools of a file, such as "peaks". */
const tools = (file: string) => all(text(file).match(/const TOOLS[^=]*= \[(.*?)^\];/ms)![1], /^ {2}\["(\w+)"/gm);

describe("the icons", () => {
  test("are there for every tool, every kind of note and every button that asks for one", () => {
    const wanted = {
      ":is(#tools, #more-tools) [data-key=": tools("measure.ts").filter((t) => t !== "sphere"), // which is a part of "Quantum yield"
      ".tools [data-key=": tools("micrographs.ts"),
      "[data-kind=": all(text("notes.ts").match(/const NAMES[^=]*= \{(.*?)\};/s)![1], /(\w+): /g),
      "[data-icon=": [...all(text("../../index.html"), /data-icon="(\w+)"/g), ...["sides.ts", "jump.ts"].flatMap((f) => all(text(f), /^ {2}\[".*, "(\w+)"\],$/gm))],
    };
    for (const [where, names] of Object.entries(wanted)) {
      expect(names.length, where).toBeGreaterThan(5);
      expect(names.filter((name) => !rules.includes(`${where}"${name}"]`)), where).toEqual([]);
    }
  });

  test("are all used", () => {
    const used = new Set(all(rules + text("style.css"), /url\("\.\/icons\/([\w-]+\.svg)"\)/g));
    expect(readdirSync(join(UI, "icons")).filter((f) => !used.has(f))).toEqual([]);
  });
});
