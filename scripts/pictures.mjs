// Makes the pictures in docs/ from the built page: node scripts/pictures.mjs [name ...]
// Without a name it makes them all, in a few minutes. Do so before a release, look at each one that changed, and at the text beside it.
// A picture that looks the same as before stays as it is, to the last byte.
// Needs `npm run build` first and an installed Chrome (or set CHROME to a Chromium-based browser).
// The page has the letters of the computer, so make them all on the same system. Until now that is Windows.
// TO=folder puts them somewhere else, and another PORT lets two runs go side by side.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism, freemem } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { preview } from "vite";
import { lane, sideBySide } from "./lanes.ts";
import { alike, shrink } from "./shrink.ts";
import { areas, batches, crystals, fading, film, growing, homeMade, ligands, plain, project, reaction, shining, standards, warming } from "../tests/make-pictures.ts";
import { practiceFiles } from "../tests/make-practice.ts";

const { CHROME, PORT = 4189, TO = "docs", LIMIT = 45_000 } = process.env;
let browser;

/** A window of this size, with so many pixels of the picture for each of its own. */
async function blank(width, height, deviceScaleFactor = 1) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor, reducedMotion: "reduce" });
  // the word about unsaved work, which is only for the first time
  await context.addInitScript(() => localStorage.setItem("quantaplot-told-drafts", "1"));
  const page = await context.newPage();
  lane().pages.push(page);
  page.setDefaultTimeout(Number(LIMIT));
  page.on("pageerror", (e) => lane().errors.push(String(e)));
  await page.clock.setFixedTime("2026-01-01T12:00:00");
  return page;
}
/** The page of the program in it. */
async function open(width = 1440, height = 900, density = 1) {
  const page = await blank(width, height, density);
  await page.goto(`http://localhost:${PORT}/`);
  return page;
}
/** Pictures on a sheet of this size. */
async function sheet(width, height, style, pngs) {
  const page = await blank(width, height);
  await page.setContent(`<body style="margin: 0; overflow: hidden; display: flex; ${style}">${pngs.map((png) => `<img src="data:image/png;base64,${png.toString("base64")}">`).join("")}</body>`);
  return page.screenshot();
}
const beside = (width, height, ...pngs) => sheet(width, height, "align-items: start", pngs);
/** Parts of the page under one another, on the ground that they have there. */
const under = (width, height, ...pngs) => sheet(width, height, "flex-direction: column; align-items: center; gap: 12px; background: #e9ebee", pngs);

/** Put examples of the start page on it, one after the other. "all" are many kinds together. */
async function example(page, ...kinds) {
  for (const kind of kinds) {
    await page.evaluate((kind) => {
      // the page hides the buttons once it has data
      document.querySelector("#empty").hidden = false;
      document.querySelector(kind === "all" ? "#example" : `#examples [data-of=${kind}]`).click();
    }, kind);
    await page.waitForFunction(() => document.querySelector("#empty").hidden && !document.querySelector("#examples").hasAttribute("aria-busy"));
  }
}

/** Press something that a selector finds, or the nth of several, without a mouse that would then rest on it. */
const press = (page, selector, n = 0) => page.locator(selector).nth(n).evaluate((e) => e.click());
/** Choose one of the buttons in a row that go by a key. A second press would take it back. */
async function turn(page, row, key) {
  await page.locator(`${row} [data-key="${key}"]`).evaluate((b) => b.ariaPressed === "true" || b.click());
  await page.waitForSelector(`${row} [data-key="${key}"][aria-pressed=true]`, { state: "attached" });
}
const tool = (page, key) => turn(page, ":is(#tools, #more-tools, #analyse)", key);
const tab = (page, key) => turn(page, "#tabs", key);

/** Give controls a value, by their selectors, also where they aren't in view. Several values go to the first, the second and so on that a selector finds. */
const set = (page, values) => page.evaluate((values) => {
  for (const [selector, value, i] of Object.entries(values).flatMap(([selector, list]) => [list].flat().map((value, i) => [selector, value, i]))) {
    const e = document.querySelectorAll(selector)[i];
    if (!e) throw new Error(`There is no ${selector}${i ? `, number ${i + 1}` : ""}`);
    if (e.type === "checkbox") e.checked = value;
    else e.value = value;
    if (e.matches("select") && e.value !== String(value)) throw new Error(`${selector} has no ${value}`);
    for (const type of ["input", "change"]) e.dispatchEvent(new Event(type, { bubbles: true }));
  }
}, values);
/** Choose in the form of a tool, by a key that only one of its menus has. */
const choose = (page, ...keys) => keys.reduce((before, key) => before.then(() => set(page, { [`:is(#measure, #analyse) select:has(option[value="${key}"])`]: key })), Promise.resolve());

/** Choose in the form of a tool what has these words, which a file or this script gave it: in the first menu that has it, or in the nth. */
const pick = (page, words, n = 0) => page.evaluate(([words, n]) => {
  const option = [...document.querySelectorAll("#measure select")].flatMap((s) => [...s.options].find((o) => o.text.includes(words)) ?? [])[n];
  if (!option) throw new Error(`There is no ${words} to choose`);
  const menu = option.closest("select");
  menu.value = option.value;
  menu.dispatchEvent(new Event("change", { bubbles: true }));
}, [words, n]);

