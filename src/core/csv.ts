import type { Series } from "./figure";
import type { Points } from "./process";

const cell = (s: string) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
const num = (v: number) => (Number.isFinite(v) ? String(Number(v.toPrecision(9))) : "");

export interface Sheet {
  series: Series[];
  xLabel: string;
  yLabel: string;
  residuals?: Points;
  /** The letter of the panel, where there are several. */
  letter?: string;
}

/**
 * The plotted numbers as x, y column pairs with the trace name above, the layout Cary software
 * writes, so that Origin and Excel open it and this program reads it back. Panels go side by side.
 */
export function toCsv(...sheets: Sheet[]): string {
  const strip = (s: string) => s.replace(/[_^]\{([^{}]*)\}/g, "$1");
  const all = sheets.flatMap(({ series, xLabel, yLabel, residuals, letter }) => {
    const before = letter ? `${letter}: ` : "";
    return [
      ...series.map((s) => ({ x: s.x, y: s.y, shift: s.shift ?? 0, label: before + s.label, across: xLabel, title: yLabel })),
      ...(residuals ? [{ ...residuals, shift: 0, label: `${before}Residuals`, across: xLabel, title: "Residual (\u03c3)" }] : []),
    ];
  });
  const rows = [all.map((s) => `${cell(strip(s.label))},`).join(","), all.map((s) => `${cell(strip(s.across))},${cell(strip(s.title))}`).join(",")];
  const n = Math.max(0, ...all.map((s) => s.x.length));
  for (let i = 0; i < n; i++) rows.push(all.map((s) => (i < s.x.length ? `${num(s.x[i])},${num(s.y[i] - s.shift)}` : ",")).join(","));
  return `${rows.join("\r\n")}\r\n`;
}
