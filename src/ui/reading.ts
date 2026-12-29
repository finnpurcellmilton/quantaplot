import { ERROR_NAME } from "../core/bars";
import { KIND_NAME, list as words } from "../core/labels";
import type { Place, Spectrum, XUnit } from "../core/types";
import { cellsAt, columnsOf, forLater, freshWay, keptFrom, POSITIONS, readBy, READINGS, saidOf, startWith, tablesOf, wayFor, type Kept, type Leaf, type Table, type Way } from "../readers/byhand";
import type { Role } from "../readers/columns";
import type { Mark } from "../readers/numbers";
import { letters } from "../readers/table";
import { ask, cancel } from "./choose";
import { choice, el } from "./dom";
import { sketch } from "./sketch";

/* The window that shows how a table was read, and lets the user say it better. What they say can be kept for the next file like it. */

/* ---------- what is kept in this browser ---------- */

export const KEY = "quantaplot-files";
/** So many are more than anybody has kinds of files, and don't fill the browser. */
const MOST = 60;

function isKept(k: unknown): k is Kept {
  const q = k as Kept;
  return typeof k === "object" && k !== null && typeof q.name === "string" && typeof q.sep === "string" && Array.isArray(q.roles) && typeof q.says === "object" && q.says !== null && Array.isArray(q.skip) && (Array.isArray(q.titles) || Array.isArray(q.range));
}

export const keptWays = {
  all(): Kept[] {
    try {
      const all: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
      return Array.isArray(all) ? all.filter(isKept).map(forLater) : [];
    } catch {
      return []; // nothing is kept, or this browser doesn't allow it
    }
  },
  put(all: Kept[]): boolean {
    try {
      localStorage.setItem(KEY, JSON.stringify(all.slice(-MOST)));
      return true;
    } catch {
      return false;
    }
  },
};

/** Without those that this file would be read by. */
export const forgetFor = (leaves: Leaf[], name: string): void => void keptWays.put(keptWays.all().filter((k) => !wayFor(leaves, name, [k])));

/* ---------- the window ---------- */

const SEPARATORS: [string, string][] = [["\t", "Tabs"], [";", "Semicolons"], [",", "Commas"], [" ", "Blanks"]];
const ROLES: [Role, string][] = [["x", "Positions (x)"], ["y", "Readings (y)"], ["e", "Their errors (\u00b1)"], ["n", "Their names"], ["", "Not used"]];
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** Roles of columns with numbers. */
type Counted = Exclude<Role, "" | "n">;
const isCounted = (r: Role): r is Counted => r !== "" && r !== "n";
/** What the numbers in a column can be said to be, by its role. */
const SAYS: Record<Counted, [string, string][]> = {
  x: Object.entries(POSITIONS).map(([k, v]) => [k, v.text]),
  y: Object.entries(READINGS).map(([k, v]) => [k, v.text]),
  e: Object.entries(ERROR_NAME).map(([k, v]) => [k, capital(v)]),
};
/** More columns than this are only counted. */
const SHOWN = 24;
/** Lines that are shown above the readings, at their beginning and at their end. */
const [ABOVE, BEGINNING, END] = [8, 9, 3];

export interface Asked {
  leaves: Leaf[];
  file: string;
  /** What the traces say that they are from, which also names them where no title does. */
  source: string;
  /** Where the traces were read that are on the page now, with what they are. */
  now: (Pick<Spectrum, "xUnit" | "kind" | "yUnit"> & { at?: Place })[];
  /** What the reader had to say about them. */
  remarks: string[];
  /** Was it read the way that the user said? */
  said: boolean;
  /** How many other files with the same ending are open. */
  others: number;
  unitName(u: XUnit): string;
}

export interface Answer {
  way: Way;
  traces: Spectrum[];
  /** For the next file like it. */
  kept: Kept | null;
  /** Read the other open files like it in the same way. */
  also: boolean;
}

