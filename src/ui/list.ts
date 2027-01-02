/** The list of traces, and bringing the whole page up to date. */

import { type BarStyle, isStack } from "../core/bars";
import { KIND_NAME, yLabel } from "../core/labels";
import { menuNames } from "../core/names";
import { asNmr } from "../core/nmr";
import { inShort, leftOf, rescale, setPrep } from "../core/prepare";
import { oldColours } from "../core/palette";
import { RADIATION, radiationOf } from "../core/powder";
import { TUBES } from "../core/scattering";
import { inOrder } from "../core/series";
import type { Kind, XUnit } from "../core/types";
import { groupOf, isHeat, X_LABEL } from "../core/units";
import { isCounted, isPhoto, photonName, photonOf, PHOTONS, regionName } from "../core/photo";
import { isSizing } from "../core/sizing";
import { isSorption } from "../core/adsorption";
import { isThermal } from "../core/thermal";
import { asElectric, GIVEN, isElectric } from "../core/currents";
import { detectorUnit } from "../readers/columns";
import { asIsotherm } from "../readers/isotherm";
import { asParticles } from "../readers/particles";
import { say } from "./aloud";
import { choice, el, nameBox, rich, shownName } from "./dom";
import { keeping } from "./leaving";
import { scansIn } from "./map";
import { sayUnit } from "./charges";
import { attempt } from "./mistakes";
import { nmrInShort } from "./nmrsteps";
import { planeInShort } from "../core/planetext";
import { styleOf } from "./style-of";
import { openedAlike, sameRange, type Trace } from "../core/trace";
import { controls, tabs, toTab } from "./controls";
import { draw, drawSoon, giveSlots, look, nameOfCurve, rampNow, renamed, setGroup } from "./figure";
import { $, BARS, capital, groupName, IMAGE, inGroup, input, now, shown, styling, tidyNumber, UNIT_NAME, val } from "./now";
import { freeName } from "./opening";
import { above, help, offer } from "./pages";
import { goAlong, panelBar } from "./panels";
import { readingOf } from "./reread";
import { anything, chooseScale, filled, firstGroup, ownView, rightOf, waysOf } from "./scale";
import { thinLine } from "./styling";
import { isPlane } from "./planes";
import { bars, measure, micrographs, nmrSteps, notes, planeSteps, prepare, structures } from "./tools";

/** NMR spectra were taken from their signals again, so their numbers are new ones. */
export function treatedAgain(which: Trace[]): void {
  now.unsaved = true;
  goAlong(which);
  if (which.some((t) => t.visible) && !shown().length) setGroup(groupOf(which[0]));
  update();
}

export function update(): void {
  const gone = now.regret;
  if (gone && anything()) {
    above(() => gone.remove());
    now.regret = undefined;
  }
  oldColours(input("old-colors").checked);
  // what the lists, tools and settings say belongs to the figure, so a mistake in one of them mustn't leave the others behind
  for (const part of [giveSlots, list, structures.list, tabs, panelBar, controls, notes.list, prepare.render, nmrSteps.render, planeSteps.render, measure.render, bars.render, () => micrographs.render(now.group === IMAGE), help, draw]) attempt(part);
}

/** Traces by name, with a scan as one. */
export const namesOf = (list: Trace[]): string => [...new Set(list.map((t) => t.scan ?? nameOfCurve(t)))].join(", ");

/** A trace of another kind can leave this list for that of another tab, which nobody hears otherwise. */
const sayWhere = (name: string, t: Trace): void => say(`${name} is now under ${groupName(groupOf(t))}.`);

