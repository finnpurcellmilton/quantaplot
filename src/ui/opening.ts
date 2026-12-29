/** Opening files: finding out what they hold, and putting it on the page. */

import { list as listed, measures, unitNow } from "../core/labels";
import { withScans } from "../core/scan";
import { calculated, RADIATION } from "../core/powder";
import type { Crystal } from "../core/lattice";
import { sweepsApart } from "../core/sweeps";
import type { Spectrum } from "../core/types";
import { family, groupOf, isNmr } from "../core/units";
import { isBefore, openWork, writtenBy } from "../core/work";
import { type About, type Opened, openFile, openFolders, readPasted } from "../readers";
import { readBy, wayFor } from "../readers/byhand";
import { folderOf, runFiles, toldApart } from "../readers/chromatography";
import { nmrFolders } from "../readers/nmr";
import { type Engine, loadEngine } from "../readers/openreadout";
import { type Choice, chosenAgain } from "../readers/sets";
import { piecesInPng } from "../core/pieces";
import { version } from "../../package.json";
import { say } from "./aloud";
import { addCrystals } from "./book";
import { chooseTraces } from "./choose";
import { el } from "./dom";
import { keptWays } from "./reading";
import { isRaster, readRaster } from "./raster";
import { sameRange, type Trace } from "../core/trace";
import { setGroup } from "./figure";
import { asKind, groupsNow, kindsFor, namesOf, placeSeries, update } from "./list";
import { $, groupName, IMAGE, inGroup, input, now, several, shown } from "./now";
import { pacer } from "./pace";
import { messages, offer, pageNow, problem, turn } from "./pages";
import { roomFor } from "./panels";
import { files, leavesFrom, PASTED, type Source, sourceOf, unread } from "./reread";
import { restoreWork, snapshot } from "./restoring";
import { anything, chooseScale, toSides } from "./scale";
import { chemistry, measure, micrographs, structures } from "./tools";

/** What was chosen from files that hold many traces, by the names of the files. */
export const choices = new Map<string, Choice>();

/** Is this trace like another one, or can it be, where the file only made the program guess? */
export function sameKind(t: Trace, like: Trace): boolean {
  if (t.kind !== like.kind && t.kind === "other" && sameRange(t, like) && kindsFor(t).some(([k]) => k === like.kind)) asKind(t, like.kind);
  if (t.kind === like.kind && t.xUnitGuessed && t.xUnit !== like.xUnit && family(t.xUnit) === family(like.xUnit)) t.xUnit = like.xUnit;
  return t.kind === like.kind && family(t.xUnit) === family(like.xUnit);
}

/** Files that hold a molecule and not a spectrum. */
const MOLECULE = /\.(mol|sdf|mdl|smi)$/i;
const DRAWN = /\.(mol|sdf|mdl|smi|cdx|cdxml)$/i;
/** Structures go on the figure, if there is one, and otherwise on the page of equations and structures. */
const toChemistry = () => pageNow() === "chemistry" || !now.traces.length;
export function add(found: Spectrum[]): void {
  // two curves of one name in what was opened are still two
  const spectra = found.flatMap((s, i) => sweepsApart(s).map((q) => (q.loop === undefined ? q : { ...q, loop: `${q.loop} ${now.nextId + (s.sweeps ? i : 0)}` })));
  // what a file only holds besides, such as the open circuit before a run, isn't what it was opened for
  const drawn = spectra.some((s) => !s.hidden) ? spectra.filter((s) => !s.hidden) : spectra;
  if (now.whole || apart) roomFor(groupOf(drawn[0]));
  now.whole = false;
  const first = !inGroup().length;
  const names = new Map([...new Set(spectra.flatMap((s) => s.scan ?? []))].map((n) => [n, freeName(n)]));
  const from = now.traces.length;
  /** Kinds that have the axis on the right to themselves. What is opened now joins them. */
  const there = new Set(now.traces.filter((t) => now.onRight.has(t.id)).map((t) => measures(t.kind, unitNow(t))));
  for (const t of now.traces) if (!now.onRight.has(t.id) && t.visible) there.delete(measures(t.kind, unitNow(t)));
  for (const s of spectra) if (s.xUnit !== "name" && there.has(measures(s.kind, s.yUnit))) now.onRight.add(now.nextId + spectra.indexOf(s));
  // maps on top of one another are hard to read, so the first of the new ones is shown alone
  for (const s of now.following ? [] : spectra) {
    if (!s.plane && !s.dosy) continue;
    const g = groupOf(s);
    if (now.mapped.has(g)) s.hidden = true;
    else for (const t of now.traces) if (groupOf(t) === g) t.visible = false;
    now.mapped.add(g);
  }
  for (const s of spectra) now.traces.push({ ...s, ...(s.scan !== undefined && { scan: names.get(s.scan) }), id: now.nextId++, visible: !s.hidden && !now.following });
  if (now.opening) arrived.push(...now.traces.slice(from));
  // what goes into a table leaves the figure as it is
  if (now.following) return;
  if (first || drawn.every((s) => groupOf(s) !== now.group)) setGroup(groupOf(drawn[0]));
  toSides(now.traces.slice(from));
  chooseScale();
  spread(now.traces.slice(from));
}

