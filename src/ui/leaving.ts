/** Is a button of the mouse down? A click is lost when its target is replaced before the button comes up. */
let pressed = false;
addEventListener("pointerdown", () => (pressed = true), { capture: true });
for (const type of ["pointerup", "pointercancel"]) addEventListener(type, () => (pressed = false), { capture: true });

/** What finds a control again after its part of the page was drawn anew. */
function same(e: Element | null): string | undefined {
  if (!(e instanceof HTMLElement)) return undefined;
  if (e.dataset.key) return `[data-key="${CSS.escape(e.dataset.key)}"]`;
  if (e.id) return `#${CSS.escape(e.id)}`;
  const label = e.getAttribute("aria-label");
  return label ? `[aria-label="${CSS.escape(label)}"]` : undefined;
}

/**
 * Draw a part of the page again after a box in it was left or changed. The keyboard stays where it was, and it waits
 * until the click that left the box has arrived.
 */
export function afterLeaving(root: HTMLElement, work: () => void): void {
  const go = () => {
    const at = root.contains(document.activeElement) ? same(document.activeElement) : undefined;
    work();
    if (at) root.querySelector<HTMLElement>(at)?.focus();
  };
  setTimeout(() => (pressed ? addEventListener("pointerup", () => setTimeout(go), { once: true }) : go()));
}
