import { KELVIN, LAWS, type Law } from "../core/laws";
import { formulaText, unitsFor, untyped, type Owned, type Side, type Typed, type Understood, type Unsure } from "../core/owned";
import { symbol } from "../core/expression";
import type { Weigh } from "../core/ownfit";
import { choice, el, rich, table } from "./dom";
import type { Parts } from "./panel";

/* The boxes for a formula of one's own and for its values. "Fit a formula" and "Series" both have them. */

const EVERY = LAWS.flatMap(([, laws]) => laws);
const WEIGH: [Weigh, string][] = [["even", "The same for all"], ["share", "The same in percent"], ["counts", "The root, as for counts"]];
/** The formula is fitted once nothing was typed for so long, in ms. */
const PAUSE = 350;

export interface Followed {
  understood: Understood | Unsure;
  x: Side;
  y: Side;
  fit?: Owned;
}

/** `now` gives the settings, which are changed in place, and `changed` fits again. */
export function formulaBox(p: Pick<Parts, "field">, o: { now(): Typed; changed(): void; usual(): Weigh }) {
  let parts: { box: HTMLInputElement; law: HTMLSelectElement; said: HTMLElement; which: HTMLElement; values: HTMLElement } | null = null;
  /** What the table of values was made for. */
  let made = "";
  let found: Owned | undefined;
  let waiting: number | undefined;

  const soon = (ms = PAUSE) => {
    clearTimeout(waiting);
    waiting = window.setTimeout(o.changed, ms);
  };
  const lawNow = (): Law | undefined => EVERY.find((l) => l.formula === o.now().formula.trim());

  function choose(l: Law | undefined): void {
    if (!l) return;
    Object.assign(o.now(), { ...untyped(), weigh: o.now().weigh, formula: l.formula, units: { ...l.units } });
    parts!.box.value = l.formula;
    made = "";
    soon(0);
  }

  /** The boxes, to be put into a form. What follows from what is typed is filled in by `follow`. */
  function build(): HTMLElement[] {
    made = "";
    const box = el("input", { type: "text", value: o.now().formula, placeholder: "y = a*exp(-x/t) + c", spellcheck: false, autocomplete: "off", className: "formula", maxLength: 500 });
    box.setAttribute("autocapitalize", "off");
    box.setAttribute("aria-label", "Formula");
    box.setAttribute("aria-describedby", "formula-said");
    box.oninput = () => {
      o.now().formula = box.value;
      parts!.law.value = lawNow()?.name ?? "";
      soon();
    };
    // a handler that gives back false keeps the key from the box
    box.onkeydown = (e) => {
      if (e.key === "Enter") soon(0);
    };
    const law = el("select", {}, new Option("Choose\u2026", ""), ...LAWS.map(([group, laws]) => el("optgroup", { label: group }, ...laws.map((l) => new Option(l.name, l.name)))));
    law.setAttribute("aria-label", "Known formula to start from");
    law.value = lawNow()?.name ?? "";
    law.onchange = () => choose(EVERY.find((l) => l.name === law.value));
    const said = el("p", { className: "small wide", id: "formula-said" });
    said.setAttribute("role", "status");
    parts = { box, law, said, which: el("span", { className: "which" }), values: el("div", { className: "wide", id: "formula-values" }) };
    const weigh = choice(WEIGH, o.now().weigh || o.usual(), "Uncertainty of the readings", (v) => {
      o.now().weigh = v as Weigh;
      o.changed();
    });
    const wide = p.field("Formula", box);
    wide.classList.add("all");
    return [p.field("Start from a known one", law), p.field("Uncertainty of a reading", weigh), wide, said, parts.which, parts.values];
  }

  /** Say what was understood, and give each value its row. The boxes stay while the names do. */
  function follow(f: Followed): void {
    if (!parts) return;
    found = f.fit;
    const { understood: u } = f;
    const empty = !o.now().formula.trim();
    const law = lawNow();
    const wrong = "problem" in u;
    parts.said.classList.toggle("warn", wrong && !empty);
    parts.box.setAttribute("aria-invalid", String(wrong && !empty));
    if (empty) parts.said.replaceChildren(rich(`Write x for ${f.x.words}, a name for each value to find, and * for every multiplication. Names can be letters or words, such as k, t1 or Vmax.`));
    else if (wrong) parts.said.replaceChildren(rich(u.problem));
    else {
      const unit = (s: Side) => (s.unit ? ` in ${s.unit}` : "");
      const line = el("span", { className: "typeset" }, rich(formulaText(u)));
      const end = `where ${symbol(u.variable)} is ${f.x.words}${unit(f.x)}`;
      parts.said.replaceChildren(line, rich([`, ${end}${end.endsWith(".") ? "" : "."}`, law?.note, law?.kelvin && f.x.unit !== "K" && KELVIN].filter(Boolean).join(" ")));
    }
    const names = wrong ? (u.ask ?? []) : [u.variable, ...u.names];
    const ask = wrong ? u.ask !== undefined : !/^x$/i.test(u.variable) && u.formula.of === undefined;
    const guessed = wrong ? {} : unitsFor(u, {}, f.x, f.y);
    const now = JSON.stringify([wrong, names, ask, f.x.words, guessed]);
    if (now === made) return;
    made = now;
    parts.which.replaceChildren(...(ask ? [p.field(`Stands for ${f.x.words}`, choice([...(wrong ? [["", "Choose\u2026"] as [string, string]] : []), ...names.map((n): [string, string] => [n, n])], wrong ? "" : u.variable, "Name on the horizontal axis", (v) => {
      o.now().variable = v;
      o.changed();
    }))] : []));
    parts.values.replaceChildren(...(wrong ? [] : [valuesTable(u, guessed)]));
  }

  function valuesTable(u: Understood, guessed: Record<string, string>): HTMLElement {
    const t = o.now();
    const plain = (s: string) => s.replace(/\^\{([^{}]*)\}/g, "^$1").replace(/_\{([^{}]*)\}/g, "$1");
    const rows = u.names.map((n) => {
      const start = el("input", { type: "text", value: t.start[n] ?? "", placeholder: "looked for", inputMode: "decimal", autocomplete: "off" });
      start.setAttribute("aria-label", `Start value of ${n}`);
      const hold = el("input", { type: "checkbox", checked: t.held.includes(n) });
      hold.setAttribute("aria-label", `Hold ${n}`);
      const unit = el("input", { type: "text", value: t.units[n] ?? "", placeholder: plain(guessed[n]) || "none", autocomplete: "off", spellcheck: false });
      unit.setAttribute("aria-label", `Unit of ${n}`);
      start.oninput = () => {
        t.start[n] = start.value;
        soon();
      };
      hold.onchange = () => {
        t.held = [...t.held.filter((k) => k !== n), ...(hold.checked ? [n] : [])];
        // held without a number, it stays at what was found
        const v = found?.fit.values[n];
        if (hold.checked && !start.value.trim() && v !== undefined && Number.isFinite(v)) t.start[n] = start.value = String(Number(v.toPrecision(6)));
        soon(0);
      };
      unit.oninput = () => {
        t.units[n] = unit.value;
        soon();
      };
      return el("tr", {}, el("th", { scope: "row" }, rich(symbol(n))), el("td", {}, start), el("td", {}, hold), el("td", {}, unit));
    });
    return table(["Value", "Start from", "Hold", "Unit"], rows, "own-values");
  }

  return { build, follow };
}
