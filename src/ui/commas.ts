/*
 * Browsers leave out what they can't use in a box for numbers, and say nothing. Where they write 1.5 with a point, "1,5" became
 * 15, and a result that was copied from this page, "\u22125.2" or "2.3 \u00d7 10\u2075", became 5.2 or 2.310.
 */

import { plainNumber } from "../core/typed";

const DECIMAL_COMMA = new Intl.NumberFormat().format(1.5).includes(",");
const isBox = (e: EventTarget | null): e is HTMLInputElement => e instanceof HTMLInputElement && e.type === "number" && !e.readOnly;
/** Types it where the cursor is. No other way knows that place in a box for numbers. */
const put = (text: string): boolean => document.execCommand("insertText", false, text);

/** The box whose point was typed as a comma. */
let comma: HTMLInputElement | undefined;

function typed(e: Event, letter: string | null): void {
  if (letter !== "," || !isBox(e.target)) return;
  const box = e.target;
  const had = box.value;
  // a second one shows that they part thousands
  if (comma === box && had.includes(".")) {
    e.preventDefault();
    box.select();
    put(had.replace(".", ""));
    comma = undefined;
  } else if (!had.includes(".") && put(".")) {
    e.preventDefault();
    comma = box;
  }
}

// Safari has taken the comma out before it tells what is typed, and the keys on a phone have no names
addEventListener("keydown", (e) => typed(e, e.ctrlKey || e.metaKey || e.altKey ? null : e.key), { capture: true });
addEventListener("beforeinput", (e) => typed(e, e.data), { capture: true });
addEventListener("keydown", (e) => {
  if (e.key === "." && e.target === comma) comma = undefined;
}, { capture: true });

addEventListener("paste", (e) => {
  const plain = isBox(e.target) ? plainNumber(e.clipboardData?.getData("text/plain") ?? "", DECIMAL_COMMA) : undefined;
  if (plain !== undefined && put(plain)) e.preventDefault();
}, { capture: true });

// before anything else hears of the number
addEventListener("change", (e) => {
  const box = comma;
  if (!box || e.target !== box) return;
  comma = undefined;
  const plain = plainNumber(box.value.replace(".", ","), DECIMAL_COMMA);
  if (plain === undefined || plain === box.value) return;
  box.value = plain;
  // some boxes are followed while somebody types
  box.dispatchEvent(new Event("input", { bubbles: true }));
}, { capture: true });
