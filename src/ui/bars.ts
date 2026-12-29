import { cellFrom, cellText, namesOf, pointsOf, withCells, type Cell, type GivenError } from "../core/bars";
import type { Trace } from "../core/trace";
import type { Spectrum } from "../core/types";
import { gridOf, namedIn, tracesFrom } from "../readers/named";
import { choice, el } from "./dom";
import { heard } from "./leaving";

/* The table behind a bar chart, where its numbers are typed. */

export interface BarsHost {
  /** The series on the figure. */
  shown(): Trace[];
  /** A number or a name changed. Only the figure is drawn again, so that typing isn't interrupted. */
  redraw(): void;
  /** Series came or went. */
  update(): void;
  add(series: Spectrum[]): void;
  remove(series: Trace[]): void;
}

/** A table with nothing in it yet. */
export const emptyBars = (): Spectrum[] => {
  const cells = [1, 2, 3].map((k): Cell => ({ name: `Sample ${k}`, values: [] }));
  return [{ ...pointsOf(cells), name: "Series 1", source: "Typed", kind: "other", xUnit: "name", yUnit: "", cells, warnings: [] }];
};

export function createBars(root: HTMLElement, host: BarsHost) {
  const body = el("div", { className: "inside" });
  root.append(body);

  const set = (t: Trace, cells: Cell[]) => Object.assign(t, { cells }, pointsOf(cells));
  /** The names of the rows. A series that lacks one has an empty box there, and nothing in its own cells. */
  const namesIn = (list: Trace[]): string[] => namesOf(list.map((t) => ({ cells: t.cells! })));
  const cellOf = (t: Trace, name: string): Cell => t.cells!.find((c) => c.name === name) ?? { name, values: [] };
  const rename = (list: Trace[], to: Map<string, string>) => list.forEach((t) => set(t, t.cells!.map((c) => ({ ...c, name: to.get(c.name) ?? c.name }))));
  const freeName = (names: string[], stem: string, from = 1): string => {
    let k = from;
    while (names.includes(`${stem} ${k}`)) k++;
    return `${stem} ${k}`;
  };

  const boxAt = (at: string) => body.querySelector<HTMLInputElement>(`[data-at="${at}"]`);
  function focus(row: number, column: number): void {
    // leaving a box can draw the table again, so it is left before the next one is looked for
    if (body.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    heard();
    const b = boxAt(`${row} ${column}`);
    b?.focus();
    b?.select();
  }

  let drawn: Trace[] = [];
  /** Show the table. Where only its texts are new, its boxes stay, so that the one being typed in or clicked on isn't lost. */
  function show(list: Trace[], ...parts: HTMLElement[]): void {
    const fresh = el("div", {}, ...parts);
    const [old, now] = [body, fresh].map((b) => [...b.querySelectorAll<HTMLElement>("input, select, button")]);
    const same = drawn.length === list.length && drawn.every((t, i) => t === list[i]) && old.length === now.length && old.every((b, i) => b.tagName === now[i].tagName && b.dataset.at === now[i].dataset.at);
    if (same) {
      old.forEach((b, i) => {
        const label = now[i].getAttribute("aria-label");
        if (label) b.setAttribute("aria-label", label);
        if (!(b instanceof HTMLButtonElement) && b !== document.activeElement && b.getAttribute("aria-invalid") !== "true") (b as HTMLInputElement).value = (now[i] as HTMLInputElement).value;
      });
      return;
    }
    const at = body.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.at : undefined;
    drawn = [...list];
    body.replaceChildren(...parts);
    if (at !== undefined) boxAt(at)?.focus();
  }

  function addRow(list: Trace[], names: string[]): void {
    const name = freeName(names, "Sample", names.length + 1);
    for (const t of list) set(t, [...t.cells!, { name, values: [] }]);
  }
  function addColumn(list: Trace[], names: string[]): void {
    host.add([{ ...pointsOf([]), name: freeName(list.map((t) => t.name), "Series", list.length + 1), source: "Typed", kind: "other", xUnit: "name", yUnit: "", xTitle: list[0].xTitle, yTitle: list[0].yTitle, cells: names.map((name) => ({ name, values: [] })), warnings: [] }]);
  }

  /** Series become names and names become series. */
  function swap(list: Trace[], names: string[]): void {
    const given = list[0].given;
    const xTitle = list.find((t) => t.seriesTitle)?.seriesTitle;
    const seriesTitle = list.find((t) => t.xTitle)?.xTitle;
    const out = names.map((name): Spectrum => {
      const cells = list.map((t): Cell => ({ ...cellOf(t, name), name: t.name }));
      return { ...pointsOf(cells), name, source: list[0].source, kind: "other", xUnit: "name", yUnit: "", xTitle, seriesTitle, yTitle: list.every((t) => t.yTitle === list[0].yTitle) ? list[0].yTitle : undefined, cells, ...(given && { given }), warnings: [] };
    });
    host.remove(list);
    host.add(out);
    host.update();
  }

  /** Put a block of cells in from this place on, with more rows and series where they are needed. */
  function paste(text: string, row: number, column: number): void {
    let list = host.shown();
    let names = namesIn(list);
    const blank = list.every((t) => t.cells!.every((c) => !c.values.length));
    const whole = blank && row <= 0 && column <= 0 ? namedIn(gridOf(text, "Pasted")) : null;
    if (whole) {
      host.remove(list);
      host.add(tracesFrom(whole, "Pasted"));
      return host.update();
    }
    const grid = gridOf(text, "Pasted").columns;
    const tall = Math.max(...grid.map((c) => c.findLastIndex((v) => v !== undefined) + 1));
    while (row + tall > names.length) {
      addRow(list, names);
      names = namesIn(list);
    }
    while (column + grid.length > list.length) {
      const before = list.length;
      addColumn(list, names);
      list = host.shown();
      if (list.length === before) break;
    }
    grid.forEach((cells, i) => {
      const at = column + i;
      const words = Array.from({ length: tall }, (_, k) => cells[k]);
      if (at < 0) {
        const next = [...names];
        words.forEach((v, k) => {
          if (row + k >= 0 && v !== undefined) next[row + k] = String(v);
        });
        const own = next.map((n, k) => (next.indexOf(n) === k ? n : freeName(next, n, 2)));
        rename(list, new Map(names.map((n, k) => [n, own[k]])));
        names = own;
        return;
      }
      const t = list[at];
      if (!t) return;
      if (row < 0 && typeof words[0] === "string") t.name = words[0];
      const put = names.flatMap((name, k): Cell[] => {
        const v = words[k - row];
        const got = v === undefined || k < Math.max(row, 0) ? null : cellFrom(String(v));
        return got ? [{ name, ...got }] : [];
      });
      set(t, withCells(t.cells!, put, names));
    });
    host.update();
  }

  function render(): void {
    const list = host.shown();
    root.hidden = !list.length || list[0].xUnit !== "name";
    if (root.hidden) {
      drawn = [];
      return void body.replaceChildren();
    }
    // the boxes stay while only their texts change, so what they do goes by the number of their row
    const names = namesIn(list);

    /** Arrow keys, Enter and pasting work as they do in a spreadsheet. */
    const box = (row: number, column: number, value: string, label: string, props: Partial<HTMLInputElement> = {}) => {
      const b = el("input", { type: "text", value, autocomplete: "off", ...props });
      b.dataset.at = `${row} ${column}`;
      b.setAttribute("aria-label", label);
      b.onkeydown = (e) => {
        if (e.key === "ArrowUp") focus(row - 1, column);
        else if (e.key === "ArrowDown") focus(row + 1, column);
        else if (e.key === "Enter" && row === names.length - 1 && column < 0) {
          addRow(list, namesIn(list));
          host.update();
          focus(row + 1, column);
        } else if (e.key === "Enter") row < names.length - 1 ? focus(row + 1, column) : focus(0, column + 1);
        else return;
        e.preventDefault();
      };
      b.onpaste = (e) => {
        const text = e.clipboardData?.getData("text/plain") ?? "";
        if (!/[\t\n]/.test(text.trim())) return;
        e.preventDefault();
        e.stopPropagation();
        paste(text, row, column);
      };
      return b;
    };
    const remove = (label: string, click: () => void) => {
      const b = el("button", { type: "button", className: "remove", onclick: click }, "\u00d7");
      b.setAttribute("aria-label", label);
      return b;
    };

    const corner = box(-1, -1, list.find((t) => t.xTitle)?.xTitle ?? "", "What the names are", { placeholder: "such as Solvent" });
    corner.oninput = () => {
      for (const t of list) t.xTitle = corner.value.trim() || undefined;
      host.redraw();
    };
    const head = list.map((t, k) => {
      const b = box(-1, k, t.name, `Name of series ${k + 1}`);
      b.oninput = () => {
        t.name = b.value;
        host.redraw();
      };
      b.onchange = () => host.update();
      return el("th", {}, el("div", { className: "head" }, b, ...(list.length > 1 ? [remove(`Remove ${t.name}`, () => (host.remove([t]), host.update()))] : [])));
    });
    const rows = names.map((name, r) => {
      const b = box(r, -1, name, `Name ${r + 1}`);
      b.oninput = () => {
        const all = namesIn(list);
        // while two rows have the same name, the one that is typed keeps its old one
        if (!all.includes(b.value)) rename(list, new Map([[all[r], b.value]]));
        host.redraw();
      };
      b.onchange = () => {
        const all = namesIn(list);
        if (b.value !== all[r]) rename(list, new Map([[all[r], freeName(all, b.value, 2)]]));
        host.update();
      };
      const cells = list.map((t, k) => {
        const i = box(r, k, cellText(cellOf(t, name)), `${t.name}, ${name}`, { inputMode: "text" });
        i.oninput = () => {
          const got = cellFrom(i.value);
          i.setAttribute("aria-invalid", String(!got));
          if (!got) return;
          const all = namesIn(list);
          set(t, withCells(t.cells!, [{ name: all[r], ...got }], all));
          host.redraw();
        };
        return el("td", {}, i);
      });
      return el("tr", {}, el("th", { scope: "row" }, b), ...cells, el("td", { className: "end" }, ...(names.length > 1 ? [remove(`Remove ${name}`, () => {
        const gone = namesIn(list)[r];
        for (const t of list) set(t, t.cells!.filter((c) => c.name !== gone));
        host.update();
      })] : [])));
    });

    // series that measure different things have their titles from the file
    const what = el("input", { type: "text", value: list[0].yTitle ?? "", placeholder: "such as Quantum yield (%)", autocomplete: "off" });
    what.oninput = () => {
      for (const t of list) t.yTitle = what.value.trim() || undefined;
      host.redraw();
    };
    what.onchange = () => host.update();
    const quiet = (text: string, click: () => void, title = "") => el("button", { type: "button", className: "quiet", title, onclick: click }, text);
    const given = list.filter((t) => t.cells!.some((c) => c.error !== undefined));
    const kinds: [string, string][] = [["", "not said"], ["sd", "standard deviations"], ["se", "standard errors of the mean"], ["ci", "95% confidence intervals"]];
    show(
      list,
      ...(list.every((t) => t.yTitle === list[0].yTitle) ? [el("label", { className: "inline" }, "What was measured ", what)] : []),
      el("div", { className: "scroll" }, el("table", { className: "cells" }, el("thead", {}, el("tr", {}, el("th", {}, corner), ...head, el("th", {}))), el("tbody", {}, ...rows))),
      el("div", { className: "row" },
        quiet("+ Row", () => {
          addRow(list, namesIn(list));
          host.update();
          focus(names.length, -1);
        }),
        quiet("+ Series", () => {
          addColumn(list, namesIn(list));
          host.update();
          focus(-1, list.length);
        }),
        quiet("Swap rows and columns", () => swap(list, namesIn(list))),
        ...(given.length ? [el("label", { className: "inline" }, "The errors in it are ", choice(kinds, given[0].given ?? "", "What the errors in the table are", (v) => {
          for (const t of list) if (t.cells!.some((c) => c.error !== undefined)) t.given = (v || undefined) as GivenError | undefined;
          host.update();
        }))] : []),
      ),
      el("p", { className: "small" }, "Type repeats as 52; 55; 49, or a value with its error as 52 \u00b1 3. Cells copied in Excel can be pasted into the table."),
    );
  }

  return { render };
}
