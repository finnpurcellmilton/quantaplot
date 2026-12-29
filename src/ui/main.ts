/** Starts the page: what was made in the other files is loaded, and files that are dropped, chosen or pasted are opened. */

// hears of every click before the rest of the page does
import "./leaving";
import { looksLikeMolfile } from "../readers/molecule";
import { setCrystals } from "./book";
import { filesIn } from "./folders";
import { update } from "./list";
import { $, input, now } from "./now";
import { open, takeFile } from "./opening";
import { offer, pageNow, problem, turn, turned } from "./pages";
import { PASTED } from "./reread";
import { restoreWork, snapshot } from "./restoring";
import { size } from "./styling";
import { chemistry, measure, micrographs, notes, past, prepare, structures, writeup } from "./tools";
// these only listen to the page, and need the tools to be there
import "./settings";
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
  now.traces = [];
  notes.reset();
  [now.heights, now.onRight, now.gap, now.halfGap, now.parked] = [{}, new Set(), undefined, ["", ""], {}];
  for (const id of ["xlabel", "ylabel", "rlabel", "above", "xstep", "ystep"]) input(id).value = "";
  now.group = "photon";
  now.range = undefined;
  now.normalise = "none";
  now.normaliseChosen = false;
  $("problems").replaceChildren();
  update();
  // the other page stays as it is, and may have changed by then
  $("saved").textContent = "";
  now.regret = offer("Everything was removed.", "Bring it back", () => restoreWork({ ...before, chemistry: snapshot().chemistry }));
  now.unsaved = false;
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
  } else if (/\d[^\n]*\n[^\n]*\d/.test(text)) {
    e.preventDefault();
    $("problems").replaceChildren();
    const pasted = new TextEncoder().encode(text);
    takeFile({ name: PASTED, bytes: async () => pasted }).then(update, (error: Error) => problem(`What you pasted couldn't be plotted. ${error.message.replace("in this file", "in it")}`));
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
