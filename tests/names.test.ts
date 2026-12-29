import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

/* The names of buttons and settings, which messages repeat in quotation marks. When a name changes, the sentences that lead to it have to follow. */

const ROOT = join(import.meta.dirname, "..");
const spelled = (s: string) => s.replace(/\\u([0-9a-f]{4})/gi, (_, c) => String.fromCharCode(parseInt(c, 16))).replace(/&#x([0-9a-f]+);/gi, (_, c) => String.fromCodePoint(parseInt(c, 16)));
/** The files of the page by their paths, without comments, and with every character as it is read on the page. */
const files = new Map(
  ["index.html", ...readdirSync(join(ROOT, "src"), { recursive: true }).map((f) => `src/${String(f).replaceAll("\\", "/")}`).filter((f) => f.endsWith(".ts"))].map((f) => [
    f,
    spelled(readFileSync(join(ROOT, f), "utf8").replace(/\/\*.*?\*\/|<!--.*?-->|^[ \t]*\/\/[^\n]*/gms, (c) => c.replace(/[^\n]/g, ""))),
  ]),
);
const lines = [...files].flatMap(([file, text]) => text.split("\n").map((said, i) => ({ where: `${file}:${i + 1}`, said })));

/** Is this a label in one of these files, or the beginning of one, as "Word page" is of "Word page, 15.9 cm wide"? */
function isLabel(name: string, there: string[] = [...files.keys()]): boolean {
  const plain = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // the first word can be put in, as in `${metal} K\u03b1\u2081 only`
  const rest = name.includes(" ") ? `|\`\\$\\{[^}]*\\} ${plain(name.slice(name.indexOf(" ") + 1))}` : "";
  const [text, html] = [new RegExp(`(?:["'\`] ?${plain(name)}${rest})(?:["'\`,:]| \\()`), new RegExp(`>\\s*${plain(name)}\\s*[<,:(]`)];
  return there.some((f) => (f.endsWith(".ts") ? text : html).test(files.get(f)!));
}

/** Words in quotation marks that aren't names on this page: names in other programs and in files, or just words. */
const ELSEWHERE = new Set([
  "Export ASCII data", "Auto", "relative amplitude",
  "Frequency (Hz)", "Z\u2032 (\u03a9)", "\u2212Z\u2033 (\u03a9)", "(K)",
  "C 1s", "Dots 2 h absorption", "Dots 2 h emission",
]);
/** What stands in a card or in a tool, by the files that make it. */
const PLACES: Record<string, string[]> = {
  "Prepare the data": ["src/ui/prepare.ts", "src/ui/charges.ts", "src/ui/charged.ts"],
  "Process the spectrum": ["src/ui/nmrsteps.ts"],
  "Process the 2D spectrum": ["src/ui/planesteps.ts"],
  "Identify phases": ["src/ui/diffraction.ts"],
  Series: ["src/ui/series.ts"],
  Measure: ["src/ui/measure.ts"],
  Settings: ["index.html"],
  "Draw as": ["index.html"],
  "Size and text": ["index.html"],
};

const Q = "\u201c([^\u201c\u201d]+)\u201d";
const all = (r: RegExp) => lines.flatMap(({ where, said }) => [...said.matchAll(r)].map((m) => ({ where, m })));

describe("the names in messages", () => {
  test("are names on the page", () => {
    // what is put in while the program runs, such as the name of a trace, has a ${ in it
    const named = all(new RegExp(Q, "g")).filter(({ m: [, name] }) => !name.includes("${") && !ELSEWHERE.has(name));
    expect(named.length).toBeGreaterThan(50);
    expect(named.filter(({ m: [, name] }) => !isLabel(name)).map(({ where, m: [name] }) => `${where} ${name}`)).toEqual([]);
  });

  test("lead to the place where they are", () => {
    const pairs = [
      ...all(new RegExp(`${Q}[^.\u201c\u201d]*? under (?:${Q}|(Measure|Settings|Series)\\b)`, "g")).map(({ where, m }) => ({ where, name: m[1], place: m[2] ?? m[3] })),
      ...all(new RegExp(`under ${Q}, with ${Q}`, "g")).map(({ where, m }) => ({ where, name: m[2], place: m[1] })),
    ];
    expect(pairs.length).toBeGreaterThan(9);
    expect(pairs.filter(({ name, place }) => !PLACES[place] || !isLabel(name, PLACES[place])).map(({ where, name, place }) => `${where} ${name}, under ${place}`)).toEqual([]);
  });
});

describe("the names in the guide", () => {
  test("lead from a question to a place on the page", () => {
    // the three tabs beside the figure stand in one file, one below the other
    const [, ...tabs] = /<div class="desk">(.*)<section class="settings"(.*)<div id="save">(.*)/s.exec(files.get("index.html")!)!;
    ["Tools", "Settings", "Save"].forEach((name, i) => files.set(name, tabs[i]));
    /** What comes behind these names in an answer is there. */
    const inside: Record<string, string[]> = { ...PLACES, Tools: ["Tools", "src/ui/measure.ts", "src/ui/micrographs.ts"], Settings: ["Settings"], Save: ["Save"] };
    const rows = [...readFileSync(join(ROOT, "docs/how-do-i.md"), "utf8").matchAll(/^\| (.+?) \| (.+) \|$/gm)].filter(([, q]) => !/^(How do I|---)/.test(q));
    expect(rows.length).toBeGreaterThan(70);
    const lost = rows.flatMap(([, question, answer]) => answer.split(". ").flatMap((sentence) => {
      let there: string[] | undefined;
      return [...sentence.matchAll(/\*\*(.+?)\*\*/g)].flatMap(([, name]) => {
        const found = isLabel(name, there);
        there = inside[name] ?? there;
        return found ? [] : [`${question}: ${name}`];
      });
    }));
    expect(lost).toEqual([]);
  });
});
