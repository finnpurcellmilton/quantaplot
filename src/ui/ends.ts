import { el } from "./dom";

type Range = [number, number];

/**
 * The two boxes for a range. One end is typed before the other, and on the way from 2.1 to 2.2 up to 2.3 to 2.4 the new
 * start lies above the old end. So a number that doesn't go with the other one stays in its box, with a word that it isn't
 * used yet, and `take` gets the range once both ends fit.
 */
export function ends(labels: [string, string], range: Range | null | undefined, shown: (end: number) => string, take: (now: Range) => void, { step = "any", read = Number, above = -Infinity }: { step?: string; read?: (typed: string) => number; above?: number } = {}): [HTMLInputElement, HTMLInputElement] {
  const was = [0, 1].map((i) => (range ? shown(range[i]) : ""));
  const said = el("p", { className: "warn" });
  said.setAttribute("role", "status");
  const boxes = was.map((value, i) => {
    const box = el("input", { type: "number", step, value });
    box.setAttribute("aria-label", labels[i]);
    box.onchange = () => {
      const typed = boxes.map((b) => b.value.trim());
      const same = typed.map((v, k) => v === was[k]);
      // an end that nobody typed keeps the digits that its box leaves out
      const now = typed.map((v, k) => (range && same[k] ? range[k] : v ? read(v) : NaN)) as Range;
      const missing = now.some(Number.isNaN);
      const wrong = missing ? "Type both ends" : now[1] <= now[0] ? "Its start has to lie below its end" : now[0] <= above ? `It has to start above ${above}` : "";
      boxes.forEach((b, k) => b.setAttribute("aria-invalid", String(wrong !== "" && (missing ? Number.isNaN(now[k]) : !same[k]))));
      if (wrong) {
        said.textContent = `This range isn\u2019t used yet. ${wrong}.`;
        boxes[1].closest("label")?.after(said);
      } else {
        said.remove();
        if (same.includes(false)) take(now);
      }
    };
    return box;
  });
  return boxes as [HTMLInputElement, HTMLInputElement];
}