/** Resolves with nothing when it is closed, and with "auto" when Quantaplot shall read the file by itself again. */
export async function askHow({ leaves, file, source, now, remarks, said, others, unitName }: Asked): Promise<Answer | "auto" | null> {
  const places = now.flatMap((t) => t.at ?? []);
  let way = startWith(leaves, places);
  let traces: Spectrum[] = [];
  let auto = false;

  // what was changed in the list since counts as said
  const [read] = readBy(leaves, way, source);
  for (const t of now) {
    const first = t.at && read && readBy(leaves, { ...way, roles: way.roles.map((r, c) => (r === "y" && c !== t.at!.y ? "" : r)) }, source)[0];
    if (!first) continue;
    const s = saidOf(t);
    if (s.x && t.xUnit !== first.xUnit) way.says[t.at!.x] = s.x;
    if (s.y && t.kind !== first.kind) way.says[t.at!.y] = s.y;
  }

  const found = new Map<string, Table[]>();
  const tables = (): Table[] => {
    const key = `${way.leaf} ${way.sep}`;
    return found.get(key) ?? found.set(key, tablesOf(leaves[way.leaf], way.sep)).get(key)!;
  };

  const controls = el("div", { className: "row reading" });
  const which = el("div", { className: "which" });
  const preview = el("div", { className: "scroll fromfile" });
  const even = el("div", { className: "row reading" });
  const result = el("p", { className: "small", id: "read-result" });
  result.setAttribute("role", "status");
  const picture = el("div", { className: "preview" });
  const take = el("button", { type: "submit", className: "primary" }, "Read it like this");
  const keep = el("input", { type: "checkbox", id: "read-keep" });
  const keepText = el("span", {});
  const also = el("input", { type: "checkbox", id: "read-also" });

  const number = (label: string, saying: string, value: number | undefined, change: (v: number | undefined) => void, placeholder = "") => {
    const b = el("input", { type: "number", step: "any", value: value === undefined ? "" : String(value), placeholder });
    b.setAttribute("aria-label", saying);
    b.onchange = () => {
      change(b.value.trim() === "" || !Number.isFinite(Number(b.value)) ? undefined : Number(b.value));
      show();
    };
    return el("label", { className: "field" }, label, b);
  };
  const pick = (label: string, options: [string, string][], value: string, change: (v: string) => void) =>
    el("label", { className: "field" }, label, choice(options, value, label, (v) => {
      change(v);
      show();
    }));

  /** The mark before the decimals that the readings show. */
  function looks(): Mark | undefined {
    const [t] = way.tables;
    if (!t || leaves[way.leaf].rows) return undefined;
    const { marks, cells } = columnsOf(leaves[way.leaf], { from: t.from, to: Math.min(t.to, t.from + 300) }, way.sep, way.roles.length);
    const c = way.roles.findIndex((r, i) => isCounted(r) && cells[i].some((v) => String(v).includes(marks[i])));
    return marks[c];
  }

  function showControls(): void {
    const leaf = leaves[way.leaf];
    const [t] = way.tables;
    const alone = way.tables.length === 1;
    const line = (v: number | undefined, other: number) => Math.min(leaf.lines.length - 1, Math.max(0, Math.round((v ?? other + 1) - 1)));
    controls.replaceChildren(
      ...(leaves.length > 1 ? [pick("Sheet", leaves.map((l, i) => [String(i), l.title || "As it stands"]), String(way.leaf), (v) => (way = startWith(leaves, places.filter((p) => p.sheet === leaves[Number(v)].title), Number(v))))] : []),
      ...(leaf.rows && way.sep === "\t" ? [] : [pick("The cells are parted by", SEPARATORS, way.sep, (v) => (way = { ...freshWay(leaves, way.leaf, v), ...(way.decimal && { decimal: way.decimal }) }))]),
      pick("Decimals are written", [["", `Automatic${looks() ? ` (1${looks()}5)` : ""}`], [".", "With a point, 1.5"], [",", "With a comma, 1,5"]], way.decimal ?? "", (v) => {
        const { decimal: _, ...rest } = way;
        way = v ? { ...rest, decimal: v as Mark } : rest;
      }),
      ...(alone && t ? [
        number("Titles in line", "The line with the titles of the columns", t.titles === undefined ? undefined : t.titles + 1, (v) => {
          if (v === undefined) delete t.titles;
          else t.titles = line(v, 0);
        }, "none"),
        number("Readings from line", "The first line with readings", t.from + 1, (v) => (t.from = Math.min(t.to, line(v, t.from)))),
        number("to line", "The last line with readings", t.to + 1, (v) => (t.to = Math.max(t.from, line(v, t.to)))),
      ] : []),
    );
  }

  /** The tables of the file, to choose from. Those that are read together have as many columns as one another. */
  function showTables(): void {
    const all = tables();
    which.hidden = all.length < 2;
    which.replaceChildren(el("p", { className: "small" }, `There are ${all.length} tables ${leaves[way.leaf].title ? "in this sheet" : "in this file"}:`), el("div", { className: "tables" }, ...all.map((t) => {
      const mine = way.tables.find((s) => s.from <= t.to && s.to >= t.from);
      const box = el("input", { type: "checkbox", checked: mine !== undefined });
      box.onchange = () => {
        const span = { from: t.from, to: t.to, ...(t.titles !== undefined && { titles: t.titles }) };
        if (!box.checked) way.tables = way.tables.filter((s) => s !== mine);
        else if (way.tables.length && t.width === way.roles.length) way.tables = [...way.tables, span].sort((a, b) => a.from - b.from);
        else way = { ...freshWay(leaves, way.leaf, way.sep, t), ...(way.decimal && { decimal: way.decimal }) };
        show();
      };
      return el("label", { className: "check" }, box, el("span", {}, `Lines ${t.from + 1} to ${t.to + 1}, ${t.width} columns`));
    })));
  }

  /** What a column is without being told, as far as the traces show it. */
  function asIs(c: number, role: Role): string {
    if (c in way.says) return "What its title says";
    const t = traces.find((s) => (role === "x" ? s.at?.x : role === "y" ? s.at?.y : s.at?.errors) === c);
    if (role === "e") return t?.given ? capital(ERROR_NAME[t.given]) : "Not known";
    if (!t) return role === "x" ? "What its title says" : "Readings";
    if (role === "x") return t.xUnit === "other" ? "Not known" : `${unitName(t.xUnit)}${t.xUnitGuessed ? ", a guess" : ""}`;
    return t.kind === "other" ? "Not known" : KIND_NAME[t.kind];
  }

  function showCells(): void {
    const leaf = leaves[way.leaf];
    const [t] = way.tables;
    const width = way.roles.length;
    const shown = Math.min(width, SHOWN);
    if (!t || !width) return void preview.replaceChildren(el("p", { className: "small" }, "No table was found with cells that are parted like this. Choose another way to part them."));
    const says = (c: number, role: Counted) => {
      const s = choice([["", asIs(c, role)], ...SAYS[role]], way.says[c] ?? "", `What the numbers in column ${c + 1} are`, (v) => {
        if (v) way.says[c] = v;
        else delete way.says[c];
        show(`says ${c}`);
      });
      s.dataset.column = `says ${c}`;
      return s;
    };
    const head = el("tr", {}, el("th", {}), ...Array.from({ length: shown }, (_, c) => {
      const role = choice(ROLES, way.roles[c], `What column ${c + 1} holds`, (v) => {
        way.roles[c] = v as Role;
        delete way.says[c];
        show(`role ${c}`);
      });
      role.dataset.column = `role ${c}`;
      const mine = way.roles[c];
      return el("th", { className: mine ? "" : "out" }, el("span", {}, leaf.rows ? letters(c) : String(c + 1)), role, ...(isCounted(mine) ? [says(c, mine)] : []));
    }));
    if (width > shown) {
      const rest = way.roles.slice(shown);
      const same = rest.every((r) => r === rest[0]) ? rest[0] : null;
      head.append(el("th", {}, el("span", {}, `${width - shown} more`), choice([...(same === null ? [["mixed", "As they are"] as [string, string]] : []), ["y", "Readings (y)"], ["", "Not used"]], same === null ? "mixed" : same === "x" ? "mixed" : same, "What the other columns hold", (v) => {
        if (v !== "mixed") way.roles = way.roles.map((r, c) => (c < shown ? r : (v as Role)));
        show();
      })));
    }
    const row = (i: number): HTMLElement => {
      const inside = way.tables.some((s) => i >= s.from && i <= s.to);
      const titled = way.tables.some((s) => s.titles === i);
      const label = el("th", { scope: "row" }, String(i + 1));
      if (!inside && !titled) return el("tr", { className: "out" }, label, el("td", { colSpan: shown + (width > shown ? 1 : 0) }, (leaf.lines[i] ?? "").replace(/\t/g, "   ").slice(0, 200)));
      const cells = cellsAt(leaf, i, way.sep);
      return el("tr", { className: titled ? "titles" : "" }, label, ...Array.from({ length: shown }, (_, c) => {
        const v = cells[c] ?? "";
        return el("td", { className: way.roles[c] ? "" : "out" }, typeof v === "number" ? String(Number(v.toPrecision(10))) : v.slice(0, 40));
      }), ...(width > shown ? [el("td", {}, "\u2026")] : []));
    };
    const top = Math.max(0, Math.min(t.from, t.titles ?? t.from) - (t.titles !== undefined && t.from - t.titles > ABOVE ? 1 : ABOVE));
    const lines = new Set<number>();
    for (let i = top; i <= Math.min(t.to, t.from + BEGINNING); i++) if (i >= t.from - ABOVE || i <= (t.titles ?? t.from)) lines.add(i);
    for (let i = Math.max(t.from, t.to - END); i <= Math.min(leaf.lines.length - 1, t.to + END); i++) lines.add(i);
    const list = [...lines].filter((i) => (leaf.lines[i] ?? "").trim() !== "").sort((a, b) => a - b);
    const body = list.flatMap((i, k) => (k && i - list[k - 1] > 1 && leaf.lines.slice(list[k - 1] + 1, i).some((l) => l.trim()) ? [el("tr", { className: "gap" }, el("th", {}), el("td", { colSpan: shown + (width > shown ? 1 : 0) }, `\u2026 ${i - list[k - 1] - 1} more ${i - list[k - 1] === 2 ? "line" : "lines"}`)), row(i)] : [row(i)]));
    preview.replaceChildren(el("table", {}, el("thead", {}, head), el("tbody", {}, ...body)));
  }

  function showResult(): void {
    const ys = way.roles.filter((r) => r === "y").length;
    take.disabled = !traces.length;
    const of = (s: Spectrum) => {
      const v = (q: number) => String(Number(q.toPrecision(5))).replace("-", "\u2212");
      return `${s.name} (${s.x.length} points${s.errors ? " with errors" : ""}, ${v(s.x[0])} to ${v(s.x[s.x.length - 1])}${s.xUnit === "other" ? "" : ` ${unitName(s.xUnit === "raman" ? "cm-1" : s.xUnit)}`})`;
    };
    result.className = traces.length ? "small" : "small bad";
    result.textContent = traces.length
      ? `This gives ${traces.length === 1 ? "one trace" : `${traces.length} traces`}: ${words([...traces.slice(0, 4).map(of), ...(traces.length > 4 ? [`${traces.length - 4} more`] : [])])}.`
      : !way.tables.length ? "Tick a table to read." : !ys ? "Say which column holds the readings." : "There are no numbers in the columns that were chosen.";
    picture.innerHTML = traces.length ? sketch(traces.slice(0, 12).map((s) => ({ s }))) : ""; // numbers only
    const kept = traces.length ? keptFrom(leaves, way, file) : null;
    keep.disabled = !kept;
    keepText.textContent = !traces.length || kept ? `Read files like this one the same way from now on. They are known by ${kept?.titles ? "the titles of their columns" : "their ending, their columns and the range of the positions"}.${kept?.skip[1] ? " Their last lines are read, though they are left out here." : ""}` : "Files like this one can\u2019t be told from others, so this can\u2019t be kept.";
  }

  function show(focus?: string): void {
    traces = way.tables.length && way.roles.includes("y") ? readBy(leaves, way, source) : [];
    showControls();
    showTables();
    showCells();
    even.hidden = way.roles.includes("x") || !way.tables.length;
    even.replaceChildren(...(even.hidden ? [] : [
      el("p", { className: "small" }, "No column holds the positions, so they are counted:"),
      number("First position", "The first position", way.even?.first ?? 1, (v) => (way.even = { first: v ?? 1, step: way.even?.step ?? 1 })),
      number("Step", "The step from one position to the next", way.even?.step ?? 1, (v) => (way.even = { first: way.even?.first ?? 1, step: v || 1 })),
    ]));
    showResult();
    if (focus) preview.querySelector<HTMLElement>(`[data-column="${focus}"]`)?.focus();
  }

  const kept = keptWays.all();
  const mine = kept.filter((k) => wayFor(leaves, file, [k]));
  keep.checked = mine.length > 0;
  const ways = el("ul", { className: "small" });
  const more = el("details", { className: "small", hidden: !kept.length }, el("summary", {}, "Kinds of files that you set this for"), ways);
  const listed = () => {
    const all = keptWays.all();
    more.hidden = !all.length;
    ways.replaceChildren(...all.map((k, i) => {
      const remove = el("button", { type: "button", className: "remove", onclick: () => {
        keptWays.put(keptWays.all().filter((_, n) => n !== i));
        listed();
      } }, "\u00d7");
      remove.setAttribute("aria-label", `Forget files like ${k.name}`);
      return el("li", {}, `Files like ${k.name}, with ${k.roles.length === 1 ? "one column" : `${k.roles.length} columns`} `, remove);
    }));
  };
  listed();

  show();
  const form = el(
    "form",
    { method: "dialog", className: "how" },
    el("h2", { id: "h-choose" }, `How ${file} is read`),
    ...[...new Set(remarks)].slice(0, 4).map((r) => el("p", { className: "warn" }, r)),
    controls,
    which,
    preview,
    even,
    result,
    picture,
    more,
    // always in sight: a window of a laptop is lower than all of this
    el("div", { className: "row end" }, el("div", { className: "ticks" }, el("label", { className: "check" }, keep, keepText),
      ...(others ? [el("label", { className: "check" }, also, el("span", {}, others === 1 ? "Read the other open file in this way too, if it is like this one." : `Read the ${others} other open files in this way too, as far as they are like this one.`))] : [])), ...(said ? [el("button", { type: "submit", className: "quiet", id: "read-auto", onclick: () => (auto = true) }, "Read it automatically")] : []), cancel(), take),
  );
  if (!(await ask(form, controls.querySelector<HTMLElement>("select, input") ?? take))) return null;
  if (auto) return "auto";
  const k = keptFrom(leaves, way, file);
  // the newest one counts, so what was kept for such files before is of no more use
  if (mine.length || keep.checked) keptWays.put([...keptWays.all().filter((q) => !wayFor(leaves, file, [q])), ...(keep.checked && k ? [k] : [])]);
  return { way, traces, kept: k, also: also.checked };
}
