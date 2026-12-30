/** The tabs, and which controls there are for what is on the figure. */

import { type BarStyle, isStack } from "../core/bars";
import type { XUnit } from "../core/types";
import { convertX, isAngle, isHeat, isNmr, isOhm, isPhoton, isTime, isWide } from "../core/units";
import { axisName } from "../core/series";
import { isSorption } from "../core/adsorption";
import { isMeasured } from "../core/currents";
import { isGrey } from "../core/palette";
import { segment, segments } from "./dom";
import { isPlane } from "./planes";
import { nameOfCurve, offersAbove, setGroup } from "./figure";
import { groupsNow, update } from "./list";
import { $, BAR_CONTROLS, BARS, beside, groupName, IMAGE, inGroup, input, now, OHM, OHM_CONTROLS, select, several, shown, tidyNumber, UNIT_NAME, VOLTS } from "./now";
import { spread } from "./opening";
import { acrossLog, AXIS_OF, canAcross, chooseScale, clash, heats, isStyle, makeWay, ownView, restore, split, stacked, waveNow, waysOf } from "./scale";
import { impedances, measure, micrographs, past, planes } from "./tools";
import { sayThin } from "./styling";

export function tabs(): void {
  const groups = [...groupsNow(), ...(micrographs.count() ? [IMAGE] : [])];
  $("tabs").hidden = groups.length < 2;
  segments($("tabs"), groups.map((g) => [g, groupName(g)]), now.group, toTab);
  tabInView();
}

/** More kinds of data than fit in the line can be pushed sideways. The chosen one is always in view, and an edge that has more behind it fades. */
let reached = "";
function tabInView(): void {
  const line = $("tabs");
  const on = line.querySelector<HTMLElement>('[aria-pressed="true"]');
  if (!line.offsetWidth) reached = "";
  // only when another one was chosen, or whoever looks for one further along would be taken back
  else if (on && on.dataset.key !== reached) {
    reached = on.dataset.key!;
    line.scrollLeft = on.offsetLeft - line.offsetLeft - (line.clientWidth - on.offsetWidth) / 2;
  }
  fade();
}
function fade(): void {
  const line = $("tabs");
  const [from, to] = [line.scrollLeft > 4, line.scrollLeft + line.clientWidth < line.scrollWidth - 4];
  line.dataset.more = [from && "left", to && "right"].filter(Boolean).join(" ");
}
$("tabs").addEventListener("scroll", fade, { passive: true });
// in a window of another size, the chosen one can have come to lie outside
new ResizeObserver(() => {
  reached = "";
  tabInView();
}).observe($("tabs"));
// the wheel of a mouse only turns up and down, and at the end of the line it moves the page again
$("tabs").addEventListener("wheel", (e) => {
  const line = $("tabs");
  const left = e.deltaY < 0 ? line.scrollLeft : line.scrollWidth - line.clientWidth - line.scrollLeft;
  if (e.deltaX || e.shiftKey || e.ctrlKey || left < 1) return;
  e.preventDefault();
  line.scrollLeft += e.deltaY;
}, { passive: false });

export function toTab(g: string): void {
  // in a figure of several panels, the tab is what this one shows of it
  if (several()) turnTo(g);
  else past.showing(() => turnTo(g));
}

function turnTo(g: string): void {
  setGroup(g, true);
  // a new panel has only one kind of traces on it, and an empty plot of the others helps nobody
  const own = several() && !shown().length ? inGroup().filter((t, i) => i === 0 || !(t.hidden || t.plane || t.dosy)) : [];
  for (const t of own) t.visible = true;
  chooseScale();
  spread(own);
  update();
}

