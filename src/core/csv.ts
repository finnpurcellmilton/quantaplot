import { ERROR_NAME, meanOf, sdOf, type Cell, type GivenError } from "./bars";
import type { Reference, Series } from "./figure";
import type { Grid } from "./grid";
import type { Points } from "./process";

const cell = (s: string) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
const num = (v: number) => (Number.isFinite(v) ? String(Number(v.toPrecision(9))) : "");

export interface Sheet {
  series: Series[];
  xLabel: string;
  yLabel: string;
  /** What both axes divide their values by, as for k\u03a9. */
  per?: number;
  /** The axis on the right, for the series that are measured on it. */
  right?: { label: string };
  residuals?: Points;
  references?: Reference[];
  /** The heights of a map or a surface, which go in one table. */
  table?: { grid: Grid; xLabel: string; yLabel: string; label: string };
  /** The names and values of a bar chart, and the names in the order of the figure. */
  named?: { label: string; cells: Cell[]; given?: GivenError }[];
  order?: string[];
  /** The letter of the panel, where there are several. */
  letter?: string;
}

/** A bar chart as columns: the names, and for each series its values with their errors, and the repeats behind them. */
function namedColumns({ named = [], order = [], xLabel, yLabel, letter }: Sheet): string[][] {
  if (!named.length) return [];
  const before = letter ? `${letter}: ` : "";
  return [
    [before, xLabel || "Name", ...order],
    ...named.flatMap(({ label, cells, given }) => {
      const of = order.map((n) => cells.find((c) => c.name === n));
      const most = Math.max(0, ...of.map((c) => c?.values.length ?? 0));
      const put = (what: string, value: (c: Cell) => number | undefined) => ["", what, ...of.map((c) => num((c && value(c)) ?? NaN))];
      const [first, ...rest] = [
        put(yLabel, meanOf),
        ...(most > 1 ? [put("Standard deviation", (c) => sdOf(c.values) ?? (given === "sd" ? c.error : undefined))] : []),
        ...(of.some((c) => c?.error !== undefined) && !(most > 1 && given === "sd") ? [put(given ? capital(ERROR_NAME[given]) : "Error", (c) => c.error)] : []),
        ...(of.some((c) => c && (c.values.length > 1 || c.n)) ? [put("n", (c) => (c.values.length > 1 ? c.values.length : c.n))] : []),
        ...(most > 1 ? Array.from({ length: most }, (_, k) => put(`Measurement ${k + 1}`, (c) => (c.values.length > 1 ? c.values[k] : undefined))) : []),
      ];
      return [[before + label, ...first.slice(1)], ...rest];
    }),
  ];
}
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The ways of a curve that runs back one after the other, in the order in which they were recorded. Each cycle is a curve. */
function whole(series: Series[]): Series[] {
  const out: Series[] = [];
  const key = (s: Series) => (s.way?.down === undefined ? undefined : `${s.way.of} ${s.way.cycle}`);
  const several = new Set(series.filter((s) => s.way && series.some((o) => o.way?.of === s.way!.of && o.way!.cycle !== s.way!.cycle)).map((s) => s.way!.of));
  for (const s of series) {
    const last = out[out.length - 1];
    const way = s.way?.down ? { ...s, x: s.x.slice().reverse(), y: s.y.slice().reverse(), ...(s.spread && { spread: s.spread.slice().reverse() }), ...(s.names && { names: s.names.slice().reverse() }) } : s;
    if (last && key(s) !== undefined && key(last) === key(s)) {
      // the reading at a turn belongs to both ways
      const from = way.x[0] === last.x[last.x.length - 1] && way.y[0] === last.y[last.y.length - 1] ? 1 : 0;
      out[out.length - 1] = {
        ...last, x: Float64Array.from([...last.x, ...way.x.subarray(from)]), y: Float64Array.from([...last.y, ...way.y.subarray(from)]),
        ...(last.spread && way.spread && { spread: Float64Array.from([...last.spread, ...way.spread.subarray(from)]) }), ...(last.names && way.names && { names: [...last.names, ...way.names.slice(from)] }),
      };
    } else out.push(s.way && several.has(s.way.of) && !/^Cycle \d+$/.test(s.label) ? { ...way, label: `${s.label}, cycle ${s.way.cycle}` } : way);
  }
  return out;
}

