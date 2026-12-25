/** Saving the figure, its numbers and the work. */

import { type Sheet, toCsv } from "../core/csv";
import { packPicture, packSpectrum } from "../core/pack";
import { setDpi } from "../core/png";
import { writeTiff } from "../core/tiffout";
import { writeWork } from "../core/work";
import { version } from "../../package.json";
import { printDrawing, PRINTING } from "./print";
import { build, figureNow } from "./figure";
import { $, beside, IMAGE, now, type Paper, select } from "./now";
import { each, letterAt } from "./panels";
import { snapshot } from "./restoring";
import { barsNow } from "./scale";
import { drafts, micrographs } from "./tools";

/** The figure in dots, on white. */
async function dots(dpi: number, { svg, widthCm, heightCm }: Paper = figureNow(dpi)): Promise<HTMLCanvasElement> {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round((widthCm / 2.54) * dpi);
  canvas.height = Math.round((heightCm / 2.54) * dpi);
  const sized = svg.replace(/width="[\d.]+cm" height="[\d.]+cm"/, `width="${canvas.width}" height="${canvas.height}"`);
  const url = URL.createObjectURL(new Blob([sized], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    canvas.getContext("2d", { willReadFrequently: true })!.drawImage(img, 0, 0);
  } finally {
    URL.revokeObjectURL(url);
  }
  return canvas;
}

export async function png(dpi: number, paper?: Paper): Promise<Blob> {
  const canvas = await dots(dpi, paper);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  if (!blob) throw new Error("the figure is too large at this resolution");
  return new Blob([setDpi(new Uint8Array(await blob.arrayBuffer()), dpi)], { type: "image/png" });
}

export function download(blob: Blob, name: string): void {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  $("saved").textContent = `Saved ${name} to your downloads.`;
}

function saving(id: string, work: () => Promise<void> | void): void {
  $(id).addEventListener("click", async () => {
    $("saved").textContent = "";
    try {
      await work();
      now.unsaved = false;
    } catch (e) {
      $("saved").textContent = `That didn't work: ${(e as Error).message}.`;
    }
  });
}

saving("png", async () => download(await png(Number(select("dpi").value)), "figure.png"));
saving("tiff", async () => {
  const dpi = Number(select("dpi").value);
  const canvas = await dots(dpi);
  const from = canvas.getContext("2d", { willReadFrequently: true })!;
  download(writeTiff(canvas.width, canvas.height, dpi, (row, count) => from.getImageData(0, row, canvas.width, count).data), "figure.tif");
});
saving("svg", () => download(new Blob([figureNow(600).svg], { type: "image/svg+xml" }), "figure.svg"));
saving("pdf", async () => {
  $("saved").textContent = PRINTING;
  await printDrawing(figureNow(600).svg, "figure");
});
saving("csv", () => {
  const sheet = (letter?: string): Sheet[] => {
    const { series, options, own } = build();
    if (own?.names) return [{ series: [], xLabel: options.xLabel, yLabel: options.yLabel, named: barsNow().traces, order: own.names, letter }];
    return [...(own?.sheet ? [{ series: [], xLabel: options.xLabel, yLabel: options.yLabel, table: own.sheet, letter }] : series.length ? [{ series, ...options, letter }] : []), ...(now.group === IMAGE ? micrographs.sheets(letter) : [])];
  };
  const sheets = now.whole ? each((i) => sheet([beside() > 1 ? letterAt(i) : "", i && now.panels[i].inset ? "inset" : ""].filter(Boolean).join(" "))).flat() : sheet();
  if (!sheets.length) throw new Error(now.group === IMAGE ? "there are no numbers to save yet, so measure something on the picture first" : "there is no curve on the figure, so tick one in the list first");
  // the byte-order mark makes Excel read accents and superscripts correctly
  download(new Blob(["\ufeff", toCsv(...sheets)], { type: "text/csv" }), "figure.csv");
});
export async function saveWork(): Promise<void> {
  const work = snapshot();
  const pictures = await Promise.all(work.pictures.map(packPicture));
  const packed = await Promise.all(work.traces.map(packSpectrum));
  download(new Blob([writeWork({ ...work, traces: packed, pictures }, version)], { type: "application/json" }), now.workName);
  drafts.saved(work);
}
saving("work", saveWork);
saving("copy", async () => {
  await navigator.clipboard.write([new ClipboardItem({ "image/png": png(Number(select("dpi").value)) })]);
  $("saved").textContent = "Copied. Paste it into Word or PowerPoint, then set the width to match the size above.";
});
