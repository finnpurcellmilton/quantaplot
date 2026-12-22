// Drives the built page in a real browser: node scripts/smoke.mjs [folder of spectra] [folder for pictures]
// Needs `npm run build` first and an installed Chrome (or set CHROME to a Chromium-based browser).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";
import { preview } from "vite";
import { cdx, opj, xlsx } from "../tests/make.ts";

const [folder, pictures = "samples"] = process.argv.slice(2);
mkdirSync(pictures, { recursive: true });
const server = await preview({ preview: { port: 4179, strictPort: true }, logLevel: "error" });
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: "chrome" });
let failed = 0;
const check = (what, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${detail ? `: ${detail}` : ""}`);
};

const errors = [];
const outside = [];
async function open() {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  page.setDefaultTimeout(8000);
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("request", (r) => /^https?:/.test(r.url()) && !r.url().startsWith("http://localhost:4179/") && outside.push(r.url()));
  await page.goto("http://localhost:4179/");
  return page;
}

/** Projects, workbooks and ChemDraw files, and work that is saved and opened again. */
async function saving() {
  let page = await open();
  const wave = Array.from({ length: 121 }, (_, i) => 400 + 2.5 * i);
  const band = (at) => wave.map((x) => 1000 * Math.exp(-(((x - at) / 25) ** 2)));
  const column = (name, label, role, cells) => ({ name, label, role, cells });
  const sheet = (book, title, ...at) => ({ book, title, columns: [column("A", "Wavelength\r\nnm\r\n", "X", wave), ...at.map((v, i) => column("BCDEFGHIJ"[i], `PL\r\n\r\ndot ${v}`, "Y", band(v)))] });
  const project = opj([sheet("Book1", "Sizes", 470, 520, 570, 610), sheet("Book2", "Others", 450, 455, 460, 465, 475, 480)], [{ name: "Fig1", yTitle: "PL", legend: "\\l(1) small\r\n\\l(2) large", curves: [{ y: 2, x: 1 }, { y: 5, x: 1 }] }]);
  const give = (name, bytes) => page.setInputFiles("#file", { name, mimeType: "", buffer: Buffer.from(bytes) });
  const names = () => page.locator("#list .name").evaluateAll((l) => l.map((i) => i.value));

  await give("dots.opj", project);
  await page.waitForSelector("#choose[open]");
  check("an Origin project offers its graphs and sheets", (await page.locator("#choose option").allInnerTexts()).join("|") === "Fig1: PL (2)|Sizes (4)|Others (6)", (await page.locator("#choose option").allInnerTexts()).join("|"));
  await page.fill("#choose input[type=search]", "dot 57");
  check("searching finds a sample in its sheet", (await page.locator("#choose li").count()) === 1 && (await page.locator("#choose h3").innerText()) === "Sizes");
  await page.fill("#choose input[type=search]", "");
  await page.locator("#choose select").selectOption({ index: 0 });
  await page.locator("#choose .offers .head input").check();
  await page.screenshot({ path: join(pictures, "choose.png") });
  await page.click("#choose button[type=submit]");
  await page.waitForSelector("#figure svg");
  check("the chosen graph is plotted with the names in its legend", (await names()).join() === "small,large", (await names()).join());
  await give("dots.opj", project);
  await page.waitForSelector("#choose[open]");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector("#problems .small"));
  check("closing the window adds nothing", (await names()).length === 2);

  const node = (id, x, y, element) => ({ id, x, y, element });
  const chain = (id) => ({ nodes: [node(id, 0, 0), node(id + 1, 12, 7), node(id + 2, 24, 0, 8)], bonds: [{ a: id, b: id + 1 }, { a: id + 1, b: id + 2 }] });
  await give("two.cdx", cdx([chain(10), chain(20)]));
  await page.waitForSelector("#choose[open]");
  await page.locator("#choose .molecule").nth(1).click();
  await page.screenshot({ path: join(pictures, "molecules.png") });
  await page.click("#choose button[type=submit]");
  await page.waitForSelector(".mol");
  check("one molecule of a ChemDraw file goes on the figure", (await page.locator(".mol").count()) === 1 && (await page.locator("#molecules").innerText()).replace(/\s/g, "").includes("C2H6O"));

  const paste = (text) =>
    page.evaluate((t) => {
      const d = new DataTransfer();
      d.setData("text/plain", t);
      document.body.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true }));
    }, text);
  await paste(["nm\tpasted\tcopied", ...wave.map((x, i) => [x, band(500)[i], band(540)[i]].join("\t"))].join("\r\n"));
  await page.waitForFunction(() => document.querySelectorAll("#list li").length === 4);
  check("cells pasted from a spreadsheet are plotted", (await names()).slice(2).join() === "pasted,copied");
  await give("book.xlsx", xlsx([["Wavelength (nm)", "abs of dots"], ...wave.map((x, i) => [x, band(440)[i] / 1000])]));
  await page.waitForFunction(() => document.querySelectorAll("#list li").length === 5);
  check("a small workbook is plotted without a question", (await names())[4] === "abs of dots");

  const counts = Array.from({ length: 500 }, (_, i) => (i < 40 ? 3 : Math.round(8000 * Math.exp(-(i - 40) / 80) + 5)) + (i % 3));
  await give("decay.csv", Buffer.from(`time (ns),counts\n${counts.map((c, i) => `${(i * 0.1).toFixed(1)},${c}`).join("\n")}`));
  await page.waitForFunction(() => document.querySelectorAll("#list li").length === 6);
  await page.click('#tabs button:text-is("Spectra")');

  // set as much as there is to set
  await page.selectOption("#norm", "area");
  await page.click('#unit button:text-is("eV")');
  await page.locator("#list .name").first().fill("CuInS_{2}, small");
  await page.locator("#list input[type=color]").nth(1).fill("#aa3377");
  await page.locator("#list input[type=checkbox]").nth(3).uncheck();
  await page.locator("#molecules .name").fill("ethanol");
  await page.selectOption("#legend", "tl");
  await page.click("#settings summary");
  await page.fill("#ylabel", "Signal^{2}");
  await page.click('#tools button:text-is("Peaks")');
  await page.locator("#measure table input[type=checkbox]").first().check();
  await page.click("#keep-measurement");
  await page.click('#tools button:text-is("Stokes shift")');
  await page.click("#keep-measurement");
  await page.click("#writeup summary");
  await page.locator("#writeup .fields input").first().fill("CuInS2 dots");
  await page.locator("#writeup .text").first().click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" Typed by hand.");

  const state = () =>
    page.evaluate(() => ({
      figure: document.querySelector("#figure svg").outerHTML,
      list: [...document.querySelectorAll("#list li")].map((l) => [...l.querySelectorAll("input, select")].map((c) => (c.type === "checkbox" ? c.checked : c.value))),
      settings: [...document.querySelectorAll("#settings input, #settings select, #molecules input")].map((c) => (c.type === "checkbox" ? c.checked : c.value)),
      measure: document.querySelector("#measure").innerText,
      text: [...document.querySelectorAll("#writeup .text, #writeup ol")].map((t) => t.innerText),
      handles: [...document.querySelectorAll(".mol")].map((m) => m.getAttribute("style")),
      tabs: document.querySelector("#tabs").innerText,
    }));
  const alike = (a, b) => Object.keys(a).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
  const asks = () => page.evaluate(() => !dispatchEvent(new Event("beforeunload", { cancelable: true })));
  const keep = async (press) => {
    const [d] = await Promise.all([page.waitForEvent("download"), press()]);
    return { name: d.suggestedFilename(), bytes: readFileSync(await d.path()) };
  };
  const settled = () => page.evaluate(() => new Promise((r) => setTimeout(r, 150)));

  check("leaving with unsaved work gets a warning", await asks());
  const before = await state();
  const saved = await keep(() => page.click("#work"));
  check("the work is saved", saved.name === "work.quantaplot" && saved.bytes.length > 10_000, `${saved.name}, ${saved.bytes.length} bytes`);
  check("and then leaving gets none", !(await asks()));

  await page.click("#clear");
  check("everything can be removed", (await names()).length === 0);
  await page.click("#problems .undo");
  await page.waitForSelector(".mol");
  await settled();
  check("and brought back", alike(before, await state()).length === 0, alike(before, await state()).join());

  const errorsBefore = errors.length;
  await page.close();
  page = await open();
  await give("mine.quantaplot", saved.bytes);
  await page.waitForSelector(".mol");
  await settled();
  const after = await state();
  check("saved work opens again exactly as it was", alike(before, after).length === 0, alike(before, after).join());
  check("with nothing to warn about", !(await asks()) && errors.length === errorsBefore);
  await page.screenshot({ path: join(pictures, "reopened.png"), fullPage: true });

  // a tool that has the figure to itself, in another group
  await page.click('#tabs button:text-is("Decays")');
  await page.click('#tools button:text-is("Lifetime")');
  await page.waitForSelector("#models");
  await page.locator("#models input").nth(1).check();
  const fitted = await state();
  const again = await keep(() => page.keyboard.press("Control+s"));
  check("Ctrl+S saves under the same name", again.name === "mine.quantaplot", again.name);
  await page.close();
  page = await open();
  await give("mine.quantaplot", again.bytes);
  await page.waitForSelector("#models");
  await settled();
  check("so does work with a fit on screen", alike(fitted, await state()).length === 0, alike(fitted, await state()).join());
  await page.click('#tools button:text-is("Lifetime")');
  await page.click('#tabs button:text-is("Spectra")');
  await settled();
  const back = await state();
  check("and the figure behind it is still there", back.list.length === before.list.length && back.text.join().includes("Typed by hand."));
  await give("broken.quantaplot", saved.bytes.subarray(0, 5000));
  await page.waitForSelector("#problems .warn");
  check("damaged work changes nothing", (await page.locator("#problems").innerText()).includes("damaged") && (await names()).length === before.list.length);
  await page.close();
}

/** Structures, the caption and methods, and Word. */
async function writing() {
  const page = await open();
  const picture = () => page.locator("#figure svg").innerHTML();
  await page.click("#example");
  await page.click("#add-structure");
  await page.waitForSelector("#draw .sketch canvas, #draw .sketch > *:not(p)");
  {
    const sketch = () => page.locator("#draw .sketch").boundingBox();
    const at = await sketch();
    await page.mouse.click(at.x + 350, at.y + 200);
    const words = async () => (await page.locator("#draw .line").last().innerText()).replace(/\s/g, "");
    await page.waitForFunction(() => [...document.querySelectorAll("#draw .line")].at(-1).textContent);
    check("clicking draws a bond, and nothing jumps", (await words()) === "C2H6,30.1g/mol" && (await sketch()).y === at.y, await words());
    await page.mouse.click(at.x + 33, at.y + 349); // the last tool, for labels
    await page.locator("#draw dialog input").first().fill("CO2H");
    await page.locator('#draw dialog button:text-is("OK")').click();
    await page.mouse.click(at.x + 351, at.y + 200);
    const kept = await page.waitForFunction(() => [...document.querySelectorAll("#draw .line")].at(-1).textContent.startsWith("No formula")).catch(() => null);
    check("a typed label is kept", kept !== null, await words());
  }
  await page.fill("#draw textarea", "C1CC(");
  await page.click('#draw button:text-is("Show it")');
  check("SMILES that can't be read is explained", (await page.locator("#draw [role=status]").innerText()).includes("isn't SMILES"));
  await page.selectOption("#draw select", { label: "Rhodamine 6G" });
  check("a molecule from the list has its formula", (await page.locator("#draw form").innerText()).replace(/\s/g, "").includes("C28H31ClN2O3,479.0g/mol"));
  await page.screenshot({ path: join(pictures, "draw.png") });
  await page.click("#draw button[type=submit]");
  await page.waitForSelector(".mol");
  check("it is drawn on the figure with its name", (await picture()).includes('class="drawing"') && (await picture()).includes("Rhodamine 6G"));
  {
    const from = await page.locator(".mol").boundingBox();
    const view = await page.inputValue("#x0");
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2 - 30, from.y + from.height / 2 + 20, { steps: 4 });
    await page.mouse.up();
    const to = await page.locator(".mol").boundingBox();
    check("dragging moves it and doesn't zoom", Math.abs(to.x - from.x + 30) < 1.5 && Math.abs(to.y - from.y - 20) < 1.5 && (await page.inputValue("#x0")) === view, `${(to.x - from.x).toFixed(1)}, ${(to.y - from.y).toFixed(1)} px`);
  }
  await page.setInputFiles("#file", { name: "ethanol.mol", mimeType: "", buffer: Buffer.from("\n  t\n\n  3  2  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0\n    1.3000    0.7500    0.0000 C   0  0\n    2.6000    0.0000    0.0000 O   0  0\n  1  2  1  0\n  2  3  1  0\nM  END\n") });
  await page.waitForFunction(() => document.querySelectorAll(".mol").length === 2);
  check("a molfile opens like a spectrum does", (await page.locator("#molecules").innerText()).replace(/\s/g, "").includes("C2H6O,46.1g/mol"));
  await page.locator("#molecules .remove").last().click();
  check("a structure can be removed", (await page.locator(".mol").count()) === 1);

  for (const [name, index] of [["Peaks", 0], ["Peaks", 1], ["Stokes shift"]]) {
    if (!(await page.locator(`#tools button[aria-pressed=true]:text-is("${name}")`).count())) await page.click(`#tools button:text-is("${name}")`);
    if (index !== undefined) await page.selectOption('#measure select[aria-label="Trace to measure"]', { index });
    await page.click("#keep-measurement");
  }
  await page.click("#to-word");
  await page.waitForSelector("#writeup .text p");
  const part = (name) => page.locator(`#writeup [aria-label="${name}"]`);
  check("the caption is written", (await part("Caption").innerText()).includes("Absorption and emission spectra of simulated quantum dots.") && (await part("Caption").innerText()).includes("The structure is rhodamine 6G."), await part("Caption").innerText());
  check("measurements are in the results", (await part("Results").locator("p").count()) === 3, (await part("Results").innerText()).split("\n")[0]);
  check("no field is shown that changes nothing", !(await page.locator("#writeup .fields").isVisible()));
  await page.screenshot({ path: join(pictures, "write-up.png"), fullPage: true });

  // what goes on the clipboard, seen from the page
  await page.evaluate(() => {
    const set = DataTransfer.prototype.setData;
    DataTransfer.prototype.setData = function (type, value) {
      (window.copied ??= {})[type] = value;
      return set.call(this, type, value);
    };
  });
  await page.click("#copy-word");
  await page.waitForFunction(() => window.copied?.["text/html"]);
  const html = await page.evaluate(() => window.copied["text/html"]);
  writeFileSync(join(pictures, "copied.html"), html);
  check("figure, caption and text are copied for Word", /src="data:image\/png;base64,iVBOR/.test(html) && html.includes("SEQ Figure") && html.includes("<h2>Methods</h2>"), `${html.length} characters`);
  const [d] = await Promise.all([page.waitForEvent("download"), page.click("#docx")]);
  await d.saveAs(resolve(pictures, "figure.docx"));
  check("a Word file is saved", readFileSync(resolve(pictures, "figure.docx")).subarray(0, 4).toString("latin1") === "PK\x03\x04");

  // real data have gaps, which the fields fill, also in text that was changed by hand
  await page.click("#clear");
  await page.setInputFiles("#file", { name: "dots.csv", mimeType: "text/csv", buffer: Buffer.from("Wavelength (nm),Abs\n400,0.4\n410,0.2\n420,0.15\n430,0.1\n") });
  await page.waitForSelector("#list li");
  if (!(await part("Caption").isVisible())) await page.click("#to-word");
  const gaps = () => page.locator("#writeup mark:not(.filled)").count();
  const before = await gaps();
  await part("Methods").locator("p").first().click();
  await page.keyboard.press("Control+Home");
  await page.keyboard.type("As before: ");
  await page.fill("#writeup .fields input >> nth=0", "CdSe quantum dots");
  await page.fill("#writeup .fields input >> nth=1", "toluene");
  check("fields fill the gaps", (await part("Caption").innerText()).startsWith("Absorption spectrum of CdSe quantum dots in toluene.") && (await gaps()) < before, `${before} gaps, then ${await gaps()}`);
  check("text changed by hand is kept", /As before: .*were measured in toluene/s.test((await part("Methods").innerText())), (await part("Methods").innerText()).split("\n")[0]);
  await page.click('#writeup button:text-is("Write it again"):visible');
  check("it can be written again", !(await part("Methods").innerText()).includes("As before"));
  await page.setViewportSize({ width: 390, height: 844 });
  check("the write-up fits on a phone", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: join(pictures, "phone-write-up.png"), fullPage: true });
  await page.click("#add-structure");
  await page.waitForSelector("#draw .sketch canvas, #draw .sketch > *:not(p)");
  await page.screenshot({ path: join(pictures, "phone-draw.png") });
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.screenshot({ path: join(pictures, "dark-write-up.png"), fullPage: true });
  await page.click("#add-structure");
  await page.selectOption("#draw select", { label: "L-Cysteine" });
  await page.waitForSelector("#draw button[type=submit]:enabled");
  await page.screenshot({ path: join(pictures, "dark-draw.png") });
}