/** Plot these traces of the list and no others, counted from 0. */
const only = (page, ...wanted) => page.evaluate((wanted) => {
  const boxes = () => document.querySelectorAll("#list li > input[type=checkbox]");
  for (let i = 0; i < boxes().length; i++) if (boxes()[i].checked !== wanted.includes(i)) boxes()[i].click();
}, wanted);
/** Change the names of all traces under the open tab. Without a pattern, "(simulated)" goes, where the text beside the picture says it. */
const rename = (page, pattern = / \(simulated\)/, to = "") => page.evaluate(([pattern, to]) => {
  const boxes = () => document.querySelectorAll("#list .name");
  for (let i = 0; i < boxes().length; i++) {
    const box = boxes()[i];
    box.value = box.value.replace(new RegExp(pattern), to);
    for (const type of ["input", "change"]) box.dispatchEvent(new Event(type, { bubbles: true }));
  }
}, [pattern.source, to]);

/** Open files that are made here, given by their names. */
async function give(page, files) {
  await page.evaluate(() => document.querySelectorAll("#list > li, #pictures > li").forEach((row) => (row.dataset.before = "")));
  await page.setInputFiles("#file", Object.entries(files).map(([name, data]) => ({ name, mimeType: "", buffer: Buffer.from(data) })));
  // the lists are written again with what is new, and the page has a line that ends in "\u2026" for as long as it reads
  await page.waitForFunction(() => document.querySelector("#list > li, #pictures > li") && !document.querySelector("[data-before]") && !/\u2026$/.test(document.querySelector("#problems").innerText.trim()));
}

/** A new panel, on which there is nothing yet. */
const panel = (page) => press(page, "#add-panel");
/** Go to a panel, counted from 1, or with 0 to the whole figure. */
const go = (page, n) => press(page, "#panels .segments button", n);

/** Give a box in a table of a tool a value. The row is the one whose words begin with these. */
const cell = (page, begins, box, value) => page.evaluate(([begins, box, value]) => {
  const words = (row) => [...row.cells].map((c) => c.textContent.trim()).filter(Boolean).join(" ");
  const e = [...document.querySelectorAll(":is(#measure, #analyse) tr")].find((row) => words(row).startsWith(begins))?.querySelector(box);
  if (!e) throw new Error(`There is no ${box} in a row that begins with ${begins}`);
  if (e.type === "checkbox") e.checked = value;
  else e.value = value;
  for (const type of ["input", "change"]) e.dispatchEvent(new Event(type, { bubbles: true }));
}, [begins, box, value]);

/** Put a molecule on the figure, with this name under it. */
async function structure(page, smiles, name = "") {
  await press(page, "#add-structure");
  await page.waitForSelector("#draw .sketcher");
  await page.fill("#draw textarea", smiles);
  await page.press("#draw textarea", "Enter");
  await page.waitForSelector("#draw button[type=submit]:enabled");
  await page.fill("#draw .end input", name);
  await press(page, "#draw button[type=submit]");
  await page.waitForSelector(".mol");
}
/** Paste cells into the empty table for bars as Excel copies them: rows as lines, and tabs between their cells. */
const paste = (page, text) => page.evaluate((text) => {
  const clipboardData = new DataTransfer();
  clipboardData.setData("text/plain", text);
  document.querySelector('[data-at="-1 -1"]').dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
}, text);
/** Scroll the column that something is in, until it stands this far from the top of the window. */
const lift = (page, selector, y) => page.locator(selector).first().evaluate((e, y) => {
  let column = e.parentElement;
  while (column.parentElement && !(column.scrollHeight > column.clientHeight && /auto|scroll/.test(getComputedStyle(column).overflowY))) column = column.parentElement;
  column.scrollTop += e.getBoundingClientRect().top - y;
}, y);

/** Drag from one place on the plot to another, or a handle to a place. Places are shares of the plot, from its left and from its top. */
async function drag(page, from, to) {
  await page.evaluate(() => scrollTo(0, 0));
  await settled(page);
  const plot = await page.evaluate(() => {
    const svg = document.querySelector("#figure svg");
    const box = svg.getBoundingClientRect();
    const k = box.width / svg.viewBox.baseVal.width;
    // an axis with a break has two parts
    const parts = [...svg.querySelector("clipPath").children].map((r) => ["x", "y", "width", "height"].map((name) => k * r[name].baseVal.value));
    const [first, last] = [parts[0], parts.at(-1)];
    return { x: box.x + first[0], y: box.y + first[1], width: last[0] + last[2] - first[0], height: first[3] };
  });
  const on = ([x, y]) => [plot.x + x * plot.width, plot.y + y * plot.height];
  const middle = ({ x, y, width, height }) => [x + width / 2, y + height / 2];
  await page.mouse.move(...(Array.isArray(from) ? on(from) : middle(await from.boundingBox())));
  await page.mouse.down();
  await page.mouse.move(...on(to), { steps: 4 });
  await page.mouse.up();
  await page.mouse.move(2, 2);
  await settled(page);
}
/** How many handles a note has: first those of its two ends, or of two opposite corners. */
const HANDLES = { text: 1, upright: 1, level: 1, arrow: 3, part: 3, box: 5, ring: 5 };
/** Add a note with these words, and drag its ends to these places. */
async function note(page, kind, words, ...places) {
  await press(page, `#note-kinds [data-kind=${kind}]`);
  await page.locator("#note-list li:last-child .name").evaluate((e, words) => {
    e.value = words;
    e.dispatchEvent(new Event("input", { bubbles: true }));
  }, words);
  await settled(page);
  // those of the newest note come last
  const handles = page.locator("#paper > .grip:not(.inset)");
  const first = (await handles.count()) - HANDLES[kind];
  for (const [k, place] of places.entries()) await drag(page, handles.nth(first + k), place);
}

