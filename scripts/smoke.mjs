// Drives the built page in a real browser: node scripts/smoke.mjs [folder of spectra] [folder for pictures]
// Needs `npm run build` first and an installed Chrome (or set CHROME to a Chromium-based browser).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";
import { preview } from "vite";

const [folder, pictures = "samples"] = process.argv.slice(2);
mkdirSync(pictures, { recursive: true });
const server = await preview({ preview: { port: 4179, strictPort: true }, logLevel: "error" });
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: "chrome" });
let failed = 0;
const check = (what, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${detail ? `: ${detail}` : ""}`);
};

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  page.setDefaultTimeout(8000);
  const errors = [];
  const outside = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("request", (r) => /^https?:/.test(r.url()) && !r.url().startsWith("http://localhost:4179/") && outside.push(r.url()));
  await page.goto("http://localhost:4179/");
  await page.screenshot({ path: join(pictures, "empty.png") });

  await page.click("#example");
  check("the example draws two traces", (await page.locator("#figure svg g[clip-path] path").count()) === 2);
  check("mixed units are normalised", (await page.inputValue("#norm")) === "max");
  await page.screenshot({ path: join(pictures, "example.png") });

  await page.click("#unit button:nth-child(2)");
  check("eV axis", (await page.locator("#figure svg").innerHTML()).includes("Photon energy (eV)"));
  await page.screenshot({ path: join(pictures, "example-ev.png") });
  await page.click("#unit button:nth-child(1)");

  const box = await page.locator("#paper").boundingBox();
  const at = (fx) => [box.x + box.width * fx, box.y + box.height * 0.4];
  await page.mouse.move(...at(0.4));
  await page.mouse.down();
  await page.mouse.move(...at(0.55), { steps: 4 });
  await page.mouse.move(...at(0.7), { steps: 4 });
  await page.mouse.up();
  const zoomed = [await page.inputValue("#x0"), await page.inputValue("#x1")];
  check("drag zooms", zoomed.every((v) => v !== ""), zoomed.join(" to "));
  await page.mouse.move(...at(0.6));
  await page.screenshot({ path: join(pictures, "zoomed.png") });
  await page.mouse.dblclick(...at(0.6));
  check("double-click resets", (await page.inputValue("#x0")) === "");

  for (const kind of ["png", "svg", "csv"]) {
    const [d] = await Promise.all([page.waitForEvent("download"), page.click(`#${kind}`)]);
    const file = resolve(pictures, `figure.${kind}`);
    await d.saveAs(file);
    const b = readFileSync(file);
    if (kind === "png") {
      const v = new DataView(b.buffer, b.byteOffset);
      const dpi = v.getUint32(8 + 25 + 8) * 0.0254;
      const cm = (v.getUint32(16) / dpi) * 2.54;
      check("PNG is 8.3 cm wide at 600 dpi", Math.abs(dpi - 600) < 0.1 && Math.abs(cm - 8.3) < 0.01, `${dpi.toFixed(1)} dpi, ${cm.toFixed(2)} cm`);
    } else check(`${kind} is saved`, b.length > 1000, `${b.length} bytes`);
  }

  // the simulated dots emit at 2.11 eV, 0.105 eV wide, and absorb at about 2.2 eV
  const tool = (name) => page.click(`#tools button:text-is("${name}")`);
  const answer = async () => (await page.locator("#answer .results").innerText()).replace(/\s+/g, " ");
  await tool("Peaks");
  await page.selectOption('#measure select[aria-label="Trace to measure"]', { index: 1 });
  check("emission peak and width", /2\.110 eV.*105 meV/.test(await answer()), await answer());
  await page.locator("#answer tbody input[type=checkbox]").last().check();
  await page.selectOption('#measure select[aria-label="Trace to measure"]', { index: 0 });
  await page.locator("#answer tbody input[type=checkbox]").last().check();
  check("bands are named on the figure", (await page.locator("#figure svg").innerHTML()).match(/>\d{3} nm</g)?.length === 2);
  await page.screenshot({ path: join(pictures, "peaks.png"), fullPage: true });
  await tool("Stokes shift");
  check("Stokes shift", /Stokes shift [89]\d meV/.test(await answer()), await answer());
  await page.screenshot({ path: join(pictures, "stokes.png"), fullPage: true });
  await tool("Band gap");
  check("band gap", /Band gap 2\.\d\d eV/.test(await answer()), await answer());
  check("the Tauc plot takes the figure's place", (await page.locator("#figure svg").innerHTML()).includes("Fit, E<tspan"));
  await page.screenshot({ path: join(pictures, "tauc.png"), fullPage: true });
  const before = await answer();
  await page.evaluate(() => scrollTo(0, 0));
  const paper = await page.locator("#paper").boundingBox();
  await page.mouse.move(paper.x + paper.width * 0.56, paper.y + paper.height * 0.4);
  await page.mouse.down();
  await page.mouse.move(paper.x + paper.width * 0.6, paper.y + paper.height * 0.4, { steps: 5 });
  await page.mouse.up();
  await page.screenshot({ path: join(pictures, "tauc-dragged.png") });
  check("dragging sets the range to fit", (await answer()) !== before, await answer());
  await tool("Quantum yield");
  check("the ordinary figure comes back", (await page.locator("#figure svg").innerHTML()).includes("Wavelength (nm)"));
  if (await page.locator("#example-yield").count()) await page.click("#example-yield");
  check("quantum yield", /Quantum yield 62%/.test(await answer()), await answer());
  await page.screenshot({ path: join(pictures, "yield.png"), fullPage: true });
  await tool("Quantum yield");

  // a file name must never become markup
  await page.click("#clear");
  await page.setInputFiles("#file", { name: `<img src=x onerror=alert(1)>&"'.csv`, mimeType: "text/csv", buffer: Buffer.from("Wavelength (nm),Abs\n400,0.1\n410,0.2\n420,0.15\n430,0.1\n") });
  await page.waitForSelector("#list li");
  check("file names are escaped", (await page.locator("#figure img, #list img").count()) === 0);
  await page.setInputFiles("#file", { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("no numbers here\n") });
  await page.waitForSelector("#problems .warn");
  check("an unreadable file is explained", true, await page.locator("#problems .warn span").innerText());

  if (folder) {
    await page.click("#clear");
    const files = readdirSync(folder).map((f) => ({ name: f, mimeType: "", buffer: readFileSync(join(folder, f)) }));
    await page.setInputFiles("#file", files);
    await page.waitForFunction(() => !document.querySelector("#problems .small"), null, { timeout: 60_000 });
    check("your files", (await page.locator("#list li").count()) > 0, `${files.length} files, ${await page.locator("#list li").count()} traces`);
    for (const t of await page.locator("#problems .warn span").allInnerTexts()) console.log("     ", t);
    await page.screenshot({ path: join(pictures, "files.png") });
    for (const name of ["Peaks", "Stokes shift", "Band gap"]) {
      await tool(name);
      await page.screenshot({ path: join(pictures, `files-${name.split(" ")[0].toLowerCase()}.png`), fullPage: true });
    }
    await tool("Band gap");
  }

  await page.setViewportSize({ width: 390, height: 844 });
  check("no sideways scrolling on a phone", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: join(pictures, "phone.png"), fullPage: true });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: join(pictures, "dark.png") });

  check("nothing is loaded from other sites", outside.length === 0, outside.join(" "));
  check("no errors in the console", errors.length === 0, errors.join(" | "));
} finally {
  await browser.close();
  await server.close();
}
writeFileSync(join(pictures, "result.txt"), failed ? "failed" : "passed");
process.exit(failed ? 1 : 0);
