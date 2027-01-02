/** The simulated examples on the start page. */

import type { Spectrum } from "../core/types";
import { exampleCv } from "../example-cv";
import { exampleBattery } from "../example-battery";
import { exampleDsc, exampleTga } from "../example-heat";
import { exampleGas } from "../example-gas";
import { exampleImpedance } from "../example-eis";
import { exampleSizes } from "../example-sizes";
import { example, exampleCd, exampleDecay, exampleInfrared, exampleRuns, exampleScan } from "../example";
import type { Micrograph } from "../core/micrograph";
import { exampleAfm } from "../example-afm";
import { exampleMicrographs, exampleXrays } from "../example-micrographs";
import { exampleXps } from "../example-xps";
import { exampleXrd } from "../example-xrd";
import { exampleNmr } from "../example-nmr";
import { exampleNmr2d } from "../example-nmr2d";
import { areaBoxes } from "./areas";
import { el } from "./dom";
import { setGroup } from "./figure";
import { update } from "./list";
import { $, IMAGE, now, paper } from "./now";
import { add } from "./opening";
import { micrographs } from "./tools";

/** Simulated data of one kind, and of many for figures with several panels. */
const EXAMPLES: Record<string, () => Spectrum[]> = {
  spectra: example,
  decay: exampleDecay,
  infrared: exampleInfrared,
  cd: exampleCd,
  scan: exampleScan,
  nmr: exampleNmr,
  nmr2d: exampleNmr2d,
  chrom: exampleRuns,
  cv: exampleCv,
  eis: exampleImpedance,
  bat: exampleBattery,
  dsc: exampleDsc,
  tga: exampleTga,
  sizes: exampleSizes,
  gas: exampleGas,
  xrd: exampleXrd,
  edx: exampleXrays,
  xps: exampleXps,
};
/** Some take seconds to simulate on a phone, so the button says that it was pressed before the page is busy with it. */
async function showExample(b: HTMLElement, make: () => Spectrum[], pictures?: () => Micrograph[]): Promise<void> {
  if ($("examples").getAttribute("aria-busy")) return;
  const said = $("h-examples").textContent;
  $("h-examples").textContent = "One moment, the data are being simulated";
  $("examples").setAttribute("aria-busy", "true");
  b.classList.add("primary");
  try {
    await new Promise((r) => setTimeout(r, 30));
    putExample(make(), pictures);
    // the button is gone with the start page, so the keyboard goes on from the figure
    if ($("empty").hidden && [document.body, b].includes(document.activeElement as HTMLElement)) paper.focus({ preventScroll: true });
  } finally {
    $("h-examples").textContent = said;
    $("examples").removeAttribute("aria-busy");
    b.classList.remove("primary");
  }
}
function putExample(spectra: Spectrum[], pictures?: () => Micrograph[]): void {
  // something else can have been opened in the meantime
  if ($("empty").hidden) return;
  now.mapped = new Set();
  if (spectra.length) add(spectra);
  if (pictures) micrographs.add(pictures());
  if (!spectra.length) setGroup(IMAGE);
  update();
}
for (const b of $("examples").querySelectorAll<HTMLElement>("[data-of]")) b.addEventListener("click", () => void showExample(b, EXAMPLES[b.dataset.of!] ?? (() => []), { pictures: exampleMicrographs, afm: exampleAfm }[b.dataset.of!]));
$("example").addEventListener("click", () => void showExample($("example"), () => ["spectra", "decay", "infrared", "nmr", "nmr2d", "chrom", "cv", "eis", "bat", "dsc", "sizes", "gas", "xrd", "edx", "xps"].flatMap((k) => EXAMPLES[k]()), exampleMicrographs));

$("areas").append(areaBoxes("What do you work on?", el("p", { className: "small" }, "Its tools then stand beside the others at once. Without a tick you find them under \u201cMore tools\u201d.")));