/** A series as it is written. To the right of its readings stand how far their error bars reach, and what they are called. */
interface Written extends Points {
  shift: number;
  label: string;
  across: string;
  title: string;
  more?: { title: string; cell(i: number): string }[];
}

/**
 * The plotted numbers as x, y column pairs with the trace name above, the layout Cary software
 * writes, so that Origin and Excel open it and this program reads it back. Panels go side by side. A map is a table
 * with the horizontal axis down the first column and the other one across the second row.
 */
export function toCsv(...sheets: Sheet[]): string {
  const strip = (s: string) => s.replace(/[_^]\{([^{}]*)\}/g, "$1");
  const all = sheets.flatMap(({ series: given, xLabel, yLabel, per = 1, right, residuals, references = [], letter }): Written[] => {
    const series = per === 1 ? given : given.map((s) => ({ ...s, x: s.x.map((v) => v / per), y: s.y.map((v) => v / per), ...(s.spread && { spread: s.spread.map((v) => v / per) }) }));
    const before = letter ? `${letter}: ` : "";
    return [
      ...whole(series).flatMap((s) => {
        const title = s.right && right ? right.label : yLabel;
        const more = [
          ...(s.spread ? [{ title: capital(s.shows === "given" ? "error" : ERROR_NAME[s.shows ?? "sd"]), cell: (i: number) => num(s.spread![i]) }] : []),
          ...(s.names ? [{ title: "Name", cell: (i: number) => cell(strip(s.names![i] ?? "")) }] : []),
        ];
        return [
          { x: s.x, y: s.y, shift: s.shift ?? 0, label: before + s.label, across: xLabel, title, more },
          ...(s.beside ? [{ x: s.x, y: s.beside.values, shift: 0, label: `${before}${s.label}, ${s.beside.name}`, across: xLabel, title: s.beside.title }] : []),
        ];
      }),
      ...(residuals ? [{ ...residuals, shift: 0, label: `${before}Residuals`, across: xLabel, title: "Residual (\u03c3)" }] : []),
      ...references.map((r) => ({ x: Float64Array.from(r.lines, (l) => l.x), y: Float64Array.from(r.lines, (l) => 100 * l.height), shift: 0, label: `${before}${r.name}, lines`, across: xLabel, title: "Strength (%)" })),
    ];
  });
  const maps = sheets.flatMap(({ table, letter }) => (table ? [{ ...table, before: letter ? `${letter}: ` : "" }] : []));
  const named = sheets.flatMap(namedColumns).map((c) => c.map(strip).map(cell));
  const wide = (g: Grid, first: string, rest: (j: number) => string) => [first, ...Array.from(g.y, (_, j) => rest(j))].join(",");
  const rows = [
    [...all.map((s) => [cell(strip(s.label)), "", ...(s.more ?? []).map(() => "")].join(",")), ...named.map((c) => c[0]), ...maps.map((m) => wide(m.grid, cell(m.before + strip(m.label)), (j) => (j ? "" : cell(strip(m.yLabel)))))].join(","),
    [...all.map((s) => [s.across, s.title, ...(s.more ?? []).map((m) => m.title)].map((t) => cell(strip(t))).join(",")), ...named.map((c) => c[1]), ...maps.map((m) => wide(m.grid, cell(strip(m.xLabel)), (j) => num(m.grid.y[j])))].join(","),
  ];
  const n = Math.max(0, ...all.map((s) => s.x.length), ...named.map((c) => c.length - 2), ...maps.map((m) => m.grid.x.length));
  for (let i = 0; i < n; i++) {
    rows.push([
      ...all.map((s) => [...(i < s.x.length ? [num(s.x[i]), num(s.y[i] - s.shift)] : ["", ""]), ...(s.more ?? []).map((m) => (i < s.x.length ? m.cell(i) : ""))].join(",")),
      ...named.map((c) => c[i + 2] ?? ""),
      ...maps.map(({ grid: g }) => wide(g, i < g.x.length ? num(g.x[i]) : "", (j) => (i < g.x.length ? num(g.z[j * g.x.length + i]) : ""))),
    ].join(","));
  }
  return `${rows.join("\r\n")}\r\n`;
}
