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

/** What the page said before, and what it says now, as AGENTS.md has it. */
const OLD: [RegExp, string][] = [
  [/\btak(e|es|en|ing) (it |them )?(off|out)\b/i, "subtract a baseline, a background, a blank or a solvent, and remove spikes or scattered light"],
  [/\bturn(s|ed|ing)? (it |them )?(over|upside down)\b/i, "invert"],
  [/\bto suit\b|\bwhat suits\b|\bwhat is usual\b|\blet the program\b/i, "automatic"],
  [/\bwork(s|ed|ing)? (it |them )?out\b/i, "calculate"],
  [/\b(is|are|was|were) parted\b|\bpart them\b/i, "separate"],
  [/\bmoved apart\b/i, "stacked"],
  [/\bthe key\b/i, "the legend"],
  [/\b(saved|your|the) looks?\b/i, "style"],
  [/\bset free\b/i, "exothermic"],
  [/\bHT voltage\b/i, "detector voltage"],
  // but in brackets it can say what JASCO's program calls it
  [/\bg-values?\b(?!\))/i, "g-factor"],
  [/\brecorded signals?\b/i, "FID"],
  [/\bsparse sampling\b/i, "non-uniform sampling"],
  [/\bstick(s|ing)? to the electrode\b/i, "adsorbed species"],
  [/\bsizes? of the crystals\b/i, "crystallite size"],
  [/\bshare of (the )?(light|amplitude|lorentzian)\b/i, "intensity fraction, amplitude fraction, Lorentzian share"],
  [/\bthe ground\b(?! state)/i, "background, or substrate for what a sample lies on"],
];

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
    const guide = readFileSync(join(ROOT, "docs/how-do-i.md"), "utf8");
    const rows = [...guide.matchAll(/^\| (.+?) \| (.+) \|$/gm)].filter(([, q]) => !/^(How do I|---)/.test(q));
    expect(rows.length).toBeGreaterThan(70);
    const lost = rows.flatMap(([, question, answer]) => answer.split(". ").flatMap((sentence) => {
      let there: string[] | undefined;
      return [...sentence.matchAll(/\*\*(.+?)\*\*/g)].flatMap(([, name]) => {
        const found = isLabel(name, there);
        there = inside[name] ?? there;
        return found ? [] : [`${question}: ${name}`];
      });
    }));
    // and those around the tables, but for the one that shows what bold means
    const around = guide.split("\n").filter((line) => !line.startsWith("|")).flatMap((line) => [...line.matchAll(/\*\*(.+?)\*\*/g)].map(([, name]) => name)).filter((name) => name !== "bold" && !inside[name] && !isLabel(name));
    expect([...lost, ...around]).toEqual([]);
  });

  test("answer a question for every tool", () => {
    const guide = readFileSync(join(ROOT, "docs/how-do-i.md"), "utf8");
    const tools = ["src/ui/measure.ts", "src/ui/micrographs.ts"].flatMap((f) => [...files.get(f)!.matchAll(/^ {2}\["\w+", "([^"]+)", "[^"]+"\],$/gm)].map(([, name]) => name));
    expect(tools.length).toBeGreaterThan(40);
    expect(tools.filter((name) => !guide.includes(`**${name}**`))).toEqual([]);
  });
});

describe("the words of the page", () => {
  test("don\u2019t say that a table is below, since on most screens it stands beside the figure", () => {
    expect(lines.flatMap(({ where, said }) => (/\btable (?:below|above)\b/i.test(said) ? [`${where} ${said}`] : []))).toEqual([]);
  });
  test("are the terms of chemists, and not those that they took the place of", () => {
    const back = lines.flatMap(({ where, said }) => OLD.flatMap(([old, now]) => [...said.matchAll(new RegExp(old, "gi"))].map(([m]) => `${where} ${m}. Say: ${now}`)));
    expect(back).toEqual([]);
  });
  test("are those of the guide too", () => {
    // people look for the key, a signal is recorded before it is an FID, and Safari takes out what is meant for Word
    const meant = new Set(["docs/how-do-i.md the key", "docs/nmr.md recorded signal", "docs/many.md takes out"]);
    // not the page of checks, which is rewritten when they are repeated
    const pages = ["README.md", ...readdirSync(join(ROOT, "docs")).filter((f) => f.endsWith(".md") && f !== "checks.md").map((f) => `docs/${f}`)];
    const back = pages.flatMap((f) => readFileSync(join(ROOT, f), "utf8").split("\n").flatMap((said, i) => OLD.flatMap(([old, now]) => [...said.matchAll(new RegExp(old, "gi"))].filter(([m]) => !meant.has(`${f} ${m}`)).map(([m]) => `${f}:${i + 1} ${m}. Say: ${now}`))));
    expect(back).toEqual([]);
  });
});