/** Wait until the page has drawn everything. */
const settled = (page) => page.evaluate(async () => {
  await document.fonts.ready;
  for (let k = 0; k < 4; k++) await new Promise((r) => requestAnimationFrame(r));
});
/** The window as it is, or a part of it, with nothing chosen by the keys. */
async function still(page, clip) {
  await page.evaluate(() => document.activeElement?.blur());
  await settled(page);
  return page.screenshot({ animations: "disabled", caret: "hide", clip });
}
/** The window, once the last step can be undone. */
async function view(page) {
  await page.waitForSelector("#undo:not([disabled])", { state: "attached" });
  return still(page);
}
/** The place of something on the page, or one of this size that begins there. */
async function place(page, selector, size) {
  await page.evaluate(() => scrollTo(0, 0));
  await settled(page);
  return { ...(await page.locator(selector).first().boundingBox()), ...size };
}
/** The top of a card of the page, so high, without the lines that its lower edge would cut through, and without the bar at the foot of a narrow window. */
async function top(page, selector, height) {
  await page.evaluate(() => (document.querySelector("#jump").style.display = "none"));
  const box = await place(page, selector, { height });
  await page.locator(selector).first().evaluate((card, edge) => {
    for (const e of card.querySelectorAll("*")) {
      const { top, bottom } = e.getBoundingClientRect();
      const written = e.matches("input, select, button") || [...e.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.data.trim());
      if (written && top < edge && bottom > edge - 4) (e.closest("tr, label, .results > *") ?? e).style.visibility = "hidden";
    }
  }, box.y + height);
  return still(page, box);
}
/** The figure and under it the card of the tools, as much of it as this height has room for. The card can have a window of its own width. */
async function withTools(page, width, height, density, own) {
  const paper = await place(page, "#paper");
  const figure = await still(page, paper);
  if (own) await page.setViewportSize({ width: own, height: 2600 });
  return under(width, height, figure, await top(page, "#measure", Math.floor((height - 12) / density - paper.height)));
}
/** The whole figure as the page saves it, so many cm and 1500 pixels wide. */
async function saved(page, cm = 17.1, pixels = 1500) {
  const several = await page.locator("#panels .segments button").count();
  if (several) await press(page, "#panels .segments button");
  await set(page, { "#size": String(cm) });
  await settled(page);
  await page.evaluate((dpi) => document.querySelector("#dpi").add(new Option(dpi, dpi)), String((2.54 * pixels) / cm));
  await set(page, { "#dpi": String((2.54 * pixels) / cm) });
  const [file] = await Promise.all([page.waitForEvent("download"), press(page, "#png")]);
  return readFileSync(await file.path());
}