/** Draws traces that were just put on the plot so that they can be told apart. */
export function spread(fresh: Trace[]): void {
  // NMR spectra on top of one another can't be read
  if (isNmr(now.group) && shown().length > 1 && fresh.some((t) => groupOf(t) === now.group)) input("stack").checked = true;
  // nobody wants to see a hundred lines on top of one another
  const scan = fresh.find((t) => t.scan !== undefined && t.visible && groupOf(t) === now.group);
  if (scan) measure.showMap(undefined, scan, false);
}

/** A name that no other scan has. */
export function freeName(name: string, own: Trace[] = []): string {
  const used = new Set(now.traces.filter((t) => !own.includes(t)).map((t) => t.scan));
  let free = name;
  for (let n = 2; used.has(free); n++) free = `${name} (${n})`;
  return free;
}

const bareName = (file: string) => file.replace(/\.[^.]+$/, "");
/** Files with the settings of a picture that is in another file. */
let asides: { file: string; about: About }[] = [];
/** The first picture that came from the files being opened. Saved work says itself which ones it shows. */
let newest: number | undefined;
/** Were they opened from the whole figure? */
let apart = false;
/** The traces that came from the files being opened. */
let arrived: Trace[] = [];

/** What the page says while it reads a file. */
let doing: HTMLElement | undefined;
let loaded = false;
/** The reader for instrument files comes when it is needed. On a slow line that takes half a minute, in which a file would seem to be broken. */
async function reader(): Promise<Engine> {
  const said = doing?.textContent;
  if (doing && !loaded) doing.textContent = "Loading the reader for instrument files (about 7 MB, only once)\u2026";
  const engine = await loadEngine();
  loaded = true;
  if (doing && said) doing.textContent = said;
  return engine;
}
/** Not made where the file is read: it stays as long as the page does, and would keep all traces of that moment with it. */
const sourceFrom = (f: File): Source => ({ name: f.name, bytes: async () => new Uint8Array(await f.arrayBuffer()) });

/** `taken` hears of the traces of each file, before they are drawn. */
export async function open(given: Iterable<File>, taken?: (fresh: Trace[], name: string) => void): Promise<void> {
  now.opening++;
  try {
    await openAll(given, taken);
  } finally {
    now.opening--;
  }
}

