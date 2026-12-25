import { drawStructure, type Structure } from "../core/structure";
import { slot } from "../core/palette";
import type { Spectrum } from "../core/types";
import { isWide } from "../core/units";
import type { Collection, Offer, OfferSet } from "../readers/sets";
import { el, rich } from "./dom";

/* Projects, workbooks and drawings can hold hundreds of things. These two windows ask which to take. */

const dialog = () => document.getElementById("choose") as HTMLDialogElement;

/** Show a form in the window. Resolves true when it is sent, and false when it is closed in any other way. */
function ask(form: HTMLFormElement, focus: HTMLElement): Promise<boolean> {
  const d = dialog();
  return new Promise((done) => {
    let sent = false;
    form.onsubmit = () => {
      sent = true;
    };
    d.onclose = () => {
      d.replaceChildren();
      done(sent);
    };
    d.replaceChildren(form);
    d.showModal();
    focus.focus();
  });
}

const cancel = () => el("button", { type: "button", className: "quiet", onclick: () => dialog().close() }, "Cancel");
const flat = (s: string) => s.replace(/[_^]\{([^{}]*)\}/g, "$1");

/** Ask which traces of a project or workbook to plot. Resolves with none when the user cancels. */
export async function chooseTraces(file: string, { sets }: Collection): Promise<Spectrum[]> {
  const chosen = new Set(sets.flatMap((s) => s.offers.filter((o) => o.first)));
  const read = new Map<Offer, Spectrum>();
  const get = (o: Offer) => read.get(o) ?? read.set(o, o.read()).get(o)!;
  let open: OfferSet = sets[0];
  let over: Offer | null = null;

  const parts = sets.every((s) => s.kind === "part");
  const find = parts ? "Find a sample" : "Find a sample, graph or sheet";
  const search = el("input", { type: "search", placeholder: find });
  search.setAttribute("aria-label", find);
  const places = el("select", { size: 12 });
  places.setAttribute("aria-label", parts ? "What is in this file" : "Graphs and sheets in this file");
  const title = el("h3", {});
  const every = el("input", { type: "checkbox" });
  const everyText = el("span", {});
  const list = el("ul", {});
  const preview = el("div", { className: "preview" });
  const take = el("button", { type: "submit", className: "primary" });

  const wanted = () => search.value.trim().toLowerCase();
  const says = (s: string) => flat(s).toLowerCase().includes(wanted());
  const named = (s: OfferSet) => says(s.title) || says(s.about);
  /** The traces to list: all of a graph or sheet that was looked for itself, or those that were. */
  const within = (s: OfferSet) => (named(s) ? s.offers : s.offers.filter((o) => says(o.name)));

  function showPlaces(): void {
    const found = sets.filter((s) => within(s).length);
    const group = (kind: OfferSet["kind"], label: string) => {
      const some = found.filter((s) => s.kind === kind);
      return some.length ? [el("optgroup", { label: kind === "part" ? label : `${label} (${some.length})` }, ...some.map((s) => new Option(`${flat(s.title)}${s.about ? `: ${flat(s.about)}` : ""} (${s.offers.length})`, String(sets.indexOf(s)), false, s === open)))] : [];
    };
    places.replaceChildren(...group("graph", "Graphs"), ...group("sheet", "Sheets"), ...group("part", "In this file"));
    if (found.length && !found.includes(open)) {
      open = found[0];
      places.value = String(sets.indexOf(open));
    }
    showOffers();
  }

  function showOffers(): void {
    over = null;
    const some = within(open);
    title.replaceChildren(rich(some.length ? open.title : "Nothing found"));
    list.replaceChildren(
      ...some.map((o) => {
        const box = el("input", { type: "checkbox", checked: chosen.has(o) });
        box.onchange = () => {
          if (box.checked) chosen.add(o);
          else chosen.delete(o);
          tell();
        };
        const row = el("li", {}, el("label", { className: "check" }, box, el("span", {}, rich(o.name))), el("span", { className: "small" }, [`${o.points} ${open.bars ? "values" : "points"}`, o.detail].filter(Boolean).join(", ")));
        const look = (on: Offer | null) => () => {
          over = on;
          draw();
        };
        row.onpointerenter = look(o);
        row.onpointerleave = look(null);
        box.onfocus = look(o);
        box.onblur = look(null);
        return row;
      }),
    );
    list.scrollTop = 0;
    tell();
  }

  function tell(): void {
    const some = within(open);
    const on = some.filter((o) => chosen.has(o)).length;
    every.checked = on > 0 && on === some.length;
    every.indeterminate = on > 0 && on < some.length;
    every.disabled = !some.length;
    everyText.textContent = `All ${some.length}`;
    take.disabled = !chosen.size;
    const bars = sets.some((s) => s.bars && s.offers.some((o) => chosen.has(o)));
    take.textContent = chosen.size ? `Plot ${chosen.size} ${bars ? "series" : chosen.size === 1 ? "trace" : "traces"}` : "Plot";
    draw();
  }

  /** The ticked traces of this graph or sheet, or the first few, each scaled to its own height. */
  function draw(): void {
    const some = within(open);
    const ticked = some.filter((o) => chosen.has(o));
    const plotted = new Set((ticked.length ? ticked : some).slice(0, 12));
    if (over) plotted.add(over);
    const traces = [...plotted].map((o) => [o, get(o)] as const).filter(([, s]) => s.x.length > 1);
    // sizes and delays run over several powers of ten
    const wide = traces.length > 0 && traces.every(([, s]) => isWide(s.xUnit));
    const along = wide ? Math.log : (v: number) => v;
    const first = (x: ArrayLike<number>) => along(wide ? (Array.from(x).find((v) => v > 0) ?? 1) : x[0]);
    const [lo, hi] = [Math.min(...traces.map(([, s]) => first(s.x))), Math.max(...traces.map(([, s]) => along(s.x[s.x.length - 1])))];
    const lines = traces.map(([o, s], i) => {
      let [low, high] = [Infinity, -Infinity];
      for (const v of s.y) if (Number.isFinite(v)) [low, high] = [Math.min(low, v), Math.max(high, v)];
      // of many readings, the lowest and the highest in each piece are drawn, so that no narrow line is lost
      const step = Math.max(1, Math.floor(s.x.length / 500));
      const points: string[] = [];
      const add = (k: number) => {
        const x = (600 * (along(s.x[k]) - lo)) / (hi - lo || 1);
        points.push(`${(s.xUnit === "ppm" ? 600 - x : x).toFixed(1)},${(136 - (132 * (s.y[k] - low)) / (high - low || 1)).toFixed(1)}`);
      };
      for (let k = 0; k < s.x.length; k += step) {
        let [a, b] = [-1, -1];
        for (let j = k; j < Math.min(k + step, s.x.length); j++) {
          if (!Number.isFinite(s.y[j]) || (wide && !(s.x[j] > 0))) continue;
          if (a < 0 || s.y[j] < s.y[a]) a = j;
          if (b < 0 || s.y[j] > s.y[b]) b = j;
        }
        if (a >= 0) for (const j of a === b ? [a] : [Math.min(a, b), Math.max(a, b)]) add(j);
      }
      const dim = over && o !== over;
      if (open.bars) {
        const [floor, top] = [Math.min(0, low), Math.max(0, high)];
        const at = (v: number) => 136 - (132 * (v - floor)) / (top - floor || 1);
        const each = 600 / s.x.length;
        return Array.from(s.y, (v, k) => (Number.isFinite(v) ? `<rect x="${(each * (k + 0.15 + (0.7 * i) / traces.length)).toFixed(1)}" y="${Math.min(at(v), at(0)).toFixed(1)}" width="${((each * 0.65) / traces.length).toFixed(1)}" height="${Math.abs(at(v) - at(0)).toFixed(1)}" fill="${slot(i).color}" opacity="${dim ? 0.25 : 1}"/>` : "")).join("");
      }
      return `<polyline points="${points.join(" ")}" fill="none" stroke="${slot(i).color}" stroke-width="${o === over ? 2.5 : 1.5}" opacity="${dim ? 0.25 : 1}" vector-effect="non-scaling-stroke"/>`;
    });
    preview.innerHTML = `<svg viewBox="0 0 600 140" preserveAspectRatio="none" aria-hidden="true">${lines.join("")}</svg>`; // numbers only
  }

  search.oninput = showPlaces;
  search.onkeydown = (e) => {
    if (e.key === "Enter") e.preventDefault();
    if (e.key === "ArrowDown") places.focus();
  };
  places.onchange = () => {
    open = sets[Number(places.value)];
    showOffers();
  };
  every.onchange = () => {
    for (const o of within(open)) {
      if (every.checked) chosen.add(o);
      else chosen.delete(o);
    }
    showOffers();
  };

  const form = el(
    "form",
    { method: "dialog" },
    el("h2", { id: "h-choose" }, `Choose what to plot from ${file}`),
    el(
      "div",
      { className: "choice" },
      el("div", { className: "places" }, search, places),
      el("div", { className: "offers" }, el("div", { className: "row head" }, title, el("label", { className: "check" }, every, everyText)), list, preview, el("p", { className: "small" }, "In this preview each is scaled to its own height.")),
    ),
    el("div", { className: "row end" }, cancel(), take),
  );
  showPlaces();
  return (await ask(form, search)) ? sets.flatMap((s) => s.offers).filter((o) => chosen.has(o)).map(get) : [];
}

