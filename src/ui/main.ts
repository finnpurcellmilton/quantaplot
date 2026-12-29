/** Starts the page: what was made in the other files is loaded, and files that are dropped, chosen or pasted are opened. */

// takes numbers with a comma, before anything hears of them
import "./commas";
// hears of every click before the rest of the page does
import "./leaving";
import { looksLikeMolfile } from "../readers/molecule";
import { setCrystals } from "./book";
import { filesIn } from "./folders";
import { update } from "./list";
import { keysHere } from "./mac";
import { $, input, LOOK, NEW_WORK, now, OWN_CONTROLS } from "./now";
import { open, takeFile } from "./opening";
import { offer, pageNow, problem, turn, turned } from "./pages";
import { PASTED } from "./reread";
import { asNew } from "./panels";
import { bringBack, snapshot } from "./restoring";
import { size } from "./styling";
import { chemistry, measure, micrographs, notes, past, prepare, structures, writeup } from "./tools";
// these only listen to the page, and need the tools to be there
import "./settings";
import { suitPanels } from "./styling";
import "./examples";

const picker = input("file");
for (const id of ["add", "open2"]) $(id).addEventListener("click", () => picker.click());
picker.addEventListener("change", async () => {
  const files = [...picker.files!];
  picker.value = "";
  await open(files);
});

const folderPicker = input("folder");
for (const id of ["add-folder", "folder2"]) $(id).addEventListener("click", () => folderPicker.click());
folderPicker.addEventListener("change", async () => {
  const files = [...folderPicker.files!];
  folderPicker.value = "";
  await open(files);
});

$("clear").addEventListener("click", () => {
  const before = snapshot();
  measure.reset();
  micrographs.reset();
  prepare.reset();
  structures.reset();
  writeup.reset();
  setCrystals([]);
  [now.panels, now.active, now.whole] = [[], 0, false];
  suitPanels(2);
  now.traces = [];
  notes.reset();
  [now.heights, now.onRight, now.gap, now.halfGap, now.parked] = [{}, new Set(), undefined, ["", ""], {}];
  // the next figure can look the same, but what was set for this one says nothing about it
  asNew([...OWN_CONTROLS.filter((id) => !LOOK.includes(id)), "by-name", "old-colors"]);
  // what comes next is other work, unless this file holds something on the other page
  if (!chemistry.count()) now.workName = NEW_WORK;
  now.group = "photon";
  now.range = undefined;
  now.normalise = "none";
  now.normaliseChosen = false;
  $("problems").replaceChildren();
  update();
  $("saved").textContent = "";
  now.regret = offer("Everything was removed.", "Bring it back", () => bringBack(before));
  now.unsaved = false;
});

/** Numbers in more than one line. */
const CELLS = /\d[^\n]*\n[^\n]*\d/;
function pasteCells(text: string): void {
  $("problems").replaceChildren();
  const pasted = new TextEncoder().encode(text);
  takeFile({ name: PASTED, bytes: async () => pasted }).then(update, (error: Error) => problem(`What you pasted couldn't be plotted. ${error.message.replace("in this file", "in it")}`));
}
// a tablet has no keys for it, and Safari before 18.4 doesn't tell a page of them
$("paste-here").addEventListener("click", async () => {
  $("problems").replaceChildren();
  let text: string | undefined;
  try {
    text = await navigator.clipboard.readText();
  } catch {
    // the browser can't, or the user didn't allow it
  }
  if (text === undefined) problem(keysHere("The browser didn\u2019t let the page see what you copied. Press Ctrl+V instead."));
  else if (CELLS.test(text)) pasteCells(text);
  else problem("There are no rows of numbers in what you copied last. Copy the cells in the spreadsheet first.");
});

/** Cells copied in Excel arrive as text, with a picture of them beside it. */
addEventListener("paste", (e) => {
  if ((e.target as HTMLElement).closest?.("input, textarea, [contenteditable], dialog") || document.querySelector("dialog[open]")) return;
  const text = e.clipboardData?.getData("text/plain") ?? "";
  const files = [...(e.clipboardData?.files ?? [])];
  if (pageNow() === "chemistry" && text) {
    if (!looksLikeMolfile(text)) return;
    e.preventDefault();
    void chemistry.addText(text, "").catch((error: Error) => problem(error.message));
  } else if (CELLS.test(text)) {
    e.preventDefault();
    pasteCells(text);
  } else if (files.length && !text) {
    e.preventDefault();
    void open(files);
  }
});

let depth = 0;
const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files");
addEventListener("dragenter", (e) => {
  if (hasFiles(e)) $("drop").hidden = ++depth === 0;
});
addEventListener("dragleave", (e) => {
  if (hasFiles(e)) $("drop").hidden = --depth <= 0;
});
addEventListener("dragover", (e) => e.preventDefault());
addEventListener("drop", (e) => {
  e.preventDefault();
  depth = 0;
  $("drop").hidden = true;
  if (e.dataTransfer?.files.length) void filesIn(e.dataTransfer).then(open);
});

$("to-chemistry").addEventListener("click", () => turn("chemistry"));

size();
update();
past.begin();
turned();
// the words for a browser in which none of this runs: public/started.js shows them
$("not-started").remove();