async function openAll(given: Iterable<File>, taken?: (fresh: Trace[], name: string) => void): Promise<void> {
  // the files of an NMR experiment are only of use together
  const all = [...given].map((file) => ({ path: file.webkitRelativePath || file.name, file, read: async () => new Uint8Array(await file.arrayBuffer()) }));
  const { folders } = nmrFolders(all);
  const inFolders = new Set(folders.flatMap((f) => f.files.map((q) => q.path)));
  // what else lies in such a folder are notes and pictures of the same spectra
  const others = all.filter((f) => !inFolders.has(f.path) && !(folders.length && f.path.includes("/") && !/\.(jdf|jdx|dx)$/i.test(f.path)));
  const { wanted, empty } = runFiles(others.map((f) => f.path));
  // structures last, so that they find the figure that was opened with them
  const list = others.filter((f) => wanted.has(f.path)).sort((a, b) => Number(DRAWN.test(a.file.name)) - Number(DRAWN.test(b.file.name)));
  /** Where each chromatogram came from. */
  const runs = new Map<Trace, string | undefined>();
  const had = micrographs.count();
  const busyPanel = several() && !now.whole && now.group === IMAGE && had > 0 ? micrographs.current() : undefined;
  asides = [];
  arrived = [];
  newest = undefined;
  apart = now.whole;
  now.mapped = new Set();
  $("problems").replaceChildren();
  chemistry.problems.replaceChildren();
  now.lost = [];
  const busy = document.createElement("p");
  busy.className = "small";
  messages().append(busy);
  if (folders.length) {
    busy.textContent = folders.length > 1 ? `Reading ${folders.length} NMR experiments\u2026` : "Reading\u2026";
    const from = folders.length > 1 ? "these folders" : folders[0].path.split("/").slice(-2).join("/") || "The NMR files";
    try {
      await take(await openFolders(folders), from);
    } catch (e) {
      problem(`${from.charAt(0).toUpperCase()}${from.slice(1)}: ${(e as Error).message}`);
    }
    update();
  }
  for (const name of empty) problem(`${name}: there is no chromatogram in this folder that can be read here (.ch, .uv, .ms or .cdf). Export it from the program of the instrument as AIA (.cdf) or as text.`);
  const drawMeanwhile = pacer(update);
  const batch = now.nextFile;
  const before = new Set(now.traces);
  for (const [i, { file: f, path }] of list.entries()) {
    const was = new Set(now.traces);
    busy.textContent = list.length > 1 ? `Reading ${i + 1} of ${list.length}\u2026` : "Reading\u2026";
    doing = busy;
    try {
      // a long text is read in one go, in which the page stands still
      if (f.size > 20e6 && /\.(csv|tsv|txt|asc|dat|prn|xy|dpt|jdx|dx)$/i.test(f.name)) busy.append(` ${f.name} has ${Math.round(f.size / 1e6)} MB, so this can take a minute or more, and meanwhile the page doesn\u2019t answer.`);
      const kept = /\.png$/i.test(f.name) ? piecesInPng(new Uint8Array(await f.arrayBuffer())) : null;
      if (kept) await take({ pieces: kept }, f.name);
      else if (MOLECULE.test(f.name)) {
        if (!toChemistry()) await structures.read(await f.text(), bareName(f.name));
        else {
          await chemistry.addText(await f.text(), bareName(f.name));
          turn("chemistry");
        }
      } else if (isRaster(f)) await take({ pictures: [await readRaster(f)] }, f.name);
      else await takeFile(sourceFrom(f), batch);
    } catch (e) {
      problem(`${f.name}: ${(e as Error).message}`);
      now.lost.push({ name: f.name, why: (e as Error).message });
    }
    taken?.(now.traces.filter((t) => !was.has(t)), f.name);
    for (const t of now.traces) if (t.kind === "chrom" && !was.has(t)) runs.set(t, folderOf(path));
    // the list can't have two of one name, and there is no use in drawing it before all are there
    if (i === list.length - 1) for (const [t, name] of toldApart([...runs].map(([t, folder]) => ({ t, folder })))) t.name = name;
    if (i === list.length - 1 && i > 0) placeSeries(now.traces.filter((t) => !before.has(t)));
    if (i < list.length - 1) drawMeanwhile();
    else update();
  }
  busy.remove();
  apart = false;
  // the first of several, unless this panel of the figure has its picture already
  if (newest !== undefined) micrographs.showing(busyPanel && micrographs.all().includes(busyPanel) ? busyPanel.id : newest);
  for (const { file, about } of asides) {
    const bare = bareName(file).toLowerCase();
    const belongs = (source: string) => bareName(source).toLowerCase() === bare || (/\.emi$/i.test(file) && bareName(source).toLowerCase().startsWith(`${bare}_`));
    const mine = micrographs.all().filter((p) => belongs(p.source));
    for (const p of mine) micrographs.tellAbout(p, about);
    if (!mine.length && !now.traces.some((t) => belongs(t.source))) problem(`${file} holds the settings of a picture. Open it together with the picture, which has the same name.`);
  }
  if (asides.length || newest !== undefined) update();
  if (!now.following) tellWhere(arrived.filter((t) => now.traces.includes(t)));
  arrived = [];
}

/** Files that are opened together can go to several tabs, and only one of these is on screen. What a file only holds besides needs no message. */
function tellWhere(all: Trace[]): void {
  const fresh = all.filter((t) => !t.hidden);
  const count = (g: string) => new Set(fresh.filter((t) => groupOf(t) === g).map((t) => t.scan ?? t.loop ?? t.id)).size;
  const under = groupsNow().map((g) => ({ n: count(g), name: groupName(g) })).filter((q) => q.n);
  if (under.length < 2) return say(fresh.length > 3 ? `${fresh.length} traces are opened.` : fresh.length ? `Opened: ${namesOf(fresh)}.` : "");
  const each = under.map(({ n, name }, i) => `${n}${i ? "" : n > 1 ? " traces" : " trace"} ${n > 1 ? "are" : "is"} under ${name}`);
  problem(under.length > 4 ? `These traces are under ${under.length} tabs: ${listed(under.map((q) => q.name))}.` : `${listed(each)}.`);
}

