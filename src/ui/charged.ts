import { plain } from "../core/ink";
import { FIXED, foundAt, isPhoto, sampleOf } from "../core/photo";
import type { Charge, Prep } from "../core/prepare";
import type { Trace } from "../core/trace";
import { choice, el } from "./dom";

/* The charge that a sample held while its photoelectrons were counted. All regions of a sample are moved together. */

interface Tools {
  /** Change a step for all of these traces, and for the other regions of their samples. */
  set(step: (t: Trace) => Prep): void;
  common<T>(of: (t: Trace) => T): T | undefined;
  field(label: string, control: HTMLElement): HTMLElement;
  all(): Trace[];
}

/** Anything else that is known, such as the Fermi edge or a line of the substrate. */
const OTHER = "other";
const known = (line: string | undefined) => FIXED.some((f) => f.line === line);

/** The other regions of the samples that these traces belong to. */
export function matesOf(list: Trace[], all: Trace[]): Trace[] {
  const samples = new Set(list.filter(isPhoto).map(sampleOf));
  return all.filter((t) => isPhoto(t) && !list.includes(t) && samples.has(sampleOf(t)));
}

/**
 * Where this line was recorded for the sample of a trace. Regions that were opened from files of their own don't say
 * which belong together, so a line that only one of the chosen traces shows counts for all of them.
 */
export function lineFor(line: string, t: Trace, all: Trace[], beside: Trace[]): { at: number; name: string; own: boolean } | null {
  const mine = foundAt(line, all.filter((q) => isPhoto(q) && sampleOf(q) === sampleOf(t)));
  if (mine) return { ...mine, own: true };
  const others = beside.flatMap((q) => foundAt(line, [q]) ?? []);
  return others.length === 1 ? { ...others[0], own: false } : null;
}

export function chargedForm() {
  /** Lines were asked for that some samples don't show. */
  let lacking = "";

  function build(now: Trace[], { set, common, field, all }: Tools): HTMLElement[] {
    const some = now.filter(isPhoto);
    if (!some.length) return [];
    const line = common((t) => t.prep?.charge?.line);
    const any = some.some((t) => t.prep?.charge);
    const value = line === undefined ? "" : known(line) ? line : OTHER;
    const take = (v: string) => {
      const to = FIXED.find((f) => f.line === v)?.to;
      const without = to === undefined ? [] : [...new Set(some.filter((t) => !lineFor(v, t, all(), some)).map((t) => t.photo?.sample || t.name))];
      lacking = without.length ? `No ${v.replace(/_\{(.*?)\}/, " $1")} line was found for ${without.slice(0, 3).join(", ")}${without.length > 3 ? " and others" : ""}, so nothing was changed there. Choose \u201cAnother line\u201d to type its energy.` : "";
      set((t): Prep => {
        if (!isPhoto(t)) return {};
        if (v === OTHER) return { charge: t.prep?.charge && !known(t.prep.charge.line) ? t.prep.charge : { line: "reference", at: 0, to: 0 } };
        const found = v === "" ? null : lineFor(v, t, all(), some);
        return { charge: found && to !== undefined ? { line: v, at: found.at, to } : undefined };
      });
    };
    const out = [
      field("Correct the charge with", choice([["", any && line === undefined ? "Differs" : "None"], ...FIXED.map((f): [string, string] => [f.line, `${plain(f.line)}, ${f.to.toFixed(1)} eV (${f.what})`]), [OTHER, "Another line"]], value, "Correct the charge with", take)),
    ];
    if (value === "C 1s") out.push(el("p", { className: "small" }, "This is for a sample that holds little carbon of its own. It isn\u2019t for polymers and carbons, whose own line lies elsewhere."));
    if (any) {
      const box = (label: string, said: string, key: "at" | "to") => {
        const v = common((t) => t.prep?.charge?.[key]);
        const b = el("input", { type: "number", step: "any", value: v === undefined ? "" : String(v), placeholder: "differs" });
        b.setAttribute("aria-label", said);
        b.onchange = () => {
          const typed = Number(b.value);
          if (b.value.trim() !== "" && Number.isFinite(typed)) set((t) => (t.prep?.charge ? { charge: { ...t.prep.charge, [key]: typed } } : {}));
        };
        return field(label, b);
      };
      if (value === OTHER) {
        const name = el("input", { type: "text", value: line === "reference" ? "" : line!, placeholder: "such as Fermi edge", spellcheck: false });
        name.setAttribute("aria-label", "Name of the line");
        name.onchange = () => set((t): Prep => (t.prep?.charge ? { charge: { ...t.prep.charge, line: name.value.trim() || "reference" } satisfies Charge } : {}));
        out.push(field("Name of the line", name));
      }
      out.push(box("It was found at (eV)", "Energy at which the line was found", "at"), box("It belongs at (eV)", "Energy where the line belongs", "to"));
    }
    return out;
  }

  return {
    build,
    notes: () => (lacking ? [lacking] : []),
    reset(): void {
      lacking = "";
    },
  };
}