/** The spectra of a scan have one row in the list. */
function scanRow(name: string, mine: Trace[]): HTMLElement {
  const seen = mine.filter((t) => t.visible).length;
  const show = el("input", { type: "checkbox", checked: seen > 0, indeterminate: seen > 0 && seen < mine.length });
  show.setAttribute("aria-label", `Plot ${name}`);
  show.onchange = () => {
    for (const t of mine) t.visible = show.checked;
    chooseScale();
    update();
  };
  const title = nameBox(name, `Name of the scan from ${mine[0].source}`, mine[0].source);
  title.onchange = () => {
    const free = freeName(title.value.trim() || name, mine);
    for (const t of mine) t.scan = free;
    update();
  };
  const remove = el("button", { type: "button", className: "remove" }, "\u00d7");
  remove.setAttribute("aria-label", `Remove ${name}`);
  remove.onclick = () => {
    now.traces = now.traces.filter((o) => !mine.includes(o));
    if (!filled() && anything()) setGroup(firstGroup());
    update();
    say(`${name} is removed.`);
  };
  const { kind } = mine[0];
  const what = choice(kindsFor(mine[0]), kind, `What ${name} measures`, (v) => {
    for (const t of mine) asKind(t, v as Kind);
    goAlong(mine);
    if (!inGroup().length) setGroup(groupOf(mine[0]));
    chooseScale();
    update();
  });
  const at = mine.flatMap((t) => t.fixed ?? []);
  const [lo, hi] = [Math.min(...at), Math.max(...at)].map((v) => Number(v.toFixed(1)));
  const about = `${mine.length} spectra${at.length ? `, ${kind === "excitation" ? "emission" : "excited"} at ${lo} to ${hi} nm` : ""}`;
  const map = el("button", { type: "button", className: "quiet" }, "Map or 3D");
  map.setAttribute("aria-label", `Draw ${name} as a map or in 3D`);
  map.onclick = () => {
    if (!seen) for (const t of mine) t.visible = true;
    now.whole = false;
    now.unsaved = true;
    measure.showMap(undefined, mine[0]);
    update();
  };
  const apart = el("button", { type: "button", className: "quiet" }, "Treat them one by one");
  apart.setAttribute("aria-label", `Treat the spectra of ${name} one by one`);
  apart.onclick = () => {
    if (measure.mapStyle()) measure.close();
    for (const t of mine) {
      if (/^[\d.,]+( nm)?$/.test(t.name)) t.name = `${name}, ${t.name}`;
      t.scan = undefined;
    }
    now.unsaved = true;
    update();
  };
  const done = [...new Set(mine.map(inShort).filter(Boolean))];
  return el(
    "li", { className: seen ? "scan" : "scan off" }, show, el("span", { className: "ramp" }), shownName(title), remove,
    el("div", { className: "more" }, what, el("span", {}, about)),
    el("div", { className: "more" }, map, apart),
    ...done.map((d) => el("p", { className: "small done" }, rich(capital(d)))),
    ...[...new Set(mine.flatMap((t) => [...t.warnings, ...leftOf(t)]))].map((w) => el("p", { className: "warn" }, rich(w))),
    ...(readingOf(mine[0]) ? [readingOf(mine[0])!] : []),
  );
}

/** The kinds of figures there are traces for, in the order of the tabs. */
export const groupsNow = (): string[] => [...new Set(now.traces.map(groupOf))];

/**
 * A line for the traces of every other tab, which leads there. Lines that are there already stay, or a click that also
 * ends the typing in a box would be lost, as in `segments`.
 */
function others(): void {
  const lines = groupsNow().filter((g) => g !== now.group).map((g) => {
    const mine = now.traces.filter((t) => groupOf(t) === g);
    const count = new Set(mine.map((t) => t.scan ?? t.loop ?? t.id)).size;
    return { g, about: `${count}${mine.some((t) => t.warnings.length) ? ", with a remark" : ""}`, names: namesOf(mine) };
  });
  const row = $("others");
  if (lines.map((l) => l.g + l.about).join("|") !== row.dataset.now) {
    row.replaceChildren(...lines.map((l) => el("li", { className: "group" }, el("button", { type: "button" }, el("span", {}, groupName(l.g)), el("span", { className: "small" }, l.about)))));
    row.dataset.now = lines.map((l) => l.g + l.about).join("|");
  }
  row.hidden = !lines.length;
  row.querySelectorAll("button").forEach((b, i) => {
    b.title = `Show ${groupName(lines[i].g)}: ${lines[i].names}`;
    b.onclick = () => {
      toTab(lines[i].g);
      $("tabs").querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
    };
  });
}

/** Photoelectron spectra come as many regions of a few samples, and one region at a time is what a figure can show. */
function showRegion(name: string): void {
  for (const t of inGroup().filter(isPhoto)) t.visible = isCounted(t) && regionName(t) === name;
  now.range = undefined;
  chooseScale();
  update();
}
/** Put a trace on the figure that isn't ticked. */
export function reveal(t: Trace): void {
  if (isCounted(t)) return showRegion(regionName(t));
  for (const o of waysOf(t)) o.visible = true;
  chooseScale();
  update();
}
function regionRow(): HTMLElement[] {
  const all = inGroup().filter(isPhoto);
  const regions = [...new Set(all.filter(isCounted).map(regionName))];
  if (regions.length < 2) return [];
  const shownNow = [...new Set(all.filter((t) => t.visible).map(regionName))];
  const menu = choice([...(shownNow.length === 1 ? [] : [["", shownNow.length ? "Several" : "None"] as [string, string]]), ...regions.map((r): [string, string] => [r, capital(r)])], shownNow.length === 1 ? shownNow[0] : "", "Region to show", (v) => {
    if (!v) return;
    showRegion(v);
    $("list").querySelector<HTMLElement>("#region select")?.focus();
  });
  return [el("li", { id: "region" }, el("label", {}, "Show the region ", menu))];
}