/** Read a file, the way that the user said for an earlier one like it if there is one, and remember where the traces came from. `batch` is the number of the first of several that are opened together. */
export async function takeFile(f: Source, batch = now.nextFile): Promise<void> {
  const bytes = await f.bytes();
  const was = new Set(now.traces);
  const kept = keptWays.all();
  const leaves = kept.length ? await leavesFrom(f, bytes) : null;
  const ways = leaves && wayFor(leaves, f.name, kept);
  const known = ways?.flatMap((w) => readBy(leaves!, w, sourceOf(f))) ?? [];
  let o: Opened;
  try {
    o = known.length ? { traces: known } : f.name === PASTED ? readPasted(new TextDecoder().decode(bytes)) : await openFile(bytes, f.name, reader);
  } catch (e) {
    // a table that wasn't recognised can still be read with some help
    if (!(await leavesFrom(f, bytes))) throw e;
    f.table = true;
    files.set(now.nextFile, f);
    now.lost.push({ name: f.name, why: (e as Error).message });
    return void unread(f.name === PASTED ? `What you pasted couldn't be plotted. ${(e as Error).message.replace("in this file", "in it")}` : `${f.name}: ${(e as Error).message}`, now.nextFile++);
  }
  await take(o, f.name);
  if (!("traces" in o) && !("collection" in o)) return;
  const fresh = now.traces.filter((t) => !was.has(t));
  if (!fresh.length) return;
  f.table = fresh.some((t) => t.at) || (await leavesFrom(f, bytes)) !== null;
  files.set(now.nextFile, f);
  for (const t of fresh) t.opened = { file: now.nextFile, batch, name: t.name, ...(known.length && { said: "before" as const }) };
  now.nextFile++;
}

/** Work is measured again when it is opened, so whoever compares its numbers has to know that another version made it. */
function tellVersion(source: string): void {
  const by = writtenBy(source);
  if (!by || by.version === version) return;
  const on = by.at ? ` and saved on ${by.at.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}` : "";
  const older = isBefore(by.version, version.split(".").map(Number) as [number, number, number]);
  const p = problem(`This work was made with version ${by.version} of Quantaplot${on}. This is version ${version}, ${older ? "so some numbers may be different now. A file that was read wrongly then has to be opened again." : "which is older. Load the page again to get the newest one."}`);
  if (older) p.querySelector("span")!.append(" ", el("a", { href: $<HTMLAnchorElement>("version").href, target: "_blank", rel: "noopener" }, "What was corrected"));
}

/** Put on the page what a file turned out to hold, after asking which parts if there are many. */
export async function take(o: Opened, from: string): Promise<void> {
  if ("pieces" in o) {
    await chemistry.load(o.pieces, true);
    now.unsaved = true;
    return turn("chemistry");
  }
  if ("drawing" in o) {
    const there = toChemistry();
    const warnings = await (there ? chemistry.addDrawing(o.drawing, from) : structures.drawing(o.drawing, from));
    if (there && warnings) turn("chemistry");
    for (const w of warnings ?? []) problem(`${from}: ${w}`);
    return;
  }
  if ("work" in o) {
    const { work, lost } = await openWork(o.work);
    const before = anything() || structures.count() || chemistry.count() ? snapshot() : null;
    await restoreWork({ ...work, name: from });
    for (const w of lost) problem(`${from}: ${w}`);
    if (before) offer(`${from} took the place of what was on the page. To put several works into one figure, open their raw files together.`, "Go back", () => restoreWork(before));
    tellVersion(o.work);
    return;
  }
  turn("figure");
  for (const w of ("left" in o && o.left) || []) problem(w);
  if ("traces" in o) add(o.traces);
  else if ("collection" in o) {
    const again = now.following?.choice && chosenAgain(o.collection, now.following.choice);
    if (again) now.following!.used = now.following!.choice!.file;
    const { some, choice } = again ? { some: again.map((q) => q.read()) } : await chooseTraces(from, o.collection);
    if (choice) {
      choices.set(from, choice);
      if (now.following) now.following.choice = choice;
    }
    if (some.length) add(withScans(some));
  } else if ("pictures" in o) {
    // a panel shows one picture
    if (now.whole || apart) roomFor(IMAGE, newest !== undefined);
    now.whole = false;
    const had = micrographs.count();
    micrographs.add(o.pictures);
    newest ??= micrographs.all()[had]?.id;
    if (!now.following) setGroup(IMAGE);
  } else if ("about" in o) asides.push({ file: from, about: o.about });
  else opened(addCrystals(o.crystals));
}

/** Crystals from a CIF: their lines go under a pattern, if there is one, and otherwise the pattern to expect is drawn. */
function opened(list: Crystal[]): void {
  const names = list.map((c) => c.name.replace(/[_^]\{([^{}]*)\}/g, "$1")).join(", ");
  if (now.traces.some((t) => groupOf(t) === "xrd")) {
    if (now.whole || apart) roomFor("xrd");
    else if (now.group !== "xrd") setGroup("xrd");
    now.whole = false;
    measure.chooseCrystals(list.map((c) => c.name));
    now.unsaved = true;
  } else if (!anything()) add(list.map((c) => ({ ...calculated(c, { ...RADIATION.Cu }, 20), source: "Quantaplot" })));
  else problem(`${names} was added to the crystals that diffraction patterns and micrographs are compared with.`);
}
