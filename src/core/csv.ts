import type { Series } from "./figure";

const cell = (s: string) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
const num = (v: number) => (Number.isFinite(v) ? String(Number(v.toPrecision(9))) : "");

/**
 * The plotted numbers as x, y column pairs with the trace name above, the layout Cary software
 * writes, so that Origin and Excel open it and this program reads it back.
 */
export function toCsv(series: Series[], xLabel: string, yLabel: string): string {
  const strip = (s: string) => s.replace(/[_^]\{([^{}]*)\}/g, "$1");
  const rows = [series.map((s) => `${cell(strip(s.label))},`).join(","), series.map(() => `${cell(strip(xLabel))},${cell(strip(yLabel))}`).join(",")];
  const n = Math.max(0, ...series.map((s) => s.x.length));
  for (let i = 0; i < n; i++) rows.push(series.map((s) => (i < s.x.length ? `${num(s.x[i])},${num(s.y[i])}` : ",")).join(","));
  return `${rows.join("\r\n")}\r\n`;
}