function list(): void {
  const scans = scansIn(now.traces);
  const rows = rowsNow();
  const ramp = rampNow();
  const group = inGroup();
  // names that take more than two lines and begin alike are shown where they differ
  const names = [...new Set(group.filter((t) => t.scan === undefined).map(nameOfCurve))];
  const short = names.some((n) => n.length > 30) ? menuNames(names) : names;
  const items = group.flatMap((t) => {
      if (t.scan !== undefined) return scans.get(t.scan)![0] === t ? [scanRow(t.scan, scans.get(t.scan)!)] : [];
      // all ways of a curve that runs back have one row
      const ways = waysOf(t);
      if (ways[0] !== t) return [];
      const seen = ways.filter((o) => o.visible).length;
      const named = nameOfCurve(t);
      const li = document.createElement("li");
      li.className = seen ? "" : "off";

      const show = document.createElement("input");
      show.type = "checkbox";
      show.checked = seen > 0;
      show.setAttribute("aria-label", `Plot ${named}`);
      show.onchange = () => {
        for (const o of ways) o.visible = show.checked;
        chooseScale();
        update();
      };

      const color = document.createElement("input");
      color.type = "color";
      color.value = look(ways.find((o) => o.visible) ?? t, ramp).color;
      color.setAttribute("aria-label", `Colour of ${named}`);
      color.oninput = () => {
        for (const o of ways) o.color = color.value;
        also.hidden = !alike.some((o) => o.color !== color.value);
        draw();
      };
      const alike = now.traces.filter((o) => o.scan === undefined && !ways.includes(o) && nameOfCurve(o).trim() === named.trim());
      const also = el("button", { type: "button", className: "quiet", hidden: true, onclick: () => {
        for (const o of alike) o.color = color.value;
        now.unsaved = true;
        update();
      } }, "Also for the other traces of this name");

      const name = nameBox(named, `Name of the trace from ${t.source}`, t.source);
      const ends = ways.map((o) => o.name.slice(nameOfCurve(o).length));
      name.oninput = () => {
        ways.forEach((o, i) => (o.name = name.value + ends[i]));
        drawSoon();
      };
      name.onchange = () => {
        if (renamed(t)) return keeping(update);
        measure.render();
        bars.render();
      };

      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "remove";
      remove.textContent = "\u00d7";
      remove.setAttribute("aria-label", `Remove ${named}`);
      remove.onclick = () => {
        now.traces = now.traces.filter((o) => !ways.includes(o));
        if (!filled() && anything()) setGroup(firstGroup());
        update();
        say(`${named} is removed.`);
      };

      const more = document.createElement("div");
      more.className = "more";
      const kind = t.cells ? el("span", {}, `${t.cells.filter((c) => c.values.length).length} values`) : t.plane || t.dosy ? el("span", { className: "small" }, rich(planeInShort(t))) : t.nmr && !t.xUnitGuessed ? el("span", { className: "small" }, rich(nmrInShort(t))) : choice(kindsFor(t), t.kind, `What ${named} measures`, (v) => {
        // these stand beside curves of another kind, so nothing follows from them for the others
        const beside = v === "irf" || v === "ht" || v === "temp";
        const all = answer("kind", ways, (o) => o.kind === "other" && sameRange(o, t), (o) => asKind(o, v as Kind), (o) => !beside && kindsFor(o).some(([k]) => k === v));
        goAlong(all);
        if (!inGroup().length) setGroup(groupOf(t));
        chooseScale();
        update();
        sayWhere(named, t);
      });
      more.append(kind);
      more.classList.toggle("long", kind instanceof HTMLSelectElement && kind.selectedOptions[0]?.text.length > 11);
      if (ways.length > 1) more.append(partsOf(ways, named));
      if (t.xUnitGuessed) {
        const u = choice(Object.entries(UNIT_NAME), t.xUnit, `Horizontal unit of ${named}`, (v) => {
          const all = answer("unit", ways, (o) => o.xUnitGuessed === true && !o.opened?.unit, (o) => {
            if ((v === "ppm") !== (o.kind === "nmr")) asKind(o, v === "ppm" ? "nmr" : "other");
            else if ((v === "V") !== isElectric(o.kind)) asKind(o, v === "V" ? "cv" : "other");
            else if ((v === "BE") !== isPhoto(o)) asKind(o, v === "BE" ? "xps" : "other");
            else if ((v === "2theta" || v === "q") !== (o.kind === "xrd")) asKind(o, o.kind === "xrd" ? "other" : "xrd");
            o.xUnit = v as XUnit;
            // the menu stays, but it was answered
            if (o.opened) o.opened = { ...o.opened, unit: true };
          });
          goAlong(all);
          setGroup(groupOf(t));
          chooseScale();
          update();
          sayWhere(named, t);
        });
        u.title = "The file doesn't say what the horizontal unit is, so this is a guess.";
        more.append("x in", u);
      }
      if (isElectric(t.kind) && (t.yUnit === "" || t.yUnitSaid)) {
        const u = choice([["", "unknown"], ...Object.keys(GIVEN).map((g): [string, string] => [g, g])], t.yUnitSaid ?? "", `Unit of the current of ${named}`, (v) => {
          answer("current", ways, (o) => isElectric(o.kind) && o.yUnit === "", (o) => sayUnit(o, v));
          update();
        });
        u.title = "The file doesn't say what the current is in.";
        more.append(t.xUnitGuessed ? "and y in" : "current in", u);
      }
      if (t.kind === "xrd" && !t.calculated && radiationOf(t).guessed !== undefined) more.append(...xraysOf(t));
      if (isPhoto(t) && !t.calculated && t.photo?.guessed !== undefined) more.append(...photonsOf(t));
      const open = styling.has(t.id);
      if (!t.plane && !t.dosy) {
        const b = el("button", { type: "button", className: "quiet", onclick: () => {
          if (open) styling.delete(t.id);
          else styling.add(t.id);
          list();
          $("list").querySelector<HTMLElement>(`[data-look="${t.id}"]`)?.focus();
        } }, "Look");
        b.dataset.look = String(t.id);
        b.setAttribute("aria-label", `Look of ${named}: ${t.cells ? "its bars" : "its line"}, points and place`);
        b.setAttribute("aria-expanded", String(open));
        more.append(b);
      }
      more.append(also);

      li.append(show, color, shownName(name, short[names.indexOf(named)]), remove, more);
      if (open) {
        const looks = styleOf(t, lookHost(rows, ways));
        const how = readingOf(t) ? null : readingOf(t, true);
        if (how) looks.append(el("div", { className: "line" }, how));
        li.append(looks);
      }
      const done = inShort(t);
      if (done) {
        const p = document.createElement("p");
        p.className = "small done";
        p.append(rich(capital(done)));
        li.append(p);
      }
      for (const w of new Set(ways.flatMap((o) => [...o.warnings, ...leftOf(o)]))) {
        const p = document.createElement("p");
        p.className = "warn";
        p.append(rich(w));
        li.append(p);
      }
      const how = readingOf(t);
      if (how) li.append(how);
      return [li];
  });
  $("list").replaceChildren(...regionRow(), ...folded(items));
  forAll();
  others();
}

