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

/** The figures of a number, without its zeros at both ends. */
const figures = (n: string): string => n.replace(/e.*|\D/g, "").replace(/^0+|0+$/g, "");

/** By file and name: how many numbers a table has, and its fingerprint. A single number with three or more figures, as those of physics have, stands there itself. */
export function constants(): Map<string, string> {
  const all = new Map<string, string>();
  for (const folder of ["core", "readers"])
    for (const file of readdirSync(at(`src/${folder}`)).filter((f) => f.endsWith(".ts")).sort())
      for (const line of parseSync(file, readFileSync(at(`src/${folder}/${file}`), "utf8")).program.body) {
        const made = line.type === "ExportNamedDeclaration" ? line.declaration : line;
        if (made?.type !== "VariableDeclaration" || made.kind !== "const") continue;
        for (const { id, init } of made.declarations) {
          if (id.type !== "Identifier" || !init || init.type === "ArrowFunctionExpression") continue;
          const words = content(init);
          const count = words.join(" ").match(/\d+(\.\d+)?/g)?.length ?? 0;
          if (init.type === "Literal" && typeof init.value === "number" && figures(words[0]).length > 2) all.set(`${folder}/${file} ${id.name}`, words[0]);
          else if (count > 5) all.set(`${folder}/${file} ${id.name}`, `${count} numbers, ${createHash("sha256").update(words.join("|")).digest("hex").slice(0, 12)}`);
        }
      }
  return all;
}

/** Those that somebody has checked. */
export const checked = () => new Map(readFileSync(at("tests/constants.txt"), "utf8").trim().split("\n").map((l) => l.split(": ") as [string, string]));

/** What has changed, such as "core/yield.ts SOLVENTS". */
export const changes = (was: Map<string, string>, is: Map<string, string>) =>
  [...new Set([...was.keys(), ...is.keys()])].filter((k) => was.get(k) !== is.get(k)).map((k) => `${k}${!is.has(k) ? " (is gone)" : was.has(k) ? "" : " (is new)"}`);

if (import.meta.main) {
  const [was, is] = [checked(), constants()];
  writeFileSync(at("tests/constants.txt"), [...is].map((l) => `${l.join(": ")}\n`).join(""));
  console.log(changes(was, is).join("\n") || "Nothing has changed.");
}