/** The HTML that a button copies for Word. */
async function copied(page, button) {
  await page.evaluate(() => {
    delete window.copied;
    DataTransfer.prototype.setData = (type, data) => type === "text/html" && (window.copied = data);
  });
  await press(page, button);
  return (await page.waitForFunction(() => window.copied)).jsonValue();
}
/** An equation of Word as MathML, which Chrome draws too. This runs in the page. */
function mathOf(e) {
  const parts = [...e.children].filter((q) => !q.localName.endsWith("Pr")).map(mathOf);
  const all = parts.join("");
  const value = (name) => e.firstElementChild.getElementsByTagName(name)[0]?.getAttribute("m:val");
  if (e.localName === "r") return `<mtext${e.querySelector("i") ? ' style="font-style: italic"' : ""}>${e.textContent}</mtext>`;
  if (e.localName === "sSub") return `<msub>${all}</msub>`;
  if (e.localName === "sSup") return `<msup>${all}</msup>`;
  if (e.localName === "sPre") return `<mmultiscripts>${parts[2]}<mprescripts/>${parts[0]}${parts[1]}</mmultiscripts>`;
  if (e.localName === "limLow") return `<munder>${all}</munder>`;
  if (e.localName !== "groupChr") return `<mrow>${all}</mrow>`;
  // an arrow with text over or under it
  const way = value("m:pos") === "top" ? "munder" : "mover";
  return `<${way}><mo stretchy="true">${value("m:chr")}</mo>${all}</${way}>`;
}
/** What was copied for Word, on a page in the letters that Word begins with. Word itself isn't needed. */
async function word(width, height, density, ...copies) {
  const page = await blank(Math.round(width / density), Math.ceil(height / density), density);
  await page.setContent(`<style>
    body { margin: 0; padding: 22pt 22pt 0; font: 11pt/1.2 Calibri, Carlito, sans-serif; }
    p { margin: 0 0 8pt; }
    td p { margin: 3pt 0; }
    h2 { margin: 12pt 0 4pt; font-size: 13pt; }
    a { color: inherit; text-decoration: none; }
    math { font-family: "Cambria Math", math; }
    mtext { font-family: Calibri, Carlito, sans-serif; }
  </style><main></main>`);
  await page.evaluate(([html, mathOf]) => {
    const read = new Function(`${mathOf}; return mathOf;`)();
    const xml = (text) => new DOMParser().parseFromString(`<m:x xmlns:m="m">${text.replaceAll("&nbsp;", "\u00a0")}</m:x>`, "text/xml").documentElement;
    let last = 0;
    document.querySelector("main").innerHTML = html
      .replace(/<!--\[if gte msEquation 12\]>(.*?)<!\[endif\]-->.*?<!\[endif\]>/gs, (_, own) => `<math>${read(xml(own))}</math>`)
      // Word counts the equations by itself
      .replace(/(SEQ Equation.*?<!\[endif\]-->)\d+/gs, (_, before) => `${before}${++last}`);
  }, [copies.join(""), String(mathOf)]);
  return beside(width, height, await still(page));
}

/** The first of several files. */
const first = (files) => Object.fromEntries(Object.entries(files).slice(0, 1));

const EQUATIONS = [
  "{Salicylic acid} + (CH3CO)2O ->[H+][80 \u00b0C, 1 h] {Aspirin} + CH3CO2H",
  "CdO + 2 C17H33CO2H ->[octadecene][250 \u00b0C, Ar] Cd(C17H33CO2)2 + H2O",
  "[Ru(bpy)3]^2+ + h\u03bd -> [Ru(bpy)3]^2+*\n[Ru(bpy)3]^2+* + O2 -> [Ru(bpy)3]^2+ + ^1O2",
  "O2 + 4 H+ + 4 e- <=> 2 H2O; E\u00b0 = 1.23 V",
];
/** Type a scheme and three equations, each with a number for Word. */
async function equations(page) {
  await press(page, "#to-chemistry");
  for (const [k, text] of EQUATIONS.entries()) {
    if (k) await press(page, "#page-chemistry .traces .primary");
    await page.fill("#equation", text);
    await set(page, { "#page-chemistry .settings input[type=checkbox]": true });
    if (k) continue;
    await page.waitForFunction(() => document.querySelectorAll("#page-chemistry .part input").length === 2);
    for (const [i, under] of ["1", "2, 85%"].entries()) await page.locator("#page-chemistry .part input").nth(i).fill(under);
  }
}

/** Made-up absorption spectra of an indicator with a pKa of 7.1, at seven values of pH. */
function indicator() {
  const band = (nm, at, width) => Math.exp(-4 * Math.LN2 * (((1239.84 / nm - 1239.84 / at) / width) ** 2));
  const acid = (nm) => 0.52 * band(nm, 433, 0.52) + 0.5 * band(nm, 300, 0.75);
  const base = (nm) => 0.93 * band(nm, 616, 0.27) + 0.25 * band(nm, 574, 0.28) + 0.24 * band(nm, 397, 0.5) + 0.45 * band(nm, 300, 0.6);
  const all = [5.8, 6.4, 6.8, 7.1, 7.4, 7.8, 8.6];
  const rows = Array.from({ length: 176 }, (_, i) => 370 + 2 * i).map((nm) => [nm, ...all.map((pH) => 1 / (1 + 10 ** (7.1 - pH))).map((part) => ((1 - part) * acid(nm) + part * base(nm)).toFixed(5))].join());
  return [["Wavelength (nm)", ...all.map((pH) => `pH ${pH}`)].join(), ...rows].join("\n");
}

