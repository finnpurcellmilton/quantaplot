import type { Series } from "./figure";

const cell = (s: string) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
const num = (v: number) => (Number.isFinite(v) ? String(Number(v.toPrecision(9))) : "");

/**
 * The plotted numbers as x, y column pairs with the trace name above, the layout Cary software
 * writes, so that Origin and Excel open it and this program reads it back.
 */
export function toCsv(series: Series[], xLabel: string, yLabel: string, residuals?: { x: Float64Array; y: Float64Array }): string {
  const strip = (s: string) => s.replace(/[_^]\{([^{}]*)\}/g, "$1");
  const all = [...series.map((s) => ({ ...s, title: yLabel })), ...(residuals ? [{ ...residuals, label: "Residuals", title: "Residual (\u03c3)" }] : [])];
  const rows = [all.map((s) => `${cell(strip(s.label))},`).join(","), all.map((s) => `${cell(strip(xLabel))},${cell(strip(s.title))}`).join(",")];
  const n = Math.max(0, ...all.map((s) => s.x.length));
  for (let i = 0; i < n; i++) rows.push(all.map((s) => (i < s.x.length ? `${num(s.x[i])},${num(s.y[i] - ("shift" in s ? (s.shift ?? 0) : 0))}` : ",")).join(","));
  return `${rows.join("\r\n")}\r\n`;
}
