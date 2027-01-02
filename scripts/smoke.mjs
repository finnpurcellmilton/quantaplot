// Drives the built page in a real browser: node scripts/smoke.mjs [folder of spectra] [folder for pictures]
// Set LANES to run only some parts, such as LANES=panels,saving. Another PORT lets two runs go side by side.
// Needs `npm run build` first and an installed Chrome (or set CHROME to a Chromium-based browser).
// ENGINE=webkit, which Safari is made of, or ENGINE=firefox takes the one that `npx playwright-core install webkit firefox` brings.
// The lane fingers needs Chrome, and Firefox can't run keys either.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { availableParallelism, freemem, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { inflateSync } from "node:zlib";
import { chromium, firefox, webkit } from "playwright-core";
import { preview } from "vite";
import { cdx, noise, opj, xlsx } from "../tests/make.ts";
import { balls, dm, dmPicture, png, rows, serSpectra, tiff } from "../tests/make-micrographs.ts";
import { bruker, brukerDiffusion, brukerHsqc } from "../tests/make-nmr.ts";
import { practiceFiles } from "../tests/make-practice.ts";
import { gwy, jpk, nid } from "../tests/make-probes.ts";
import { andi, run as injection } from "../tests/make-runs.ts";
import { wrongSums } from "../tests/sums.ts";
import { weekFiles } from "../tests/make-weeks.ts";
import { lane, sideBySide } from "./lanes.ts";
import { pixels } from "./shrink.ts";

const [folder, pictures = "samples"] = process.argv.slice(2);
mkdirSync(pictures, { recursive: true });
const port = Number(process.env.PORT ?? 4179); // another one lets two parts run side by side
const server = await preview({ preview: { port, strictPort: true }, logLevel: "error" });
const { ENGINE, CHROME } = process.env;
if (ENGINE && !["webkit", "firefox"].includes(ENGINE)) throw new Error("ENGINE can be webkit or firefox. Without it, Chrome is used.");
const browser = await (ENGINE ? { webkit, firefox }[ENGINE].launch() : chromium.launch(CHROME ? { executablePath: CHROME } : { channel: "chrome" }));
let failed = 0;
const check = (what, ok, detail = "") => {
  if (!ok) failed++;
  // the lines of all lanes come mixed, so one that failed names its lane
  console.log(`${ok ? "ok  " : "FAIL"} ${ok || !lane() ? "" : `in ${lane().name}, `}${what}${detail ? `: ${detail}` : ""}`);
};
// what a lane that stopped was still waiting for would end the others too
process.on("unhandledRejection", (e) => check("everything is waited for", false, String(e).split("\n")[0]));

const outside = [];
/** A window with room for everything beside each other, where nothing hides behind a tab. */
const WIDE = { width: 1920, height: 950 };
const WINDOW = { viewport: WIDE, acceptDownloads: true };
/**
 * A page in a browser of its own, or in one where other pages were before. A newcomer hasn't read yet that copies of the work are kept, and
 * hasn't said what they work on. Everyone else works on everything, so that all tools stand together, unless `fields` says otherwise.
 */
async function open(context, newcomer = false, fields = "light complexes porous solids dots") {
  const { pages, errors } = lane();
  const page = context ? await context.newPage() : await browser.newPage(WINDOW);
  pages.push(page);
  // with many pages at once, one can take a while to simulate its data
  page.setDefaultTimeout(45_000);
  // WebKit says that of the pictures that are taken here, and of nothing that the page does
  page.on("console", (m) => m.type() === "error" && !(ENGINE === "webkit" && m.text().startsWith("Refused to apply a stylesheet")) && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("request", (r) => /^https?:/.test(r.url()) && !r.url().startsWith(`http://localhost:${port}/`) && outside.push(r.url()));
  // how many traces there are: a line for each of this tab, and one for all of every other tab with their number
  await page.addInitScript(() => (window.held = () => [...document.querySelectorAll("#list li:not(#region), #others li")].reduce((n, l) => n + (l.matches(".group") ? parseInt(l.querySelector(".small").textContent) : 1), 0)));
  if (!newcomer) await page.addInitScript((ticked) => {
    localStorage.setItem("quantaplot-told-drafts", "1");
    if (ticked) localStorage.setItem("quantaplot-areas", ticked);
  }, fields);
  // Firefox takes no clipboard for an event that a script makes, so it is put on it afterwards
  if (ENGINE === "firefox") await page.addInitScript(() => (window.ClipboardEvent = class extends ClipboardEvent {
    constructor(type, { clipboardData, ...rest }) {
      Object.defineProperty(super(type, rest), "clipboardData", { value: clipboardData });
    }
  }));
  await page.goto(`http://localhost:${port}/`);
  return page;
}

/** A page in a browser that copies as Safari did until version 26.5.2: only as long as the click lasts. It goes to `window.copied`. */
async function inSafari() {
  const context = await browser.newContext(WINDOW);
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "vendor", { value: "Apple Computer, Inc." });
    let clicking = false;
    addEventListener("click", () => {
      [clicking, window.copied] = [true, null];
      setTimeout(() => (clicking = false));
    }, { capture: true });
    document.execCommand = () => false;
    ClipboardItem.supports = (type) => type !== "image/svg+xml";
    navigator.clipboard.write = async ([item]) => {
      if (!clicking) throw new DOMException("The request is not allowed", "NotAllowedError");
      window.copied = Object.fromEntries(await Promise.all(item.types.map(async (type) => [type, await (await item.getType(type)).text()])));
    };
    navigator.clipboard.writeText = (text) => navigator.clipboard.write([new ClipboardItem({ "text/plain": text })]);
  });
  return open(context);
}

/** Simulated data of many kinds, or of one, once they are on the page. */
async function showExample(page, button = "#example") {
  await page.click(button);
  await page.waitForFunction(() => document.querySelector("#empty").hidden && !document.querySelector("#examples").hasAttribute("aria-busy"));
}

/** What a file is called that the page saves. WebKit on Linux writes "_" for every space, which Safari doesn't. */
const nameOf = (download) => (ENGINE === "webkit" ? download.suggestedFilename().replaceAll("_", " ") : download.suggestedFilename());

/** Wait until something holds, because a slow computer takes its time, and say whether it does. */
async function until(holds) {
  for (const end = Date.now() + 45_000; Date.now() < end; ) {
    if (await holds()) return true;
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
}

/** Where two things that came out of JSON differ, such as "view.unit: "nm" and "eV"". */
function differences(a, b, at = "") {
  if ([a, b].some((v) => typeof v !== "object" || v === null)) return a === b ? [] : [`${at}: ${[a, b].map((v) => String(JSON.stringify(v)).slice(0, 60)).join(" and ")}`];
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) => differences(a[k], b[k], at ? `${at}.${k}` : k));
}

/** What a button puts on the clipboard, in each of the ways that a page has, without touching the user's own. */
async function copiedBy(page, button) {
  await page.evaluate(() => {
    window.copied = {};
    window.setData ??= DataTransfer.prototype.setData;
    DataTransfer.prototype.setData = (type, value) => void (window.copied[type] = value);
    navigator.clipboard.write = async ([item]) => {
      window.copied = Object.fromEntries(await Promise.all(item.types.map(async (type) => [type, await (await item.getType(type)).text()])));
    };
    navigator.clipboard.writeText = async (t) => void (window.copied["text/plain"] = t);
  });
  await page.click(button);
  await page.waitForFunction(() => Object.keys(window.copied).length);
  return page.evaluate(() => ((DataTransfer.prototype.setData = window.setData), window.copied));
}

/** The tables under the results in the text for a paper, with each row as one text. */
const listedIn = (page) => page.locator("#tables table").evaluateAll((all) => all.map((t) => [...t.rows].map((r) => [...r.cells].map((c) => c.textContent).join("|"))));

/** Words in the headings of those tables that are broken over two lines. */
const torn = (page) => page.locator("#tables th").evaluateAll((all) => all.flatMap((h) => {
  const [walk, range, found] = [document.createTreeWalker(h, NodeFilter.SHOW_TEXT), document.createRange(), []];
  for (let t = walk.nextNode(); t; t = walk.nextNode()) for (const m of t.data.matchAll(/[A-Za-z]{2,}/g)) {
    range.setStart(t, m.index);
    range.setEnd(t, m.index + m[0].length);
    if (new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1) found.push(m[0]);
  }
  return found;
}));

/** Remove the traces and pictures of every tab but these. */
async function only(page, ...tabs) {
  for (const name of await page.locator("#tabs button").allInnerTexts()) {
    if (tabs.includes(name)) continue;
    const rows = name === "Micrographs" ? page.locator("#pictures .remove") : page.locator("#list .remove");
    if (name !== "Micrographs") await page.click(`#tabs button:text-is("${name}")`);
    for (let n = await rows.count(); n; n--) await rows.first().click();
  }
  await page.click(`#tabs button:text-is("${tabs[0]}")`);
}

/** The page itself: what fits the window, and the way from one kind of traces to another. */
async function layout() {
  let page = await open();
  const settled = (ms = 250) => page.evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);
  const box = (id) => page.evaluate((s) => {
    const { left, right, top, bottom, width, height } = document.querySelector(s).getBoundingClientRect();
    return { left, right, top, bottom, width, height };
  }, id);
  const size = async (width, height) => {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => scrollTo(0, 0));
    await settled();
  };
  const paper = () => page.evaluate(() => [...document.querySelectorAll("#figure svg")].map((f) => f.outerHTML).join());

  const start = await box("#empty");
  check("the start page is in the middle of the window", Math.abs(start.left - (WIDE.width - start.right)) < 20 && !(await page.locator("#h-traces").isVisible()), `${start.left} and ${WIDE.width - start.right}`);
  await showExample(page);
  await page.waitForSelector("#figure svg");
  const menu = () => page.evaluate(() => [...document.querySelectorAll("#tools button")].map((b) => getComputedStyle(b, "::after").content.replace(/^"|"$|^none$/g, "")));
  const uses = await menu();
  check("each tool says what it is for", uses.length > 3 && uses.every((t) => t.length > 10), uses.join(" | "));
  await page.locator("#tools button").first().click();
  await settled();
  check("until one is chosen", (await menu()).every((t) => !t) && (await page.locator("#tools button").first().getAttribute("aria-description"))?.length > 10, (await menu()).join(" | "));
  await page.locator("#tools button").first().click();
  await settled();
  const side = (name) => page.click(`#sides button:text-is("${name}")`);
  const seenOf = (...ids) => page.evaluate((all) => all.filter((q) => document.querySelector(q).offsetHeight > 0).join(), ids);
  const parts = ["#measure", "#prepare", "#writeup", "#l-range", "#save"];
  for (const [w, h] of [[1100, 700], [1366, 650], [1440, 900], [1536, 730], [1920, 950], [2560, 1300], [3413, 1694]]) {
    await size(w, h);
    const [p, list, view, desk] = [await box("#paper"), await box("#list"), await box(".view"), await box(".desk")];
    check(`the figure and its tools are side by side at ${w} by ${h}`, p.bottom <= h && p.height > (w < 1200 ? 0.35 : 0.4) * h && list.right <= p.left && desk.left >= view.right && desk.top < p.bottom && p.width > 350, `${Math.round(p.width)} by ${Math.round(p.height)}`);
    const tabs = await page.locator("#sides").isVisible();
    if (tabs) await side("Save");
    const save = await box("#png");
    check(`${tabs ? "and saving is behind a tab" : "and so are the buttons to save it"}`, tabs === w < 1888 && save.top > 0 && save.bottom <= h && p.right <= save.left);
    if (tabs) await side("Tools");
  }
  await size(1366, 650);
  const got3 = [];
  for (const name of ["Settings", "Save", "Tools"]) {
    await side(name);
    got3.push(`${await page.locator("#sides [aria-current]").innerText()}: ${await seenOf(...parts)}`);
  }
  check("on a laptop three tabs share the column beside it", got3.join(" | ") === "Settings: #l-range | Save: #writeup,#save | Tools: #measure,#prepare", got3.join(" | "));
  await page.locator("#prepare > summary").click();
  await page.click('#tools button:text-is("Peaks")');
  await page.locator("#measure").evaluate((m) => m.scrollIntoView());
  await settled();
  const [down, still] = [await page.evaluate(() => scrollY), await box("#paper")];
  check("the figure stays in view beside a long answer", down > 100 && still.top > 0 && still.bottom <= 650 && (await box("#sides")).top > 0, `${down}`);
  const ends = await page.evaluate(() => ["#peak-rows", "#answer .results", "#measure select"].map((q) => Math.round(document.querySelector(q).getBoundingClientRect().right)));
  check("a table ends where everything else in the column does", Math.max(...ends) - Math.min(...ends) <= 1, ends.join());
  await side("Settings");
  const from = await page.evaluate(() => scrollY);
  await side("Tools");
  check("and a tab is found again where it was left", from === 0 && Math.abs((await page.evaluate(() => scrollY)) - down) < 2, `${from}, ${await page.evaluate(() => scrollY)} of ${down}`);
  await side("Tools");
  check("until it is pressed again", (await page.evaluate(() => scrollY)) === 0);
  // in half a window the column beside the figure is scrolled by itself
  await size(960, 600);
  const deskAt = () => page.evaluate(() => Math.round(document.querySelector(".desk").scrollTop));
  await page.evaluate(() => document.querySelector(".desk").scrollTo(0, 260));
  await side("Settings");
  await side("Tools");
  const place = await deskAt();
  await side("Tools");
  check("half a window keeps that place too, and gives it up in the same way", place === 260 && (await deskAt()) === 0, `${place}, ${await deskAt()}`);
  /** What the keyboard came to, where it lies behind something. */
  const behind = () => page.evaluate(() => {
    const e = document.activeElement;
    const r = e.getBoundingClientRect();
    if (e === document.body || !r.width) return "";
    const over = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 12));
    return over && [e, e.closest("label"), e.closest(".named")].some((x) => x && (x.contains(over) || over.contains(x))) ? "" : `${e.tagName}#${e.id} ${(e.getAttribute("aria-label") ?? e.innerText ?? "").slice(0, 20)}`;
  });
  const hidden = [];
  await page.locator("#answer button").last().focus();
  for (const key of ["Shift+Tab", "Tab"]) for (let i = 0; i < 40; i++) {
    await page.keyboard.press(key);
    hidden.push(await behind());
  }
  check("and the keyboard goes to nothing that lies behind a bar", !hidden.some(Boolean), [...new Set(hidden)].join(" | "));
  await size(1366, 650);
  // a row of a table shows its place on the figure
  await page.locator("#answer table tbody tr").last().hover();
  const line = await box("#cross");
  const shown = await page.evaluate(() => Number(document.querySelector("#answer table tbody tr:last-child").dataset.x));
  check("a row of a table points at its place on the figure", (await page.locator("#cross.from-table").isVisible()) && line.left > (await box("#paper")).left && shown > 300, `${shown} nm at ${line.left}`);
  await page.locator("#h-traces").hover();
  check("as long as the mouse is on it", !(await page.locator("#cross").isVisible()));
  await page.click('#tools button:text-is("Fit bands")');
  await page.waitForSelector("#answer .results small");
  const lines = await page.evaluate(() => [...document.querySelectorAll("#answer .results b:has(small)")].map((b) => Math.round(b.offsetHeight / parseFloat(getComputedStyle(b).lineHeight))));
  check("a value and its error stand in one line", lines.length > 1 && lines.every((n) => n === 1), lines.join());
  await page.click('#tools button:text-is("Peaks")');
  await side("Settings");
  await page.click("#add-bars");
  check("a new bar chart turns to the table for its numbers", (await page.locator("#cells").isVisible()) && (await page.evaluate(() => document.activeElement.closest("#cells") !== null)));
  await page.click("#undo");
  await settled();
  await page.locator("#panels button", { hasText: "Add a panel" }).click();
  await settled();
  if (await page.locator('#panels button:text-is("Whole figure")').count()) await page.click('#panels button:text-is("Whole figure")');
  await settled();
  check("a figure of several panels has settings, but nothing to measure", (await page.locator("main.whole").count()) === 1 && (await page.locator("#sides button:visible").allInnerTexts()).join() === "Settings,Save" && !/measure|prepare/.test(await seenOf(...parts)), await seenOf(...parts));
  await size(WIDE.width, WIDE.height);
  await page.reload();
  await showExample(page);
  await page.waitForSelector("#figure svg");

  // names
  const name = page.locator("#list .name").first();
  const low = (await name.boundingBox()).height;
  await name.fill("Copper indium sulfide dots with a thick shell of zinc sulfide, washed three times and kept in the dark");
  const cut = () => name.evaluate((n) => [n.scrollWidth - n.clientWidth, n.scrollHeight - n.clientHeight]);
  check("a long name is shown in full", (await name.boundingBox()).height > 1.5 * low && (await cut()).every((c) => c <= 1), (await cut()).join());
  await name.press("Enter");
  await name.fill("CuInS_{2}, 2 h");
  await name.press("Enter");
  const nice = page.locator("#list .nice").first();
  check("subscripts in a name are shown as such", (await nice.innerHTML()) === "CuInS<sub>2</sub>, 2 h" && (await name.evaluate((n) => getComputedStyle(n).color)) === "rgba(0, 0, 0, 0)", await nice.innerHTML());
  await name.focus();
  check("until the name is edited", !(await nice.isVisible()) && (await name.evaluate((n) => getComputedStyle(n).color)) !== "rgba(0, 0, 0, 0)");
  await name.fill("Copper indium sulfide");
  await name.press("Enter");
  check("Enter leaves it without a new line", !/\n/.test(await name.inputValue()) && (await name.evaluate((n) => n !== document.activeElement)));
  await name.fill("two\nlines");
  check("and a pasted one has none either", (await name.inputValue()) === "two lines", JSON.stringify(await name.inputValue()));

  // the other kinds
  const rows = page.locator("#others button");
  const kinds = async () => (await rows.allInnerTexts()).map((t) => t.replace(/\s+/g, " "));
  check("traces of other kinds have one line for each kind", (await kinds()).some((t) => t === "Decays 2") && (await kinds()).some((t) => t === "XRD 2") && !(await kinds()).some((t) => t.startsWith("Spectra")), `${await page.locator("#list li").count()} and ${(await kinds()).join("|")}`);
  const before = await paper();
  await page.locator("#settings summary", { hasText: "Titles" }).click();
  await page.fill("#xlabel", "Emission wavelength (nm)");
  await page.fill("#x0", "480");
  // the box is left by the press itself, which draws everything anew before the release
  await rows.filter({ hasText: "Decays" }).click();
  check("which leads to them, also from a box that was being filled in", (await page.locator('#tabs [aria-pressed="true"]').innerText()) === "Decays" && (await page.locator("#list li").count()) === 2, `${await page.locator('#tabs [aria-pressed="true"]').innerText()}, ${await page.locator("#list li").count()}`);
  check("and the keyboard goes along", await page.evaluate(() => document.activeElement === document.querySelector('#tabs [aria-pressed="true"]')));
  check("whose axis keeps its own title", (await paper()).includes("Time (ns)") && (await page.inputValue("#xlabel")) === "");
  await page.click('#tabs button:text-is("Spectra")');
  await settled();
  check("the others wait as they were left", (await page.inputValue("#x0")) === "480" && (await paper()).includes("Emission wavelength") && (await paper()) !== before, await page.inputValue("#x0"));

  // two spectra are too few for a map
  while ((await page.locator("#list .remove").count()) > 2) await page.locator("#list .remove").last().click();
  await settled();
  const [marks, drawn] = [await page.inputValue("#marks"), await paper()];
  await page.click('#tools button:text-is("Map and 3D")');
  await settled();
  check("a tool that can't draw a map leaves the figure alone", (await page.inputValue("#marks")) === marks && (await paper()) === drawn, await page.inputValue("#marks"));
  await page.click("#to-word");
  await settled(600);
  const words = await box("#writeup");
  check("the caption opens where it can be read", (await page.locator("#writeup").evaluate((d) => d.open)) && words.top < 650 && words.bottom > 0, `${Math.round(words.top)}`);
  // on a phone everything is in one column, and buttons lead to its parts
  const jump = (name) => page.click(`#jump button:text-is("${name}")`);
  const here = () => page.locator("#jump [aria-current]").allInnerTexts().then((l) => l.join());
  const topOf = (s) => page.evaluate((q) => Math.round(document.querySelector(q).getBoundingClientRect().top), s);
  check("a wide window needs no buttons to jump", !(await page.locator("#jump").isVisible()));
  await size(390, 844);
  const seen = [];
  for (const [name, part] of [["Tools", ".desk"], ["Traces", ".traces"], ["Save", "#save"], ["Settings", "#l-range"], ["Figure", ".view"]]) {
    await jump(name);
    await settled(100);
    const top = await topOf(part);
    seen.push([name, await here(), top].join(" "));
    if ((await here()) !== name || top < 0 || top > 200) seen.push("wrong");
  }
  check("buttons lead to the parts of the page on a phone", !seen.includes("wrong"), seen.join("|"));
  await page.emulateMedia({ media: "print" });
  check("and don\u2019t lie over a page on paper", !(await page.locator("#jump").isVisible()) && (await page.locator("#paper").isVisible()));
  await page.emulateMedia({ media: null });
  await jump("Settings");
  await page.locator("#font").scrollIntoViewIfNeeded();
  await page.fill("#font", "9");
  await page.press("#font", "Enter");
  await settled(100);
  const [at, was] = [await topOf("#font"), await here()];
  await jump("Figure");
  await settled(100);
  const drawnThere = await topOf("#paper");
  await jump("Settings");
  await settled(100);
  check("and back to where a setting was changed", was === "Settings" && drawnThere >= 0 && drawnThere < 500 && Math.abs((await topOf("#font")) - at) <= 2 && at > 0, `${at} and ${await topOf("#font")}`);
  await jump("Settings");
  await settled(100);
  check("a second press leads to the start of them", (await topOf("#l-range")) > 0 && (await topOf("#l-range")) < 200);
  await page.evaluate(() => scrollTo(0, 1e6));
  await settled(100);
  check("the buttons don't lie over the end of the page", await page.evaluate(() => document.querySelector("#settings").getBoundingClientRect().bottom <= document.querySelector("#jump").getBoundingClientRect().top + 1));
  await page.click('#pages a[href="#chemistry"]');
  await settled(100);
  check("the page of equations has none of them", !(await page.locator("#jump").isVisible()));
  await page.click('#pages a[href="#spectra"]');
  await settled(100);
  check("and they are there again with the figure", await page.locator("#jump").isVisible());
  await page.evaluate(() => scrollTo(0, 0));
  check("the page fits on a phone", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: join(pictures, "phone-layout.png"), fullPage: true });
  await size(1000, 700);
  check("and in a narrow window", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: join(pictures, "narrow-layout.png"), fullPage: true });
  await page.click('a[href="#chemistry"]');
  await settled();
  await page.screenshot({ path: join(pictures, "narrow-chemistry.png"), fullPage: true });

  // an example of each kind by itself
  await page.click('a[href="#spectra"]');
  const got = [];
  for (const kind of await page.locator("#examples [data-of]").evaluateAll((l) => l.map((b) => b.dataset.of))) {
    await page.click("#clear");
    await showExample(page, `#examples [data-of="${kind}"]`);
    await settled(100);
    const sources = await page.locator("#list .name, #pictures .name").evaluateAll((l) => l.map((n) => n.title));
    const tab = (await page.locator('#tabs [aria-pressed="true"]').textContent()) ?? "";
    got.push(`${kind}: ${tab} ${await page.evaluate(() => held() + document.querySelectorAll("#pictures li").length)}${sources.every((s) => /(^E| e)xample$/.test(s)) ? "" : " not an example"}`);
  }
  check("and the keyboard goes on from the figure", await page.evaluate(() => document.activeElement.id) === "paper");
  await page.click("#clear");
  await showExample(page, '#examples [data-of="spectra"]');
  await settled(100);
  check("an example that people copy has no rainbow along its axis", (await page.locator("#figure svg linearGradient").count()) === 0);
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
  const heard = () => page.locator("#say").textContent();
  check("what the arrow keys read is told to a screen reader", await until(async () => /nm.*Absorption \(simulated\) [\d.]+/.test(await heard())), await heard());
  check("examples of one kind can be opened by themselves", got.join("|") === "spectra: Spectra 2|decay: Decays 2|infrared: Infrared 2|cd: Spectra 3|scan: Spectra 1|nmr: 1H NMR 2|nmr2d: 1H,13C 2D 4|chrom: Chromatograms 6|cv: Voltammetry 4|eis: Impedance 3|bat: Batteries 2|dsc: Thermal analysis 3|tga: Thermal analysis 2|sizes: Particle sizes 20|gas: Gas adsorption 5|xps: XPS 8|edx: EDX 1|xrd: XRD 2|pictures: Micrographs 2|afm: Micrographs 2", got.join("|"));
  check("and the jump buttons are gone from the start page", (await page.click("#clear"), !(await page.locator("#jump").isVisible())));
  await page.close();
}

/** Every tool with every example on a laptop, and the text for Word with all that they measured: nothing may be wider than the column that it is in. */
async function laptop() {
  const kinds = ["spectra", "decay", "infrared", "cd", "scan", "nmr", "nmr2d", "chrom", "cv", "eis", "bat", "dsc", "tga", "sizes", "gas", "xrd", "xps", "edx", "pictures", "afm"];
  const [out, cut, count] = [[], new Set(), { n: 0, texts: 0 }];
  const wide = (page) => page.evaluate(() => [...document.querySelectorAll(".desk :is(section, details, div, p, form, ul, label, button), .traces *, #sides")].filter((e) => {
    if (!e.offsetWidth || e.closest(".scroll > *, .circuit > *, .cells, .unseen")) return false;
    const [r, c] = [e.getBoundingClientRect(), e.closest(".desk, .traces, #sides").getBoundingClientRect()];
    return r.right > c.right + 1 || r.left < c.left - 1 || c.right > innerWidth + 1;
  }).map((e) => `${e.tagName}#${e.id}.${e.className}`).slice(0, 2).join(" "));
  // the words in an empty box that say what goes in it
  const tooLong = (all) => all.filter((e) => !e.value && e.placeholder).filter((e) => {
    const [style, c] = [getComputedStyle(e), document.createElement("canvas").getContext("2d")];
    c.font = style.font;
    return c.measureText(e.placeholder).width > e.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) + 1;
  }).map((e) => e.placeholder);
  const work = async () => {
    for (let kind = kinds.shift(); kind; kind = kinds.shift()) {
      const page = await open(await browser.newContext({ viewport: { width: kinds.length % 2 ? 1366 : 1100, height: 700 } }));
      await showExample(page, `#examples [data-of="${kind}"]`);
      const tabs = (await page.locator("#tabs").isVisible()) ? await page.locator("#tabs button").allInnerTexts() : [""];
      for (const tab of tabs) {
        if (tab) await page.click(`#tabs button:text-is("${tab}")`);
        const tools = page.locator(":is(#tools, #analyse .tools) button:visible");
        for (let i = 0; i < (await tools.count()); i++) {
          const [name, on] = [await tools.nth(i).innerText(), (await tools.nth(i).getAttribute("aria-pressed")) === "true"];
          if (!on) await tools.nth(i).click();
          await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 60))));
          count.n++;
          const over = await wide(page);
          if (over) out.push(`${kind} ${tab} ${name}: ${over}`);
          for (const e of await page.locator("#measure input[placeholder]:visible").evaluateAll(tooLong)) cut.add(`${name}: ${e}`);
          if (await page.locator("#keep-measurement").isVisible()) await page.click("#keep-measurement");
        }
      }
      // the results come with a table, and one of two long names is wider than the column
      await page.click('#sides button:text-is("Save")');
      await page.click("#writeup > summary");
      await page.waitForSelector("#writeup .text p");
      count.texts++;
      const over = await wide(page);
      if (over) out.push(`${kind}, text for Word: ${over}`);
      await page.context().close();
    }
  };
  await Promise.all([work(), work(), work()]);
  check("no tool and no text for Word is wider than its column on a laptop", !out.length && count.n > 80 && count.texts > 15, `${count.n} tools, ${count.texts} texts${out.length ? `, ${out.join(" | ")}` : ""}`);

  check("and the words in their empty boxes aren\u2019t cut", !cut.size, [...cut].join(", "));

  // what a browser leaves of a screen that is 768 high
  const low = await open(await browser.newContext({ viewport: { width: 1366, height: 641 } }));
  await showExample(low);
  await low.click('button:text-is("Add a structure")');
  await low.waitForSelector("#draw[open] .sketcher svg");
  const last = () => low.evaluate(() => { const [d, b] = [document.querySelector("#draw"), document.querySelector("#draw .end .primary").getBoundingClientRect()]; return [innerHeight - b.bottom, d.getBoundingClientRect().bottom - b.bottom, document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)?.closest("button")?.textContent ?? ""]; });
  check("the window for a structure shows its last buttons there", await until(async () => { const [room, inside, seen] = await last(); return room > 0 && inside > 0 && seen === "Put it on the figure"; }), String(await last()));
  await low.context().close();

  // what is measured with simulated data would begin below the window
  const tried = await open(await browser.newContext({ viewport: { width: 1366, height: 768 } }));
  await showExample(tried);
  await press(tried)("Quantum yield");
  await tried.click("#example-yield");
  await tried.waitForSelector("#answer .results");
  const [resultTop, resultEnd] = await tried.evaluate(() => { const r = document.querySelector("#answer .results").getBoundingClientRect(); return [r.top, r.bottom]; });
  check("the result of simulated data is in view", resultTop > 90 && resultEnd <= 768, `${Math.round(resultTop)} to ${Math.round(resultEnd)} of 768`);
  await tried.context().close();

  // the page for equations has settings too, but none that hide behind tabs
  const page = await open(await browser.newContext({ viewport: { width: 1366, height: 768 } }));
  await page.click('#pages :text("Equations and structures")');
  // the page turns a moment after the click
  await page.waitForSelector("#page-chemistry .stage");
  const [stage, settings, copy] = await page.evaluate(() => [...["#page-chemistry .stage", "#page-chemistry .settings"].map((s) => document.querySelector(s).getBoundingClientRect().toJSON()), getComputedStyle(document.querySelector("#page-chemistry .settings .primary"))].map((v) => (v instanceof CSSStyleDeclaration ? [v.color, v.backgroundColor] : v)));
  check("equations have their settings beside them on a laptop", stage.width > 700 && Math.abs(settings.top - stage.top) < 2 && settings.left >= stage.right - 1 && copy[0] !== copy[1], `${Math.round(stage.width)} points wide, settings at ${Math.round(settings.left)}, ${Math.round(settings.top)}; ${copy.join(" on ")}`);
  await page.context().close();

  // many laptops show everything at 125%, where an edge can lie between two dots of the screen
  const scaled = await open(await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.25 }));
  await showExample(scaled);
  await press(scaled)("Peaks");
  const table = scaled.locator("#answer .scroll").first();
  const shaded = async () => {
    const [{ x, y, width }, out] = [await table.boundingBox(), []];
    // its upper corners, down to where the letters begin
    for (const from of [x - 2, x + width - 14]) out.push(pixels(await scaled.screenshot({ clip: { x: from, y: y - 2, width: 16, height: 6 } })).colors.some((c) => c !== 0xffffff));
    return out.join();
  };
  const all = await shaded();
  await table.evaluate((e) => (e.style.width = "200px"));
  const part = await shaded();
  check("a table has a shadow only where more of it is hidden", all === "false,false" && part === "false,true", `${all} and ${part}`);
  await scaled.context().close();
}

/** Nearly every change draws a part of the page again. What is typed next has to arrive all the same, and the keyboard must not get lost. */
async function typing() {
  const page = await open();
  await showExample(page);
  const settled = (ms = 120) => page.evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);
  const box = (label) => page.locator(`#measure input[aria-label="${label}"]`);
  await press(page)("Band gap");
  const range = async () => [Number(await box("Fit from, in eV").inputValue()), Number(await box("Fit to, in eV").inputValue())];
  const waits = page.locator("#measure .form .warn");
  // both ways the new start lies above the old end, or it would not matter which is typed first
  for (const [way, from, to] of [["the mouse", 2.32, 2.42], ["Tab", 2.45, 2.52]]) {
    const old = await range();
    await box("Fit from, in eV").click();
    await page.keyboard.press("Control+A");
    await page.keyboard.type(String(from));
    if (way === "Tab") await page.keyboard.press("Tab");
    else await box("Fit to, in eV").click();
    await settled();
    check(`a start above the old end stays in its box, reached with ${way}`, from > old[1] && (await range())[0] === from && /isn\u2019t used yet/.test(await waits.innerText()), `${old.join(" to ")}, then ${(await range()).join(" to ")}`);
    await page.keyboard.press("Control+A");
    await page.keyboard.type(String(to));
    await page.keyboard.press("Enter");
    await settled();
    check(`and the range is taken with its end, reached with ${way}`, (await range()).join() === [from, to].join() && !(await waits.count()), (await range()).join(" to "));
  }
  // Chrome made 232 of 2,32 and 2.310 of 2.3 \u00d7 10\u2075, and lost the minus that this page writes
  const start = box("Fit from, in eV");
  const given = async (text) => {
    await start.click();
    await page.keyboard.press("Control+A");
    await page.keyboard.type(text);
    await page.keyboard.press("Enter");
    await settled();
    return start.inputValue();
  };
  const pasted = (text) => start.evaluate((e, t) => {
    e.focus();
    e.select();
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", t);
    e.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
    return e.value;
  }, text);
  const commas = [await given("1,234,567"), await given("12,345"), await given("0,125"), await given("2,3")];
  check("a number can be typed with a decimal comma, or with commas between its thousands", commas.map(Number).join() === "1234567,12345,0.125,2.3" && (await range())[0] === 2.3, commas.join("; "));
  const results = [await pasted("\u22125.2"), await pasted("2.3 \u00d7 10\u2075"), await pasted("2,31 \u00b1 0,02 eV")];
  check("a result that is pasted into a box keeps its sign and its power of ten", results.join() === "-5.2,2.3e5,2.31", results.join("; "));
  const lost = [];
  let tried = 0;
  const nowhere = () => page.evaluate(() => document.activeElement === document.body);
  for (const tool of ["Peaks", "Band gap", "Fit bands", "Quantum yield"]) {
    if ((await page.locator(`#tools button:text-is("${tool}")`).getAttribute("aria-pressed")) !== "true") await press(page)(tool);
    const controls = page.locator("#measure :is(select, input[type=checkbox], input[type=radio]):visible:enabled");
    for (let i = 0; i < Math.min(12, await controls.count()); i++) {
      const [name, kind] = await controls.nth(i).evaluate((e) => (e.focus(), [e.getAttribute("aria-label") ?? (e.closest("label") ?? e).innerText, e.type]));
      await page.keyboard.press(kind === "checkbox" ? "Space" : "ArrowDown");
      await settled();
      tried++;
      if (await nowhere()) lost.push(`${tool}: ${name}`);
    }
  }
  check("no choice in a tool loses the keyboard", !lost.length && tried > 15, `${tried} tried${lost.length ? `, lost after ${lost.join(", ")}` : ""}`);
  await page.locator("#list .remove").first().focus();
  await page.keyboard.press("Enter");
  await settled();
  const next = await page.evaluate(() => document.activeElement.getAttribute("aria-label"));
  check("after a trace is removed, the keyboard is on the next one", /^Remove /.test(next ?? ""), String(next));

  // with so many traces a drawing takes longer than a letter, on a fast computer too, and each would wait for it
  await page.click("#clear");
  const nm = Array.from({ length: 1500 }, (_, i) => 300 + i / 3);
  const crowd = Object.fromEntries(Array.from({ length: 180 }, (_, k) => [`Dots ${k + 1}`, nm.map((x) => bell(x, 450 + 1.6 * k, 30).toFixed(4))]));
  await page.setInputFiles("#file", { name: "crowd.csv", mimeType: "text/csv", buffer: csvOf({ "Wavelength (nm)": nm, ...crowd }) });
  await page.waitForFunction(() => held() === 180);
  await page.evaluate(() => {
    window.drawings = 0;
    new MutationObserver(() => window.drawings++).observe(document.querySelector("#figure"), { childList: true });
  });
  const drawings = () => page.evaluate(() => window.drawings);
  const drawn = async () => (await page.locator("#figure svg text").allTextContents()).includes("Dots 1 in toluene");
  const name = page.locator("#list .name").first();
  await settled(1000);
  const first = await drawings();
  // the page types them itself, because on a busy computer the letters of the keyboard can be further apart than a rest
  const typed = await name.evaluate(async (e, letters) => {
    for (const letter of letters) {
      e.value += letter;
      e.dispatchEvent(new Event("input", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 60));
    }
    return window.drawings;
  }, " in toluene");
  const during = typed - first;
  await until(async () => (await drawings()) > first + during);
  await settled(500);
  check("with 180 traces the figure is drawn once the typing rests, and not for each letter", during === 0 && (await drawings()) === first + 1 && (await drawn()), `${during} while typing, ${(await drawings()) - first} in all`);
  await page.click("#undo");
  check("that is one step", (await name.inputValue()) === "Dots 1" && !(await drawn()), await name.inputValue());
  await page.click("#redo");
  await name.focus();
  for (const [what, act] of [["saving", () => Promise.all([page.waitForEvent("download"), page.keyboard.press("Control+s")])], ["printing", () => page.evaluate(() => dispatchEvent(new Event("beforeprint")))], ["Enter", () => page.keyboard.press("Enter")]]) {
    const was = await drawings();
    await page.keyboard.press("End");
    // the page counts when the letter comes. Asked from here, a busy computer answers after the rest
    await name.evaluate((e, before) => e.addEventListener("input", async () => (await null, (window.early = window.drawings - before)), { once: true }), was);
    await page.keyboard.type("!");
    const early = await page.evaluate(() => window.early);
    await act();
    check(`${what} doesn't wait for that`, early === 0 && (await drawings()) === was + 1, `${early}, then ${(await drawings()) - was}`);
  }
}

/**
 * What is in the text for Word is measured again from its settings and never taken from memory. So whatever was done to
 * the data since, the text, the tool and the same work opened again have to say the same. The examples and the tools
 * are those that the page shows, so one that is new is tried without a line here.
 */
async function kept() {
  const front = await open();
  const kinds = await front.$$eval("#examples [data-of]", (all) => all.map((b) => b.dataset.of));
  await front.close();
  const [off, count] = [[], { kept: 0, moved: 0, drawn: 0 }];
  const sums = { checked: 0, wrong: [] };
  // it goes on in the page itself, as there is a lot of it
  const install = () => {
    const all = (s) => [...document.querySelectorAll(s)];
    const rest = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
    const press = async (s, name) => void (all(s).find((b) => b.textContent === name).click(), await rest());
    const put = async (e, v) => {
      e.value = v;
      for (const what of ["input", "change"]) e.dispatchEvent(new Event(what, { bubbles: true }));
      await rest();
    };
    const tabs = () => (document.querySelector("#tabs").checkVisibility() ? all("#tabs button").map((b) => b.textContent) : [""]);
    const turn = async (tab) => tab && press("#tabs button", tab);
    const tool = async (name, open) => all("#tools button[aria-pressed=true]").some((b) => b.textContent === name) !== open && press("#tools button", name);
    /** A tool that asks for something first gets it: made-up data of its own, or the first of what it offers. */
    const help = async () => {
      for (let k = 0; k < 4 && !document.querySelector("#copy-working"); k++) {
        const seen = (s) => all(`#measure ${s}`).filter((e) => e.checkVisibility());
        const offer = seen("button").find((b) => /^(Try simulated data|Tick all)/.test(b.textContent)) ?? seen("#answer input[type=checkbox]").find((b) => !b.checked);
        const list = seen("select").find((e) => !e.value && e.options.length > 1);
        if (offer) offer.click();
        else if (list) await put(list, list.options[1].value);
        else return;
        await rest();
      }
    };
    window.told = (...parts) => parts.flatMap((part) => all(`#writeup [aria-label="${part}"] > p`).map((p) => p.textContent));
    /** The working beside an answer, with ^ before what is raised, as it is copied. */
    const working = () => all("#measure .working li").map((li) => {
      const line = li.cloneNode(true);
      for (const s of line.querySelectorAll("sup")) s.prepend("^");
      return line.textContent;
    }).join("\n");
    window.walk = async (keep) => {
      const out = [];
      for (const tab of tabs()) {
        await turn(tab);
        for (const name of all("#tools button").map((b) => b.textContent)) {
          await tool(name, true);
          if (keep) await help();
          const b = document.querySelector("#keep-measurement");
          const q = { tab, name, button: b?.textContent, answer: !!document.querySelector("#copy-working"), told: told("Results") };
          if (keep) b?.click();
          // what the page doubts beside an answer has to be in the text too, but for what it says about the other samples
          const yellow = all("#writeup mark").map((m) => m.textContent).join();
          q.unsaid = q.answer ? all("#measure .warn:not(#others-doubts *)").filter((e) => e.checkVisibility() && !yellow.includes(e.textContent)).map((e) => e.textContent) : [];
          q.working = working();
          out.push(q);
          await tool(name, false);
        }
      }
      return out;
    };
    /** Give the traces of a tab other names and numbers, as far as the page lets that be done. */
    const change = async (tab, k, over = 5 + 16 * k) => {
      await turn(tab);
      const name = document.querySelector("#list .name");
      await put(name, `${name.value} ${k}`);
      for (const card of all("#nmr-steps, #prepare")) card.open = !card.hidden;
      await rest();
      const box = (s) => all(s).find((e) => e.checkVisibility());
      const type = async (s, v) => box(s) && put(box(s), String(v(Number(box(s).value))));
      await type('[aria-label^="Frequency of the nucleus"]', (v) => 1.1 * v);
      await type("#plane-low", () => k);
      await type('[aria-label^="Smoothing"]', () => over);
      // each has a factor of its own, or one spectrum over another would stay the same
      const which = '[aria-label="Trace to prepare"]';
      for (const [i, o] of [...(box(which)?.options ?? [])].map((o) => o.value).entries()) {
        await put(box(which), o);
        await type('[aria-label^="Multiply by, for"]', () => 1 + (k * i) / 4);
      }
    };
    window.changeAll = async (k, over) => {
      for (const tab of tabs()) await change(tab, k, over);
    };
    /** Change the traces while a tool that draws a plot of its own is open in another panel, and go back to it. */
    window.beside = async (tab, name, k, over) => {
      await turn(tab);
      await tool(name, true);
      document.querySelector("#add-panel").click();
      await rest();
      await change(tab, k, over);
      const out = [told("Results", "Methods")];
      all("#panels .segments button")[1].click();
      await rest();
      out.push(told("Results", "Methods"));
      await tool(name, false);
      all("#panels .segments button")[0].click();
      await rest();
      all("#panel-list .remove").at(-1).click();
      await rest();
      return out;
    };
  };
  const differ = (a, b) => a.length !== b.length || a.some((line, i) => line !== b[i]);
  const say = (a, b) => [a, b].map((list, i) => list.filter((line) => !(i ? a : b).includes(line)).map((v) => `"${v.slice(0, 160)}"`).join(", ") || "nothing else").join(" and then ");
  const work = async () => {
    for (let kind = kinds.shift(); kind; kind = kinds.shift()) {
      const page = await open();
      const start = async () => {
        await page.evaluate(install);
        await page.evaluate(() => (document.querySelector("#writeup").open = true));
      };
      await showExample(page, `#examples [data-of="${kind}"]`);
      if (!(await page.isVisible("#measure"))) {
        await page.close(); // pictures have tools of their own
        continue;
      }
      await start();
      const seen = await page.evaluate(() => walk(true));
      for (const q of seen) off.push(...q.unsaid.map((w) => `${kind} ${q.name}: not in the text: "${w}"`));
      for (const q of seen) {
        const { checked, wrong } = wrongSums(q.working, true);
        sums.checked += checked;
        sums.wrong.push(...wrong.map((w) => `${kind} ${q.name}: ${w}`));
      }
      const first = seen.filter((q) => q.button);
      const before = await page.evaluate(() => told("Results"));
      // the peaks of a pattern that was smoothed over many readings take half a minute to fit
      const over = kind === "xrd" ? 5 : undefined;
      await page.evaluate((over) => changeAll(1, over), over);
      const after = await page.evaluate(() => told("Results"));
      const whole = await page.evaluate(() => told("Results", "Methods"));
      const tools = await page.evaluate(() => walk(false));
      for (const q of tools.filter((o) => first.some((f) => f.tab === o.tab && f.name === o.name))) {
        count.kept++;
        if (!q.button?.startsWith("Remove it")) off.push(`${kind} ${q.name}: "${q.button}", though it was added`);
        else if (differ(after, q.told)) off.push(`${kind} ${q.name}: the text says ${say(after, q.told)}`);
      }
      count.moved += after.filter((line) => !before.includes(line)).length;
      const [file] = await Promise.all([page.waitForEvent("download"), page.click("#work")]);
      const path = join(pictures, `kept-${kind}.quantaplot`);
      await file.saveAs(path);
      await page.goto(`http://localhost:${port}/`);
      await page.setInputFiles("#file", path);
      await page.waitForFunction(() => document.querySelector("#empty").hidden);
      await start();
      const opened = await page.evaluate(() => told("Results", "Methods"));
      if (differ(whole, opened)) off.push(`${kind}, opened again: ${say(whole, opened)}`);
      for (const [i, q] of tools.filter((o) => o.answer && !o.button).entries()) {
        const [there, here] = await page.evaluate((o) => beside(...o), [q.tab, q.name, 1 + (i % 2), over]);
        count.drawn++;
        if (differ(there, here)) off.push(`${kind} ${q.name}, in another panel: ${say(there, here)}`);
      }
      await page.close();
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  check("every sum in the working of every tool comes to what it says", !sums.wrong.length && sums.checked > 60, `${sums.checked} sums${sums.wrong.length ? `, but ${sums.wrong.join(" | ")}` : ""}`);
  check("what is kept for the text is what its tool says now, and what work that is opened again says", !off.length && count.kept > 25 && count.moved > 20 && count.drawn > 25, `${Object.entries(count).map(([k, n]) => `${n} ${k}`).join(", ")}${off.length ? `. ${off.join(" | ")}` : ""}`);
}

/** A mistake in the program is told, and the rest of the page goes on. */
async function mistakes(errors) {
  const page = await open();
  await showExample(page);
  const axis = () => page.locator("#figure svg").innerHTML();
  /** The mistakes that this makes are found by the check for errors, like any other. */
  const expected = async (what, work) => {
    const had = errors.length;
    await work();
    await until(() => errors.length > had);
    const made = errors.splice(had);
    check(`${what}, and stays an error for this check`, made.length > 0 && made.every((e) => e.includes("made up")), made.join(" | "));
  };
  await expected("a measurement that goes wrong says so in place of its answer", async () => {
    // only the answer of a tool has a list of this kind
    await page.evaluate(() => (document.createElement = function (tag, ...more) {
      if (tag === "dl") throw new TypeError("made up");
      return Document.prototype.createElement.call(this, tag, ...more);
    }));
    await page.click('#tools button:text-is("Peaks")');
  });
  const said = () => page.locator("#answer").innerText();
  check("it names the mistake, and where to report it", (await said()).startsWith("This measurement stopped because of a mistake in the program. Your data are unchanged.") && (await said()).includes("\u201cTypeError: made up\u201d") && (await page.locator("#answer a").getAttribute("href")).endsWith("/issues/new/choose"), await said());
  await expected("the next choice", () => page.click('#unit button:text-is("eV")'));
  check("changes the figure all the same", (await axis()).includes("(eV)"));
  await page.evaluate(() => void delete document.createElement);
  await page.click('#unit button:text-is("nm")');
  check("the tool works again without the mistake", (await page.locator("#copy-working").count()) === 1 && (await axis()).includes("(nm)"));

  const line = page.locator("#mistake");
  await page.evaluate(() => {
    dispatchEvent(new ErrorEvent("error", { message: "ResizeObserver loop completed with undelivered notifications." }));
    dispatchEvent(new ErrorEvent("error", { error: new Error("not ours"), filename: "chrome-extension://abc/page.js" }));
  });
  check("what the browser or an extension says isn't one", (await line.count()) === 0);
  for (const [where, make] of [["anywhere else", () => void setTimeout(() => { throw new Error("made up"); })], ["in something that takes a while", () => void Promise.reject(new Error("made up, too"))]]) await expected(`a mistake ${where} is told`, () => page.evaluate(make));
  check("at the top of the page, once", (await line.count()) === 1 && (await line.innerText()).includes("\u201cError: made up, too\u201d") && (await line.boundingBox()).y < 100, await line.innerText());
  await page.screenshot({ path: join(pictures, "mistake.png") });
  const [work] = await Promise.all([page.waitForEvent("download"), line.locator('button:text-is("Save your work")').click()]);
  check("with a button that saves the work", /^Work \S.*\.quantaplot$/.test(nameOf(work)), nameOf(work));
  await line.locator('button:text-is("Close this")').click();
  check("and one that closes it", (await line.count()) === 0);
  check("a page that works doesn't call the browser old", (await page.locator("#not-started").count()) === 0);
  await page.close();

  // an old browser can't read the program at all, like this one with a pattern that none can read
  const old = await browser.newPage(WINDOW);
  await old.route(/\/assets\/index-[^/]*\.js$/, async (r) => {
    const response = await r.fetch();
    await r.fulfill({ response, body: (await response.text()).replace("(?<=", "(?<%") });
  });
  await old.goto(`http://localhost:${port}/`);
  const words = await old.locator("#not-started").innerText().catch(() => "");
  check("a browser that can't read the program says so, and shows no buttons on which nothing happens", words.includes("most likely because it is too old") && (await old.locator("#not-started").isVisible()) && !(await old.locator("#open2").isVisible()), words);
  await old.screenshot({ path: join(pictures, "too-old.png") });
  await old.close();
  // and one from before Firefox 127 can't copy pictures
  const older = await browser.newContext(WINDOW);
  await older.addInitScript(() => delete window.ClipboardItem);
  const less = await open(older);
  await showExample(less, '#examples [data-of="spectra"]');
  await less.click("#copy");
  await until(() => less.locator("#saved").innerText());
  check("one that can't copy pictures says that in plain words", (await less.locator("#saved").innerText()) === "That didn't work: this browser is too old to copy it. Save it as a file instead.", await less.locator("#saved").innerText());
  await older.close();
  // Safari before 18.4 doesn't tell a page what is pasted, and before 17.4 not what is visible. What was copied is made up
  const safari = await browser.newContext(WINDOW);
  await safari.addInitScript(() => {
    Object.defineProperty(navigator, "platform", { value: "MacIntel" });
    delete Element.prototype.checkVisibility;
    navigator.clipboard.readText = async () => {
      if (!window.cells) throw new DOMException("not allowed", "NotAllowedError");
      return window.cells;
    };
  });
  const mac = await open(safari);
  const told = () => mac.locator("#problems").innerText();
  const pasteHere = async (cells) => {
    await mac.evaluate((c) => (window.cells = c), cells);
    await mac.click("#paste-here");
  };
  await pasteHere("");
  await until(told);
  check("where a page may not see what was copied, the keys for it are named", (await told()).includes("Press \u2318V instead."), await told());
  await pasteHere("a sentence that was copied");
  await until(async () => /no rows of numbers/.test(await told()));
  check("something else than a table is told apart, in place of that", /^There are no rows of numbers in what you copied last\./.test(await told()), await told());
  await pasteHere(Array.from({ length: 40 }, (_, i) => `${400 + 5 * i}\t${i * (40 - i)}`).join("\n"));
  await until(() => mac.evaluate(() => held() === 1));
  check("cells can be pasted without keys", await mac.evaluate(() => held() === 1), await told());
  check("keys are called as on a Mac there", [await mac.getAttribute("#undo", "title"), await mac.getAttribute("#redo", "title")].join() === "\u2318Z,\u21e7\u2318Z", `${await mac.getAttribute("#undo", "title")}, ${await mac.getAttribute("#redo", "title")}`);
  await mac.locator("#settings summary", { hasText: "Titles" }).click();
  await mac.click("#ylabel");
  await mac.click('#symbols button[aria-label="alpha"]');
  check("and the buttons for symbols work", (await mac.inputValue("#ylabel")) === "\u03b1", await mac.inputValue("#ylabel"));

  // a long text is told of, because the page stands still while it is read. The size of this one is made up
  const long = await mac.evaluate(async () => {
    const f = new File([window.cells], "long.csv");
    Object.defineProperty(f, "size", { value: 101e6 });
    const words = [];
    const place = document.querySelector("#problems");
    new MutationObserver(() => words.push(place.innerText)).observe(place, { childList: true, subtree: true });
    document.body.dispatchEvent(Object.assign(new Event("drop", { bubbles: true, cancelable: true }), { dataTransfer: { files: [f], items: [] } }));
    for (let k = 0; k < 100 && held() < 2; k++) await new Promise((r) => setTimeout(r, 50));
    return words.join(" / ");
  });
  check("a large text file is told of before it is read", long.includes("Reading\u2026 long.csv has 101 MB, so this can take a minute or more"), long);
  await safari.close();
  const off = await browser.newPage({ ...WINDOW, javaScriptEnabled: false });
  await off.goto(`http://localhost:${port}/`);
  check("and one without JavaScript says what it needs", (await off.locator("body").innerText()).includes("Quantaplot needs JavaScript"));
  await off.close();
}

/** Projects, workbooks and ChemDraw files, and work that is saved and opened again. */
async function saving(errors) {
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
  await page.waitForFunction(() => held() === 4);
  check("cells pasted from a spreadsheet are plotted", (await names()).slice(2).join() === "pasted,copied");
  await give("book.xlsx", xlsx([["Wavelength (nm)", "abs of dots"], ...wave.map((x, i) => [x, band(440)[i] / 1000])]));
  await page.waitForFunction(() => held() === 5);
  check("a small workbook is plotted without a question", (await names())[4] === "abs of dots");

  const counts = Array.from({ length: 500 }, (_, i) => (i < 40 ? 3 : Math.round(8000 * Math.exp(-(i - 40) / 80) + 5)) + (i % 3));
  await give("decay.csv", Buffer.from(`time (ns),counts\n${counts.map((c, i) => `${(i * 0.1).toFixed(1)},${c}`).join("\n")}`));
  await page.waitForFunction(() => held() === 6);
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
  await page.click('#tools button:text-is("Quantum yield")');
  await byLabel(page, "Excitation wavelength in nm").fill("470");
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
      list: [...document.querySelectorAll("#list li, #others li")].map((l) => [...l.querySelectorAll("input, select, textarea, .group button")].map((c) => (c.type === "checkbox" ? c.checked : c.value || c.innerText))),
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
    return { name: nameOf(d), bytes: readFileSync(await d.path()) };
  };
  const settled = () => page.evaluate(() => new Promise((r) => setTimeout(r, 150)));

  check("leaving with unsaved work gets a warning", await asks());
  const before = await state();
  const saved = await keep(() => page.click("#work"));
  check("the work is saved", /^Work \S.*\.quantaplot$/.test(saved.name) && saved.bytes.length > 10_000, `${saved.name}, ${saved.bytes.length} bytes`);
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
  await page.locator("#models input").last().check();
  const fitted = await state();
  const again = await keep(() => page.keyboard.press("Control+s"));
  check("Ctrl+S saves under the same name", again.name === "mine.quantaplot", again.name);
  await page.close();
  page = await open();
  await give("mine.quantaplot", again.bytes);
  await page.waitForSelector("#models");
  await settled();
  check("so does work with a fit on screen", alike(fitted, await state()).length === 0, alike(fitted, await state()).join());
  await give("other.quantaplot", saved.bytes);
  await page.waitForSelector("#problems .undo");
  check("work that takes the place of another says so, and how to put two into one figure", /other\.quantaplot took the place of what was on the page\. To put several works into one figure, open their raw files together\./.test(await page.locator("#problems").innerText()), await page.locator("#problems").innerText());
  await page.click('#problems .undo:text-is("Go back")');
  await page.waitForSelector("#models");
  await settled();
  await page.click('#tools button:text-is("Lifetime")');
  await page.click('#tabs button:text-is("Spectra")');
  await settled();
  const back = await state();
  check("and the figure behind it is still there", back.list.length === before.list.length && back.text.join().includes("Typed by hand."));
  await give("broken.quantaplot", saved.bytes.subarray(0, 5000));
  await page.waitForSelector("#problems .warn");
  check("damaged work changes nothing", (await page.locator("#problems").innerText()).includes("damaged") && alike(back, await state()).length === 0, alike(back, await state()).join());
  // the same work, as other versions would have written it
  const by = (version, day = "2026-02-12") => Buffer.from(saved.bytes.toString("utf8").replace(/"version": "[^"]*"/, `"version": "${version}"`).replace(/"saved": "[^"]*"/, `"saved": "${day}T10:00:00.000Z"`));
  const told = async (name, bytes) => {
    await page.evaluate(() => document.querySelector("#problems").replaceChildren());
    await give(name, bytes);
    await page.waitForFunction((n) => document.querySelector("#problems").innerText.includes(`${n} took the place`), name);
    return (await page.locator("#problems").innerText()).replace(/\s+/g, " ");
  };
  const [older, newer, same] = [await told("a.quantaplot", by("0.20.0")), await told("b.quantaplot", by("99.0.0")), await told("c.quantaplot", saved.bytes)];
  check("work of an older version says so, with its day", /This work was made with version 0\.20\.0 of Quantaplot and saved on 12 February 2026\. This is version [\d.]+, so some numbers may be different now\. A file that was read wrongly then has to be opened again\. What was corrected/.test(older), older);
  check("and work of a newer one", /with version 99\.0\.0 of Quantaplot and saved on 12 February 2026\. This is version [\d.]+, which is older\. Load the page again/.test(newer) && !newer.includes("corrected"), newer);
  check("and that of this version doesn't", !same.includes("version"), same);
  check("saved work has its day in it", Math.abs(Date.now() - new Date(JSON.parse(saved.bytes.toString("utf8")).saved)) < 600_000);

  // a file that broke off in the middle of its last trace
  const lines = saved.bytes.toString().split("\n");
  const end = lines.indexOf(' "traces": [') + 1 + before.list.length;
  await give("short.quantaplot", Buffer.from(`${lines.slice(0, end - 1).join("\n")}\n${lines[end - 1].slice(0, 400)}`));
  await page.waitForSelector("#problems .warn");
  const missing = (await page.locator("#problems").innerText()).replace(/\s+/g, " ");
  check("of work that broke off, everything whole is opened, and the page says what isn't", (await page.evaluate(() => held())) === before.list.length - 1 && missing.includes(`Trace ${before.list.length} (`) && missing.includes("The end of this file is missing"), missing);
  await page.click('#problems button:text-is("Go back")');
  await page.waitForFunction((n) => held() === n, before.list.length);

  // the next work is like the first one on a new page, but for the look of the figure
  await page.click("#stack");
  await page.click("#clear");
  const next = async () => {
    await give("next.csv", Buffer.from(`nm,next\n${wave.map((x, i) => `${x},${band(500)[i]}`).join("\n")}`));
    await page.waitForFunction(() => held() === 1);
    await settled();
    const { name, bytes } = await keep(() => page.click("#work"));
    const { version, saved: day, traces, controls, ...rest } = JSON.parse(bytes);
    for (const id of ["legend", "size", "font", "line", "ratio", "marks", "colors"]) delete controls[id];
    delete rest.text.open;
    return { name, controls, ...rest };
  };
  const used = await next();
  await page.close();
  page = await open();
  const kept = differences(used, await next());
  check("nothing that was typed or set stays for the next work", kept.length === 0, kept.join("; "));
  await page.close();
}

/** The settings that hold for the whole figure. Every other one belongs to the panel at hand. */
const WHOLE = ["size", "ratio", "font", "line", "dpi", "columns", "letters", "frame", "grid", "by-name", "old-colors"];
/** Those that aren't a setting of the figure: whether copies are kept, and the width that a figure goes back to when its second panel goes. */
const UNSEEN = ["keep-draft", "one-column"];
/** What the next figure takes over on purpose once everything was removed: the look of the last one. */
const LOOK = ["size", "ratio", "font", "line", "dpi", "columns", "letters", "frame", "grid", "bars-as", "bars-error", "bars-dots", "bars-values", "bars-each", "colors", "legend", "strip", "tint", "marks"];

/** Give every setting that is offered another value than on a new page, those of the panel at hand or those of the whole figure, and say which ones there were. */
const switchOn = (page, { whole = false, choose = true } = {}) =>
  page.evaluate(
    ([WHOLE, UNSEEN, whole, choose]) => {
      const box = (id) => document.getElementById(id);
      const offered = (c) => !c.closest("[hidden]");
      const there = (kind) => [...document.querySelectorAll("#settings :is(input, select)")].filter((c) => c.matches("select, [type=checkbox]") === kind && offered(c) && !c.closest("#looks, #styling") && !UNSEEN.includes(c.id) && WHOLE.includes(c.id) === whole);
      const done = [];
      const set = (c, v) => {
        if (c.type === "checkbox") c.checked = v;
        else c.value = v;
        for (const type of ["input", "change"]) c.dispatchEvent(new Event(type, { bubbles: true }));
        done.push(c.id);
      };
      if (choose && !whole) {
        if (offered(box("two-axes")) && box("two-axes").textContent.startsWith("Use two")) box("two-axes").click();
        if (offered(box("unit")) && document.querySelector("#f-unit legend").textContent === "Horizontal axis") document.querySelector('#unit [aria-pressed="true"] + button')?.click();
      }
      // from the last to the first, because one further up can take away those that come after it
      for (const c of choose ? there(true).reverse() : []) {
        const others = c.type === "checkbox" ? [!c.defaultChecked] : [...c.options].filter((o) => !o.hidden && !o.disabled && o.value !== c.value).map((o) => o.value);
        // a map would be a plot of its own, a position is one more setting, and the smallest panels have no room for a fit
        const v = { marks: "both", norm: "at", columns: "3", ratio: "1" }[c.id] ?? others.at(-1);
        if (offered(c) && v !== undefined) set(c, v);
      }
      // where nobody has set an axis, its ends stand in grey
      const ends = ["x0", "x1", "y0", "y1", "r0", "r1"].map((id) => Number(box(id).value || box(id).placeholder));
      const between = (n, share) => String(Number((ends[n] + share * (ends[n + 1] - ends[n])).toPrecision(4)));
      const step = (n) => String(Number(Math.abs((ends[n + 1] - ends[n]) / 4).toPrecision(2)));
      const numbers = { x0: between(0, 0.1), x1: between(0, 0.9), y0: between(2, 0.1), y1: between(2, 0.9), r0: between(4, 0.1), r1: between(4, 0.9), g0: between(0, 0.4), g1: between(0, 0.5), at: between(0, 0.6), xstep: step(0), ystep: step(2) };
      for (const c of there(false)) {
        if (c.type !== "hidden") set(c, c.type === "text" ? `my ${c.id}` : (numbers[c.id] ?? String(Number(c.value) + 3 * (Number(c.step) || 1))));
        else {
          c.parentElement.querySelector("button").click();
          done.push(c.id);
        }
      }
      return done;
    },
    [WHOLE, UNSEEN, whole, choose],
  );

/** What the settings on the page stand at, those that are offered and those that were `asked` for, and the drawing piece by piece. */
const standing = (page, asked = []) =>
  page.evaluate((asked) => {
    const all = [...document.querySelectorAll('#settings :is(input, select, [aria-pressed="true"], #two-axes)')].filter((c) => !c.closest("#looks, #styling") && (!c.closest("[hidden]") || asked.includes(c.id)));
    return { ...Object.fromEntries(all.map((c) => [c.id || c.parentElement.id, c.matches("button") ? c.textContent : c.type === "checkbox" ? c.checked : c.value])), drawing: document.querySelector("#figure").innerHTML.split(/(?=<)/) };
  }, asked);

/**
 * Every setting of a figure, switched on and then compared after all that could lose it. A setting stands in several
 * places of the program, and nothing else tells when one of them was forgotten. A new one is found here by itself, by its
 * id in the settings of the page. If it is named by one of the checks below, look where the others are:
 * - OWN_CONTROLS or SHARED_CONTROLS, and NEWER, in `ui/now.ts`, and for the whole figure WHOLE above,
 * - for one that isn't kept in its control, such as the ends of an axis: `ui/panels.ts` (leaving, entering and adding a
 *   panel), `ui/restoring.ts` (saving and opening), `core/work.ts` (`plotFrom`), and "clear" in `ui/main.ts`.
 */
async function settings() {
  /** Those of the simulated data that bring settings of their own, and a bar chart. */
  const KINDS = ["Spectra", "Decays", "Infrared", "1H NMR", "1H,1H 2D", "1H,13C 2D", "Voltammetry", "Impedance", "Thermal analysis", "Particle sizes", "Gas adsorption", "Bar charts"];
  // the page draws at once, so there is nothing to wait for between one press and the next
  const tap = (page, what, n = 0) => page.evaluate(([what, n]) => [...document.querySelectorAll(what)][n].click(), [what, n]);
  const to = (page, i) => tap(page, "#panels .segments button", i + 1);
  const named = (page, part, name) => page.evaluate(([part, name]) => [...document.querySelectorAll(`${part} button`)].find((b) => b.textContent === name).click(), [part, name]);
  const keep = async (page) => {
    const [d] = await Promise.all([page.waitForEvent("download"), tap(page, "#work")]);
    return readFileSync(await d.path());
  };
  const again = async (page, buffer) => {
    await page.setInputFiles("#file", { name: "all.quantaplot", mimeType: "", buffer });
    await page.waitForFunction((n) => document.querySelectorAll("#panels .segments button").length === n + 1, KINDS.length);
  };
  const none = (what, list) => check(what, list.length === 0, `${list.slice(0, 8).join("; ")}${list.length > 8 ? ` and ${list.length - 8} more` : ""}`);
  /** What isn't as it was. The drawing comes last, and one piece of it says enough. */
  const unlike = (was, is, name) => {
    const all = differences(was, is, name);
    const drawn = all.findIndex((d) => /^([^:]*\.)?drawing\./.test(d));
    return drawn < 0 ? all : all.slice(0, drawn + 1);
  };
  /** One more panel with the traces of the first one, for which nobody has set anything. */
  const another = async (page) => {
    await to(page, 0);
    await tap(page, "#add-panel");
    await page.evaluate(() => {
      for (let c; (c = document.querySelector("#list input[type=checkbox]:not(:checked)")); ) c.click();
    });
    return standing(page);
  };

  /** Copies of so much unsaved work would keep the browser busy for a minute after its pages are closed. */
  const start = async () => {
    const page = await open();
    await tap(page, "#keep-draft");
    return page;
  };

  // a panel for each kind of traces that has settings of its own, and two traces of one name
  let page = await start();
  await showExample(page);
  const same = await page.locator("#list .name").first().inputValue();
  const cells = `Sample${`,${same}`.repeat(3)}\nA,40,42,47\nB,55,51,58\nC,61,66,60\n`;
  await page.setInputFiles("#file", { name: "yields.csv", mimeType: "", buffer: Buffer.from(cells) });
  await page.waitForFunction(() => document.querySelector("#tabs").textContent.includes("Bar charts"));
  await page.evaluate((kinds) => {
    const left = () => [...document.querySelectorAll("#tabs button")].find((b) => !kinds.includes(b.textContent));
    for (let b; (b = left()); ) {
      b.click();
      document.querySelector(b.textContent === "Micrographs" ? "#pictures .remove" : "#list .remove").click();
    }
  }, KINDS);
  await named(page, "#tabs", KINDS[0]);
  for (const _ of KINDS.slice(1)) await tap(page, "#add-panel");
  await to(page, 0);
  // these are offered only for work that was saved with them
  await page.evaluate(() => Object.assign(document.getElementById("old-colors"), { checked: true }).dispatchEvent(new Event("change", { bubbles: true })));
  const whole = await switchOn(page, { whole: true });
  const plain = await keep(page);

  const panels = [];
  for (const i of KINDS.keys()) {
    await to(page, i);
    const asked = await switchOn(page);
    panels.push({ name: await page.locator('#tabs [aria-pressed="true"]').innerText(), asked, was: await standing(page, asked) });
  }
  const changed = async (i, was = panels[i].was) => unlike(was, await standing(page, panels[i].asked), panels[i].name);
  const all = await page.locator("#settings :is(input, select)").evaluateAll((l, UNSEEN) => l.filter((c) => !c.closest("#looks, #styling") && ![...UNSEEN, "old-colors"].includes(c.id)).map((c) => c.id), UNSEEN);
  // the older colours are only offered with work that was saved with them
  none("every setting of a figure is switched on in one of these panels", all.filter((id) => !whole.includes(id) && !panels.some((p) => p.asked.includes(id))));

  const lost = [];
  for (const i of KINDS.keys()) {
    await to(page, i);
    lost.push(...(await changed(i)));
  }
  none("each panel has them all after a look at the others", lost);
  await to(page, 0);
  await named(page, "#tabs", "Infrared");
  await switchOn(page, { choose: false });
  const second = await standing(page);
  await named(page, "#tabs", KINDS[0]);
  none("and after a look at another tab", await changed(0));
  /** The first panel with both of its tabs. */
  const first = async () => {
    await to(page, 0);
    const list = await changed(0);
    await named(page, "#tabs", "Infrared");
    list.push(...unlike(second, await standing(page), `${KINDS[0]}, tab Infrared`));
    await named(page, "#tabs", KINDS[0]);
    return list;
  };
  const decays = panels.findIndex((p) => p.name === "Decays");
  await to(page, decays);
  await named(page, "#tools", "Lifetime");
  const fit = await standing(page, panels[decays].asked);
  await named(page, "#tools", "Lifetime");
  none("and after a tool had the figure", await changed(decays));
  await named(page, "#tools", "Lifetime");
  const saved = await keep(page);
  const added = await another(page);
  const own = await first();
  await to(page, KINDS.length);
  none("a new panel with the same traces has its own", [...own, ...unlike(added, await standing(page), "The new panel")]);

  /** What the next figure starts with, on the page and as it is saved. */
  const next = async (page) => {
    await showExample(page, '#examples [data-of="spectra"]');
    const { drawing, ...stands } = await standing(page);
    const { view, controls } = JSON.parse(await keep(page));
    for (const id of LOOK) delete stands[id], delete controls[id];
    return { ...stands, view, controls };
  };
  // with a panel at hand in which everything is set
  await to(page, 0);
  await tap(page, "#clear");
  const after = await next(page);
  await page.close();
  page = await start();
  none("none of them stays for the next figure, but for its look", unlike(await next(page), after));
  await page.close();

  page = await start();
  await again(page, plain);
  none("nor for a new panel", unlike(await another(page), added));
  await again(page, saved);
  const missing = await first();
  for (const i of KINDS.keys()) {
    await to(page, i);
    if (i === decays) {
      missing.push(...(await changed(i, fit)));
      await named(page, "#tools", "Lifetime");
    }
    if (i) missing.push(...(await changed(i)));
  }
  none("saved work has them all when it is opened again", missing);
  await page.close();
}

/** Structures, the caption and methods, and Word. */
async function writing() {
  const page = await open();
  const picture = () => page.locator("#figure svg").innerHTML();
  await showExample(page);
  await page.click("#add-structure");
  await page.waitForSelector("#draw .sketcher");
  {
    const sheet = () => page.locator("#draw .sheet").boundingBox();
    const at = await sheet();
    const words = async () => (await page.locator("#draw .line").last().innerText()).replace(/\s/g, "");
    await page.mouse.click(at.x + 350, at.y + 200);
    check("clicking draws a bond, and nothing jumps", (await words()) === "C2H6,30.1g/mol" && (await sheet()).y === at.y, await words());
    await page.click('#draw .sketch-tools button[aria-label^="Label"]');
    await page.mouse.click(at.x + 350, at.y + 200);
    await page.keyboard.type("CO2H");
    await page.keyboard.press("Enter");
    check("a typed group counts in the formula", (await words()) === "C2H4O2,60.1g/mol" && (await page.locator("#draw").isVisible()), await words());
    await page.mouse.click(at.x + 350, at.y + 200);
    await page.keyboard.type("Linker");
    await page.keyboard.press("Enter");
    check("any other label is kept, without a formula", (await words()).startsWith("Noformula"), await words());
    await page.mouse.click(at.x + 350, at.y + 200);
    await page.keyboard.press("Escape");
    check("Escape leaves the label and not the window", (await page.locator("#draw").isVisible()) && !(await page.locator("#draw .label").count()));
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
    check("the figure is scrolled to it", from.y >= 0 && from.y + from.height <= 900, `${from.y.toFixed(0)} to ${(from.y + from.height).toFixed(0)}`);
    const view = await page.inputValue("#x0");
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2 - 30, from.y + from.height / 2 + 20, { steps: 4 });
    await page.mouse.up();
    const to = await page.locator(".mol").boundingBox();
    // the axis grew to make space for it and goes back now, so its numbers can be wider and the frame a little narrower
    check("dragging moves it and doesn't zoom", Math.abs(to.x - from.x + 30) < 7 && Math.abs(to.y - from.y - 20) < 1.5 && (await page.inputValue("#x0")) === view, `${(to.x - from.x).toFixed(1)}, ${(to.y - from.y).toFixed(1)} px`);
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
  check("the caption is written", (await part("Caption").innerText()).includes("Absorption and emission spectra of simulated samples.") && (await part("Caption").innerText()).includes("The structure is rhodamine 6G."), await part("Caption").innerText());
  check("measurements are in the results", (await part("Results").locator("p").count()) === 4, (await part("Results").innerText()).split("\n")[0]);
  const listed = await listedIn(page);
  check("and in a table under them, one value in each line", (await part("Results").locator("p").last().innerText()).trim() === "The measured values are listed in Table 1." && listed.length === 1 && listed[0][0] === "Sample|Quantity|Value" && new Set(listed[0].slice(1).map((r) => r.split("|")[0])).size === 3 && listed[0].some((r) => r.includes("|Peak|")), listed.map((t) => t.join(" / ")).join(" // "));
  check("no field is shown that changes nothing", !(await page.locator("#writeup .fields").isVisible()));
  await page.screenshot({ path: join(pictures, "write-up.png"), fullPage: true });

  // what goes on the clipboard, seen from the page, which has two ways to put it there
  await page.evaluate(() => {
    const set = DataTransfer.prototype.setData;
    DataTransfer.prototype.setData = function (type, value) {
      (window.copied ??= {})[type] = value;
      return set.call(this, type, value);
    };
    const write = navigator.clipboard.write;
    navigator.clipboard.write = async function ([item]) {
      // Safari can refuse. The WebKit that comes for Windows takes nothing but plain text, whatever a page does
      if (ClipboardItem.supports("text/html")) await write.call(this, [item]);
      window.copied = Object.fromEntries(await Promise.all(item.types.map(async (type) => [type, await (await item.getType(type)).text()])));
    };
  });
  await page.click("#copy-word");
  await page.waitForFunction(() => window.copied?.["text/html"]);
  const html = await page.evaluate(() => window.copied["text/html"]);
  writeFileSync(join(pictures, "copied.html"), html);
  check("figure, caption and text are copied for Word", /src="data:image\/png;base64,iVBOR/.test(html) && html.includes("SEQ Figure") && html.includes("<h2>Methods</h2>"), `${html.length} characters`);
  check("with the table", html.split("<table").length === 2 && html.split("<tr").length === listed[0].length + 1, `${html.split("<tr").length - 1} rows`);
  const [d] = await Promise.all([page.waitForEvent("download"), page.click("#docx")]);
  await d.saveAs(resolve(pictures, "figure.docx"));
  const file = readFileSync(resolve(pictures, "figure.docx")).toString("utf8");
  check("a Word file is saved, with the table that its text names", file.startsWith("PK\x03\x04") && file.split("<w:tr>").length === listed[0].length + 1 && /REF (_Ref\d+) \\h .*w:name="\1"/s.test(file), `${file.split("<w:tr>").length - 1} rows`);
  const says = await page.locator("#writeup [role=status]", { hasText: "Saved" }).innerText();
  check("and the page says what it is called", says.startsWith(`Saved ${nameOf(d)} to your downloads.`), `${nameOf(d)}: ${says}`);
  const told = async (width) => {
    await page.selectOption("#size", width);
    await page.evaluate(() => (window.copied = {}));
    await page.click("#copy-word");
    await page.waitForFunction(() => window.copied["text/html"]);
    return page.locator("#writeup [role=status]", { hasText: "Copied" }).innerText();
  };
  const [wide, fitting] = [await told("17.1"), await told("15.9")];
  check("a figure that is wider than a page in Word is pointed out", wide.includes("room for 15.9 cm") && !fitting.includes("cm"), `${wide} / ${fitting}`);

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
  const below = [];
  for (const name of ["Copy the figure and caption", "Copy the methods", "Copy it all for Word"]) {
    const [button, said] = [page.locator(`#writeup button:text-is("${name}")`), page.locator("#writeup [role=status]")];
    await button.click();
    await until(async () => (await said.innerText()).startsWith("Copied."));
    const [a, b] = [await button.boundingBox(), await said.boundingBox()];
    below.push(Math.round(b.y - a.y - a.height));
  }
  check("that it was copied is said beside the button that was pressed", below.every((px) => px > -5 && px < 40), below.join(", "));

  // a number that the page doubts goes nowhere without its doubt, until somebody takes that away
  await page.click("#clear");
  const at = Array.from({ length: 121 }, (_, i) => 480 + 2 * i);
  await page.setInputFiles("#file", { name: "two.csv", mimeType: "text/csv", buffer: Buffer.from(`Wavelength (nm),PL of A,PL of B\n${at.map((x) => [x, 900 * Math.exp(-(((x - 600) / 25) ** 2)) + 150, 900 * Math.exp(-(((x - 640) / 25) ** 2))].join()).join("\n")}\n`) });
  await page.waitForSelector("#list li");
  const copy = async (button) => {
    await page.evaluate(() => void (window.copied = {}));
    await page.click(button);
    await page.waitForFunction(() => window.copied["text/html"]);
    return page.evaluate(() => window.copied);
  };
  await page.click('#tools button:text-is("Peaks")');
  for (const index of [0, 1]) {
    await page.selectOption('#measure select[aria-label="Trace to measure"]', { index });
    await page.click("#keep-measurement");
  }
  await page.selectOption('#measure select[aria-label="Trace to measure"]', { index: 0 });
  const YELLOW = '<span style="background:yellow;mso-highlight:yellow">[Check: The lower end';
  const working = await copy("#copy-working");
  check("the working is copied with what there is to doubt", working["text/html"].includes(YELLOW) && working["text/plain"].includes("[Check: The lower end"), working["text/plain"].split("\n").slice(0, 5).join(" / "));
  if (!(await part("Results").isVisible())) await page.click("#to-word");
  const all = await copy("#copy-word");
  const status = () => page.locator("#writeup [role=status]").last().innerText();
  check("and so is the text for Word", all["text/html"].split(YELLOW).length === 2 && (await status()).includes("1 thing to check and"), await status());
  await part("Results").locator("mark").click();
  await page.keyboard.press("Delete");
  const without = await copy("#copy-word");
  check("a click and Delete take it away", !without["text/html"].includes("[Check") && !(await status()).includes("to check") && !/ {2}/.test(without["text/plain"]), await status());

  // what was changed by hand stays, and all else goes on following the data
  await part("Results").locator("p").nth(1).click();
  // where a click behind the last word puts it in every browser
  await part("Results").locator("p").nth(1).evaluate((p) => {
    let last = p;
    while (last.lastChild) last = last.lastChild;
    getSelection().setPosition(last, last.length);
  });
  await page.keyboard.type("Ours.");
  await page.locator("#list .name").first().fill("PL of C");
  await page.locator("#list .name").nth(1).fill("PL of [Ru(bpy)_{3}]^{2+}");
  await page.keyboard.press("Enter");
  const results = async () => (await part("Results").innerText()).split("\n").filter((q) => q.trim());
  await until(async () => (await results()).length === 4);
  const now = await results();
  check("text that was changed by hand is marked when its data change, and the rest is written again", /^PL of C: .*\[Check: The lower end/.test(now[0]) && /^PL of \[Ru\(bpy\)3\]2\+: /.test(now[1]) && now.some((q) => /PL of B\): .* Ours\. \[Check: this sentence was changed by hand/.test(q)), now.join(" / "));
  check("and so is the table", (await listedIn(page))[0].some((r) => r.startsWith("PL of [Ru(bpy)3]2+|Peak|")), (await listedIn(page))[0].join(" / "));
  check("square brackets in a name are no gap to fill in", !(await part("Results").locator("mark").allInnerTexts()).some((q) => q.includes("bpy")), (await part("Results").locator("mark").allInnerTexts()).join(" "));
  const [w] = await Promise.all([page.waitForEvent("download"), page.click("#work")]);
  const project = JSON.parse(readFileSync(await w.path(), "utf8"));
  const opened = async (what) => {
    await page.click("#clear");
    await page.setInputFiles("#file", { name: "mine.quantaplot", mimeType: "", buffer: Buffer.from(JSON.stringify(what)) });
    await page.waitForSelector("#list li");
    return results();
  };
  const again = await opened(project);
  check("it is all there when the work is opened again", again.join() === now.join(), again.join(" / "));
  project.text.edited.results = [[{ text: "PL of A: a peak that I " }, { text: "measured", gap: "", filled: true }, { text: "." }]];
  const old = await opened(project);
  check("text from an older version opens as it was, with a word that it may be out of date", old[0] === "PL of A: a peak that I measured." && old.some((q) => q.startsWith("[Check: this part was changed by hand in an older version")), old.join(" / "));
  await page.setViewportSize({ width: 390, height: 844 });
  check("the write-up fits on a phone", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: join(pictures, "phone-write-up.png"), fullPage: true });
  await page.click("#add-structure");
  await page.waitForSelector("#draw .sketcher");
  await page.screenshot({ path: join(pictures, "phone-draw.png") });
  await page.keyboard.press("Escape");
  await page.setViewportSize(WIDE);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.screenshot({ path: join(pictures, "dark-write-up.png"), fullPage: true });
  await page.click("#add-structure");
  await page.selectOption("#draw select", { label: "L-Cysteine" });
  await page.waitForSelector("#draw button[type=submit]:enabled");
  await page.screenshot({ path: join(pictures, "dark-draw.png") });

  const mac = await inSafari();
  await showExample(mac, '#examples [data-of="spectra"]');
  await mac.click("#to-word");
  for (const [button, holds] of [["Copy it all for Word", "<h2>Methods</h2>"], ["Copy the figure and caption", "Absorption and emission"]]) {
    await mac.click(`#writeup button:text-is("${button}")`);
    const said = () => mac.locator("#writeup [role=status]").last().innerText();
    await until(said);
    const html = await mac.evaluate(() => window.copied?.["text/html"] ?? "");
    check(`Safari can do it: ${button}`, /src="data:image\/png;base64,iVBOR/.test(html) && html.includes(holds), await said());
  }
  check("and it is told that Word doesn't count the figure then", (await mac.locator("#writeup [role=status]").last().innerText()).includes("Safari copies the number of the figure as plain text"));
  await mac.click('#writeup button:text-is("Copy the methods")');
  await until(async () => (await mac.locator("#writeup [role=status]").last().innerText()).startsWith("Copied. Paste it into Word."));
  check("which doesn't matter for the methods", !(await mac.locator("#writeup [role=status]").last().innerText()).includes("Safari"));
}

/** The page for equations, schemes and structures: typing, drawing, and every way out and back in. */
async function equations() {
  let page = await open();
  const on = (selector) => page.locator(`#page-chemistry ${selector}`);
  const said = () => on("#chem-saved").innerText();
  const press = (name) => on(`button:text-is("${name}")`).click();
  const drawn = () => on(".preview-sheet").getAttribute("aria-label");
  const list = () => on(".pieces .piece").evaluateAll((l) => l.map((b) => b.getAttribute("aria-label")));
  const save = async (name) => {
    const [d] = await Promise.all([page.waitForEvent("download"), press(name)]);
    const path = resolve(pictures, nameOf(d));
    await d.saveAs(path);
    return { name: nameOf(d), mimeType: "", buffer: readFileSync(path) };
  };
  const copy = async (name) => {
    const copied = await copiedBy(page, `#page-chemistry button:text-is("${name}")`);
    await page.waitForFunction(() => document.querySelector("#chem-saved").textContent);
    return copied;
  };

  await page.click("#to-chemistry");
  await page.waitForSelector("#equation");
  check("the page for equations opens without a spectrum", page.url().endsWith("#chemistry") && !(await page.locator("#page-figure").isVisible()));
  await page.fill("#equation", "Al + HCl -> AlCl3 + H2");
  check("an equation is drawn while it is typed", (await drawn()) === "Al + HCl \u2192 AlCl\u2083 + H\u2082", await drawn());
  check("what is out of balance is named", /Not balanced: .*Cl 1 on the left, 3 on the right/.test(await on(".verdict").innerText()), await on(".verdict").innerText());
  await page.click("#balance");
  check("it can be balanced", (await page.inputValue("#equation")) === "2 Al + 6 HCl -> 2 AlCl3 + 3 H2" && (await on(".verdict").innerText()) === "Balanced", await page.inputValue("#equation"));
  await on(".arrow input").nth(0).click();
  await page.keyboard.type("water");
  await on(".arrow input").nth(1).click();
  await page.keyboard.type("25 \u00b0C");
  await on(".arrow select").selectOption("both");
  check("the arrow can be changed in boxes", (await page.inputValue("#equation")) === "2 Al + 6 HCl <=>[water][25 \u00b0C] 2 AlCl3 + 3 H2", await page.inputValue("#equation"));
  await page.screenshot({ path: join(pictures, "equation.png"), fullPage: true });
  let got = await copy("Copy for Word");
  check("Word gets an equation of its own", /<m:oMath/.test(got["text/html"]) && !/<img/.test(got["text/html"]), await said());
  check("other programs get text", /2\sAlCl\u2083 \+ 3\sH\u2082$/.test(got["text/plain"]), got["text/plain"]);
  got = await copy("Copy as LaTeX");
  check("LaTeX gets mhchem", got["text/plain"].includes("\\ce{2 Al + 6 HCl <=>["), got["text/plain"]);
  // small numbers of a web page or a paper come along
  await press("New equation");
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData("text/plain", "SO42- + Ba2+");
    data.setData("text/html", "<p>SO<sub>4</sub><sup>2-</sup> + Ba<sup>2+</sup></p>");
    document.querySelector("#equation").dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  check("a pasted formula keeps its charges", (await drawn()) === "SO\u2084\u00b2\u207b + Ba\u00b2\u207a", await drawn());
  // the buttons that move an equation had the class of a part of the other page once, with its line across the window
  check("nothing is drawn across the list of equations", (await on(".pieces .steps").evaluateAll((l) => l.map((e) => getComputedStyle(e, "::before").content).join())) === "none,none");

  await press("New equation");
  await page.fill("#equation", "{Salicylic acid} + (CH3CO)2O ->[H+] {My ester} + CH3CO2H");
  await on(".part input").first().waitFor();
  check("a known name in brackets is drawn, and another is asked for", (await on(".part").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim()).join("|").includes("My ester isn\u2019t drawn yet Draw it"), (await on(".part").allInnerTexts()).join("|").replace(/\s+/g, " "));
  await press("Draw it");
  await page.waitForSelector("#draw .sketcher");
  await page.fill("#draw textarea", "CC(=O)Oc1ccccc1C(=O)O");
  await page.click('#draw button:text-is("Show it")');
  await page.click("#draw button[type=submit]");
  await on(".part input").nth(1).fill("2, 85%");
  check("a scheme with drawn structures is balanced", (await on(".verdict").innerText()) === "Balanced" && (await on(".preview-sheet svg path").count()) > 2, await on(".verdict").innerText());
  await page.screenshot({ path: join(pictures, "scheme-page.png"), fullPage: true });
  got = await copy("Copy for Word");
  // WebKit takes no lines and letters, and gets a picture in their place
  const lines = !ENGINE || (await page.evaluate(() => ClipboardItem.supports?.("image/svg+xml") === true));
  check("a scheme is copied as lines and letters", lines ? (got["image/svg+xml"] ?? "").includes("quantaplot-") && "image/png" in got : /<img [^>]*src="data:image\/png/.test(got["text/html"]), `${Object.keys(got).join()}. ${await said()}`);
  await on('label:has-text("Number it in Word") input').check();
  got = await copy("Copy for Word");
  check("a numbered scheme has its number beside it", /src="data:image\/png;base64,iVBOR/.test(got["text/html"]) && got["text/html"].includes("SEQ Equation"));
  const files = [await save("PNG"), await save("SVG"), await save("Save all as a Word file")];
  check("they are saved as files", files.map((f) => f.name).join() === "scheme.png,scheme.svg,equations.docx", files.map((f) => f.name).join());

  // drawing by itself
  await press("New structure");
  await page.waitForSelector("#page-chemistry .sketcher");
  const sheet = await on(".sheet").boundingBox();
  const middle = [sheet.x + sheet.width / 2, sheet.y + sheet.height / 2];
  const words = async () => (await on(".drawing-form > .line").last().innerText()).replace(/\s/g, "");
  await on('.sketch-tools button[aria-label="Benzene ring"]').click();
  await page.mouse.click(...middle);
  check("a ring is one click", (await words()).startsWith("C6H6,"), await words());
  await on('.sketch-tools button[aria-label="Single bond"]').click();
  await page.mouse.click(middle[0], middle[1] - 38);
  await page.mouse.move(middle[0], middle[1] - 76);
  await page.keyboard.press("o");
  check("a letter over an atom changes it", (await words()).startsWith("C6H6O,"), await words());
  await page.keyboard.press("Control+z");
  check("a step can be taken back", (await words()).startsWith("C7H8,"), await words());
  await page.keyboard.press("Control+y");
  await on(".names input").first().fill("Phenol");
  await on(".names input").first().press("Tab");
  // a name is heard a moment after its box is left
  await page.waitForFunction(() => [...document.querySelectorAll("#page-chemistry .pieces .piece")].at(-1)?.getAttribute("aria-label") === "Phenol", null, { timeout: 2000 }).catch(() => {});
  check("the list shows it all", (await list()).length === 6 && (await list()).at(-1) === "Phenol", (await list()).join(" | "));
  await page.screenshot({ path: join(pictures, "structure-page.png"), fullPage: true });
  got = await copy("Copy SMILES");
  check("SMILES can be copied", got["text/plain"] === "Oc1ccccc1", got["text/plain"]);
  files.push(await save("MOL file"), await save("Save the work"));
  check("a molfile and the work are saved", files.slice(3).map((f) => f.name).join() === "Phenol.mol,work.quantaplot", files.slice(3).map((f) => f.name).join());
  await on('button[aria-label="Remove Phenol"]').click();
  const without = (await list()).length;
  await page.click('button:text-is("Bring it back")');
  check("what was removed can be brought back", without === 5 && (await list()).length === 6, `${without}, ${(await list()).length}`);
  await page.setViewportSize({ width: 390, height: 844 });
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  const both = [await fits()];
  await page.screenshot({ path: join(pictures, "phone-structure.png"), fullPage: true });
  await on(".drawing-form textarea").fill("O=C(O)c1cc(ccn1)-c1ccnc(c1)C(=O)O");
  const under = await on(".drawing-form textarea").evaluate((e) => (CSS.supports("field-sizing", "content") ? e.scrollHeight - e.clientHeight : 0));
  const card = await on(".editor.card").evaluate((e) => getComputedStyle(e).backgroundColor);
  check("a structure is drawn on a white card, and a pasted SMILES is whole in its box", under <= 1 && card === "rgb(255, 255, 255)", `${under} px, ${card}`);
  await on(".drawing-form textarea").fill("");
  await on(".piece").nth(2).click();
  both.push(await fits());
  await page.screenshot({ path: join(pictures, "phone-equation.png"), fullPage: true });
  check("the page fits on a phone", both.every(Boolean), both.join());
  await page.setViewportSize(WIDE);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.screenshot({ path: join(pictures, "dark-equation.png"), fullPage: true });
  await on(".piece").last().click();
  await page.screenshot({ path: join(pictures, "dark-structure.png"), fullPage: true });

  // each file opens again as something that can be changed, whichever page is in front
  const [png, svg, docx, mol, work] = files;
  for (const [f, names] of [[png, 3], [svg, 3], [docx, 5], [mol, 1], [work, 6]]) {
    page = await open();
    await page.setInputFiles("#file", f);
    await page.waitForFunction(() => document.querySelector("#page-chemistry .piece svg"), null, { timeout: 8000 }).catch(() => null);
    const here = await list();
    check(`${f.name} opens again`, page.url().endsWith("#chemistry") && here.length === names, `${here.length}: ${here.join(" | ")}`);
    if (f === svg) check("with the text under a structure", (await on(".part input").nth(1).inputValue()) === "2, 85%");
    if (f !== work) await page.close();
  }

  // to the other page, with a figure on it
  await page.click("#pages a[href='#spectra']");
  await showExample(page);
  await page.waitForSelector("#figure svg");
  await page.click("#pages a[href='#chemistry']");
  await on('.piece[aria-label="Phenol"]').click();
  await press("Put it on the figure");
  await page.waitForSelector(".mol");
  check("a structure goes on the figure", page.url().endsWith("#spectra") && (await page.locator("#figure svg").innerHTML()).includes("Phenol"));
  const [saved] = await Promise.all([page.waitForEvent("download"), page.click("#work")]);
  const whole = readFileSync(await saved.path());
  page = await open();
  await page.setInputFiles("#file", { name: "both.quantaplot", mimeType: "", buffer: whole });
  await page.waitForSelector("#figure svg .drawing");
  await page.click("#pages a[href='#chemistry']");
  await on(".piece svg").first().waitFor();
  check("saved work holds both pages", (await list()).length === 6, (await list()).join(" | "));

  // the program for structures has to be fetched before there is anything to copy, and the pictures made
  page = await inSafari();
  await page.setInputFiles("#file", work);
  await on(".piece svg").first().waitFor();
  const inOne = [];
  for (const [piece, button] of [["Phenol", "Copy SMILES"], ["Phenol", "Copy for Word"], ["Phenol", "Copy as a picture"], ["", "Copy for Word"]]) {
    await (piece ? on(`.piece[aria-label="${piece}"]`) : on(".piece").first()).click();
    await press(button);
    await until(said);
    inOne.push([button, await said(), ...Object.keys((await page.evaluate(() => window.copied)) ?? {})].join(": "));
  }
  check("Safari can copy them too", inOne.every((q) => /: (text|image)\//.test(q)), inOne.join(" | "));
  check("an equation is said to be text there", inOne.at(-1).includes("Copied as text, because Safari"), inOne.at(-1));
}

/** Infrared spectra: their own axis, conversions, bands and text. */
async function infrared() {
  const page = await open();
  const picture = () => page.locator("#figure svg").innerHTML();
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  await showExample(page);
  await page.click('#tabs button:text-is("Infrared")');
  check("infrared has an axis of its own, in percent", (await picture()).includes("Transmittance (%)") && (await picture()).includes("Wavenumber (cm"));
  const left = async (v) => (await page.locator("#figure svg text", { hasText: new RegExp(`^${v}$`) }).first().boundingBox()).x;
  check("it runs from high to low", (await left(3000)) < (await left(1000)));
  await page.click('#tools button:text-is("Peaks")');
  check("only the tools for bands, formulas and series are offered", (await page.locator("#tools button").allInnerTexts()).join() === "Peaks,Fit bands,Fit a formula,Series,Map and 3D");
  const table = async () => (await page.locator("#answer tbody tr").allInnerTexts()).map((t) => t.trim().split(/\s+/));
  const rows = await table();
  check("the bands of the ligand are found", ["2922", "2853", "1708", "1464", "722"].every((v) => rows.some((r) => Math.abs(Number(r[0]) - Number(v)) <= 1)), rows.map((r) => r[0]).join(", "));
  check("a band on the flank of another is named as left out", (await page.locator("#answer").innerText()).includes("One less clear band is left out: 1249 cm"));
  const line = async () => (await page.locator("#infrared-text").innerText()).replace(/\s+/g, " ");
  check("the bands are written as for a paper", /^IR \(\[ATR, KBr or film\]\) 3006 \(w\), 2922 \(s\), 2853 \(s\), .* cm\S*\.$/.test(await line()), await line());
  await page.click("#copy-infrared");
  check("the line can be copied for Word", await until(async () => (await page.locator("#answer").innerText()).includes("Copied. Paste it into Word.")));
  await page.check("[data-band=all]");
  {
    const drawn = await picture();
    check("they are named on the figure", rows.every((r) => drawn.includes(`>${r[0]}</text>`)));
  }
  await page.screenshot({ path: join(pictures, "infrared.png"), fullPage: true });
  await page.click('#tools button:text-is("Series")');
  const asked = () => page.locator("#measure label").allInnerTexts();
  check("the boxes of Series write cm\u207b\u00b9 as the rest of the page does", await until(async () => (await asked()).some((t) => t.startsWith("At (cm\u207b\u00b9)"))), (await asked()).join(", "));
  await page.click('#tools button:text-is("Peaks")');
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
  await page.setViewportSize(WIDE);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.screenshot({ path: join(pictures, "dark-infrared.png"), fullPage: true });
}

async function plotting() {
  const page = await open();
  await page.screenshot({ path: join(pictures, "empty.png") });

  await showExample(page);
  check("the example draws two traces", (await page.locator("#figure svg g[clip-path] path").count()) === 2);
  check("mixed units are normalised, with the first band of the dots as high as their emission", (await page.inputValue("#norm")) === "band" && (await page.getAttribute("#y1", "placeholder")) === "1.5", await page.getAttribute("#y1", "placeholder"));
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
  // a line above the first band gives no gap, neither beside the plot nor in it
  for (const [end, v] of [["to", "2.41"], ["from", "2.36"]]) {
    await page.fill(`#measure input[aria-label="Fit ${end}, in eV"]`, v);
    await page.keyboard.press("Tab");
  }
  check("no gap is named where there is none", /Band gap \u2014/.test(await answer()) && !(await page.locator("#figure svg").innerHTML()).includes("E<tspan"), await answer());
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
    const chosen = async () => (await page.locator("#models tr:has(input:checked)").innerText()).replace(/\s+/g, " ");
    check("smooth spreads of rates are fitted beside them", (await page.locator("#models tbody tr").count()) === 6);
    await page.locator('#models input[aria-label="Use a log-normal spread of rates"]').check();
    check("two lifetimes aren't taken for a smooth spread", /Log-normal spread Worse than two .*\u03c3 = 0\.\d+/.test(await chosen()), await chosen());
    check("the spread is measured, and said to fit less well", /Middle lifetime .* Spread of ln k 0\.\d+/.test(await answer()) && (await page.locator("#answer").innerText()).includes("Two exponentials fit these counts clearly better"), await answer());
    check("its curve is drawn", (await page.locator("#figure svg").innerHTML()).includes("Fit, log-normal spread"));
    await page.screenshot({ path: join(pictures, "lifetime-spread.png"), fullPage: true });
    await page.locator("#models input").nth(1).check();
    check("and two lifetimes come back", (await chosen()).includes("Enough"), await chosen());
    await page.evaluate(() => scrollTo(0, 0));
  }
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
  check("beside a fit the response is as grey as on the figure", (await page.locator("#figure svg").innerHTML()).includes('stroke="#7a8494"'));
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
  check("g can be kept as a trace", (await page.locator("#list .name").evaluateAll((l) => l.map((i) => i.value))).some((v) => v.endsWith("(g)")));
  await tool("g-factor");

  await page.click("#clear");
  const bell = (nm, at, wide) => Math.exp(-(((nm - at) / wide) ** 2));
  const scan = Array.from({ length: 201 }, (_, i) => 400 - i).map((nm) => [nm, Math.max(-200, -320 * bell(nm, 226, 9)) + 0.1 * Math.sin(2 * nm), 310 + 675 * bell(nm, 200, 40), 0.1].join("\t"));
  await page.setInputFiles("#file", { name: "peptide.txt", mimeType: "text/plain", buffer: Buffer.from(["TITLE\tpeptide", "ORIGIN\tJASCO", "XUNITS\tNANOMETERS", "YUNITS\tCD[mdeg]", "Y2UNITS\tHT[V]", "Y3UNITS\tABSORBANCE", "NPOINTS\t201", "XYDATA", ...scan].join("\n")) });
  await page.waitForSelector("#list li");
  await tool("Peaks");
  const doubts = (await page.locator("#answer .warn").allInnerTexts()).join(" ");
  check("a CD trough where little light arrived is doubted", /At 226 nm the detector voltage was 7\d\d V.*this trough may not be real/.test(doubts) && doubts.includes("The bottom is flat"), doubts);

  await page.click("#clear");
  const infrared = Array.from({ length: 1401 }, (_, i) => 1800 - i).map((nm) => [nm, nm >= 1700 && nm <= 1770 ? 0.2 + 1.5 * Math.sin(nm * nm) : 0.35 * bell(nm, 954, 70) + 0.5 * bell(nm, 400, 250) + (nm < 860 ? 0.08 : 0)].join(","));
  await page.setInputFiles("#file", { name: "sulfide.csv", mimeType: "text/csv", buffer: Buffer.from(["Wavelength (nm),Abs", ...infrared].join("\n")) });
  await page.waitForSelector("#list li");
  if ((await page.locator('#tools button[aria-pressed="true"]').allInnerTexts()).join() !== "Peaks") await tool("Peaks");
  const [top, gaps] = [await answer(), (await page.locator("#answer .warn").allInnerTexts()).join(" ")];
  check("in the near infrared only the dark patch is left out, and a jump of the detector is no peak", /95[34]\.\d nm/.test(top) && /Readings from 1\d{3} to 17\d\d nm are left out/.test(gaps) && /jumps by 0\.08 at 860 nm/.test(gaps), `${top} ${gaps}`);

  // a file name must never become markup
  await page.click("#clear");
  await page.setInputFiles("#file", { name: `<img src=x onerror=alert(1)>&"'.csv`, mimeType: "text/csv", buffer: Buffer.from("Wavelength (nm),Abs\n400,0.1\n410,0.2\n420,0.15\n430,0.1\n") });
  await page.waitForSelector("#list li");
  check("file names are escaped", (await page.locator("#figure img, #list img").count()) === 0);
  await page.setInputFiles("#file", { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("no numbers here\n") });
  await page.waitForSelector("#problems .warn");
  check("an unreadable file is explained", true, await page.locator("#problems .warn span").innerText());
  await page.click("#clear");
  const film = ["Wavenumber (cm-1),Transmittance (%)", "4000,98", "3000,90", "2000,95", "1000,40"].join("\n");
  const dots = ["Wavelength (nm),Abs", "400,0.1", "410,0.2", "420,0.15", "430,0.1"].join("\n");
  await page.setInputFiles("#file", Object.entries({ "one.csv": dots, "film.csv": film, "two.csv": dots }).map(([name, text]) => ({ name, mimeType: "text/csv", buffer: Buffer.from(text) })));
  await until(async () => (await page.locator("#problems .small").count()) === 0 && (await page.locator("#problems p").count()) > 0);
  const told = await page.locator("#problems").innerText();
  check("files that go to several tabs are told", told.includes("2 traces are under Spectra and 1 is under Infrared."), told);
  await page.click("#clear");
  const three = Array.from({ length: 121 }, (_, i) => 440 + 2 * i).map((nm) => [nm, bell(nm, 570, 20), bell(nm, 500, 20), bell(nm, 530, 15)].map((v) => v.toFixed(4)).join(","));
  await page.setInputFiles("#file", { name: "pairs.csv", mimeType: "text/csv", buffer: Buffer.from(["Wavelength (nm),Dots B abs,Dots A abs,Dots A em", ...three].join("\n")) });
  await page.waitForSelector("#list li");
  await tool("Stokes shift");
  // a trace and its band, twice
  const pair = () => page.$$eval("#measure .fields select", (all) => [all[0], all[2]].map((s) => s.selectedOptions[0].textContent).join(" and "));
  const pairs = [await pair()];
  await page.locator("#list .name").nth(1).fill("CdSe in toluene");
  await page.keyboard.press("Enter");
  await until(async () => !(await pair()).includes("Dots A abs"));
  pairs.push(await pair());
  check("a Stokes shift is taken between the spectra of one sample, also when one gets another name", pairs.join() === "pairs (Dots A abs) and pairs (Dots A em),CdSe in toluene and pairs (Dots A em)", pairs.join(", then "));

  await page.click("#clear");
  const decays = Array.from({ length: 900 }, (_, i) => [i / 10, ...[8, 16].map((tau) => (i < 60 ? 3 : Math.round(9000 * Math.exp((60 - i) / 10 / tau)) + 3))].join(","));
  await page.setInputFiles("#file", { name: "series.csv", mimeType: "text/csv", buffer: Buffer.from(["Time (ns),first,second", ...decays].join("\n")) });
  await page.waitForSelector("#list li");
  await tool("Lifetime");
  await page.click("#fit-all");
  const table = (await page.locator("#all-decays tbody").innerText()).replace(/\s+/g, " ");
  check("a series of decays is fitted together, with errors", /first (8\.0\d*|7\.99\d*) \u00b1 0\.0\d+ .*second (16\.0\d*|15\.9\d*) \u00b1 0\.0\d+ /.test(table), table);
  await page.screenshot({ path: join(pictures, "series.png"), fullPage: true });
  {
    // a yield belongs to the decay it was typed for
    const phi = page.locator('#measure input[aria-label^="Quantum yield"]');
    const choose = (label) => page.selectOption('#measure select[aria-label="Decay to fit"]', { label });
    const now = async () => `${await phi.inputValue()} ${/Radiative rate \S+/.exec(await answer())?.[0] ?? "no rate"}`;
    await phi.fill("40");
    const seen = [await now()];
    for (const name of ["second", "first"]) {
      await choose(name);
      seen.push(await now());
    }
    check("the quantum yield of one decay isn't used for the next", seen.join() === "40 Radiative rate 5.00,\u2009no rate,40 Radiative rate 5.00".replace("\u2009", " "), seen.join("; "));
    const [saved] = await Promise.all([page.waitForEvent("download"), page.click("#work")]);
    const work = readFileSync(await saved.path(), "utf8");
    const [typed] = /"phi": ?\{[^}]*"40"\s*\}/.exec(work) ?? [""];
    const [other, got] = [await open(), []];
    // as it was up to 0.34.0, one yield for all; and with a number where there should be text
    for (const phi of ['"phi": "40"', typed.replace('"40"', "40")]) {
      await other.setInputFiles("#file", { name: "old.quantaplot", mimeType: "", buffer: Buffer.from(work.replace(typed, phi)) });
      await other.waitForSelector("#answer .results");
      got.push(/Radiative rate\s+\S+/.exec(await other.locator("#answer .results").innerText())?.[0].replace(/\s+/g, " ") ?? "no rate");
    }
    check("saved work keeps a yield that was typed, and survives one that isn't text", typed !== "" && got.join() === "Radiative rate 5.00,no rate", `${typed} ${got.join("; ")}`);
    await other.close();
  }
  await page.locator('#models input[aria-label="Use a stretched exponential"]').check();
  const smooth = (await page.locator("#all-decays").innerText()).replace(/\s+/g, " ");
  check("or all with a smooth spread, and the rates of the one with a yield", /\u03b2 .*first (8\.0\d*|7\.9\d*) \u00b1 0\.0\d+ (1|1\.0\d*|0\.9\d+) .* 40 (50\.\d|49\.\d) (75\.\d|74\.\d) second (16\.0\d*|15\.9\d*) .*\u2014 \u2014 \u2014/.test(smooth), smooth);
  await page.setViewportSize({ width: 390, height: 844 });
  check("the tables fit on a phone", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: join(pictures, "phone-lifetime.png"), fullPage: true });
  await page.setViewportSize(WIDE);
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
  await page.setViewportSize(WIDE);
  await page.screenshot({ path: join(pictures, "dark.png") });
}

/** What sets the scale of the axes, and how their numbers, their titles and the key are written. */
async function axes() {
  let page = await open();
  const nm = Array.from({ length: 601 }, (_, i) => 200 + i);
  const give = (name, columns) => page.setInputFiles("#file", { name, mimeType: "text/csv", buffer: csvOf(columns) });
  const top = () => page.getAttribute("#y1", "placeholder").then(Number);
  const note = () => page.locator("#note").innerText();

  // toluene lets no light through below 284 nm, and the instrument writes 10 there
  const dots = (v) => 0.4 * bell(v, 530, 30) + 0.7 * Math.exp((284 - v) / 90);
  const steep = (v) => 0.4 * bell(v, 530, 30) + 1.4 * Math.exp((284 - v) / 90);
  await give("dots.csv", { "Wavelength (nm)": nm, Absorbance: nm.map((v) => (v < 284 ? 10 : dots(v))) });
  await page.waitForFunction(() => held() === 1);
  check("readings without light don't set the scale", (await top()) < 0.8 && (await note()).includes("Absorbances below 287 nm jump or are impossible"), `${await top()}; ${await note()}`);
  await page.screenshot({ path: join(pictures, "no-light.png") });
  await page.click("#note button");
  check("but they can be shown", (await top()) > 10 && !(await page.locator("#note").isVisible()), String(await top()));
  const box = await page.locator("#paper").boundingBox();
  await page.mouse.dblclick(box.x + box.width * 0.6, box.y + box.height * 0.4);
  check("and a double-click brings the spectrum back", (await top()) < 0.8, String(await top()));
  page = await open();
  await give("dots.csv", { "Wavelength (nm)": nm, Absorbance: nm.map((v) => (v < 284 ? 10 : steep(v))) });
  await give("light.csv", { "Wavelength (nm)": nm, "PL intensity": nm.map((v) => 5000 * bell(v, 545, 28)) });
  await page.waitForFunction(() => held() === 2);
  // beside emission, absorption is 1 at its first band, and what rises above it runs out of the figure
  await page.click("#to-word");
  await page.waitForSelector("#writeup .text p");
  const caption = () => page.locator('#writeup [aria-label="Caption"]').innerText();
  check("absorption beside emission goes by its first band", (await page.inputValue("#norm")) === "band" && (await top()) === 1.5 && (await note()).includes("Each absorption spectrum is 1 at its first band") && (await note()).includes("Stronger absorption beyond the first band runs out"), `${await top()}; ${await note()}`);
  await page.locator("#note-kinds button", { hasText: "Arrow" }).click();
  // the handles of an arrow above the paper would all be on its upper edge
  const grips = await page.locator(".grip").evaluateAll((l) => l.map((e) => Math.round(e.getBoundingClientRect().top - document.querySelector("#paper").getBoundingClientRect().top)));
  check("a new arrow points to a place on the figure, and not to where a curve has left it", grips.length === 3 && new Set(grips).size === 3, grips.join());
  await page.click("#undo");
  await page.click('#tools button:text-is("Peaks")');
  await byLabel(page, "Trace to measure").selectOption({ index: 0 });
  const place = await page.locator("#answer tbody tr", { has: page.locator("input:checked") }).locator("td").nth(1).innerText();
  check("and the caption gives the place that Peaks finds", (await caption()).includes(`normalised to the first absorption band (${place} nm)`), `${place}; ${await caption()}`);
  await page.screenshot({ path: join(pictures, "first-bands.png") });
  await page.locator("#note button", { hasText: "Show all of it" }).click();
  check("the rest of it can be shown, without the readings of 10", (await top()) > 1.5 && (await top()) < 9 && !(await note()).includes("runs out"), `${await top()}; ${await note()}`);
  await page.selectOption("#norm", "max");
  check("nor do they count when spectra are normalised to the highest point", (await top()) < 1.4 && (await note()).includes("Show all readings"), `${await top()}; ${await note()}`);
  check("and the caption says so", (await caption()).includes("not counting absorbances below 287 nm"), await caption());

  // the name of a band stands over it on the axis of its curve, whatever the numbers on the other one
  await page.click("#two-axes");
  for (const i of [0, 1]) {
    await byLabel(page, "Trace to measure").selectOption({ index: i });
    await byLabel(page, /^Name (the band at )?5\d\d(\.\d)? nm on the figure$/).first().check();
  }
  const over = () => page.evaluate(() => [...document.querySelectorAll("#figure svg text")].filter((q) => /^5\d\d nm$/.test(q.textContent)).map((q) => Number(q.getAttribute("y"))));
  const high = await over();
  check("the names of bands stand over their curves on both axes", high.length === 2 && high[1] > 0 && high[1] < high[0] && (await top()) < 1.6, `${high}; ${await top()}`);
  await page.screenshot({ path: join(pictures, "names-on-two-axes.png") });
  await page.click("#two-axes");

  const low = () => page.getAttribute("#y0", "placeholder").then(Number);
  await page.evaluate(() => document.querySelectorAll("#settings details").forEach((d) => (d.open = true)));
  await page.selectOption("#marks", "points");
  check("a spectrum begins at zero, also as points", (await low()) <= 0, String(await low()));

  // in a map, 10 at one end would take all of the colours
  page = await open();
  await page.setInputFiles("#file", [0, 2, 4, 6].map((t) => ({ name: `dots ${t} min.csv`, mimeType: "text/csv", buffer: csvOf({ "Wavelength (nm)": nm, Absorbance: nm.map((v) => (v < 284 ? 10 : dots(v) * Math.exp(-t / 9))) }) })));
  await page.waitForFunction(() => held() === 4);
  await page.getByRole("button", { name: "Map and 3D" }).click();
  await page.locator("#answer", { hasText: "Highest point" }).waitFor();
  const colours = (await page.locator("#figure svg text").allTextContents()).join("|");
  check("a map leaves readings without light out and says so", colours.includes("|0.6|") && !colours.includes("|10|") && (await page.locator("#answer").innerText()).includes("Absorbances below 287 nm, where almost no light was transmitted, are excluded."), `${colours}; ${await page.locator("#answer").innerText()}`);
  await page.screenshot({ path: join(pictures, "no-light-map.png") });

  page = await open();
  await give("growth.csv", { "Growth time (h)": [1, 2, 4, 6, 9], "Band edge (eV)": [2.71, 2.48, 2.34, 2.15, 2.04] });
  await page.waitForFunction(() => held() === 1);
  check("points far from zero get an axis that fits them", (await low()) > 1.9 && (await low()) < 2.04, String(await low()));
  await page.screenshot({ path: join(pictures, "far-from-zero.png") });

  const words = async () => (await page.locator("#figure svg text").allTextContents()).join("|");
  const titled = async (name, columns) => {
    page = await open();
    await give(name, columns);
    await page.waitForFunction(() => held() > 0);
    return words();
  };
  const hours = [0, 1, 2, 4, 8];
  check("columns with one unit share a title", (await titled("run.csv", { "Time (h)": hours, "Conversion (%)": [0, 21, 38, 60, 82], "Selectivity (%)": [99, 98, 97, 95, 92] })).includes("Conversion, selectivity (%)"), await words());
  const mixed = await titled("more.csv", { "Time (h)": hours, "Band edge (eV)": [2.7, 2.5, 2.4, 2.3, 2.2], "Conversion (%)": [0, 21, 38, 60, 82] });
  check("columns with different units aren't called an intensity", mixed.includes("Value (mixed units)") && (await note()).includes("in different units"), `${mixed}; ${await note()}`);
  // two tables of one dye, in mM and in uM, would look like two lines
  page = await open();
  const amounts = [1, 2, 3, 5];
  await page.setInputFiles("#file", [["mM", 1], ["uM", 1000]].map(([unit, by]) => ({ name: `dye in ${unit}.csv`, mimeType: "text/csv", buffer: csvOf({ [`Concentration (${unit})`]: amounts.map((v) => v * by), Absorbance: amounts.map((v) => 0.2 * v) }) })));
  await page.waitForFunction(() => held() === 2);
  check("tables in two units aren't compared along one axis without a word", (await words()).includes("Concentration (mixed units)") && (await note()).includes("Along the horizontal axis, these traces are in different units (mM, \u03bcM)"), `${await words()}; ${await note()}`);
  const hot = await titled("hot.csv", { "Wavelength (nm)": nm, "PL intensity": nm.map((v) => 2e6 * bell(v, 520, 40)) });
  check("long numbers share one power of ten in the title", hot.includes("|0.5|") && /PL intensity \(10\S*6\S* a\.u\.\)/.test(hot), hot);
  await page.evaluate(() => document.querySelectorAll("#settings details").forEach((d) => (d.open = true)));
  await page.fill("#ylabel", "Counts");
  await page.locator("#ylabel").blur();
  check("a title that was typed stays as it is", (await words()).endsWith("Counts") && /0\.5\u00d710\S*6/.test(await words()), await words());
  const doses = [0, 0.01, 0.1, 1, 10, 100, 1000];
  await titled("dose.csv", { "Dose (mg)": doses, "Alive (%)": doses.map((d) => 100 / (1 + d / 3)) });
  await page.locator("#xlog").check();
  const dose = await words();
  check("a table can have a logarithmic horizontal axis, and what isn't on it is counted", dose.startsWith("0.01|0.1|1|10|100|1000|") && (await note()).includes("One reading at zero or below"), `${dose}; ${await note()}`);
  await page.screenshot({ path: join(pictures, "doses.png") });
  await titled("plates.csv", { "Time (h)": [0, 1, 2, 3], "Colonies": [900, 40, 3, 0] });
  await page.locator("#log").check();
  check("a reading of zero that a logarithmic vertical axis can't show is counted", (await note()).includes("One reading at zero or below"), await note());
  await titled("volts.csv", { "Potential (V)": [-1, 0, 1, 2], "Current (mA)": [-3, 0, 2, 9] });
  check("but not one with values below zero", !(await page.locator("#xlog").isVisible()));
  const one = await titled("one.csv", { "Wavelength (nm)": nm, "CdSe 5 min": nm.map(dots) });
  check("the name of a sample is no title of an axis", !one.includes("CdSe") && one.includes("Intensity (a.u.)"), one);

  const buffer = "CdTe dots with mercaptopropionic acid";
  const long = await titled("ph.csv", { "Wavelength (nm)": nm, [`${buffer} pH 7.4 absorbance`]: nm.map(dots), [`${buffer} pH 10.0 absorbance`]: nm.map((v) => dots(v - 12)) });
  check("long names keep their numbers in the key", /pH 7\.4/.test(long) && /pH 10\.0/.test(long) && !long.includes("\u2026"), long);
  await page.screenshot({ path: join(pictures, "long-names.png") });
  const files = await titled("films.csv", { "Wavelength (nm)": nm, ...Object.fromEntries([100, 150, 200, 250, 300].map((t, i) => [`${buffer} in a film of polymer on glass that was washed twice with ethanol_annealed ${t} C`, nm.map((v) => dots(v - 12 * i))])) });
  check("what all names begin with is left out before any is cut, and the page says so", files.includes("annealed 100 C") && !files.includes("polymer") && (await note()).includes("All names begin with"), `${files}; ${await note()}`);
  await page.check("#stack");
  check("a unit and the word offset share their brackets", (await words()).includes("Intensity (a.u., offset)"), await words());
  await page.uncheck("#stack");
  const forty = await titled("forty.csv", { "Wavelength (nm)": nm, ...Object.fromEntries(nm.slice(0, 40).map((_, i) => [`${i + 1} min`, nm.map((v) => bell(v, 400 + 8 * i, 30))])) });
  check("names without a place in the key are counted", /There was no space for \d+ of the 40 names/.test(await note()) && forty.includes("30 min"), await note());

  // with the band in the middle and the key over the free place, an inset of the usual size would stand on the band
  await titled("both.csv", { "Wavelength (nm)": nm, "Absorption of the dots": nm.map((v) => Math.exp((200 - v) / 90)), "Emission of the dots": nm.map((v) => bell(v, 520, 26)) });
  await page.click("#add-inset");
  await page.locator("#panels .segments button", { hasText: "Whole figure" }).click();
  const hint = () => page.locator("#hint").innerText();
  const share = () => page.evaluate(() => document.querySelector(".grip.inset").offsetWidth / document.querySelector("#paper").offsetWidth);
  check("a new inset is made as small as it has to be to hide nothing", (await share()) < 0.41 && (await share()) > 0.27 && !(await hint()).includes("covers"), `${await share()}; ${await hint()}`);
  await page.screenshot({ path: join(pictures, "new-inset.png") });
  await page.locator("#panel-list input[type=range]").fill("75");
  check("one that covers something says so", (await share()) > 0.7 && (await hint()).includes("The inset covers something in the plot around it."), `${await share()}; ${await hint()}`);

  // the size on paper, which journals limit
  const paper = () => page.locator("#dimensions").innerText();
  const single = await paper();
  await page.click("#add-panel");
  await page.locator("#panels .segments button", { hasText: "Whole figure" }).click();
  await page.selectOption("#columns", "1");
  const tall = await paper();
  check("the page says how high the figure is, and when that is too much", single === "The whole figure is 8.3 \u00d7 6.3 cm." && /^The whole figure is 17\.1 \u00d7 26\.\d cm\. Most journals print no more than 23 cm/.test(tall) && (await page.locator("#dimensions.warn").count()) === 1, `${single}; ${tall}`);
  await page.selectOption("#columns", "2");
  check("and takes that back", /^The whole figure is 17\.1 \u00d7 6\.\d cm\.$/.test(await paper()) && (await page.locator("#dimensions.warn").count()) === 0, await paper());
  await page.selectOption("#columns", "4");
  await page.selectOption("#size", "8.3");
  check("and says when its panels are too low to be read", /Its panels are too low for letters of \d+ pt\. Choose fewer columns, a wider figure or smaller letters\.$/.test(await paper()), await paper());
}

/** A control by the name that it has itself, also where the words beside it come first in what it is called (see `field` in ui/dom.ts). */
const byLabel = (where, name, { exact = false } = {}) => (name instanceof RegExp ? where.getByLabel(name) : where.getByLabel(name, { exact }).or(where.locator(`[aria-label${exact ? "" : "*"}=${JSON.stringify(name)}${exact ? "" : " i"}]`)));
const press = (page) => (name) => page.click(`#tools button:text-is("${name}")`);
const csvOf = (columns) => Buffer.from([Object.keys(columns).join(","), ...Object.values(columns)[0].map((_, i) => Object.values(columns).map((c) => c[i]).join(","))].join("\n"));
const bell = (x, at, width) => Math.exp(-4 * Math.LN2 * ((x - at) / width) ** 2);
const download = async (page, id) => {
  const [d] = await Promise.all([page.waitForEvent("download"), page.click(id)]);
  return readFileSync(await d.path());
};

/** Blanks, dilutions, averages and overlapping bands. */
async function preparing() {
  const page = await open();
  const tool = press(page);
  const settled = () => page.evaluate(() => new Promise((r) => setTimeout(r, 100)));
  const nm = Array.from({ length: 201 }, (_, i) => 400 + 2 * i);
  const solvent = nm.map((x) => 0.3 * Math.exp((400 - x) / 60) + 0.02);
  const random = noise(520);
  const dye = (x) => 0.6 * bell(1239.84198 / x, 2.38, 0.18) + 0.25 * bell(1239.84198 / x, 2.14, 0.16);
  const file = csvOf({ "Wavelength (nm)": nm, "Abs run 1": nm.map((x, i) => dye(x) + solvent[i] + 0.002 * random()), "Abs run 2": nm.map((x, i) => dye(x) + solvent[i] + 0.002 * random()), "Abs run 3": nm.map((x, i) => dye(x) + solvent[i] + 0.002 * random()), "Abs solvent": solvent });
  await page.setInputFiles("#file", { name: "runs.csv", mimeType: "text/csv", buffer: file });
  await page.waitForSelector("#figure svg");
  const recorded = await page.locator("#figure svg").innerHTML();
  const at = async (x) => {
    // the values the figure is drawn from
    const rows = (await download(page, "#csv")).toString().split("\r\n").map((l) => l.split(","));
    return rows.find((r) => r[0] === String(x))?.slice(1).filter((_, i) => i % 2 === 0).map(Number) ?? [];
  };

  await page.click("#prepare summary");
  const box = (name) => page.locator(`#prepare [aria-label="${name}"]`);
  const type = async (name, value) => {
    await box(name).fill(String(value));
    await box(name).press("Tab");
    await page.waitForTimeout(150);
  };
  await box("Subtract a blank").selectOption({ label: "runs (Abs solvent)" });
  const left = await page.locator("#list input[type=checkbox]").evaluateAll((l) => l.map((c) => c.checked).join());
  check("a blank is taken off every plotted trace and leaves the figure", left === "true,true,true,false" && Math.abs((await at(520))[0] - dye(520)) < 0.005, `${left}; ${(await at(520))[0]} at 520 nm, made with ${dye(520).toFixed(4)}`);
  await type("Multiply by, for a dilution", 10);
  check("a dilution is allowed for", Math.abs((await at(520))[0] - 10 * dye(520)) < 0.05, String((await at(520))[0]));
  await type("Set to zero, from", 750);
  await type("Set to zero, to", 800);
  await box("Smoothing (Savitzky\u2013Golay)").selectOption("9");
  await type("Keep only, to", 700);
  check("each trace says what was done to it", /^Blank runs .*zero.*10.*smoothed.*700/s.test(await page.locator("#list .done").first().innerText()), await page.locator("#list .done").first().innerText());
  await page.screenshot({ path: join(pictures, "prepare.png"), fullPage: true });
  await page.click("#average");
  const [mean] = await at(520);
  check("repeats are averaged with everything that was done to them", Math.abs(mean - 10 * dye(520)) < 0.1 && (await page.locator("#list li").count()) === 5, String(mean));
  await page.click("#to-word");
  await page.waitForSelector("#writeup .text p");
  const methods = await page.locator('#writeup [aria-label="Methods"]').innerText();
  check("the methods say how the readings were prepared", ["Abs solvent", "multiplied by 10", "Savitzky", "mean of", "750"].every((w) => methods.toLowerCase().includes(w.toLowerCase())), methods.slice(0, 400));
  for (const i of [4, 0, 1, 2, 3]) await page.locator("#list input[type=checkbox]").nth(i).click();
  await page.locator("#prepare select").first().selectOption({ index: 0 });
  await page.click("#put-back");
  await settled();
  check("the recorded readings can be put back", (await page.locator("#figure svg").innerHTML()) === recorded);

  // the same runs, fitted
  for (const i of [1, 2, 3]) await page.locator("#list input[type=checkbox]").nth(i).click();
  await box("Subtract a blank").selectOption({ label: "runs (Abs solvent)" });
  await tool("Fit bands");
  await page.waitForSelector("#band-models");
  const chosen = () => page.locator("#band-models tr:has(input:checked)").innerText();
  const words = async () => (await page.locator("#answer").innerText()).replace(/\s+/g, " ");
  check("two overlapping bands are found", /^\s*2\s+2\.14, 2\.38\s.*Like noise/.test(await chosen()), await chosen());
  const picture = () => page.locator("#figure svg").innerHTML();
  const two = await picture();
  check("the bands, their sum and the residuals are drawn", two.includes(">2.38<") && /stroke-dasharray/.test(two) && two.includes(">0</text>"), [...two.matchAll(/>([^<>]+)<\/text>/g)].map((m) => m[1]).join(" "));
  await page.screenshot({ path: join(pictures, "bands.png"), fullPage: true });
  await page.locator("#band-models input").first().check();
  await settled();
  check("fewer bands leave waves, and the page says so", /Run in waves/.test(await chosen()) && (await words()).includes("run in waves") && (await picture()) !== two);
  await page.locator("#band-models input").nth(1).check();
  check("and back to two is the same as before", (await picture()) === two);
  check("the fit goes into the text without asking", (await page.locator("#keep-measurement").count()) === 0 && (await page.locator('#writeup [aria-label="Methods"]').innerText()).includes("Gaussian"));
  await page.fill('#measure [aria-label="Positions to start from"]', "2.38");
  await page.keyboard.press("Tab");
  await settled();
  check("typed positions are fitted as they stand", (await page.locator("#band-models").count()) === 0 && /2\.\d+ .*eV/.test(await words()), (await words()).slice(0, 160));
  check("the caption of one band doesn't speak of several", (await page.locator('#writeup [aria-label="Caption"]').innerText()).includes("The black line is the fit, and the number is the position of the band in eV."));
  await page.fill('#measure [aria-label="Positions to start from"]', "");
  await page.keyboard.press("Tab");
  await page.locator("#paper").scrollIntoViewIfNeeded();
  const plot = await page.locator("#paper").boundingBox();
  const from = await page.inputValue('#measure [aria-label="Fit from"]');
  await page.mouse.move(plot.x + plot.width * 0.35, plot.y + 100);
  await page.mouse.down();
  await page.mouse.move(plot.x + plot.width * 0.7, plot.y + 120, { steps: 4 });
  await page.mouse.up();
  await settled();
  check("dragging sets the range to fit", (await page.inputValue('#measure [aria-label="Fit from"]')) !== from, await page.inputValue('#measure [aria-label="Fit from"]'));
  await page.click('#measure button:text-is("Suggest a range")');
  for (const i of [1, 2]) await page.locator("#list input[type=checkbox]").nth(i).click();
  await page.locator("#prepare select").first().selectOption({ index: 0 });
  await box("Subtract a blank").selectOption({ label: "runs (Abs solvent)" });
  await page.click("#fit-all");
  await page.waitForSelector("#all-bands");
  const rows = await page.locator("#all-bands tbody tr").allInnerTexts();
  check("a series is fitted in one go", rows.length === 3 && rows.every((r) => /2\.1[34]\d+ .*\(27%\) 2\.3[78]\d+ .*\(73%\)/.test(r.replace(/\s+/g, " "))), rows[0]?.replace(/\s+/g, " "));
  await page.setViewportSize({ width: 390, height: 844 });
  check("preparing and fitting fit on a phone", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: join(pictures, "phone-bands.png"), fullPage: true });
  await page.setViewportSize(WIDE);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.screenshot({ path: join(pictures, "dark-bands.png"), fullPage: true });

  // the few readings of a table are drawn as points, and those can have error bars
  await page.click("#clear");
  const three = { Sample: ["A", "B", "C"], "Conc. (uM)": [1, 2, 4], "Abs run 1": [0.1, 0.4, 0.5], "Abs run 2": [0.2, 0.4, 0.7], "Abs run 3": [0.3, 0.4, 0.9] };
  await page.setInputFiles("#file", { name: "repeats.csv", mimeType: "", buffer: csvOf(three) });
  await page.waitForFunction(() => held() === 3);
  if (!(await page.locator("#average").isVisible())) await page.click("#prepare summary");
  await page.click("#average");
  const kept = (await download(page, "#csv")).toString().trim().split("\r\n").map((l) => l.replace(/^.*?,/, "")).join("; ");
  const bars = await page.locator('#writeup [aria-label="Caption"]').innerText();
  check("the mean of points keeps how far the repeats lie apart, and their names", /^,,; Absorbance,Standard deviation,Name; 0\.2,0\.1,A; 0\.4,0,B; 0\.7,0\.2,C$/.test(kept) && bars.includes("Error bars show the standard deviation."), `${kept}; ${bars}`);

  // a repeat without a reading at one of the places
  await page.click("#clear");
  await page.setInputFiles("#file", { name: "gap.csv", mimeType: "", buffer: csvOf({ "Conc. (uM)": [1, 2, 4, 8], "Abs run 1": [0.1, 0.4, 0.5, 1], "Abs run 2": [0.2, "", 0.7, 1.1], "Abs run 3": [0.3, 0.4, 0.9, 1.2] }) });
  await page.waitForFunction(() => held() === 3);
  if (!(await page.locator("#average").isVisible())) await page.click("#prepare summary");
  await page.click("#average");
  const said = (await page.locator("#list .warn").allInnerTexts()).join(" ");
  check("and says when one of them has no reading at one of the places", said.includes("don\u2019t all have readings at the same places. The mean stands at those of gap (Abs run 1)."), said);
}

/** Figures with several panels. */
async function panels() {
  let page = await open();
  const bar = (n) => page.locator("#panels .segments button").nth(n).click(); // 0 is the whole figure
  const letters = () => page.locator("#panels .segments button").allInnerTexts();
  const settled = () => page.evaluate(() => new Promise((r) => setTimeout(r, 150)));
  const picture = () => page.locator("#figure").innerHTML();
  await showExample(page);
  // the micrographs, X-rays and NMR spectra have checks of their own
  await only(page, "Spectra", "Decays", "Infrared");
  await press(page)("Peaks");
  await page.locator("#answer input[type=checkbox]").first().check();
  await settled();
  const first = await picture();
  await page.click("#add-panel");
  check("a new panel starts with what isn't plotted yet", (await letters()).join() === "Whole figure,a,b" && (await picture()).includes("Time (ns)"), (await letters()).join());
  await press(page)("Lifetime");
  await page.click("#add-panel");
  check("and the next with what is still left", (await picture()).includes("Transmittance"));
  await page.locator("#stack").check();
  await bar(1);
  check("each panel keeps its own settings", !(await page.locator("#stack").isChecked()) && (await page.locator("#tools button[aria-pressed=true]").innerText()) === "Peaks" && (await picture()).includes("Wavelength (nm)"));
  await page.click("#add-panel");
  check("with nothing left it starts empty", (await page.locator("#list input[type=checkbox]:checked").count()) === 0 && (await letters()).length === 5);
  const before = await page.locator("#tabs button[aria-pressed=true]").innerText();
  await page.click('#tabs button:text-is("Decays")');
  await settled();
  check("and another kind of traces shows up when it is chosen", (await page.locator("#list input[type=checkbox]:checked").count()) === 1 && (await picture()).includes("Time (ns)"));
  await page.locator("#list input[type=checkbox]:checked").click();
  await page.click(`#tabs button:text-is("${before}")`);
  await page.locator("#list input[type=checkbox]:checked").first().waitFor();
  for (let n = await page.locator("#list input[type=checkbox]:checked").count(); n; n--) await page.locator("#list input[type=checkbox]:checked").first().click();
  await page.locator("#list input[type=checkbox]").first().check();
  await press(page)("Fit bands");
  await bar(0);
  const parts = () => page.evaluate(() => [...document.querySelectorAll("#figure svg text")].map((t) => t.textContent).filter((t) => /^[a-d]$/.test(t)).join(""));
  check("all panels are shown together with their letters", (await parts()) === "abcd" && (await page.locator("#panel-list li").count()) === 4, await parts());
  check("and nothing beside them unticks the traces of the last one", !(await page.locator("#untick").isVisible()));
  const whole = await picture();
  const ids = [...whole.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
  check("no two panels share a name for a clip or a gradient", new Set(ids).size === ids.length, `${ids.length} names`);
  await page.screenshot({ path: join(pictures, "panels.png"), fullPage: true });

  const size = async () => (await page.locator("#figure svg").getAttribute("viewBox")).split(" ").slice(2).map(Number);
  const square = await size();
  await page.locator("#panel-list input[type=checkbox]").first().check();
  check("a panel can take the full width", (await size())[1] > square[1] * 1.2, `${square} then ${await size()}`);
  await page.locator('[aria-label="Move panel a later"]').click();
  check("panels can be moved", (await page.locator("#panel-list .open").first().innerText()).includes("Decay") && (await page.evaluate(() => document.activeElement?.getAttribute("aria-label")))?.startsWith("Move panel b"), await page.evaluate(() => document.activeElement?.getAttribute("aria-label")));
  await page.locator('[aria-label="Move panel b earlier"]').click();
  await page.locator("#panel-list input[type=checkbox]").first().uncheck();
  check("and moved back, all is as it was", (await picture()) === whole);

  // files that are opened now belong to no panel in particular, so none that is finished may give way to them
  const decay = { name: "one more.csv", mimeType: "", buffer: Buffer.from(["Time (ns),Counts", ...Array.from({ length: 40 }, (_, i) => `${i},${Math.round(5000 * Math.exp(-i / 9))}`)].join("\n")) };
  const bars = { name: "yields.csv", mimeType: "", buffer: Buffer.from("Sample,Quantum yield (%),SD (%)\nA,40,2\nB,55,3\nC,61,2\n") };
  const had = await page.evaluate(() => held());
  await page.setInputFiles("#file", [decay, bars]);
  await page.waitForFunction((n) => held() === n + 2, had);
  await settled();
  const opened = async () => `${await page.locator("#panels .segments button[aria-pressed=true]").innerText()}: ${await page.locator("#tabs button[aria-pressed=true]").innerText()}, ${await page.locator("#list input[type=checkbox]:checked").count()} ticked`;
  check("from the whole figure, a file of another kind gets a panel of its own", (await opened()) === "e: Bar charts, 1 ticked", await opened());
  await page.locator("#list .remove").first().click();
  await bar(2);
  check("and one of a kind that is there joins its panel", (await opened()) === "b: Decays, 2 ticked", await opened());
  await page.locator("#list .remove").last().click();
  await bar(0);
  await page.locator('[aria-label="Remove panel e"]').click();
  await settled();
  check("the other panels stay as they were", (await picture()) === whole);

  await page.click("#to-word");
  await page.waitForSelector("#writeup .text p");
  const text = () => page.locator("#writeup .text").allInnerTexts();
  const written = await text();
  check("the caption goes through the panels", /\(a\).*\(b\).*\(c\).*\(d\)/s.test(written[0]) || /\ba\b.*\bb\b.*\bc\b.*\bd\b/s.test(written[0]), written[0]);
  const docx = await download(page, "#docx");
  check("the whole figure goes into the Word file", docx.subarray(0, 2).toString() === "PK" && docx.length > 40_000, `${docx.length} bytes`);
  const csv = (await download(page, "#csv")).toString();
  check("the CSV holds every panel", ["Wavelength", "Time", "Wavenumber"].every((w) => csv.split("\r\n").slice(0, 3).join().includes(w)), csv.split("\r\n")[0].slice(0, 160));
  await page.evaluate(() => (document.querySelector("#dpi").value = "300"));
  const image = await download(page, "#png");
  const wide = image.readUInt32BE(16) / 300 * 2.54;
  check("the picture is as wide as a page of a journal", Math.abs(wide - 17.1) < 0.02, `${wide.toFixed(2)} cm at 300 dpi`);

  // work with panels, saved and opened again
  const saved = await download(page, "#work");
  await page.close();
  page = await open();
  await page.setInputFiles("#file", { name: "panels.quantaplot", mimeType: "", buffer: saved });
  await page.waitForSelector("#panel-list li");
  await settled();
  check("a figure with panels opens again exactly as it was", (await picture()) === whole && JSON.stringify(await text()) === JSON.stringify(written));
  await bar(1);
  await settled();
  check("and so does each of its panels", (await letters()).length === 5 && (await page.locator("#tools button[aria-pressed=true]").innerText()) === "Peaks");
  await bar(0);

  await page.locator('[aria-label="Remove panel b"]').click();
  check("a panel can be removed", (await parts()) === "abc" && (await page.locator("#panel-list li").count()) === 3 && !(await picture()).includes("Time (ns)"));
  await page.click("#problems .undo");
  await settled();
  check("and brought back", (await picture()) === whole);
  await page.click("#clear");
  await page.click("#problems .undo");
  await page.waitForSelector("#panel-list li");
  await settled();
  check("so can everything", (await picture()) === whole);

  const spot = await page.locator("#paper").boundingBox();
  await page.mouse.click(spot.x + spot.width * 0.75, spot.y + spot.height * 0.25);
  check("clicking a panel opens it", (await page.locator("#panels button[aria-pressed=true]").innerText()) === "b" && (await picture()).includes("Time (ns)"));
  // a step is a change, and not a look at another panel
  const step = () => page.evaluate(() => new Promise((r) => setTimeout(r, 500)));
  const first1 = page.locator("#list .name").first();
  const named = await first1.inputValue();
  await first1.fill("Renamed");
  await step();
  for (const n of [1, 0, 3]) await bar(n);
  await step();
  await page.click("#undo");
  await step();
  check("one undo takes back the last change, in the panel where it was made", (await page.locator("#panels button[aria-pressed=true]").innerText()) === "b" && (await first1.inputValue()) === named, `${await page.locator("#panels button[aria-pressed=true]").innerText()}: ${await first1.inputValue()}`);
  await bar(1);
  await step();
  check("and a look at another panel leaves what can be done again", !(await page.locator("#redo").isDisabled()));
  // a trace that other panels use goes from all of them
  await bar(1);
  await page.locator("#list .remove").first().click();
  await bar(0);
  check("removing a trace takes it out of every panel", (await parts()) === "abcd" && !(await page.locator("#panel-list .open").allInnerTexts()).join().includes("Absorption"), (await page.locator("#panel-list .open").allInnerTexts()).join("; "));
  await page.selectOption("#letters", "(a)");
  await page.selectOption("#columns", "1");
  check("letters and columns can be changed", (await picture()).includes(">(a)<") && (await size())[1] > (await size())[0]);
  await page.setViewportSize({ width: 390, height: 844 });
  check("panels fit on a phone", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: join(pictures, "phone-panels.png"), fullPage: true });
  await page.setViewportSize(WIDE);
  await page.selectOption("#columns", "2");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.screenshot({ path: join(pictures, "dark-panels.png"), fullPage: true });
  await page.emulateMedia({ colorScheme: "light" });
  for (let n = 3; n; n--) await page.locator("#panel-list .remove").last().click();
  check("the last one left is an ordinary figure again", (await letters()).length === 0 && (await page.locator("#panel-list li").count()) === 0 && first.length > 0 && !/>\(a\)</.test(await picture()));

  // what a trace is said to be in one panel, it is in every panel that shows it
  await page.click("#clear");
  const x = Array.from({ length: 60 }, (_, i) => 10 + i);
  await page.setInputFiles("#file", { name: "odd.csv", mimeType: "", buffer: csvOf({ x, One: x.map((v) => bell(v, 30, 9)), Two: x.map((v) => bell(v, 50, 9)) }) });
  await page.waitForFunction(() => held() === 2);
  await page.locator("#list input[type=checkbox]").nth(1).uncheck();
  await page.click("#add-inset");
  await page.locator("#list input[type=checkbox]").nth(1).check();
  const inEach = async () => (await bar(0), await settled(), (await page.locator("#panel-list .open").allInnerTexts()).join("; "));
  // (one answer goes for both columns of the file, until it is for one of them only)
  const axes = async () => (await page.locator("#figure svg text").allTextContents()).filter((t) => t.startsWith("2\u03b8"));
  await page.locator('#list select[aria-label^="Horizontal unit of"]').first().selectOption("2theta");
  const both = `${await inEach()}, ${(await axes()).length}`;
  check("a panel goes along with its traces when they become another kind", both === "One; One, Two, 2", both);
  await page.click('#problems button:text-is("Only this one")');
  const now = `${await inEach()}, ${(await axes()).length}`;
  check("and with the one that does, when the other stays what it was", now === "One; One, 2", now);
  await bar(2);
  const how = page.locator('#list button:text-is("How it was read")');
  if (!(await how.count())) await page.locator('#list button:text-is("Look")').first().click();
  await how.first().click();
  await page.locator('#choose [aria-label="What column 2 holds"]').selectOption("");
  await page.click('#choose button:text-is("Read it like this")');
  await page.waitForFunction(() => held() === 1);
  const left = await inEach();
  check("and shows what is left of a file that was read another way", left === "odd; odd", left);

  // what was typed about the decays goes with them when they get a panel
  await page.click("#clear");
  const t = Array.from({ length: 120 }, (_, i) => i);
  const wave = Array.from({ length: 81 }, (_, i) => 400 + 5 * i);
  const file = (name, columns) => ({ name, mimeType: "", buffer: csvOf(columns) });
  await page.setInputFiles("#file", [file("dots.csv", { "Wavelength (nm)": wave, Absorbance: wave.map((v) => bell(v, 520, 30)) }), ...[20, 30].map((tau) => file(`decay ${tau}.csv`, { "Time (ns)": t, Counts: t.map((v) => Math.round(9000 * Math.exp(-v / tau))) }))]);
  await page.waitForFunction(() => held() === 3);
  await page.click('#tabs button:text-is("Decays")');
  await press(page)("Lifetime");
  await page.locator('[aria-label^="Quantum yield in percent"]').fill("62");
  await page.keyboard.press("Tab");
  await page.click("#to-many");
  await page.waitForSelector(".many-table");
  await page.click('#tabs button:text-is("Spectra")');
  await page.click("#add-panel");
  await settled();
  const table = await page.locator(".many-table").count();
  await bar(0);
  const plain = await picture();
  await bar(2);
  await press(page)("Lifetime");
  check("what was typed about traces goes with them into a panel of their own", table === 1 && (await page.locator('[aria-label^="Quantum yield in percent"]').inputValue()) === "62", `${table} tables`);
  await bar(0);
  const hint = (await page.locator("#hint").innerText()).replace(/\s+/g, " ");
  const drawn = await picture();
  await page.screenshot({ path: join(pictures, "open-tool.png") });
  await page.click('#hint button:text-is("Close it")');
  await settled();
  check("the whole figure says that an open tool draws a panel, and closes it", hint.includes("Panel b shows the plot of a tool that is open there, \u201cLifetime\u201d.") && drawn !== plain && (await page.locator("#hint button").count()) === 0 && (await picture()) === plain, hint);
  await page.close();
}

/** Micrographs: opening them, finding particles, measuring lattices, and what is saved. */
async function microscopy() {
  let page = await open();
  const settled = () => page.evaluate(() => new Promise((r) => setTimeout(r, 150)));
  const tool = (name) => page.click(`#analyse button:text-is("${name}")`);
  const answer = () => page.locator("#analyse").innerText();
  const figure = () => page.locator("#figure").innerHTML();
  const count = async () => Number(/n = (\d+)/.exec(await answer())?.[1]);
  const ready = (n) => page.waitForFunction((k) => document.querySelectorAll("#pictures li").length === k && !document.querySelector("#problems .small"), n);
  const give = (...files) => page.setInputFiles("#file", files.map(([name, bytes]) => ({ name, mimeType: "", buffer: Buffer.from(bytes) })));
  /** A place on the figure, in pixels of the picture. */
  const at = async (x, y, size) => {
    await page.evaluate(() => scrollTo(0, 0));
    const b = await page.locator("#paper").boundingBox();
    return [b.x + (x / size) * b.width, b.y + (y / size) * b.height];
  };
  const drag = async (from, to, size) => {
    await page.mouse.move(...(await at(...from, size)));
    await page.mouse.down();
    await page.mouse.move(...(await at((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, size)));
    await page.mouse.move(...(await at(...to, size)));
    await page.mouse.up();
  };

  // 64 balls of 6 to 7 nm at 0.25 nm per pixel
  const list = rows(8, 8, 60, (i) => 24 + (i % 5));
  const m = balls(480, 480, list);
  await give(["grid.dm3", dm(dmPicture(480, 480, [...m.data], 0.25, "nm", { Voltage: 200000, "Illumination Mode": "TEM" }))]);
  await ready(1);
  check("a DigitalMicrograph file opens with its scale", /TEM.*200 kV.*0\.25 nm per pixel/s.test(await page.locator("#pictures").innerText()), (await page.locator("#pictures").innerText()).replace(/\s+/g, " "));
  check("and is drawn with a scale bar", /class="scale"/.test(await figure()) && />\d+ nm</.test(await figure()));
  const under = [];
  for (const shape of ["auto", "0.55", "auto"]) {
    await page.selectOption("#ratio", shape);
    under.push(await page.locator("#hint").innerText());
  }
  check("a frame of another shape says what it cuts off", /cuts off 4\d% of it, at the top and bottom/.test(under[1]) && !/cuts off/.test(under[0] + under[2]), under[1]);
  const places = [];
  for (const corner of ["tl", "auto"]) {
    await page.selectOption('[aria-label="Corner of the scale bar"]', corner);
    places.push(/class="scale" x="([\d.]+)" y="([\d.]+)"/.exec(await figure()).slice(1).map(Number));
  }
  check("the scale bar goes to the corner that is chosen, or finds one itself", places[0].every((v) => v < 30) && places[1].every((v) => v > 100), places.join(" and "));
  await tool("Particles");
  await page.click("#find");
  await page.waitForSelector("#analyse .results");
  const mean = Number(/([\d.]+) \u00b1/.exec(await answer())?.[1]);
  check("every particle is found, with its size", (await count()) === 64 && Math.abs(mean - 6.5) < 0.2, `${await count()} of 64, mean ${mean} nm`);
  const [x, y] = await at(list[27].x, list[27].y, 480);
  await page.mouse.click(x, y);
  await settled();
  const less = await count();
  await page.mouse.click(x, y);
  await settled();
  check("a click takes one away, and another adds it", less === 63 && (await count()) === 64, `${less}, then ${await count()}`);
  await page.screenshot({ path: join(pictures, "particles.png"), fullPage: true });

  // lines by hand across ten of them
  await tool("Distances");
  for (const b of list.slice(0, 10)) await drag([b.x, b.y - b.d / 2], [b.x, b.y + b.d / 2], 480);
  await tool("Particles");
  await settled();
  const held = (await page.locator("#analyse").textContent()).replace(/\s+/g, " ");
  check("the outlines are compared with lines drawn by hand", /10 of the particles also have a line drawn across them by hand\..* On average the outlines are [\d.]+% (larger|smaller)/.test(held), /\d+ of the particles also[^.]*\..{0,260}/.exec(held)?.[0]);
  await tool("Distances");
  await page.click('#analyse button:text-is("Remove all")');
  await tool("Particles");

  // one with its settings in a text file beside it, as Hitachi writes them
  const other = balls(300, 200, [{ x: 100, y: 100, d: 40 }]);
  const top = Math.max(...other.data);
  await give(["sem.tif", tiff(300, 200, [...other.data].map((v) => Math.round((255 * v) / top)))], ["sem.txt", Buffer.from("[SemImageFile]\r\nInstructName=SU0000\r\nImageName=sem.tif\r\nAcceleratingVoltage=5000 Volt\r\nMagnification=20000\r\nPixelSize=4.5\r\n")]);
  await ready(2);
  const second = (await page.locator("#pictures li").nth(1).innerText()).replace(/\s+/g, " ");
  check("a picture takes its scale from the text file beside it", /SEM, 5 kV.*4\.5 nm per pixel/.test(second), second);

  // a histogram beside the picture
  await page.locator("#pictures li button").first().click();
  await page.click("#beside");
  await settled();
  check("the histogram goes into a panel beside the picture", (await page.locator("#panels .segments button").count()) === 3 && /Diameter \(nm\)/.test(await figure()));
  await page.locator('#analyse input[type="color"]').fill("#006146");
  await settled();
  check("its columns take the colour that is chosen for them", (await figure()).includes('fill="#006146"') && !(await figure()).includes("#257de0"));
  await page.click('#panels button:text-is("Whole figure")');
  await page.waitForSelector("#figure image");
  const whole = await figure();
  check("both are on the whole figure", /class="scale"/.test(whole) && /n = 64/.test(whole));
  await page.click("#to-word");
  await page.waitForSelector("#writeup .text p");
  const text = (await page.locator("#writeup .text").allInnerTexts()).join("\n");
  check("the caption and the methods describe them", /TEM micrograph of .*Scale bar, \d+ nm\./s.test(text) && /Histogram of the diameters/.test(text) && /mean diameter of [\d.]+ \u00b1 [\d.]+ nm/.test(text) && /at 200 kV/.test(text), text.slice(0, 300).replace(/\s+/g, " "));
  await page.screenshot({ path: join(pictures, "micrographs.png"), fullPage: true });
  await page.evaluate(() => (document.querySelector("#dpi").value = "300"));
  const image = await download(page, "#png");
  check("the PNG is as wide as a page of a journal", Math.abs((image.readUInt32BE(16) / 300) * 2.54 - 17.1) < 0.02 && image.length > 50_000, `${image.readUInt32BE(16)} by ${image.readUInt32BE(20)}, ${image.length} bytes`);
  const svg = (await download(page, "#svg")).toString();
  check("the SVG holds the picture itself", /<image [^>]*href="data:image\/png;base64,/.test(svg) && !/href="(?!data:)/.test(svg));
  const csv = (await download(page, "#csv")).toString();
  check("the CSV lists the size of every particle", /Diameter \(nm\)/.test(csv) && csv.trim().split(/\r?\n/).length > 64, csv.slice(0, 120).replace(/\s+/g, " "));
  const docx = await download(page, "#docx");
  check("and a Word file can be made", docx.subarray(0, 2).toString() === "PK");
  const saved = await download(page, "#work");
  await page.close();
  page = await open();
  await give(["work.quantaplot", saved]);
  await page.waitForSelector("#panel-list li");
  await settled();
  check("work with micrographs opens again exactly as it was", (await figure()) === whole);
  await page.click("#clear");
  check("everything can be removed", (await page.locator("#pictures li").count()) === 0 && (await page.locator("#empty").isVisible()));
  await page.click("#problems .undo");
  await page.waitForSelector("#panel-list li");
  await settled();
  check("and brought back", (await figure()) === whole);
  // a panel shows one picture, and nobody chose one of these two for the next
  await give(["another.png", png(480, 480, [...m.data].map((v) => Math.min(255, v / 10)))]);
  await page.waitForFunction(() => document.querySelectorAll("#pictures li").length === 3);
  await settled();
  const third = await page.locator("#panels .segments button[aria-pressed=true]").innerText();
  await page.click('#panels button:text-is("Whole figure")');
  await page.waitForFunction(() => document.querySelectorAll("#figure image").length === 2);
  check("a picture opened from the whole figure gets a panel of its own", third === "c" && (await page.locator("#panel-list li").count()) === 3 && /n = 64/.test(await figure()), third);
  await page.close();

  // a picture without a scale, from a slide or a paper
  page = await open();
  await give(["slide.png", png(480, 480, [...m.data].map((v) => Math.min(255, v / 10)))]);
  await ready(1);
  check("a PNG has no scale at first", !/class="scale"/.test(await figure()) && /isn\u2019t in this file/.test(await page.locator("#pictures").innerText()), (await page.locator("#pictures").innerText()).replace(/\s+/g, " "));
  await tool("Scale");
  await drag([60, 400], [260, 400], 480);
  await page.fill("#bar-length", "50");
  await page.keyboard.press("Enter");
  await settled();
  const pixel = Number(/([\d.]+) nm per pixel/.exec(await answer())?.[1]);
  check("it is set by drawing along the printed bar", Math.abs(pixel - 0.25) < 0.004 && /class="scale"/.test(await figure()), `${pixel} nm per pixel`);
  await tool("Distances");
  await drag([100, 100], [300, 100], 480);
  await settled();
  check("a distance is measured along a line", Math.abs(Number(/(\d+\.\d+) nm/.exec(await answer())?.[1]) - 50) < 1, /(\d+\.\d+) nm/.exec(await answer())?.[0]);

  // a large and noisy one keeps the search busy for seconds, and the page answers meanwhile
  const many = Array.from({ length: 1225 }, (_, k) => ({ x: 40 + 58 * (k % 35), y: 40 + 58 * Math.floor(k / 35), d: 34 + 8 * Math.sin(3 * k) }));
  const big = balls(2080, 2080, many, { contrast: 0.35, noisy: 0.7, seed: 3 }).data;
  const [low, high] = big.reduce(([a, b], v) => [Math.min(a, v), Math.max(b, v)], [Infinity, -Infinity]);
  const loud = await open();
  await loud.setInputFiles("#file", { name: "big.tif", mimeType: "image/tiff", buffer: Buffer.from(tiff(2080, 2080, Array.from(big, (v) => Math.round((255 * (v - low)) / (high - low))))) });
  await loud.waitForSelector("#figure image, #paper canvas");
  await loud.click('#analyse button:text-is("Particles")');
  const turns = () => loud.evaluate(() => new Promise((done) => {
    let [n, longest, last] = [0, 0, performance.now()];
    const tick = () => {
      const now = performance.now();
      [longest, last] = [Math.max(longest, now - last), now];
      if (++n < 30) setTimeout(tick, 10);
      else done(longest);
    };
    tick();
  }));
  await loud.click("#find");
  await loud.waitForSelector("#stop");
  const silent = await turns();
  check("the page answers while particles are looked for", silent < 1000 && (await loud.locator("#stop").count()) === 1, `silent for ${Math.round(silent)} ms at most`);
  await loud.click("#stop");
  await loud.waitForSelector("#stop", { state: "detached" });
  check("the search can be stopped, and the keyboard is back at its button", (await loud.evaluate(() => document.activeElement.id)) === "find" && !(await loud.locator("#analyse .results").count()), await loud.evaluate(() => document.activeElement.id));
  await loud.close();

  // zooming with the keyboard and back
  const all = await figure();
  await page.locator("#paper").focus();
  await page.keyboard.press("+");
  await settled();
  const near = await figure();
  await page.keyboard.press("0");
  await settled();
  check("the keyboard zooms in and shows everything again", near !== all && (await figure()) === all);
  await give(["broken.dm3", dm(dmPicture(20, 20, new Array(400).fill(5), 1, "nm")).slice(0, 700)]);
  await page.waitForFunction(() => /broken\.dm3/.test(document.querySelector("#problems").innerText));
  check("a damaged file gets a message", /broken\.dm3: .*(damaged|no picture)/.test(await page.locator("#problems").innerText()), await page.locator("#problems").innerText());
  await page.close();

  // the example: one dot at high resolution
  page = await open();
  await showExample(page);
  await page.locator("#pictures li:nth-child(2) button").first().click();
  await tool("Lattice");
  await page.waitForSelector("#analyse .fits");
  const crystals = await page.locator("#analyse .fits label:has(input)").first().innerText();
  check("the crystal of the example comes first", /^\s*CdSe, zinc blende/.test(crystals), crystals.split("\n")[0]);
  await page.locator("#analyse .fits input").first().check();
  await page.click('#analyse label:has-text("Transform as an inset")');
  await settled();
  check("its planes are named in the transform", /\(111\)|111/.test(await figure()) && /0\.35\d nm/.test(await answer()));
  await page.screenshot({ path: join(pictures, "lattice.png"), fullPage: true });
  await page.click("#beside");
  await settled();
  await page.click('#panels button:text-is("Whole figure")');
  await page.waitForSelector("#figure image");
  await page.screenshot({ path: join(pictures, "transform.png"), fullPage: true });
  await page.locator('#panels .segments button').nth(1).click();
  await page.click('#analyse button:text-is("Rings")');
  await page.waitForFunction(() => /Ring 1/.test(document.querySelector("#analyse").innerText));
  check("and it can be read as rings", /0\.35\d nm/.test(await answer()));
  await tool("Line profile");
  await drag([215, 190], [300, 330], 512);
  await settled();
  check("fringes are measured along a line", /fringe|period|spacing/i.test(await answer()));
  await page.screenshot({ path: join(pictures, "profile.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  check("the tools fit on a phone", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), await page.evaluate(() => `${document.documentElement.scrollWidth} px`));
  await page.screenshot({ path: join(pictures, "phone-micrographs.png"), fullPage: true });
  await page.setViewportSize(WIDE);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.screenshot({ path: join(pictures, "dark-micrographs.png"), fullPage: true });
}

/** X-ray spectra and the elements in them. */
async function xrays() {
  const page = await open();
  await showExample(page);
  await page.click('#tabs button:text-is("EDX")');
  await press(page)("Elements");
  const names = () => page.locator("#figure svg text").allTextContents();
  check("no element is named before somebody says so", !(await names()).some((t) => /^Cd/.test(t)));
  check("the elements of the example are suggested", (await page.locator("#elements input").evaluateAll((l) => l.map((i) => i.dataset.element).sort().join())) === "C,Cd,Cu,O,Se");
  await page.click("#all-elements");
  check("ticked elements are named on the figure", (await names()).includes("Cd L\u03b1") && (await names()).includes("Cu K\u03b1"), (await names()).filter((t) => /^[A-Z][a-z]? [KLM]/.test(t)).join(", "));
  await page.fill("#add-element", "Pb, Xx");
  await page.keyboard.press("Enter");
  check("one that isn't there is said to have no peaks", /No clear peak lies at the lines of Pb/.test(await page.locator("#answer").innerText()) && /Xx: not the symbol/.test(await page.locator("#answer").innerText()));
  await page.locator('#elements [data-element="Pb"]').click();
  await page.click("#keep-measurement");
  await page.screenshot({ path: join(pictures, "elements.png"), fullPage: true });
  await press(page)("Elements");
  check("the names stay when the tool is closed", (await names()).includes("Cd L\u03b1"));
  await page.click("#to-word");
  await page.waitForSelector("#writeup .text p");
  const text = (await page.locator("#writeup .text").allInnerTexts()).join("\n");
  check("the text says which lines were found", /Energy-dispersive X-ray \(EDX\) spectrum/.test(text) && /shows the lines of Cu/.test(text) && /tabulated energies/.test(text));
  await page.setInputFiles("#file", { name: "line_1.ser", mimeType: "", buffer: Buffer.from(serSpectra(Array.from({ length: 12 }, (_, k) => Array.from({ length: 600 }, (_, i) => (i === 300 ? 50 + k : 1))), 10)) });
  await page.waitForSelector("#choose[open]");
  check("of spectra from many places, the sum is ticked", (await page.locator("#choose button[type=submit]").innerText()) === "Plot 1 trace" && (await page.locator("#choose .offers li").first().innerText()).includes("All added up"));
  await page.click("#choose button[type=submit]");
  await page.waitForFunction(() => [...document.querySelectorAll("#list .name")].some((i) => /sum of 12/.test(i.value)));
}

/** Diffraction patterns: peaks, which crystal it is, the fit, files and crystals of one's own. */
async function diffraction() {
  let page = await open();
  const settled = (ms = 150) => page.evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);
  const answer = () => page.locator("#answer").innerText();
  const figure = () => page.locator("#figure").innerHTML();
  const written = async () => [...(await figure()).matchAll(/<text[^>]*>([^<]*)</g)].map((m) => m[1]);
  /** Every text of the figure, also one with a subscript in it, after which the figure has a space of no width. */
  const whole = () => page.locator("#figure svg text").evaluateAll((l) => l.map((t) => t.textContent.replaceAll("\u200b", "")));
  const give = (name, bytes) => page.setInputFiles("#file", { name, mimeType: "", buffer: Buffer.from(bytes) });
  const traces = (n) => page.waitForFunction((k) => held() === k && !document.querySelector("#problems .small"), n);
  const value = async (name) => Number(/([\d.]+)/.exec((await answer()).split(name)[1] ?? "")?.[1]);
  await showExample(page);
  await page.click('#tabs button:text-is("XRD")');
  check("patterns are plotted against 2\u03b8", (await figure()).includes("2\u03b8 (\u00b0)") && (await figure()).includes("Intensity (a.u.)"));

  await page.locator("#list li", { has: page.locator('option:checked[value="xrd"]') }).first().locator(".name").fill("Titania");
  await press(page)("Peaks and sizes");
  check("a click on a tool counts straight after a name was typed", (await page.locator("#tools button[aria-pressed=true]").count()) === 1);
  const size = await value("Crystallite size");
  check("a peak gives the size of the crystals", size > 4.7 && size < 5.4, `${size} nm with K = 0.9`);
  await page.locator('#answer [data-peak="all"]').check();
  check("peaks are named by their angle", (await written()).includes("25.2\u00b0"), (await written()).join("|"));
  await page.locator('#answer [data-peak="all"]').uncheck();

  await press(page)("Identify phases");
  await page.waitForSelector("#answer .fits");
  const first = page.locator("#answer .fits input[type=checkbox]").first();
  check("the right crystal comes first", (await first.getAttribute("data-crystal")) === "TiO_{2}, anatase", await first.getAttribute("data-crystal"));
  await first.check();
  await page.selectOption('#measure select[aria-label="What to show on the figure"]', "planes");
  check("its lines go under the plot, and its planes on the peaks", (await whole()).includes("TiO2, anatase") && (await written()).includes("(101)"), (await whole()).join("|"));
  await page.selectOption('#measure select[aria-label="Pattern"]', { index: 1 });
  check("each pattern has crystals of its own", (await page.locator("#answer .fits input:checked").count()) === 0 && (await page.locator("#same-crystals").count()) === 1);
  await page.locator('#answer .fits [data-crystal="TiO_{2}, rutile"]').check();
  await page.locator('#answer .fits [data-crystal="TiO_{2}, anatase"]').check();
  await page.screenshot({ path: join(pictures, "crystals.png"), fullPage: true });
  // the name of a crystal comes straight after its lines
  const inks = () => page.evaluate(() => ["TiO2, anatase", "TiO2, rutile"].map((name) => [...document.querySelectorAll("#figure svg text")].find((t) => t.textContent.replaceAll("\u200b", "") === name)?.previousElementSibling.getAttribute("stroke")));
  const inTwo = await inks();
  await page.locator("#list li input[type=checkbox]").first().uncheck();
  await settled();
  const inOne = await inks();
  const ofTraces = await page.locator('#list li input[type="color"]').evaluateAll((l) => l.map((e) => e.value));
  check("a crystal has the colour of no pattern, and keeps it when one is hidden", new Set([...inTwo, ...ofTraces]).size === 4 && inOne.join() === inTwo.join(), `${inTwo} then ${inOne}, traces ${ofTraces}`);
  await page.locator("#list li input[type=checkbox]").first().check();
  await settled();

  await press(page)("Fit the pattern");
  await page.waitForSelector("#answer .results");
  const share = await value("TiO2, rutile: share by weight");
  check("the fit gives how much there is of each", Math.abs(share - 70) < 3, `${share}% of 70%`);
  // how far it depends on where the fit begins stands in the guide, with these numbers
  const [, usual, from, more, earlier] = /gives ([\d.]+ \u00b1 [\d.]+%) from ([\d.]+)\u00b0 on, and ([\d.]+ \u00b1 [\d.]+%) from (\d+)\u00b0/.exec(readFileSync("docs/diffraction.md", "utf8")) ?? [];
  const begins = page.locator('#measure input[aria-label="Fit from, in degrees"]');
  const shared = async () => /TiO2, rutile: share by weight\s+([\d.]+ \u00b1 [\d.]+%)/.exec(await answer())?.[1];
  check("and the guide has the same number", (await shared()) === usual && (await begins.inputValue()) === from, `${await shared()} from ${await begins.inputValue()}, in the guide ${usual} from ${from}`);
  const start = async (at) => (await begins.fill(at), await page.keyboard.press("Tab"), await settled(300));
  await start(earlier ?? "");
  check("also for a fit that begins earlier", await until(async () => (await shared()) === more), `${await shared()}, in the guide ${more}`);
  await start(from ?? "");
  await page.evaluate(() => scrollTo(0, 0));
  const box = await page.locator("#paper").boundingBox();
  await page.mouse.move(box.x + 0.4 * box.width, box.y + 0.3 * box.height);
  await page.mouse.down();
  await page.mouse.move(box.x + 0.9 * box.width, box.y + 0.3 * box.height, { steps: 4 });
  await page.mouse.up();
  await settled(400);
  check("dragging sets the range to fit", Number(await page.locator('#measure input[aria-label="Fit from, in degrees"]').inputValue()) > 25);
  await page.screenshot({ path: join(pictures, "pattern.png"), fullPage: true });
  await press(page)("Fit the pattern");
  await page.click('#unit button:text-is("q")');
  check("the figure can go against q", (await figure()).includes("q (\u00c5") && (await whole()).includes("TiO2, rutile"));
  await page.click("#to-word");
  await page.waitForSelector("#writeup .text p");
  const text = (await page.locator("#writeup .text").allInnerTexts()).join("\n");
  check("the text says what was done", /Bars below the patterns mark the reflections of TiO2/.test(text) && /simulated/.test(text), /\bNaN|undefined/.test(text) ? text : "");

  // files, and a crystal that the program doesn't know
  page = await open();
  const angle = Array.from({ length: 3501 }, (_, i) => 10 + 0.02 * i);
  const next = noise(8);
  // rock salt with a cell of 5 \u00c5
  const lines = [[111, 3, 30], [200, 4, 100], [220, 8, 60], [311, 11, 12], [222, 12, 20]].map(([, n, high]) => [(360 / Math.PI) * Math.asin((1.5406 * Math.sqrt(n)) / 10), high]);
  const counts = angle.map((x) => Math.max(0, Math.round(80 + lines.reduce((sum, [at, high]) => sum + 12 * high * Math.exp(-(((x - at) / 0.4) ** 2)), 0) + 9 * next())));
  await give("rock.uxd", Buffer.from(`_FILEVERSION=2\n_ANODE='Cu'\n_WL1=1.5406\n_WL2=1.5444\n_DRIVE='COUPLED'\n_STEPSIZE=0.02\n_START=10\n_COUNTS\n${counts.join(" ")}\n`));
  await traces(1);
  const cif = (a) => Buffer.from(`data_made\n_chemical_formula_sum 'Mg O'\n_chemical_name_mineral madeupite\n_cell_length_a ${a}\n_cell_length_b ${a}\n_cell_length_c ${a}\n_cell_angle_alpha 90\n_cell_angle_beta 90\n_cell_angle_gamma 90\nloop_\n_symmetry_equiv_pos_as_xyz\nx,y,z\nx,1/2+y,1/2+z\n1/2+x,y,1/2+z\n1/2+x,1/2+y,z\nloop_\n_atom_site_label\n_atom_site_fract_x\n_atom_site_fract_y\n_atom_site_fract_z\nMg 0 0 0\nO 0.5 0.5 0.5\n`);
  await give("made.cif", cif(5));
  await page.waitForFunction(() => /madeupite/.test(document.querySelector("#figure").textContent));
  check("a CIF opened beside a pattern shows its lines", (await written()).some((t) => /MgO, madeupite/.test(t)));
  await press(page)("Identify phases");
  await page.waitForSelector("#answer .fits");
  check("and is compared like the others", /MgO, madeupite/.test(await page.locator("#answer .fits li").first().innerText()), (await page.locator("#answer .fits li").first().innerText()).trim());
  await page.fill('#answer input[aria-label="Crystallite size in nm"]', "8");
  await page.click("#add-calculated");
  await traces(2);
  check("the pattern to expect can be added", /calculated/i.test(await page.locator("#list .name").nth(1).inputValue()) || /8 nm/.test(await page.locator("#list .name").nth(1).inputValue()), await page.locator("#list .name").nth(1).inputValue());
  await give("plain.txt", Buffer.from(angle.map((x, i) => `${x.toFixed(2)}\t${counts[i]}`).join("\n")));
  await traces(3);
  const choose = page.locator('#list select[aria-label^="X-rays"]');
  check("where a file doesn't name the X-rays, they can be chosen", (await choose.count()) === 1);
  await page.selectOption('#measure select[aria-label="Pattern"]', { index: 2 });
  const nearest = async () => (await page.locator("#answer .fits li").first().innerText()).trim();
  const both = await nearest();
  await choose.selectOption({ label: "Cu K\u03b1\u2081 only" });
  await settled();
  check("also as one line alone, which the menu keeps", (await choose.locator("option:checked").innerText()) === "Cu K\u03b1\u2081 only", await choose.inputValue());
  check("and the crystals are compared anew with that line", /cell 0\.0\d+% larger/.test(both) && !/cell/.test(await nearest()), `${both} | ${await nearest()}`);
  // 80\u00b0 with molybdenum are more than copper can reach, and 60\u00b0 aren't
  const reach = () => page.locator("#x1").getAttribute("placeholder").then(Number);
  const far = await reach();
  await choose.selectOption("Mo");
  await settled();
  check("a pattern made with others moves to the angles of the first", far === 80 && (await reach()) > 150, `${far}\u00b0 to ${await reach()}\u00b0`);
  await page.screenshot({ path: join(pictures, "radiation.png"), fullPage: true });
  const [saved] = await Promise.all([page.waitForEvent("download"), page.click("#work")]);
  const work = readFileSync(await saved.path());
  const before = await figure();
  page = await open();
  await give("made.quantaplot", work);
  await traces(3);
  await settled(400);
  check("saved work keeps the crystal and the X-rays", (await figure()) === before);

  // the same pattern from a sample that lies too low
  page = await open();
  await give("low.uxd", Buffer.from(`_FILEVERSION=2\n_ANODE='Cu'\n_WL1=1.5406\n_WL2=1.5444\n_DRIVE='COUPLED'\n_STEPSIZE=0.02\n_START=9.7\n_COUNTS\n${counts.join(" ")}\n`));
  await traces(1);
  await give("made.cif", cif(5));
  await page.waitForFunction(() => /madeupite/.test(document.querySelector("#figure").textContent));
  await press(page)("Fit the pattern");
  await page.waitForSelector("#answer .results");
  const low = (await page.locator("#answer").innerText()).replace(/\s+/g, " ");
  await byLabel(page, "Sample displacement").check();
  await settled(400);
  const ticked = (await page.locator("#answer").innerText()).replace(/\s+/g, " ");
  check("a sample that lies too low is noticed, until its height is fitted", /If the sample lies too high or too low, a is [45]\.\d+ .* and not 5\.0/.test(low) && !ticked.includes("If the sample lies"), `${low.slice(0, 700)} | ${ticked.slice(0, 300)}`);

  page = await open();
  await give("made.cif", cif(4.4));
  await traces(1);
  check("a CIF by itself becomes its pattern", (await written()).some((t) => /^2\u03b8/.test(t)) && (await page.locator("#list .name").first().inputValue()).includes("madeupite"));
}

/** One number from each spectrum of a series, tables of a few points, and energy from a donor to an acceptor. */
async function series() {
  let page = await open();
  let tool = press(page);
  const settled = (ms = 100) => page.evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);
  const give = (name, data) => page.setInputFiles("#file", { name, mimeType: "", buffer: Buffer.from(data) });
  const answer = async () => (await page.locator("#answer .results").innerText()).replace(/\s+/g, " ");
  const figure = () => page.locator("#figure svg").innerHTML();
  const points = async (color) => (await page.locator(`#figure path[fill="${color}"]`).evaluateAll((l) => l.map((p) => p.getAttribute("d").match(/Z/g)?.length ?? 0))).reduce((a, b) => Math.max(a, b), 0);

  // 50,000 M⁻¹ cm⁻¹ at 520 nm, and a sample of 5 μM that isn't said to be
  const nm = Array.from({ length: 151 }, (_, i) => 400 + 2 * i);
  const dye = (micro) => nm.map((x) => (0.05 * micro * bell(x, 520, 40) + 0.003).toFixed(5));
  await give("dye.csv", csvOf({ "Wavelength (nm)": nm, "Dye 0 uM": dye(0), "Dye 2 uM": dye(2), "Dye 4 uM": dye(4), "Dye 8 uM": dye(8), "Dye 12 uM": dye(12), River: dye(5) }));
  await page.waitForFunction(() => held() === 6);
  for (const kind of await page.locator("#list li select").all()) await kind.selectOption("absorption");
  await tool("Series");
  const boxes = page.locator("#samples input");
  check("amounts are read from the names", (await boxes.evaluateAll((l) => l.map((b) => b.value))).join() === "0,2,4,8,12,", (await boxes.evaluateAll((l) => l.map((b) => b.value))).join());
  check("the spectra are read where they differ", (await page.inputValue('#measure input[aria-label="Read each spectrum at (nm)"]')) === "520");
  check("a calibration gives the absorption coefficient", /Molar absorption coefficient 50000( \u00b1 \d+)? M\u22121 cm\u22121/.test(await answer()), await answer());
  await boxes.nth(5).click();
  await page.keyboard.type("?");
  check("and the amount in a sample", /River 5(\.00\d*)?( \u00b1 \S+)? \u03bcM/.test(await answer()), await answer());
  check("typing keeps its place in the table", await boxes.nth(5).evaluate((b) => b === document.activeElement));
  check("the points take the figure's place", (await points("#257de0")) === 5 && (await figure()).includes("Concentration ("), `${await points("#257de0")} points`);
  await page.screenshot({ path: join(pictures, "calibration.png"), fullPage: true });
  await boxes.nth(5).fill("? 5");
  await boxes.nth(4).fill("12.0");
  await page.selectOption('#measure select[aria-label="Unit"]', "mM");
  check("what was typed goes along with a new unit", (await boxes.evaluateAll((l) => l.map((b) => b.value))).join() === "0,0.002,0.004,0.008,0.012,? 0.005" && /coefficient 50000 M.*River 0\.005(00\d*)?( \u00b1 \S+)? mM recovery 100%/.test(await answer()), `${await boxes.evaluateAll((l) => l.map((b) => b.value))} ${await answer()}`);
  await page.selectOption('#measure select[aria-label="Unit"]', "\u03bcM");
  await boxes.nth(4).fill("");
  await page.locator("#writeup summary").first().click();
  await settled();
  const leaves = "Dye 12 uM (0.603) was excluded from the fit.";
  check("a standard without an amount is named in the working and in the text", (await page.locator("#answer").textContent()).includes(leaves) && (await page.locator("#writeup").innerText()).includes(leaves), await page.locator("#writeup").innerText());
  await page.locator("#writeup summary").first().click();
  await boxes.nth(4).fill("12");
  check("and no longer once it has one", !(await page.locator("#answer").textContent()).includes("excluded from the fit"));
  await boxes.nth(5).fill("?");
  await boxes.first().evaluate((b) => {
    const data = new DataTransfer();
    data.setData("text/plain", "0\r\n4\r\n8\r\n16\r\n24\r\n");
    b.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  check("a column can be pasted", (await boxes.evaluateAll((l) => l.map((b) => b.value))).join() === "0,4,8,16,24,?" && /coefficient 25000/.test(await answer()), await answer());
  await page.selectOption('#measure select[aria-label="What was changed"]', "time");
  check("another question gets another fit", (await page.inputValue('#measure select[aria-label="What the points follow"]')) === "rate" && (await page.locator("#answer").innerText()).includes("only read from a straight line, so the sample with a ? isn\u2019t used here"), await page.locator("#answer").innerText());

  // two kinds of samples at the same times, of which one fades ten times faster
  await page.click("#clear");
  const fading = (name, k, wide = 40, moves = 0) => Object.fromEntries([0, 1, 2, 4, 8, 16].map((h) => [`${name} ${h} h`, nm.map((x) => (900 * Math.exp(-k * h) * bell(x, 520 - moves * h, wide) + 3).toFixed(3))]));
  await give("fading.csv", csvOf({ "Wavelength (nm)": nm, ...fading("Bare", 0.5), ...fading("Coated", 0.05, 14, 1.2) }));
  await page.waitForFunction(() => held() === 12);
  for (const kind of await page.locator("#list li select").all()) await kind.selectOption("emission");
  if ((await page.locator('#tools button[aria-pressed="true"]').count()) === 0) await tool("Series");
  const told = async () => (await page.locator("#answer").innerText()).replace(/\s+/g, " ");
  const which = byLabel(page, "Which kind of samples to use");
  check("samples of different kinds aren't averaged or fitted together", (await told()).includes("samples of 2 kinds: \u201cBare\u201d and \u201cCoated\u201d") && (await points("#257de0")) === 6 && (await points("#f45600")) === 6 && !(await told()).includes("Rate constant"), await told());
  await which.selectOption("Bare");
  check("one kind can be chosen, and is fitted by itself", /Rate constant k 0\.5\d* /.test(await told()) && (await boxes.count()) === 6, await told());
  check("a band that stays gets no remark", !(await told()).includes("The band moves"), await told());
  await which.selectOption("Coated");
  check("and one that moves away from the place gets one", /The band moves between 50\d and 520 nm in these spectra/.test(await told()), await told());
  await which.selectOption("all");
  check("or all of them, which the working says", (await told()).includes("samples of 2 kinds are taken as one series"), await told());
  await which.selectOption("");
  check("the list has both kinds, and all as one series", (await which.locator("option").allInnerTexts()).join("|") === "Both kinds, each by itself|Bare (6)|Coated (6)|All, as one series", (await which.locator("option").allInnerTexts()).join("|"));
  await page.click("#keep-series");
  await page.click('#tabs button:text-is("Other")');
  const kept = await page.locator("#list .name").evaluateAll((l) => l.map((b) => b.value));
  check("each kind is kept as a trace of its own", kept.length === 2 && kept.every((t, i) => t.startsWith(["Bare, emission at 5", "Coated, emission at 5"][i])), kept.join(" | "));

  await page.click("#clear");
  await give("one.csv", csvOf({ "Wavelength (nm)": nm, Abs: dye(3) }));
  await page.waitForFunction(() => held() === 1);
  if ((await page.locator('#tools button[aria-pressed="true"]').count()) === 0) await tool("Series");
  await page.click("#example-series");
  check("quenching is fitted with one constant", /^KSV (29\d|30\d) \u00b1 \d M\u22121/.test(await answer()) && (await page.locator("#forms tr:has(input:checked)").innerText()).includes("Enough"), await answer());
  check("it is drawn as F0/F", (await figure()).includes("Stern\u2013Volmer fit"));
  await page.locator('#forms input[aria-label="Use a part out of reach"]').check();
  check("another form can be chosen", (await page.locator("#answer").innerText()).includes("isn't supported by the points"));
  await page.locator("#forms input").first().check();
  await page.screenshot({ path: join(pictures, "quenching.png"), fullPage: true });
  const csv = (await download(page, "#csv")).toString();
  check("the points, their names and the curve are saved", /^Measured,,,Stern\u2013Volmer fit,\r?\n[^\n]*,Name,/.test(csv.replace(/^\ufeff/, "")) && csv.includes("Dye, 0 mM quencher"), csv.slice(0, 160));
  await page.locator("#writeup summary").first().click();
  await settled();
  const text = await page.locator("#writeup").innerText();
  check("the text says how it was done", /Quenching of emission at \d+ nm: KSV/.test(text) && text.includes("Braslavsky") && text.includes("Stern\u2013Volmer plot of"));
  const [saved] = await Promise.all([page.waitForEvent("download"), page.click("#work")]);
  const work = readFileSync(await saved.path());
  const [was, said] = [await figure(), await answer()];
  page = await open();
  tool = press(page);
  await give("made.quantaplot", work);
  await page.waitForSelector("#samples");
  await settled(300);
  check("saved work opens with the series and its fit", (await figure()) === was && (await answer()) === said, await answer());
  await page.click("#keep-series");
  await settled();
  check("the points can be kept as a trace", (await page.locator("#tabs button").allInnerTexts()).includes("Other"));
  await page.click('#tabs button:text-is("Other")');
  const forWord = async () => {
    await page.locator("#writeup").evaluate((d) => (d.open = true));
    await settled();
    return page.locator("#writeup").innerText();
  };
  const how = await forWord();
  check("whose text says from what they were taken", /The emission at \d+ nm was taken from .*Dye, 0 mM quencher/.test(how) && !how.includes("were recorded"), how);

  page = await open();
  tool = press(page);
  const minutes = [0, 1, 2, 4, 6, 8, 10, 15, 20, 30, 45];
  await give("run.csv", csvOf({ "Time (min)": minutes, Absorbance: minutes.map((t, i) => (0.1 + 0.9 * Math.exp(-0.12 * t) + 0.004 * Math.sin(37 * i)).toFixed(4)) }));
  await page.waitForSelector("#figure svg");
  check("a short table is drawn as points", (await points("#257de0")) === 11 && (await page.locator("#l-marks").isVisible()), `${await points("#257de0")} points`);
  await page.selectOption("#marks", "line");
  check("or as a line", (await points("#257de0")) === 0);
  await page.selectOption("#marks", "both");
  check("or as both", (await points("#257de0")) === 11 && (await page.locator('#figure path[stroke="#257de0"]').count()) > 0);
  await tool("Series");
  check("its rate is found", /Rate constant k 0\.1[12]\d* \u00b1 0\.00\d+ min\u22121/.test(await answer()) && (await page.locator("#forms tr:has(input:checked)").innerText()).includes("First order"), await answer());
  await byLabel(page, "Draw it as a straight line").check();
  check("and drawn as a straight line", (await figure()).includes("ln[(y"));
  await byLabel(page, "Use the points up to").fill("20");
  check("points that are cut off are named", (await page.locator("#answer").textContent()).includes("The 2 points above 20 min were excluded from the fit: 30 min (0.1"), await page.locator("#answer").textContent());
  await byLabel(page, "Use the points up to").fill("");
  await page.screenshot({ path: join(pictures, "rate.png"), fullPage: true });
  await page.selectOption('#measure select[aria-label="What was changed"]', "concentration");
  await page.selectOption('#measure select[aria-label="Unit"]', "mM");
  await page.locator('#measure input[aria-label^="Values of unknown samples"]').fill("0.38, 0.65, River: 0.7");
  check("unknown samples can be typed with commas, and with names", /Unknown 1 .* Unknown 2 .* River /.test(await answer()), await answer());
  await byLabel(page, "Take repeats of an unknown sample together").check();
  check("and repeats of one are taken together", (await page.locator("#answer").innerText()).includes("Unknown was read 2 times") && !(await answer()).includes("Unknown 2 "), await answer());

  const law = byLabel(page, "What the points follow");
  await law.selectOption("zero");
  await give("next.csv", "Concentration (mM),Absorbance\n0,0.9\n1,0.5\n2,0.1\n3,-0.3");
  await page.waitForFunction(() => held() === 2);
  await byLabel(page, "Trace whose points to use").selectOption({ label: "next" });
  check("another table keeps the law that was chosen", (await law.inputValue()) === "zero" && /Crosses zero at 2\.25 mM/.test(await answer()), `${await law.inputValue()} ${await answer()}`);

  // a table with repeats, and one with a column of errors
  const barsDrawn = () => page.locator("#figure path").evaluateAll((l) => l.map((p) => p.getAttribute("d") ?? "").filter((d) => /^(M[\d.]+ [\d.]+V[\d.]+M[\d.]+ [\d.]+h[\d.]+M[\d.]+ [\d.]+h[\d.]+)+$/.test(d)).map((d) => d.split("V").length - 1));
  await page.click("#clear");
  await give("ratios.csv", "Time (h),Size (nm)\n1,3.1\n1,3.3\n1,3.5\n2,4.0\n2,4.4\n4,5.2");
  await page.waitForFunction(() => held() === 1);
  if ((await page.locator('#tools button[aria-pressed="true"]').count()) === 0) await tool("Series");
  await law.selectOption("none");
  check("repeats in a table are drawn as means with error bars", (await points("#257de0")) === 3 && (await barsDrawn()).join() === "2", `${await points("#257de0")} ${await barsDrawn()}`);
  await page.click("#keep-series");
  await settled();
  check("which can be kept as a trace", (await page.locator("#list .name").evaluateAll((l) => l.map((b) => b.value))).join() === "ratios,ratios, means", (await page.locator("#list .name").evaluateAll((l) => l.map((b) => b.value))).join());
  await page.locator('#tools button[aria-pressed="true"]').click();
  await page.locator("#list li input[type=checkbox]").first().uncheck();
  await settled();
  const means = await forWord();
  check("with its error bars, and the text says what they are", (await barsDrawn()).join() === "2" && means.includes("Error bars show the standard deviation.") && means.includes("The size was taken from ratios. Points are means of 1 to 3 repeats, with their standard deviation."), `${await barsDrawn()} ${means}`);
  await page.click("#clear");
  await give("errors.csv", "Time (h),Size (nm),SD (nm)\n1,3.1,0.2\n2,4.0,0.3\n4,5.2,0.2\n8,6.1,0.4");
  await page.waitForFunction(() => held() === 1);
  await tool("Series");
  await law.selectOption("line");
  check("the errors that a table gives are drawn with the fit", (await barsDrawn()).join() === "4" && (await page.locator("#answer").textContent()).includes("don\u2019t go into the fit"), `${await barsDrawn()} ${await page.locator("#answer").textContent()}`);
  await page.click("#clear");
  await give("fading.csv", "Time (min),C/C0\n0,1.00\n10,0.78\n20,0.61\n30,0.47\n45,0.32\n60,0.22\n90,0.10");
  await page.waitForFunction(() => held() === 1);
  await tool("Series");
  check("a ratio such as C/C0 keeps its name", (await page.locator("#answer").textContent()).includes("where y is C/C0."), await answer());

  await page.click("#clear");
  await give("one.csv", csvOf({ "Wavelength (nm)": nm, Abs: dye(3) }));
  await page.waitForSelector("#list li");
  await tool("Energy transfer");
  await page.click("#example-transfer");
  check("the F\u00f6rster distance is worked out", /F\u00f6rster distance R0 5\.87 nm/.test(await answer()) && /Distance 5\.59 nm/.test(await answer()), await answer());
  check("the overlap is shaded", (await figure()).includes("Overlap") && (await page.locator('#figure path[fill="#6a4ce2"]').count()) > 0);
  await page.screenshot({ path: join(pictures, "transfer.png"), fullPage: true });
  await page.fill('#measure input[aria-label="Quantum yield (%)"]', "30");
  check("a lower quantum yield shortens it", /R0 5\.23 nm/.test(await answer()), await answer());
  await page.setViewportSize({ width: 390, height: 844 });
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  check("the tool for energy transfer fits on a phone", await fits());
  await page.screenshot({ path: join(pictures, "phone-transfer.png"), fullPage: true });

  page = await open();
  tool = press(page);
  await give("glow.csv", csvOf({ "Wavelength (nm)": nm, PL: dye(3) }));
  await page.waitForSelector("#list li");
  await page.locator("#list li select").first().selectOption("emission");
  await tool("Dot size");
  await page.click("#example-dots");
  check("dots are measured by their first band", /^Diameter 3\.(1[5-9]|2[0-3]) nm Jasieniak 2009.* Concentration (2\.9\d*|3\.?\d*) \u03bcM.* Concentration by Yu 2003 5\.\d+ \u03bcM/.test(await answer()) && (await page.inputValue('#measure select[aria-label="What the dots are made of"]')) === "CdSe", await answer());
  await page.fill('#measure input[aria-label="Diluted (times)"]', "10");
  check("and their number before dilution", /Concentration (29\.?\d*|3\d\.?\d*) \u03bcM of dots, before dilution/.test(await answer()), await answer());
  {
    const [saved] = await Promise.all([page.waitForEvent("download"), page.click("#work")]);
    const work = readFileSync(await saved.path(), "utf8");
    const here = page;
    page = await open();
    // as it was written up to 0.34.0, when the curve of Yu came first
    await give("old.quantaplot", work.replace('"sizing": ""', '"curve": ""'));
    await page.waitForSelector("#answer .results");
    check("saved work keeps the curve that came first when it was made", work.includes('"sizing": ""') && /^Diameter 3\.0\d nm Yu 2003.* Concentration by Jasieniak 2009 30\.?\d* \u03bcM/.test(await answer()) && (await page.locator("#answer").innerText()).includes("probably too high"), await answer());
    await page.close();
    page = here;
  }
  await page.selectOption('#measure select[aria-label="Sizing curve"]', "cdse-aubert");
  check("another curve gives another size", /^Diameter 3\.7\d nm Aubert 2022, from X-ray scattering/.test(await answer()) && !(await answer()).includes("Concentration"), await answer());
  await page.selectOption('#measure select[aria-label="Sizing curve"]', "cdse-yu");
  await page.click("#keep-measurement");
  await page.locator("#writeup summary").first().click();
  await settled();
  check("the text says which curve", /sizing curve of Yu and co-workers, which is based on electron microscopy/.test(await page.locator("#writeup").innerText()));
  const cdse = (at, a) => nm.map((x) => (a * bell(x, at, 32) + 1.2 * a * Math.max(0, (at - 30 - x) / 100) ** 1.5).toFixed(5));
  await give("growth.csv", csvOf({ "Wavelength (nm)": nm, "CdSe 1 min": cdse(510, 0.2), "CdSe 5 min": cdse(560, 0.2), "CdSe 30 min": cdse(600, 0.2) }));
  await page.waitForFunction(() => held() === 5);
  for (const i of [2, 3, 4]) await page.locator("#list li select").nth(i).selectOption("absorption");
  await page.waitForFunction(() => document.querySelectorAll("#sizes tbody tr").length === 4);
  const sizes = (await page.locator("#sizes tbody tr").allInnerTexts()).map((r) => Number(r.split("\t")[2]));
  check("several samples are listed together", sizes[1] < 2.6 && sizes[1] > 2.3 && sizes[2] > 3.1 && sizes[2] < 3.4 && sizes[3] > 4.3 && sizes[3] < 4.7, sizes.join());
  await page.screenshot({ path: join(pictures, "dots.png"), fullPage: true });
  for (const width of [1280, 1100, 800]) {
    await page.setViewportSize({ width, height: 800 });
    const over = await page.evaluate(() => [...document.querySelectorAll("#tools, .measure, main")].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.id || e.className || e.tagName));
    check(`the row of tools fits a window ${width} pixels wide`, over.length === 0 && (await fits()), over.join());
  }
  await page.setViewportSize({ width: 390, height: 844 });
  check("the tool for dots fits on a phone", await fits());
  await page.screenshot({ path: join(pictures, "phone-dots.png"), fullPage: true });
}

/** Chromatograms: the peaks, their names and limits, and a calibration with a check. */
async function runs() {
  let page = await open();
  let tool = press(page);
  const settled = (ms = 150) => page.evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);
  const figure = () => page.locator("#figure svg").innerHTML();
  const cells = (id) => page.locator(`${id} tbody tr`).evaluateAll((l) => l.map((r) => [...r.cells].map((c) => c.querySelector("input[type=text]")?.value ?? c.innerText.trim())));
  const column = async (id, head) => {
    const heads = await page.locator(`${id} thead th`).allInnerTexts();
    const i = heads.findIndex((h) => (head.length > 2 ? h.replace(/\s/g, "").startsWith(head) : h.replace(/\s/g, "") === head));
    return (await cells(id)).map((r) => r[i]);
  };
  const near = (a, b, share) => Math.abs(Number(String(a).replace(/[^\d.-]/g, "")) / b - 1) < share;
  const answer = async () => (await page.locator("#answer").innerText()).replace(/\s+/g, " ");

  await showExample(page, '#examples [data-of="chrom"]');
  check("runs have a tab of their own, in minutes", (await page.locator('#tabs [aria-pressed="true"]').innerText()) === "Chromatograms" && (await figure()).includes("Retention time (min)") && (await figure()).includes("Absorbance"), await page.locator('#tabs [aria-pressed="true"]').innerText());
  check("without tools that are for spectra", !(await page.locator("#tools button").allInnerTexts()).some((t) => ["Peaks", "Quantum yield", "Dot size"].includes(t)), (await page.locator("#tools button").allInnerTexts()).join());
  const plain = await figure();
  await tool("Peaks and areas");
  await page.selectOption('[aria-label="Chromatogram"]', { label: "100 mg/L (simulated)" });
  await settled();
  const times = await column("#runs", "tR(min)");
  check("the peaks of a run are listed", times.map((t) => Number(t).toFixed(1)).join() === "2.9,3.6,5.4" || times.map((t) => Number(t).toFixed(1)).join() === "1.3,2.9,3.6,5.4", times.join());
  const areas = await column("#runs", "Area(mAU");
  check("with their areas", near(areas.at(-1), 4900, 0.03) && near(areas.at(-3), 5800, 0.03), areas.join());
  const ends = async (id, value) => {
    await page.fill(id, value);
    await page.press(id, "Tab");
    await settled();
  };
  await ends("#x0", "1");
  const typed = [await page.inputValue("#x0"), await page.inputValue("#x1"), (await page.getAttribute("#x1", "placeholder"))];
  await ends("#x1", "6");
  const both = [await page.inputValue("#x0"), await page.inputValue("#x1")];
  await ends("#x0", "");
  const back = [await page.inputValue("#x0"), await page.getAttribute("#x0", "placeholder"), await page.inputValue("#x1")];
  await ends("#x1", "");
  check("each end of the axis can be typed and taken back", typed.join() === "1,,7.5" && both.join() === "1,6" && back.join() === ",0,6" && (await page.inputValue("#x1")) === "", [typed, both, back].join(" | "));
  check("their plates and how far they are apart", near((await column("#runs", "N")).at(-1), 7000, 0.25) && Number((await column("#runs", "Rs")).at(-1)) > 5, `${(await column("#runs", "N")).join()} and ${(await column("#runs", "Rs")).join()}`);
  check("lines are drawn under them", (await page.locator("#figure path.unders").count()) > 0 && (await figure()) !== plain);
  await page.locator("#runs input[type=radio]").last().check();
  await settled();
  check("the working is shown", /5\.54/.test(await answer()) && /1\.18/.test(await answer()));

  // names
  const named = async (at, name) => {
    const boxes = page.locator('#runs input[placeholder="name"]');
    const i = (await column("#runs", "tR(min)")).findIndex((t) => Math.abs(Number(t) - at) < 0.1);
    await boxes.nth(i).fill(name);
    await boxes.nth(i).press("Tab");
    await settled();
  };
  await named(2.86, "Theobromine");
  await named(5.38, "Caffeine");
  check("a name goes over the peak, and once is enough", (await page.locator("#figure text", { hasText: "Caffeine" }).evaluateAll((l) => new Set(l.map((t) => Math.round(t.getBoundingClientRect().left))).size)) === 1);
  const all = await cells("#runs-all");
  check("and is the same in every run", all.length === 6 && all.every((r) => near(r[2], 1, 1e9)) && near(all[5][2], 2043, 0.05), all.map((r) => r.join(" ")).join(" | "));
  await page.screenshot({ path: join(pictures, "runs.png"), fullPage: true });

  // the working of one run stands below the table of all runs, and can be folded away for good
  const working = page.locator("#answer .working");
  const placed = await page.evaluate(() => Boolean(document.querySelector("#runs-all").compareDocumentPosition(document.querySelector("#answer .working")) & Node.DOCUMENT_POSITION_FOLLOWING));
  check("the table of all runs stands above the working", placed && (await working.count()) === 1 && /^Working \(\d+ steps\)$/.test(await working.locator("summary").innerText()), await working.locator("summary").allInnerTexts().then((l) => l.join(" | ")));
  await working.locator("summary").click();
  await page.locator("#runs input[type=radio]").first().check();
  await settled();
  check("the working stays folded for the next answer", !(await working.getAttribute("open").then((v) => v !== null)) && (await page.locator("#copy-working").isVisible()));
  await working.locator("summary").click();
  await page.locator("#runs input[type=radio]").last().check();
  await settled();
  check("and open once it is opened", (await working.getAttribute("open")) !== null);

  // the ends of a peak, by hand
  const drag = async (a, b) => {
    // where minutes are, from the numbers at the axis
    const ticks = await page.evaluate(() => [...document.querySelectorAll("#figure svg text")].map((t) => ({ v: t.textContent.trim(), b: t.getBoundingClientRect() })).filter((t) => /^\d+(\.\d+)?$/.test(t.v)).map((t) => ({ v: Number(t.v), x: t.b.left + t.b.width / 2, y: t.b.top })));
    const low = Math.max(...ticks.map((t) => t.y));
    const on = ticks.filter((t) => Math.abs(t.y - low) < 3).sort((p, q) => p.x - q.x);
    const at = (v) => on[0].x + ((v - on[0].v) * (on.at(-1).x - on[0].x)) / (on.at(-1).v - on[0].v);
    await page.mouse.move(at(a), low - 60);
    await page.mouse.down();
    await page.mouse.move(at(b), low - 60, { steps: 5 });
    await page.mouse.up();
    await settled();
  };
  const before = await column("#runs", "Area(mAU");
  await page.selectOption('[aria-label="What dragging does"]', "one");
  await page.locator("#paper").scrollIntoViewIfNeeded();
  await drag(5.3, 5.5);
  const cut = await column("#runs", "Area(mAU");
  check("dragging sets the ends of a peak", (await column("#runs", "tR(min)")).some((t) => t.includes("by hand")) && Number(cut.at(-1).replace(/,/g, "")) < Number(before.at(-1).replace(/,/g, "")), `${before.at(-1)} and ${cut.at(-1)}`);
  await page.click("#undo-limits");
  await settled();
  check("which can be undone", (await column("#runs", "Area(mAU")).join() === before.join());
  await page.selectOption('[aria-label="What dragging does"]', "zoom");

  // the standards make a calibration
  await tool("Series");
  await page.waitForSelector("#samples");
  const which = page.locator('[aria-label="Which peak to follow"]');
  await which.selectOption(await which.locator("option", { hasText: "Caffeine" }).getAttribute("value"));
  await page.fill('[aria-label="Value for Tea (simulated)"]', "? 41.7");
  await page.keyboard.press("Tab");
  await settled();
  const text = await answer();
  check("the amount in a sample comes from the standards", /Tea \(simulated\) 4[0-3](\.\d+)? \u00b1 [\d.]+ mg\/L/.test(text), text.slice(0, 400));
  check("with how much of a known amount was found", /recovery (9[6-9]|10[0-4])/.test(text), text.slice(0, 400));
  await page.screenshot({ path: join(pictures, "runs-calibration.png"), fullPage: true });
  await page.locator("#writeup summary").first().click();
  await settled();
  const words = await page.locator("#writeup").innerText();
  check("the text says how the areas were found", /recovery of (9[6-9]|10[0-4])/.test(words) && words.includes("Peaks were integrated above straight baselines"), words.slice(500, 1800));

  const [saved] = await Promise.all([page.waitForEvent("download"), page.click("#work")]);
  const work = readFileSync(await saved.path());
  const was = [await figure(), text];
  page = await open();
  tool = press(page);
  await page.setInputFiles("#file", { name: "tea.quantaplot", mimeType: "", buffer: work });
  await page.waitForSelector("#samples");
  await settled(300);
  check("saved work opens with the runs and the calibration", (await figure()) === was[0] && (await answer()) === was[1]);
  await tool("Peaks and areas");
  await settled();
  check("and with the names", (await cells("#runs-all")).length === 6 && (await page.locator('#runs input[placeholder="name"]').evaluateAll((l) => l.map((b) => b.value))).includes("Caffeine"));

  await page.click('button:text("+ Add a panel")');
  for (const box of await page.locator("#list input[type=checkbox]").all()) await box.check();
  await tool("Series");
  await page.waitForSelector("#samples");
  check("a new panel knows the names of the peaks", (await page.locator('[aria-label="Which peak to follow"]').innerText()).includes("Caffeine"));

  // what a file calls "Time (s)" becomes minutes once, however often it is said what it measures
  await page.click("#clear");
  const odd = async (name, x, title, ...kinds) => {
    await page.setInputFiles("#file", { name: `${name}.csv`, mimeType: "", buffer: csvOf({ [title]: x, Signal: x.map((v) => bell(v, 120, 20)) }) });
    await page.waitForFunction(() => held() === 1);
    const ends = [];
    for (const label of kinds) {
      await page.selectOption(`[aria-label="What ${name} measures"]`, { label });
      const lines = (await download(page, "#csv")).toString("utf8").trim().split("\n");
      ends.push(Number(lines.at(-1).split(",")[0]));
    }
    await page.click("#clear");
    return ends.join();
  };
  const seconds = Array.from({ length: 301 }, (_, i) => i);
  const [run, oven, radius] = [await odd("run", seconds, "Time (s)", "Chromatogram", "Other", "Chromatogram"), await odd("oven", seconds, "Time (s)", "Temperature", "Other", "Chromatogram", "Temperature"), await odd("radius", seconds, "Radius (nm)", "Particle sizes (DLS)", "Other", "Particle sizes (DLS)")];
  check("seconds become minutes once, and a radius a diameter", run === "5,5,5" && oven === "5,5,5,5" && radius === "600,600,600", `${run}; ${oven}; ${radius}`);

  // a file with the areas of the instrument
  const made = injection([{ t: 2, area: 300, sigma: 0.04 }, { t: 3.5, area: 150, sigma: 0.05 }], { to: 5 });
  const peaks = [{ t: 2, from: 1.8, to: 2.25, area: 301, height: 50 }, { t: 3.5, from: 3.3, to: 3.8, area: 149, height: 20 }];
  const buffer = Buffer.from(andi({ sample: "Blend", detector: "DAD1 A, Sig=254,4 Ref=360,100", unit: "mAU", separation: "liquid chromatography", step: 0.2, y: Array.from(made.y), peaks }));
  await page.setInputFiles("#file", { name: "SIGNAL01.cdf", mimeType: "", buffer });
  await page.waitForFunction(() => held() === 1);
  await tool("Peaks and areas").catch(() => {});
  await page.waitForSelector("#runs");
  const [mine, theirs] = [await column("#runs", "Area(mAU"), await column("#runs", "Instrument")];
  check("the areas of the instrument stand beside", theirs.join() === "301,149" && near(mine[0], 300, 0.01) && near(mine[1], 150, 0.01), `${mine.join()} and ${theirs.join()}`);
  await page.setViewportSize({ width: 390, height: 844 });
  check("the peaks of a run fit on a phone", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: join(pictures, "phone-runs.png"), fullPage: true });
}

/** Maps and 3D plots of excitation and emission, and of any series of spectra. */
async function maps() {
  let page = await open();
  const settled = (ms = 150) => page.evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);
  const give = (name, data) => page.setInputFiles("#file", { name, mimeType: "", buffer: Buffer.from(data) });
  const answer = async () => (await page.locator("#answer").innerText()).replace(/\s+/g, " ");
  const figure = () => page.locator("#figure svg").innerHTML();
  const at = async (fx, fy) => {
    await page.evaluate(() => scrollTo(0, 0));
    const b = await page.locator("#paper").boundingBox();
    return [b.x + fx * b.width, b.y + fy * b.height];
  };
  const drag = async (from, to) => {
    const [a, b] = [await at(...from), await at(...to)];
    await page.mouse.move(...a);
    await page.mouse.down();
    await page.mouse.move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    await page.mouse.move(...b);
    await page.mouse.up();
    await settled(250);
  };
  const more = async (label) => {
    if (!(await page.locator("#measure details[open] summary", { hasText: "More settings" }).count())) await page.locator("#measure summary", { hasText: "More settings" }).click();
    await page.getByText(label, { exact: true }).click();
    await settled();
  };

  // 11 emission spectra in one table, with one band and scattered light
  const em = Array.from({ length: 151 }, (_, i) => 400 + 2 * i);
  const ex = Array.from({ length: 11 }, (_, i) => 380 + 10 * i);
  const next = noise(3);
  const column = (e) => em.map((x) => (1000 * bell(x, 560, 42) * bell(e, 423, 52) + 3000 * bell(x, e, 7) + 5 + next()).toFixed(3));
  const table = csvOf({ "Wavelength (nm)": em, ...Object.fromEntries(ex.map((e) => [`ex ${e} nm`, column(e)])) });
  await give("made up.csv", table);
  await page.waitForSelector("#maxima, #answer .results");
  check("a scan opens as a map by itself", (await page.inputValue("#marks")) === "map" && (await page.locator("#list li").count()) === 1 && (await page.locator("#list li").innerText()).includes("11 spectra, excited at 380 to 480 nm"), (await page.locator("#list li").innerText()).split("\n").at(-3));
  check("its maximum is found beside the scattered light", /Highest at 42[2-4]\.\d \/ 5(59|60)\.\d nm/.test(await answer()) && /left out within [89]\S* nm|left out within 1[0-4]\S* nm/.test(await answer()), (await answer()).slice(0, 80));
  const all = await figure();
  check("the map has both axes and a scale", ["Emission wavelength (nm)", "Excitation wavelength (nm)", "Normalised PL intensity", "423 / 560 nm"].every((t) => all.includes(t)));
  await page.mouse.move(...(await at(0.5, 0.5)));
  await settled();
  const tip = (await page.locator("#tip").innerText()).replace(/\s+/g, " ");
  check("moving over it reads it", /Excitation 4\d\d\.\d nm/.test(tip) && /Emission 5\d\d\.\d nm/.test(tip) && (await page.locator("#across").isVisible()), tip);
  await page.mouse.click(...(await at(0.5, 0.5)));
  await settled();
  const picked = [await page.inputValue('[aria-label^="Excitation wavelength of"]'), await page.inputValue('[aria-label^="Emission wavelength of"]')].map(Number);
  check("a click picks both wavelengths", picked[0] > 400 && picked[0] < 460 && picked[1] > 500 && picked[1] < 580, picked.join());
  await page.click("#slice-emission");
  await settled();
  check("an emission spectrum can be taken out", (await page.locator("#list li").count()) === 2 && /Excited at 4\d\d nm, made up/.test((await page.locator("#list .name").evaluateAll((l) => l.map((b) => b.value))).join()));
  await page.click("#slice-excitation");
  await settled();
  check("and one of excitation", (await page.locator("#list select").evaluateAll((l) => l.map((b) => b.value))).includes("excitation"));
  await drag([0.35, 0.35], [0.6, 0.6]);
  const zoomed = await figure();
  check("dragging zooms along both axes", zoomed !== all && !zoomed.includes(">380<") && !zoomed.includes(">700<"));
  await page.locator("#paper").dblclick();
  await settled();
  check("a double-click shows everything again", (await figure()) === all);

  await page.selectOption("#marks", "surface");
  await settled(300);
  const solid = await figure();
  check("it stands up as a surface", solid.includes("423 / 560 nm") && solid.includes("Excitation wavelength (nm)") && (await answer()).includes("replaced by straight lines"));
  await drag([0.4, 0.5], [0.6, 0.55]);
  const turn = await page.inputValue('input[aria-label="Turn it"]');
  check("dragging turns it", (await figure()) !== solid && turn !== "35", `${turn} degrees`);
  await page.locator("#paper").dblclick();
  await settled(300);
  check("a double-click turns it back", (await figure()) === solid);
  await page.getByText("A map under it", { exact: true }).click();
  await settled(300);
  check("a map can lie under it", (await figure()).length > solid.length);
  await page.screenshot({ path: join(pictures, "surface.png"), fullPage: true });
  await page.selectOption("#marks", "lines");
  await settled();
  check("or each spectrum is a line", (await figure()) !== solid && (await page.inputValue('#measure select[aria-label="How to draw it"]')) === "lines");
  await page.selectOption("#marks", "map");
  await page.click('#unit button:text-is("eV")');
  await settled();
  check("axes in eV have labels in eV", (await figure()).includes("Excitation energy (eV)") && (await figure()).includes("2.93 / 2.21 eV"));
  await more("Swap the two axes");
  await more("Logarithmic heights");
  await settled();
  check("the axes can be swapped, and the heights logarithmic", (await figure()).includes("423 / 560 nm") === false && (await figure()).includes("0.01"));
  await page.locator("#writeup summary").first().click();
  await settled();
  const text = await page.locator("#writeup").innerText();
  check("the text says how the map was made", text.includes("assembled from 11 emission spectra, recorded for excitation from 380 to 480 nm in steps of 10 nm") && text.includes("Zepp") && text.includes("The scale of heights is logarithmic."));

  const [saved] = await Promise.all([page.waitForEvent("download"), page.click("#work")]);
  const work = readFileSync(await saved.path());
  const was = await figure();
  await more("Swap the two axes");
  await more("Logarithmic heights");
  await page.click('#unit button:text-is("nm")');
  const csv = (await download(page, "#csv")).toString();
  page = await open();
  await give("made.quantaplot", work);
  await page.waitForSelector("#figure svg");
  await settled(300);
  check("saved work opens with the same map", (await figure()) === was);
  page = await open();
  await give("again.csv", csv);
  await page.waitForSelector("#answer .results");
  await settled(300);
  check("a map saved as CSV opens as a scan, with its gaps", /Highest at 42[2-4]\.\d \/ 5(59|60)\.\d nm/.test(await answer()) && (await answer()).includes("They are left white"), (await answer()).slice(0, 60));
  await page.getByRole("button", { name: "Treat the spectra of again one by one" }).click();
  await settled();
  check("its spectra can be treated one by one", (await page.locator("#list li").count()) === 11 && (await page.inputValue("#marks")) !== "map");

  // spectra one below the other don't say what they were excited with
  page = await open();
  await give("below.txt", ["Wavelength (nm)\tIntensity", ...ex.flatMap((e) => ((c) => em.map((x, i) => `${x}\t${c[i]}`))(column(e)))].join("\n"));
  await page.waitForSelector("#list li.scan");
  await settled(300);
  await page.locator('input[aria-label^="First spectrum at"]').click();
  await page.keyboard.type("380");
  await page.keyboard.press("Tab");
  await settled();
  check("the next box is reached with the keyboard", ((await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))) ?? "").startsWith("Step to the next"));
  await page.keyboard.type("10");
  await page.keyboard.press("Tab");
  await settled(300);
  check("typed wavelengths make a map of it", /Highest at 42[2-4]\.\d \/ 5(59|60)\.\d nm/.test(await answer()), (await answer()).slice(0, 60));

  // any series can be drawn like this
  page = await open();
  const kelvin = [80, 120, 160, 200, 240, 280];
  await give("cold.csv", csvOf({ "Wavelength (nm)": em, ...Object.fromEntries(kelvin.map((T) => [`PL ${T} K`, em.map((x) => ((400 - T) * bell(x, 600 + T / 20, 30)).toFixed(3))])) }));
  await page.waitForFunction(() => held() === 6);
  await press(page)("Map and 3D");
  await settled(300);
  check("a series over temperature gets an axis of temperature", (await figure()).includes("Temperature (K)") && /Highest point 604\.0 nm/.test(await answer()), (await answer()).slice(0, 80));
  await press(page)("Map and 3D");
  await settled();
  check("closing the tool brings the spectra back", !(await figure()).includes("Temperature (K)") && (await page.inputValue("#marks")) !== "map");

  page = await open();
  await showExample(page);
  await press(page)("Map and 3D");
  await page.click("#example-map");
  await settled(400);
  check("the example shows dots and a dye", (await page.locator("#maxima tbody tr").count()) === 3 && (await figure()).includes("365 / 440 nm"));
  await page.screenshot({ path: join(pictures, "map.png"), fullPage: true });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.selectOption("#marks", "surface");
  await settled(300);
  check("maps and 3D plots fit on a phone", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: join(pictures, "phone-map.png"), fullPage: true });
}

/** The look of the figure: two axes, notes, insets, styles, and undo. */
async function styling() {
  let page = await open();
  const settled = (ms = 150) => page.evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);
  /** Long enough for a change to become a step that can be undone. */
  const step = () => settled(500);
  const give = (name, data) => page.setInputFiles("#file", { name, mimeType: "", buffer: Buffer.from(data) });
  const figure = () => page.locator("#figure svg").innerHTML();
  const words = async () => (await figure()).replace(/<title>.*?<\/title>/, "").replace(/<tspan[^>]*>|<\/tspan>/g, "");
  const caption = async () => (await page.locator("#writeup .text").first().innerText()).replace(/\s+/g, " ");
  const drag = async (box, [x0, y0], [x1, y1], shift = false) => {
    const b = await page.locator(box).boundingBox();
    const at = (x, y) => [b.x + x * b.width, b.y + y * b.height];
    if (shift) await page.keyboard.down("Shift");
    await page.mouse.move(...at(x0, y0));
    await page.mouse.down();
    await page.mouse.move(...at((x0 + x1) / 2, (y0 + y1) / 2));
    await page.mouse.move(...at(x1, y1));
    await page.mouse.up();
    if (shift) await page.keyboard.up("Shift");
    await settled();
  };
  const top = () => page.evaluate(() => scrollTo(0, 0));
  const nm = Array.from({ length: 201 }, (_, i) => 400 + 2 * i);
  const table = csvOf({ "Wavelength (nm)": nm, "Absorbance": nm.map((x) => (0.8 * bell(x, 520, 25) + 0.5 * bell(x, 420, 40)).toFixed(5)), "PL intensity": nm.map((x) => (52000 * bell(x, 590, 18)).toFixed(1)) });
  await give("made up.csv", table);
  await page.waitForSelector("#two-axes:not([hidden])");
  await step();
  await page.click("#undo");
  await page.waitForSelector("#empty:not([hidden])");
  await page.click("#redo");
  await page.waitForSelector("#two-axes:not([hidden])");
  check("opening a file can be undone", (await page.locator("#list li").count()) === 2);
  check("traces that measure different things are offered an axis each", (await page.inputValue("#norm")) === "max" && (await words()).includes("Normalised intensity"));
  await page.click("#two-axes");
  await settled();
  check("each axis has its title and its own numbers", (await words()).includes(">Absorbance<") && (await words()).includes(">PL intensity (a.u.)<") && (await page.inputValue("#norm")) === "none");
  await page.click("#writeup > summary");
  await settled();
  check("the caption says which axis is for what", (await caption()).includes("Right axis: emission."), await caption());
  await top();
  await step();

  // parts of the axes
  // what is typed is heard a moment after the box is left
  await page.fill("#y1", "2");
  await page.press("#y1", "Tab");
  await settled();
  await page.fill("#r1", "100000");
  await page.press("#r1", "Tab");
  await settled();
  check("a vertical axis runs as far as was typed", (await words()).includes(">2.0<") && (await page.inputValue("#y0")) === "0" && (await page.getAttribute("#y1", "placeholder")) === "2");
  await drag("#paper", [0.4, 0.3], [0.7, 0.7], true);
  const box = await page.evaluate(() => ["x0", "x1", "y0", "y1", "r0", "r1"].map((id) => Number(document.getElementById(id).value)));
  check("Shift and dragging zooms in on a box, on both axes", box[1] - box[0] < 250 && box[2] > 0.2 && box[3] < 1.6 && Math.abs(box[2] / 2 - box[4] / 1e5) < 0.01 && Math.abs(box[3] / 2 - box[5] / 1e5) < 0.01, box.join(" "));
  await page.dblclick("#paper", { position: { x: 300, y: 200 } });
  check("a double click shows everything again", (await page.inputValue("#x0")) === "" && (await page.inputValue("#y1")) === "" && (await page.inputValue("#r1")) === "");
  await step();

  // the details of the axes
  await page.click("#settings summary");
  await page.selectOption("#above", "eV");
  check("a second scale goes along the top", (await words()).includes(">Photon energy (eV)<"));
  await page.locator("#unit button", { hasText: "eV" }).click();
  check("it takes over the unit that the axis had", (await page.inputValue("#above")) === "nm" && (await words()).includes(">Wavelength (nm)<"));
  await page.locator("#unit button", { hasText: "nm" }).click();
  await page.fill("#xstep", "50");
  await page.press("#xstep", "Enter");
  check("numbers stand where they are wanted", /text-anchor="middle">450</.test(await figure()) && /text-anchor="middle">750</.test(await figure()));
  await page.fill("#xstep", "");
  await page.fill("#g0", "680");
  await page.press("#g0", "Tab");
  check("half of a gap waits for the other half", (await page.inputValue("#g0")) === "680" && !(await caption()).includes("omitted"));
  await page.fill("#g1", "760");
  await page.press("#g1", "Tab");
  await settled();
  check("a part of the axis can be left out", !/>7[05]0</.test(await words()) && (await caption()).includes("The range from 680 to 760 nm is omitted."), await caption());
  await page.fill("#g0", "");
  await page.fill("#g1", "");
  await page.press("#g1", "Tab");
  await page.selectOption("#above", "");
  await page.locator("#rlabel").fill("Counts ");
  await page.locator('#symbols button[aria-label="lambda"]').click();
  await page.locator('#symbols button[aria-label="Subscript"]').click();
  await page.keyboard.type("em");
  await page.keyboard.press("Enter");
  check("symbols go where one was typing", (await page.inputValue("#rlabel")) === "Counts \u03bb_{em}" && (await words()).includes("Counts \u03bbem"));
  await page.fill("#rlabel", "");
  await page.selectOption("#frame", "axes");
  await page.check("#grid");
  await step();

  // how the traces are drawn
  await page.locator("#list [data-look]").nth(1).click();
  const look = page.locator(".look");
  await look.locator("select").first().selectOption("dotted");
  await look.locator("input[type=number]").fill("2.5");
  await look.getByText("Tint the area").click();
  check("a trace has a line of its own", /stroke-width="2\.5" stroke-dasharray/.test(await figure()) && (await figure()).includes("fill-opacity"));
  await look.locator('[aria-label^="Move"][aria-label$="up"]').click();
  check("traces change places in the list and the key", (await page.locator("#list .name").first().inputValue()) === "made up (PL intensity)" && (await words()).indexOf(">made up (PL intensity)") < (await words()).indexOf(">made up (Absorbance)"));
  await look.getByText("Left axis").click();
  check("a trace moves to the other axis", (await page.locator("#two-axes").innerText()) === "Use two vertical axes");
  await page.click("#two-axes");
  await page.selectOption("#colors", "heat");
  await page.selectOption("#colors", "distinct");
  await step();

  // notes
  const kind = (k) => page.locator("#note-kinds button", { hasText: k }).click();
  await kind("Arrow");
  await page.keyboard.type("PL at 590 nm");
  await kind("Shaded part");
  check("a shaded part without a name is explained in the caption", (await caption()).includes("The shaded area marks [what it marks]."));
  await kind("Vertical line");
  await page.keyboard.type("laser");
  await page.locator("#note-list li").last().locator("input[type=number]").fill("480");
  await page.keyboard.press("Tab");
  await kind("Text");
  await page.keyboard.type("dots_{2}");
  check("notes are drawn on the figure", (await words()).includes("PL at 590 nm") && (await words()).includes(">laser<") && (await words()).includes("dots2"));
  await top();
  await settled();
  const grip = page.locator(".grip.words");
  const before = await grip.boundingBox();
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(before.x - 50, before.y + 60, { steps: 4 });
  await page.mouse.up();
  await grip.focus();
  await page.keyboard.press("Shift+ArrowRight");
  await settled();
  const after = await grip.boundingBox();
  check("a note is dragged and moved with the keys", after.x < before.x - 20 && after.y > before.y + 40, `${after.x - before.x} ${after.y - before.y}`);
  const pointed = await figure();
  await page.locator("#unit button", { hasText: "eV" }).click();
  await page.locator("#unit button", { hasText: "nm" }).click();
  await page.selectOption("#norm", "max");
  await page.selectOption("#norm", "none");
  const back = await grip.boundingBox();
  check("notes stay with the data in another unit", Math.abs(back.x - after.x) < 2 && Math.abs(back.y - after.y) < 2 && (await figure()) === pointed, `${back.x - after.x} ${back.y - after.y}`);
  await page.screenshot({ path: join(pictures, "styling.png"), fullPage: true });
  await step();
  const styled = await figure();
  await page.locator(".grip.words").focus();
  await page.keyboard.press("Delete");
  check("Delete removes a note", !(await words()).includes("dots2"));
  await step();
  await page.keyboard.press("Control+z");
  await settled(400);
  check("Ctrl+Z brings it back", (await figure()) === styled);
  await page.keyboard.press("Control+y");
  await settled(400);
  check("Ctrl+Y takes it away again", !(await words()).includes("dots2"));
  await page.click("#undo");
  await settled(400);
  check("so do the buttons", (await figure()) === styled && !(await page.locator("#redo").isDisabled()));

  // what was typed into the text is a step of its own
  const methods = page.locator('#writeup .text[aria-label="Methods"]');
  const typed = async () => (await methods.innerText()).includes("The slits were 5 nm wide.") && (await page.locator("#writeup").evaluate((d) => d.open));
  await methods.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" The slits were 5 nm wide.");
  await page.click("#grid");
  await step();
  const other = await figure();
  await page.click("#undo");
  await settled(400);
  check("undo leaves the text that was typed before the last change", other !== styled && (await figure()) === styled && (await typed()), (await methods.innerText()).slice(-60));
  await page.click('#writeup button:text-is("Write it again"):visible');
  await step();
  const again = await typed();
  await page.click("#undo");
  await settled(400);
  check("and brings it back when it was thrown away", !again && (await typed()));
  await page.click("#undo");
  await settled(400);
  check("before it is taken back itself", !(await typed()) && (await figure()) === styled);

  // insets
  await page.click("#add-inset");
  await settled();
  check("an inset starts as a small copy, without the notes", (await page.locator("#hint").innerText()).startsWith("This is the inset") && !(await words()).includes("laser"));
  await page.fill("#g0", "440");
  await page.press("#g0", "Tab");
  await page.fill("#g1", "480");
  await page.press("#g1", "Tab");
  await settled();
  check("an inset has an axis of its own", (await page.inputValue("#g0")) === "440" && (await page.inputValue("#g1")) === "480" && (await caption()).includes("440 to 480 nm is omitted"));
  await page.fill("#g0", "");
  await page.fill("#g1", "");
  await page.press("#g1", "Tab");
  await top();
  await drag("#paper", [0.45, 0.5], [0.75, 0.5]);
  await page.locator("#panels .segments button", { hasText: "Whole figure" }).click();
  await settled();
  const part = await caption();
  check("the caption says what it shows", /The inset shows the range from \d+(\.\d+)? to \d+(\.\d+)? nm\./.test(part), part);
  await page.mouse.move(5, 5);
  const inset = page.locator(".grip.inset");
  const was = await inset.boundingBox();
  await inset.focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press("-");
  // without a place of its own it may have gone to a better one
  const mid = await inset.boundingBox();
  await drag(".grip.inset", [0.5, 0.5], [0.2, 0.8]);
  const now = await inset.boundingBox();
  check("it is made smaller and dragged to another place", mid.width < was.width && now.width === mid.width && now.x < mid.x - 0.2 * mid.width, JSON.stringify([was, mid, now]));
  await page.screenshot({ path: join(pictures, "inset.png"), fullPage: true });
  await page.locator('#panel-list input[type=checkbox]').last().uncheck();
  check("it can stand beside the plot instead", (await caption()).startsWith("(a)") && (await page.locator(".grip.inset").count()) === 0);
  await page.locator('#panel-list input[type=checkbox]').last().check();
  check("and go back inside", (await page.locator(".grip.inset").count()) === 1);
  const all = await figure();

  // saving
  const save = async (id) => {
    const [d] = await Promise.all([page.waitForEvent("download"), page.click(id)]);
    return readFileSync(await d.path());
  };
  const tiffFile = await save("#tiff");
  const tag = (n) => {
    for (let i = 0; i < tiffFile.readUInt16LE(8); i++) if (tiffFile.readUInt16LE(10 + 12 * i) === n) return tiffFile.readUInt32LE(18 + 12 * i);
  };
  check("a TIFF has the size of the figure at 600 dpi", tiffFile.toString("latin1", 0, 2) === "II" && tag(256) === Math.round((8.3 / 2.54) * 600) && tiffFile.length > 20000, `${tag(256)} x ${tag(257)}, ${tiffFile.length} bytes`);
  const least = await page.evaluate(async (data) => {
    const picture = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))]));
    const g = Object.assign(document.createElement("canvas"), { width: picture.width, height: picture.height }).getContext("2d");
    g.drawImage(picture, 0, 0);
    const { data: all } = g.getImageData(0, 0, picture.width, picture.height);
    return all.reduce((low, v, i) => (i % 4 === 3 && v < low ? v : low), 255);
  }, (await save("#png")).toString("base64"));
  check("no dot of a PNG is see-through, not even at its edge", least === 255, String(least));
  const csv = (await save("#csv")).toString("utf8");
  check("the table names the inset and both axes", csv.includes("inset: made up (Absorbance)") && csv.split("\r\n")[1].includes("PL intensity (a.u.)") && csv.split("\r\n")[1].includes("Absorbance"), csv.split("\r\n").slice(0, 2).join(" / "));
  const work = await save("#work");
  await page.click("#looks > summary");
  await page.click("#looks input[type=text]");
  await page.keyboard.type("Thesis");
  await page.keyboard.press("Enter");
  check("a look is kept", (await page.locator("#looks li").innerText()).includes("Thesis"));
  await page.reload();
  await give("work.quantaplot", work);
  await page.waitForSelector(".grip.inset");
  await settled();
  check("saved work comes back as it was", (await figure()) === all);
  await page.locator("#panels .segments button").nth(1).click();
  check("with its notes and axes", (await words()).includes("laser") && (await words()).includes("PL intensity (a.u.)") && (await page.locator("#note-list li").count()) === 4);

  // the same look for other data
  await page.reload();
  await give("other.csv", csvOf({ "Wavelength (nm)": nm, "PL intensity": nm.map((x) => (100 * bell(x, 640, 20)).toFixed(2)), "PL intensity 2": nm.map((x) => (90 * bell(x, 660, 20)).toFixed(2)) }));
  await page.waitForSelector("#figure svg");
  await page.click("#looks > summary");
  await page.click('#looks button[aria-label="Use the style Thesis"]');
  check("a look is used for other data", (await page.inputValue("#frame")) === "axes" && (await page.isChecked("#grid")) && /stroke-width="2\.5" stroke-dasharray/.test(await figure()));
  await page.click('#looks button[aria-label="Remove the style Thesis"]');
  check("and is removed", (await page.locator("#looks li").count()) === 0);
  await page.selectOption("#size", "8.9");
  check("letters fit what a journal asks for", (await page.inputValue("#font")) === "7");
  // on an iPad, a canvas with more points than this stays empty
  await page.evaluate(() => {
    const { prototype: p } = CanvasRenderingContext2D;
    const read = p.getImageData;
    p.getImageData = function (x, y, w, h) {
      return this.canvas.width * this.canvas.height > 1e6 ? new ImageData(w, h) : read.call(this, x, y, w, h);
    };
  });
  await page.click("#tiff");
  await page.waitForFunction(() => document.querySelector("#saved").textContent);
  check("a figure that the browser can't draw isn't saved as a white one", (await page.locator("#saved").innerText()).startsWith("That didn't work: the figure has more dots"), await page.locator("#saved").innerText());

  // a micrograph inside a plot, and a plot of a tool with the spectrum inside it
  page = await open();
  await showExample(page);
  await page.locator("#tabs button", { hasText: "Micrographs" }).click();
  await page.click("#add-inset");
  await settled(300);
  await page.locator("#panels .segments button", { hasText: "Whole figure" }).click();
  await settled(300);
  check("a micrograph has another one inside it", /Scale bar, 20 nm\. Inset: .*Scale bar, 2 nm\./.test(await page.evaluate(() => document.querySelector("#writeup").open = true).then(caption)), await caption());
  await page.click("#clear");
  await showExample(page);
  await press(page)("Band gap");
  await page.click("#add-inset");
  await settled(300);
  check("a band gap plot has its spectrum inside it", (await words()).includes("Wavelength (nm)"));
  await page.locator("#panels .segments button", { hasText: "Main plot" }).click();
  await settled(300);
  check("and stays as it was", (await words()).includes("Photon energy (eV)"));

  await page.emulateMedia({ colorScheme: "dark" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator("#list [data-look]").first().click();
  for (const s of await page.locator("#settings summary").all()) await s.click();
  check("all of this fits on a phone", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: join(pictures, "phone-styling.png"), fullPage: true });
}

/** Notes on pictures, boxes and circles, and the part of a picture that another panel shows. */
async function marking() {
  const page = await open();
  const settled = (ms = 150) => page.evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);
  const figure = () => page.locator("#figure svg").innerHTML();
  const words = async () => (await figure()).replace(/<title>.*?<\/title>/, "").replace(/<tspan[^>]*>|<\/tspan>/g, "");
  const caption = async () => (await page.locator("#writeup .text").first().innerText()).replace(/\s+/g, " ");
  const kind = (k) => page.locator("#note-kinds button", { hasText: k }).click();
  const top = () => page.evaluate(() => scrollTo(0, 0));
  const list = rows(6, 6, 80, (i) => 30 + (i % 4));
  const m = balls(480, 480, list);
  await page.setInputFiles("#file", { name: "grid.dm3", mimeType: "", buffer: Buffer.from(dm(dmPicture(480, 480, [...m.data], 0.25, "nm", { Voltage: 200000 }))) });
  await page.waitForSelector("#pictures li");
  await page.evaluate(() => (document.querySelector("#writeup").open = true));
  check("a picture takes text, arrows, boxes and circles", (await page.locator("#note-kinds button:visible").allInnerTexts()).join() === "Text,Arrow,Box,Circle");
  await kind("Circle");
  check("a circle without a name is explained in the caption", (await caption()).includes("The circle marks [what it marks]."), await caption());
  await page.keyboard.type("twin");
  await kind("Arrow");
  await kind("Text");
  await page.keyboard.type("ZnS shell");
  await settled();
  const pt = () => page.locator("#note-list .more span").last().innerText();
  const small = await pt();
  await page.fill("#font", "14");
  await page.press("#font", "Enter");
  await settled();
  check("the list says how large the letters of a note are, also when those of the figure change", parseFloat(await pt()) > 1.5 * parseFloat(small) && (await page.locator("#hint").innerText()).length > 20, `${small}, ${await pt()}`);
  await page.fill("#font", "8");
  await page.press("#font", "Enter");
  await settled();
  const twice = () => page.evaluate(() => [...document.querySelectorAll("[id]")].map((e) => e.id).filter((id, i, all) => all.indexOf(id) !== i));
  check("no two things on the page have the same id", (await twice()).length === 0, (await twice()).join());
  check("they are bright with a dark rim", (await words()).includes(">twin<") && (await figure()).includes('fill="#ffffff"') && (await words()).includes("ZnS shell") && (await caption()).includes("The arrow marks [what it marks]."));
  await top();
  // the circle by its lower right corner
  const drag = async (selector, dx, dy) => {
    const b = await page.locator(selector).first().boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 + dx / 2, b.y + b.height / 2 + dy / 2);
    await page.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2 + dy);
    await page.mouse.up();
    await settled();
  };
  const ellipse = async () => /M[-\d.]+ [-\d.]+a([\d.]+) ([\d.]+)/.exec(await figure())?.slice(1).map(Number);
  const was = await ellipse();
  await drag('.grip[aria-label*="twin"][aria-label*="a corner"] >> nth=1', 60, 20);
  const now = await ellipse();
  check("a circle is stretched by its corners", now[0] > was[0] + 5 && now[1] > was[1] + 1 && now[0] - was[0] > now[1] - was[1], `${was} to ${now}`);
  await page.screenshot({ path: join(pictures, "marks.png"), fullPage: true });

  // notes stay on what they mark when the picture is moved
  const place = async (t) => {
    const b = await page.locator(`.grip.words[aria-label*="${t}"]`).boundingBox();
    const p = await page.locator("#paper").boundingBox();
    return [(b.x + b.width / 2 - p.x) / p.width, (b.y + b.height / 2 - p.y) / p.height];
  };
  const first = await place("ZnS");
  await page.locator("#styling .segments button", { hasText: "+" }).click();
  await settled();
  const nearer = await place("ZnS");
  check("notes stay on their place when the picture is zoomed", Math.abs((nearer[0] - 0.5) / 1.5 - (first[0] - 0.5)) < 0.01 && Math.abs((nearer[1] - 0.5) / 1.5 - (first[1] - 0.5)) < 0.01, `${first} to ${nearer}`);
  await page.locator("#styling .segments button", { hasText: "+" }).click();
  await page.locator("#styling .segments button", { hasText: "+" }).click();
  await settled();
  check("and go out of view with it", !(await words()).includes("ZnS shell"));
  await page.locator("#styling .segments button", { hasText: "All" }).click();

  // an inset that shows a part of the same picture
  await page.click("#add-inset");
  await settled(300);
  check("a new inset has no notes", (await page.locator("#note-list li").count()) === 0);
  for (let i = 0; i < 3; i++) await page.locator("#styling .segments button", { hasText: "+" }).click();
  await settled();
  check("and offers to mark its place", await page.getByText("Mark this part in the other panel").isVisible());
  await page.locator("#panels .segments button", { hasText: "Whole figure" }).click();
  await settled(300);
  check("the part that an inset shows is marked on the picture", /stroke="#ffffff"[^>]*stroke-dasharray/.test(await figure()) && (await caption()).includes("The dashed box marks this part."), await caption());
  await page.screenshot({ path: join(pictures, "marked-part.png"), fullPage: true });
  await page.locator("#panel-list input[type=checkbox]").first().uncheck();
  await settled(300);
  check("so is that of a panel beside it, with its letter", (await caption()).includes("The dashed box in (a) marks this part.") && ((await words()).match(/>b</g) ?? []).length === 3, await caption());
  await page.screenshot({ path: join(pictures, "marked-panel.png"), fullPage: true });
  await page.locator("#panels .segments button", { hasText: "b" }).last().click();
  await page.getByText("Mark this part in the other panel").click();
  await page.locator("#panels .segments button", { hasText: "Whole figure" }).click();
  await settled(300);
  check("unless it shouldn't be", !(await caption()).includes("dashed box"));

  // saved and opened again
  const [file] = await Promise.all([page.waitForEvent("download"), page.click("#work")]);
  const saved = readFileSync(await file.path());
  await page.click("#clear");
  await page.setInputFiles("#file", { name: "work.quanta", mimeType: "", buffer: saved });
  await page.waitForFunction(() => document.querySelector("#figure")?.innerHTML.includes("twin"));
  check("notes on pictures are in saved work", (await words()).includes("ZnS shell") && !(await caption()).includes("dashed box"));

  // the same on a plot
  await page.click("#clear");
  await showExample(page);
  await page.waitForSelector("#figure svg");
  await kind("Box");
  await page.keyboard.type("first transition");
  await settled();
  check("a plot takes boxes too", (await words()).includes("first transition") && (await page.locator('.grip[aria-label*="a corner"]').count()) === 4 && (await page.locator("#note-kinds button:visible").count()) === 7);
  await page.screenshot({ path: join(pictures, "box.png"), fullPage: true });

  // a tool that draws a plot of its own has another axis, where the notes of the spectra have no place
  await page.click("#clear");
  const dye = (x, c) => c * 0.04 * Math.exp(-(((x - 520) / 30) ** 2));
  const wave = Array.from({ length: 251 }, (_, i) => 400 + i);
  const text = [`Wavelength (nm),${[2, 5, 10, 20].map((c) => `${c} uM`).join()}`, ...wave.map((x) => [x, ...[2, 5, 10, 20].map((c) => dye(x, c).toFixed(5))].join())].join("\n");
  await page.setInputFiles("#file", { name: "standards.csv", mimeType: "text/csv", buffer: Buffer.from(text) });
  await page.waitForSelector("#figure svg");
  await kind("Vertical line");
  const listed = () => page.locator("#note-list li").count();
  const ends = () => page.locator("#x0, #x1").evaluateAll((l) => l.map((i) => Number(i.placeholder)));
  const at = [await listed(), ...(await ends())];
  await press(page)("Series");
  await settled();
  const on = [await listed(), ...(await ends())];
  await press(page)("Series");
  await settled();
  const again = [await listed(), ...(await ends())];
  check("notes on spectra stay there while a tool shows a plot of its own", at.join() === "1,400,650" && on[0] === 0 && on[2] > 20 && on[2] < 25 && again.join() === at.join(), [at, on, again].map((q) => q.join(" ")).join("; "));
}

/** What somebody works on, and the tools that go with it. */
async function areas() {
  const context = await browser.newContext(WINDOW);
  const page = await open(context, true);
  const names = (where) => page.locator(`${where} button`).allInnerTexts().then((l) => l.map((t) => t.split("\n")[0]).join());
  const fold = page.locator("#more-tools summary");
  const settled = () => page.evaluate(() => new Promise((r) => setTimeout(r, 200)));
  const spectrum = Buffer.from(["Wavelength (nm),Dye", ...Array.from({ length: 301 }, (_, i) => `${400 + i},${(0.4 * bell(400 + i, 520, 60)).toFixed(5)}`)].join("\n"));
  await page.setInputFiles("#file", { name: "dye.csv", mimeType: "text/csv", buffer: spectrum });
  await page.waitForSelector("#figure svg");
  await page.locator("#list li select").first().selectOption("absorption");
  await settled();
  check("an absorption spectrum has the tools for everybody", (await names("#tools")) === "Peaks,Fit bands,Fit a formula,Series,Map and 3D", await names("#tools"));
  check("and the page names the others", (await fold.innerText()) === "More tools (Stokes shift, Band gap, Dot size, Quantum yield, g-factor, Energy transfer)", await fold.innerText());
  await fold.click();
  await page.locator("#more-tools button", { hasText: "Dot size" }).click();
  await settled();
  check("one of those opens at a press, and stays with the others", (await names("#tools")).includes("Dot size") && (await page.locator('#tools [aria-pressed="true"]').innerText()).startsWith("Dot size") && !(await page.locator("#more-tools").getAttribute("open")) && !(await fold.innerText()).includes("Dot size"), `${await names("#tools")}; ${await fold.innerText()}`);
  for (const [kind, has] of [["emission", "Quantum yield"], ["cd", "g-factor"], ["reflectance", "Band gap"]]) {
    await page.locator("#list li select").first().selectOption(kind);
    await settled();
    check(`data of the kind ${kind} ask for ${has}`, (await names("#tools")).includes(has), await names("#tools"));
  }
  await page.locator("#list li select").first().selectOption("absorption");
  await settled();
  const before = await page.locator("#answer").innerText();
  await fold.click();
  await page.getByLabel("Semiconductors and photocatalysts").last().check();
  await settled();
  check("a field that is ticked brings its tools, and no answer changes", (await names("#tools")).includes("Band gap") && (await page.locator("#answer").innerText()) === before, await names("#tools"));
  check("the keyboard stays on the box", await page.evaluate(() => document.activeElement.matches("#more-tools input")));
  await page.getByLabel("Quantum dots").last().check();
  await settled();
  check("with quantum dots ticked every tool stands there", (await names("#tools")) === "Peaks,Fit bands,Stokes shift,Band gap,Dot size,Quantum yield,g-factor,Fit a formula,Series,Energy transfer,Map and 3D", await names("#tools"));
  check("and the fold holds only the fields", (await fold.innerText()) === "Tools for your field" && !(await page.locator("#more-tools button").count()), await fold.innerText());
  await page.getByLabel("Quantum dots").last().uncheck();
  await settled();
  check("without the tick, those that weren\u2019t opened go back", (await names("#more-tools")) === "Stokes shift,Quantum yield,g-factor,Energy transfer", await names("#more-tools"));
  // on the next visit, in the same browser
  const later = await open(context, true);
  check("the start page knows it on the next visit", (await later.locator("#areas input").evaluateAll((l) => l.map((i) => i.checked).join())) === "false,false,false,true,false");
  await later.getByLabel("Quantum dots").first().check();
  await later.getByLabel("Semiconductors and photocatalysts").first().uncheck();
  check("and it can be changed there", (await later.evaluate(() => localStorage.getItem("quantaplot-areas"))) === "dots");
  await later.getByLabel("Quantum dots").first().uncheck();
  check("with nothing ticked, nothing is kept", (await later.evaluate(() => localStorage.getItem("quantaplot-areas"))) === null);
  await showExample(later, '#examples [data-of="nmr"]');
  check("data that no field has tools for have no such fold", await later.locator("#more-tools").isHidden());
  await context.close();
}

/** Bar charts from tables that were typed, pasted or made by a tool. */
async function bars() {
  const page = await open();
  const settled = (ms = 150) => page.evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);
  const figure = () => page.locator("#figure svg").innerHTML();
  const caption = async () => (await page.locator("#writeup .text").first().innerText()).replace(/\s+/g, " ");
  const names = () => page.locator("#list .name").evaluateAll((l) => l.map((i) => i.value));
  const cells = () => page.locator("table.cells tr").evaluateAll((l) => l.map((r) => [...r.querySelectorAll("input")].map((i) => i.value).join("|")).join(" / "));
  const at = () => page.evaluate(() => document.activeElement.dataset.at);
  const count = async () => ((await figure()).match(/<path class="bars" d="([^"]+)"/g) ?? []).join("").split("M").length - 1;
  const paste = async (text, into) => {
    await page.evaluate(([t, box]) => {
      const d = new DataTransfer();
      d.setData("text/plain", t);
      (box ? document.querySelector(`[data-at="${box}"]`) : document.body).dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true }));
    }, [text, into]);
    await settled(300);
  };

  // typed from nothing
  await page.click("#to-bars");
  await page.keyboard.type("Hexane\nToluene\nTHF");
  check("typing goes down the names", (await at()) === "2 -1" && (await cells()) === "|Series 1 / Hexane| / Toluene| / THF|", `${await at()} ${await cells()}`);
  await page.locator('[data-at="0 0"]').click();
  await page.keyboard.type("52; 55; 49\n61\nabc");
  await settled();
  check("repeats and values become bars", (await count()) === 2 && (await figure()).includes(">Toluene<") && (await figure()).includes('class="dots"'), String(await count()));
  check("what is no number is pointed out", (await page.locator('[aria-invalid="true"]').count()) === 1);
  await page.keyboard.press("Control+a");
  await page.keyboard.type("33");
  await page.keyboard.press("Tab");
  await page.locator('[data-at="-1 -1"]').fill("Solvent");
  await page.getByPlaceholder("such as Quantum yield (%)").fill("Quantum yield (%)");
  await page.locator("#cells button", { hasText: "+ Series" }).click();
  await settled();
  check("a button works while a name is being typed", (await at()) === "-1 1" && (await names()).length === 2, `${await at()} ${await names()}`);
  await page.keyboard.type("Second");
  await paste("20\t21\n30\t31\n40\t41\n50\t51", "0 1");
  check("a block of cells makes the table larger", (await cells()) === "Solvent|Series 1|Second|Series 3 / Hexane|52; 55; 49|20|21 / Toluene|61|30|31 / THF|33|40|41 / Sample 4||50|51", await cells());
  await page.evaluate(() => (document.querySelector("#writeup").open = true));
  await settled(500); // each step that can be undone takes a moment
  await page.locator('#cells [aria-label="Remove Series 3"]').click();
  await page.locator('#cells [aria-label="Remove Sample 4"]').click();
  await settled();
  check("the caption says what the bars are", (await caption()).startsWith("Quantum yield for each solvent. The bars are means of one to three measurements, and the error bars show the standard deviation."), await caption());
  await settled(500);
  await page.click("#undo");
  await settled();
  check("a row comes back", (await cells()).includes("Sample 4"), await cells());
  await page.click("#redo");
  await page.locator("#cells button", { hasText: "Swap" }).click();
  await settled();
  check("rows and columns change places", (await cells()) === "|Hexane|Toluene|THF / Series 1|52; 55; 49|61|33 / Second|20|30|40", await cells());
  await settled(500);
  await page.click("#undo");
  await settled();
  await page.locator("#cells button", { hasText: "Swap" }).click();
  await settled();
  check("and in the same way after Undo", (await cells()).startsWith("|Hexane|Toluene|THF / Series 1"), await cells());
  await page.locator("#cells button", { hasText: "Swap" }).click();
  check("and back", (await cells()).startsWith("Solvent|Series 1|Second / Hexane"), await cells());
  await page.screenshot({ path: join(pictures, "bars-typed.png"), fullPage: true });

  // the ways of drawing them
  const height = () => page.locator("#y1").getAttribute("placeholder").then(Number);
  await page.selectOption("#bars-as", "stack");
  await settled();
  check("stacked bars reach the sum", (await height()) > 91, String(await height()));
  await page.selectOption("#bars-as", "share");
  await settled();
  check("or all 100%", (await figure()).includes(">Share (%)<") && (await caption()).includes("Each bar is normalised to 100%."), await caption());
  await page.selectOption("#bars-as", "line");
  await settled();
  check("points take the place of bars", (await count()) === 0 && (await caption()).includes("The points are means"));
  await page.selectOption("#bars-as", "group");
  await page.fill("#y0", "10");
  await page.keyboard.press("Tab");
  await settled();
  check("bars that don't start at zero come with a warning", (await page.locator("#note").innerText()).includes("start at zero"), await page.locator("#note").innerText());
  await page.fill("#y0", "");
  await page.keyboard.press("Tab");
  await page.check("#bars-values");
  await page.locator("#list [data-look]").first().click();
  await page.locator(".look select").first().selectOption("stripes");
  await settled();
  check("bars can be striped and have their values on them", (await figure()).includes("<pattern") && (await figure()).includes(">52<"));
  await page.evaluate(() => scrollTo(0, 0));
  const box = await page.locator("#paper").boundingBox();
  await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.5);
  check("the pointer reads a name", (await page.locator("#tip").innerText()).replace(/\s+/g, " ") === "Toluene Series 1 61 Second 30", await page.locator("#tip").innerText());

  // saved, and opened again
  const save = async (button) => {
    const [file] = await Promise.all([page.waitForEvent("download"), page.click(button)]);
    return readFileSync(await file.path());
  };
  const [csv, work, before] = [await save("#csv"), await save("#work"), await cells()];
  await page.click("#clear");
  await page.setInputFiles("#file", { name: "work.quanta", mimeType: "", buffer: work });
  await page.waitForSelector("table.cells");
  check("saved work brings the table and its look back", (await cells()) === before && (await figure()).includes("<pattern"), await cells());
  await page.click("#clear");
  await page.setInputFiles("#file", { name: "chart.csv", mimeType: "", buffer: csv });
  await page.waitForSelector("table.cells");
  check("so do the numbers from the CSV file", (await cells()) === before, `${await cells()} and not ${before}`);

  // two things that were measured on the same samples
  await page.click("#clear");
  await paste("Sample\tQuantum yield (%)\tSD\tLifetime (ns)\tSD\nCore\t12\t2\t24\t3\nCore/shell\t61\t3\t210\t12\nGiant shell\t83\t2\t260\t9");
  await page.waitForSelector("#choose[open]");
  await page.locator("#choose .head input").check();
  check("a table of different things is asked about, with bars to look at", (await page.locator("#choose .preview rect").count()) === 6 && (await page.locator("#choose button[type=submit]").innerText()) === "Plot 2 series");
  await page.click("#choose button[type=submit]");
  await page.waitForSelector("table.cells");
  await settled();
  const said = () => page.locator("#note").innerText();
  const apart = await figure();
  await page.click("#two-axes");
  await settled();
  check("on one axis again, the page says that a yield and a lifetime can't be compared", (await figure()).includes(">Value<") && /different units/.test(await said()), await said());
  await page.click("#two-axes");
  await settled();
  check("a yield and a lifetime get an axis each by themselves", (await figure()) === apart && !/different units/.test(await said()) && (await figure()).includes(">Lifetime (ns)<") && (await caption()).includes("Quantum yield and lifetime for each sample.") && (await caption()).includes("Right axis: lifetime."), await caption());
  await page.screenshot({ path: join(pictures, "bars-axes.png"), fullPage: true });

  // beside a spectrum, and from the table of a tool
  await page.click("#add-panel");
  const nm = Array.from({ length: 301 }, (_, i) => 400 + i);
  const dots = (at) => nm.map((x) => (0.4 * Math.exp(-(((x - at) / 14) ** 2)) + 0.9 / (1 + Math.exp((x - at + 60) / 18))).toFixed(5));
  const [p, q, r] = [530, 560, 590].map(dots);
  await page.setInputFiles("#file", { name: "dots.csv", mimeType: "", buffer: Buffer.from(["Wavelength (nm),CdSe one,CdSe two,001", ...nm.map((x, i) => [x, p[i], q[i], r[i]].join(","))].join("\n")) });
  await settled(400);
  for (const s of await page.locator("#list li:visible select").all()) await s.selectOption("absorption");
  await page.locator("#panels .segments button", { hasText: "Whole figure" }).click();
  await settled(300);
  check("a chart and spectra stand side by side", (await page.locator("table.cells").count()) === 0 && (await figure()).includes("Wavelength") && (await figure()).includes("Giant shell"));
  await page.screenshot({ path: join(pictures, "bars-beside.png"), fullPage: true });
  await page.locator("#panels .segments button", { hasText: "b" }).last().click();
  await page.click('#tools button:text-is("Dot size")');
  await page.waitForSelector("#sizes");
  await page.locator("#measure button", { hasText: "Make a bar chart" }).click();
  await page.waitForSelector("#choose[open]");
  await page.locator("#choose li input").first().uncheck();
  await page.locator("#choose li input").nth(1).check();
  await page.click("#choose button[type=submit]");
  await page.waitForSelector("table.cells");
  check("the table of a tool becomes a chart, with the names as they are", (await figure()).includes("CdSe two") && (await figure()).includes(">001<") && (await names()).some((n) => n.includes("iameter")), `${await names()}`);
  await page.screenshot({ path: join(pictures, "bars-tool.png"), fullPage: true });

  // a chart has no place for a name that only another one beside it had
  await page.click("#clear");
  await paste("Sample\tYield (%)\nBare\t20\nShelled\t60");
  await paste("Sample\tYield again (%)\nBare\t25\nShelled\t65\nAged\t5");
  for (const b of await page.locator("#list > li input[type=checkbox]").all()) await b.check();
  await settled();
  const both = await cells();
  await page.locator("#list > li input[type=checkbox]").nth(1).uncheck();
  await settled();
  check("a chart that is alone again has no empty places", both.endsWith("/ Aged||5") && (await figure()).includes(">Shelled<") && !(await figure()).includes(">Aged<") && !(await cells()).includes("Aged"), `${both}, then ${await cells()}`);
  await page.setViewportSize({ width: 390, height: 800 });
  await settled(300);
  check("the table fits on a phone", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}

/** PDF files: downloaded like any other, one page of the size of the drawing, with their text and font inside. */
async function printing(errors) {
  const page = await open();
  await page.evaluate(() => (window.print = () => (window.printed = true)));
  /** Press a button, and give what is in the file: its pages with their sizes in cm, fonts, pictures and words. */
  const made = async (button, name) => {
    const [d] = await Promise.all([page.waitForEvent("download"), page.click(button)]);
    const path = join(pictures, name);
    await d.saveAs(path);
    const bytes = readFileSync(path);
    const text = bytes.toString("latin1");
    const streams = [...text.matchAll(/(<<[^\n]*?\/Length (\d+) >>)\nstream\n/g)].map((m) => {
      const raw = bytes.subarray(m.index + m[0].length, m.index + m[0].length + Number(m[2]));
      return { dict: m[1], data: m[1].includes("/FlateDecode") && !m[1].includes("/Subtype /Image") ? inflateSync(raw).toString("latin1") : "" };
    });
    const count = (what) => text.split(what).length - 1;
    return {
      file: nameOf(d),
      sizes: [...text.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map((m) => [m[1], m[2]].map((v) => (Number(v) * 2.54) / 72)),
      fonts: count("/FontFile2"),
      images: count("/ColorSpace /Device") - count("/ShadingType"),
      masks: count("/ImageMask"),
      texts: streams.reduce((n, s) => n + (s.data.match(/^BT /gm) ?? []).length, 0),
      letters: streams.flatMap((s) => [...s.data.matchAll(/^<\w{4}> <(\w+)>$/gm)].map((m) => String.fromCharCode(...m[1].match(/.{4}/g).map((h) => parseInt(h, 16))))).join(""),
      kB: Math.round(bytes.length / 1024),
      path,
    };
  };
  const short = ({ letters, path, ...rest }) => JSON.stringify(rest);
  const near = (a, b) => Math.abs(a - b) < 0.01;
  await showExample(page);
  await page.waitForSelector("#figure svg");
  const plot = await made("#pdf", "plot.pdf");
  check("a figure is downloaded as one page of its own size, with its font", /^Spectra \S.*\.pdf$/.test(plot.file) && plot.sizes.length === 1 && near(plot.sizes[0][0], 8.3) && plot.fonts > 0 && plot.images === 0 && plot.kB < 100, short(plot));
  check("and nothing is printed", !(await page.evaluate(() => window.printed)) && (await page.locator("#saved").innerText()) === `Saved ${plot.file} to your downloads.`, await page.locator("#saved").innerText());
  check("its text stays text", plot.texts >= (await page.locator("#figure svg text").count()) && [..."Wavelength (nm)"].every((c) => plot.letters.includes(c)), `${plot.texts} pieces, ${plot.letters}`);
  // every kind of figure there is
  const kinds = await page.locator("#tabs button").allInnerTexts();
  const failures = [];
  for (const [i, kind] of kinds.entries()) {
    await page.locator("#tabs button").nth(i).click();
    await page.waitForTimeout(120);
    const p = await made("#pdf", `kind-${i}.pdf`).catch(async () => ({ sizes: [], said: await page.locator("#saved").innerText() }));
    if (p.sizes.length !== 1 || !p.fonts) failures.push(`${kind}: ${p.said ?? short(p)}`);
  }
  check("every kind of figure can be a PDF", kinds.length > 10 && !failures.length, failures.join(" | ") || `${kinds.length} kinds`);
  await page.locator("#tabs button").first().click();
  const name = page.locator("#list li:not(#region):not(.off) textarea.name").first();
  await name.fill("\u91cf\u5b50\u30c9\u30c3\u30c8 5 nm");
  await page.waitForFunction(() => document.querySelector("#figure svg").textContent.includes("\u91cf\u5b50"));
  const foreign = await made("#pdf", "foreign.pdf");
  check("letters that the font lacks are drawn, and can be searched for", foreign.masks > 0 && foreign.letters.includes("\u91cf\u5b50\u30c9\u30c3\u30c8"), short(foreign));
  await page.click("#add-panel");
  const m = balls(240, 240, rows(3, 3, 80, () => 30));
  await page.setInputFiles("#file", { name: "grid.dm3", mimeType: "", buffer: Buffer.from(dm(dmPicture(240, 240, [...m.data], 0.25, "nm", { Voltage: 200000 }))) });
  await page.waitForSelector("#pictures li");
  await page.locator("#panels .segments button", { hasText: "Whole figure" }).click();
  await page.waitForFunction(() => document.querySelector("#figure image"));
  const both = await made("#pdf", "panels.pdf");
  check("a figure of two columns with a picture does too", both.sizes.length === 1 && near(both.sizes[0][0], 17.1) && both.images === 1 && both.fonts > plot.fonts, short(both));
  await page.click('a[href="#chemistry"]');
  await page.fill("#equation", "2 H2 + O2 -> 2 H2O");
  const equation = await made('#page-chemistry button:text-is("PDF")', "equation.pdf");
  check("and so does an equation", equation.file === "equation.pdf" && equation.sizes.length === 1 && equation.sizes[0][1] < 1 && equation.fonts > 0, short(equation));
  await page.fill("#equation", "");
  await page.setInputFiles("#file", equation.path);
  check("which can be opened again to change it", await until(async () => (await page.locator("#equation").inputValue()) === "2 H2 + O2 -> 2 H2O"), await page.locator("#equation").inputValue());
  // without its font there is no file, but the page says why, and goes on
  const other = await open();
  await showExample(other, '#examples [data-of="infrared"]');
  const before = errors.length;
  await other.route("**/vendor/liberation/*", (r) => r.abort());
  await other.click("#pdf");
  check("the page says it when the font doesn\u2019t load", await until(async () => (await other.locator("#saved").innerText()).startsWith("That didn't work: the font for the PDF didn't load, so check your connection")), await other.locator("#saved").innerText());
  errors.splice(before, errors.length, ...errors.slice(before).filter((e) => !/ERR_FAILED/.test(e)));
  await other.unroute("**/vendor/liberation/*");
  const [d] = await Promise.all([other.waitForEvent("download"), other.click("#pdf")]);
  check("and it works once the connection is back", /^Infrared \S.*\.pdf$/.test(nameOf(d)), nameOf(d));
}

/** NMR spectra: folders of a spectrometer, the steps from the signal, signals, areas and amounts. */
async function nmr() {
  const page = await open();
  const press = (name) => page.click(`#tools button:text-is("${name}")`);
  // undo takes a step for what is done within a third of a second
  const settled = (ms = 450) => page.waitForTimeout(ms);
  const kind = (name) => page.click(`#tabs button:has-text("${name}")`);
  const words = () => page.locator("#nmr-text").innerText();
  const texts = () => page.evaluate(() => [...document.querySelectorAll("#figure svg text")].map((t) => t.textContent));
  const box = (what, at) => byLabel(page, `${what} the signal at ${at} ppm`);
  const caption = async () => {
    await page.evaluate(() => (document.querySelector("#writeup").open = true));
    await settled(100);
    return page.locator("#writeup .text").first().innerText();
  };

  await showExample(page);
  await kind("1H NMR");
  const at = await page.evaluate(() => [...document.querySelectorAll("#figure svg text")].filter((t) => /^[0-8]$/.test(t.textContent)).map((t) => [Number(t.textContent), t.getBoundingClientRect().x]).sort((a, b) => a[0] - b[0]));
  check("shifts run from the right to the left", at.length > 3 && at.every((p, i) => !i || p[1] < at[i - 1][1]), JSON.stringify(at));
  await press("Signals");
  const ester = "7.86 (d, J = 8.7 Hz, 2H), 6.63 (d, J = 8.7 Hz, 2H), 4.31 (q, J = 7.1 Hz, 2H), 4.04 (br s, 2H), 1.36 (t, J = 7.1 Hz, 3H).";
  check("the signals are written as for a paper", (await words()).endsWith(ester), await words());
  check("their areas are under the spectrum", (await page.locator("#figure .areas text").count()) === 5);
  check("the caption says so", (await caption()).includes("Numbers under the signals are integrals (H)."), await caption());
  await page.screenshot({ path: join(pictures, "nmr.png"), fullPage: true });
  await box("Integral in H of", "1.360").fill("6");
  await page.keyboard.press("Tab");
  await settled();
  check("one number of nuclei decides the others", (await words()).includes("7.86 (d, J = 8.7 Hz, 4H)") && (await page.locator("#measure").innerText()).includes("follow from the one that you typed"), await words());
  check("the next box has the cursor", await page.evaluate(() => document.activeElement?.dataset.key?.startsWith("note 1.3")));
  await page.keyboard.type("CH3");
  await page.keyboard.press("Tab");
  await settled();
  check("an assignment is in the text and on the figure", (await words()).includes("6H, CH3)") && (await texts()).includes("CH3"), await words());
  await box("Multiplicity of", "4.310").fill("m");
  await page.keyboard.press("Tab");
  await settled();
  check("a pattern can be typed", /4\.3\d\u20134\.2\d \(m, 4H\)/.test(await words()), await words());
  await box("Count", "4.040").uncheck();
  await settled();
  check("a signal can be left out", !(await words()).includes("4.04") && (await page.locator("#figure .areas text").count()) === 4);
  await page.click("#undo");
  await settled();
  check("and undo brings it back", (await words()).includes("4.04"));
  await page.click("#find-signals");
  await settled();
  check("the program can find them all again", (await words()).endsWith(ester), await words());
  await page.selectOption("select[aria-label='What to show on the figure']", "curves");
  await settled();
  check("lines can rise with the areas", (await page.locator("#figure .areas path").count()) > 5);
  await page.selectOption("select[aria-label='What dragging does']", "mark");
  check("the line under the figure says that dragging marks a signal", (await page.innerText("#hint")).includes("Dragging on the figure marks a signal."), await page.innerText("#hint"));
  const across = async (from, to) => {
    await page.evaluate(() => scrollTo(0, 0));
    const all = await page.evaluate(() => [...document.querySelectorAll("#figure svg text")].filter((t) => /^[08]$/.test(t.textContent)).map((t) => { const b = t.getBoundingClientRect(); return [Number(t.textContent), b.x + b.width / 2]; }));
    const [low, high] = [0, 8].map((v) => all.find((q) => q[0] === v)[1]);
    const x = (ppm) => low + ((high - low) * ppm) / 8;
    const b = await page.locator("#paper").boundingBox();
    await page.mouse.move(x(from), b.y + b.height * 0.4);
    await page.mouse.down();
    await page.mouse.move(x((from + to) / 2), b.y + b.height * 0.4);
    await page.mouse.move(x(to), b.y + b.height * 0.4);
    await page.mouse.up();
    await settled();
  };
  await across(7.4, 7.1);
  check("dragging marks a signal", (await words()).includes("7.26 (s"), await words());
  await page.selectOption("select[aria-label='What dragging does']", "zoom");
  await across(4.6, 3.8);
  const range = [Number(await page.inputValue("#x0")), Number(await page.inputValue("#x1"))].sort((a, b) => a - b);
  check("or zooms", Math.abs(range[0] - 3.8) < 0.05 && Math.abs(range[1] - 4.6) < 0.05, range.join(" to "));
  await page.locator("#paper").dblclick();
  await settled();

  await press("NMR peaks");
  await byLabel(page, "Name every peak on the figure").check();
  await settled();
  check("peaks have their shifts on the figure", (await texts()).filter((t) => /^\d\.\d\d$/.test(t)).length > 8 && (await caption()).includes("chemical shifts in ppm"));
  await page.screenshot({ path: join(pictures, "nmr-peaks.png"), fullPage: true });
  await press("Quantitative NMR");
  await page.selectOption("select[aria-label='Internal standard']", "Maleic acid");
  check("a standard brings its numbers along", (await byLabel(page, "Number of H in a molecule of the standard").inputValue()) === "2");
  await byLabel(page, "Signal of the sample").selectOption({ label: await byLabel(page, "Signal of the sample").locator("option", { hasText: "1.36" }).innerText() });
  await byLabel(page, "Number of H in a molecule of the sample").fill("3");
  await byLabel(page, "Signal of the standard").selectOption({ label: await byLabel(page, "Signal of the standard").locator("option", { hasText: "6.63" }).innerText() });
  await byLabel(page, "Concentration of the standard, in mmol/L").fill("5");
  await page.keyboard.press("Tab");
  await settled();
  const amounts = await page.locator("#answer").innerText();
  check("areas give a concentration", /Concentration\s+(4\.9\d*|5(\.0\d*)?|5\.1\d*) mmol\/L/.test(amounts), amounts.slice(0, 200));

  await kind("13C NMR");
  await press("Signals");
  await settled();
  check("carbon has shifts and no areas", (await words()).endsWith("166.8, 150.9, 131.6, 120.1, 113.8, 60.3, 14.4.") && (await texts()).includes("166.8") && (await page.locator("#figure .areas").count()) === 0 && (await page.locator('#tools button:text-is("Amounts")').count()) === 0, await words());
  await page.screenshot({ path: join(pictures, "nmr-carbon.png"), fullPage: true });

  await page.click("#add-panel");
  await page.screenshot({ path: join(pictures, "nmr-panel-new.png"), fullPage: true });
  await page.locator("#panels .segments button").nth(0).click();
  await settled();
  await page.screenshot({ path: join(pictures, "nmr-panels.png"), fullPage: true });

  // folders as a Bruker spectrometer leaves them, with spectra that are 0.04 ppm off
  const root = mkdtempSync(join(tmpdir(), "quantaplot-"));
  const off = 0.04;
  const sample = (n) => [{ ppm: 7.26 + off, n: 0.4 }, { ppm: 4.12 + off, n: 2, by: [[3, 7.1]] }, { ppm: 2.05 + off, n: 3 }, { ppm: 1.26 + off, n: 3, by: [[2, 7.1]] }, { ppm: 3.4 + off, n }];
  const folders = { "ligand/1": bruker(sample(1), { noise: 0.01, phase: 70, title: "Free ligand" }), "ligand/2": bruker(sample(0.3), { noise: 0.01, phase: 70, title: "On the dots" }), "ligand/3": bruker([{ ppm: 60.4, n: 1 }, { ppm: 14.2, n: 1 }, { ppm: 77.16, n: 1 }], { nucleus: "13C", mhz: 100.6, width: 24000, centre: 100, noise: 0.01, title: "Free ligand" }) };
  for (const [folder, files] of Object.entries(folders)) for (const [name, bytes] of Object.entries(files)) {
    const path = join(root, folder, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes);
  }
  await page.click("#clear");
  await page.setInputFiles("#folder", root);
  await page.waitForFunction(() => held() === 3);
  const names = () => page.locator("#list .name").evaluateAll((l) => l.map((i) => i.value));
  check("a folder opens with all its experiments", (await names()).join() === "Free ligand,On the dots" && (await page.locator("#others").innerText()).includes("C NMR"), `${(await names()).join()}, ${await page.locator("#others").innerText()}`);
  await settled();
  check("spectra are moved apart, with their names on them", (await texts()).filter((t) => t === "Free ligand" || t === "On the dots").length === 2 && (await page.locator("#stack").isChecked()));
  await press("Signals");
  await settled();
  check("the program says that the solvent isn't where it belongs", (await page.locator("#answer").innerText()).includes("CHCl3 seems to be at 7.300 ppm"), (await page.locator("#answer").innerText()).slice(0, 150));
  await page.click("#set-reference");
  await settled();
  check("and one button puts it there", (await words()).includes("4.12 (q, J = 7.1 Hz, 2H)") && (await page.locator("#set-reference").count()) === 0, await words());
  await page.click("#nmr-steps summary");
  await settled();
  const steps = () => page.locator("#nmr-steps").innerText();
  check("of several spectra, the page says which are off", (await steps()).includes("In 1 of the 2 spectra, CHCl3 isn\u2019t where it belongs. To put it there, it moves by \u22120.040 ppm."), (await steps()).slice(0, 500));
  await page.click("#place-each");
  await settled();
  check("and one button sets each to its own solvent", (await steps()).includes("Moved: both spectra, by \u22120.040 ppm.") && (await page.locator("#place-each").count()) === 0, (await steps()).slice(0, 500));
  await page.locator("#nmr-steps select[aria-label='Which spectrum to change']").selectOption({ index: 1 });
  await settled();
  check("the steps say how far it was moved", (await steps()).includes("Moved by \u22120.0400 ppm, with residual CHCl3 at 7.26 ppm"), (await steps()).slice(0, 400));
  const lowest = () => page.evaluate(() => Number([...document.querySelectorAll("#figure svg path")].flatMap((p) => (p.getAttribute("d").length > 2000 ? [p.getBBox()] : []))[0]?.height));
  const upright = await lowest();
  const slider = byLabel(page, "Zero-order phase, slider");
  await slider.focus();
  const before = Number(await slider.inputValue());
  for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowRight");
  await settled(500);
  check("the phase turns with a slider", Math.abs(Number(await byLabel(page, "Zero-order phase, in degrees").inputValue()) - before - 3) < 0.6);
  await page.click("#upside-down");
  await settled(500);
  await page.screenshot({ path: join(pictures, "nmr-steps.png"), fullPage: true });
  await page.click("#phase-again");
  await settled(500);
  check("and the program can find it again", Math.abs(Number(await slider.inputValue()) - before) < 0.6 && Math.abs((await lowest()) - upright) < 1);
  await byLabel(page, "Line broadening, in Hz").fill("3");
  await page.keyboard.press("Tab");
  await settled(600);
  check("lines can be made wider", (await page.locator("#answer").innerText()).match(/Line width\s+(3\.\d|4\.\d) Hz/) !== null, (await page.locator("#answer").innerText()).slice(-900, -600));
  await page.click("#undo");
  await settled(500);
  check("undo takes a step back", (await byLabel(page, "Line broadening, in Hz").inputValue()) === "0.3");
  const tall = () => page.evaluate(() => Math.max(...[...document.querySelectorAll("#figure svg path")].filter((p) => p.getAttribute("d").length > 2000).map((p) => p.getBBox().height)));
  await page.click("#taller");
  await page.click("#taller");
  await settled(500);
  check("taller peaks are cut off below the next spectrum", (await caption()).includes("tallest peaks are truncated"), await caption());
  await page.click("#shorter");
  await page.click("#shorter");
  await settled(500);
  const kept = await words();
  const work = await download(page, "#work");
  const csv = (await download(page, "#csv")).toString("utf8");
  check("the numbers go into a table", /ppm/.test(csv.slice(0, 200)) && csv.split("\n").length > 8000, csv.slice(0, 120));
  const methods = await page.locator("#writeup").innerText();
  check("the methods say what was done", ["Fourier transformed", "line broadening 0.3 Hz", "zg30", "residual CHCl3 at 7.26 ppm"].every((w) => methods.includes(w)), methods.slice(0, 900));
  await page.click("#clear");
  await page.setInputFiles("#file", { name: "work.json", mimeType: "", buffer: work });
  await page.waitForFunction(() => held() === 3);
  await settled(600);
  if (!(await page.locator("#nmr-text").count())) await press("Signals");
  check("saved work opens with its signals and its steps", (await words()) === kept, await words());
  check("and can still be treated again", (await page.locator("#nmr-steps").innerText()).includes("Process the spectrum"));
  await page.setViewportSize({ width: 390, height: 844 });
  check("it fits on a phone", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: join(pictures, "phone-nmr.png"), fullPage: true });
  await page.setViewportSize(WIDE);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.screenshot({ path: join(pictures, "dark-nmr.png"), fullPage: true });
}

/** What the lanes for maps use to look at a page. */
function onMaps(page) {
  const settled = (ms = 450) => page.waitForTimeout(ms);
  const press = (name) => page.click(`#tools button:text-is("${name}")`);
  const kind = async (name) => {
    await page.click(`#tabs button:text-is("${name}")`);
    await settled(100);
  };
  const texts = (where = "#figure svg") => page.evaluate((s) => [...document.querySelectorAll(`${s} text`)].map((t) => t.textContent.replace(/\u200b/g, "")), where);
  /** The colours of the lines, with how long their paths are. */
  const lines = () => page.locator("#figure .contours path").evaluateAll((l) => l.map((p) => [p.getAttribute("stroke"), p.getAttribute("d").length]));
  const words = () => page.locator("#cross-text").innerText();
  const ends = async () => Promise.all(["#x0", "#x1", "#y0", "#y1"].map((id) => page.inputValue(id)));
  /** Opens a tool unless it is open already. */
  const tool = async (name, id) => {
    if (!(await page.locator(id).count())) await press(name);
    await settled(200);
  };
  const row = (text) => page.locator("#list li").filter({ hasText: text });
  return { settled, press, kind, texts, lines, words, ends, row, tool };
}

/** Baselines, spikes, the detector and the inner filter effect, and yields from an integrating sphere. */
async function electrons() {
  let page = await open();
  let tool = press(page);
  const settled = (ms = 300) => page.evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);
  const texts = () => page.locator("#figure svg text").evaluateAll((l) => l.map((t) => t.textContent.replace(/\u200b/g, "").trim()));
  const answer = async () => (await page.locator("#answer").innerText()).replace(/\s+/g, " ");
  const cells = (table) => page.locator(`${table} tbody tr`).evaluateAll((l) => l.map((r) => [...r.children].map((c) => c.textContent.trim())));
  const named = async () => (await page.locator("#list li:not(#region):not(.off) textarea.name").evaluateAll((l) => l.map((b) => b.value)));
  const region = async (name) => {
    await page.locator("#region select").selectOption({ label: name });
    await settled();
  };
  const spots = () => page.evaluate(() => {
    const all = [...document.querySelectorAll("#figure svg text")].map((t) => ({ v: Number(t.textContent.trim() || NaN), b: t.getBoundingClientRect() })).filter((t) => t.v > 20 && t.v < 1300);
    const low = Math.max(...all.map((t) => t.b.top));
    return all.filter((t) => Math.abs(t.b.top - low) < 3).map((t) => ({ v: t.v, x: t.b.left + t.b.width / 2, y: t.b.top }));
  });
  const drag = async (a, b, up = 150) => {
    await page.locator("#paper").scrollIntoViewIfNeeded();
    const [p, q] = (await spots()).sort((m, n) => m.v - n.v);
    const at = (v) => p.x + ((q.x - p.x) * (v - p.v)) / (q.v - p.v);
    await page.mouse.move(at(a), p.y - up);
    await page.mouse.down();
    await page.mouse.move(at(b), p.y - up, { steps: 5 });
    await page.mouse.up();
    await settled();
  };
  const fill = async (box, value) => {
    await box.fill(value);
    await box.blur();
    await settled();
  };

  await showExample(page, '#examples [data-of="xps"]');
  await settled();
  const on = (await spots()).sort((m, n) => m.v - n.v);
  check("binding energies go up to the left", (await texts()).includes("Binding energy (eV)") && on.length > 3 && on[0].x > on.at(-1).x, JSON.stringify(on));
  check("one region of both samples is there at first", (await named()).join("|") === "TiO_{2}, Ti 2p|TiO_{2}, etched, Ti 2p", (await named()).join("|"));
  await region("O 1s");
  check("a menu shows another region of all samples", (await named()).join("|") === "TiO_{2}, O 1s|TiO_{2}, etched, O 1s" && (await page.locator("#region select").inputValue()) === "O 1s", (await named()).join("|"));
  await region("Survey");

  await tool("Elements");
  await settled();
  check("elements are suggested from a survey", /O 1s 532.*C 1s 287.*Ti 2p 460/.test(await answer()), (await answer()).slice(0, 500));
  await page.click('#answer button:has-text("Tick all")');
  await settled();
  const shown = await texts();
  check("and named on the figure", ["O 1s", "C 1s", "Ti 2p", "O KLL"].filter((t) => !shown.includes(t)).length === 0, (await texts()).join("|"));
  check("a charge is noticed", (await answer()).includes("the sample held a charge"), (await answer()).slice(-900));
  await region("Ti 2p");
  const away = (await texts()).includes("C 1s");
  await page.click("#show-spectrum");
  await settled();
  check("a survey that isn\u2019t on the figure is shown there with one click", !away && (await texts()).includes("C 1s") && (await page.locator("#region select").inputValue()) === "survey" && !(await page.locator("#show-spectrum").count()), `${away}, ${await page.locator("#region select").inputValue()}, ${(await texts()).join("|")}`);
  await tool("Elements");

  await region("Ti 2p");
  await page.click("#prepare > summary");
  await page.locator('[aria-label="Correct the charge with"]').selectOption({ index: 1 });
  await settled();
  check("which samples carbon from the air is no reference for is said", /polymers and carbons, whose own line lies elsewhere/.test(await page.locator("#prepare").innerText()));
  await page.locator("#prepare").screenshot({ path: join(pictures, "charge.png") });
  await settled();
  const remarks = async () => (await page.locator("#list .done").allInnerTexts()).join("|");
  check("the charge is found from C 1s, for every region of a sample", ((await remarks()).match(/Moved by \u22121\.6\d eV, for C 1s at 284\.8 eV/g) ?? []).length === 4 && ((await remarks()).match(/Moved by/g) ?? []).length === 8, await remarks());
  await page.click("#prepare > summary");

  await tool("Fit peaks");
  await settled(700);
  await page.locator("#measure select").first().selectOption({ label: "TiO2, etched, Ti 2p" });
  await settled(700);
  check("the program finds two states", /takes 2 states/.test(await answer()), (await answer()).slice(0, 300));
  // all regions of a kind are fitted in the same way, and what is wrong with the others is said too
  await page.locator("#measure select").first().selectOption({ label: "TiO2, Ti 2p" });
  await page.click("#fit-all");
  const doubts = async () => ((await page.locator("#others-doubts").count()) ? (await page.locator("#others-doubts").innerText()).replace(/\s+/g, " ") : "");
  check("a fit that is wrong for another sample is noticed there", await until(async () => /^TiO2, etched.*residuals run in waves/.test(await doubts())), await doubts());
  const copyAll = '#answer button:text-is("Copy the table")';
  const along = await copiedBy(page, copyAll);
  check("which goes with the table when it is copied", /\n\n(\[Check: .*\n)*\[Check: TiO2, etched.*residuals run in waves.*\]/.test(along["text/plain"]) && /background:yellow[^>]*>\[Check: TiO/.test(along["text/html"]), along["text/plain"].slice(-600));
  await page.locator("#measure select").first().selectOption({ label: "TiO2, etched, Ti 2p" });
  await settled(700);
  await page.check('[aria-label="Use 1 state"]');
  await settled(700);
  const own = (await copiedBy(page, copyAll))["text/plain"];
  check("with the name of its sample, also where that one is chosen", /\[Check: TiO2, etched, Ti 2p: .*residuals run in waves/.test(own), own.slice(-600));
  await page.check('[aria-label="Use 2 states"]');
  await settled(700);
  await page.click("#name-states");
  await settled();
  for (const [i, n] of [[0, "Ti^{3+}"], [1, "Ti^{4+}"]]) await fill(page.locator("#state-rows input[type=text]").nth(i), n);
  const share = async () => Number(/Ti3\+ [\d.]+ \u00b1 [\d.]+ eV [\d.]+ eV wide, ([\d.]+)/.exec(await answer())?.[1]);
  check("with the shares that they were made with", Math.abs((await share()) - 28.1) < 1.5, (await answer()).slice(0, 400));
  check("named on the figure, with the residuals below", (await texts()).includes("Ti3+") && (await texts()).includes("Ti4+") && (await texts()).includes("Shirley background") && (await texts()).some((t) => t.startsWith("Res.")), (await texts()).join("|"));
  await page.screenshot({ path: join(pictures, "states.png"), fullPage: true });
  const ends = async () => Promise.all(["Fit from", "Fit to"].map((l) => page.locator(`[aria-label="${l}"]`).inputValue()));
  const [before] = await ends();
  await drag(454.5, 467);
  const [from, to] = await ends();
  check("dragging sets the range to fit", Math.abs(from - 454.5) < 0.15 && Math.abs(to - 467) < 0.15, `${before}: ${from} ${to}`);
  await page.locator('[aria-label="Background"]').selectOption("tougaard");
  await settled(500);
  check("another background gives nearly the same", Math.abs((await share()) - 28.1) < 2 && (await texts()).includes("Tougaard background"), (await answer()).slice(0, 300));
  await page.locator('[aria-label="Background"]').selectOption("shirley");
  await settled(500);
  await page.click("#to-word");
  await settled(400);
  const written = async () => (await page.locator("#writeup").innerText()).replace(/\s+/g, " ");
  check("the caption says what is drawn", (await written()).includes("Ti 2p region of the X-ray photoelectron spectrum of simulated TiO2, etched, fitted with the components Ti3+ and Ti4+."), (await written()).slice(0, 700));
  check("the methods say what was held", /above a Shirley background with Gaussian\u2013Lorentzian product functions \(30% Lorentzian\).*constrained to a spin\u2013orbit splitting of 5\.75 eV and an area ratio of 2:1/.test(await written()), (await written()).slice(0, 2500));

  const table = await download(page, "#csv");
  const rows = table.toString("utf8").replace(/^\ufeff/, "").split(/\r?\n/);
  check("the table has the readings, the states and the residuals", /Ti3\+.*Ti4\+.*Fit.*Residuals/.test(rows[0]) && rows.length > 200, rows.slice(0, 2).join(" / "));
  const work = await download(page, "#work");

  await tool("Composition");
  await settled(500);
  const atoms = async () => Object.fromEntries((await cells("#atoms")).map((r) => [r[1], Number.parseFloat(r[5])]));
  const first = await atoms();
  check("the composition is the one the sample was made with", Math.abs(first["Ti 2p"] - 22) < 0.6 && Math.abs(first["O 1s"] - 52) < 0.6 && Math.abs(first["C 1s"] - 26) < 0.6, JSON.stringify(first));
  const all = await cells("#all-atoms");
  check("all samples are in one table", all.length === 2 && all[1][0] === "TiO2, etched" && Math.abs(Number.parseFloat(all[1][1]) - 32) < 1, JSON.stringify(all));
  await page.locator("#atoms input[type=checkbox]").nth(2).uncheck();
  await settled();
  const without = await atoms();
  check("a line can be left out", Math.abs(without["Ti 2p"] + without["O 1s"] - 100) < 0.11 && Math.abs(without["O 1s"] / without["Ti 2p"] - first["O 1s"] / first["Ti 2p"]) < 0.02, JSON.stringify(without));
  await page.locator("#atoms input[type=checkbox]").nth(2).check();
  await settled();
  await page.locator("#measure summary", { hasText: "Sensitivity factors" }).click();
  await fill(page.locator("#atom-factors"), "Ti 2p 2.001, O 1s 0.780, C 1s 0.278");
  check("the factors of an instrument can be typed", (await cells("#atoms")).map((r) => Number(r[4]).toFixed(2)).join() === "2.00,0.78,0.28", JSON.stringify(await cells("#atoms")));
  await fill(page.locator("#atom-factors"), "");
  await page.locator('[aria-label="Areas from"]').selectOption("survey");
  await settled(500);
  const wide = await atoms();
  check("a survey gives about the same", Math.abs(wide["Ti 2p"] - 22) < 3 && Math.abs(wide["C 1s"] - 26) < 3, JSON.stringify(wide));
  await page.screenshot({ path: join(pictures, "composition.png"), fullPage: true });
  await page.locator('[aria-label="Areas from"]').selectOption("regions");
  await settled();
  const quiet = await answer();
  await region("C 1s");
  for (const _ of all) {
    await page.locator("#list li:not(#region):not(.off) .remove").first().click();
    await settled(500);
  }
  check("an element that only the survey shows is named", !quiet.includes("survey also shows") && (await answer()).includes("The survey also shows C. It has no narrow region here, so it isn\u2019t counted"), (await answer()).slice(0, 900));
  await page.context().close();

  page = await open();
  tool = press(page);
  await page.setInputFiles("#file", { name: "etched.quantaplot", mimeType: "application/json", buffer: work });
  await page.waitForSelector("#figure svg");
  await settled(800);
  check("saved work comes back with its states and charge", Math.abs((await share()) - 28.1) < 2 && ((await remarks()).match(/Moved by/g) ?? []).length === 8, `${(await answer()).slice(0, 200)} ${await remarks()}`);
  await page.context().close();

  // a table with kinetic energies, whose X-rays aren't said, and two files of one sample
  page = await open();
  tool = press(page);
  const line = (at, high, from, kinetic) => Array.from({ length: 161 }, (_, i) => from + 0.1 * i).map((v) => `${(kinetic ? 1486.6 - v : v).toFixed(2)},${Math.round(400 + high * bell(v, at, 1.3) + (v > at ? 0.05 * high : 0))}`);
  await page.setInputFiles("#file", [
    { name: "Film_C1s.csv", mimeType: "text/csv", buffer: Buffer.from(["Kinetic Energy (eV),Counts", ...line(285.6, 3000, 278, true)].join("\n")) },
    { name: "Film_O1s.csv", mimeType: "text/csv", buffer: Buffer.from(["Kinetic Energy (eV),Counts", ...line(532.1, 7000, 524, true)].join("\n")) },
  ]);
  await page.waitForSelector("#figure svg");
  await settled(500);
  check("kinetic energies become binding energies", (await texts()).includes("Binding energy (eV)") && (await spots()).every((s) => s.v < 560), (await texts()).join("|"));
  check("and the regions of one sample are told apart", (await page.locator("#region option").allInnerTexts()).filter((t) => /1s/.test(t)).sort().join() === "C 1s,O 1s", (await page.locator("#region").innerText()));
  await region("C 1s");
  const tubes = page.locator('#list select[aria-label^="X-rays"]');
  await tubes.first().selectOption("Mg K\u03b1");
  await settled();
  check("a menu changes the X-rays that were guessed, for all such files", (await tubes.evaluateAll((l) => l.map((s) => s.value))).join() === "Mg K\u03b1,Mg K\u03b1" && (await spots()).length > 2 && (await spots()).every((s) => s.v > 40 && s.v < 65), JSON.stringify(await spots()));
  await page.context().close();
}

async function correcting() {
  let page = await open();
  const box = (name) => page.locator(`#prepare [aria-label="${name}"]`);
  const settled = () => page.waitForTimeout(150);
  const type = async (at, value) => {
    await at.fill(String(value));
    await at.press("Tab");
    await settled();
  };
  const give = async (name, columns, traces) => {
    await page.setInputFiles("#file", { name, mimeType: "text/csv", buffer: csvOf(columns) });
    await page.waitForFunction((n) => held() === n, traces);
    await page.selectOption("#norm", "none");
  };
  const notes = async () => (await page.locator("#prepare .inside > .warn").allInnerTexts()).join(" | ");
  /** Pairs of a position and a value for every plotted trace. */
  const drawn = async () => {
    const [, ...lines] = (await download(page, "#csv")).toString().trim().split("\r\n").map((l) => l.split(","));
    return Array.from({ length: lines[1].length / 2 }, (_, k) => new Map(lines.slice(1).filter((l) => l[2 * k] !== "").map((l) => [Number(l[2 * k]), Number(l[2 * k + 1])])));
  };
  const near = (map, x) => [...map].reduce((b, p) => (Math.abs(p[0] - x) < Math.abs(b[0] - x) ? p : b))[1];

  // a Raman spectrum on fluorescence, with two cosmic rays
  const shift = Array.from({ length: 1101 }, (_, i) => 200 + 2 * i);
  const random = noise(18);
  const raman = (x) => 3000 * bell(x, 1001, 12) + 1500 * bell(x, 1602, 30);
  const strays = { 700: 9000, 1810: 5000 };
  await give("raman.csv", { "Raman shift (cm-1)": shift, "Counts": shift.map((x) => (raman(x) + 12000 * Math.exp(-(((x - 1300) / 1100) ** 2)) + 400 + 30 * random() + (strays[x] ?? 0)).toFixed(1)) }, 1);
  await page.click("#prepare summary");
  await page.check("#spikes");
  check("cosmic rays are taken away, and the page says where", (await notes()).startsWith("2 spikes were removed, at 700 and 1810 cm\u207b\u00b9"), await notes());
  await box("Subtract a baseline").selectOption("smooth");
  await type(box("Width of the widest band"), 40);
  let [spectrum] = await drawn();
  const off = [1001, 1602, 500, 1300, 2200, 700].map((x) => near(spectrum, x) - raman(x));
  check("a curved baseline is taken off a Raman spectrum", off.every((v) => Math.abs(v) < 200), off.map((v) => v.toFixed(0)).join(" "));
  await page.screenshot({ path: join(pictures, "baseline.png"), fullPage: true });
  await page.click("#see-baseline");
  await settled();
  const three = await drawn();
  check("the curve can be plotted over the readings", three.length === 3 && Math.abs(near(three[2], 1300) - 12400) < 150 && Math.abs(near(three[1], 700) - near(three[2], 700)) < 200, three.map((m) => near(m, 1300).toFixed(0)).join(" "));
  await page.screenshot({ path: join(pictures, "baseline-over.png") });
  await page.click("#to-word");
  await page.waitForSelector("#writeup .text p");
  const methods = () => page.locator('#writeup [aria-label="Methods"]').innerText();
  check("the methods tell of both", (await methods()).includes("Cosmic-ray spikes") && (await methods()).includes("penalised least squares"), (await methods()).slice(0, 500));
  await box("Trace to prepare").selectOption({ index: 1 });
  await page.click("#put-back");
  await settled();
  check("both can be undone", Math.abs(near((await drawn())[0], 700) - 9000 - 12000 * Math.exp(-((600 / 1100) ** 2)) - 400) < 200 && !(await page.isChecked("#spikes")));

  // glass under a sample, recorded across the edge of the laser filter
  page = await open();
  const low = Array.from({ length: 901 }, (_, i) => 101 + i);
  const glass = (x) => 5000 + 1500 * bell(x, 450, 380) + 1800 * bell(x, 1100, 400);
  const peaks = (x) => 4000 * bell(x, 396, 24) + 3000 * bell(x, 639, 30);
  await give("glass.csv", { "Raman shift (cm-1)": low, "Counts": low.map((x) => ((glass(x) + peaks(x)) * (x < 116 ? 1 - 0.4 * ((116 - x) / 15) ** 1.5 : 1) + 20 * random()).toFixed(1)) }, 1);
  await page.click("#prepare summary");
  await box("Subtract a baseline").selectOption("smooth");
  [spectrum] = await drawn();
  const cut = Number(await box("Keep only, from").inputValue());
  check("the filter's edge is left out, and the page says so", cut > 105 && cut < 120 && Math.min(...spectrum.keys()) >= cut && (await notes()).includes("filter that keeps out the light of the laser"), `${cut} ${await notes()}`);
  const apart = [200, 396, 639, 800, 950].map((x) => near(spectrum, x) - peaks(x));
  check("a baseline follows the bends of glass", (await box("Width of the widest band").inputValue()) === "50" && apart.every((v) => Math.abs(v) < 350), apart.map((v) => v.toFixed(0)).join(" "));
  await page.screenshot({ path: join(pictures, "glass.png"), fullPage: true });
  await box("Subtract a baseline").selectOption("");
  await settled();
  check("without the baseline all of it is back", (await box("Keep only, from").inputValue()) === "" && Math.min(...(await drawn())[0].keys()) === 101);

  // absorption of particles that also scatter
  page = await open();
  const nm = Array.from({ length: 501 }, (_, i) => 300 + i);
  const absorbed = (x) => 0.5 * bell(x, 450, 60) + 0.35 * bell(x, 380, 50);
  await give("abs.csv", { "Wavelength (nm)": nm, "Absorbance": nm.map((x) => (absorbed(x) + 0.05 * (600 / x) ** 3.5).toFixed(6)) }, 1);
  await page.click("#prepare summary");
  await box("Subtract a baseline").selectOption("scatter");
  check("a range without absorption is suggested", (await box("Where nothing is absorbed, from").inputValue()) === "700" && (await box("Where nothing is absorbed, to").inputValue()) === "800");
  await type(box("Where nothing is absorbed, from"), 620);
  [spectrum] = await drawn();
  check("scattered light is taken off an absorption spectrum", Math.abs(near(spectrum, 450) - 0.5) < 0.005 && Math.abs(near(spectrum, 320) - absorbed(320)) < 0.01 && (await notes()).includes("power 3.5"), `${near(spectrum, 450)} ${await notes()}`);

  // emission that the sample absorbs in part, seen by a detector that sees less of the red
  const pl = Array.from({ length: 291 }, (_, i) => 460 + i);
  const glow = (x) => 1e5 * bell(x, 530, 45);
  const factor = (x) => 1 + (x - 460) / 200;
  const lost = (x) => 10 ** (-(absorbed(420) + absorbed(x)) / 2);
  await give("glow.csv", { "Wavelength (nm)": pl, "PL intensity": pl.map((x) => ((glow(x) * lost(x)) / factor(x)).toFixed(2)) }, 2);
  await give("factors.csv", { "Wavelength (nm)": pl, "Correction factor": pl.map((x) => factor(x).toFixed(4)) }, 3);
  const named = (text) => box("Trace to prepare").locator("option").evaluateAll((l, t) => l.find((o) => o.textContent.includes(t))?.value, text);
  await page.locator("#list .kind, #list select").first().waitFor();
  await box("Trace to prepare").selectOption(await named("glow"));
  const pick = async (menu, text) => box(menu).selectOption(await box(menu).locator("option").evaluateAll((l, t) => l.find((o) => o.textContent.includes(t))?.value, text));
  await pick("Correct for the detector with", "factors");
  await pick("Correct the inner filter effect with", "abs");
  check("the wavelength of excitation is asked for", /doesn\u2019t say at which wavelength/.test(await notes()), await notes());
  await type(box("Excitation at, in nm"), 420);
  check("the light that was lost is told", /At most \d+% of the light was lost/.test(await notes()), await notes());
  const loss = async () => Number(/At most (\d+)% of the light was lost/.exec(await notes())?.[1]);
  const [across, narrow] = [box("Width of the fluorescence cell along the beam, in cm"), [await loss()]];
  for (const cm of [0.4, 1]) {
    await type(across, cm);
    narrow.push(await loss());
  }
  check("less of it in a cell that is narrow along the beam", narrow[1] < 0.6 * narrow[0] && narrow[2] === narrow[0], narrow.join(", "));
  await page.screenshot({ path: join(pictures, "corrected.png"), fullPage: true });
  const pls = (await drawn()).find((m) => near(m, 530) > 1000);
  const worst = Math.max(...pl.filter((x) => glow(x) > 2000).map((x) => Math.abs(near(pls, x) / glow(x) - 1)));
  check("emission comes back as it was sent out", worst < 0.005, `${(100 * worst).toFixed(2)}% off at most`);
  await page.click("#to-word");
  await page.waitForSelector("#writeup .text p");
  check("the methods tell of the detector and the inner filter effect", /corrected for the spectral response of the detector[^]*inner filter effect[^]*420 nm/.test(await methods()), (await methods()).slice(0, 700));

  // an integrating sphere
  page = await open();
  await showExample(page);
  await page.waitForSelector("#figure svg");
  await press(page)("Quantum yield");
  const way = () => page.locator('#measure [aria-label="How the quantum yield was measured"]');
  check("a quantum yield is measured against a dye at first", (await way().inputValue()) === "yield");
  await way().selectOption("sphere");
  await page.click("#clear");
  await page.waitForFunction(() => !document.querySelector("#list li"));
  await showExample(page);
  await page.waitForSelector("#figure svg");
  await press(page)("Quantum yield");
  if ((await way().inputValue()) !== "sphere") await way().selectOption("sphere");
  await page.screenshot({ path: join(pictures, "sphere-empty.png"), fullPage: true });
  const example = page.locator("#example-sphere");
  if (await example.count()) await example.click();
  await settled();
  const words = async () => (await page.locator("#answer").innerText()).replace(/\s+/g, " ");
  check("the simulated sphere gives the yield it was made with", /71%/.test(await words()) && /38%/.test(await words()), (await words()).slice(0, 200));
  await page.screenshot({ path: join(pictures, "sphere.png"), fullPage: true });
  await page.locator('#measure [aria-label="Which scans were recorded"]').selectOption("two");
  await settled();
  check("two scans of it give the same yield, and more light absorbed", /7[01]%/.test(await words()) && /4\d%/.test(await words()), (await words()).slice(0, 200));
  const drawing = await page.locator("#figure svg").innerHTML();
  const work = await download(page, "#work");
  await page.setViewportSize({ width: 390, height: 844 });
  await settled();
  check("the sphere fits on a phone", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: join(pictures, "sphere-phone.png"), fullPage: true });
  page = await open();
  await page.setInputFiles("#file", { name: "sphere.quantaplot", mimeType: "", buffer: work });
  await page.waitForSelector("#figure svg");
  await settled();
  check("saved work opens with the sphere as it was", (await page.locator("#figure svg").innerHTML()) === drawing && /7[01]%/.test(await words()), (await words()).slice(0, 120));
}

/** Work that wasn't saved when the page closed. */
async function drafts() {
  const context = await browser.newContext(WINDOW);
  const paste = (page, text) =>
    page.evaluate((t) => {
      const d = new DataTransfer();
      d.setData("text/plain", t);
      document.body.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true }));
    }, text);
  const wave = Array.from({ length: 101 }, (_, i) => 400 + 3 * i);
  const cells = ["Wavelength (nm)\tCdSe abs\tCdSe em", ...wave.map((x) => [x, Math.exp(-(((x - 520) / 20) ** 2)), 900 * Math.exp(-(((x - 540) / 15) ** 2))].join("\t"))].join("\n");
  const offered = (page) => page.locator("#drafts li").evaluateAll((l) => l.map((r) => r.querySelector("span").innerText));
  // the page writes 1.5 s after the last change. Its own clock and the turns of its storage tell when that is done, however busy the computer is
  const kept = (page) => page.evaluate(async () => {
    await new Promise((r) => setTimeout(r, 2000));
    const r = indexedDB.open("quantaplot", 1);
    await new Promise((yes, no) => ((r.onsuccess = yes), (r.onerror = () => no(r.error))));
    const t = r.result.transaction(["drafts", "numbers"], "readwrite");
    t.objectStore("drafts").count();
    await new Promise((yes, no) => ((t.oncomplete = yes), (t.onabort = () => no(t.error))));
    r.result.close();
  });

  let page = await open(context, true);
  check("nothing is offered the first time", !(await page.locator("#drafts").isVisible()));
  await showExample(page);
  await kept(page);
  const problems = () => page.locator("#problems").innerText();
  const example = await problems();
  await page.close();
  page = await open(context, true);
  await page.waitForTimeout(400);
  check("nor after only an example", !(await page.locator("#drafts").isVisible()));
  await paste(page, cells);
  await page.waitForFunction(() => held() === 2);
  await page.locator("#list .name").first().fill("CdSe_{2} dots");
  await page.keyboard.press("Tab");
  await page.fill("#x0", "450");
  await page.keyboard.press("Enter");
  await kept(page);
  check("the page says that a copy stays in the browser once there is one", !example.includes("copy") && (await problems()).includes("A copy of unsaved work stays in this browser"), `${example} / ${await problems()}`);
  await page.locator("#problems button[aria-label=Dismiss]").click();
  check("but only once", (await page.evaluate(() => localStorage.getItem("quantaplot-told-drafts"))) === "1");
  const figure = () => page.locator("#figure svg").first().innerHTML();
  const before = await figure();
  // another page of the same browser, while the first is still there
  const other = await open(context);
  await other.waitForTimeout(400);
  check("work on a page that is still open isn't offered on another", !(await other.locator("#drafts").isVisible()));
  // that one waits for it. If it still did when it closes, it would be the next to get it, and the browser can take a minute to end a page
  const waiting = (n) => until(async () => (await page.evaluate(async () => (await navigator.locks.query()).pending.length)) === n);
  const waited = await waiting(1);
  await other.evaluate(() => void dispatchEvent(new PageTransitionEvent("pagehide")));
  check("and that one doesn't wait for it any longer once it closes", waited && (await waiting(0)));
  await other.close();
  // a page that closes lets go of its draft itself, and takes it up again if one goes back to it
  const holds = (yes) => page.waitForFunction(async (yes) => (await navigator.locks.query()).held.some((l) => l.name.startsWith("quantaplot draft ")) === yes, yes, { polling: 100 }).then(() => true, () => false);
  await page.evaluate(() => void dispatchEvent(new PageTransitionEvent("pagehide")));
  const gone = await holds(false);
  await page.evaluate(() => void dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  check("a page lets go of its draft when it closes, and takes it up again when it comes back", gone && (await holds(true)));
  await kept(page);
  await page.close();

  page = await open(context);
  // the processor can be busy with other checks, and the browser closes a page only when it gets to it
  await page.waitForSelector("#drafts:not([hidden])", { timeout: 90_000 });
  check("work that wasn't saved is offered when one comes back", (await offered(page)).length === 1 && /^CdSe2 dots, CdSe em today at \d\d:\d\d$/.test((await offered(page))[0]), (await offered(page)).join("|"));
  await page.screenshot({ path: join(pictures, "drafts.png") });
  await page.click('#drafts button:text-is("Open it again")');
  await page.waitForFunction(() => held() === 2);
  await page.waitForTimeout(500);
  check("and opens as it was", (await figure()) === before && (await page.inputValue("#x0")) === "450");
  check("after which it isn't offered any more", !(await page.locator("#drafts").isVisible()));

  // reloading: the old page is still going when the new one looks, and it has just changed
  const reload = async () => {
    page.once("dialog", (d) => d.accept());
    await page.reload();
    await page.waitForSelector("#drafts:not([hidden])", { timeout: 4000 }).catch(() => undefined);
    return offered(page);
  };
  await kept(page);
  check("work is offered after reloading the page", (await reload()).length === 1, (await offered(page)).join("|"));
  await page.click('#drafts button:text-is("Open it again")');
  await page.waitForFunction(() => held() === 2);
  await page.locator("#list .name").first().fill("Changed at the last moment");
  await page.keyboard.press("Tab");
  // what a page begins to write while it closes can be lost in WebKit, which then offers the copy from a second or two before
  if (ENGINE === "webkit") await kept(page);
  check("also when it was opened or changed a moment before", (await reload()).length === 1 && (await offered(page))[0].startsWith("Changed at the last moment"), (await offered(page)).join("|"));
  // a second page that was open all along hears of it when the first closes
  const beside = await open(context);
  await page.click('#drafts button:text-is("Open it again")');
  await page.waitForFunction(() => held() === 2);
  await kept(page);
  await beside.reload();
  await beside.waitForTimeout(400);
  const early = await beside.locator("#drafts").isVisible();
  await page.close();
  await beside.waitForSelector("#drafts:not([hidden])", { timeout: 4000 }).catch(() => undefined);
  check("a page that was open beside it offers the work once the first is closed", !early && (await offered(beside)).length === 1, `${early} ${(await offered(beside)).join("|")}`);
  page = beside;
  await page.click('#drafts button:text-is("Open it again")');
  await page.waitForFunction(() => held() === 2);

  // the signals of an NMR spectrum are lists of another kind, and parts of longer ones
  const root = mkdtempSync(join(tmpdir(), "draft-"));
  for (const [name, bytes] of Object.entries(bruker([{ ppm: 7.3, n: 2 }, { ppm: 2.1, n: 3 }], { title: "Toluene", noise: 0.01, phase: 40 }))) {
    mkdirSync(dirname(join(root, "1", name)), { recursive: true });
    writeFileSync(join(root, "1", name), bytes);
  }
  await page.setInputFiles("#folder", root);
  await page.waitForFunction(() => held() === 3);
  await kept(page);
  const second = await figure();
  await page.close();
  page = await open(context);
  await page.click('#drafts button:text-is("Open it again")');
  await page.waitForFunction(() => held() === 3);
  await page.waitForTimeout(800);
  check("so do the signals of an NMR spectrum", (await figure()) === second && (await page.locator("#problems").innerText()) === "", (await page.locator("#problems").innerText()).slice(0, 200));

  await kept(page);
  await download(page, "#work");
  await page.waitForTimeout(500);
  await page.close();
  page = await open(context);
  await page.waitForTimeout(400);
  check("work that was saved to a file isn't kept", !(await page.locator("#drafts").isVisible()), (await offered(page)).join("|"));
  await paste(page, cells);
  await page.waitForFunction(() => held() === 2);
  await kept(page);
  // as on a disk that is full
  const fill = () => page.evaluate(() => (IDBObjectStore.prototype.put = () => { throw new DOMException("no room", "QuotaExceededError"); }) && null);
  const later = async () => {
    await kept(page);
    const said = await page.locator("#problems").innerText();
    await page.close();
    page = await open(context);
    await page.waitForSelector("#drafts:not([hidden])", { timeout: 4000 }).catch(() => undefined);
    return `${said.includes("no room for a copy")}: ${(await offered(page)).join("|")}`;
  };
  await fill();
  await paste(page, cells.replaceAll("CdSe", "CdTe"));
  await page.waitForFunction(() => held() === 4);
  const there = [await later()];
  await fill();
  await page.click('#drafts button:text-is("Open it again")').catch(() => undefined);
  there.push(await later());
  check("when there is no room for a newer copy, the page says so and the last one stays", there.every((s) => s.startsWith("true: CdSe abs, CdSe em today")), there.join("; "));
  check("somebody else can have all of it thrown away", await until(() => page.locator("#drafts button.link").isVisible()));
  await page.click('#drafts button:text-is("Throw it away")');
  await page.waitForTimeout(300);
  check("it can be thrown away", !(await page.locator("#drafts").isVisible()));
  await paste(page, cells);
  await page.waitForFunction(() => held() === 2);
  await kept(page);
  await page.click("#saving summary");
  await page.uncheck("#keep-draft");
  await page.waitForTimeout(400);
  const stored = () => page.evaluate(() => new Promise((yes, no) => {
    const r = indexedDB.open("quantaplot", 1);
    r.onerror = () => no(r.error);
    r.onsuccess = () => {
      const t = r.result.transaction(["drafts", "numbers"]);
      const counts = ["drafts", "numbers"].map((s) => t.objectStore(s).count());
      t.oncomplete = () => (r.result.close(), yes(counts.map((c) => c.result).join()));
    };
  }));
  check("and the browser can be told to keep nothing", (await stored()) === "0,0", await stored());
  await page.close();
  page = await open(context);
  await page.waitForTimeout(400);
  check("which holds the next time", !(await page.locator("#keep-draft").isChecked()) && !(await page.locator("#drafts").isVisible()));
  await paste(page, cells);
  await page.waitForFunction(() => held() === 2);
  await page.click("#saving summary");
  await page.check("#keep-draft");
  await kept(page);
  await page.close();
  page = await open(context);
  const look = '{"Thesis":{"controls":{},"traces":[]}}';
  await page.evaluate((l) => localStorage.setItem("quantaplot-looks", l), look);
  await page.click("#drafts button.link");
  await page.waitForTimeout(400);
  check("and it can be told so where the work is offered", !(await page.locator("#drafts").isVisible()) && !(await page.locator("#keep-draft").isChecked()) && (await stored()) === "0,0", await stored());
  const looks = () => page.evaluate(() => localStorage.getItem("quantaplot-looks"));
  const none = await looks();
  await page.click('#problems button:text-is("Bring them back")');
  check("the looks that were kept go too, and can be brought back", none === null && (await looks()) === look, `${none} ${await looks()}`);
  await context.close();
}

/** Curves that run back, such as voltammograms. */
async function loops() {
  const page = await open();
  const { settled, texts } = onMaps(page);
  const paste = (text) =>
    page.evaluate((t) => {
      const d = new DataTransfer();
      d.setData("text/plain", t);
      document.body.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true }));
    }, text);
  const there = Array.from({ length: 161 }, (_, i) => (i <= 80 ? 0.2 + 0.01 * i : 1.8 - 0.01 * i));
  const hill = (v, at) => Math.exp(-(((v - at) / 0.06) ** 2));
  const current = (scale) => there.map((v, i) => scale * (i > 80 ? -4 * hill(v, 0.55) - 1 : 5 * hill(v, 0.61) + 1));
  const [a, b] = [current(1), current(1.6)];
  await paste(["Potential (V)\tFerrocene\tWith dots", ...there.map((v, i) => [v.toFixed(3), a[i].toFixed(4), b[i].toFixed(4)].join("\t"))].join("\r\n"));
  await page.waitForFunction(() => held() === 2);
  await settled();
  const names = () => page.locator("#list .name").evaluateAll((l) => l.map((i) => i.value));
  check("a pasted voltammogram has one line in the list for its way there and back", (await names()).join() === "Ferrocene,With dots", (await names()).join());
  const strokes = () => page.locator("#figure svg g[clip-path] path").evaluateAll((l) => l.map((p) => p.getAttribute("stroke")).filter((s) => s && s !== "none"));
  const colours = await strokes();
  check("both in one colour, other than that of the next", colours.length === 4 && colours[0] === colours[1] && colours[2] === colours[3] && colours[0] !== colours[2], colours.join());
  const said = await texts();
  check("and with one name in the key", said.filter((t) => t === "Ferrocene").length === 1 && said.filter((t) => t === "With dots").length === 1 && !said.some((t) => t.includes("(back)")), said.join("|"));
  check("against its potential", said.includes("Potential (V)") && said.includes("Current"), said.join("|"));
  await page.screenshot({ path: join(pictures, "voltammogram.png"), fullPage: true });
  await page.locator("#list input[type=color]").first().fill("#aa3377");
  await settled();
  const now = await strokes();
  check("a colour that is chosen is for both ways", now[0] === "#aa3377" && now[1] === "#aa3377" && now[2] === colours[2], now.join());
  const work = await download(page, "#work");
  const before = await page.locator("#figure svg").first().innerHTML();
  await page.click("#clear");
  await page.setInputFiles("#file", { name: "work.json", mimeType: "", buffer: work });
  await page.waitForFunction(() => held() === 2);
  await settled();
  check("saved work keeps it as one curve", (await page.locator("#figure svg").first().innerHTML()) === before && (await strokes()).join() === now.join());
  await page.click("#clear");
  await page.setInputFiles("#file", { name: "cv.xlsx", mimeType: "", buffer: Buffer.from(xlsx([["Ewe/V", "<I>/mA"], ...there.map((v, i) => [v, a[i]])])) });
  await page.waitForFunction(() => held() === 1);
  await settled();
  check("a workbook with one opens too, in volts and amperes", (await texts()).includes("Potential (V)") && (await texts()).includes("Current (mA)"), (await texts()).join("|"));
}

/** Potentials and currents: voltammograms and solar cells. */
async function volts() {
  let page = await open();
  let tool = press(page);
  const settled = (ms = 200) => page.evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);
  const texts = () => page.locator("#figure svg text").evaluateAll((l) => l.map((t) => t.textContent.trim()));
  const answer = async () => (await page.locator("#answer").innerText()).replace(/\s+/g, " ");
  const strokes = () => page.locator("#figure svg g[clip-path] path").evaluateAll((l) => l.map((p) => p.getAttribute("stroke")).filter((s) => s && s !== "none"));
  const type = async (at, v) => {
    await page.fill(at, v);
    await page.press(at, "Tab");
    await settled();
  };

  await showExample(page, '#examples [data-of="cv"]');
  await settled();
  const said = await texts();
  check("voltammograms have axes with the current and their electrode", said.includes("Current (\u03bcA)") && said.some((t) => t.startsWith("Potential (V vs Ag/Ag")), said.join("|"));
  check("and tools of their own", (await page.locator("#tools button").allInnerTexts()).join() === "Redox peaks,Scan rates,Tafel slope,Fit a formula", (await page.locator("#tools button").allInnerTexts()).join());
  await page.selectOption("#amps", "mA");
  await settled();
  check("their unit can be chosen", (await texts()).includes("Current (mA)"), (await texts()).join("|"));
  await page.selectOption("#amps", "auto");
  await page.selectOption("#norm", "max");
  await settled();
  const turns = await page.locator("#figure svg g[clip-path] path").evaluateAll((l) => l.map((p) => (p.getAttribute("d") ?? "").match(/-?\d+(?:\.\d+)?/g) ?? []).filter((n) => n.length > 60).slice(0, 2).map((n) => Number(n.at(-1))));
  check("both sweeps of one still meet where it turns when it is normalised", turns.length === 2 && Math.abs(turns[0] - turns[1]) < 0.1, turns.join(" and "));
  await page.selectOption("#norm", "none");
  await settled();
  await tool("Redox peaks");
  await settled();
  const first = await answer();
  check("a couple with its half-wave potential", /Half-wave potential E1\/2 0\.4(09|10|11) V vs Ag\/Ag\+/.test(first), first.slice(0, 500));
  check("and with the distance of its peaks", /Peak separation \u0394Ep (5[789]|6[012]) mV/.test(first), first.slice(0, 700));
  check("and how much comes back", /ipc\/ipa (0\.9[89]|1\.0[012]) /.test(first), first.slice(0, 900));
  check("every voltammogram is in a table", (await page.locator("#redox-all tbody tr").count()) === 4);
  check("lines are drawn under the peaks", (await page.locator("#figure path.unders").count()) > 0);
  await page.screenshot({ path: join(pictures, "redox.png"), fullPage: true });
  await type('[aria-label^="Half-wave potential of ferrocene on the same scale"]', "0.1");
  check("ferrocene gives the energy of the HOMO", /EHOMO \u22125\.0\d eV/.test(await answer()), (await answer()).slice(0, 1200));

  await tool("Scan rates");
  await settled();
  await type('[aria-label^="Concentration of the substance"]', "1");
  const rates = await answer();
  check("four scan rates give the diffusion coefficient", /Diffusion coefficient D \(2\.[34]\d* \u00b1 0\.\d+\) \u00d7 10\u22125 cm2\/s/.test(rates), rates.slice(0, 400));
  check("and say that it diffuses", /Power of the scan rate 0\.(49|5[01])/.test(rates), rates.slice(0, 400));
  await page.screenshot({ path: join(pictures, "scan-rates.png"), fullPage: true });
  await page.locator("#writeup summary").first().click();
  await settled();
  check("the text knows what was plotted", (await page.locator("#writeup").innerText()).includes("simulated"));

  // three cycles that begin in the middle, against SCE
  await page.click("#clear");
  const path = [];
  for (const [a, b] of [[0.2, 0.8], [0.8, 0], [0, 0.8], [0.8, 0], [0, 0.8], [0.8, 0], [0, 0.2]]) for (let k = 0; k < Math.round(Math.abs(b - a) / 0.005); k++) path.push([a + Math.sign(b - a) * 0.005 * k, Math.sign(b - a)]);
  const hill = (v, at) => Math.exp(-(((v - at) / 0.05) ** 2));
  const rows = path.map(([v, way], i) => [0.05 * i, v, way > 0 ? 0.02 + 0.3 * hill(v, 0.45) : -0.02 - 0.3 * hill(v, 0.39)]);
  const cycled = Buffer.from(["Time (s),E vs. SCE (V),I (mA)", ...rows.map((r) => r.map((q) => q.toFixed(5)).join(","))].join("\n"));
  await page.setInputFiles("#file", { name: "iron.csv", mimeType: "", buffer: cycled });
  await page.waitForFunction(() => held() === 1);
  await settled();
  const part = page.locator('[aria-label="Part of iron to plot"]');
  check("cycles are told apart, in the list and in the key", (await part.locator("option").allInnerTexts()).join() === "All 3 cycles,All but the first,Cycle 1,Cycle 2,Cycle 3" && (await texts()).includes("Cycle 3"), (await part.locator("option").allInnerTexts()).join());
  check("each in a colour of its own", new Set(await strokes()).size === 3, (await strokes()).join());
  await part.selectOption({ label: "Cycle 2" });
  await settled();
  check("one of them can be plotted alone", new Set(await strokes()).size === 1 && !(await texts()).includes("Cycle 1"));
  const csv = (await download(page, "#csv")).toString("utf8").split("\r\n");
  check("in the table of numbers a cycle is one curve", csv[1].split(",").length === 2 && Number(csv[2].split(",")[0]) < 0.21 && Number(csv[2].split(",")[0]) > 0.19, csv.slice(0, 3).join(" / "));
  await tool("Redox peaks");
  await page.locator("#prepare summary").first().click();
  await page.selectOption('[aria-label="Electrode to give the potentials against"]', "RHE");
  await settled();
  check("a pH is asked for", (await page.locator("#prepare").innerText()).includes("Type the pH"));
  await type("#ph", "7");
  check("potentials are given against another electrode", (await texts()).includes("Potential (V vs RHE)") && /E1\/2 1\.07\d V vs RHE/.test(await answer()), (await answer()).slice(0, 300));
  await type("#area", "0.5");
  check("and currents for the area of the electrode", (await texts()).some((t) => t.startsWith("Current density (mA cm")), (await texts()).join("|"));
  await page.check("#turn-current");
  await settled();
  check("the current can be turned over, and the peaks stay", /E1\/2 1\.07\d V vs RHE/.test(await answer()) && (await answer()).includes("oxidation gives a negative current"), (await answer()).slice(0, 300));
  await page.uncheck("#turn-current");
  await settled();
  if (!(await page.locator("#writeup").evaluate((d) => d.open))) await page.locator("#writeup summary").first().click();
  await settled();
  const words = await page.locator("#writeup").innerText();
  check("the text says all of it", words.includes("Cycle 2 is shown") && words.includes("at pH 7 by adding 0.655 V") && words.includes("0.5 cm2") && words.includes("at 100 mV/s"), words.slice(0, 1800));
  await page.screenshot({ path: join(pictures, "cycles.png"), fullPage: true });
  const was = [await page.locator("#figure svg").first().innerHTML(), await answer()];
  const work = await download(page, "#work");
  page = await open();
  tool = press(page);
  await page.setInputFiles("#file", { name: "iron.quantaplot", mimeType: "", buffer: work });
  await page.waitForFunction(() => held() === 1);
  await settled(400);
  check("saved work opens with all of it", (await page.locator("#figure svg").first().innerHTML()) === was[0] && (await answer()) === was[1], (await answer()).slice(0, 300));

  // Gamry records the open circuit before a run, which starts hidden and is of another kind
  await page.click("#clear");
  const curve = (name, unit, of) => [`${name}\tTABLE\t120`, `\tPt\tT\tVf\t${unit === "A" ? "Im" : "Vm"}`, `\t#\ts\tV vs. Ref.\t${unit}`, ...Array.from({ length: 120 }, (_, i) => `\t${[i, 0.1 * i, ...of(i)].join("\t")}`)];
  const gamry = Buffer.from(["EXPLAIN", "TAG\tCV", ...curve("OCVCURVE", "V", () => [0.16, 0.16]), ...curve("CURVE1", "A", (i) => [0.01 * Math.min(i, 120 - i), 1e-6 * i])].join("\r\n"));
  const tab = async () => page.locator("#tabs button[aria-pressed=true]").innerText();
  await page.setInputFiles("#file", [{ name: "other.csv", mimeType: "", buffer: Buffer.from(`nm,Absorbance\n${Array.from({ length: 50 }, (_, i) => `${400 + i},${i / 50}`).join("\n")}`) }, { name: "run.DTA", mimeType: "", buffer: gamry }]);
  await page.waitForFunction(() => held() === 3);
  await settled();
  check("a file whose first curve starts hidden opens to the one that is drawn", (await tab()) === "Voltammetry" && (await strokes()).length > 0, `${await tab()} ${(await strokes()).length}`);
  await only(page, "Spectra", "Voltammetry", "Other");
  await page.locator("#list .remove").first().click();
  await settled();
  check("and so does the page when the last curve of another kind is removed", (await tab()) === "Voltammetry" && (await strokes()).length > 0, `${await tab()} ${(await strokes()).length}`);

  // a solar cell
  await page.click("#clear");
  const j = (v, at) => 20 * (1 - (Math.exp(v / 0.05) - 1) / (Math.exp(at / 0.05) - 1));
  const up = Array.from({ length: 111 }, (_, i) => -0.05 + i / 100);
  await page.setInputFiles("#file", { name: "cell.csv", mimeType: "", buffer: Buffer.from(["Voltage (V),J (mA/cm2)", ...up.map((v) => `${v},${j(v, 1)}`), ...[...up].reverse().map((v) => `${v},${j(v, 0.9)}`)].join("\n")) });
  await page.waitForFunction(() => held() === 1);
  await settled();
  check("a device is plotted against its voltage", (await texts()).includes("Voltage (V)") && (await page.locator("#tools button").allInnerTexts()).join() === "Solar cell,Fit a formula", (await texts()).join("|"));
  await tool("Solar cell");
  await settled();
  const cell = await answer();
  check("a solar cell has its efficiency", /Efficiency 16\.\d\d% .*Voc 1\.000 V .*Jsc 20(\.0+)? mA cm\u22122 .*Fill factor 8\d\.\d%/.test(cell), cell.slice(0, 400));
  check("and is told how far both ways differ", /The other direction of the scan gives 1\d% less power/.test(cell), cell.slice(0, 900));

  // two catalysts for oxygen at an electrode of 0.2 cm\u00b2 behind 5 \u03a9: 60 mV/decade and 300 mV at 10 mA/cm\u00b2, and 90 and 350
  await page.click("#clear");
  const sweep = (slope, over, top) => {
    const amps = Array.from({ length: 300 }, (_, k) => 0.2 * 10 ** (-5 + ((Math.log10(top) + 5) * k) / 299));
    return csvOf({ "E vs. RHE (V)": amps.map((i) => (1.229 + over + slope * Math.log10(i / 0.002) + 5 * i).toFixed(6)), "I (mA)": amps.map((i) => (1000 * i).toPrecision(7)) });
  };
  await page.setInputFiles("#file", [["cobalt.csv", sweep(0.09, 0.35, 0.03)], ["nickel.csv", sweep(0.06, 0.3, 0.03)]].map(([name, buffer]) => ({ name, mimeType: "", buffer })));
  await page.waitForFunction(() => held() === 2);
  await settled();
  await tool("Tafel slope");
  await settled();
  check("the slope of a catalyst needs no area, which the overpotential does", /Tafel slope b 9\d/.test(await answer()) && (await answer()).includes("needs the area of the electrode"), (await answer()).slice(0, 900));
  if (!(await page.locator("#prepare").evaluate((d) => d.open))) await page.locator("#prepare summary").first().click();
  await type("#area", "0.2");
  check("the resistance adds to the overpotential, and the page says how much", /Overpotential \u03b7 at 10 mA cm\u22122 360 mV/.test(await answer()) && (await answer()).includes("adds 10 mV to the overpotential"), (await answer()).slice(0, 1500));
  await type("#resistance", "5");
  const bare = await answer();
  check("once corrected for it, both are right", /Overpotential \u03b7 at 10 mA cm\u22122 350 mV/.test(bare) && /Tafel slope b 90\.0 \u00b1 0\.\d+ mV\/decade/.test(bare) && !bare.includes("adds 10 mV"), bare.slice(0, 900));
  const listed = () => page.locator("#tafel-all tbody tr").evaluateAll((l) => l.map((r) => [...r.cells].map((c) => c.textContent.trim()).join("|")));
  check("every catalyst on the figure is in the table", (await listed()).length === 2 && (await listed())[0].startsWith("cobalt|350|90.0") && (await listed())[1].startsWith("nickel|300|60.0"), (await listed()).join(" / "));
  check("and in the plot, with its slope", (await texts()).some((t) => t.startsWith("nickel (60.0")) && (await texts()).includes("Overpotential \u03b7 (V)") && (await texts()).some((t) => t.startsWith("log (j / mA cm")), (await texts()).join("|"));
  await page.screenshot({ path: join(pictures, "tafel.png"), fullPage: true });
  const box = await page.locator("#figure svg g[clip-path]").first().boundingBox();
  const inside = (share) => [box.x + share * box.width, box.y + 0.5 * box.height];
  await page.mouse.move(...inside(0.3));
  await page.mouse.down();
  await page.mouse.move(...inside(0.45));
  await page.mouse.move(...inside(0.6));
  await page.mouse.up();
  await settled();
  const mine = await page.locator('[aria-label="Current at which the fit begins"]').inputValue();
  check("dragging sets the range for all of them", (await answer()).includes("fitted over the range that you set") && new Set((await listed()).map((r) => r.split("|").at(-1))).size === 1, `${mine}: ${(await listed()).join(" / ")}`);
  const told = [await page.locator("#figure svg").first().innerHTML(), await answer()];
  const file = await download(page, "#work");
  await page.click("#clear");
  await page.setInputFiles("#file", { name: "catalysts.quantaplot", mimeType: "", buffer: file });
  await page.waitForFunction(() => held() === 2);
  await settled(400);
  check("saved work keeps the range and the plot", (await page.locator("#figure svg").first().innerHTML()) === told[0] && (await answer()) === told[1], (await answer()).slice(0, 300));
  await page.click('#measure button:text-is("Suggest a range")');
  await settled();
  check("a range can be suggested again", (await answer()) === bare, (await answer()).slice(0, 400));
  await page.click("#to-many");
  await until(async () => /measured/.test(await page.locator("#many").innerText()));
  const over = (await page.locator(".many-table").first().innerText()).replace(/\s+/g, " ");
  check("and many files give a table of both", over.includes("Overpotential") && over.includes("350") && over.includes("90.0"), over);

  // the same scan again and again, one below the other
  await page.click("#clear");
  await page.setInputFiles("#file", { name: "film.csv", mimeType: "", buffer: Buffer.from(["Raman shift (cm-1),Intensity", ...[1, 1.1, 1.2].flatMap((k) => Array.from({ length: 300 }, (_, i) => `${200 + 5 * i},${(k * (50 + 900 * bell(i, 100, 6))).toFixed(1)}`))].join("\n")) });
  await page.waitForFunction(() => held() === 3);
  const scans = await page.locator("#list textarea.name").evaluateAll((l) => l.map((b) => b.value));
  check("scans one below the other become traces of their own", scans.join() === "film (scan 1),film (scan 2),film (scan 3)", scans.join());

  // columns without titles, which only the user can name
  await page.click("#clear");
  await page.setInputFiles("#file", { name: "bare.txt", mimeType: "", buffer: Buffer.from(up.map((v) => `${v.toFixed(3)}\t${(j(v, 1) / 5000).toExponential(5)}`).join("\n")) });
  await page.waitForFunction(() => held() === 1);
  await page.selectOption('[aria-label="What bare measures"]', { label: "Current and voltage" });
  await settled();
  await tool("Solar cell");
  check("without a unit it asks for one", (await answer()).includes("Choose its unit in the list"), await answer());
  await page.selectOption('[aria-label="Unit of the current of bare"]', "A");
  await settled();
  check("and takes the one that is chosen", /Isc 4(\.0+)? mA/.test(await answer()) && (await texts()).includes("Current (mA)"), (await answer()).slice(0, 200));
}

/** Batteries: what a cycler recorded, the cycles in it, and what they are measured for. */
async function batteries() {
  const page = await open();
  const tool = press(page);
  const settled = (ms = 250) => page.evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);
  const texts = () => page.locator("#figure svg text").evaluateAll((l) => l.map((t) => t.textContent.trim()));
  const answer = async () => (await page.locator("#answer").innerText()).replace(/\s+/g, " ");
  const drawn = () => page.locator("#figure svg").first().innerHTML();
  const type = async (at, v) => {
    await page.fill(at, v);
    await page.press(at, "Tab");
    await settled();
  };
  const show = async (label) => {
    await page.selectOption('[aria-label="What the figure shows"]', { label });
    await settled();
  };
  await showExample(page, '#examples [data-of="bat"]');
  await settled();
  check("a battery is plotted against the time, in hours", (await texts()).includes("Time (h)") && (await texts()).includes("Cell voltage (V)"), (await texts()).join("|"));
  check("with a tool of its own", (await page.locator("#tools button").allInnerTexts()).join() === "Battery cycles", (await page.locator("#tools button").allInnerTexts()).join());
  await tool("Battery cycles");
  await settled();
  check("its capacity is for each gram where the file says how many there are", /Discharge capacity, cycle 1 196\.\d mAh g\u22121/.test(await answer()) && (await texts()).some((t) => t.startsWith("Specific capacity (mAh g")), (await answer()).slice(0, 400));
  check("the cycle in which the current changed isn\u2019t in the mean efficiency", /99\.50 \u00b1 0\.01% mean \u00b1 standard deviation, without cycle 3/.test(await answer()), (await answer()).slice(0, 600));
  check("every cycle and every cell is in a table", (await page.locator("#battery-cycles tbody tr").count()) === 40 && (await page.locator("#battery-all tbody tr").count()) === 2);
  check("some of the cycles are drawn", (await texts()).filter((t) => /^Cycle \d+$/.test(t)).join() === "Cycle 1,Cycle 2,Cycle 15,Cycle 25,Cycle 40", (await texts()).join("|"));
  await page.screenshot({ path: join(pictures, "battery.png"), fullPage: true });
  await type('[aria-label="Cycles to draw, such as 1, 2, 10"]', "3-5, 99");
  check("the user says which, and one that isn\u2019t there isn\u2019t left out without a word", (await texts()).filter((t) => /^Cycle \d+$/.test(t)).join() === "Cycle 3,Cycle 4,Cycle 5" && (await page.locator("body").innerText()).includes("There is no cycle 99 in this recording"), (await texts()).join("|"));
  await show("Capacity of each cycle");
  const course = await texts();
  check("the capacity and the efficiency of each cycle have an axis each, for both cells", ["Cycle number", "Coulombic efficiency (%)", "NMC 811", "NMC 811, coated"].every((t) => course.includes(t)), course.join("|"));

  // what Neware writes: 2 mA for two hours, and 1.9, 1.8 and 1.7 h back
  await page.click("#clear");
  const cycler = (fade, mass) => {
    const rows = [];
    let [t, n] = [0, 0];
    const clock = (s) => [3600, 60, 1].map((by, i) => String(Math.floor(s / by) % (i ? 60 : 1e6)).padStart(2, "0")).join(":");
    for (let c = 0; c < 4; c++) for (const up of [true, false]) {
      const long = 7200 - 360 * fade * (up ? Math.max(0, c - 1) : c);
      for (let s = 0; s <= long; s += 60) rows.push([++n, c + 1, up ? "CC Chg" : "CC DChg", clock(t + s), 0.002, (up ? 3.2 + s / long : 4.1 - s / long).toFixed(4), ((0.002 * s) / 3600).toFixed(8), ...(mass ? [((2 * s) / 3600 / mass).toFixed(4)] : [])].join(","));
      t += long;
    }
    return Buffer.from([`DataPoint,Cycle Index,Step Type,Cumulative Time,Current(A),Voltage(V),Capacity(Ah)${mass ? ",Spec. Cap.(mAh/g)" : ""}`, ...rows].join("\n"));
  };
  await page.setInputFiles("#file", [["cell 1.csv", cycler(1, 0)], ["cell 2.csv", cycler(0.5, 0.02)]].map(([name, buffer]) => ({ name, mimeType: "", buffer })));
  await page.waitForFunction(() => held() === 2);
  await settled();
  await tool("Battery cycles");
  await settled();
  await page.selectOption('[aria-label="Cell to measure"]', { label: "cell 1" });
  await settled();
  const whole = await answer();
  check("a file of a cycler is one recording, and its capacity that of the cell", /Discharge capacity, cycle 1 4\.000 mAh /.test(whole) && /Capacity retention 85\.0% cycle 4 against cycle 1/.test(whole), whole.slice(0, 600));
  await page.selectOption('[aria-label="What the capacity is given for"]', { label: "Each gram" });
  await settled();
  check("without a mass it says what is missing", (await answer()).includes("Type the mass of the active material"), (await answer()).slice(0, 600));
  await type('[aria-label="Mass of the active material in this cell, in milligrams"]', "20");
  check("with one, the capacity is for each gram", /Discharge capacity, cycle 1 200\.0 mAh g\u22121/.test(await answer()), (await answer()).slice(0, 300));
  await page.selectOption('[aria-label="What a cycle begins with"]', "discharge");
  await settled();
  check("a cycle can begin with the discharge", /Charge capacity, cycle 1 200\.0 mAh/.test(await answer()) && (await answer()).includes("came before the first discharge"), (await answer()).slice(0, 900));
  await page.selectOption('[aria-label="What a cycle begins with"]', "");
  await type('[aria-label="Later cycle that is compared with it"]', "3");
  check("the retention is that of the cycle that is asked for", /Capacity retention 90\.0% cycle 3 against cycle 1/.test(await answer()), (await answer()).slice(0, 600));
  const before = [await drawn(), await answer()];
  const file = await download(page, "#work");
  await page.click("#clear");
  await page.setInputFiles("#file", { name: "cells.quantaplot", mimeType: "", buffer: file });
  await page.waitForFunction(() => held() === 2);
  await settled(400);
  check("saved work keeps the masses, the cycles and the plot", (await drawn()) === before[0] && (await answer()) === before[1], (await answer()).slice(0, 300));
  await show("Voltage against time");
  check("the recording itself can be seen again", (await texts()).includes("Time (h)"), (await texts()).join("|"));
  await page.click("#to-many");
  await until(async () => /measured/.test(await page.locator("#many").innerText()));
  const table = (await page.locator(".many-table").first().innerText()).replace(/\s+/g, " ");
  check("many cells give a table, each with its own mass", table.includes("Capacity retention") && (table.match(/ 200\.0 /g) ?? []).length === 2 && table.includes("95.0"), table);
}

/** Impedance spectra: their plane, their frequencies, the check and the circuits. */
async function impedance() {
  let page = await open();
  let tool = press(page);
  const settled = (ms = 250) => page.evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);
  const texts = () => page.locator("#figure svg text").evaluateAll((l) => l.map((t) => t.textContent.trim()));
  const answer = async () => (await page.locator("#answer").innerText()).replace(/\s+/g, " ");
  const drawn = () => page.locator("#figure svg").first().innerHTML();
  const type = async (at, v) => {
    await page.fill(at, v);
    await page.press(at, "Tab");
    await settled();
  };
  const row = (id, n) => page.locator(`#${id} tbody tr`).nth(n).locator("td").allInnerTexts();
  const near = (s, truth, share) => Math.abs(parseFloat(s) / truth - 1) < share;

  await showExample(page, '#examples [data-of="eis"]');
  await settled();
  const said = await texts();
  check("impedances are plotted in their plane", said.includes("Z\u2032 (\u03a9)") && said.includes("\u2212Z\u2033 (\u03a9)"), said.join("|"));
  check("with tools of their own", (await page.locator("#tools button").allInnerTexts()).join() === "Fit a circuit,Check the data", (await page.locator("#tools button").allInnerTexts()).join());
  /** How far apart two neighbouring numbers of an axis are on the paper, for each unit. */
  const scale = () => page.locator("#figure svg").first().evaluate((svg) => {
    const all = [...svg.querySelectorAll("text")].map((t) => ({ v: Number(t.textContent.trim()), r: t.getBoundingClientRect() })).filter((t) => Number.isFinite(t.v));
    const middle = ({ r }) => [r.left + r.width / 2, r.top + r.height / 2];
    const low = Math.max(...all.map((t) => middle(t)[1]));
    const under = all.filter((t) => Math.abs(middle(t)[1] - low) < 3).sort((a, b) => a.v - b.v);
    const beside = all.filter((t) => !under.includes(t)).sort((a, b) => a.v - b.v);
    const per = (l, k) => Math.abs((middle(l.at(-1))[k] - middle(l[0])[k]) / (l.at(-1).v - l[0].v));
    return per(under, 0) / per(beside, 1);
  });
  check("an ohm is as long on both axes", Math.abs((await scale()) - 1) < 0.02, String(await scale()));
  await page.uncheck("#equal");
  await settled();
  check("unless that is switched off", Math.abs((await scale()) - 1) > 0.05, String(await scale()));
  await page.check("#equal");
  await page.selectOption("#ohms", "k");
  await settled();
  check("their unit can be chosen", (await texts()).includes("Z\u2032 (k\u03a9)"), (await texts()).join("|"));
  await page.selectOption("#ohms", "auto");
  await page.check("#decades");
  await settled();
  check("frequencies are written at some points", (await texts()).filter((t) => /^\d+ k?Hz$/.test(t)).length >= 4, (await texts()).join("|"));
  await page.uncheck("#decades");

  await tool("Fit a circuit");
  await settled();
  const first = await answer();
  check("a circuit is suggested, and drawn", first.includes("simplest circuit that comes down to the noise") && (await page.locator("#circuit-drawing svg").count()) === 1, first.slice(0, 300));
  const bare = await row("circuit-all", 0);
  const film = await row("circuit-all", 1);
  check("its values are those that the example was made of", near(bare[1], 52, 0.01) && near(bare[2], 185, 0.03) && near(film[1], 54, 0.01) && near(film[2], 820, 0.02), `${bare.join(" ")} / ${film.join(" ")}`);
  check("other circuits can be compared", (await page.locator("#circuits tbody tr").count()) >= 6 && (await page.locator("#circuits").innerText()).includes("suggested"));
  await type('[aria-label^="Concentration of the oxidised"]', "5");
  const known = await answer();
  check("a concentration gives D and the rate constant", /Diffusion coefficient D \((6\.[89]|7\.[01])\d* \u00b1 [\d.]+\) \u00d7 10\u22126 cm2\/s/.test(known) && /k0/.test(known), known.slice(0, 1200));
  await page.screenshot({ path: join(pictures, "circuit.png"), fullPage: true });

  // a reading that is clicked, on a figure with one spectrum
  for (let n = await page.locator("#list .remove").count(); n > 1; n--) await page.locator("#list .remove").last().click();
  await settled();
  const whole = await answer();
  const dots = page.locator("#figure svg g[clip-path] path, #figure svg g[clip-path] circle");
  await page.evaluate(() => scrollTo(0, 0));
  await settled();
  const spot = await page.locator("#figure svg").first().evaluate((svg) => {
    const r = svg.querySelector("g[clip-path]").getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  });
  check("the readings are points", (await dots.count()) > 0 && spot.w > 100, JSON.stringify(spot));
  let hit = false;
  // along the straight part, where the readings are far apart
  for (let k = 0; k < 14 && !hit; k++) {
    await page.mouse.click(spot.x + spot.w * (0.98 - 0.01 * k), spot.y + spot.h * (0.04 + 0.01 * k));
    await settled(120);
    hit = (await answer()).includes("Left out:");
  }
  check("a reading that is clicked is left out of the fit", hit && (await answer()) !== whole, (await answer()).slice(0, 300));
  await page.click("#fit-all");
  await settled();
  check("and can be taken back", (await answer()) === whole, (await answer()).slice(0, 300));

  // against the frequency
  await page.click('#unit button:text-is("Bode")');
  await settled();
  check("a Bode plot has the size and the phase", (await texts()).includes("Frequency (Hz)") && (await texts()).includes("|Z| (\u03a9)") && (await texts()).includes("\u2212Phase (\u00b0)"), (await texts()).join("|"));
  await page.locator('label:has-text("Dragging") select').selectOption("fit");
  await settled();
  await page.evaluate(() => scrollTo(0, 0));
  await settled();
  const plot = await page.locator("#figure svg").first().boundingBox();
  await page.mouse.move(plot.x + plot.width * 0.4, plot.y + plot.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(plot.x + plot.width * 0.6, plot.y + plot.height * 0.5, { steps: 5 });
  await page.mouse.move(plot.x + plot.width * 0.75, plot.y + plot.height * 0.5, { steps: 5 });
  await page.mouse.up();
  await settled();
  const ends = [await page.inputValue('[aria-label^="Fit from this frequency"]'), await page.inputValue('[aria-label^="Fit up to this frequency"]')].map(Number);
  check("dragging across it sets what is fitted", ends[0] > 0.5 && ends[1] > 50 * ends[0] && ends[1] < 1e5, ends.join(" to "));
  await page.click("#fit-all");
  await settled();
  check("and that is undone in the same way", (await answer()) === whole);
  await page.click('#unit button:text-is("Nyquist")');
  await settled();

  // for the area of the electrode
  await page.locator("#prepare summary").first().click();
  await type("#area", "0.0707");
  check("impedances are given for the area of the electrode", (await texts()).some((t) => /^Z\u2032 \(\u03a9 cm2\u200b?\)$/.test(t)) && near((await answer()).match(/R1 \(?([\d.]+)/)?.[1], 185 * 0.0707, 0.03), `${(await texts()).join("|")} ${(await answer()).slice(0, 500)}`);
  await type("#area", "");

  // saved numbers and saved work
  await page.click("#clear");
  await showExample(page, '#examples [data-of="eis"]');
  await settled();
  const names = await page.locator("#list .name").evaluateAll((l) => l.map((n) => n.value ?? n.textContent));
  const csv = await download(page, "#csv");
  check("the table of numbers has the frequencies", csv.toString("utf8").split("\r\n")[0].includes("Frequency") || csv.toString("utf8").split("\r\n")[1].includes("Frequency"), csv.toString("utf8").slice(0, 300));
  await tool("Check the data");
  await settled();
  const passed = [await row("kk-all", 0), await row("kk-all", 1), await row("kk-all", 2)];
  check("the cell that changed is found, and only that one", passed.map((r) => r[1]).join() === "passed,passed,not passed", passed.map((r) => r.join(" ")).join(" / "));
  check("with what is left over on the figure", (await texts()).includes("Difference (% of |Z|)"), (await texts()).join("|"));
  await page.screenshot({ path: join(pictures, "kramers-kronig.png"), fullPage: true });
  await tool("Fit a circuit");
  await settled();
  await page.locator('label:has-text("Spectrum") select').first().selectOption({ label: names[2] });
  await settled();
  check("a fit of it comes with a warning", (await answer()).includes("don\u2019t pass the Kramers\u2013Kronig check"), (await answer()).slice(0, 300));
  await page.click("#fit-sound");
  await settled();
  const part = await row("circuit-all", 2);
  check("the part that passes can be fitted alone", (await answer()).includes("simplest circuit") && near(part[1], 53, 0.02), `${part.join(" ")} ${(await answer()).slice(0, 200)}`);
  if (!(await page.locator("#writeup").evaluate((d) => d.open))) await page.locator("#writeup summary").first().click();
  await settled();
  const words = await page.locator("#writeup").innerText();
  check("the text says that they were simulated, and what the pale points are", words.includes("simulated") && words.includes("Pale points were excluded from the fit") && words.includes("from 0.1 Hz to 100 kHz") && (await page.locator("#writeup mark").count()) === 0, words.slice(0, 1200));
  await page.screenshot({ path: join(pictures, "impedance.png"), fullPage: true });

  const was = [await drawn(), await answer()];
  const work = await download(page, "#work");
  page = await open();
  tool = press(page);
  await page.setInputFiles("#file", { name: "cells.quantaplot", mimeType: "", buffer: work });
  await page.waitForFunction(() => held() === 3);
  await settled(500);
  check("saved work opens with the fit and its range", (await drawn()) === was[0] && (await answer()) === was[1], (await answer()).slice(0, 300));
  await page.click("#clear");
  await page.setInputFiles("#file", { name: "numbers.csv", mimeType: "", buffer: csv });
  await page.waitForFunction(() => held() === 3);
  await settled();
  const again = await page.locator("#list .name").evaluateAll((l) => l.map((n) => n.value ?? n.textContent));
  check("the table of numbers opens again as the same spectra", again.join() === names.join() && (await texts()).includes("Z\u2032 (\u03a9)"), again.join());
  await tool("Fit a circuit");
  await settled();
  check("with a fit that gives the same", near((await row("circuit-all", 1))[2], parseFloat(film[2]), 0.002), (await row("circuit-all", 1)).join(" "));

  // a file of a potentiostat, with the phase in place of the parts
  await page.click("#clear");
  const f = Array.from({ length: 41 }, (_, i) => 10 ** (5 - i / 8));
  const cell = f.map((q) => {
    const w = 2 * Math.PI * q;
    const [R, C] = [1000, 1e-6];
    const d = 1 + (w * R * C) ** 2;
    return [q, 100 + R / d, (-w * R * R * C) / d];
  });
  await page.setInputFiles("#file", { name: "dummy.txt", mimeType: "", buffer: Buffer.from(["Frequency (Hz)\t|Z| (ohm)\tPhase (deg)", ...cell.map(([q, a, b]) => [q, Math.hypot(a, b), (Math.atan2(b, a) * 180) / Math.PI].map((v) => v.toPrecision(7)).join("\t"))].join("\n")) });
  await page.waitForFunction(() => held() === 1);
  await settled();
  await tool("Fit a circuit");
  await settled();
  const dummy = await answer();
  check("sizes and phases make an impedance too, and a dummy cell is what it is", /R0 \(?100(\.0+)?\b/.test(dummy) && /R1 1(\.0+)? k\u03a9/.test(dummy) && /C1 1(\.0+)? \u03bcF/.test(dummy), dummy.slice(0, 500));
}

/** How a file was read, and reading it again as the user says. */
async function reading() {
  const page = await open();
  const settled = (ms = 300) => page.evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);
  const texts = () => page.locator("#figure svg text").evaluateAll((l) => l.map((t) => t.textContent.trim()));
  const names = () => page.locator("#list .name").evaluateAll((l) => l.map((n) => n.value));
  const how = page.locator('#list button:text-is("How it was read")');
  const window_ = page.locator("#choose");
  const column = (n, what) => page.locator(`#choose [aria-label="${what === "is" ? `What the numbers in column ${n} are` : `What column ${n} holds`}"]`);
  const shown = async () => (await page.locator("#read-result").innerText()).replace(/\s+/g, " ");
  const x = Array.from({ length: 81 }, (_, i) => 1200 + 10 * i);
  const dip = (v, at) => 90 - 40 * Math.exp(-(((v - at) / 40) ** 2));
  const file = (k) => ["Instrument: made up", "", `Pos;First ${k};Second ${k};Flag`, ...x.map((v) => [v, dip(v, 1500).toFixed(3), dip(v, 1700).toFixed(3), 1].join(";").replaceAll(".", ",")), "", "Pos;Lamp", ...x.map((v) => `${v};${v % 7}`)].join("\n");
  const give = async (name, text, count) => {
    await page.setInputFiles("#file", [].concat(name).map((n, i) => ({ name: n, mimeType: "", buffer: Buffer.from([].concat(text)[i]) })));
    if (count) await page.waitForFunction((n) => held() === n, count);
    await settled();
  };

  await give("good.csv", csvOf({ "Wavelength (nm)": x.map((v) => v / 2), Absorbance: x.map((v) => bell(v, 1500, 90)) }), 1);
  check("a file that says all of it has no button about that in its row", (await how.count()) === 0);
  await page.locator('#list button:text-is("Look")').click();
  check("but one where its look is set", (await how.count()) === 1);
  await page.click("#clear");

  await give(["odd1.csv", "odd2.csv"], [file(1), file(2)], 6);
  check("a file with a guess in it leads to how it was read", (await how.count()) === 2 && (await page.locator("#list").innerText()).includes("Another table in this file was not read"));
  await page.locator("#list .name").nth(1).fill("My own name");
  const color = await page.locator('#list input[type="color"]').nth(1).inputValue();
  await how.first().click();
  await settled();
  check("the window says what was guessed", (await window_.innerText()).includes("nm was a guess") && (await window_.innerText()).includes("Another table"));
  check("and shows the lines with the titles and the readings", (await page.locator(".fromfile tr.titles td").allInnerTexts()).join() === "Pos,First 1,Second 1,Flag" && (await page.locator(".fromfile tr.out").first().innerText()).includes("Instrument"));
  check("with what it gives", (await shown()).startsWith("This gives 3 traces: First 1 (81 points, 1200 to 2000 nm)"), await shown());
  await column(1, "is").selectOption("raman");
  await column(4).selectOption("");
  await column(2, "is").selectOption("T");
  check("which follows what is chosen", (await shown()) === "This gives 2 traces: First 1 (81 points, 1200 to 2000 cm\u207b\u00b9) and Second 1 (81 points, 1200 to 2000 cm\u207b\u00b9).", await shown());
  await column(1).selectOption("");
  check("without positions they are counted", (await window_.innerText()).includes("No column holds the positions") && (await shown()).includes("1 to 81"), await shown());
  await column(1).selectOption("x");
  await column(1, "is").selectOption("raman");
  await column(3, "is").selectOption("T");
  await page.screenshot({ path: join(pictures, "reading.png") });
  const parted = await page.locator("#choose .warn + .warn").evaluateAll((l) => l.map((p) => Math.round(p.getBoundingClientRect().top - p.previousElementSibling.getBoundingClientRect().bottom)));
  check("warnings that follow each other make one box", parted.length > 0 && parted.every((v) => v === 0), parted.join());
  // the window of a laptop is lower than all of this, and the buttons stay at its foot
  await page.setViewportSize({ width: 1366, height: 640 });
  const hidden = await page.evaluate(() => ["#read-keep", "#read-also"].filter((s) => {
    const { left, top, bottom } = document.querySelector(s).getBoundingClientRect();
    return !document.elementFromPoint(left + 4, (top + bottom) / 2)?.matches(s);
  }));
  check("on a laptop nothing hides the two ticks for other files", hidden.length === 0, hidden.join());
  await page.setViewportSize(WIDE);
  await page.check("#read-keep");
  await page.check("#read-also");
  await page.click('#choose button:text-is("Read it like this")');
  await page.waitForFunction(() => held() === 4);
  await settled();
  check("both files are read like that", (await texts()).some((t) => t.startsWith("Raman shift (cm\u22121")) && (await names()).join() === "First 1,My own name,First 2,Second 2", `${(await names()).join()} ${(await texts()).join("|")}`);
  check("and keep the look that they had", (await page.locator('#list input[type="color"]').nth(1).inputValue()) === color);
  check("the numbers are the same", (await download(page, "#csv")).toString("utf8").includes("1500,50,"));
  await page.locator("#steps button").first().click();
  await page.waitForFunction(() => held() === 6);
  await page.locator("#steps button").nth(1).click();
  await page.waitForFunction(() => held() === 4);
  check("that can be undone, and done again", true);
  await give("odd3.csv", file(3), 6);
  check("the next file like them is read like that by itself, and says so", (await names()).slice(4).join() === "First 3,Second 3" && (await page.locator("#list li").nth(4).innerText()).includes("Read the way you set for files like this"), (await names()).join());
  const work = (await download(page, "#work")).toString("utf8");
  check("saved work holds nothing about the files on this computer", !work.includes('"opened"') && !work.includes('"at":{'));
  await how.last().click();
  await settled();
  await page.click("#read-auto");
  await page.waitForFunction(() => held() === 7);
  check("Quantaplot can read it by itself again, and forgets the other way", (await page.evaluate(() => localStorage.getItem("quantaplot-files"))) === "[]");

  // the other table, by its lines
  await page.click("#clear");
  await give("odd4.csv", file(4), 3);
  await how.first().click();
  await settled();
  const tables = page.locator("#choose .tables input");
  check("every table of the file is there to choose", (await tables.count()) === 2);
  await tables.nth(1).check();
  await settled();
  check("one with other columns takes the place of the first", (await shown()).startsWith("This gives one trace: odd4 (81 points"), await shown());
  await page.fill('[aria-label="The last line with readings"]', "97");
  await page.press('[aria-label="The last line with readings"]', "Tab");
  await settled();
  check("only some lines can be taken", /This gives one trace: odd4 \(\d\d? points/.test(await shown()) && !(await shown()).includes("81 points"), await shown());
  await page.click('#choose button:text-is("Cancel")');
  await settled();
  check("cancelling changes nothing", (await names()).length === 3);

  // standards that are cut from a calibration
  await page.click("#clear");
  await page.setInputFiles("#file", { name: "stand.csv", mimeType: "", buffer: Buffer.from("Concentration (uM),Absorbance\n0,0.002\n50,0.121\n100,0.24\n150,0.36\n200,0.474\n300,0.712") });
  await page.waitForFunction(() => held() === 1);
  await page.locator('#list button:text-is("Look")').first().click();
  await how.first().click();
  await settled();
  await page.fill('[aria-label="The last line with readings"]', "5");
  await page.press('[aria-label="The last line with readings"]', "Tab");
  await page.click('#choose button:text-is("Read it like this")');
  await settled();
  const cut = "The last 2 lines of the table were left out: \u201c200,0.474\u201d and \u201c300,0.712\u201d.";
  check("lines that are cut from a table are named under the trace", (await page.locator("#list").innerText()).includes(cut), await page.locator("#list").innerText());
  await press(page)("Series");
  await settled();
  check("and in the working of a fit", (await page.locator("#answer").textContent()).includes(cut), await page.locator("#answer").textContent());
  await press(page)("Series");

  // somebody leaves out the last readings of their own file, and the next one opens a file of the same kind
  await page.click("#clear");
  await give("group 1.csv", file(1), 3);
  await how.first().click();
  await settled();
  await page.fill('[aria-label="The last line with readings"]', "80");
  await page.press('[aria-label="The last line with readings"]', "Tab");
  await settled();
  check("the window says that this is for one file only", (await shown()).includes("(77 points") && (await window_.innerText()).includes("Their last lines are read, though they are left out here."), await shown());
  await page.check("#read-keep");
  await page.click('#choose button:text-is("Read it like this")');
  await settled();
  await give("group 2.csv", file(2), 6);
  await how.last().click();
  await settled();
  check("the next file like it keeps its last lines", (await shown()).startsWith("This gives 3 traces: First 2 (81 points"), await shown());
  await page.click("#read-auto");
  await settled();

  // a file that Quantaplot can't read
  await page.click("#clear");
  await give("alone.txt", ["Intensity", ...x.map((v) => dip(v, 1500).toFixed(2))].join("\n"));
  await page.waitForSelector('#problems button:text-is("Say how to read it")');
  check("a file that couldn\u2019t be read leads there too", (await page.locator("#problems").innerText()).includes("Say how to read it"), await page.locator("#problems").innerText());
  await page.click('#problems button:text-is("Say how to read it")');
  await settled();
  for (const [label, v] of [["The first position", "300"], ["The step from one position to the next", "2"]]) {
    await page.fill(`[aria-label="${label}"]`, v);
    await page.press(`[aria-label="${label}"]`, "Tab");
  }
  await page.click('#choose button:text-is("Read it like this")');
  await page.waitForFunction(() => held() === 1);
  await settled();
  check("and is plotted then, without the message", (await texts()).includes("Wavelength (nm)") && !(await page.locator("#problems").innerText()).includes("alone.txt"), (await texts()).join("|"));

  // what a file holds and can't be read is said
  await page.click("#clear");
  const book = (more) => ({ book: "Book1", columns: [{ name: "A", label: "nm", role: "X", cells: x }, { name: "B", label: "", role: "Y", cells: x.map((v) => dip(v, 1500)) }, { name: "C", label: "", role: "Y", cells: x, ...more }] });
  await page.setInputFiles("#file", { name: "growth.opj", mimeType: "", buffer: Buffer.from(opj([book({ single: true, type: 0x6002 })])) });
  await page.waitForFunction(() => held() === 1 && !document.querySelector("#problems .small"));
  check("a column that couldn\u2019t be read is told", /growth\.opj: One column is stored in a way that isn't known here and couldn't be read \(Book1 C\)/.test(await page.locator("#problems").innerText()), await page.locator("#problems").innerText());

  // a workbook with two sheets
  await page.click("#clear");
  const sheet = [["Pos", "Dots", "Lamp"], ...x.map((v) => [v, dip(v, 1500), dip(v, 1800)])];
  await give("book.xlsx", [xlsx(sheet)], 2);
  await how.first().click();
  await settled();
  check("columns of a sheet go by their letters", (await page.locator(".fromfile thead span").allInnerTexts()).join() === "A,B,C" && !(await window_.innerText()).includes("Columns are separated by"));
  await column(3).selectOption("");
  await page.click('#choose button:text-is("Read it like this")');
  await page.waitForFunction(() => held() === 1);
  check("a sheet is read by hand as well", (await names()).join() === "Dots", (await names()).join());

  // pasted cells
  await page.click("#clear");
  await page.evaluate((t) => {
    const d = new DataTransfer();
    d.setData("text/plain", t);
    document.body.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true }));
  }, x.map((v) => `${v}\t${dip(v, 1500)}\t${dip(v, 1800)}`).join("\n"));
  await page.waitForFunction(() => held() === 2);
  await settled();
  await how.first().click();
  await settled();
  check("so are cells that were pasted", (await window_.innerText()).includes("How what you pasted is read") && (await shown()).startsWith("This gives 2 traces: Pasted 1 (81 points"), await shown());
  await page.click('#choose button:text-is("Cancel")');

  // a series of files, none of which says what it holds
  await page.click("#clear");
  const runs = [1, 2, 3, 4, 5, 6];
  await give(runs.map((k) => `run${k}.txt`), runs.map((k) => x.map((v) => `${v / 2}\t${dip(v, 1400 + 50 * k)}`).join("\n")), 6);
  const say = (name, kind) => page.selectOption(`#list select[aria-label="What ${name} measures"]`, kind);
  const kinds = async () => (await page.locator('#list select[aria-label^="What "]').evaluateAll((l) => l.map((s) => s.value))).join();
  const told = async () => (await page.locator("#problems").innerText()).replace(/\s+/g, " ");
  const state = async () => `${await kinds()}; ${await page.inputValue("#norm")}; ${await told()}`;
  // what follows within a moment would be one step with the opening
  await settled(600);
  await say("run1", "excitation");
  check("what is said of one goes for all that were opened with it, and the page says so", (await kinds()) === Array(6).fill("excitation").join() && (await page.inputValue("#norm")) === "none" && (await told()).includes("Also set for the 5 others that were opened with it. Only this one"), await state());
  await page.click("#undo");
  await page.waitForFunction(() => document.querySelector('#list select[aria-label="What run1 measures"]').value === "other");
  check("which is one step to take back", (await kinds()) === Array(6).fill("other").join() && !(await told()).includes("Also set"), await state());
  await say("run1", "decay");
  await say("run1", "excitation");
  check("another answer goes for all of them again", (await kinds()) === Array(6).fill("excitation").join(), await state());
  await page.click('#problems button:text-is("Only this one")');
  check("or it was meant for one alone", (await kinds()) === ["excitation", ...Array(5).fill("other")].join() && !(await told()).includes("Also set"), await state());
  await say("run2", "emission");
  await say("run6", "excitation");
  check("one that was set already keeps what it is, and so do the others when one of them is set later", (await kinds()) === "excitation,emission,emission,emission,emission,excitation", await state());

  // the reader for instrument files is large, and here it comes over a slow line
  const slow = await open();
  const rest = (ms) => slow.evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);
  const there = () => slow.evaluate(() => held());
  const problems = () => slow.locator("#problems").innerText();
  let go;
  const wait = new Promise((r) => (go = r));
  await slow.route("**/vendor/openreadout/index.js", async (route) => {
    await wait;
    await route.continue();
  });
  const plain = Buffer.from(csvOf({ "Wavelength (nm)": x, Absorbance: x.map((v) => dip(v, 1500)) }));
  await slow.setInputFiles("#file", [["one.csv", plain], ["unknown.bin", Buffer.from(Array.from({ length: 900 }, (_, i) => (i * 37) % 256))], ["two.csv", plain]].map(([name, buffer]) => ({ name, mimeType: "", buffer })));
  const loading = slow.getByText("Loading the reader for instrument files");
  await loading.waitFor();
  check("a file is drawn while the next ones are read", (await there()) === 1 && (await slow.locator("#figure svg text").allTextContents()).includes("Wavelength (nm)"));
  await rest(1200);
  go();
  await slow.waitForFunction(() => held() === 2);
  await rest(600);
  check("the page says what it is loading, and then how it went", (await loading.count()) === 0 && (await problems()).includes("unknown.bin: Quantaplot doesn\u2019t know this kind of file"), await problems());
  await slow.locator("#steps button").first().click();
  await rest(600);
  check("Undo takes back all files that were opened together", (await there()) === 0, String(await there()));
  await slow.close();
}

/** Two-dimensional NMR spectra. */
async function nmr2d() {
  const page = await open();
  const { settled, press, kind, texts, lines, words, ends, row, tool } = onMaps(page);
  const paper = async (x, y) => {
    await page.evaluate(() => scrollTo(0, 0));
    const b = await page.locator("#paper").boundingBox();
    return [b.x + x * b.width, b.y + y * b.height];
  };

  await showExample(page);
  await kind("1H,13C 2D");
  check("an edited HSQC spectrum has a colour for each sign", (await lines()).length === 2 && (await texts("#figure .key")).join() === "CH, CH3,CH2", JSON.stringify([await lines(), await texts("#figure .key")]));
  const tint = row("HSQC").locator("input[type=color]");
  const usual = await tint.inputValue();
  await tint.fill("#f45600");
  await settled();
  check("which isn't red beside an orange one", (await lines()).map(([c]) => c).join() === "#f45600,#257de0", JSON.stringify(await lines()));
  await tint.fill(usual);
  await settled();
  check("with the spectra of both nuclei beside it", (await page.locator("#figure .edge").count()) === 2 && (await page.locator("#plane-beside option:checked").innerText()).startsWith("Automatic (Ethyl"), await page.locator("#plane-beside option:checked").innerText());
  check("one map is shown at a time", !(await row("HMBC").locator("input[type=checkbox]").first().isChecked()));
  await press("Cross peaks");
  await settled(100);
  check("its peaks are listed as for a paper", (await words()).endsWith("7.86/131.6 (CH or CH3), 6.63/113.8 (CH or CH3), 4.31/60.3 (CH2), 1.36/14.4 (CH or CH3)."), await words());
  await byLabel(page, "Report the peak at 7.26/77.2").check();
  await settled();
  check("that of the solvent only if one asks for it", (await words()).includes("6.63/113.8 (CH or CH3), 7.26/77.2 (CH or CH3), 4.31"), await words());
  await byLabel(page, "Report the peak at 7.26/77.2").uncheck();
  await settled();
  check("the tabs stay in their column", await page.evaluate(() => { const [a, b] = ["#tabs", ".stage"].map((q) => document.querySelector(q).getBoundingClientRect()); return a.left >= b.left && a.right <= b.right; }));
  await byLabel(page, "Name of the peak at 4.31/60.3").fill("OCH2");
  await page.keyboard.press("Tab");
  await settled();
  check("a name goes on the figure and into the text", (await texts("#figure .spots")).includes("OCH2") && (await words()).includes("4.31/60.3 (OCH2)"), await words());
  await page.screenshot({ path: join(pictures, "nmr2d.png"), fullPage: true });
  const before = await ends();
  await page.mouse.move(...(await paper(0.3, 0.3)));
  await page.mouse.down();
  await page.mouse.move(...(await paper(0.5, 0.5)));
  await page.mouse.move(...(await paper(0.6, 0.6)));
  await page.mouse.up();
  await settled();
  const zoomed = (await ends()).map(Number);
  check("dragging zooms along both axes", before.join("") === "" && zoomed.every(Number.isFinite) && zoomed[1] > zoomed[0] && zoomed[3] > zoomed[2] && zoomed[3] < 135, zoomed.join());
  await page.mouse.dblclick(...(await paper(0.5, 0.5)));
  await settled();
  check("and a double-click shows all peaks again", (await ends()).join("") === "", (await ends()).join());
  await page.fill("#y0", "50");
  await page.keyboard.press("Enter");
  await settled(200);
  const above = await ends();
  check("one end of the axis that runs downwards can be typed in", above[2] === "50" && Number(above[3]) > 130, above.join());
  await page.fill("#y1", "90");
  await page.keyboard.press("Enter");
  await settled(200);
  check("and then the other", (await ends()).slice(2).join() === "50,90" && (await texts()).includes("60") && !(await texts()).includes("120"), (await ends()).join());
  await page.mouse.dblclick(...(await paper(0.5, 0.5)));
  await settled();
  await row("HMBC").locator("input[type=checkbox]").first().check();
  await settled(200);
  check("two maps lie over each other", (await texts("#figure .key")).join() === "HSQC, CH, CH3,HSQC, CH2,HMBC" && (await lines()).length === 3, (await texts("#figure .key")).join());
  const long = (await lines()).reduce((s, [, n]) => s + n, 0);
  await page.locator("#plane-low").fill("8");
  await settled(200);
  check("a higher lowest contour leaves less", (await lines()).reduce((s, [, n]) => s + n, 0) < long);
  await page.locator("#plane-low").fill("0");
  await page.evaluate(() => (document.querySelector("#writeup").open = true));
  await settled(200);
  const caption = await page.locator("#writeup .text").first().innerText();
  check("the caption says what the colours and the lines beside it are", caption.includes("1H,13C HSQC and 1H,13C HMBC spectra of") && caption.includes("CH2 peaks have the opposite sign to CH and CH3 peaks") && caption.includes("Contour levels increase by a factor of ") && caption.includes("the 13C NMR spectrum is shown on the left"), caption);

  // the steps from the signals
  await row("HMBC").locator("input[type=checkbox]").first().uncheck();
  await page.locator("#plane-steps summary").click();
  await settled();
  const upright = JSON.stringify(await lines());
  await byLabel(page, "zero-order phase, in degrees").first().fill("60");
  await page.keyboard.press("Tab");
  await settled();
  check("the phase can be turned by hand", JSON.stringify(await lines()) !== upright);
  await page.click("#plane-phase-again");
  await settled();
  check("and found again", JSON.stringify(await lines()) === upright);
  await page.locator("#plane-steps input[aria-label^='Where a peak is now across']").fill("7.26");
  await page.locator("#plane-steps input[aria-label^='Where it is now upwards']").fill("77.2");
  await page.locator("#plane-steps input[aria-label^='Where it belongs across']").fill("7.36");
  await page.locator("#plane-steps input[aria-label^='Where it belongs upwards']").fill("78.2");
  await page.click("#place-plane");
  await settled();
  check("a known peak moves the map", (await words()).includes("7.96/132.6"), await words());
  await page.click("#line-up");
  await settled();
  check("and the spectra beside it line it up", (await words()).includes("7.86/131.6"), await words());
  await page.selectOption("[aria-label='Experiment']", "H2BC");
  await settled();
  check("an H2BC spectrum has no signs, so none are told apart", (await texts("#figure .key")).join("") !== "CH, CH3,CH2" && !(await page.locator("#plane-flip").count()), (await texts("#figure .key")).join());
  await page.selectOption("[aria-label='Experiment']", "HSQC");
  await settled();

  await kind("1H,1H 2D");
  await tool("Cross peaks", "#cross-text");
  check("a COSY spectrum has its diagonal and its pairs", (await words()).endsWith("7.86\u20136.63, 4.31\u20131.36.") && (await lines()).length > 0, await words());

  // names typed at the signals of the spectrum along the axes
  await kind("1H NMR");
  await press("Signals");
  await settled();
  for (const [at, name] of [["4.310", "H-5"], ["1.360", "CH3"]]) {
    await byLabel(page, `What the signal at ${at} ppm comes from`).fill(name);
    await page.keyboard.press("Tab");
    await settled();
  }
  await kind("1H,1H 2D");
  await tool("Cross peaks", "#cross-text");
  check("pairs take the names of their signals", (await words()).endsWith("7.86\u20136.63, 4.31\u20131.36 (H-5/CH3)."), await words());
  await kind("1H,13C 2D");
  await tool("Cross peaks", "#cross-text");
  check("and one that was typed for a pair stays", (await words()).includes("4.31/60.3 (OCH2), 1.36/14.4 (CH3)"), await words());

  // work of version 0.34.0 doesn't say that peaks take these names
  await byLabel(page, "Name the peak at 1.36/14.4 on the figure").check();
  await settled();
  const now = await texts("#figure .spots");
  const work = (await download(page, "#work")).toString("utf8").replace(/,\s*"given": true/, "");
  await page.click("#clear");
  await page.setInputFiles("#file", { name: "work.json", mimeType: "", buffer: Buffer.from(work) });
  await page.waitForFunction(() => held() > 10);
  await settled(600);
  const then = await texts("#figure .spots");
  check("on a figure of older work a peak keeps its shifts", now.includes("CH3") && then.includes("1.36, 14.4") && then.includes("OCH2") && !then.includes("CH3"), JSON.stringify([now, then]));
}

/** Diffusion, saved work with maps, and folders of a spectrometer. */
async function dosy() {
  const page = await open();
  const { settled, kind, texts, lines, words, tool } = onMaps(page);

  await showExample(page);
  await kind("DOSY");
  await tool("Diffusion", "#molecules-found");
  const found = () => page.locator("#molecules-found tbody tr").evaluateAll((l) => l.map((r) => r.cells[1].textContent.split(" ")[0]));
  const right = (all, ...to) => all.length === to.length && all.every((v, i) => Math.abs(v / to[i] - 1) < 0.02);
  check("diffusion tells the molecules of a mixture apart", right(await found(), 23, 16, 2.2), (await found()).join());
  await page.locator("#molecules-found tbody tr").nth(1).locator("input[type=text]").fill("Ester");
  await page.keyboard.press("Tab");
  await settled();
  check("which can have names on the map", (await texts()).some((t) => t.includes("Ester")), (await texts()).join("|"));
  await page.locator("#plane-steps summary").click();
  await byLabel(page, "Shift of the signal whose D is known, in ppm").fill("7.26");
  await byLabel(page, "Its known D, in 10").fill("30");
  await page.click("#calibrate");
  await settled();
  check("which stay when the gradients are calibrated", right(await found(), 30, 20.9, 2.87) && (await page.locator("#molecules-found tbody tr").nth(1).locator("input[type=text]").inputValue()) === "Ester" && (await texts()).some((t) => t.includes("Ester")), (await found()).join());
  await page.keyboard.press("Control+z");
  await settled();
  await page.screenshot({ path: join(pictures, "dosy.png"), fullPage: true });
  await page.selectOption("[aria-label='What to show on the figure']", "decay");
  await settled();
  check("the decays are plotted with their fits", (await texts()).some((t) => /ppm: \d/.test(t)) && !(await page.locator("#figure .contours").count()), (await texts()).join("|"));
  await page.screenshot({ path: join(pictures, "decay.png"), fullPage: true });
  await page.selectOption("[aria-label='What to show on the figure']", "map");

  // saved work
  await kind("1H,13C 2D");
  await tool("Cross peaks", "#cross-text");
  await byLabel(page, "Name of the peak at 4.31/60.3").fill("OCH2");
  await page.keyboard.press("Tab");
  await settled();
  const kept = [JSON.stringify(await lines()), await words()];
  const csv = (await download(page, "#csv")).toString("utf8");
  check("the numbers of a map go into a table", csv.split("\n").length > 100 && csv.split("\n")[3].split(",").length > 100, csv.slice(0, 200));
  const work = await download(page, "#work");
  await page.click("#clear");
  await page.setInputFiles("#file", { name: "work.json", mimeType: "", buffer: work });
  await page.waitForFunction(() => held() > 10);
  await settled(600);
  await tool("Cross peaks", "#cross-text");
  check("saved work opens with its maps and names", JSON.stringify(await lines()) === kept[0] && (await words()) === kept[1], await words());

  // folders of a spectrometer
  await page.click("#clear");
  const root = mkdtempSync(join(tmpdir(), "nmr2d-"));
  const put = (name, files) => Object.entries(files).forEach(([file, bytes]) => {
    mkdirSync(dirname(join(root, name, file)), { recursive: true });
    writeFileSync(join(root, name, file), bytes);
  });
  put("ester/3", brukerHsqc([{ H: 7.3, C: 128, high: 2 }, { H: 3.6, C: 55, high: -2 }, { H: 1.1, C: 18, high: 3 }, { H: 6.6, C: 110, high: 2 }, { H: 6.54, C: 110, high: -0.35 }, { H: 4.8, C: 1.2, high: 1.5 }], { title: "Ester", phase: 40 }));
  put("ester/4", brukerDiffusion([{ ppm: 7.3, n: 2, D: 1.5e-9 }, { ppm: 3.6, n: 3, D: 3e-10 }], { title: "Mixture", phase: 25 }));
  await page.setInputFiles("#folder", root);
  await page.waitForFunction(() => held() === 2);
  await kind("1H,13C 2D");
  await tool("Cross peaks", "#cross-text");
  await settled();
  check("a folder with an HSQC experiment opens", / 7\.30\/1(28\.0|27\.9|28\.1) \(CH or CH3\), .*3\.60\/5(5\.0|4\.9|5\.1) \(CH2\), 1\.10\/1(8\.0|7\.9|8\.1) \(CH or CH3\)\.$/.test(await words()), await words());
  const weak = await page.locator("#cross-peaks tbody tr:not(.off)", { hasText: "unclear" }).evaluateAll((l) => l.map((r) => r.cells[0].textContent));
  check("a weak trace beside a strong peak isn\u2019t called a CH2 group", weak.length === 1 && Math.abs(weak[0] - 6.54) < 0.02 && (await words()).includes(`${weak[0]}/`) && (await words()).split("(CH2)").length === 2, `${weak.join()} | ${await words()}`);
  // a signal right at the end of the carbon axis, as of water, which is on no carbon
  const outer = page.locator("#cross-peaks tbody tr.off");
  const inWords = async () => /4\.80\/(0|1)\.\d \(CH or CH3\)/.test(await words());
  const saysSo = async () => /1 near the ends of the vertical axis can be noise\. It isn.t reported unless you tick it\./.test(await page.locator("body").innerText());
  const before = [await outer.count(), await outer.first().textContent().catch(() => ""), await inWords(), await saysSo()];
  check("a peak at the end of the carbon axis is listed as unclear, and isn\u2019t reported unasked", before[0] === 1 && /^4\.80.*unclear/.test(before[1]) && !before[2] && before[3], `${before.join(" | ")} | ${await words()}`);
  await byLabel(page, /^Report the peak at 4\.80/).check();
  await settled();
  check("one tick reports it", (await outer.count()) === 0 && (await inWords()) && !(await saysSo()), await words());
  await kind("DOSY");
  await tool("Diffusion", "#molecules-found");
  await settled();
  check("and one with a diffusion experiment", right(await found(), 15, 3), (await found()).join());

  // a sample in D2O whose HDO is slower than it should be
  await page.click("#clear");
  const heavy = mkdtempSync(join(tmpdir(), "dosy-"));
  for (const [file, bytes] of Object.entries(brukerDiffusion([{ ppm: 4.7, n: 4, D: 1.52e-9 }, { ppm: 1.1, n: 3, D: 8e-10 }], { title: "Alcohol", phase: 25 }))) {
    mkdirSync(dirname(join(heavy, "6", file)), { recursive: true });
    writeFileSync(join(heavy, "6", file), file === "acqus" ? Buffer.from(Buffer.from(bytes).toString("latin1").replace("<CDCl3>", "<D2O>").replace("TE= 298.0", "TE= 298.15"), "latin1") : bytes);
  }
  await page.setInputFiles("#folder", heavy);
  await page.waitForFunction(() => held() === 1);
  await page.evaluate(() => (document.querySelector("#plane-steps").open = true));
  await tool("Diffusion", "#molecules-found");
  await settled();
  const doubted = await page.locator("#hdo").innerText().catch(() => "");
  const offered = [await byLabel(page, "Shift of the signal whose D is known, in ppm").inputValue(), await byLabel(page, "Its known D, in 10").inputValue()];
  check("HDO that is too slow is told, with what to do", /^HDO, at 4\.70 ppm, has D = 15\.2 here, and 19\.0 .* in pure D2O at 25 \u00b0C\. .*Calibrate with HDO$/.test(doubted) && offered.join() === "4.70,19.02", `${doubted} | ${offered.join()}`);
  await page.click("#calibrate-hdo");
  await settled();
  check("and one click corrects all by it", right(await found(), 19.02, 10.01) && !(await page.locator("#hdo").count()) && /89\.\d% of what the file says, from HDO at 4\.70 ppm/.test(await page.locator("#plane-steps").innerText()), `${(await found()).join()} | ${await page.locator("#plane-steps .small").allInnerTexts()}`);

  // free and bound ligand in one signal
  await page.click("#clear");
  const dots = mkdtempSync(join(tmpdir(), "dosy-"));
  mkdirSync(join(dots, "5"));
  for (const [file, bytes] of Object.entries(brukerDiffusion([{ ppm: 7.3, n: 2, D: 1.5e-9 }, { ppm: 5.3, n: 1, D: 1.5e-9 }, { ppm: 5.3, n: 4, D: 2e-10 }], { title: "Dots", phase: 25 }))) {
    mkdirSync(dirname(join(dots, "5", file)), { recursive: true });
    writeFileSync(join(dots, "5", file), bytes);
  }
  await page.setInputFiles("#folder", dots);
  await page.waitForFunction(() => held() === 1);
  await tool("Diffusion", "#molecules-found");
  await settled();
  const told = async () => /One D doesn.t fit well at 5\.30 ppm, as if two kinds of molecules had a signal there\./.test(await page.locator("body").innerText());
  const [before2, two] = [await told(), byLabel(page, "Two kinds of molecules at 5.30 ppm")];
  await two.check();
  await settled();
  const slow = await page.locator("#diffusion tbody tr", { hasText: "5.30" }).evaluate((r) => r.cells[3].textContent);
  check("a signal of free and bound ligand is told, and split with one tick", before2 && !(await told()) && /^(79|80|81)\.\d \u00b1 \d\.\d$/.test(slow), `${before2} | ${await told()} | ${slow}`);

  // a file that doesn't say how long the pulses were
  await page.click("#clear");
  const bare = mkdtempSync(join(tmpdir(), "dosy-"));
  for (const [file, bytes] of Object.entries(brukerDiffusion([{ ppm: 7.3, n: 2, D: 1.5e-9 }], { title: "No pulse", phase: 25 }))) {
    mkdirSync(dirname(join(bare, "7", file)), { recursive: true });
    writeFileSync(join(bare, "7", file), file === "acqus" ? Buffer.from(Buffer.from(bytes).toString("latin1").replace(/ 1000 /, " 0 "), "latin1") : bytes);
  }
  await page.setInputFiles("#folder", bare);
  await page.waitForFunction(() => held() === 1);
  await page.evaluate(() => (document.querySelector("#plane-steps").open = true));
  await settled();
  const warned = () => page.locator("#plane-steps .warn").allInnerTexts();
  check("a time that the file doesn't give is asked for", (await warned()).some((t) => t.includes("how long the gradient pulses")), (await warned()).join("|"));
  await byLabel(page.locator("#plane-steps"), "Length of the gradient pulse, in ms").fill("3");
  await page.keyboard.press("Tab");
  await settled();
  check("and once it is typed in, that is enough", !(await warned()).some((t) => t.includes("how long the gradient pulses")), (await warned()).join("|"));
  await page.click("#undo");
  await settled();
  await page.click('#plane-steps .warn button:text-is("2 ms is right")');
  await settled();
  check("or the usual one is right", !(await warned()).some((t) => t.includes("how long the gradient pulses")) && (await byLabel(page.locator("#plane-steps"), "Length of the gradient pulse, in ms").inputValue()) === "2", (await warned()).join("|"));
  await page.setViewportSize({ width: 390, height: 844 });
  check("maps fit on a phone", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: join(pictures, "phone-dosy.png"), fullPage: true });
}

/** Heat flows and masses against temperature. */
async function heat() {
  let page = await open();
  let tool = press(page);
  const settled = (ms = 250) => page.evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);
  const texts = () => page.locator("#figure svg text").evaluateAll((l) => l.map((t) => t.textContent.replace(/\u200b/g, "").trim()));
  const answer = async () => (await page.locator("#answer").innerText()).replace(/\s+/g, " ");
  const strokes = () => page.locator("#figure svg g[clip-path] path").evaluateAll((l) => l.map((p) => p.getAttribute("d")));
  const cells = (table) => page.locator(`${table} tbody tr`).evaluateAll((l) => l.map((r) => [...r.children].map((c) => c.querySelector("input:not([type=radio]):not([type=checkbox])")?.value ?? c.textContent.trim())));
  const type = async (at, v) => {
    await page.fill(at, v);
    await page.press(at, "Tab");
    await settled();
  };
  const drag = async (a, b) => {
    const ticks = await page.evaluate(() => [...document.querySelectorAll("#figure svg text")].map((t) => ({ v: t.textContent.trim(), b: t.getBoundingClientRect() })).filter((t) => /^\d+$/.test(t.v)).map((t) => ({ v: Number(t.v), x: t.b.left + t.b.width / 2, y: t.b.top })));
    const low = Math.max(...ticks.map((t) => t.y));
    const on = ticks.filter((t) => Math.abs(t.y - low) < 3).sort((p, q) => p.x - q.x);
    const at = (v) => on[0].x + ((v - on[0].v) * (on.at(-1).x - on[0].x)) / (on.at(-1).v - on[0].v);
    await page.mouse.move(at(a), low - 60);
    await page.mouse.down();
    await page.mouse.move(at(b), low - 60, { steps: 5 });
    await page.mouse.up();
    await settled();
  };
  const near = (s, v, by) => Math.abs(Number(String(s).replace("\u2212", "-")) - v) <= by;

  // a polyester that is heated, cooled and heated again
  await showExample(page, '#examples [data-of="dsc"]');
  await settled();
  check("a heat flow says which way exothermic peaks point", (await texts()).some((t) => /^Heat flow \(W g.*exo up$/.test(t)) && (await texts()).includes("Temperature (\u00b0C)"), (await texts()).join("|"));
  check("and has a tool of its own", (await page.locator("#tools button").allInnerTexts()).join() === "Transitions,Fit a formula", (await page.locator("#tools button").allInnerTexts()).join());
  await tool("Transitions");
  await settled();
  const first = await cells("#heat");
  check("a glass transition, a crystallisation and a melting peak are found", first.length === 3 && near(first[0][4], 76, 1.5) && near(first[1][4], 131, 2) && near(first[2][4], 251, 2), JSON.stringify(first));
  check("with their heats", near(first[1][7], 31, 0.7) && near(first[2][7], 43, 1), JSON.stringify(first));
  check("those of all runs are in a table", (await page.locator("#heat-all tbody tr").count()) >= 3, String(await page.locator("#heat-all tbody tr").count()));
  await page.selectOption('[aria-label="Polymer whose crystallinity is calculated"]', "PET");
  await settled();
  check("a polymer gives a crystallinity", /Crystallinity [789]\.\d%/.test(await answer()), (await answer()).slice(0, 900));
  await page.screenshot({ path: join(pictures, "dsc.png"), fullPage: true });
  await page.locator("#writeup summary").first().click();
  await settled();
  const caption = () => page.locator("#writeup .text").first().innerText();
  check("the caption says what the labels give", (await caption()).includes("Labels give peak and glass transition temperatures in \u00b0C."), await caption());
  await page.selectOption('[aria-label="What is written at the peaks"]', "heats");
  await settled();
  check("a glass transition has no enthalpy there", (await caption()).includes("Labels give peak and glass transition temperatures in \u00b0C, and the enthalpies of the peaks."), await caption());
  await page.selectOption('[aria-label="What is written at the peaks"]', "both");
  await settled();
  const up = await strokes();
  await page.selectOption("#exo", "down");
  await settled();
  check("the curve can be drawn the other way at once", (await texts()).some((t) => /exo down$/.test(t)) && (await strokes()).join() !== up.join(), (await texts()).join("|"));
  const down = await cells("#heat");
  check("and nothing else changes", JSON.stringify(down) === JSON.stringify(first), JSON.stringify(down));
  await page.selectOption('[aria-label="What dragging does"]', "peak");
  await drag(225, 265);
  check("dragging marks a peak", (await answer()).includes("You set where it begins and ends.") && near((await cells("#heat")).at(-1)[7], 42.5, 1.5), JSON.stringify(await cells("#heat")));
  await page.click("#undo-limits");
  await settled();
  check("which can be undone", JSON.stringify(await cells("#heat")) === JSON.stringify(first));
  await page.getByRole("button", { name: "K", exact: true }).click();
  await settled();
  check("temperatures can be in kelvins", (await texts()).includes("Temperature (K)"), (await texts()).join("|"));

  // columns from a student's spreadsheet, with a mass in the wrong direction and none in mg
  await page.click("#clear");
  const bell = (T, at, wide) => Math.exp(-(((T - at) / wide) ** 2));
  const run = Array.from({ length: 1501 }, (_, i) => 40 + i * 0.12);
  // 50 J/g at 10 degrees a minute, of 5 mg
  const flow = (T) => 1.2 + 0.002 * T + (5 * 50) / (6 * 3 * Math.sqrt(Math.PI)) * bell(T, 160, 3);
  await page.setInputFiles("#file", { name: "wax.csv", mimeType: "", buffer: Buffer.from(["Time (min),Temperature (\u00b0C),Heat flow (mW)", ...run.map((T) => `${((T - 40) / 10).toFixed(4)},${T.toFixed(3)},${flow(T).toFixed(5)}`)].join("\n")) });
  await page.waitForFunction(() => held() === 1);
  await settled();
  await tool("Transitions");
  await settled();
  check("a plain table opens as a DSC curve, without a mass", (await texts()).some((t) => /^Heat flow \(mW\)/.test(t)) && /2(49|50|51)(\.\d)? mJ/.test(await answer()), (await answer()).slice(0, 600));
  await page.locator("#prepare summary").first().click();
  await type("#mass", "5");
  check("the mass gives the heat in J/g", /(49|50|51)\.\d J\/g/.test(await answer()) && (await texts()).some((t) => /W g/.test(t)), (await answer()).slice(0, 600));
  const way = /Enthalpy \(exothermic\)/.test(await answer());
  await page.click("#turn-heat");
  await settled();
  check("the heat flow can be turned over", /Enthalpy \(exothermic\)/.test(await answer()) !== way, (await answer()).slice(0, 600));

  // a salt on a thermobalance
  await page.click("#clear");
  await showExample(page, '#examples [data-of="tga"]');
  await settled();
  const both = await texts();
  check("a mass and its rate have an axis each", both.includes("Mass (%)") && both.some((t) => t.startsWith("Rate of mass loss (%")), both.join("|"));
  await tool("Mass losses");
  await settled();
  const steps = await cells("#weight");
  check("three steps are found", steps.length === 3 && [12.3, 19.2, 30.1].every((v, i) => near(steps[i][4].replace("%", ""), v, 0.2)), JSON.stringify(steps));
  await type("#molar", "CaC2O4\u00b7H2O");
  await page.locator('#weight input[type="radio"]').first().click();
  await settled();
  check("a formula says that water left", /1[78]\.\d g\/mol as much as H2O/.test(await answer()), (await answer()).slice(0, 900));
  await page.screenshot({ path: join(pictures, "tga.png"), fullPage: true });
  if (!(await page.locator("#prepare").evaluate((d) => d.open))) await page.locator("#prepare summary").first().click();
  await type("#whole", "300");
  const later = await cells("#weight");
  check("the mass at a temperature is taken as 100%", near(later[1][4].replace("%", ""), 21.8, 0.3), JSON.stringify(later));
  if (!(await page.locator("#writeup").evaluate((d) => d.open))) await page.locator("#writeup summary").first().click();
  await settled();
  const words = await page.locator("#writeup").innerText();
  check("the text says what was done", words.includes("in % of that at 300 \u00b0C") && words.includes("DTG curve of") && words.includes("Labels give mass changes in % of the mass at 300 \u00b0C."), words.slice(0, 1500));
  const was = [await page.locator("#figure svg").first().innerHTML(), await answer()];
  const work = await download(page, "#work");
  page = await open();
  tool = press(page);
  await page.setInputFiles("#file", { name: "salt.quantaplot", mimeType: "", buffer: work });
  await page.waitForFunction(() => held() === 2);
  await settled(400);
  check("saved work opens with all of it", (await page.locator("#figure svg").first().innerHTML()) === was[0] && (await answer()) === was[1], (await answer()).slice(0, 300));

  // a polymer that was still wet: 5% of the dry one are lost by 337 \u00b0C
  await page.click("#clear");
  const damp = (T) => 100 - 6 / (1 + Math.exp(-(T - 90) / 6)) - 88 / (1 + Math.exp(-(T - 360) / 8));
  await page.setInputFiles("#file", { name: "wet.csv", mimeType: "", buffer: Buffer.from(["Temperature (\u00b0C),Time (min),Mass (%)", ...Array.from({ length: 1101 }, (_, i) => 40 + i / 2).map((T) => `${T},${((T - 40) / 10).toFixed(4)},${damp(T).toFixed(4)}`)].join("\n")) });
  await page.waitForFunction(() => held() === 1);
  await tool("Mass losses");
  await settled();
  const wet = await cells("#weight-all");
  check("a wet sample is counted from where it is dry, too", wet.length === 2 && Number(wet[0][1]) < 120 && near(wet[1][1], 337, 2) && wet[1][0].includes("with 100% at") && (await page.locator("#weight-wet").count()) === 1, JSON.stringify(wet));
  // one that loses its mass elsewhere
  const other = (T) => 100 - 60 / (1 + Math.exp(-(T - 480) / 8));
  await page.setInputFiles("#file", { name: "other.csv", mimeType: "", buffer: Buffer.from(["Temperature (\u00b0C),Time (min),Mass (%)", ...Array.from({ length: 1101 }, (_, i) => 40 + i / 2).map((T) => `${T},${((T - 40) / 10).toFixed(4)},${other(T).toFixed(4)}`)].join("\n")) });
  await page.waitForFunction(() => held() === 2);
  await page.locator('#weight input[type="radio"]').last().click();
  const elsewhere = page.locator("#others-doubts", { hasText: "It has no step near" });
  await elsewhere.waitFor();
  check("a sample without this step says where it has some", /It has no step near 360 \u00b0C, only at 480 \u00b0C\./.test(await elsewhere.innerText()), await elsewhere.innerText());

  // mass and heat flow of one run
  await page.click("#clear");
  const left = (T) => 100 - 20 / (1 + Math.exp(-(T - 150) / 4));
  await page.setInputFiles("#file", { name: "both.csv", mimeType: "", buffer: Buffer.from(["Temperature (\u00b0C),Time (min),Mass (%),Heat flow (W/g) Exo Up", ...run.map((T) => `${T.toFixed(3)},${((T - 40) / 10).toFixed(4)},${left(T).toFixed(4)},${(-0.2 - bell(T, 150, 8)).toFixed(5)}`)].join("\n")) });
  await page.waitForFunction(() => held() === 2);
  await settled();
  check("a run with both has the mass on the left and the heat flow on the right", (await texts()).includes("Mass (%)") && (await texts()).some((t) => /^Heat flow/.test(t)) && (await page.locator("#tools button").allInnerTexts()).join() === "Transitions,Mass losses,Fit a formula", (await texts()).join("|"));
  await tool("Mass losses");
  await settled();
  await page.click("#add-dtg");
  await page.waitForFunction(() => held() === 3);
  await settled();
  check("the rate of the loss takes the place of the heat flow", (await texts()).some((t) => t.startsWith("Rate of mass loss")) && !(await texts()).some((t) => /^Heat flow/.test(t)), (await texts()).join("|"));
  await page.setViewportSize({ width: 390, height: 844 });
  await settled();
  check("it all fits on a phone", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}

/** Sizes, correlograms and zeta potentials from light scattering. */
async function scatter() {
  let page = await open();
  let tool = press(page);
  const settled = (ms = 250) => page.evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);
  const texts = () => page.locator("#figure svg text").evaluateAll((l) => l.map((t) => t.textContent.replace(/\u200b/g, "").trim()));
  const answer = async () => (await page.locator("#answer").innerText()).replace(/\s+/g, " ");
  const cells = (table) => page.locator(`${table} tbody tr`).evaluateAll((l) => l.map((r) => [...r.children].map((c) => c.textContent.trim())));
  const tab = async (name) => {
    await page.click(`#tabs button:text-is("${name}")`);
    await settled();
  };
  /** Where a power of ten or another number stands on the horizontal axis. */
  const spots = () => page.evaluate(() => {
    const all = [...document.querySelectorAll("#figure svg text")].map((t) => ({ v: t.querySelector("tspan") ? String(10 ** Number(t.querySelector("tspan").textContent.replace("\u2212", "-"))) : t.textContent.trim(), b: t.getBoundingClientRect() })).filter((t) => /^1(0+)?$/.test(t.v));
    const low = Math.max(...all.map((t) => t.b.top));
    return all.filter((t) => Math.abs(t.b.top - low) < 3).map((t) => ({ v: Number(t.v), x: t.b.left + t.b.width / 2, y: t.b.top }));
  });
  const drag = async (a, b) => {
    const [p, q] = (await spots()).sort((m, n) => m.v - n.v).slice(-2);
    const at = (v) => p.x + ((q.x - p.x) * Math.log(v / p.v)) / Math.log(q.v / p.v);
    await page.mouse.move(at(a), p.y - 60);
    await page.mouse.down();
    await page.mouse.move(at(b), p.y - 60, { steps: 5 });
    await page.mouse.up();
    await settled();
  };

  await showExample(page, '#examples [data-of="sizes"]');
  await settled();
  const on = await spots();
  check("sizes have a logarithmic axis", (await texts()).includes("Diameter (nm)") && (await texts()).includes("Intensity (%)") && on.length === 5 && Math.abs(on[2].x - on[1].x - (on[3].x - on[2].x)) < 12, JSON.stringify(on));
  await page.click("#xlog");
  await settled();
  check("which can be a plain one", (await texts()).includes("2000"), (await texts()).join("|"));
  await tab("Correlograms");
  check("only for the kind that is on the figure", (await page.isChecked("#xlog")) && (await spots()).length > 3, (await texts()).join("|"));
  await tab("Particle sizes");
  check("and comes back as it was left", !(await page.isChecked("#xlog")) && (await texts()).includes("2000"), (await texts()).join("|"));
  await page.click("#xlog");
  await settled();
  await tool("Particle sizes");
  await settled();
  const repeats = await cells("#sizes-repeats");
  check("repeats of a sample are put together", repeats.length === 2 && repeats[0][1] === "3" && /^88(\.\d)? \u00b1 \d/.test(repeats[0][2]), JSON.stringify(repeats));
  // names that differ in two places, of which a menu shows what tells them apart
  const others = await open();
  await showExample(others, '#examples [data-of="sizes"]');
  const long = ["A", "B", "C"].flatMap((b) => [1, 2].map((r) => `Cadmium selenide nanocrystals of batch ${b} in toluene after heating, run ${r}`));
  for (const [i, n] of long.entries()) {
    await others.locator("#list .name").nth(i).fill(n);
    await others.locator("#list .name").nth(i).press("Enter");
  }
  await press(others)("Particle sizes");
  const told = () => others.locator("#sizes-all tbody tr").evaluateAll((l) => l.map((r) => r.cells[0].textContent.trim()));
  check("results have the whole names", await until(async () => JSON.stringify(await told()) === JSON.stringify(long)), (await told()).join(" | "));
  const picks = await others.locator("#measure select").first().locator("option").allInnerTexts();
  check("which are short in a menu, and all different", new Set(picks).size === 6 && picks.every((t) => t.length < 50), picks.join(" | "));
  await others.locator("#measure button", { hasText: "Make a bar chart" }).first().click();
  await others.locator("button:visible", { hasText: /^Plot 1/ }).click();
  check("and a bar chart of them has a bar for each", await until(async () => (await others.locator(".cells tbody tr").count()) === 6), `${await others.locator(".cells tbody tr").count()}`);
  await others.context().close();
  check("with one label for all of them", (await texts()).filter((t) => /^\d+(\.\d+)?( \u00b1 \d+(\.\d+)?)? nm$/.test(t)).length === 2, (await texts()).join("|"));
  await page.screenshot({ path: join(pictures, "sizes.png"), fullPage: true });
  await drag(20, 300);
  const [from, to] = await Promise.all(["#x0", "#x1"].map((q) => page.inputValue(q)));
  check("dragging zooms to the sizes under the mouse", Math.abs(Number(from) / 20 - 1) < 0.05 && Math.abs(Number(to) / 300 - 1) < 0.05, `${from} ${to}`);
  await page.fill("#x0", "");
  await page.fill("#x1", "");
  await page.press("#x1", "Tab");
  await settled();

  await tab("Correlograms");
  await tool("Z-average and PdI");
  await settled();
  const fits = await cells("#cumulants-all");
  check("the decay gives the size that the program gives", fits.length === 6 && fits.every((r) => Math.abs(Number(r[1]) / Number(r[3]) - 1) < 0.03), JSON.stringify(fits));
  const size = async () => Number(/Hydrodynamic diameter ([\d.]+) nm/.exec(await answer())?.[1]);
  const was = await size();
  await byLabel(page, "Viscosity of the liquid in mPa").fill("1.78");
  await byLabel(page, "Viscosity of the liquid in mPa").press("Tab");
  await settled();
  check("a liquid twice as thick means half the size", Math.abs(was / (await size()) - 2) < 0.02, `${was} ${await size()}`);
  await byLabel(page, "Viscosity of the liquid in mPa").fill("");
  await byLabel(page, "Viscosity of the liquid in mPa").press("Tab");
  await page.selectOption('[aria-label="What dragging does"]', "end");
  await drag(20, 100);
  const end = Number(await byLabel(page, "The last delay that is fitted").inputValue());
  check("dragging says where the fit ends", Math.abs(end / 100 - 1) < 0.06, String(end));

  await tab("Zeta potential");
  await tool("Zeta potential");
  await settled();
  check("zeta potentials are listed", (await cells("#zeta-all")).length === 8 && /Zeta potential [+]?\d\d\.\d mV/.test(await answer()), JSON.stringify(await cells("#zeta-all")));
  await page.selectOption('[aria-label="Equation that turns the mobility into a zeta potential"]', "henry");
  await settled();
  check("Henry\u2019s equation asks for what it needs", (await answer()).includes("needs the diameter"), (await answer()).slice(0, 300));
  await byLabel(page, "Diameter of the particles in nm").fill("20");
  await byLabel(page, "Diameter of the particles in nm").press("Tab");
  await byLabel(page, "Concentration of a salt").fill("1");
  await byLabel(page, "Concentration of a salt").press("Tab");
  await settled();
  check("and then gives a value", (await answer()).includes("with Henry\u2019s equation") && (await answer()).includes("\u03baa"), (await answer()).slice(0, 900));
  await tool("Series");
  await settled(400);
  check("zeta potentials against pH give the isoelectric point", /Isoelectric point pH 6\.[012]/.test(await answer()), (await answer()).slice(0, 400));
  await page.screenshot({ path: join(pictures, "zeta.png"), fullPage: true });
  if (!(await page.locator("#writeup").evaluate((d) => d.open))) await page.locator("#writeup summary").first().click();
  await settled();
  const words = await page.locator("#writeup").innerText();
  check("the text says how it was measured", words.includes("Zeta potential of simulated particles in water against pH") && words.includes("Isoelectric points are the pH"), words.slice(0, 1500));
  const before = [await page.locator("#figure svg").first().innerHTML(), await answer()];
  const work = await download(page, "#work");
  page = await open();
  tool = press(page);
  await page.setInputFiles("#file", { name: "sizes.quantaplot", mimeType: "", buffer: work });
  await page.waitForFunction(() => held() === 20);
  await settled(400);
  check("saved work opens with all of it", (await page.locator("#figure svg").first().innerHTML()) === before[0] && (await answer()) === before[1], (await answer()).slice(0, 300));

  // an export of the Zetasizer program with many samples
  await page.click("#clear");
  const classes = Array.from({ length: 70 }, (_, i) => 0.4 * (10000 / 0.4) ** (i / 69));
  const head = ["Sample Name", "Z-Average (d.nm)", "PdI", ...classes.map((_, i) => `Sizes[${i + 1}] (d.nm)`), ...classes.map((_, i) => `Intensities[${i + 1}] (Percent)`)];
  const line = (name, at) => [name, at, 0.1, ...classes.map((v) => v.toFixed(3)), ...classes.map((v) => (17 * Math.exp(-((Math.log(v / at) / 0.35) ** 2) / 2)).toFixed(3))];
  await page.setInputFiles("#file", { name: "export.txt", mimeType: "", buffer: Buffer.from([head, ...["Gold", "Silica", "Latex", "Clay"].flatMap((n, k) => [1, 2, 3].map((r) => line(`${n} ${r}`, 50 * 2 ** k + r)))].map((r) => r.join("\t")).join("\n")) });
  await page.waitForSelector("#choose[open]");
  await settled();
  const middle = await page.evaluate(() => Math.max(...[...document.querySelectorAll("#choose .preview polyline")].map((p) => {
    const at = p.getAttribute("points").split(" ").map((q) => q.split(",").map(Number));
    return at.reduce((a, b) => (b[1] < a[1] ? b : a))[0];
  })));
  check("the window that asks shows sizes on a logarithmic axis", middle > 300 && middle < 500, String(middle));
  await page.click('#choose >> text="Mean size of each sample, as bars (1)"');
  await page.locator('#choose .offers input[type="checkbox"]').nth(1).check();
  await page.click('#choose button:has-text("Plot 1 series")');
  await settled(500);
  check("mean sizes can be bars, one for each sample", ["Gold", "Silica", "Latex", "Clay"].every((n, i, l) => l.length === 4) && (await texts()).includes("Silica") && !(await texts()).includes("Silica 1"), (await texts()).join("|"));

  // two columns copied from the program, and a kind that the user chooses
  await page.click("#clear");
  await page.setInputFiles("#file", { name: "copy.txt", mimeType: "", buffer: Buffer.from(["Size (d.nm)\tNumber (Percent)", ...classes.map((v) => `${v.toFixed(2)}\t${(20 * Math.exp(-((Math.log(v / 60) / 0.3) ** 2) / 2)).toFixed(3)}`)].join("\n")) });
  await page.waitForFunction(() => held() === 1);
  await settled();
  await tool("Particle sizes");
  await settled();
  check("a distribution by number comes with a warning", (await texts()).includes("Number (%)") && (await answer()).includes("isn\u2019t measured"), (await answer()).slice(0, 400));
  await page.setViewportSize({ width: 390, height: 844 });
  await settled();
  check("it all fits on a phone", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}

/** Isotherms: surface areas, micropores, pore sizes and uptakes. */
async function gas() {
  let page = await open();
  let tool = press(page);
  const settled = (ms = 250) => page.evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);
  const texts = () => page.locator("#figure svg text").evaluateAll((l) => l.map((t) => t.textContent.replace(/\u200b/g, "").trim()));
  const answer = async () => (await page.locator("#answer").innerText()).replace(/\s+/g, " ");
  const cells = (table) => page.locator(`${table} tbody tr`).evaluateAll((l) => l.map((r) => [...r.children].map((c) => c.textContent.trim())));
  const give = async (files) => {
    await page.setInputFiles("#file", files);
    await settled(500);
  };
  const fill = async (label, v) => {
    await byLabel(page, label).fill(v);
    await byLabel(page, label).press("Tab");
    await settled();
  };
  const text = (name, rows) => ({ name, mimeType: "", buffer: Buffer.from(rows.map((r) => (Array.isArray(r) ? r.join("\t") : r)).join("\n")) });
  /** Drag from one number on the horizontal axis to another. */
  const drag = async (a, b) => {
    const marks = await page.evaluate(() => {
      const all = [...document.querySelectorAll("#figure svg text")].filter((t) => /^0?\.?\d+$/.test(t.textContent.trim())).map((t) => ({ v: Number(t.textContent), b: t.getBoundingClientRect() }));
      const low = Math.max(...all.map((t) => t.b.top));
      return all.filter((t) => Math.abs(t.b.top - low) < 3).map((t) => ({ v: t.v, x: t.b.left + t.b.width / 2, y: t.b.top })).sort((m, n) => m.v - n.v);
    });
    const [p, q] = [marks[0], marks[marks.length - 1]];
    const at = (v) => p.x + ((q.x - p.x) * (v - p.v)) / (q.v - p.v);
    await page.mouse.move(at(a), p.y - 60);
    await page.mouse.down();
    await page.mouse.move(at(b), p.y - 60, { steps: 5 });
    await page.mouse.up();
    await settled();
  };

  await showExample(page, '#examples [data-of="gas"]');
  await settled();
  const tabs = await page.locator("#tabs button").allInnerTexts();
  check("isotherms at 77 K and those in kPa have tabs of their own", tabs.some((t) => t.startsWith("Gas adsorption")) && tabs.some((t) => t.startsWith("Gas uptake")), tabs.join("|"));
  check("isotherms are against the relative pressure", (await texts()).includes("Relative pressure (p/p0)") && (await texts()).includes("Quantity adsorbed (cm3(STP) g\u22121)"), (await texts()).join("|"));
  check("with both ways, and one name for each sample", (await texts()).filter((t) => /silica|carbon/i.test(t)).length === 3, (await texts()).join("|"));
  await page.selectOption("#taken", "mmol/g");
  await settled();
  check("amounts can be in mmol", (await texts()).includes("Quantity adsorbed (mmol g\u22121)"), (await texts()).join("|"));
  await page.screenshot({ path: join(pictures, "isotherms.png"), fullPage: true });
  await page.selectOption("#taken", "auto");

  await tool("Surface area (BET)");
  await settled();
  const areas = await cells("#bet-all");
  check("surface areas are those the example was made with, and have their errors", areas.length === 3 && areas.every((r) => /^[\d.]+ \u00b1 [\d.]+$/.test(r[1])) && Math.abs(parseFloat(areas[0][1]) / 499 - 1) < 0.01 && Math.abs(parseFloat(areas[1][1]) / 1155 - 1) < 0.01 && Math.abs(parseFloat(areas[2][1]) / 49 - 1) < 0.01, JSON.stringify(areas));
  check("the figure is a BET plot", (await texts()).some((t) => t.startsWith("(p/p0)/[n(1")), (await texts()).join("|"));
  await page.screenshot({ path: join(pictures, "bet.png"), fullPage: true });
  await drag(0.1, 0.2);
  const [from, to] = await Promise.all(["The relative pressure at which the fit begins", "The relative pressure at which the fit ends"].map((l) => byLabel(page, l).inputValue()));
  check("dragging sets the range of the fit", Math.abs(Number(from) - 0.1) < 0.012 && Math.abs(Number(to) - 0.2) < 0.012 && (await answer()).includes("chosen by you"), `${from} ${to}`);
  await page.click('button:text-is("Suggest a range")');
  await settled();
  check("and a button finds it again", (await answer()).includes("by the rules of Rouquerol") && (await cells("#bet-all"))[0][1] === areas[0][1]);

  await tool("Micropores (t-plot)");
  await settled();
  const micro = await cells("#micro-all");
  check("only the carbon has micropores to speak of", parseFloat(micro[0][1]) < 0.02 && Math.abs(parseFloat(micro[1][1]) / 0.4 - 1) < 0.05 && micro[1].slice(1, 4).every((v) => v.includes(" \u00b1 ")) && micro[2][1] === "none", JSON.stringify(micro));
  await tool("Pore sizes (BJH)");
  await settled();
  await page.selectOption('[aria-label="Branch of the isotherm"]', "down");
  await settled();
  const sizes = await cells("#pores-all");
  check("the silica has the pores it was made with", sizes[0][1] === "desorption" && Math.abs(Number(sizes[0][2]) / 8 - 1) < 0.05, JSON.stringify(sizes));
  check("pore sizes have a logarithmic axis", (await texts()).includes("Pore diameter (nm)") && (await texts()).some((t) => t.startsWith("dV/dlog D")), (await texts()).join("|"));
  await page.screenshot({ path: join(pictures, "pores.png"), fullPage: true });
  if (!(await page.locator("#writeup").evaluate((d) => d.open))) await page.locator("#writeup summary").first().click();
  await settled();
  const words = await page.locator("#writeup").innerText();
  check("the text says how it was worked out", words.includes("Barrett, Joyner and Halenda") && words.includes("isotherms of nitrogen at 77 K"), words.slice(0, 1500));

  await page.locator("#tabs button", { hasText: "Gas uptake" }).click();
  await settled();
  await tool("Uptake");
  await fill("The pressure at which the amount is read", "15");
  check("uptakes are read at a pressure", /Uptake at 15 kPa [\d.]+ mmol\/g/.test(await answer()) && (await cells("#uptake-all")).length === 2, (await answer()).slice(0, 300));
  const before = [await page.locator("#figure svg").first().innerHTML(), await answer()];
  const work = await download(page, "#work");
  page = await open();
  tool = press(page);
  await page.setInputFiles("#file", { name: "gas.quantaplot", mimeType: "", buffer: work });
  await page.waitForFunction(() => held() === 5);
  await settled(400);
  check("saved work opens with all of it", (await page.locator("#figure svg").first().innerHTML()) === before[0] && (await answer()) === before[1], (await answer()).slice(0, 300));

  // a report without a mass, in Torr and with both ways in one table
  await page.click("#clear");
  const up = [0.01, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.5, 0.7, 0.9, 0.98];
  const layers = (x) => (20 * 90 * x) / ((1 - x) * (1 + 89 * x));
  const ways = [...up, 0.9, 0.7, 0.5, 0.3];
  await give(text("powder.txt", [["Absolute Pressure (Torr)", "Quantity Adsorbed (cm\u00b3/g STP)"], ...ways.map((v) => [(v * 760).toFixed(3), layers(v).toFixed(4)])]));
  check("absolute pressures alone are shown in kPa", (await page.locator("#tabs").innerText()).includes("Gas") && (await texts()).includes("Pressure (kPa)"), (await texts()).join("|"));
  await tool("Surface area (BET)");
  await settled();
  check("a missing saturation pressure is asked for", (await answer()).includes("1 atm was taken") && /BET surface area 87\.\d/.test(await answer()), (await answer()).slice(0, 300));
  await fill("Saturation pressure of the gas in kPa", "105");
  check("and a typed one is used", !(await answer()).includes("1 atm was taken") && !/BET surface area 87\.0/.test(await answer()), (await answer()).slice(0, 300));

  // numbers without titles, set to gas adsorption by hand, taken back and exported
  await page.click("#clear");
  await give(text("plain.csv", ["a,b", ...up.map((v) => `${v},${layers(v).toFixed(4)}`)]));
  await page.locator("#list select").first().selectOption("iso");
  await settled();
  check("any numbers can be set to gas adsorption", (await texts()).includes("Relative pressure (p/p0)") && (await page.locator("#tools button").allInnerTexts()).some((t) => t.includes("BET")), (await texts()).join("|"));
  await page.keyboard.press("Control+z");
  await settled();
  check("which can be undone", !(await texts()).includes("Relative pressure (p/p0)"), (await texts()).join("|"));
  await page.keyboard.press("Control+y");
  await settled();
  await tool("Surface area (BET)");
  await settled();
  check("and done again", /BET surface area 87\.\d/.test(await answer()), (await answer()).slice(0, 300));
  await page.setViewportSize({ width: 390, height: 844 });
  await settled();
  check("it all fits on a phone", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: join(pictures, "gas-phone.png"), fullPage: true });
}

/** Pictures of an atomic force microscope: levelling, roughness, steps and heights of particles. */
async function heights() {
  let page = await open();
  const settled = (ms = 300) => page.evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);
  const tool = async (name) => {
    await page.click(`#analyse button:text-is("${name}")`);
    await settled();
  };
  const answer = async () => (await page.locator("#analyse").innerText()).replace(/\s+/g, " ");
  const list = async () => (await page.locator("#pictures").innerText()).replace(/\s+/g, " ");
  const texts = () => page.locator("#figure svg text").evaluateAll((l) => l.map((t) => t.textContent.trim()));
  const pick = async (n) => {
    await page.locator("#pictures .thumb").nth(n).click();
    await settled();
  };
  /** Drag on the picture between two places, as shares of its width and height without the colour bar. */
  const drag = async (from, to) => {
    // the header lies over the top of a page that has moved
    await page.evaluate(() => scrollTo(0, 0));
    const box = await page.locator("#paper canvas").first().boundingBox();
    const at = ([x, y]) => [box.x + x * box.width, box.y + y * box.height];
    await page.mouse.move(...at(from));
    await page.mouse.down();
    await page.mouse.move(...at([(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]), { steps: 3 });
    await page.mouse.move(...at(to), { steps: 3 });
    await page.mouse.up();
    await settled();
  };
  const give = async (n, ...files) => {
    await page.setInputFiles("#file", files.map(([name, bytes]) => ({ name, mimeType: "", buffer: Buffer.from(bytes) })));
    await page.waitForFunction((k) => document.querySelectorAll("#pictures li").length === k || document.querySelector("#problems .small, #problems p"), n);
    await settled();
  };

  await showExample(page, '#examples [data-of="afm"]');
  await page.waitForFunction(() => /jump/.test(document.querySelector("#pictures").innerText));
  check("AFM pictures say how they were taken", /AFM height, tapping mode, 3\.07 \u03bcm wide, 512 \u00d7 512 pixels/.test(await list()), await list());
  check("and have a bar of colours with heights", (await texts()).includes("Height (nm)"), (await texts()).join("|"));
  await page.screenshot({ path: join(pictures, "afm-opened.png"), fullPage: true });
  await page.click('#pictures button:text-is("Level the lines too")');
  check("the advice levels the lines", await until(async () => !/jump/.test(await list())), await list());
  await page.click("#undo");
  await page.waitForFunction(() => /jump/.test(document.querySelector("#pictures").innerText));
  await page.click("#redo");
  await page.waitForFunction(() => !/jump/.test(document.querySelector("#pictures").innerText));
  check("which can be undone and done again", true);

  await tool("Line profile");
  await drag([0.35, 0.18], [0.33, 0.05]);
  const step = Number(/([\d.]+) (?:\u00b1 [\d.]+ )?nm/.exec(/Step height .*/.exec(await answer())?.[0] ?? "")?.[1]);
  check("a line over an edge gives the height of a flake", Math.abs(step - 0.9) < 0.06, (await answer()).slice(0, 600));
  await page.screenshot({ path: join(pictures, "afm-step.png"), fullPage: true });
  await page.click("#beside");
  check("its profile goes into a panel beside the picture", await until(async () => (await texts()).includes("Distance (nm)")), (await texts()).join("|"));
  await page.click('#panels button:text-is("Whole figure")');
  await page.waitForSelector("#figure image");
  const whole = await texts();
  check("the whole figure has both", whole.includes("Distance (nm)") && whole.filter((t) => t === "Height (nm)").length === 2, whole.join("|"));

  page = await open();
  await showExample(page, '#examples [data-of="afm"]');
  await tool("Level");
  await byLabel(page, "What to do to each scan line").selectOption("level");
  await until(async () => !/jump/.test(await list()));
  check("Level says what was done", /A tilt of 0\.2\d*\u00b0 was subtracted\. The background, which is \d+% of the picture/.test(await answer()), (await answer()).slice(0, 500));
  await drag([0.02, 0.02], [0.12, 0.1]);
  check("parts can be marked as flat", await until(async () => (await answer()).includes("The background in the boxes")), (await answer()).slice(0, 500));
  await page.click('button:text-is("Find the background automatically")');
  await until(async () => !(await answer()).includes("The background in the boxes"));
  await tool("Roughness");
  const all = Number(/Sq ([\d.]+) nm/.exec(await answer())?.[1]);
  await drag([0.66, 0.6], [0.7, 0.7]);
  await until(async () => (await answer()).includes("The part in the blue box"));
  const part = Number(/Sq ([\d.]+) nm/.exec(await answer())?.[1]);
  check("a flake alone is smoother than the whole picture", all > 0.45 && all < 0.65 && part > 0.02 && part < 0.2, `${all} and ${part} nm`);
  const table = (await download(page, "#csv")).toString("utf8").split("\r\n");
  check("roughness is saved as a table", /^\ufeff?,Sq,Sa,Sz$/.test(table[0]) && table.length === 5 && Number(table[2].split(",")[1]).toPrecision(2) === part.toPrecision(2), table.join("|"));
  await page.click('button:text-is("Use the whole picture again")');
  await page.click('#analyse button:text-is("Distribution")');
  check("the heights are shown as a distribution with their levels", await until(async () => (await texts()).some((t) => /^0\.\d+ nm$/.test(t)) && (await texts()).some((t) => t.startsWith("Share of the area"))), (await texts()).join("|"));
  await page.screenshot({ path: join(pictures, "afm-heights.png"), fullPage: true });
  await page.click('#analyse button:text-is("Picture")');

  await pick(1);
  await tool("Particles");
  await page.click("#find");
  await page.waitForSelector("#analyse .results");
  const [, mean, n] = /Mean height ([\d.]+) \u00b1.*?n = (\d+)/.exec(await answer()) ?? [];
  check("particles are measured by their height", Math.abs(mean - 8) < 0.2 && n > 110, `${mean} nm, n = ${n}`);
  await page.screenshot({ path: join(pictures, "afm-particles.png"), fullPage: true });
  if (!(await page.locator("#writeup").evaluate((d) => d.open))) await page.locator("#writeup summary").first().click();
  await settled();
  const words = await page.locator("#writeup").innerText();
  check("the caption and the methods speak of AFM", words.includes("AFM height image of a simulated sample") && /To level the images/.test(words) && !/micrograph/i.test(words), words.slice(0, 1500));

  const before = [await page.locator("#figure").innerHTML(), await answer()];
  const work = await download(page, "#work");
  page = await open();
  await page.setInputFiles("#file", { name: "afm.quantaplot", mimeType: "", buffer: work });
  await page.waitForFunction(() => document.querySelectorAll("#pictures li").length === 2);
  check("saved work opens with all of it", await until(async () => (await page.locator("#figure").innerHTML()) === before[0] && (await answer()) === before[1]), (await answer()).slice(0, 300));

  // files of three makers, with their other channels
  await page.click("#clear");
  const [W, H] = [48, 32];
  const scan = { width: W, height: H, nm: Array.from({ length: W * H }, (_, i) => 20 + 0.1 * (i % W) + 0.2 * Math.floor(i / W) + ((i % W) > 24 ? 3 : 0) + 0.3 * Math.sin(12.9898 * i)), across: 480, down: 320 };
  await give(3, ["a.jpk", jpk(scan)], ["b.gwy", gwy(scan)], ["c.nid", nid(scan)]);
  check("files of JPK, Gwyddion and Nanosurf open", ((await list()).match(/AFM height, (tapping mode, )?480 nm wide, 48 \u00d7 32 pixels/g) ?? []).length === 3, await list());
  await page.locator("#pictures li").first().locator("select").selectOption({ label: "Phase (\u00b0)" });
  check("another channel opens as a picture of its own", await until(async () => (await page.locator("#pictures li").count()) === 4 && (await texts()).includes("Phase (\u00b0)")), `${await list()} ${(await texts()).join("|")}`);
  await give(5, ["curves.nid", nid(scan, { curves: true })]);
  check("a file with curves alone gives a message", (await page.locator("#problems").innerText()).includes("holds curves and no picture"), await page.locator("#problems").innerText());
  const values = (await download(page, "#csv")).toString("utf8").split("\r\n");
  check("the values of a picture can be saved", values.length === W + 3 && values[1].split(",").length === H + 1, `${values.length} lines, ${values[1].slice(0, 80)}`);
  await page.setViewportSize({ width: 390, height: 844 });
  await settled();
  check("it all fits on a phone", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}

/** The same measurement on many files, with one table of what came out. */
async function many() {
  let page = await open();
  const settled = (ms = 300) => page.evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);
  const nm = Array.from({ length: 201 }, (_, i) => 400 + 2 * i);
  // a band near 560 nm, one near 430 nm, and a little scatter that is the same every time
  const dots = (at, k, from = 400, to = 800) => {
    const x = nm.filter((v) => v >= from && v <= to);
    return csvOf({ "Wavelength (nm)": x, Absorbance: x.map((v, i) => (0.5 * bell(v, at, 40) + 0.3 * bell(v, 430, 30) + 0.001 * Math.sin(i * 7.3 + k)).toFixed(5)) });
  };
  const give = (on, files) => on.setInputFiles(on === page ? "#file" : on, files.map(([name, buffer]) => ({ name, mimeType: "", buffer: Buffer.from(buffer) })));
  const add = async (files, was = /measured\./) => {
    await page.locator(".many-files").first().setInputFiles(files.map(([name, buffer]) => ({ name, mimeType: "", buffer: Buffer.from(buffer) })));
    await page.waitForFunction((n) => held() >= n, files.length);
    await ready(was);
  };
  const ready = async (what = /measured\./) => {
    await settled();
    await until(async () => what.test(await page.locator("#many").innerText()));
  };
  const cells = async (nth = 0) => (await page.locator(".many-table").nth(nth).locator("tr:not(.note)").evaluateAll((l) => l.map((r) => {
    const under = r.nextElementSibling?.matches(".note") ? r.nextElementSibling : null; // the remarks stand on a line of their own
    return [...[...r.children].map((c) => c.innerText.replace(/\s+/g, " ").trim()), under?.innerText.replace(/\s+/g, " ").trim() ?? ""];
  })));
  const row = async (name) => (await cells()).find((r) => r[1] === name) ?? [];
  const status = () => page.locator("#many-status").innerText();
  const names = () => page.locator("#list .name").evaluateAll((l) => l.map((n) => n.value));

  await give(page, [["run 1.csv", dots(560, 1)]]);
  await page.waitForFunction(() => held() === 1);
  check("without a measurement there is no table", await page.locator("#many").isHidden());
  await press(page)("Peaks");
  await page.click("#to-many");
  await ready();
  check("one button under an answer starts a table", (await cells()).length === 2 && /^560\.\d$/.test((await row("run 1"))[2]), JSON.stringify(await cells()));
  const shift = [0, 0.6, -0.4, 0.9, 0.3, -0.8, 0.5, -0.2, 0.7];
  const files = shift.map((d, i) => [`run ${i + 2}.csv`, dots(560 + d, i + 2)]);
  check("which the button then says", (await page.locator("#answer .for-many").innerText()) === "It is in the table of many files.");
  const figure = await page.locator("#figure").innerHTML();
  await add([...files, ["odd.csv", dots(610, 20)], ["short.csv", dots(560.4, 21, 500, 640)], ["same.csv", files[2][1]], ["broken.csv", "nothing in here"], ["light.csv", csvOf({ "Wavelength (nm)": nm, "Intensity (counts)": nm.map((v) => Math.round(4000 * bell(v, 590, 30))) })], ["decay.csv", csvOf({ "Time (ns)": nm.map((v) => v - 400), Counts: nm.map((v) => Math.round(4000 * Math.exp((400 - v) / 60))) })]]);
  check("more files go through the same steps", (await status()).startsWith("All 13 were measured. 3 need a look."), await status());
  check("the one that lies far away is marked", (await row("odd")).at(-1) === "Far from the others: Peak and FWHM." && (await page.locator(".many-table td.far").count()) === 3, (await row("odd")).join(" | "));
  check("and one with a shorter range, one that is there twice, and a file that can\u2019t be read", (await row("short")).at(-1).startsWith("Covers only 500 to 640 nm") && (await row("same")).at(-1) === "Holds the same readings as run 4." && (await row("broken.csv")).at(-1).startsWith("Not opened."), JSON.stringify((await cells()).slice(-3)));
  check("another kind of file is named", (await page.locator("#many .warn").allInnerTexts()).join() === "light.csv and decay.csv hold nothing for this table (Absorption). Their traces are in the list.", (await page.locator("#many .warn").allInnerTexts()).join());
  check("the figure stays as it was", (await page.locator("#figure").innerHTML()) === figure && (await page.locator("#list input[type=checkbox]:checked").count()) === 1);
  await page.locator("#many-only").check();
  check("the ones with a remark can be shown alone", (await cells()).length === 5, `${(await cells()).length}`);
  await page.screenshot({ path: join(pictures, "many.png"), fullPage: true });
  await page.locator("#many-only").uncheck();

  await page.locator('[aria-label="Count odd"]').uncheck();
  await ready();
  check("one that doesn\u2019t count has no remark, and isn\u2019t counted", (await row("odd")).at(-1) === "" && (await status()).startsWith("All 12 were measured. 2 need"), await status());
  await page.locator("#many-mean").check();
  await ready();
  const mean = (await cells()).at(-1);
  check("repeats have a mean and a standard deviation", mean[1] === "Mean \u00b1 standard deviation of 12" && /^560\.\d\d \u00b1 0\.\d\d$/.test(mean[2]), mean.join(" | "));
  const csv = String(await download(page, "#many-save")).replace("\ufeff", "").split(/\r?\n/);
  check("the table can be saved for a spreadsheet", csv[0] === "Sample,Peak (nm),Peak (eV),FWHM (nm),FWHM (meV),Remarks" && csv.length === 13 && csv.some((l) => l.startsWith("run 1,560.0,2.214,40.0,158")), csv.slice(0, 3).join(" / "));
  {
    const { "text/html": html, "text/plain": plain } = await copiedBy(page, "#many-copy");
    const [word, others] = html.split("<![if !supportFields]>");
    check("or copied, with the same numbers in plain text", plain.replaceAll("\t", ",").split("\n").slice(0, 2).join() === csv.slice(0, 2).join(), plain.split("\n").slice(0, 2).join(" / "));
    check("as a table for Word, with the mean and what there is to check", word.includes(">560.0</p>") && word.includes(">Mean \u00b1 standard deviation of 12</p>") && word.includes("[Check: same: Holds the same readings as run 4.]"), word.slice(-300));
    check("and as numbers for Excel, which shows as many figures as the page", others.includes(`x:num="560" style="mso-number-format:'0.0';`) && !others.includes("Mean \u00b1"), others.slice(0, 300));
  }
  await page.click("#many-tell");
  await settled();
  const told = async () => (await page.locator("#writeup").evaluate((d) => ((d.open = true), d.innerText))).replace(/\s+/g, " ");
  await told();
  await settled();
  check("the methods text tells about it", (await told()).includes("The results for 12 samples (peaks) are listed in Table 1. Means and standard deviations are: Peak, 560.") && (await told()).includes("All 12 samples were analysed in the same way."), (await told()).slice(420, 660));
  {
    const [t] = await listedIn(page);
    const there = (await cells()).filter((r) => r[1] && !/^(odd|broken\.csv|Mean .*)$/.test(r[1]));
    check("with the table under it, as it stands above, without the one that doesn\u2019t count", t.slice(0, 13).join() === there.map((r) => r.slice(1, 6).join("|")).join() && t.length === 14 && t[13].startsWith("Mean \u00b1 standard deviation of 12|560."), `${t.length - 1} samples: ${t.slice(0, 3).join(" / ")}`);
    const notes = await page.locator("#tables mark").allInnerTexts();
    check("and what there is to check about its samples", notes.length === 2 && notes.some((q) => q.startsWith("[Check: short: Covers only 500 to 640 nm")) && notes.includes("[Check: same: Holds the same readings as run 4.]"), notes.join(" / "));
  }

  await page.locator('.many-table button:text-is("run 5")').click();
  await settled();
  check("a click on a name shows that one with its working", (await page.locator("#measure select").first().locator("option:checked").innerText()) === "run 5" && (await names()).length > 0 && (await page.locator("#answer").innerText()).includes("It is in the table of many files."));
  // the band near 430 nm instead of the main one
  await page.locator('#answer tr:has-text("430.0") input[type=radio], #answer tr:has-text("430.0") button').first().click();
  await settled();
  check("with other settings there are three things to do", (await page.locator("#many-all, #many-one, #many-more").allInnerTexts()).join("|") === "Use these settings for the whole table|Use them only for run 5|Add as more columns", (await page.locator("#many-all, #many-one, #many-more").allInnerTexts()).join("|"));
  await page.click("#many-one");
  await ready();
  check("they can hold for one trace", (await row("run 5"))[2] === "430.0" && (await row("run 5")).at(-1).includes("Has settings of its own.") && (await row("run 6"))[2].startsWith("560"), (await row("run 5")).join(" | "));
  check("which the methods text says", (await told()).includes("in the same way, except for run 5, for which the settings were adjusted"), (await told()).slice(-300));
  await page.locator('.many-table button:text-is("Undo")').click();
  await ready();
  check("and not any more", (await row("run 5"))[2] === "560.9", (await row("run 5")).join(" | "));
  await page.click("#many-more");
  await ready();
  const both = await cells();
  check("or be measured besides", both[0].slice(1, 3).join() === "Peaks near 560 nm,Peaks near 430 nm" || both[0].join("|").includes("430"), both.slice(0, 3).map((r) => r.join("|")).join(" / "));
  await page.screenshot({ path: join(pictures, "many-two.png"), fullPage: true });
  check("and all of them are counted", (await told()).includes("All 12 samples were analysed in the same way.") && (await told()).includes("for 12 samples (peaks) are listed") && (await told()).includes("Peaks near 430 nm: Peak, 430."), (await told()).slice(420, 900));

  const before = (await cells()).filter((r) => r[1] !== "broken.csv");
  const kept = await download(page, "#work");
  await page.keyboard.press("Control+z");
  const undone = await until(async () => (await cells())[0].length === 7);
  await page.keyboard.press("Control+y");
  check("steps can be undone and done again", undone && (await until(async () => JSON.stringify(await cells()) === JSON.stringify(before))), (await cells())[1].join("|"));
  page = await open();
  await page.setInputFiles("#file", { name: "work.svg", mimeType: "", buffer: kept });
  await page.waitForFunction(() => held() === 15);
  await page.locator("#many").evaluate((d) => (d.open = true));
  await ready();
  check("saved work keeps the table", JSON.stringify(await cells()) === JSON.stringify(before), (await cells())[1]?.join("|"));

  // each panel of a figure has tables of its own
  await page.click("#add-panel");
  await settled();
  await page.locator("#panels .segments button").nth(1).click();
  await ready();
  check("each panel has its own tables", (await cells()).length === before.length, `${(await cells()).length}`);

  // what was done to the first trace is done to the others
  page = await open();
  await give(page, [["run 1.csv", dots(560, 1)]]);
  await page.waitForFunction(() => held() === 1);
  await page.click("#prepare summary");
  const times = page.locator('#prepare [aria-label="Multiply by, for a dilution"]');
  await times.fill("4");
  await times.press("Tab");
  await press(page)("Peaks");
  await page.click("#to-many");
  await ready();
  await add([["run 2.csv", dots(561, 2)]], /All 2 were measured/);
  const done = () => page.locator("#list .done").allInnerTexts();
  check("added files are prepared like the first one", (await done()).length === 2 && new Set(await done()).size === 1, (await done()).join(" | "));
  await give(page, [["run 3.csv", dots(562, 3)]]);
  await until(async () => (await page.locator("#many-prepare").count()) === 1);
  check("and one that isn\u2019t is pointed out", (await page.locator("#many").innerText()).includes("1 of 3 is prepared in another way than run 1."));
  await page.click("#many-prepare");
  check("and can be with one click", await until(async () => (await done()).length === 3 && new Set(await done()).size === 1 && (await page.locator("#many-prepare").count()) === 0), (await done()).join(" | "));
  await page.locator("#many ol .remove").click();
  check("without its last step the table is gone", await until(async () => page.locator("#many").isHidden()));

  // repeats at several times become one point for each time
  page = await open();
  await give(page, ["1 h a", "1 h b", "2 h a", "2 h b", "4 h a"].map((n, i) => [`Dots ${n}.csv`, dots(550 + 6 * i, i)]));
  await page.waitForFunction(() => held() === 5);
  await press(page)("Peaks");
  await page.click("#to-many");
  await ready();
  check("a column can be plotted against the times in the names", (await page.locator("#many-against").innerText()) === "or plot it against time", await page.locator("#many-against").innerText());
  await page.click("#many-against");
  await settled();
  const [plot, given] = [await page.locator("#figure").innerHTML(), await page.locator("#list .name").evaluateAll((l) => l.map((b) => b.value))];
  check("with repeats as means and their error bars", given.join() === "Peak" && plot.includes(">Time (h)<") && plot.includes(">Peak (nm)<") && /d="(M[\d.]+ [\d.]+V[\d.]+M[\d.]+ [\d.]+h[\d.]+M[\d.]+ [\d.]+h[\d.]+){2}"/.test(plot), given.join());
  await page.screenshot({ path: join(pictures, "many-against.png") });

  // files that hold more than is wanted
  page = await open();
  const project = (k) => {
    const of = (book, title, ats) => ({ book, title, columns: [{ name: "A", label: "Wavelength\r\nnm\r\n", role: "X", cells: nm }, ...ats.map((at, i) => ({ name: "BCDEFGHIJ"[i], label: `PL\r\n\r\nrun ${k} dot ${at}`, role: "Y", cells: nm.map((x) => 1000 * bell(x, at + k, 40)) }))] });
    return opj([of("Book1", "Sizes", [470, 520, 570]), of("Book2", "Others", [450, 455, 460, 465])], []);
  };
  await give(page, [["one.opj", project(1)]]);
  await page.waitForSelector("#choose[open]");
  await page.locator("#choose li input").nth(1).check();
  await page.click("#choose button[type=submit]");
  await page.waitForFunction(() => held() === 1);
  await press(page)("Peaks");
  await page.click("#to-many");
  await ready();
  await add([["two.opj", project(2)], ["three.opj", project(3)]], /All 3 were measured/);
  check("what was chosen from the first file is taken from the others", (await cells()).slice(1).map((r) => `${r[1]} ${r[2]}`).join() === "run 1 dot 520 521.0,run 2 dot 520 522.0,run 3 dot 520 523.0" && (await page.locator("#many .warn").innerText()) === "Of files with a choice of traces, the same ones were taken as from one.opj.", `${JSON.stringify(await cells())} ${await page.locator("#many .warn").allInnerTexts()}`);

  // every kind of measurement, with the simulated data, on a laptop
  page = await open(await browser.newContext({ viewport: { width: 1366, height: 768 } }));
  const forWord = async () => {
    await page.click("#many-tell");
    await page.click('#sides button:text-is("Save")');
    await page.locator("#writeup").evaluate((d) => (d.open = true));
    await page.waitForSelector("#tables table");
  };
  for (const [kind, tool, first, column] of [
    ["chrom", "Peaks and areas", "All 6", "Area (mAU\u00b7s)"], ["cv", "Redox peaks", "All 4", "ipc/ipa"], ["eis", "Fit a circuit", "All 3", "R1 (\u03a9)"], ["bat", "Battery cycles", "All 2", "Capacity retention (%)"], ["dsc", "Transitions", "All 2", "Onset (\u00b0C)"],
    ["sizes", "Particle sizes", "All 6", "D50 (nm)"], ["gas", "Surface area (BET)", "All 3", "BET surface area (m2/g)"], ["xrd", "Peaks and sizes", "All 2", "Crystallite size (nm)"], ["decay", "Lifetime", "The one trace", "Amplitude average (ns)"],
  ]) {
    await page.reload();
    await showExample(page, `[data-of="${kind}"]`);
    await press(page)(tool);
    await page.locator("#to-many").click();
    await ready();
    const [head, ...rows] = await cells();
    check(`${tool} can be made on many`, (await status()).startsWith(first) && head.includes(column) && rows.every((r) => r[head.indexOf(column)] !== "\u2014"), `${await status()} ${head.slice(2).filter(Boolean).join(", ")}`);
    await forWord();
    check("its table for Word keeps the words of its headings whole", (await torn(page)).length === 0, (await torn(page)).join(", "));
    const title = await page.locator("#tables p").first().innerText();
    if (kind === "gas") check("and its title keeps the letters of BET", title === "Table 1. Results for 3 samples (surface area (BET)).", title);
    if (kind === "eis") check("and its title says what was done", title === "Table 1. Results for 3 samples (fitted circuit).", title);
    await page.click('#sides button:text-is("Tools")');
    if (kind === "sizes") {
      await press(page)("Series");
      check("sizes at some pH don\u2019t get a pK\u2090 by themselves", await until(async () => (await page.locator("#answer").innerText()).length > 20) && !/pKa/.test(await page.locator("#answer").innerText()), (await page.locator("#answer").innerText()).slice(0, 200));
    }
  }

  // a long name, and high counts
  page = await open(await browser.newContext({ viewport: { width: 1366, height: 768 } }));
  const counts = (at) => csvOf({ "Wavelength (nm)": nm, "Intensity (counts)": nm.map((v) => Math.round(4e5 * bell(v, at, 40))) });
  await give(page, [["PL AgInS2 dots after ligand exchange with 3-mercaptopropionic acid (pH 9.5).csv", counts(560)], ["PL Carbon dots from citric acid and ethylenediamine, dialysed for 48 hours.csv", counts(480)]]);
  await page.waitForFunction(() => held() === 2);
  await press(page)("Peaks");
  const high = () => page.locator("#answer table tbody tr").first().innerText();
  check("a height is written as in its working", await until(async () => (await high()).includes("4 \u00d7 105")), await high());
  await page.click("#to-many");
  await ready();
  await forWord();
  const room = await page.evaluate(() => document.querySelector("#tables").getBoundingClientRect().right - document.querySelector("#tables tbody tr").cells[2].getBoundingClientRect().right);
  check("a long name leaves room for the numbers in the table for Word", room >= 0, `${room} px`);

  // pushed sideways in a narrow window, where some have only one side of their band
  page = await open(await browser.newContext({ viewport: { width: 320, height: 700 } }));
  await give(page, Array.from({ length: 8 }, (_, i) => [`run ${i + 1}.csv`, dots(560 + i, i, i % 4 ? 400 : 552)]));
  await page.waitForFunction(() => held() === 8);
  await press(page)("Peaks");
  await page.click("#to-many");
  await ready();
  const pinned = () => page.evaluate(() => {
    const [box, name] = [document.querySelector(".many"), document.querySelector('.many tbody th[scope="row"]')];
    return { off: Math.round(name.getBoundingClientRect().left - box.getBoundingClientRect().left), edge: getComputedStyle(name, "::after").content !== "none" };
  });
  const whole = await pinned();
  await page.evaluate(() => document.querySelector(".many").scrollTo(80, 0));
  await settled();
  const half = await pinned();
  check("names stay in a table that is pushed sideways, with an edge where numbers go under them", whole.off > 20 && !whole.edge && half.off === 0 && half.edge, JSON.stringify([whole, half]));

  // 200 files
  page = await open();
  await give(page, [["run 1.csv", dots(560, 1)]]);
  await page.waitForFunction(() => held() === 1);
  await press(page)("Peaks");
  await page.click("#to-many");
  await ready();
  const began = Date.now();
  await add(Array.from({ length: 199 }, (_, i) => [`run ${i + 2}.csv`, dots(560 + 2 * Math.sin(i * 1.7), i)]), /200 were measured\./);
  check("two hundred files take seconds", (await cells()).length === 201 && Date.now() - began < 15_000, `${Date.now() - began} ms, ${await status()}`);
  await page.screenshot({ path: join(pictures, "many-200.png") });
  const along = () => page.locator(".many").evaluate((e) => Math.round(e.scrollTop));
  await page.locator(".many").evaluate((e) => {
    e.scrollTo(0, 3000);
    [...e.querySelectorAll("tbody input")].find((b) => b.getBoundingClientRect().top > e.getBoundingClientRect().top + 200).click();
  });
  check("a sample is left out of a long table without losing the place", (await until(async () => (await status()).startsWith("All 199") || (await status()).startsWith("199"))) && Math.abs((await along()) - 3000) < 5, `${await status()} ${await along()}`);
  await page.click("#undo");
  await ready();
  await page.locator('.many-table button:text-is("run 100")').click();
  check("and one of them is soon on the figure", await until(async () => (await page.locator("#measure select").first().locator("option:checked").innerText()) === "run 100"));
  check("the list of traces stays short", (await page.locator("#list .folded summary").innerText()) === "198 more that aren\u2019t plotted", await page.locator("#list .folded summary").innerText());
}

/** Keys, fingers, and what the page says about the work it holds. */
async function fingers() {
  const page = await open();
  const focused = () => page.evaluate(() => document.activeElement.id);
  await page.keyboard.press("Tab");
  check("the first thing the Tab key finds is a way past the top", (await focused()) === "skip", await focused());
  await page.keyboard.press("Enter");
  check("it leads to opening files while there is no figure", (await focused()) === "open2", await focused());
  await showExample(page);
  await page.waitForSelector("#figure svg");
  await page.locator("#skip").focus();
  await page.keyboard.press("Enter");
  check("and to the figure once there is one", (await focused()) === "paper", await focused());
  check("help leads to the page of the guide that fits the plot", /\/docs\/spectra\.md$/.test(await page.getAttribute("#help", "href")), await page.getAttribute("#help", "href"));
  await page.click("#clear");
  check("work that was removed can be brought back", await until(async () => (await page.locator("#problems .undo").count()) === 1));
  await showExample(page);
  check("until something new is there", await until(async () => (await page.locator("#problems .undo").count()) === 0), await page.locator("#problems").innerText());
  for (const box of await page.locator("#list input[type=checkbox]").all()) await box.uncheck();
  await page.click("#csv");
  check("a table of no curves isn't saved, and the page says why", await until(async () => /tick/i.test(await page.locator("#saved").innerText())), await page.locator("#saved").innerText());

  const phone = await open(await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }));
  await showExample(phone);
  await phone.waitForSelector("#figure svg");
  check("on a phone the hint speaks of fingers", /double-tap/i.test(await phone.locator("#hint").innerText()), await phone.locator("#hint").innerText());
  check("and buttons are high enough for them", (await phone.locator("#png").boundingBox()).height >= 38, `${(await phone.locator("#png").boundingBox()).height}`);
  await phone.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  const { x, y, width, height } = await phone.locator("#paper").boundingBox();
  const touch = await phone.context().newCDPSession(phone);
  const finger = (type, at) => touch.send("Input.dispatchTouchEvent", { type, touchPoints: at === undefined ? [] : [{ x: x + at * width, y: y + height / 2 }] });
  const ticks = async () => (await phone.locator("#figure svg text").allTextContents()).slice(0, 6).join(" ");
  const whole = await ticks();
  await finger("touchStart", 0.4);
  for (let k = 1; k <= 8; k++) await finger("touchMove", 0.4 + 0.03 * k);
  await finger("touchEnd");
  check("drawing a finger across the figure zooms", await until(async () => (await ticks()) !== whole), await ticks());
  await touch.send("Input.synthesizeTapGesture", { x: Math.round(x + width / 2), y: Math.round(y + height / 2), tapCount: 2, duration: 30 });
  check("and two taps show everything again", await until(async () => (await ticks()) === whole), await ticks());
}

/** The figure with the keys alone, what people hear of the page who can't see it, and a tap. */
async function keys() {
  const laptop = () => browser.newContext({ viewport: { width: 1366, height: 768 } });
  const [left, right] = ["Shift+ArrowLeft", "Shift+ArrowRight"];
  const start = async (page, kind) => {
    if (await page.locator("#clear").isVisible()) await page.click("#clear");
    await showExample(page, `#examples [data-of="${kind}"]`);
  };
  const go = async (page, ...all) => {
    for (const k of all) await page.keyboard.press(k);
  };
  const toFigure = async (page) => {
    await page.locator("#skip").focus();
    await go(page, "Enter");
  };
  const last = (page) => page.locator("#say").textContent();
  const heard = (page, what) => until(async () => what.test(await last(page)));

  const reading = async () => {
    const page = await open(await laptop());
    await start(page, "chrom");
    const [name, does] = [await page.getAttribute("#paper", "aria-label"), await page.getAttribute("#paper", "aria-description")];
    check("the figure is called after what it shows, and says what the keys do on it", /^Figure: .*Retention time/.test(name) && /Enter sets one end/.test(does), `${name} | ${does}`);
    const mouse = await page.locator("#hint").innerText();
    await toFigure(page);
    check("whoever comes to it with the keys is told of the keys", (await page.locator("#hint").innerText()) === does && mouse.startsWith("Drag"), mouse);
    const ticks = async () => (await page.locator("#figure svg text").allTextContents()).slice(0, 8).join(" ");
    const whole = await ticks();
    await go(page, "Enter");
    const told = await heard(page, /^One end is set/);
    await go(page, right, right, right);
    check("Enter sets one end of a part", told && (await page.locator("#band").isVisible()), await last(page));
    await go(page, "Enter");
    const part = await ticks();
    await go(page, "0");
    check("Enter again zooms to it, and 0 shows everything", part !== whole && (await until(async () => (await ticks()) === whole)), part);
    await go(page, "Enter", right, "Escape", right);
    check("Escape leaves the part", !(await page.locator("#band").isVisible()) && (await ticks()) === whole);
    await go(page, "Escape", "Enter", "Enter");
    check("two ends in one place are none", (await heard(page, /same place/)) && (await ticks()) === whole, await last(page));

    await page.locator("#list .remove").first().click();
    check("a trace that is removed is heard of", await heard(page, / is removed\.$/), await last(page));
    await go(page, "Control+z");
    check("and so is a step that is taken back", (await heard(page, /^Undone\./)) && (await until(async () => (await page.locator("#list .remove").count()) === 6)), await last(page));
    const holder = () => page.evaluate(() => document.activeElement.getAttribute("aria-label") ?? document.activeElement.tagName);
    await page.locator("#list input[type=checkbox]").first().focus();
    const box = await holder();
    await go(page, "Space");
    await page.waitForTimeout(500);
    await go(page, "Control+z");
    check("the keyboard stays where it was when a step is taken back", (await until(() => page.locator("#list input[type=checkbox]").first().isChecked())) && (await until(async () => (await holder()) === box)), `${box}, then ${await holder()}`);
    await go(page, "Control+s");
    check("whoever saves with the keys while the part with the buttons for it is hidden hears of it", !(await page.locator("#saved").isVisible()) && (await heard(page, /Saved .+ to your downloads\.$/)), await last(page));

    // a message stands where it is seen, but nothing moves under the hands. In a window with one column, it scrolls away with the page
    await page.setViewportSize({ width: 800, height: 560 });
    await press(page)("Peaks and areas");
    const bad = [{ name: "notes.xyz", mimeType: "application/octet-stream", buffer: Buffer.from([0, 1, 2, 3, 255, 254, 7, 7]) }];
    /** Where the answer and the last message are in the window. */
    const place = () => page.evaluate(() => ["#answer", "#problems > p:last-child"].map((s) => Math.round(document.querySelector(s)?.getBoundingClientRect().top ?? NaN)));
    const seen = async () => (await place())[1] > 40 && (await place())[1] < 500;
    const got = [];
    for (const from of ["#png", "#paper"]) {
      await page.locator(from).evaluate((e) => e.focus({ preventScroll: true }));
      await page.locator("#answer").evaluate((e) => e.scrollIntoView({ behavior: "instant" }));
      const [before] = await place();
      await page.setInputFiles("#file", bad);
      await page.waitForSelector("#problems > p");
      if (from === "#png") await until(seen);
      else await page.waitForTimeout(700);
      got.push([before, ...(await place()), await seen()]);
      await page.locator("#problems > p button").last().evaluate((b) => b.click());
    }
    check("a message comes into view when it is far up the page", got[0][3], got[0].join(", "));
    check("but not while the keys are on the figure", !got[1][3] && Math.abs(got[1][1] - got[1][0]) < 3, got[1].join(", "));
    await page.context().close();
  };

  /** The ends that a mouse sets by dragging, in every tool that takes them. */
  const marking = async () => {
    const page = await open(await laptop());
    const [got, names] = [[], []];
    for (const [kind, tool, drag, moves, row, says] of [
      ["chrom", "Peaks and areas", "one", [left, left, left, "Enter", right, right], /by hand/, /^Retention time/],
      ["dsc", "Transitions", "peak", [right, "Enter", right, right, right, right], /by hand|Nothing stands out/, /Peak temperature/],
      ["tga", "Mass losses", "one", [left, left, left, left, "Enter", right, right, right], /by hand/, /^Mass lost/],
      ["cv", "Redox peaks", "ox", [left, left, left, left, left, "Enter", right, right], null, /potential/],
      ["nmr", "Signals", "mark", [left, left, left, left, "Enter", right, right], null, /^Chemical shift/],
    ]) {
      await start(page, kind);
      await press(page)(tool);
      await page.selectOption('[aria-label="What dragging does"]', drag);
      names.push(await page.getByRole("combobox", { name: /^Dragging on the figure What dragging does$/i }).count(), await page.getByRole("table", { name: tool, exact: true }).count());
      await toFigure(page);
      const before = await page.locator("#answer").innerText();
      await go(page, ...moves, "Enter");
      const [changed, spoken] = [await until(async () => (await page.locator("#answer").innerText()) !== before), await heard(page, says)];
      const [answer, at] = [await page.locator("#answer").innerText(), await page.evaluate(() => document.activeElement.id)];
      got.push(`${kind} ${changed && spoken && at === "paper" && (!row || row.test(answer)) ? "ok" : `${changed} ${at}: ${await last(page)}`}`);
    }
    check("the keys set the ends of a part in every tool, and the answer is heard", got.every((q) => q.endsWith("ok")), got.join(" | "));
    check("a menu is called by the words on the screen, and a table by its tool", names.length === 10 && names.every((n) => n > 0), names.join());
    await page.context().close();
  };

  const tapping = async () => {
    const phone = await open(await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }));
    await start(phone, "chrom");
    await phone.locator("#paper").scrollIntoViewIfNeeded();
    const { x, y, width, height } = await phone.locator("#paper").boundingBox();
    await phone.touchscreen.tap(x + width / 2, y + height / 2);
    await phone.waitForTimeout(400);
    const tip = phone.locator("#tip");
    check("what a tap reads off stays on the figure", (await tip.isVisible()) && /min/.test(await tip.innerText()), await tip.innerText());
    await phone.touchscreen.tap(8, 700);
    check("until the next tap", await until(async () => !(await tip.isVisible())));
    await phone.click("#clear");
    await phone.locator('#examples [data-of="infrared"]').evaluate((b) => b.scrollIntoView({ block: "start", behavior: "instant" }));
    await phone.locator('#examples [data-of="infrared"]').tap();
    const figure = async () => (await phone.locator("#paper").isVisible()) && phone.locator("#paper").evaluate((p) => [p.getBoundingClientRect().top, innerHeight - p.getBoundingClientRect().bottom].map(Math.round));
    check("an example from further down the start page opens with its figure in view", await until(async () => ((await figure()) || [-1]).every((room) => room > 0)), String(await figure()));
    await press(phone)("Series");
    const cut = await phone.locator("#samples").evaluate((t) => t.scrollWidth - t.closest(".scroll").clientWidth);
    check("and no number in the table of samples is cut off", cut <= 0, `${cut}`);
    await start(phone, "pictures");
    await phone.locator("#analyse .tools button").first().click();
    const hint = await phone.locator("#hint").innerText();
    check("no hint speaks of keys or clicks where there are only fingers", !/Shift|Ctrl|wheel|click/i.test(hint) && hint.length > 20, hint);
    await phone.context().close();
  };
  await Promise.all([reading(), marking(), tapping()]);
}

/** A formula that is typed, fitted to a trace and to a series. */
async function formulas() {
  let page = await open();
  let tool = press(page);
  const give = (name, data) => page.setInputFiles("#file", { name, mimeType: "", buffer: Buffer.from(data) });
  const answer = async () => ((await page.locator("#answer .results").count()) ? (await page.locator("#answer .results").innerText()).replace(/\s+/g, " ") : "");
  const said = async () => (await page.locator("#formula-said").innerText()).replace(/\s+/g, " ");
  const figure = () => page.locator("#figure svg").innerHTML();
  const type = (f) => page.fill('input[aria-label="Formula"]', f);
  const seed = (n) => () => (n = (n * 48271) % 2147483647) / 2147483647 - 0.5;

  // twelve rates for a Km of 2.2 mM and a Vmax of 12 μM/min
  let next = seed(3);
  const amounts = [0, 0.5, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24];
  await give("rates.csv", csvOf({ "[S] / mM": amounts, "Rate (\u03bcM/min)": amounts.map((c) => ((12 * c) / (2.2 + c) + 0.1 * next()).toFixed(4)) }));
  await page.waitForSelector("#figure svg");
  await tool("Fit a formula");
  const box = page.locator('input[aria-label="Formula"]');
  check("a formula is asked for", (await said()) !== "" || (await box.getAttribute("placeholder")).startsWith("y ="), await said());
  await box.click();
  await page.keyboard.type("v = Vmax*x/(Km + x)", { delay: 15 });
  check("a typed formula is fitted without start values", await until(async () => /^Vmax (11\.9|12\.0)\d* \u00b1 0\.0\d+ \u03bcM\/min .*Km 2\.[12]\d* \u00b1 0\.0\d+ mM/.test(await answer())), await answer());
  check("the box keeps the cursor", await box.evaluate((b) => b === document.activeElement));
  check("the formula stands there as in a paper", (await said()).startsWith("v = Vmax x/(Km + x), where x is [S] in mM"), await said());
  const drawn = await figure();
  check("the fit and its residuals are drawn", drawn.includes(">Fit<") && drawn.includes("Res. ("));
  await page.screenshot({ path: join(pictures, "formula.png"), fullPage: true });
  await type("v = Vmax x/(Km + x)");
  check("a mistake is explained", await until(async () => (await said()) === "Put * between \u201cVmax\u201d and \u201cx\u201d."), await said());
  check("and leaves no old answer behind", (await answer()) === "");
  await type("v = Vmax*q/(Km + q)");
  await page.selectOption('select[aria-label="Name on the horizontal axis"]', "q");
  check("another name can stand for the axis", await until(async () => /Km 2\.[12]/.test(await answer())), await answer());
  await type("v = Vmax*x/(Km + x) + c");
  await until(async () => (await page.locator("#own-values tr").count()) === 4);
  await page.fill('input[aria-label="Start value of c"]', "0");
  await page.locator('input[aria-label="Hold c"]').check();
  check("a value can be held", await until(async () => /c 0 \u03bcM\/min held/.test(await answer())), await answer());
  await page.fill('input[aria-label="Unit of Km"]', "mmol/L");
  check("and a unit typed", await until(async () => /Km 2\.\d+ \u00b1 0\.\d+ mmol\/L/.test(await answer())), await answer());
  await page.locator("#writeup summary").first().click();
  const text = async () => (await page.locator("#writeup").innerText()).replace(/\s+/g, " ");
  check("the caption and the methods have the formula", await until(async () => /fitted with v = Vmax x\/\(Km \+ x\) \+ c, where Vmax = /.test(await text()) && /with v = Vmax x\/\(Km \+ x\) \+ c by unweighted least squares \(Levenberg\u2013Marquardt\), with c = 0 \u03bcM\/min fixed/.test(await text())), (await text()).slice(0, 600));
  const csv = String(await download(page, "#csv")).replace("\ufeff", "").split(/\r?\n/);
  check("the curve is saved with the readings", /,Fit/.test(csv[0]) && csv.length > 400, csv.slice(0, 2).join(" / "));
  const [saved] = await Promise.all([page.waitForEvent("download"), page.click("#work")]);
  const work = readFileSync(await saved.path());
  const [was, told] = [await figure(), await answer()];
  page = await open();
  tool = press(page);
  await give("made.quantaplot", work);
  check("saved work opens with the formula and its fit", await until(async () => (await page.locator('input[aria-label="Formula"]').count()) === 1 && (await answer()) === told && (await figure()) === was), await answer());
  check("with what was held", (await page.locator('input[aria-label="Hold c"]').isChecked()) && (await page.inputValue('input[aria-label="Unit of Km"]')) === "mmol/L");
  await page.setViewportSize({ width: 375, height: 800 });
  check("it fits a phone", await until(async () => (await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0) && (await page.locator("#own-values").evaluate((t) => t.getBoundingClientRect().right <= innerWidth)), `${await page.evaluate(() => document.documentElement.scrollWidth)} px`);
  await page.screenshot({ path: join(pictures, "formula-phone.png"), fullPage: true });

  // three bands of emission, one after the other
  page = await open();
  tool = press(page);
  next = seed(7);
  const nm = Array.from({ length: 251 }, (_, i) => 450 + i);
  const band = (at, wide, tall) => nm.map((v) => (tall * bell(v, at, wide) + 5 + 8 * next()).toFixed(2));
  await give("pl.csv", csvOf({ "Wavelength (nm)": nm, "Dots A": band(534, 28, 900), "Dots B": band(561, 33, 700), "Dots C": band(590, 38, 500) }));
  await page.waitForFunction(() => held() === 3);
  for (const kind of await page.locator("#list li select").all()) await kind.selectOption("emission");
  await tool("Fit a formula");
  await page.selectOption('select[aria-label="Known formula to start from"]', "Gaussian band");
  check("a known formula can be chosen", await until(async () => /x0 534\.\d+ \u00b1 0\.\d+ nm .*w 2[78]\.\d+ \u00b1 0\.\d+ nm/.test(await answer())), await answer());
  check("with what its values mean", (await said()).includes("w its full width at half maximum (FWHM)"), await said());
  await page.click("#fit-all");
  const rows = () => page.locator("#all-formula tr").evaluateAll((l) => l.map((r) => [...r.children].map((c) => c.innerText.trim())));
  check("all traces can be fitted the same way", await until(async () => (await rows()).length === 4) && (await rows()).slice(1).map((r) => Math.round(parseFloat(r[2]))).join() === "534,561,590", JSON.stringify(await rows()));
  await page.locator("#f-unit input[value=eV], #f-unit button:has-text(\"eV\")").first().click();
  check("in another unit it is fitted again", await until(async () => /x0 2\.32\d* \u00b1 0\.000\d+ eV/.test(await answer())), await answer());
  await page.click("#to-many");
  const table = () => page.locator(".many-table").first().innerText();
  check("many files can be fitted with it", await until(async () => /All 3 were measured/.test(await page.locator("#many-status").innerText())) && /Dots C/.test(await table()) && (await page.locator("#many").innerText()).includes("y = h*exp("), (await table()).replace(/\s+/g, " ").slice(0, 300));

  // two lifetimes, 3 and 18 ns, from the end of the pulse
  page = await open();
  tool = press(page);
  next = seed(11);
  const ns = Array.from({ length: 1000 }, (_, i) => Number((0.12 * i).toFixed(2)));
  await give("decay.csv", csvOf({ "Time (ns)": ns, Counts: ns.map((t) => { const c = t < 6 ? 4 : 6000 * Math.exp((6 - t) / 3) + 3000 * Math.exp((6 - t) / 18) + 4; return Math.max(0, Math.round(c + Math.sqrt(c) * 2.45 * (next() + next()))); }) }));
  await page.waitForSelector("#figure svg");
  await tool("Fit a formula");
  await page.selectOption('select[aria-label="Known formula to start from"]', "Two exponential decays");
  check("a decay is fitted behind its pulse", await until(async () => /t1 (2\.9|3\.0|3\.1)\d* \u00b1 0\.\d+ ns .*t2 1[78]\.\d+ \u00b1 0\.\d+ ns/.test(await answer())), await answer());
  check("with weights for counts, and time from where it starts", (await page.locator('label:has-text("Count the time") input').isChecked()) && (await page.locator("#answer").innerText()).includes("because counts scatter by the root of their number"));
  const plot = await page.locator("#figure svg").boundingBox();
  await page.mouse.move(plot.x + 0.4 * plot.width, plot.y + 0.4 * plot.height);
  await page.mouse.down();
  await page.mouse.move(plot.x + 0.8 * plot.width, plot.y + 0.4 * plot.height, { steps: 4 });
  await page.mouse.up();
  check("dragging sets the range", await until(async () => Number(await page.inputValue('input[aria-label="Fit from"]')) > 20 && Number(await page.inputValue('input[aria-label="Fit to"]')) < 110), `${await page.inputValue('input[aria-label="Fit from"]')} to ${await page.inputValue('input[aria-label="Fit to"]')}`);

  // a titration with a dissociation constant of 3 μM
  page = await open();
  tool = press(page);
  next = seed(13);
  const wave = Array.from({ length: 101 }, (_, i) => 450 + i);
  await give("titration.csv", csvOf({ "Wavelength (nm)": wave, ...Object.fromEntries([0, 0.5, 1, 2, 3, 5, 8, 12, 18, 25].map((c) => [`Dye ${c} uM`, wave.map((v) => ((0.1 + (0.8 * c) / (3 + c)) * bell(v, 500, 25) + 0.003 * next()).toFixed(5))])) }));
  await page.waitForFunction(() => held() === 10);
  for (const kind of await page.locator("#list li select").all()) await kind.selectOption("absorption");
  await tool("Series");
  await page.selectOption('#measure select[aria-label="What the points follow"]', "own");
  await type("y = a + b*x/(K + x)");
  check("a series can follow a formula of one\u2019s own", await until(async () => /K (2\.9|3\.0|3\.1)\d* \u00b1 0\.0\d+ \u03bcM/.test(await answer())), await answer());
  check("which is drawn through the points", (await figure()).includes(">Fit<"));
  await page.screenshot({ path: join(pictures, "formula-series.png"), fullPage: true });
}

/** Quantum yields of many samples against one dye, which need two spectra each. */
async function yields() {
  let page = await open();
  const nm = Array.from({ length: 401 }, (_, i) => 400 + i);
  const share = (a) => 1 - 10 ** -a;
  const pair = (name, phi, a, at, n = 1.333, absorbs = name) => [
    [`${name} em.csv`, csvOf({ "Wavelength (nm)": nm, "Intensity (counts)": nm.map((v) => ((4e5 * phi * share(a)) / n ** 2) * bell(v, at, 60)) })],
    [`${absorbs} abs.csv`, csvOf({ "Wavelength (nm)": nm, Absorbance: nm.map((v) => (a * Math.max(0, 600 - v) ** 2) / 120 ** 2) })],
  ];
  const files = [...pair("Dye", 0.95, 0.05, 590, 1.3614), ...pair("Dots 1", 0.3, 0.06, 610), ...pair("Dots 2", 0.336, 0.08, 612), ...pair("Dots 3", 0.312, 0.05, 611), ...pair("Dots 4", 0.42, 0.07, 612, 1.333, "Batch four")];
  await page.setInputFiles("#file", files.map(([name, text]) => ({ name, mimeType: "", buffer: Buffer.from(text) })));
  await page.waitForFunction(() => held() === 10);
  const pick = (label, option) => byLabel(page, label, { exact: true }).selectOption({ label: option });
  await press(page)("Quantum yield");
  await byLabel(page, "Excitation wavelength in nm").fill("480");
  await pick("Solvent of the sample", "Water");
  await pick("Emission of sample", "Dots 1 em");
  await pick("Reference", "Rhodamine 6G in ethanol");
  await pick("Emission of reference", "Dye em");
  const chosen = (of) => byLabel(page, `Absorbance of ${of}`, { exact: true }).evaluate((s) => s.selectedOptions[0].text);
  check("with an emission comes the absorption of the same name", (await chosen("sample")) === "Dots 1 abs" && (await chosen("reference")) === "Dye abs", `${await chosen("sample")}, ${await chosen("reference")}`);
  const answer = async () => (await page.locator("#answer").innerText()).replace(/\s+/g, " ");
  const alone = async () => /Quantum yield (\S+%)/.exec(await answer())?.[1];
  check("one yield", (await alone()) === "30%", await answer());
  await pick("Absorbance of sample", "Dots 2 abs");
  check("the absorbance of another sample is told", (await answer()).includes("The absorbance of Dots 1 em was read from Dots 2 abs. If these aren\u2019t the same sample, the yield is wrong."), await answer());
  await pick("Absorbance of sample", "Dots 1 abs");

  await page.click("#to-many");
  const ready = async () => {
    await page.waitForTimeout(300);
    await until(async () => /measured\./.test(await page.locator("#many-status").innerText()));
  };
  await ready();
  const cells = () => page.locator(".many-table tr").evaluateAll((l) => l.map((r) => [...r.children].map((c) => c.innerText.replace(/\s+/g, " ").trim()).slice(1)));
  const rows = async () => (await cells()).filter((r) => r[0].startsWith("Dots") && r.length > 1);
  const status = () => page.locator("#many-status").innerText();
  check("all samples stand in one table, and the dye isn\u2019t one", (await rows()).map((r) => r.join("|")).join() === "Dots 1 em with Dots 1 abs|0.0600|" + (await rows())[0][2] + "|30.0,Dots 2 em with Dots 2 abs|0.0800|" + (await rows())[1][2] + "|33.6,Dots 3 em with Dots 3 abs|0.0500|" + (await rows())[2][2] + "|31.2,Dots 4 em|\u2014|\u2014|\u2014", JSON.stringify(await cells()));
  check("one without a spectrum of its name says so", (await status()).startsWith("3 of 4 were measured. 1 couldn\u2019t be.") && (await cells()).some((r) => r[0].includes("Still needed: the absorbance of Dots 4 em, because no absorption spectrum has the name of this sample.")), JSON.stringify(await cells()));
  await page.click('.many-table button:text-is("Dots 4 em")');
  await pick("Absorbance of sample", "Batch four abs");
  await page.click("#many-one");
  await ready();
  check("its spectrum can be chosen by hand", (await rows())[3].join("|").startsWith("Dots 4 em with Batch four abs|0.0700|") && (await rows())[3][3] === "42.0" && (await cells()).some((r) => r[0].includes("Its absorbance was chosen by hand.")), JSON.stringify((await rows())[3]));

  // one by one, in the table, and after saving and opening
  const same = async (what) => {
    const table = (await rows()).map((r) => `${Number(r[3]).toFixed(0)}%`);
    const each = [];
    for (const i of [1, 2, 3, 4]) {
      await page.click(`.many-table button:text-is("Dots ${i} em")`);
      await page.waitForTimeout(150);
      each.push(await alone());
    }
    check(`${what}, each yield is the one in the table`, table.join() === "30%,34%,31%,42%" && each.join() === table.join() && (await answer()).includes("It is in the table of many files."), `${table} and ${each}`);
  };
  await same("one by one");
  await byLabel(page, "Count Dots 4 em").uncheck();
  await page.locator("#many-mean").check();
  await ready();
  const mean = (await cells()).at(-1);
  check("repeats have a mean and a spread, but not their absorbances", mean.join("|") === "Mean \u00b1 standard deviation of 3|||31.6 \u00b1 1.8", mean.join(" | "));
  await page.click("#many-tell");
  await page.screenshot({ path: join(pictures, "yields.png"), fullPage: true });
  const told = async () => (await page.locator("#writeup").evaluate((d) => ((d.open = true), d.innerText))).replace(/\s+/g, " ");
  await told();
  check("the methods text tells how all were measured", await until(async () => (await told()).includes("The results for 3 samples (quantum yield) are listed in Table 1. Means and standard deviations are: Quantum yield, 31.6 \u00b1 1.8%.") && (await told()).includes("measured relative to Rhodamine 6G in ethanol") && (await told()).includes("All 3 samples were analysed in the same way.")), (await told()).slice(400, 1400));
  const before = JSON.stringify(await cells());
  const kept = await download(page, "#work");
  page = await open();
  await page.setInputFiles("#file", { name: "work.svg", mimeType: "", buffer: kept });
  await page.waitForFunction(() => held() === 10);
  await page.locator("#many").evaluate((d) => (d.open = true));
  await ready();
  check("saved work keeps the yields", JSON.stringify(await cells()) === before, JSON.stringify(await cells()));
  await same("after saving and opening");
}

/** The practice files of one folder, or those beside the folders, to be opened together. */
const inFolder = (made, folder = "") => Object.entries(made).filter(([path]) => path.split("/").slice(0, -1).join("/") === folder).map(([path, text]) => ({ name: path.split("/").at(-1), mimeType: "", buffer: Buffer.from(text) }));

/** Follows a page of the guide on a laptop: the steps that a reader takes, who has ticked no field, and whether the names and numbers in the text are the ones on the page. */
async function reader(file) {
  const guide = readFileSync(`docs/${file}`, "utf8");
  const page = await open(await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true }), false, "");
  page.setDefaultTimeout(15_000);
  const seen = new Set();
  /** A line without the signs before it, and without the number of steps behind it. */
  const plain = (l) => l.replace(/^[^\p{L}\d]+/u, "").trim().replace(/ \(\d+ steps?\)$/, "").replace(/^(More tools) \(.*\)$/, "$1");
  /** Let the page settle, and remember every line on it. In "Working (9 steps)" the count isn't part of the name, nor are the tools in "More tools (Band gap)". */
  const look = async () => {
    await page.waitForTimeout(350);
    for (const l of await page.evaluate(() => [...document.querySelectorAll("body, select")].flatMap((e) => e.innerText.split(/[\n\t]/)))) seen.add(plain(l));
  };
  /** Open "More tools", or close them again. */
  const fold = async () => {
    await page.click("#more-tools summary");
    await look();
  };
  return {
    page,
    look,
    fold,
    give: async (files) => {
      await page.setInputFiles("#file", files);
      await page.waitForFunction((n) => held() === n, files.length);
      await look();
    },
    tool: async (name) => {
      await page.click(`#tools button:text-is("${name}"), #tools button:has(:text-is("${name}"))`);
      await look();
    },
    pick: async (label, option) => {
      await byLabel(page, label, { exact: true }).selectOption({ label: option });
      await look();
    },
    side: async (name) => {
      await page.click(`#sides :text-is("${name}")`);
      await look();
    },
    answer: async () => (await page.locator("#answer").innerText()).replace(/\s+/g, " "),
    /** What the guide says, found by a pattern with the numbers in brackets. */
    said: (pattern) => pattern.exec(guide.replace(/\s+/g, " "))?.slice(1).map(Number) ?? [],
    /** Names in bold are what stands on the page. Which of them haven't been there? */
    names() {
      const names = [...new Set([...guide.matchAll(/\*\*(.+?)\*\*/g)].map((m) => m[1]))].filter((n) => n !== "bold");
      const all = [...seen].join("\n");
      return { names, missing: names.filter((n) => !(seen.has(plain(n)) || (/[.,]/.test(n) && all.includes(n)))) };
    },
  };
}

/** The steps of docs/first-day.md. */
async function student() {
  const { page, look, fold, give, tool, pick, side, answer, said, names: bold } = await reader("first-day.md");
  const four = inFolder(practiceFiles());
  await give(four);
  const kinds = await page.locator("#list li select").evaluateAll((l) => l.map((k) => k.selectedOptions[0].text));
  check("first day: two spectra are absorption and two emission", [...kinds].sort().join() === "Absorption,Absorption,Emission,Emission", kinds.join());
  check("first day: the line under the figure says why they are equally high", (await page.locator("#note").innerText()).includes("Normalised, because these traces are in different units."));

  await fold();
  await fold();
  await tool("Peaks");
  await pick("Trace to measure", "Dots emission");
  const [at, wide] = said(/The peak is at (\d+) nm, and it is (\d+) nm wide/);
  const peak = /Peak (\d+\.\d) nm ([\d.]+) eV FWHM (\d+\.\d) nm/.exec(await answer())?.slice(1).map(Number) ?? [];
  check("first day: the peak is where the guide says", at === Math.round(peak[0]) && wide === Math.round(peak[2]), `${at}, ${wide}: ${peak}`);
  const [energy, , plain] = said(/The peak is at ([\d.]+) eV, but 1239\.84 \/ (\d+) gives (\d\.\d+)/);
  check("first day: and so are its energies", Math.abs(energy - peak[1]) < 0.0051 && Math.abs(plain - 1239.84 / peak[0]) < 0.0051 && (await answer()).includes("meV away"), `${energy}, ${plain}: ${peak}`);

  await tool("Quantum yield");
  const light = async (nm) => {
    await byLabel(page, "Excitation wavelength in nm").fill(nm);
    await look();
  };
  await light("480");
  await pick("Solvent of the sample", "Water");
  await pick("Emission of sample", "Dots emission");
  await pick("Reference", "Rhodamine 6G in ethanol");
  await pick("Emission of reference", "Rhodamine 6G emission");
  const absorbances = await page.locator("select[aria-label^='Absorbance of ']").evaluateAll((all) => all.map((s) => s.selectedOptions[0].text));
  check("first day: the absorbance of the same sample is chosen with the emission", absorbances.join() === "Dots absorption,Rhodamine 6G absorption", absorbances.join());
  const percent = async () => Number(/Quantum yield (\d+(?:\.\d+)?)%/.exec(await answer())?.[1]);
  const [right] = said(/You should get (\d+)%/);
  check("first day: the quantum yield is the one in the guide", (await percent()) === right, `${await percent()}%`);
  check("first day: nothing on the page doubts it", (await page.locator("#answer .warn").count()) === 0, (await page.locator("#answer .warn").allInnerTexts()).join(" | "));
  await light("470");
  const [wrong] = said(/The answer becomes (\d+)%/);
  check("first day: the wrong light gives a wrong answer without a warning", (await percent()) === wrong && (await page.locator("#answer .warn").count()) === 0, `${await percent()}%`);
  await light("480");
  await page.click('#answer button:text-is("Add it to the methods text")');
  await look();

  await side("Settings");
  await side("Save");
  const [work] = await Promise.all([page.waitForEvent("download"), page.click("#work")]);
  check("first day: the work can be saved", nameOf(work).endsWith(".quantaplot"), nameOf(work));
  await page.click("#writeup > summary");
  await look();
  const text = await page.locator("#writeup").innerText();
  check("first day: the text for Word has the quantum yield in it, and gaps", text.includes(`quantum yield of ${right}%`) && text.includes("[instrument]"), text.slice(0, 900));
  check("first day: the light that was typed for the yield isn't asked for again", /Emission was excited at 480 nm\./.test(text) && /with excitation at 480 nm and slits/.test(text) && !text.includes("[excitation wavelength]"), text.slice(0, 1500));

  await page.click("#clear");
  await give(inFolder(practiceFiles(), "Heating"));
  await side("Tools");
  if ((await page.locator('#tools button[aria-pressed="true"]').allInnerTexts()).join() !== "Peaks") await tool("Peaks");
  await page.click("#to-many");
  await until(async () => (await page.locator("#many").innerText()).includes("needs a look"));
  await look();
  const doubt = await page.locator("#many tr.note").allInnerTexts();
  check("first day: one of six needs a look", (await page.locator("#many-status").innerText()) === "All 6 were measured. 1 needs a look." && doubt.length === 1 && doubt[0].includes("The top is flat"), doubt.join(" | "));
  const settled = () => until(async () => /measured\./.test(await page.locator("#many-status").innerText()));
  await settled();
  const wrapped = await page.locator(".many-table tbody th .link").evaluateAll((l) => l.filter((e) => e.offsetHeight > 1.7 * parseFloat(getComputedStyle(e).lineHeight)).map((e) => e.innerText));
  check("first day: the names of the samples take one line each", !wrapped.length, wrapped.join());
  check("where all samples count, Series needs no button of its own", (await page.locator("#many-series").count()) === 0);
  await page.locator('[aria-label="Count Dots 40 min"]').uncheck();
  await settled();
  await look();
  await page.click("#many-series");
  await look();
  await pick("What to take from each spectrum", "The position of the band");
  await pick("What the points follow", "Only the points");
  const boxes = () => page.locator("#samples input").evaluateAll((l) => l.map((b) => b.value).join());
  check("first day: the times come from the names, but for the sample that doesn\u2019t count", (await boxes()) === "10,20,30,,50,60", await boxes());
  check("first day: so nothing in the answer is flat", !(await answer()).includes("flat"), await answer());
  await byLabel(page, "Value for Dots 40 min").fill("40");
  await look();
  check("first day: the flat one is named if it is taken, for what is wrong with its place", (await answer()).includes("The top of Dots 40 min is flat") && (await answer()).includes("The band can be anywhere in the flat part."), await answer());
  await page.click("#many-series");
  await look();
  check("first day: and can be left out again", (await boxes()) === "10,20,30,,50,60", await boxes());
  const places = (await page.locator("#samples tr").allInnerTexts()).flatMap((r) => (/(\d+\.\d)\s*$/.exec(r) ? [Math.round(Number(/(\d+\.\d)\s*$/.exec(r)[1]))] : []));
  const ends = said(/The band moves from (\d+) to (\d+) nm/);
  check("first day: the band moves as the guide says", places[0] === ends[0] && places.at(-1) === ends[1] && places.length === 6, `${ends}: ${places}`);
  await page.screenshot({ path: join(pictures, "first-day.png") });

  await page.locator("#list li button:text-is(\"Look\")").first().click();
  await look();
  const { names, missing } = bold();
  check("first day: every name in bold is on the page", !missing.length && names.length > 25, missing.length ? missing.join(" | ") : `${names.length} names`);

  // files that do say how they were recorded fill it in, and object to another wavelength
  const other = await open();
  const settings = ['"Model (S/N):"\t"RF-6000 (A00000000000SA)"', '"Spectrum Type:"\t"Emission"', '"EX Wavelength:"\t"480.0 nm"', ""].join("\r\n");
  await other.setInputFiles("#file", four.map((f) => ({ ...f, buffer: Buffer.concat([Buffer.from(f.name.includes("emission") ? `${settings}\r\n` : ""), f.buffer]) })));
  await other.waitForFunction(() => held() === 4);
  await press(other)("Quantum yield");
  const filled = byLabel(other, "Excitation wavelength in nm");
  check("the light is taken from files that say it", await until(async () => (await filled.inputValue()) === "480"), await filled.inputValue());
  await byLabel(other, "Solvent of the sample").selectOption("Water");
  for (const [role, name] of [["sample", "Dots"], ["reference", "Rhodamine 6G"]]) for (const of of ["Emission", "Absorbance"]) await byLabel(other, `${of} of ${role}`, { exact: true }).selectOption({ label: `${name} ${of === "Emission" ? "emission" : "absorption"}` });
  await byLabel(other, "Reference", { exact: true }).selectOption({ label: "Rhodamine 6G in ethanol" });
  const reply = async () => (await other.locator("#answer").innerText()).replace(/\s+/g, " ");
  check("which gives the same yield", await until(async () => (await reply()).includes(`Quantum yield ${right}%`)) && !(await reply()).includes("The file of"), (await reply()).slice(0, 300));
  await filled.fill("470");
  check("and another wavelength is doubted", await until(async () => (await reply()).includes("says that it was excited at 480 nm, and not at 470 nm.")), (await reply()).slice(0, 900));
}

/** The steps of docs/five-weeks.md. That its practice files hold these numbers is tested in tests/weeks.test.ts. */
async function weeks() {
  const { page, look, fold, give, tool, pick, side, answer, said, names: bold } = await reader("five-weeks.md");
  /** The onsets and the yields have a table each, and the newer one stands below. */
  const newest = (what) => page.locator(`#many ${what}`).last();
  const ready = async () => {
    await until(async () => /measured\./.test(await newest("#many-status").innerText()));
    await look();
  };
  /** What the table has for one sample. */
  const row = (name) => newest(".many-table").locator("tbody tr").filter({ has: page.locator(`button:text-is("${name}")`) }).innerText();
  const picture = (name) => page.screenshot({ path: join(pictures, `weeks-${name}.png`), fullPage: true });
  /** The next part, with the files of its folder. */
  const next = async (folder) => {
    await page.click("#clear");
    await give(inFolder(weekFiles(), folder));
    await side("Tools");
  };

  await give(inFolder(weekFiles(), "Zinc"));
  await fold();
  await page.locator("#more-tools").getByLabel("Quantum dots").check();
  await look();
  await tool("Band gap");
  await pick("Trace for the Tauc plot", "Dots Zn 0% a");
  const onsets = said(/The onset is at ([\d.]+) eV without zinc, ([\d.]+) eV with 20% and ([\d.]+) eV with 40%.*"Dots Zn 20% b" gives ([\d.]+) eV/).map((v) => v.toFixed(2));
  check("five weeks: dots without an edge get no band gap, but an onset", /Band gap[^\d]*\u2014/.test(await answer()) && (await answer()).includes(`Absorption onset ${onsets[0]} eV`), (await answer()).slice(0, 300));
  await page.click('#answer button:text-is("Do the same for many files")');
  await ready();
  await byLabel(page, "Count Rhodamine 6G").uncheck();
  await ready();
  const found = await Promise.all(["0% c", "20% c", "40% c", "20% b"].map((n) => row(`Dots Zn ${n}`)));
  check("five weeks: the onsets of all samples are the ones in the guide", onsets.length === 4 && onsets.every((v, i) => found[i].includes(v)), `${onsets}: ${found.join(" | ")}`);

  await tool("Quantum yield");
  await byLabel(page, "Excitation wavelength in nm").fill("480");
  await pick("Solvent of the sample", "Water");
  await pick("Emission of sample", "Dots Zn 0% a");
  await pick("Reference", "Rhodamine 6G in ethanol");
  await pick("Emission of reference", "Rhodamine 6G");
  check("five weeks: the first yield is the one in the guide", (await answer()).includes(`Quantum yield ${said(/You should get (\d+)%/)[0]}%`), (await answer()).slice(0, 200));
  await page.click('#answer button:text-is("Do the same for many files")');
  await ready();
  const status = await newest("#many-status").innerText();
  check("five weeks: four of nine have a remark", status === "All 9 were measured. 4 need a look.", status);
  const [without] = said(/what the yield would be without this light, (\d+)%/);
  check("five weeks: the table says what the yield would be without scattered light", Math.round(Number((await row("Dots Zn 20% b")).trim().split(/\s+/).at(-1))) === without, `${without}: ${await row("Dots Zn 20% b")}`);
  await picture("yields");
  const paper = async () => (await side("Save"), await page.locator("#writeup").evaluate((d) => (d.open = true)), await look(), await page.locator("#writeup").innerText());
  await newest("#many-tell").click();
  const typed = await paper();
  check("five weeks: the text for Word has the wavelength that was typed for all of them", typed.includes("with excitation at 480 nm") && !typed.includes("[excitation wavelength]"), typed.slice(0, 1500));
  await side("Tools");
  await page.click("#prepare > summary");
  await look();
  await pick("Trace to prepare", "Every plotted trace (20)");
  await pick("Subtract a baseline", "Scattered light, a power of the wavelength");
  await ready();
  check("five weeks: the menu shows the baseline that was chosen, though emission can\u2019t have it", (await page.locator('[aria-label="Subtract a baseline"]').evaluate((s) => s.selectedOptions[0].textContent)) === "Scattered light, a power of the wavelength" && /Where nothing is absorbed/.test(await page.locator("#prepare").innerText()));
  check("five weeks: a dye without scattered light isn\u2019t called prepared in another way", !/prepared in another way/.test(await page.locator("#many").innerText()), await page.locator("#many").innerText());
  const [cloudy] = said(/this batch now has (\d+)%/);
  check("five weeks: without its scattered light the cloudy batch is like the others", Math.round(Number((await row("Dots Zn 20% b")).trim().split(/\s+/).at(-1))) === cloudy, `${cloudy}: ${await row("Dots Zn 20% b")}`);
  const [most, few] = said(/how much was subtracted: (\d+)% of the absorbance of the cloudy batch, and at most (\d+)% of the others/);
  const shares = [...(await page.locator("#prepare").innerText()).matchAll(/(Dots Zn \d+% \w): \D*?(\d+)% of the absorbance/g)].map(([, name, share]) => [name, Number(share)]);
  check("five weeks: the notes say how much of each was scattered light", shares.length > 5 && shares.every(([name, share]) => (name === "Dots Zn 20% b" ? share === most : share <= few)), shares.join("; "));
  await picture("clear");
  await newest('[aria-label="Column to draw"]').selectOption({ label: "Quantum yield (%)" });
  await newest('button:text-is("or plot it against concentration")').click();
  await look();
  const titles = () => page.evaluate(() => [...document.querySelectorAll("#figure svg text")].map((t) => t.textContent));
  check("five weeks: the yields are plotted against the zinc", /Concentration \(%\).*Quantum yield \(%\)/.test((await titles()).join("|")), (await titles()).join("|"));
  await picture("zinc");

  await next("Stability");
  await tool("Series");
  await pick("What to take from each spectrum", "The area under it");
  await pick("Which kind of samples to use", "Bare (6)");
  const half = async () => Number(/Half-life ([\d.]+) h/.exec(await answer())?.[1]);
  check("five weeks: the bare dots fade as fast as the guide says", (await half()) === said(/lose half of their light in ([\d.]+) h/)[0], (await answer()).slice(0, 300));
  await pick("Which kind of samples to use", "Coated (6)");
  check("five weeks: and the coated ones, with a warning", Math.round(await half()) === said(/The half-life is (\d+) h, but/)[0] && (await answer()).includes("half-lives, so where it ends is a guess"), (await answer()).slice(0, 700));
  await pick("Which kind of samples to use", "Both kinds, each by itself");
  await page.click('button:text-is("Keep the points as a trace")');
  await look();
  await picture("kept");
  await page.click('#tabs button:has-text("Other")');
  await side("Settings");
  await page.selectOption("#norm", { label: "To the highest point in view" });
  await look();
  await picture("stability");

  await next("Quenching");
  await tool("Series");
  await pick("What to take from each spectrum", "The area under it");
  const [constant, at] = said(/is (\d+) M\u207b\u00b9, and half of the light is gone at ([\d.]+) mM/);
  const measured = /KSV ([\d.]+) .*?Half is quenched at ([\d.]+) mM/.exec(await answer())?.slice(1).map(Number) ?? [];
  check("five weeks: the quencher has the constant in the guide", Math.round(measured[0]) === constant && Number(measured[1].toFixed(1)) === at, `${constant}, ${at}: ${(await answer()).slice(0, 300)}`);

  await page.setInputFiles("#file", inFolder(weekFiles(), "Quenching").filter((f) => f.name === "Dots 4 mM.txt"));
  const copy = async () => (await answer()).includes("Dots 4 mM is there twice, with the same readings.");
  check("a file that was opened again is no repeat, and the page says so", await until(copy), (await answer()).slice(0, 900));
  await page.locator("#measure tr").filter({ hasText: "Dots 4 mM" }).nth(1).locator("input").fill("");
  check("until its amount is taken away", await until(async () => !(await copy())), (await answer()).slice(0, 900));

  await next("");
  await tool("Series");
  await page.locator('[aria-label^="Values of unknown samples"]').fill(`River: ${said(/River: ([\d.]+) ([\d.]+)/).join(" ")}`);
  await look();
  await page.getByText("Take repeats of an unknown sample together").click();
  check("five weeks: the path length is 1 cm, as the guide says", (await byLabel(page, "Path length (cm)").inputValue()) === "1");
  const points = await page.locator("#measure table").evaluateAll((all) => all.flatMap((t) => [...t.rows].map((r) => [...r.cells].map((c) => c.textContent).join("|"))));
  check("five weeks: a point on the line differs by 0 from it", points.includes("6|0.495|0.495|0"), points.join("  "));
  const line = said(/The river has ([\d.]+) \u00b1 ([\d.]+) \u03bcM.*the absorption coefficient, (\d+) \u00b1 (\d+) M/);
  const cells = await paper();
  check("five weeks: and the text for Word has it too", cells.includes("in cells with a path length of 1 cm."), cells.slice(0, 1500));
  await side("Tools");
  check("five weeks: the river and the absorption coefficient are the ones in the guide", line.length === 4 && (await answer()).includes(`River ${line[0]} \u00b1 ${line[1]} \u03bcM`) && (await answer()).includes(`Molar absorption coefficient ${line[2]} \u00b1 ${line[3]} M`), `${line}: ${(await answer()).slice(0, 700)}`);

  await next("Infrared");
  await tool("Peaks");
  const list = {};
  for (const name of ["Ligand", "Dots with ligand"]) {
    await pick("Trace to measure", name);
    list[name] = await answer();
  }
  await picture("infrared");
  const [thiol, acid, salt, other] = said(/S–H \| (\d+) cm.*C=O of an acid \| (\d+) cm.*COO⁻ \| none \| (\d+) and (\d+) cm/).map(String);
  check("five weeks: the ligand has lost its S\u2013H and C=O on the dots", [thiol, acid].every((v) => list.Ligand.includes(v) && !list["Dots with ligand"].includes(v)) && [salt, other].every((v) => list["Dots with ligand"].includes(v)), JSON.stringify(list).slice(0, 900));
  await side("Settings");
  await side("Save");

  const { names, missing } = bold();
  check("five weeks: every name in bold is on the page", !missing.length && names.length > 25, missing.length ? missing.join(" | ") : `${names.length} names`);
}

/** Which colours the traces have: one for each sample in the whole figure, until the user chooses others. */
async function colours() {
  const page = await open();
  const settled = (ms = 150) => page.evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);
  const nm = Array.from({ length: 151 }, (_, i) => 400 + 2 * i);
  const ns = Array.from({ length: 200 }, (_, i) => i * 0.5);
  /** Made-up files of one kind, with the names of samples. */
  const made = {
    absorption: (i) => csvOf({ "Wavelength (nm)": nm, "Absorbance": nm.map((x) => (0.6 * bell(x, 480 + 20 * i, 15)).toFixed(5)) }),
    emission: (i) => csvOf({ "Wavelength (nm)": nm, "Intensity (counts)": nm.map((x) => (9000 * bell(x, 500 + 20 * i, 12)).toFixed(1)) }),
    decay: (i) => csvOf({ "Time (ns)": ns, "Counts": ns.map((t) => Math.round(2 + 5000 * Math.exp(-t / (9 + i)))) }),
    infrared: () => csvOf({ "Wavenumber (cm-1)": nm.map((x) => 5 * x), "Transmittance (%)": nm.map((x) => (98 - 40 * bell(x, 580, 6)).toFixed(3)) }),
  };
  const rows = page.locator("#list > li");
  const give = async (kind, ...names) => {
    const had = await page.evaluate(() => window.held());
    await page.setInputFiles("#file", names.map((name, i) => ({ name: `${name}.csv`, mimeType: "", buffer: Buffer.from(made[kind](i)) })));
    await page.waitForFunction((n) => window.held() === n, had + names.length);
    await settled();
  };
  /** The names in the list, each with its colour. */
  const list = () => rows.evaluateAll((l) => l.map((li) => [li.querySelector(".name").value, li.querySelector("input[type=color]").value]));
  const of = async (name) => (await list()).filter(([n]) => n === name).map(([, c]) => c);

  await give("absorption", "dots", "rods", "plates");
  await give("emission", "plates", "dots", "rods");
  const first = Object.fromEntries((await list()).slice(0, 3));
  // the list is narrow in the window of a laptop
  await page.setViewportSize({ width: 1440, height: 900 });
  const [measures, looks] = await Promise.all(["select", "[data-look]"].map((part) => rows.first().locator(`.more ${part}`).boundingBox()));
  check("the button for the look of a trace is beside its menu", looks.x > measures.x + measures.width && looks.y < measures.y + measures.height, JSON.stringify([measures, looks]));
  await page.setViewportSize(WIDE);
  check("the absorption and the emission of a sample have one colour", new Set(Object.values(first)).size === 3 && (await list()).every(([n, c]) => c === first[n]), JSON.stringify(await list()));
  const inKey = () => page.locator("#figure text").evaluateAll((l) => l.map((t) => t.textContent).filter((s) => /^(dots|rods|plates)$/.test(s)).join());
  check("the key names each sample once", (await inKey()) === "dots,rods,plates", await inKey());
  await page.check("#stack");
  await page.selectOption("#legend", "along");
  await settled();
  check("names on the traces are on each of them", (await inKey()).split(",").length === 6, await inKey());
  await page.uncheck("#stack");
  await page.selectOption("#legend", "auto");
  await page.click("#add-panel");
  await give("decay", "lamp", "rods", "wires", "dots");
  await page.locator('#list select[aria-label="What lamp measures"]').selectOption("irf");
  await settled();
  const [[lamp], [wires]] = [await of("lamp"), await of("wires")];
  check("and so has its decay in another panel", (await of("rods"))[0] === first["rods"] && (await of("dots"))[0] === first["dots"] && !Object.values(first).includes(wires), JSON.stringify(await list()));
  check("a response is grey", /^#(..)(..)(..)$/.exec(lamp).slice(1).map((v) => parseInt(v, 16)).every((v, _, [r]) => Math.abs(v - r) < 40) && !Object.values(first).includes(lamp), lamp);
  await rows.nth(2).locator(".name").fill("plates");
  await page.keyboard.press("Tab");
  await settled();
  check("a new name brings the colour of the others that have it", (await of("plates"))[0] === first["plates"], JSON.stringify(await list()));
  await page.locator('#list input[aria-label="Colour of dots"]').fill("#aa3377");
  await page.getByText("Also for the other traces of this name").locator("visible=true").click();
  await page.locator("#panels .segments button", { hasText: "a" }).last().click();
  await settled();
  check("a colour that was chosen can go to all traces of a name", (await of("dots")).join() === "#aa3377,#aa3377" && (await of("rods")).every((c) => c === first["rods"]), JSON.stringify(await list()));
  await page.setInputFiles("#file", { name: "yields.csv", mimeType: "", buffer: Buffer.from("Sample,Yield (%)\nplates,60\ndots,41\ncubes,20") });
  await page.locator("#tabs button", { hasText: "Bar charts" }).click();
  await page.check("#bars-each");
  await settled();
  const bars = await page.locator("#figure path[fill]").evaluateAll((l) => l.map((b) => b.getAttribute("fill")));
  check("a bar has the colour of its sample", bars.includes(first["plates"]) && bars.includes("#aa3377") && !bars.includes(first["rods"]), bars.join(" "));
  await page.locator("#tabs button").first().click();
  check("the traces of a tab stay scaled as they were after a look at another one", (await page.inputValue("#norm")) === "max");
  await page.selectOption("#norm", "area");
  await page.check("#stack");
  await page.setInputFiles("#file", [1600, 1700].map((at) => ({ name: `${at}.csv`, mimeType: "", buffer: csvOf({ "Wavenumber (cm-1)": nm.map((x) => 4 * x), "Transmittance (%)": nm.map((x) => (98 - 50 * bell(4 * x, at, 30)).toFixed(3)) }) })));
  await page.waitForFunction(() => document.querySelector('#tabs [aria-pressed="true"]').textContent === "Infrared");
  check("and don't pass that on to it", (await page.inputValue("#norm")) === "none" && !(await page.isChecked("#stack")));
  await page.check("#flat");
  await page.locator("#tabs button").first().click();
  check("each has its own choice", (await page.inputValue("#norm")) === "area" && (await page.isChecked("#stack")) && !(await page.isChecked("#flat")));
  await page.selectOption("#norm", "none");
  await page.uncheck("#by-name");
  await settled();
  const own = JSON.stringify(await list());
  check("or each trace has a colour of its own", new Set((await list()).map(([, c]) => c)).size === 5, own);
  // work from version 0.34 doesn't say which eight colours it was made with
  const eight = { "#f45600": "#f47230", "#006146": "#00b894", "#701a62": "#f2a600", "#b75685": "#ee7fac", "#8c0f0a": "#008a17", "#2aa468": "#6a4ce2", "#1b3fc0": "#ec4647" };
  const [d] = await Promise.all([page.waitForEvent("download"), page.click("#work")]);
  const before = JSON.parse(readFileSync(await d.path(), "utf8"));
  delete before.controls["old-colors"];
  await page.setInputFiles("#file", { name: "before.quantaplot", mimeType: "", buffer: Buffer.from(JSON.stringify(before)) });
  await page.waitForSelector("#l-old-colors", { state: "visible" });
  await settled();
  const old = JSON.stringify(await list());
  await page.uncheck("#old-colors");
  await settled();
  check("work from before keeps its colours until they are given up", old !== own && old === own.replace(/#\w{6}/g, (c) => eight[c] ?? c) && JSON.stringify(await list()) === own, old);

  // more samples than colours: a dashed line tells those of one colour apart, where both are drawn
  await page.click("#clear");
  const nine = ["Ag", "Au", "Cu", "Pd", "Pt", "Rh", "Ru", "Ir", "Os"];
  await give("absorption", ...nine);
  const dashed = () => page.locator("#figure path[stroke-dasharray], #figure line[stroke-dasharray]").count();
  const all = await dashed();
  await rows.nth(0).locator("input[type=checkbox]").uncheck();
  await settled();
  check("a line is dashed where its colour is there twice, and not otherwise", all > 0 && (await dashed()) === 0, `${all}, then ${await dashed()}`);
  await rows.nth(0).locator("input[type=checkbox]").check();
  await page.locator('#list input[aria-label="Colour of Os"]').fill("#117733");
  await settled();
  check("a colour that was chosen by hand needs no dashes", (await dashed()) === 0, String(await dashed()));

  // a look goes to the same samples of another figure, in whatever order they are opened there
  await page.click("#clear");
  await give("absorption", "dots", "tea");
  await page.locator('#list input[aria-label="Colour of tea"]').fill("#117733");
  await page.click("#add-panel");
  await give("decay", "dye");
  const dye = await of("dye");
  await page.locator("#panels .segments button", { hasText: "a" }).last().click();
  await page.click("#looks > summary");
  await page.fill("#looks input[type=text]", "Group");
  await page.keyboard.press("Enter");
  const there = { ...Object.fromEntries(await list()), dye: dye[0] };
  await page.click("#clear");
  await give("absorption", "dye", "salt", "tea");
  await give("emission", "dots", "salt");
  await page.click('#looks button[aria-label="Use the style Group"]');
  await settled();
  const here = await list();
  check("a look gives each sample the colour that it had there, in any panel", here.every(([n, c]) => n === "salt" || c === there[n]) && there.tea === "#117733", JSON.stringify([there, here]));
  check("and one that it doesn't know a colour that none of them has", new Set(await of("salt")).size === 1 && !Object.values(there).includes((await of("salt"))[0]), JSON.stringify(here));
  await page.click('#looks button[aria-label="Remove the style Group"]');

  await page.click("#clear");
  await give("absorption", "0 mM KI", "5 mM KI", "10 mM KI", "20 mM KI");
  const series = JSON.stringify(await list());
  const says = async () => ((await page.isVisible("#note")) ? page.innerText("#note") : "");
  check("a series is coloured by the amounts in its names, and the page says so", (await of("0 mM KI"))[0] === "#1d4fae" && (await of("20 mM KI"))[0] === "#a8201a" && /blue to red by the concentrations/.test(await says()), `${series} ${await says()}`);
  await rows.nth(1).locator("input[type=checkbox]").uncheck();
  await settled();
  check("which stays so when one of them is hidden", JSON.stringify(await list()) === series, JSON.stringify(await list()));
  await page.selectOption("#colors", "distinct");
  await settled();
  check("until other colours are chosen", (await of("0 mM KI"))[0] === "#257de0" && !(await says()), `${JSON.stringify(await list())} ${await says()}`);

  // Windows hands files over by the letters of their names
  await page.click("#clear");
  await give("absorption", "10 min", "1 h", "2 h", "30 min");
  const names = async () => (await list()).map(([n]) => n).join();
  check("files of a series that are opened together come in its order", (await names()) === "10 min,30 min,1 h,2 h" && !(await page.isVisible("#sort")), await names());
  await give("absorption", "20 min");
  const late = await names();
  await page.click("#sort");
  await settled();
  check("one that comes later is put in its place with one press", late.endsWith("20 min") && (await names()) === "10 min,20 min,30 min,1 h,2 h" && !(await page.isVisible("#sort")), `${late}, then ${await names()}`);
  const ticks = () => page.locator("#list input[type=checkbox]:checked").count();
  await page.click("#untick");
  await settled();
  const off = `${await ticks()} ${await page.innerText("#untick")}`;
  await page.click("#untick");
  await settled();
  check("all traces are unticked and ticked with one press", off === "0 Tick all" && (await ticks()) === 5 && (await page.innerText("#untick")) === "Untick all", `${off}, then ${await ticks()}`);
  await give("emission", "1 h");
  await page.locator("#prepare > summary").click();
  await settled();
  const menu = await page.locator("#prepare select").first().locator("option").allInnerTexts();
  check("a menu tells the absorption of a sample from its emission", menu.includes("1 h, absorption") && menu.includes("1 h, emission") && menu.includes("2 h"), menu.join("|"));

  // close bands and noise run together in a line of the usual width
  await page.click("#clear");
  await give("infrared", "film");
  await page.selectOption("#size", "8.3");
  await settled();
  const wide = () => page.locator('#figure path[stroke="#257de0"]').first().getAttribute("stroke-width");
  check("an infrared spectrum has a thinner line, and the page says so", (await wide()) === "0.6" && /0\.6 pt/.test(await page.innerText("#thin")), await wide());
  await page.fill("#line", "1.5");
  await page.press("#line", "Enter");
  await settled();
  check("unless a width is typed", (await wide()) === "1.5" && !(await page.isVisible("#thin")), await wide());
  await page.fill("#line", "1");
  await settled();

  // a second panel needs two columns
  await page.click("#add-panel");
  const wider = await page.inputValue("#size");
  await page.selectOption("#letters", "A");
  await settled();
  const bar = await page.locator("#panels .segments button").allInnerTexts();
  check("the buttons for the panels have the letters of the figure", bar.join() === "Whole figure,A,B", bar.join());
  await page.locator("#panels .segments button").first().click();
  await page.click('#panel-list [aria-label="Remove panel B"]');
  await settled();
  check("a figure gets its old width back when its second panel goes", wider === "17.1" && (await page.inputValue("#size")) === "8.3", `${wider}, then ${await page.inputValue("#size")}`);

  // files that can be told apart, and a reference dye that stays off the figure
  await page.click("#clear");
  await give("absorption", "dots");
  await give("emission", "dots");
  await page.locator("#list .name").first().fill("CdSe/ZnS 1");
  await page.keyboard.press("Tab");
  await settled();
  const called = async (button) => (await Promise.all([page.waitForEvent("download"), page.click(button)]))[0].suggestedFilename();
  const files = [await called("#svg"), await called("#work")];
  check("files are called after what is in them", files.join("|") === "Spectra CdSe-ZnS 1.svg|Work CdSe-ZnS 1.quantaplot", files.join("|"));
  await page.click('#tools button:has-text("Quantum yield")');
  await settled();
  const plain = await page.locator("#figure").innerHTML();
  await page.setInputFiles("#reference-files", ["absorption", "emission"].map((kind) => ({ name: `dye ${kind}.csv`, mimeType: "", buffer: Buffer.from(made[kind](1)) })));
  await page.waitForFunction(() => window.held() === 4);
  await settled();
  const dyes = await page.locator('[aria-label="Emission of reference"] option').allInnerTexts();
  check("the files of a reference dye can be chosen and stay off the figure", dyes.includes("dye emission") && (await page.locator("#figure").innerHTML()) === plain && (await page.locator("#list input[type=checkbox]:checked").count()) === 2, dyes.join("|"));
}

/** The page where there is no internet, for those who asked to keep it. */
async function offline() {
  const context = await browser.newContext(WINDOW);
  const page = await open(context);
  await page.goto(`http://localhost:${port}/`);
  const said = () => page.innerText("#offline");
  const size = readdirSync("dist", { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).reduce((n, f) => n + statSync(join(f.parentPath, f.name)).size, 0) / 1e6;
  check("the page says how large it is before somebody keeps it", Math.abs(parseFloat(/\((\d+) MB\)/.exec(await said())?.[1]) - size) < 1.5, `${await said()} It has ${size.toFixed(1)} MB`);
  const nothing = await page.evaluate(async () => [(await navigator.serviceWorker.getRegistrations()).length, (await caches.keys()).length].join());
  check("and keeps nothing until then", nothing === "0,0", nothing);
  await page.click('#offline button:has-text("Keep Quantaplot")');
  check("it is kept with one press", await until(async () => /is kept on this computer/.test(await said())), await said());
  await context.setOffline(true);
  await page.reload();
  check("without the internet the page opens", await until(async () => !(await page.locator("#not-started").count())));
  // the reader for this file is large, and wasn't needed before
  await page.setInputFiles("#file", { name: "film.jdx", mimeType: "", buffer: Buffer.from("##TITLE=film\n##JCAMP-DX=4.24\n##DATA TYPE=INFRARED SPECTRUM\n##XUNITS=1/CM\n##YUNITS=ABSORBANCE\n##FIRSTX=400\n##LASTX=404\n##NPOINTS=5\n##XFACTOR=1\n##YFACTOR=1\n##XYDATA=(X++(Y..Y))\n400 1 2 3 2 1\n##END=\n") });
  check("and reads the files of instruments", await until(async () => (await page.evaluate(() => window.held())) === 1), await page.locator("#problems").innerText());
  await context.setOffline(false);
  await page.click("#clear");
  await page.click('#offline button:has-text("Remove it")');
  check("and it can be removed again", await until(async () => /Keep Quantaplot/.test(await said()) && (await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length + (await caches.keys()).length)) === 0), await said());
}

try {
  const lanes = { offline, layout, laptop, fingers, keys, typing, plotting, axes, writing, kept, equations, infrared, saving, settings, mistakes, preparing, panels, microscopy, xrays, diffraction, series, runs, maps, styling, marking, areas, bars, printing, nmr, nmr2d, dosy, loops, volts, batteries, impedance, reading, many, heat, scatter, gas, heights, drafts, correcting, electrons, formulas, yields, student, weeks, colours };
  const some = process.env.LANES?.split(",") ?? Object.keys(lanes);
  // as many side by side as there are processors, because a page that has to wait for one looks as if it hangs, and as have a GB of memory each.
  // Whoever starts several of these checks at a time says with AT_ONCE how many each of them may have
  const atOnce = Number(process.env.AT_ONCE) || Math.max(2, Math.min(availableParallelism(), Math.floor(freemem() / 2 ** 30)));
  const all = [];
  await sideBySide(lanes, some, atOnce, ({ name, pages, errors }, stopped, ms) => {
    if (stopped) check(`the lane ${name} comes to its end`, false, `${stopped.message.split("\n")[0]} (${/smoke\.mjs:\d+/.exec(stopped.stack) ?? "no line"})`);
    else console.log(`     ${name} took ${Math.round(ms / 1000)} s`);
    all.push(...errors.map((e) => `${name}: ${e}`));
    // the memory of its pages is needed by the others
    for (const p of pages) p.context().close().catch(() => {});
  });
  check("nothing is loaded from other sites", outside.length === 0, outside.join(" "));
  check("no errors in the console", all.length === 0, all.join(" | "));
} finally {
  // a browser that doesn't close would keep this waiting for ever, and leaving ends it too
  await Promise.race([browser.close().then(() => server.close()), new Promise((r) => setTimeout(r, 10_000))]);
}
writeFileSync(join(pictures, "result.txt"), failed ? "failed" : "passed");
process.exit(failed ? 1 : 0);
