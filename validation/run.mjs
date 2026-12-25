// Runs every check in validation/cases and prints a table: npm run validate
// With names after it, only those run: npm run validate -- nist bands
// With --write, the table is kept in validation/RESULTS.md.
import { spawn } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runnerImport } from "vite";

const here = dirname(fileURLToPath(import.meta.url));
const asked = process.argv.slice(2);

if (asked[0] === "--one") {
  const { module } = await runnerImport(join(here, "cases", `${asked[1]}.ts`), { root: dirname(here), logLevel: "error", configFile: false });
  process.stdout.write(`\n@@${JSON.stringify({ title: module.title, about: module.about, rows: await module.run() })}`);
  process.exit(0);
}

const wanted = asked.filter((a) => !a.startsWith("--"));
const names = readdirSync(join(here, "cases")).map((f) => f.replace(/\.ts$/, "")).filter((n) => !wanted.length || wanted.includes(n));
const parts = new Map();
const one = (name) =>
  new Promise((done) => {
    const from = performance.now();
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "--one", name], { stdio: ["ignore", "pipe", "inherit"] });
    let said = "";
    child.stdout.on("data", (d) => (said += d));
    child.on("close", (code) => {
      const text = said.split("\n@@")[1];
      parts.set(name, code === 0 && text ? JSON.parse(text) : { title: name, about: "", rows: [{ what: "This check stopped with an error", cases: "", result: "", limit: "", ok: false }] });
      console.log(`${parts.get(name).rows.every((r) => r.ok) ? "ok  " : "FAIL"} ${name} (${((performance.now() - from) / 1000).toFixed(1)} s)`);
      done();
    });
  });
const waiting = [...names];
const work = async () => {
  for (let n = waiting.shift(); n; n = waiting.shift()) await one(n);
};
await Promise.all(Array.from({ length: Math.min(names.length, Math.max(2, availableParallelism() - 1)) }, work));

const lines = [];
let failed = 0;
for (const name of names) {
  const { title, about, rows } = parts.get(name);
  lines.push(`## ${title}`, "", ...(about ? [about, ""] : []), "| What | On what | Result | Limit |", "| --- | --- | --- | --- |");
  for (const r of rows) {
    if (!r.ok) failed++;
    lines.push(`| ${r.ok ? "" : "**FAILED** "}${r.what} | ${r.cases} | ${r.result} | ${r.limit} |`);
  }
  lines.push("");
}
console.log(`\n${lines.join("\n")}`);
const count = names.reduce((n, k) => n + parts.get(k).rows.length, 0);
console.log(failed ? `${failed} of ${count} checks FAILED` : `All ${count} checks passed`);
if (asked.includes("--write") && !wanted.length) {
  const { version } = JSON.parse(readFileSync(join(here, "..", "package.json"), "utf8"));
  writeFileSync(join(here, "RESULTS.md"), `# Results\n\nWritten by \`npm run validate -- --write\` for version ${version}. [What this is](README.md).\n\n${lines.join("\n").trimEnd()}\n`);
}
process.exit(failed ? 1 : 0);