const pictures = {
  async screenshot() {
    const page = await open();
    await give(page, { "indicator.csv": indicator() });
    await set(page, { "#list li select": Array(7).fill("absorption") });
    await tool(page, "peaks");
    await pick(page, "pH 8.6");
    await press(page, "#answer tbody input[type=checkbox]", 1);
    return view(page);
  },

  async panels() {
    const page = await open();
    await example(page, "spectra");
    await tool(page, "peaks");
    await pick(page, "Emission");
    await press(page, "#answer tbody input[type=checkbox]");
    await structure(page, "C([C@@H](C(=O)O)N)S", "L-Cysteine");
    await panel(page);
    await example(page, "decay");
    await tool(page, "life");
    await panel(page);
    await example(page, "infrared");
    await set(page, { "#stack": true });
    await panel(page);
    await example(page, "cd");
    await tool(page, "bands");
    await press(page, "#answer input[name=bands]", 3);
    await go(page, 0);
    return view(page);
  },

  async bands() {
    const page = await open();
    await example(page, "cd");
    await tool(page, "bands");
    await press(page, "#answer input[name=bands]", 3);
    return view(page);
  },

  async infrared() {
    const page = await open();
    await example(page, "infrared");
    await set(page, { "#as": "absorbance", "#flat": true, "#stack": true });
    await tool(page, "peaks");
    await press(page, "#answer [data-band=all]");
    return view(page);
  },

  async lifetime() {
    const page = await open();
    await example(page, "decay");
    await tool(page, "life");
    return view(page);
  },

  async dots() {
    const page = await open();
    await give(page, growing());
    await tool(page, "dots");
    return view(page);
  },

  async micrographs() {
    const page = await open();
    await example(page, "pictures");
    await tool(page, "particles");
    await press(page, "#find");
    await page.waitForSelector("#analyse .results");
    return view(page);
  },

  async lattice() {
    const page = await open();
    await example(page, "pictures");
    await press(page, "#pictures li:nth-child(2) button");
    await tool(page, "lattice");
    await press(page, "#analyse input[type=checkbox]", 1);
    await press(page, "#analyse input[name=fits]");
    return view(page);
  },

  async series() {
    const page = await open();
    // the tools are there once there is a spectrum, and offer their own examples
    await give(page, first(growing()));
    await tool(page, "transfer");
    await press(page, "#example-transfer");
    await rename(page, /^(\w+) dots.*/, "$1 emission");
    await rename(page, /^(\w+) dye.*/, "$1 absorption");
    await panel(page);
    await give(page, { "Dye.csv": standards() });
    await tool(page, "series");
    await panel(page);
    await tab(page, "photon");
    await only(page);
    await tool(page, "series");
    await press(page, "#example-series");
    await choose(page, "quench");
    await panel(page);
    await give(page, { "Reaction.csv": reaction() });
    await tool(page, "series");
    return saved(page);
  },

  async maps() {
    const page = await open();
    await example(page, "scan");
    await tool(page, "map");
    // the three spectra for the third panel
    await set(page, { "#measure fieldset input": "370" });
    await press(page, "#slice-emission");
    for (const nm of ["440", "587"]) {
      await set(page, { "#slice-emission + * input": nm });
      await press(page, "#slice-excitation");
    }
    await panel(page);
    await tool(page, "map");
    await choose(page, "surface");
    await panel(page);
    await rename(page, /^(\w+ at \d+ nm), .*/, "$1");
    await only(page, 1, 2, 3);
    await set(page, { "#norm": "max" });
    await panel(page);
    await give(page, warming(Array.from({ length: 12 }, (_, i) => 80 + 20 * i)));
    await set(page, { "#x0": "540", "#x1": "760" });
    await tool(page, "map");
    await choose(page, "lines");
    return saved(page);
  },

  async styling() {
    const page = await open();
    await example(page, "spectra");
    await rename(page);
    await press(page, "#two-axes");
    await set(page, { "#x0": "400", "#x1": "750", "#above": "eV" });
    await press(page, "#list [data-look]", 1);
    await press(page, "#list .look input[type=checkbox]", 1);
    await note(page, "upright", "\u03bb_{ex} = 450 nm");
    await set(page, { "#note-list li:last-child [data-place]": "450", "#note-list li:last-child .check input": true });
    await note(page, "arrow", "band edge", [0.36, 0.35], [0.46, 0.62]);
    await panel(page);
    await example(page, "infrared");
    await rename(page);
    await set(page, { "#g0": "2700", "#g1": "1850", "#y0": "10" });
    for (const [words, place] of [["C\u2013H", [0.38, 0.9]], ["C=O", [0.54, 0.87]], ["COO^{\u2212}", [0.62, 0.77]]]) await note(page, "text", words, place);
    await panel(page);
    await give(page, warming([80, 160, 240, 300]));
    await set(page, { "#x0": "550", "#x1": "760" });
    await press(page, "#add-inset");
    await give(page, { "Areas.csv": areas() });
    await panel(page);
    await give(page, { "Film.csv": film() });
    await press(page, "#add-inset");
    await tool(page, "gap");
    await set(page, { "#measure input[type=number]": ["2.35", "2.65"] });
    return saved(page);
  },

  async bars() {
    const page = await open();
    await press(page, "#to-bars");
    await paste(page, "Solvent\tAs made\tWith a shell\nHexane\t31; 35; 30\t78; 82; 80\nToluene\t28; 33; 29\t81; 76; 79\nChloroform\t12; 17; 15\t66; 70; 63\nWater\t3; 5; 2\t41; 48; 45");
    await set(page, { "#ylabel": "Quantum yield (%)" });
    await panel(page);
    await press(page, "#add-bars");
    await paste(page, "Shell growth\tCd\tZn\tSe\tS\nCore\t51\t\t49\t\n5 min\t33\t19\t30\t18\n20 min\t18\t33\t15\t34\n60 min\t9\t42\t8\t41");
    await set(page, { "#ylabel": "Share (%)", "#bars-as": "stack", "#bars-values": true, "#legend": "out" });
    await panel(page);
    await give(page, { "Dots.dm3": crystals() });
    const [x, y] = plain;
    await note(page, "ring", "no rows", [x - 0.045, y - 0.058], [x + 0.045, y + 0.058]);
    await panel(page);
    await press(page, "#pictures li button");
    for (let i = 0; i < 3; i++) await press(page, "#styling .segments button", 1);
    await note(page, "arrow", "rows of atoms", [0.58, 0.18], [0.46, 0.4]);
    return saved(page);
  },

  async afm() {
    const page = await open();
    await example(page, "afm");
    await tool(page, "level");
    await choose(page, "level");
    await tool(page, "profile");
    await drag(page, [0.387, 0.155], [0.37, 0.03]);
    await press(page, "#beside");
    await panel(page);
    await press(page, "#pictures li:nth-child(2) button");
    await tool(page, "particles");
    await press(page, "#find");
    await page.waitForSelector("#analyse .results");
    await press(page, "#beside");
    return saved(page);
  },

  async nmr() {
    const page = await open();
    await example(page, "nmr");
    await tab(page, "nmr 1H");
    await set(page, { "#x0": "8.5", "#x1": "-0.5" });
    await tool(page, "signals");
    for (const [ppm, name] of [["7.86", "ArH"], ["6.63", "ArH"], ["4.31", "OCH_{2}"], ["4.04", "NH_{2}"], ["1.36", "CH_{3}"]]) await cell(page, ppm, "[data-key^=note]", name);
    await structure(page, "CCOC(=O)c1ccc(N)cc1");
    await panel(page);
    await tab(page, "nmr 13C");
    await only(page, 0);
    await tool(page, "signals");
    await panel(page);
    await give(page, { "Ligands.csv": ligands() });
    await set(page, { "#norm": "max", "#stack": true, "#legend": "along", "#x0": "6", "#x1": "0.3" });
    await go(page, 0);
    await press(page, "#panel-list li input[type=checkbox]");
    return saved(page);
  },

  async nmr2d() {
    const page = await open();
    await example(page, "nmr", "nmr2d");
    await tab(page, "2d 1H 13C");
    await only(page, 0, 1);
    await tool(page, "cross");
    for (const [place, name] of [["1.36 14.4", "CH_{3}"], ["4.31 60.3", "OCH_{2}"]]) await cell(page, place, "[data-key^=name]", name);
    await panel(page);
    await tab(page, "2d 1H 1H");
    await only(page, 0);
    await panel(page);
    await tab(page, "dosy 1H");
    await only(page, 0);
    await tool(page, "diffusion");
    for (const [k, name] of ["CHCl_{3}", "Ester", "PEG"].entries()) await set(page, { [`#answer [data-key="kind ${k}"]`]: name });
    await panel(page);
    await tab(page, "dosy 1H");
    await only(page, 0);
    await tool(page, "diffusion");
    for (const ppm of ["7.26", "3.64", "1.36"]) await cell(page, ppm, "[data-key^=on]", true);
    await choose(page, "decay");
    return saved(page);
  },

  async corrections() {
    const raman = await open();
    await give(raman, { "As recorded.csv": shining() });
    await press(raman, "#prepare > summary");
    await set(raman, { '#prepare select:has(> option[value="smooth"])': "smooth" });
    await press(raman, "#see-baseline");
    // the spectrum before, and what was subtracted
    await only(raman, 1, 2);
    await rename(raman, /, before$/);
    await rename(raman, /.*, baseline$/, "Baseline");
    const sphere = await open();
    await give(sphere, first(growing()));
    await tool(sphere, "yield");
    await choose(sphere, "sphere");
    await press(sphere, "#example-sphere");
    for (const [from, to] of [[/^Sphere.*/, "Empty sphere"], [/^Sample beside.*/, "Beside the beam"], [/^Sample in.*/, "In the beam"]]) await rename(sphere, from, to);
    return beside(1662, 632, await saved(raman, 8.3, 831), await saved(sphere, 8.3, 831));
  },

  async diffraction() {
    const halves = [];
    for (const key of ["crystals", "pattern"]) {
      const page = await open(819, 2600, 1.1);
      await example(page, "xrd");
      await rename(page, /^Titania,.*/, "Titania as made");
      await rename(page, /.*after heating.*/, "after heating");
      await tool(page, "crystals");
      const patterns = await page.locator("#measure select").first().evaluate((s) => [...s.options].map((o) => o.value));
      for (const [pattern, ...names] of [[patterns[0], "TiO_{2}, anatase"], [patterns[1], "TiO_{2}, rutile", "TiO_{2}, anatase"]]) {
        await set(page, { "#measure select": pattern });
        for (const name of names) await set(page, { [`#answer [data-crystal="${name}"]`]: true });
      }
      if (key === "crystals") {
        await choose(page, "planes");
        // with room for the planes of the lower one
        await set(page, { "#stack": true, "#spacing": "220" });
      } else {
        await only(page, 1);
        await tool(page, "pattern");
        await page.waitForSelector("#answer .results");
      }
      halves.push(await withTools(page, 901, 1500, 1.1));
    }
    return beside(1802, 1500, ...halves);
  },

  async adsorption() {
    const page = await open();
    await example(page, "gas");
    await rename(page);
    await panel(page);
    await tab(page, "p/p0");
    await only(page, 0, 2);
    await tool(page, "pores");
    await choose(page, "down");
    return saved(page);
  },

  async chromatograms() {
    const page = await open();
    await example(page, "chrom");
    await rename(page);
    await set(page, { "#x0": "1", "#x1": "6.4", "#legend": "out" });
    await tool(page, "runs");
    await choose(page, "name");
    for (const [run, names] of [["5", { 2.8: "Theobromine", 3.6: "Theophylline", 5.4: "Caffeine" }], ["6", { 1.9: "Gallic acid", 4.4: "Catechin" }]]) {
      await set(page, { "#measure select": run });
      for (const [minutes, name] of Object.entries(names)) await cell(page, minutes, "[data-peak]", name);
    }
    await panel(page);
    await only(page, 0, 1, 2, 3, 4, 5);
    await tool(page, "series");
    await pick(page, "Caffeine");
    await cell(page, "Tea", "input[type=text]", "?");
    return saved(page, 12);
  },

  async impedance() {
    const page = await open();
    await example(page, "eis");
    await rename(page);
    await only(page, 0, 1);
    await tool(page, "circuit");
    await set(page, { "#decades": true });
    await panel(page);
    await only(page, 0, 1);
    await tool(page, "circuit");
    await press(page, "#unit button", 1);
    return saved(page);
  },

  async scattering() {
    const page = await open();
    await example(page, "sizes");
    await rename(page);
    await tool(page, "sizes");
    await set(page, { "#legend": "out" });
    await panel(page);
    await tab(page, "mV");
    await rename(page);
    await only(page, 0, 1, 2, 3, 4, 5, 6, 7);
    await tool(page, "series");
    return saved(page);
  },

  async thermal() {
    const page = await open();
    await example(page, "dsc", "tga");
    await rename(page);
    await only(page, 0, 1, 2);
    await tool(page, "heat");
    await panel(page);
    await only(page, 3);
    await tool(page, "weight");
    return saved(page);
  },

  async voltammetry() {
    const page = await open();
    await example(page, "cv");
    await rename(page);
    await tool(page, "redox");
    await choose(page, "half");
    await panel(page);
    await only(page, 0, 1, 2, 3);
    await tool(page, "rates");
    return saved(page);
  },

  async tafel() {
    const page = await open();
    await example(page, "cv");
    await tool(page, "tafel");
    await press(page, "#example-tafel");
    await only(page, 4, 5);
    await rename(page);
    return saved(page);
  },

  async batteries() {
    const page = await open();
    await example(page, "bat");
    await rename(page);
    await tool(page, "battery");
    await panel(page);
    await only(page, 0, 1);
    await tool(page, "battery");
    await choose(page, "cycles");
    return saved(page);
  },

  async xps() {
    const page = await open();
    await example(page, "xps");
    await rename(page);
    await only(page, 0);
    await tool(page, "elements");
    await press(page, "#all-elements");
    await panel(page);
    await only(page, 5);
    await tool(page, "states");
    await press(page, "#name-states");
    await set(page, { "#state-rows input[type=text]": ["Ti^{3+}", "Ti^{4+}"] });
    return saved(page);
  },

  async equations() {
    const page = await open(1440, 860);
    await equations(page);
    await press(page, "#page-chemistry .piece");
    return still(page);
  },

  async "equations-word"() {
    const page = await open();
    await equations(page);
    const copies = [];
    // the scheme and its two structures come first in the list
    for (const k of [0, 3, 4, 5]) {
      await press(page, "#page-chemistry .piece", k);
      copies.push(await copied(page, "#page-chemistry .settings .primary"));
    }
    return word(1175, 555, 2, ...copies);
  },

  async word() {
    const page = await open();
    await example(page, "spectra");
    await structure(page, "C([C@@H](C(=O)O)N)S", "L-Cysteine");
    await tool(page, "peaks");
    await press(page, "#keep-measurement");
    await pick(page, "Emission");
    await press(page, "#keep-measurement");
    await tool(page, "stokes");
    await press(page, "#keep-measurement");
    await press(page, "#to-word");
    return word(942, 1047, 1.15, await copied(page, "#copy-word"));
  },

  async drawing() {
    const page = await open(1456, 900);
    await press(page, "#to-chemistry");
    await press(page, "#page-chemistry .traces .row button", 1);
    await page.waitForSelector("#page-chemistry .sketcher");
    await page.fill("#page-chemistry textarea", "O=C(O)c1cc(ccn1)-c1ccnc(c1)C(=O)O");
    await page.press("#page-chemistry textarea", "Enter");
    await page.locator("#page-chemistry .names input").first().fill("Linker");
    await press(page, '#page-chemistry .sketch-tools [aria-label="Benzene ring"]');
    const paper = await place(page, "#page-chemistry .sheet");
    await page.mouse.move(paper.x + 0.8 * paper.width, paper.y + 0.3 * paper.height);
    return still(page, await place(page, "#page-chemistry .card:has(.sketcher)", { width: 852, height: 757 }));
  },

  async "first-day-yield"() {
    const page = await open(1366, 860);
    await give(page, Object.fromEntries(Object.entries(practiceFiles()).filter(([name]) => !name.includes("/"))));
    await tool(page, "yield");
    await set(page, { "#measure input[type=number]": "480" });
    await choose(page, "Water");
    await pick(page, "Dots emission");
    await choose(page, "Rhodamine 6G");
    await pick(page, "Rhodamine 6G emission", 1);
    await page.waitForSelector("#answer .results");
    await lift(page, "#answer", 610);
    return view(page);
  },

  async "first-day-series"() {
    const page = await open(1366, 860);
    await give(page, Object.fromEntries(Object.entries(practiceFiles()).filter(([name]) => name.includes("/")).map(([name, text]) => [name.split("/")[1], text])));
    await tool(page, "peaks");
    await press(page, "#to-many");
    await page.waitForFunction(() => !document.querySelector("#many-busy"));
    await lift(page, "#many", 104);
    return view(page);
  },

  async formula() {
    const page = await open(480, 2600, 1.4);
    await give(page, { "simulated dots.csv": fading() });
    await tool(page, "formula");
    await choose(page, "Thermal quenching");
    await page.waitForSelector("#answer .results");
    return withTools(page, 1120, 1600, 1.4, 800);
  },

  async many() {
    const page = await open(800, 2600, 1.4);
    const files = Object.entries(batches());
    await give(page, Object.fromEntries(files.slice(0, 1)));
    await tool(page, "peaks");
    await press(page, "#to-many");
    await tool(page, "dots");
    await choose(page, "InP");
    await press(page, "#to-many");
    await page.setInputFiles("#many .many-files", files.slice(1).map(([name, text]) => ({ name, mimeType: "", buffer: Buffer.from(text) })));
    await page.waitForFunction((n) => document.querySelectorAll("#many .many-table tbody tr").length >= n && !document.querySelector("#many-busy"), files.length);
    return under(1120, 1164, await top(page, "#many", 1164 / 1.4));
  },

  async origin() {
    const page = await open(936, 709, 1.5);
    await page.setInputFiles("#file", { name: "Made-up size series.opj", mimeType: "", buffer: Buffer.from(project()) });
    await page.waitForSelector("#choose[open]");
    await press(page, "#choose .head input");
    await press(page, "#choose li input", 2);
    return still(page, await place(page, "#choose"));
  },

  async reading() {
    const page = await open(936, 920, 1.5);
    await give(page, { "films.csv": homeMade() });
    await press(page, "#list .done button");
    await page.waitForSelector("#choose[open]");
    await set(page, { '[data-column="says 0"]': "raman" });
    await set(page, { '[data-column="says 1"]': "counts" });
    await set(page, { '[data-column="says 2"]': "counts" });
    await set(page, { '[data-column="role 3"]': "", "#read-keep": true });
    return still(page, await place(page, "#choose"));
  },
};

