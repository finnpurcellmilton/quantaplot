import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

/* What has to fit together in every version that goes online, and what nobody sees by looking at it. */

const text = (path: string) => readFileSync(path, "utf8").replaceAll("\r\n", "\n");

it("gives the same version and day everywhere", () => {
  const { version } = JSON.parse(text("package.json"));
  const lock = JSON.parse(text("package-lock.json"));
  const [, newest, day] = /^## ([\d.]+) \((.+)\)$/m.exec(text("CHANGELOG.md"))!;
  const cited = text("CITATION.cff");
  const places = {
    "package-lock.json, at the top": lock.version,
    "package-lock.json, under packages": lock.packages[""].version,
    "CITATION.cff": /^version: (.+)$/m.exec(cited)?.[1],
    "CHANGELOG.md": newest,
    "validation/RESULTS.md, from npm run validate -- --write": / for version ([\d.]+)\. /.exec(text("validation/RESULTS.md"))?.[1],
  };
  expect(places).toEqual(Object.fromEntries(Object.keys(places).map((k) => [k, version])));
  expect(new Date(`${/^date-released: (.+)$/m.exec(cited)?.[1]} UTC`).getTime(), "the days in CITATION.cff and CHANGELOG.md").toBe(new Date(`${day} UTC`).getTime());
});

it("has OpenReadout as its README says, because nobody can read such a file", () => {
  const at = "public/vendor/openreadout/";
  const sums = Object.fromEntries([...text(`${at}README.md`).matchAll(/^([0-9a-f]{64}) {2}(\S+)$/gm)].map(([, sum, file]) => [file, sum]));
  const files = ["index.js", ...readdirSync(`${at}pkg`).map((f) => `pkg/${f}`)];
  const is = (f: string) => createHash("sha256").update(f.endsWith(".js") ? text(at + f) : readFileSync(at + f)).digest("hex");
  expect(Object.fromEntries(files.map((f) => [f, is(f)]))).toEqual(sums);
});

it("carries the licence of every font of the page", () => {
  const fonts = readdirSync("src/ui/fonts").map((f) => f.replace(/\.woff2$/, ""));
  expect(fonts.length).toBeGreaterThan(1);
  for (const font of fonts) {
    expect(text(`public/vendor/${font}/LICENSE`).toLowerCase()).toContain(`the ${font} project authors`);
    expect(text("public/vendor/NOTICES.md"), font).toContain(`\`${font}/LICENSE\``);
  }
});

it("carries the licence of OpenChemLib as it came with the version that is built in", () => {
  expect(text("public/vendor/openchemlib/LICENSE")).toContain(text("node_modules/openchemlib/LICENSE").trim());
});