/** Ask which molecules of a drawing to take, by their place in the list. */
export async function chooseMolecules(file: string, molecules: { name: string; structure: Structure }[], one: boolean): Promise<number[]> {
  const boxes = molecules.map(() => el("input", { type: one ? "radio" : "checkbox", name: "molecule" }));
  const take = el("button", { type: "submit", className: "primary", disabled: true }, "Use it");
  const count = () => boxes.filter((b) => b.checked).length;
  const cards = molecules.map((m, i) => {
    const d = drawStructure(m.structure, 9);
    const picture = el("span", { className: "picture" });
    picture.innerHTML = `<svg viewBox="${-2} ${-2} ${d.width + 4} ${d.height + 4}" width="${Math.min(d.width + 4, 260)}" aria-hidden="true">${d.svg}</svg>`; // drawStructure escapes its text
    const name = m.name || m.structure.formula || `Molecule ${i + 1}`;
    boxes[i].setAttribute("aria-label", name);
    boxes[i].onchange = () => {
      take.disabled = !count();
      take.textContent = one || count() < 2 ? "Use it" : `Use these ${count()}`;
    };
    return el("label", { className: "molecule" }, picture, el("span", { className: "check" }, boxes[i], el("span", {}, rich(m.name || (m.structure.formula?.replace(/\d+/g, "_{$&}") ?? `Molecule ${i + 1}`)))));
  });
  const form = el(
    "form",
    { method: "dialog" },
    el("h2", { id: "h-choose" }, `${file} holds ${molecules.length} molecules`),
    el("p", { className: "small" }, one ? "Choose one to start from." : "Choose which to put on the figure."),
    el("div", { className: "molecules" }, ...cards),
    el("div", { className: "row end" }, cancel(), take),
  );
  return (await ask(form, boxes[0])) ? boxes.flatMap((b, i) => (b.checked ? [i] : [])) : [];
}