/** What was last said of a trace and went for others too, with the parts of those that it changed as they were before, and the line on the page that says so. */
let also: { question: string; of: Trace; others: Map<Trace, Partial<Trace>>; line: HTMLElement } | undefined;
/** The line is out of date. */
export function forgetAlso(): void {
  also?.line.remove();
  also = undefined;
}

/**
 * Say something of a curve that its file leaves `open`. Others that were opened with it and are as unclear get the same
 * answer if it `fits`, or a series would have to be set one by one, and be scaled as if it were different things until all
 * are. As long as the page says so, another answer goes for them as well. Hands back all that were changed.
 */
function answer(question: string, ways: Trace[], open: (t: Trace) => boolean, change: (t: Trace) => void, fits: (t: Trace) => boolean = () => true): Trace[] {
  const [t] = ways;
  const before = also?.line.isConnected && also.question === question && also.of === t ? also.others : null;
  const found = now.traces.filter((o) => !ways.includes(o) && o.scan === undefined && !o.cells && openedAlike(o, t) && fits(o) && (before ? before.has(o) : open(t) && open(o)));
  const count = new Set(found.map((o) => waysOf(o)[0])).size;
  forgetAlso();
  for (const o of ways) change(o);
  if (!count) return ways;
  const others = new Map(found.map((o) => [o, { ...altered(o, change), ...before?.get(o) }]));
  const made = new Map(found.map((o) => [o, { ...o }]));
  const line = offer(`Also set for the ${count > 1 ? `${count} others that were` : "other one that was"} opened with it.`, "Only this one", async () => {
    also = undefined;
    // one that something else was done to since stays as it is
    const back = found.filter((o) => now.traces.includes(o) && (Object.keys(others.get(o)!) as (keyof Trace)[]).every((k) => o[k] === made.get(o)![k]));
    for (const o of back) Object.assign(o, others.get(o));
    goAlong(back);
    chooseScale();
    update();
  });
  also = { question, of: t, others, line };
  return [...ways, ...found];
}