export function controls(): void {
  makeWay();
  let own = ownView();
  // this tool only sets the axis while it has something to plot
  if (now.kept && (measure.tool() === "series" || measure.tool() === "rates")) now.unit = own ? "other" : now.kept.unit;
  // without its own plot, this figure has the isotherms again
  if (!measure.view() && AXIS_OF[measure.tool() ?? ""]) {
    restore();
    own = ownView();
  }
  const flat = own?.map !== undefined || own?.scene !== undefined;
  // a map needs several spectra, and without them the figure stays as it was
  const style = measure.canMap() ? measure.mapStyle() : null;
  if (style) select("marks").value = style;
  else if (isStyle(select("marks").value)) select("marks").value = "auto";
  for (const o of select("marks").options) if (isStyle(o.value)) o.hidden = o.disabled = !style && !measure.canMap();
  $("l-legend").hidden = flat;
  const photon = isPhoton(now.unit);
  const units: XUnit[] = photon ? (now.group === "infrared" ? ["cm-1", "nm", "eV"] : ["nm", "eV", "cm-1"]) : isTime(now.unit) ? ["ns", "us", "ms"] : isAngle(now.unit) ? ["2theta", "q"] : isHeat(now.unit) ? ["C", "K"] : isOhm(now.unit) ? ["ohm", "Hz"] : [];
  /** Impedance spectra as they are, and not a plot that a tool made of them. */
  const ohms = now.group === OHM && !measure.view();
  $("f-unit").hidden = !units.length || ((own?.ownUnit ?? false) && !ohms);
  document.querySelector("#f-unit legend")!.textContent = flat ? "Axes" : ohms ? "Plot" : "Horizontal axis";
  $("l-norm").hidden = own !== null;
  $("l-strip").hidden = !photon || now.group === "infrared" || (own?.ownUnit ?? false) || flat;
  $("l-as").hidden = now.group !== "infrared" || own !== null;
  $("l-amps").hidden = now.group !== VOLTS || own !== null || now.normalise !== "none" || !shown().some(isMeasured);
  $("l-exo").hidden = !heats().length;
  $("l-flat").hidden = (now.group !== "infrared" && now.group !== "xrd") || own !== null;
  $("l-marks").hidden = now.group === IMAGE || (own !== null && !flat && !ohms);
  for (const id of OHM_CONTROLS) $(id).closest("label")!.hidden = !ohms || !impedances.inPlane();
  $("l-colors").hidden = now.group === IMAGE || flat;
  const maps = isPlane(now.group);
  planes.controls();
  if (maps) {
    $("f-plane").hidden ||= own?.plane === undefined;
    if (own?.plane) $("l-legend").hidden = !(own.plane.sets.length > 1 || own.plane.sets[0].signs);
    $("l-colors").hidden = $("l-marks").hidden = true;
  }
  const names = now.traces.filter((t) => t.scan === undefined && !isGrey(t) && waysOf(t)[0] === t).map(nameOfCurve);
  $("l-by-name").hidden = $("l-colors").hidden || new Set(names).size === names.length;
  // only for work that came with them, and as long as it is being ticked or unticked
  $("l-old-colors").hidden = !input("old-colors").checked && document.activeElement !== input("old-colors");
  sayThin();
  $("l-stack").hidden = own !== null || shown().length < 2 || input("log").checked;
  $("l-spacing").hidden = !stacked();
  const shifts = isNmr(now.group);
  $("l-log").hidden = now.group === "infrared" || flat || shifts || maps || now.group === OHM;
  $("l-xlog").hidden = !canAcross() || (own !== null && (!own.xLog || own.unit !== undefined));
  $("l-taken").hidden = own !== null || now.normalise !== "none" || !shown().some((t) => isSorption(t.kind));
  $("l-tall").hidden = !shifts || own !== null;
  if (shifts) input("log").checked = false;
  if (units.length) {
    $("unit").replaceChildren(
      ...units.map((u) =>
        segment(UNIT_NAME[u], u === now.unit, () => {
          if (u === now.unit) return;
          if (ohms) {
            // these are two plots of the same readings, and share neither an axis nor its title
            [now.unit, now.range] = [u, undefined];
            input("xlog").checked = isWide(u);
            for (const id of ["xlabel", "ylabel", "rlabel", "xstep", "ystep"]) input(id).value = "";
            now.unsaved = true;
            return update();
          }
          const wave = waveNow();
          const move = (v: number) => convertX(v, now.unit, u, wave);
          if (now.range) now.range = [move(now.range[0]), move(now.range[1])].sort((a, b) => a - b) as [number, number];
          const at = input("at");
          if (at.value !== "" && Number(at.value) > 0) at.value = tidyNumber(move(Number(at.value)));
          // the scale along the top takes over the unit that the axis had
          if (input("above").value === u) input("above").value = now.unit;
          input("xstep").value = "";
          now.unit = u;
          update();
        }),
      ),
    );
  }
  $("l-jacobian").hidden = !photon || own !== null || !shown().some((t) => t.kind === "emission" && t.xUnit !== now.unit);
  select("norm").value = now.normalise;
  const bands = [...select("norm").options].find((o) => o.value === "band")!;
  bands.hidden = bands.disabled = now.normalise !== "band" && !(now.group === "photon" && shown().some((t) => t.kind === "absorption"));
  $("l-columns").hidden = $("l-letters").hidden = !(beside() > 1);
  const two = split() || (ohms && own?.right !== undefined);
  const bars = now.group === BARS;
  for (const id of BAR_CONTROLS) $(id).closest("label")!.hidden = !bars;
  if (bars) {
    const stack = isStack(select("bars-as").value as BarStyle);
    $("bars-each").closest("label")!.hidden = shown().length !== 1 || ["points", "line"].includes(select("bars-as").value);
    $("bars-dots").closest("label")!.hidden = stack || !shown().some((t) => t.cells?.some((c) => c.values.length > 1));
    $("l-log").hidden = stack;
    if (stack) input("log").checked = false;
  }
  $("l-range").hidden = bars || own?.unit !== undefined;
  const upright = own?.scene !== undefined || now.group === IMAGE || own?.plane !== undefined;
  $("f-heights").hidden = own?.yRange !== undefined || flat || now.group === IMAGE;
  $("l-right").hidden = $("l-rlabel").hidden = $("l-tint").hidden = !two;
  if (ohms) $("l-tint").hidden = true;
  const apart = $("two-axes");
  apart.hidden = (own !== null && !bars) || (bars && isStack(select("bars-as").value as BarStyle)) || !(two || (now.group !== "infrared" && clash()));
  apart.textContent = two ? "Use one vertical axis" : "Use two vertical axes";
  const offered = own?.ownUnit || flat ? [] : offersAbove();
  if (!own && select("above").value && !offered.includes(select("above").value)) select("above").value = "";
  $("l-above").hidden = !offered.length;
  for (const o of select("above").options) o.hidden = o.disabled = o.value !== "" && !offered.includes(o.value);
  $("l-gap").hidden = own !== null || now.group === IMAGE;
  $("l-frame").hidden = upright;
  input("grid").parentElement!.hidden = (upright && !maps) || flat;
  for (const id of ["xstep", "ystep"]) input(id).parentElement!.hidden = (upright && !maps) || (id === "xstep" && (bars || acrossLog()));
  $("l-at").hidden = now.normalise !== "at" || own !== null;
  $("at-label").textContent = `Position (${isWide(now.unit) ? axisName(now.unit) : UNIT_NAME[now.unit]})`;
}