/** Infrared spectra: their own axis, conversions, bands and text. */
async function infrared() {
  const page = await open();
  const picture = () => page.locator("#figure svg").innerHTML();
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  await page.click("#example");
  await page.click('#tabs button:text-is("Infrared")');
  check("infrared has an axis of its own, in percent", (await picture()).includes("Transmittance (%)") && (await picture()).includes("Wavenumber (cm"));
  const left = async (v) => (await page.locator("#figure svg text", { hasText: new RegExp(`^${v}$`) }).first().boundingBox()).x;
  check("it runs from high to low", (await left(3000)) < (await left(1000)));
  await page.click('#tools button:text-is("Peaks")');
  check("only the tool for bands is offered", (await page.locator("#tools button").count()) === 1);
  const table = async () => (await page.locator("#answer tbody tr").allInnerTexts()).map((t) => t.trim().split(/\s+/));
  const rows = await table();
  check("the bands of the ligand are found", ["2922", "2853", "1708", "1464", "722"].every((v) => rows.some((r) => Math.abs(Number(r[0]) - Number(v)) <= 1)), rows.map((r) => r[0]).join(", "));
  await page.check("[data-band=all]");
  {
    const drawn = await picture();
    check("they are named on the figure", rows.every((r) => drawn.includes(`>${r[0]}</text>`)));
  }
  await page.screenshot({ path: join(pictures, "infrared.png"), fullPage: true });
  await page.selectOption("#as", "absorbance");
  await page.check("#flat");
  await page.check("#stack");
  check("traces convert and move apart", (await picture()).includes("Absorbance (offset)"));
  const [d] = await Promise.all([page.waitForEvent("download"), page.click("#csv")]);
  await d.saveAs(resolve(pictures, "infrared.csv"));
  const values = readFileSync(resolve(pictures, "infrared.csv"), "utf8").trim().split(/\r?\n/).slice(2).map((l) => l.split(",").map(Number));
  check("saved values are not moved", values.length > 1000 && Math.abs(values[values.length >> 1][1]) < 0.1 && Math.max(...values.map((r) => r[1])) < 0.6, `up to ${Math.max(...values.map((r) => r[1])).toFixed(3)}`);
  await page.click("#keep-measurement");
  await page.click("#to-word");
  await page.waitForSelector("#writeup .text p");
  const text = await page.locator("#writeup").innerText();
  check("the text is about infrared", /Infrared spectra of simulated samples/.test(text) && /Transmittance was converted to absorbance/.test(text) && /1708 \(s\)/.test(text) && !/path length/.test(text));
  await page.screenshot({ path: join(pictures, "infrared-stacked.png"), fullPage: true });

  // files without titles, one in absorbance and one in percent
  await page.selectOption("#as", "recorded");
  await page.click("#clear");
  const x = Array.from({ length: 1700 }, (_, i) => 4000 - 2 * i);
  const a = (v) => 0.05 + 0.5 * Math.exp(-(((v - 1650) / 20) ** 2)) + 0.3 * Math.exp(-(((v - 2900) / 30) ** 2));
  const file = (name, f) => ({ name, mimeType: "text/csv", buffer: Buffer.from(x.map((v) => `${v},${f(v).toFixed(4)}`).join("\n")) });
  await page.setInputFiles("#file", [file("one.csv", a), file("two.csv", (v) => 100 * 10 ** -a(v))]);
  await page.waitForSelector("#list li:nth-child(2)");
  check("files without titles open as infrared, and share an axis", (await page.locator("#note").innerText()).includes("Shown as absorbance") && (await picture()).includes("Wavenumber (cm"), await page.locator("#note").innerText());
  await page.setViewportSize({ width: 390, height: 844 });
  check("infrared fits on a phone", await fits());
  await page.screenshot({ path: join(pictures, "phone-infrared.png"), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.screenshot({ path: join(pictures, "dark-infrared.png"), fullPage: true });
}

async function plotting() {
  const page = await open();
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

  // simulated with 6 and 24 ns, 45% and 55% of the height, so 15.9 and 20.9 ns on average
  await page.click('#tabs button:text-is("Decays")');
  await tool("Lifetime");
  check("two lifetimes are enough", (await page.locator("#models tr:has(input:checked)").innerText()).includes("Enough"), (await page.locator("#models tr:has(input:checked)").innerText()).replace(/\s+/g, " "));
  check("average lifetimes", /Amplitude average 1[56]\.\d+ ns.*Intensity average 2[01]\.\d+ ns/.test(await answer()), await answer());
  check("the fit and residuals are drawn", (await page.locator("#figure svg").innerHTML()).includes("Res. (") && (await page.locator("#fit").isVisible()));
  await page.fill('#measure input[aria-label^="Quantum yield"]', "62");
  check("rate constants", /Radiative rate 3\.\d+ × 107/.test(await answer()), await answer());
  await page.screenshot({ path: join(pictures, "lifetime.png"), fullPage: true });
  {
    const from = () => page.inputValue('#measure input[aria-label="Fit from"]');
    const [before, b] = [await from(), await page.locator("#paper").boundingBox()];
    await page.mouse.move(b.x + b.width * 0.3, b.y + b.height * 0.3);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width * 0.6, b.y + b.height * 0.3, { steps: 5 });
    await page.mouse.move(b.x + b.width * 0.9, b.y + b.height * 0.3, { steps: 5 });
    await page.mouse.up();
    check("dragging sets the range to fit", Number(await from()) > Number(before) + 5, `${before} to ${await from()} ns`);
    await page.click('#measure button:text-is("Suggest a range")');
    check("the suggested range comes back", (await from()) === before);
    const [d] = await Promise.all([page.waitForEvent("download"), page.click("#csv")]);
    await d.saveAs(resolve(pictures, "fit.csv"));
    check("the fit and residuals are saved", /^.*Fit, two lifetimes,,Residuals,/.test(readFileSync(resolve(pictures, "fit.csv"), "utf8").split("\n")[0].replace(/"/g, "")));
    const [p] = await Promise.all([page.waitForEvent("download"), page.click("#png")]);
    await p.saveAs(resolve(pictures, "fit.png"));
  }
  await page.selectOption('#measure select[aria-label="Instrument response"]', "none");
  check("the tail can be fitted alone", (await page.locator("#answer").innerText()).includes("averages come out too long"), await answer());
  await page.locator("#models input").first().check();
  await page.screenshot({ path: join(pictures, "lifetime-one.png"), fullPage: true });
  await page.click('#unit button:text-is("μs")');
  check("microseconds", (await page.locator("#figure svg").innerHTML()).includes("Time (μs)"));
  await page.click('#tabs button:text-is("Spectra")');

  await tool("g-factor");
  await page.click("#example-cd");
  check("g-factor", /g at \d+\.\d nm [−\d]/.test(await answer()), await answer());
  check("the g spectrum takes the figure's place", (await page.locator("#figure svg").innerHTML()).includes("g-factor"));
  await page.screenshot({ path: join(pictures, "g.png"), fullPage: true });
  await page.click("#keep-g");
  check("g can be kept as a trace", (await page.locator("#list input.name").evaluateAll((l) => l.map((i) => i.value))).some((v) => v.endsWith("(g)")));
  await tool("g-factor");

  // a file name must never become markup
  await page.click("#clear");
  await page.setInputFiles("#file", { name: `<img src=x onerror=alert(1)>&"'.csv`, mimeType: "text/csv", buffer: Buffer.from("Wavelength (nm),Abs\n400,0.1\n410,0.2\n420,0.15\n430,0.1\n") });
  await page.waitForSelector("#list li");
  check("file names are escaped", (await page.locator("#figure img, #list img").count()) === 0);
  await page.setInputFiles("#file", { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("no numbers here\n") });
  await page.waitForSelector("#problems .warn");
  check("an unreadable file is explained", true, await page.locator("#problems .warn span").innerText());

  await page.click("#clear");
  const decays = Array.from({ length: 900 }, (_, i) => [i / 10, ...[8, 16].map((tau) => (i < 60 ? 3 : Math.round(9000 * Math.exp((60 - i) / 10 / tau)) + 3))].join(","));
  await page.setInputFiles("#file", { name: "series.csv", mimeType: "text/csv", buffer: Buffer.from(["Time (ns),first,second", ...decays].join("\n")) });
  await page.waitForSelector("#list li");
  await tool("Lifetime");
  await page.click("#fit-all");
  const table = (await page.locator("#all-decays tbody").innerText()).replace(/\s+/g, " ");
  check("a series of decays is fitted together", /first (8|8\.0\d*|7\.99\d*) .*second (16|16\.0\d*|15\.9\d*) /.test(table), table);
  await page.screenshot({ path: join(pictures, "series.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  check("the tables fit on a phone", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: join(pictures, "phone-lifetime.png"), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.screenshot({ path: join(pictures, "dark-lifetime.png"), fullPage: true });
  await page.emulateMedia({ colorScheme: "light" });
  await tool("Lifetime");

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
}

try {
  await Promise.all([plotting(), writing(), infrared(), saving()]);
  check("nothing is loaded from other sites", outside.length === 0, outside.join(" "));
  check("no errors in the console", errors.length === 0, errors.join(" | "));
} finally {
  await browser.close();
  await server.close();
}
writeFileSync(join(pictures, "result.txt"), failed ? "failed" : "passed");
process.exit(failed ? 1 : 0);