/** Change a trace, and hand back the parts of it that are others now, as they were. */
function altered(t: Trace, change: (t: Trace) => void): Partial<Trace> {
  const was = { ...t };
  change(t);
  const all = new Set([...Object.keys(was), ...Object.keys(t)]) as Set<keyof Trace>;
  return Object.fromEntries([...all].filter((k) => was[k] !== t[k]).map((k) => [k, was[k]]));
}

/** So many traces that aren't plotted are folded away in a list that is longer than this. */
const [FOLDED, LONG] = [6, 14];
let unfolded = false;
/** Traces that aren't on the figure would hide the others in a long list, so they go to its end behind one line. */
function folded(items: HTMLElement[]): HTMLElement[] {
  const off = items.filter((li) => li.classList.contains("off"));
  if (off.length < FOLDED || items.length <= LONG) return items;
  const box = el("details", { open: unfolded }, el("summary", {}, `${off.length} more that aren\u2019t plotted`), el("ul", { className: "items" }, ...off));
  box.ontoggle = () => (unfolded = box.open);
  return [...items.filter((li) => !off.includes(li)), el("li", { className: "folded" }, box)];
}

/** Which cycles of a curve are on the figure, or which of its two ways. */
function partsOf(ways: Trace[], named: string): HTMLElement {
  const cycles = [...new Set(ways.flatMap((o) => o.cycle ?? []))];
  const by: [string, string, (t: Trace) => boolean][] =
    cycles.length > 1
      ? [["all", `All ${cycles.length} cycles`, () => true], ["later", "All but the first", (t) => t.cycle !== cycles[0]], ...cycles.map((c): (typeof by)[number] => [String(c), `Cycle ${c}`, (t) => t.cycle === c])]
      : ways.length === 2
        ? [["all", "Both ways", () => true], ["0", ways[0].down ? "Down only" : "Up only", (t) => t === ways[0]], ["1", ways[1].down ? "Down only" : "Up only", (t) => t === ways[1]]]
        : [["all", "All of it", () => true], ...ways.map((w, i): (typeof by)[number] => [String(i), `Sweep ${i + 1}`, (t) => t === w])];
  const shows = by.find(([, , is]) => ways.every((t) => t.visible === is(t)));
  const none = ways.every((t) => !t.visible);
  const some = shows || none ? [] : [["some", "Some of it"] as [string, string]];
  return choice([...some, ...by.map(([v, text]): [string, string] => [v, text])], none ? "all" : (shows?.[0] ?? "some"), `Part of ${named} to plot`, (v) => {
    const is = by.find(([k]) => k === v)?.[2];
    if (!is) return;
    for (const t of ways) t.visible = is(t);
    now.unsaved = true;
    chooseScale();
    update();
  });
}

/** What a trace can be said to measure. An impedance is of no use without its frequencies, and a battery without its current. */
export const kindsFor = (t: Trace): [string, string][] => Object.entries(KIND_NAME).filter(([k]) => (k !== "eis" || t.hertz !== undefined) && (k !== "bat" || t.cycling !== undefined));

/** The unit of a time in the title of an axis: "Time (s)", "t / h" or "Minutes". */
const TIME = /(^|[([/,_\s])(?:(s|secs?|seconds?)|(h|hrs?|hours?)|mins?|minutes?)(\.?\s*[)\]]?\s*)$/i;

/** Times of a run or of an oven are in minutes. The title changes along with the numbers, or they would be converted again the next time. */
function inMinutes(t: Trace, unit: "min" | "mins"): void {
  const said = TIME.exec(t.xTitle ?? "");
  if (said?.[2] || said?.[3]) {
    rescale(t, said[2] ? 1 / 60 : 60);
    t.xTitle = t.xTitle!.replace(TIME, "$1min$4");
  }
  [t.xUnit, t.xUnitGuessed] = [unit, said ? undefined : true];
}