const names = process.argv.slice(2);
const unknown = names.filter((name) => !Object.hasOwn(pictures, name));
if (unknown.length) {
  console.error(`There is no picture ${unknown.join(", ")}. There are ${Object.keys(pictures).join(", ")}.`);
  process.exit(2);
}
const server = await preview({ preview: { port: Number(PORT), strictPort: true }, logLevel: "error" });
browser = await chromium.launch(CHROME ? { executablePath: CHROME } : { channel: "chrome" });
let failed = 0;
try {
  mkdirSync(TO, { recursive: true });
  const lanes = Object.fromEntries(Object.entries(pictures).map(([name, make]) => [name, async () => {
    const [file, png] = [join(TO, `${name}.png`), shrink(await make())];
    if (!existsSync(file) || !alike(readFileSync(file), png)) writeFileSync(file, png);
  }]));
  const atOnce = Math.max(2, Math.min(availableParallelism(), Math.floor(freemem() / 2 ** 30)));
  await sideBySide(lanes, names.length ? names : Object.keys(pictures), atOnce, ({ name, pages, errors }, stopped, ms) => {
    // the line that the picture had come to
    const at = stopped?.stack?.match(new RegExp(` ${name} .*(pictures\\.mjs:\\d+)`))?.[1];
    const wrong = [...(stopped ? [`${stopped.message.split("\n")[0]} (${at ?? "no line"})`] : []), ...errors];
    failed += wrong.length ? 1 : 0;
    console.log(wrong.length ? `FAIL ${name}: ${wrong.join(" | ")}` : `ok   ${name} (${Math.round(ms / 1000)} s)`);
    for (const p of pages) p.context().close().catch(() => {});
  });
} finally {
  await Promise.race([browser.close().then(() => server.close()), new Promise((r) => setTimeout(r, 10_000))]);
}
process.exit(failed ? 1 : 0);
