import type { Reference, Series } from "./figure";
import type { Grid } from "./grid";
import type { Points } from "./process";

const cell = (s: string) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
const num = (v: number) => (Number.isFinite(v) ? String(Number(v.toPrecision(9))) : "");

export interface Sheet {
  series: Series[];
  xLabel: string;
  yLabel: string;
  /** The axis on the right, for the series that are measured on it. */
  right?: { label: string };
  residuals?: Points;
  references?: Reference[];
  /** The heights of a map or a surface, which go in one table. */
  table?: { grid: Grid; xLabel: string; yLabel: string; label: string };
  /** The letter of the panel, where there are several. */
  letter?: string;
}

/**
 * The plotted numbers as x, y column pairs with the trace name above, the layout Cary software
 * writes, so that Origin and Excel open it and this program reads it back. Panels go side by side. A map is a table
 * with the horizontal axis down the first column and the other one across the second row.
 */
export function toCsv(...sheets: Sheet[]): string {
  const strip = (s: string) => s.replace(/[_^]\{([^{}]*)\}/g, "$1");
  const all = sheets.flatMap(({ series, xLabel, yLabel, right, residuals, references = [], letter }) => {
    const before = letter ? `${letter}: ` : "";
    return [
      ...series.flatMap((s) => {
        const title = s.right && right ? right.label : yLabel;
        return [
          { x: s.x, y: s.y, shift: s.shift ?? 0, label: before + s.label, across: xLabel, title },
          ...(s.spread ? [{ x: s.x, y: s.spread, shift: 0, label: `${before}${s.label}, standard deviation`, across: xLabel, title }] : []),
        ];
      }),
      ...(residuals ? [{ ...residuals, shift: 0, label: `${before}Residuals`, across: xLabel, title: "Residual (\u03c3)" }] : []),
      ...references.map((r) => ({ x: Float64Array.from(r.lines, (l) => l.x), y: Float64Array.from(r.lines, (l) => 100 * l.height), shift: 0, label: `${before}${r.name}, lines`, across: xLabel, title: "Strength (%)" })),
    ];
  });
  const maps = sheets.flatMap(({ table, letter }) => (table ? [{ ...table, before: letter ? `${letter}: ` : "" }] : []));
  const wide = (g: Grid, first: string, rest: (j: number) => string) => [first, ...Array.from(g.y, (_, j) => rest(j))].join(",");
  const rows = [
    [...all.map((s) => `${cell(strip(s.label))},`), ...maps.map((m) => wide(m.grid, cell(m.before + strip(m.label)), (j) => (j ? "" : cell(strip(m.yLabel)))))].join(","),
    [...all.map((s) => `${cell(strip(s.across))},${cell(strip(s.title))}`), ...maps.map((m) => wide(m.grid, cell(strip(m.xLabel)), (j) => num(m.grid.y[j])))].join(","),
  ];
  const n = Math.max(0, ...all.map((s) => s.x.length), ...maps.map((m) => m.grid.x.length));
  for (let i = 0; i < n; i++) {
    rows.push([
      ...all.map((s) => (i < s.x.length ? `${num(s.x[i])},${num(s.y[i] - s.shift)}` : ",")),
      ...maps.map(({ grid: g }) => wide(g, i < g.x.length ? num(g.x[i]) : "", (j) => (i < g.x.length ? num(g.z[j * g.x.length + i]) : ""))),
    ].join(","));
  }
  return `${rows.join("\r\n")}\r\n`;
}