/** Say what a trace measures. A list of shifts and heights becomes an NMR spectrum, or stops being one. */
export function asKind(t: Trace, kind: Kind): void {
  if (kind === "eis" && t.kind === "eis") return;
  if (kind === "eis") {
    // the frequencies belong to the readings as they were recorded
    if (t.prep) setPrep(t, {});
    const dense = /cm/.test(t.yTitle ?? "");
    [t.kind, t.xUnit, t.yUnit, t.xUnitGuessed, t.xTitle, t.yTitle] = ["eis", "ohm", dense ? "ohm cm2" : "ohm", undefined, undefined, undefined];
    return;
  }
  if (t.kind === "eis") {
    const u = t.yUnit === "ohm cm2" ? "\u03a9 cm^{2}" : "\u03a9";
    if (t.prep) setPrep(t, {});
    [t.kind, t.xUnit, t.yUnit, t.xUnitGuessed, t.xTitle, t.yTitle] = ["other", "other", "", true, `Z\u2032 (${u})`, `\u2212Z\u2033 (${u})`];
    if (kind === "other") return;
  }
  if (kind === "bat" || t.kind === "bat") {
    if (t.prep) setPrep(t, {});
    if (t.xUnit === "min" || t.xUnit === "mins") rescale(t, 1 / 60);
    [t.xUnit, t.xUnitGuessed, t.xTitle, t.yTitle] = kind === "bat" ? ["h", undefined, undefined, undefined] : ["other", true, X_LABEL.h, "Cell voltage (V)"];
  }
  if (kind === "nmr" && !t.nmr && t.x.length > 15) {
    // whatever was done to it before is part of it now
    [t.raw, t.prep, t.errors, t.called] = [undefined, undefined, undefined, undefined];
    t.nmr = asNmr(t.x, t.y);
    [t.x, t.xUnit, t.xUnitGuessed] = [t.nmr.made!.x, "ppm", true];
  } else if (kind === "chrom" && t.xUnit !== "min") {
    inMinutes(t, "min");
    [t.nmr, t.yUnit] = [undefined, t.yUnit || detectorUnit(t.yTitle ?? "")];
  } else if (kind === "xps" && t.kind !== "xps") {
    [t.nmr, t.xUnit, t.xUnitGuessed, t.photo] = [undefined, "BE", true, t.photo ?? { guessed: true }];
  } else if (t.kind === "xps" && kind !== "xps") {
    if (t.prep?.charge) setPrep(t, { ...t.prep, charge: undefined });
    [t.xUnit, t.xUnitGuessed, t.xTitle] = ["other", true, X_LABEL.BE];
  } else if (isElectric(kind) && !isElectric(t.kind)) {
    // the titles may say which units the numbers are in
    const said = asElectric({ ...t, kind: "other", xUnit: "other" });
    if (isElectric(said.kind)) {
      const by = (a: Float64Array, b: Float64Array) => a.findIndex((v, i) => v !== 0 && Number.isFinite(b[i]));
      const [i, j] = [by(t.x, said.x), by(t.y, said.y)];
      rescale(t, i < 0 ? 1 : said.x[i] / t.x[i], j < 0 ? 1 : said.y[j] / t.y[j]);
      [t.yUnit, t.recorded] = [said.yUnit, said.recorded];
    } else t.yUnit = "";
    [t.nmr, t.xUnit, t.xUnitGuessed, t.xTitle, t.yTitle] = [undefined, "V", !isElectric(said.kind) || undefined, undefined, undefined];
  } else if (!isElectric(kind) && isElectric(t.kind)) {
    if (t.yUnitSaid) sayUnit(t, "");
    [t.xTitle, t.yTitle] = ["Potential (V)", t.yUnit ? `Current (${t.yUnit === "A" ? "A" : "A cm^{\u22122}"})` : "Current"];
    [t.xUnit, t.xUnitGuessed, t.yUnit] = ["other", true, ""];
  } else if (isThermal(kind) && !isThermal(t.kind)) {
    const known = isHeat(t.xUnit) || t.xUnit === "mins";
    if (kind === "temp" || (!known && TIME.test(t.xTitle ?? ""))) inMinutes(t, "mins");
    else if (!known) [t.xUnit, t.xUnitGuessed] = [t.x[0] > 250 ? "K" : "C", true];
    if (kind === "dsc") t.yUnit = /W\s*\/\s*g|W.?g\^?\{?[-\u2212\u207b]/.test(t.yTitle ?? "") ? "W/g" : /mW/.test(t.yTitle ?? "") ? "mW" : t.yUnit;
    t.nmr = undefined;
  } else if (isSizing(kind) && t.kind !== kind) {
    Object.assign(t, asParticles(t, kind));
    t.xTitle = X_LABEL[t.xUnit];
    if (t.raw) [t.raw, t.prep] = [undefined, undefined];
    t.nmr = undefined;
  } else if (isSorption(kind) && !isSorption(t.kind)) {
    Object.assign(t, asIsotherm(t));
    [t.raw, t.prep, t.nmr] = [undefined, undefined, undefined];
  } else if (isSorption(t.kind) && !isSorption(kind)) {
    [t.xTitle, t.yTitle] = [X_LABEL[t.xUnit], yLabel(["iso"], "none", false, [t.yUnit])];
    [t.xUnit, t.xUnitGuessed, t.yUnit] = ["other", true, ""];
  } else if (isSizing(t.kind) && !isSizing(kind)) [t.xUnit, t.xUnitGuessed, t.yUnit] = ["other", true, ""];
  else if (!isThermal(kind) && isThermal(t.kind) && kind !== "other") [t.xUnit, t.xUnitGuessed] = ["other", true];
  else if (kind !== "chrom" && t.kind === "chrom") [t.xUnit, t.xUnitGuessed] = ["other", true];
  else if (kind !== "nmr" && t.kind === "nmr") [t.nmr, t.xUnit, t.xUnitGuessed] = [undefined, "other", true];
  else if (kind === "nmr" && !t.nmr) return;
  // a response has no colour of its own
  if (kind === "irf") t.slot = undefined;
  t.kind = kind;
  // a blank was measured in the same way as its trace, whatever that is called now
  const blank = t.prep?.blank;
  if (blank) setPrep(t, { ...t.prep, blank: { ...blank, kind, yUnit: t.yUnit } });
}

/** The rows of the kind at hand in the list. A scan is one. */
const rowsNow = () => rowsOf(inGroup());
function rowsOf(list: Trace[]): Trace[][] {
  const rows: Trace[][] = [];
  for (const t of list) {
    const mates = t.scan === undefined && t.loop === undefined ? undefined : rows.find((r) => r[0].scan === t.scan && r[0].loop === t.loop);
    if (mates) mates.push(t);
    else rows.push([t]);
  }
  return rows;
}

/**
 * These rows in order, or null if they are. Those of one kind change places among themselves, so that emission stays
 * behind absorption. `Sure` leaves rows alone that are no series.
 */
function ordered(rows: Trace[][], sure = false): Trace[][] | null {
  const next = [...rows];
  for (const kind of new Set(rows.map((r) => r[0].kind))) {
    const at = rows.flatMap((r, i) => (r[0].kind === kind ? [i] : []));
    inOrder(at.map((i) => rows[i][0].scan ?? nameOfCurve(rows[i][0])), sure)?.forEach((from, k) => (next[at[k]] = rows[at[from]]));
  }
  return next.some((r, i) => r !== rows[i]) ? next : null;
}
/** Traces get this order in the list. All others keep their places. */
function place(rows: Trace[][]): void {
  const next = rows.flat();
  const mine = new Set(next);
  now.traces = now.traces.map((o) => (mine.has(o) ? next.shift()! : o));
}

/** Files that are opened together come in the order of Windows, with 10 min after 1 h. A series among them is put in order. */
export function placeSeries(fresh: Trace[]): void {
  for (const g of new Set(fresh.map(groupOf))) {
    const next = ordered(rowsOf(fresh.filter((t) => groupOf(t) === g)), true);
    if (!next) continue;
    place(next);
    // nobody has seen their colours yet
    for (const t of next.flat()) t.slot = undefined;
  }
}

/** What can be done to all traces of the tab at once, where there are a few of them. */
function forAll(): void {
  // beside the whole figure stands a list of its panels
  const rows = now.whole || isPlane(now.group) ? [] : rowsNow();
  $("untick").hidden = rows.length < 3;
  $("untick").textContent = shown().length ? "Untick all" : "Tick all";
  $("sort").hidden = rows.length < 3 || !ordered(rows);
}
$("untick").onclick = () => {
  const on = !shown().length;
  for (const t of inGroup()) t.visible = on;
  chooseScale();
  now.unsaved = true;
  update();
};
$("sort").onclick = () => {
  place(ordered(rowsNow()) ?? []);
  now.unsaved = true;
  update();
  $("list").querySelector("input")?.focus(); // the button is gone now
};

const lookHost = (rows: Trace[][], ways: Trace[]) => ({
  width: () => tidyNumber(thinLine() ?? Number(input("line").value)),
  redraw() {
    now.unsaved = true;
    for (const o of ways) o.style = ways[0].style;
    draw();
  },
  update() {
    now.unsaved = true;
    for (const o of ways) [o.style, o.color] = [ways[0].style, ways[0].color];
    update();
  },
  bars: () => !["points", "line"].includes(val("bars-as")),
  right: (t: Trace) => (!t.visible || (now.group === BARS ? isStack(val("bars-as") as BarStyle) : ownView()) || shown().length < 2 ? null : rightOf(t)),
  toRight(_: Trace, right: boolean) {
    now.onRight = new Set([...now.onRight].filter((id) => !ways.some((o) => o.id === id)));
    // when all are on the right, there is one axis, and this one goes to the other side of it
    if (!right && !shown().some(rightOf)) now.onRight = new Set([...now.onRight].filter((id) => !shown().some((o) => o.id === id)));
    if (right) for (const o of ways) now.onRight.add(o.id);
    chooseScale();
    now.unsaved = true;
    update();
  },
  can: (t: Trace, by: -1 | 1) => rows[rows.findIndex((r) => r[0] === t) + by] !== undefined,
  move(t: Trace, by: -1 | 1) {
    const i = rows.findIndex((r) => r[0] === t);
    place(rows.map((r, k) => (k === i ? rows[i + by] : k === i + by ? rows[i] : r)));
    now.unsaved = true;
    update();
    $("list").querySelector<HTMLElement>(`[data-step="${t.id} ${by}"]:enabled, [data-step="${t.id} ${-by}"]`)?.focus();
  },
});

/** Which X-rays knocked the electrons out, where the file doesn't say. The other traces of the file were made with the same. */
function photonsOf(t: Trace): (Node | string)[] {
  // what is chosen for one file goes for the others that nothing was chosen for yet, since they are mostly from the same instrument
  const set = (photon: number) => {
    for (const o of now.traces) {
      if (!isPhoto(o) || o.photo?.guessed === undefined || (o.source !== t.source && !o.photo.guessed)) continue;
      const by = o.photo.kinetic ? photon - photonOf(o) : 0;
      o.photo = { ...o.photo, photon, guessed: false };
      const moved = (x: Float64Array) => x.map((v) => Number((v + by).toFixed(5)));
      if (by && o.raw) {
        o.raw = { ...o.raw, x: moved(o.raw.x) };
        setPrep(o, o.prep ?? {});
      } else if (by) o.x = moved(o.x);
    }
    now.unsaved = true;
    update();
  };
  const photon = photonOf(t);
  const name = photonName(photon);
  const c = choice([...PHOTONS.map(([n]): [string, string] => [n, n]), ["", "Other"]], name ?? "", `X-rays that ${t.name} was made with`, (v) => set(PHOTONS.find(([n]) => n === v)?.[1] ?? 1000));
  c.title = "The file doesn\u2019t say which X-rays were used, so aluminium was assumed.";
  if (name) return [c];
  const energy = el("input", { type: "number", min: "10", max: "20000", step: "any", value: String(photon) });
  energy.setAttribute("aria-label", `Energy of the X-rays for ${t.name}, in eV`);
  energy.onchange = () => Number(energy.value) >= 10 && Number(energy.value) <= 20000 && set(Number(energy.value));
  return [c, energy, "eV"];
}

/** Which X-rays a pattern was made with, where the file doesn't say. */
function xraysOf(t: Trace): (Node | string)[] {
  const { tube, first, second } = radiationOf(t);
  const set = (r: Trace["radiation"]) => {
    t.radiation = { ...r!, guessed: false };
    now.unsaved = true;
    update();
  };
  // the tubes that monochromators for Kα₁ are sold for
  const all = TUBES.flatMap((k): [string, string][] => [[k, `${k} K\u03b1`], ...(["Co", "Cu", "Mo"].includes(k) ? [[`${k} 1`, `${k} K\u03b1\u2081 only`] as [string, string]] : [])]);
  const c = choice([...all, ["", "Other"]], tube && !second ? `${tube} 1` : (tube ?? ""), `X-rays that ${t.name} was made with`, (v) => {
    const [name, one] = v.split(" ");
    set(v ? { ...RADIATION[name as (typeof TUBES)[number]], ...(one && { second: undefined }) } : { first });
  });
  c.title = "The file doesn't say which X-rays were used, so both K\u03b1 lines of copper were assumed. Behind a monochromator for K\u03b1\u2081 there is only one.";
  if (tube) return [c];
  const wave = el("input", { type: "number", min: "0.1", max: "10", step: "any", value: String(first) });
  wave.setAttribute("aria-label", `Wavelength for ${t.name}, in \u00e5ngstr\u00f6m`);
  wave.onchange = () => Number(wave.value) > 0.05 && Number(wave.value) < 20 && set({ first: Number(wave.value) });
  return [c, wave, "\u00c5"];
}
