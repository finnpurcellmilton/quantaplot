/** Saving the figure, its numbers and the work. */

import { type Sheet, toCsv } from "../core/csv";
import { fileName } from "../core/labels";
import { packPicture, packSpectrum } from "../core/pack";
import { setDpi } from "../core/png";
import { writeTiff } from "../core/tiffout";
import { writeWork } from "../core/work";
import { version } from "../../package.json";
import { say } from "./aloud";
import { copyMade } from "./clipboard";
import { sheet } from "./dom";
import { pdf } from "./pdf";
import { build, figureNow } from "./figure";
import { $, beside, groupName, IMAGE, NEW_WORK, now, type Paper, select, shown } from "./now";
import { each, letterAt } from "./panels";
import { snapshot } from "./restoring";
import { barsNow } from "./scale";
import { drafts, micrographs, sides } from "./tools";

const tooLarge = () => new Error("the figure has more dots than this browser can draw. Choose a lower resolution, or save it as PDF or SVG");

/** The figure in dots, on white. */
async function dots(dpi: number, { svg, widthCm, heightCm }: Paper = figureNow(dpi)): Promise<CanvasRenderingContext2D> {
  const [width, height] = [widthCm, heightCm].map((cm) => Math.round((cm / 2.54) * dpi));
  const paper = sheet(width, height);
  if (!paper) throw tooLarge();
  // the last row or column of dots is seldom full, and one that is partly see-through is a grey line on a dark slide
  paper.fillStyle = "#fff";
  paper.fillRect(0, 0, width, height);
  const sized = svg.replace(/width="[\d.]+cm" height="[\d.]+cm"/, `width="${width}" height="${height}"`);
  const url = URL.createObjectURL(new Blob([sized], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    paper.drawImage(img, 0, 0);
  } finally {
    URL.revokeObjectURL(url);
  }
  return paper;
}

export async function png(dpi: number, paper?: Paper): Promise<Blob> {
  const { canvas } = await dots(dpi, paper);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  if (!blob) throw tooLarge();
  return new Blob([setDpi(new Uint8Array(await blob.arrayBuffer()), dpi)], { type: "image/png" });
}

export function download(blob: Blob, name: string): void {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  const told = ($("saved").textContent = `Saved ${name} to your downloads.`);
  // Ctrl+S works while the part of the page with that line is behind another one, where nobody would hear of it
  if (!$("saved").checkVisibility()) say(told, "saved");
}

/** What files of the figure are called, so that several can be told apart: like the work that was opened, or after the first sample on the figure. */
export function called(): string {
  const work = now.workName.replace(/\.[^.]+$/, "");
  if (!/^work\b/i.test(work)) return work;
  const nameOf = () => (now.group === IMAGE ? micrographs.current()?.name : shown()[0]?.name);
  const first = now.whole ? each(nameOf).find(Boolean) : nameOf();
  return first ? fileName(`${now.whole ? "Figure" : groupName(now.group)} ${first}`) : "figure";
}

function saving(id: string, work: () => Promise<void> | void): void {
  $(id).addEventListener("click", async () => {
    $("saved").textContent = "";
    try {
      await work();
      now.unsaved = false;
    } catch (e) {
      $("saved").textContent = `That didn't work: ${(e as Error).message}.`;
      sides.bring($("saved"));
    }
  });
}

saving("png", async () => download(await png(Number(select("dpi").value)), `${called()}.png`));
saving("tiff", async () => {
  const dpi = Number(select("dpi").value);
  const from = await dots(dpi);
  const { width, height } = from.canvas;
  download(writeTiff(width, height, dpi, (row, count) => from.getImageData(0, row, width, count).data), `${called()}.tif`);
});
saving("svg", () => download(new Blob([figureNow(600).svg], { type: "image/svg+xml" }), `${called()}.svg`));
saving("pdf", async () => download(await pdf(figureNow(600).svg), `${called()}.pdf`));
saving("csv", () => {
  const sheet = (letter?: string): Sheet[] => {
    const { series, options, own } = build();
    if (own?.names) return [{ series: [], xLabel: options.xLabel, yLabel: options.yLabel, named: barsNow().traces, order: own.names, letter }];
    return [...(own?.sheet ? [{ series: [], xLabel: options.xLabel, yLabel: options.yLabel, table: own.sheet, letter }] : series.length ? [{ series, ...options, letter }] : []), ...(now.group === IMAGE ? micrographs.sheets(letter) : [])];
  };
  const sheets = now.whole ? each((i) => sheet([beside() > 1 ? letterAt(i) : "", i && now.panels[i].inset ? "inset" : ""].filter(Boolean).join(" "))).flat() : sheet();
  if (!sheets.length) throw new Error(now.group === IMAGE ? "there are no numbers to save yet, so measure something on the picture first" : "there is no curve on the figure, so tick one in the list first");
  // the byte-order mark makes Excel read accents and superscripts correctly
  download(new Blob(["\ufeff", toCsv(...sheets)], { type: "text/csv" }), `${called()}.csv`);
});
/** Saves the work and says what the file is called. */
export async function saveWork(): Promise<string> {
  const work = snapshot();
  const first = work.traces[0]?.name ?? work.pictures[0]?.name;
  const name = now.workName === NEW_WORK && first ? `${fileName(`Work ${first}`)}.quantaplot` : now.workName;
  const pictures = await Promise.all(work.pictures.map(packPicture));
  const packed = await Promise.all(work.traces.map(packSpectrum));
  download(new Blob([writeWork({ saved: new Date().toISOString(), ...work, traces: packed, pictures }, version)], { type: "application/json" }), name);
  drafts.saved(work);
  return name;
}
saving("work", async () => void (await saveWork()));
saving("copy", async () => {
  await copyMade({ "image/png": png(Number(select("dpi").value)) });
  $("saved").textContent = "Copied. Paste it into Word or PowerPoint, then set the width to match the size above.";
});
