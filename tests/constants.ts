/**
 * A fingerprint of every table of constants, so that no number in one changes by mistake: a wrong constant gives wrong
 * results without any other sign. `npm run constants` writes them into constants.txt, and constants.test.ts compares.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseSync } from "vite";

const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

/** The numbers, words and brackets of a table in their order. Line breaks and comments don't count. */
function content(node: unknown, out: string[] = []): string[] {
  if (Array.isArray(node)) for (const n of node) content(n, out);
  else if (node && typeof node === "object") {
    const n = node as { type?: string; name?: string; operator?: string; value?: unknown; regex?: { pattern: string; flags: string } };
    const list = n.type === "ArrayExpression" || n.type === "ObjectExpression";
    if (list) out.push("[");
    if (n.type === "Literal") out.push(n.regex ? `/${n.regex.pattern}/${n.regex.flags}` : JSON.stringify(n.value));
    if (n.type === "TemplateElement") out.push(JSON.stringify(n.value));
    if (n.type === "Identifier") out.push(n.name!);
    if (n.operator) out.push(n.operator);
    for (const [key, v] of Object.entries(n)) if (!key.startsWith("type")) content(v, out);
    if (list) out.push("]");
  }
  return out;
}

/** Has a number three or more figures, as those of physics have? Zeros at both ends don't count. */
const isExact = (word: string): boolean => /^[\d.]+(e[-+]?\d+)?$/.test(word) && word.replace(/e.*|\D/g, "").replace(/^0+|0+$/g, "").length > 2;

/** By file and name: how many numbers a table has, and its fingerprint. Few and round numbers are left out, as they are mostly sizes on the page. A single number stands there itself. */
export function constants(): Map<string, string> {
  const all = new Map<string, string>();
  for (const folder of ["core", "readers"])
    for (const file of readdirSync(at(`src/${folder}`)).filter((f) => f.endsWith(".ts")).sort())
      for (const line of parseSync(file, readFileSync(at(`src/${folder}/${file}`), "utf8")).program.body) {
        const made = line.type === "ExportNamedDeclaration" ? line.declaration : line;
        if (made?.type !== "VariableDeclaration" || made.kind !== "const") continue;
        for (const { id, init } of made.declarations) {
          // what words in a file look like is no constant
          if (!init || init.type === "ArrowFunctionExpression" || "regex" in init) continue;
          const words = content(init);
          const count = words.join(" ").match(/\d+(\.\d+)?/g)?.length ?? 0;
          if (count < 6 && !words.some(isExact)) continue;
          // two can be named at once, as in [GAS, FARADAY]
          const name = `${folder}/${file} ${id.type === "Identifier" ? id.name : content(id).filter((w) => /\w/.test(w)).join(" and ")}`;
          all.set(name, init.type === "Literal" && isExact(words[0]) ? words[0] : `${count} numbers, ${createHash("sha256").update(words.join("|")).digest("hex").slice(0, 12)}`);
        }
      }
  return all;
}

/** Those that somebody has checked. */
export const checked = () => new Map(readFileSync(at("tests/constants.txt"), "utf8").trim().split(/\r?\n/).map((l) => l.split(": ") as [string, string]));

/** What has changed, such as "core/yield.ts SOLVENTS". */
export const changes = (was: Map<string, string>, is: Map<string, string>) =>
  [...new Set([...was.keys(), ...is.keys()])].filter((k) => was.get(k) !== is.get(k)).map((k) => `${k}${!is.has(k) ? " (is gone)" : was.has(k) ? "" : " (is new)"}`);

if (import.meta.main) {
  const [was, is] = [checked(), constants()];
  writeFileSync(at("tests/constants.txt"), [...is].map((l) => `${l.join(": ")}\n`).join(""));
  console.log(changes(was, is).join("\n") || "Nothing has changed.");
}
