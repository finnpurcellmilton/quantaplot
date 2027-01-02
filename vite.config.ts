import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { defineConfig } from "vitest/config";

/** The built page may load its own files and nothing else, so opened spectra cannot leave it. */
const POLICY =
  "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'";

/** Writes keeper.js, which opens the page without the internet, with the list of all files that the page is made of. */
function writeKeeper({ dir = "dist" }: { dir?: string }): void {
  const files = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => `${f.parentPath}/${f.name}`.replaceAll("\\", "/").slice(dir.length + 1))
    .filter((f) => f !== "keeper.js")
    .sort();
  const named = Object.fromEntries(files.map((f) => [f, createHash("sha256").update(readFileSync(`${dir}/${f}`)).digest("hex")]));
  writeFileSync(`${dir}/keeper.js`, `const FILES = ${JSON.stringify(named, null, 1)};\n${readFileSync("src/ui/keeper.js", "utf8")}`);
}

export default defineConfig({
  base: "./",
  build: { target: "es2022", modulePreload: { polyfill: false } },
  plugins: [
    {
      name: "content-security-policy",
      apply: "build",
      transformIndexHtml: () => [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: POLICY }, injectTo: "head-prepend" }],
    },
    { name: "keeper", apply: "build", writeBundle: writeKeeper },
  ],
  test: { include: ["tests/**/*.test.ts"], testTimeout: 60_000 },
});
