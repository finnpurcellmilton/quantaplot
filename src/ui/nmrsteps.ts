import { canTurn, develop, NUCLEI, nucleusText, startWith, type Nmr, type NmrHow } from "../core/nmr";
import { hasNmr, linesOf, nameAt, placeIn, placesOf, placeText, referenceName, type NmrTrace } from "../core/nmrsignals";
import { menuNames } from "../core/names";
import { SOLVENT } from "../core/shifts";
import type { Trace } from "../core/trace";
import { choice, el, field, rich } from "./dom";
import { keeping } from "./leaving";

export interface NmrHost {
  /** Traces in the group on screen, hidden ones included. */
  traces(): Trace[];
  /** The numbers of some traces changed, or what is known about them. */
  changed(which: Trace[]): void;
  /** Draw nothing but the figure again, while a slider moves. */
  quick(): void;
}

const bare = (s: string) => s.replace(/[_^]\{([^{}]*)\}/g, "$1");
const minus = (s: string) => s.replace(/-(?=\d)/g, "\u2212");
const EVERY = "every";

/** Take the steps from the signal to the spectrum again, after one of them was changed. */
export function treat(t: Trace, how: Partial<NmrHow>, about: Partial<Nmr> = {}): void {
  const n = t.nmr!;
  t.nmr = { ...n, ...about, how: { ...n.how, ...how } };
  const { x, y } = develop(t.nmr);
  [t.x, t.y] = [x, y];
}


/** Move a spectrum so that a peak lies where it belongs. */
export function place(t: Trace, by: number, name: string, should: number): void {
  treat(t, { moved: t.nmr!.how.moved + by, by: referenceName(t as Trace & NmrTrace, name, should) });
}

/** From the recorded signal to a spectrum: the phase, the baseline and where 0 ppm is. */
export function createNmrSteps(root: HTMLDetailsElement, host: NmrHost) {
  let target = EVERY;
  const inside = el("div", { className: "inside" });
  root.append(inside);
  root.ontoggle = () => render();

  const changed = (list: Trace[]) => keeping(() => host.changed(list));
  const usable = () => host.traces().filter(hasNmr);
  function targets(): (Trace & NmrTrace)[] {
    const list = usable();
    const one = list.find((t) => String(t.id) === target);
    if (one) return [one];
    const plotted = list.filter((t) => t.visible);
    return plotted.length ? plotted : list;
  }

  function set(how: Partial<NmrHow> | ((t: Trace & NmrTrace) => Partial<NmrHow>), about: Partial<Nmr> = {}): void {
    const list = targets();
    for (const t of list) treat(t, typeof how === "function" ? how(t) : how, about);
    changed(list);
  }

  /** What all targets have in common, or undefined. */
  function common<T>(of: (t: Trace & NmrTrace) => T): T | undefined {
    const [first, ...rest] = targets().map(of);
    return rest.every((v) => v === first) ? first : undefined;
  }

  function numberBox(value: number | undefined, label: string, change: (v: number) => void, step = "any"): HTMLInputElement {
    const b = el("input", { type: "number", step, value: value === undefined ? "" : String(value), placeholder: value === undefined ? "differs" : "" });
    b.setAttribute("aria-label", label);
    b.onchange = () => b.value.trim() !== "" && Number.isFinite(Number(b.value)) && change(Number(b.value));
    return b;
  }

  function phase(t: Trace & NmrTrace): HTMLElement {
    const now = develop(t.nmr).phase ?? { zero: 0, first: 0, pivot: tallest(t) };
    const own = t.nmr.how.phase !== undefined;
    const auto = t.nmr.how.from === "signal" && t.nmr.fid !== undefined;
    const block = el("fieldset", {}, el("legend", {}, "Phase"));
    const row = el("div", { className: "fields" });
    const turn = (key: "zero" | "first", label: string, most: number) => {
      const slider = el("input", { type: "range", min: String(-most), max: String(most), step: "0.5", value: String(now[key]) });
      const box = el("input", { type: "number", step: "0.5", value: now[key].toFixed(1).replace(/^-0\.0$/, "0.0") });
      slider.setAttribute("aria-label", `${label}, slider`);
      box.setAttribute("aria-label", `${label}, in degrees`);
      const to = (v: number) => treat(t, { phase: { ...now, [key]: v } });
      slider.oninput = () => {
        now[key] = Number(slider.value);
        box.value = slider.value;
        to(now[key]);
        host.quick();
      };
      slider.onchange = () => changed([t]);
      box.onchange = () => {
        if (!Number.isFinite(Number(box.value))) return;
        now[key] = Number(box.value);
        to(now[key]);
        changed([t]);
      };
      return el("label", { className: "wide" }, `${label} (\u00b0)`, el("span", { className: "slide" }, slider, box));
    };
    row.append(turn("zero", "Zero-order phase", 180), turn("first", "First-order phase", 360));
    row.append(field("Pivot (ppm)", numberBox(Number((now.pivot + t.nmr.how.moved).toFixed(3)), "Pivot: the shift at which the first-order phase changes nothing, in ppm", (v) => {
      const pivot = v - t.nmr.how.moved;
      // the spectrum stays as it is, and only the point that it turns around moves
      const share = (pivot - now.pivot) / (t.x[t.x.length - 1] - t.x[0]);
      treat(t, { phase: { zero: now.zero + now.first * share, first: now.first, pivot } });
      changed([t]);
    })));
    block.append(row);
    const buttons = el("div", { className: "row" }, el("button", { type: "button", className: "quiet", id: "upside-down", onclick: () => {
      treat(t, { phase: { ...now, zero: now.zero > 0 ? now.zero - 180 : now.zero + 180 } });
      changed([t]);
    } }, "Invert the spectrum"));
    if (own) buttons.append(el("button", { type: "button", className: "quiet", id: "phase-again", onclick: () => {
      treat(t, { phase: undefined });
      changed([t]);
    } }, auto ? "Automatic phase correction" : "As in the file"));
    block.append(buttons);
    return block;
  }

  const tallest = (t: Trace & NmrTrace) => {
    let best = 0;
    for (let i = 0; i < t.y.length; i++) if (t.y[i] > t.y[best]) best = i;
    return t.x[best] - t.nmr.how.moved;
  };

  function reference(t: Trace & NmrTrace): HTMLElement {
    const { nucleus, how } = t.nmr;
    const H = nucleus === "1H";
    const digits = H ? 3 : 2;
    const block = el("fieldset", {}, el("legend", {}, "Referencing (0 ppm)"));
    const m = placeIn(t);
    if (m) {
      const { right, text } = placeText(t, m);
      block.append(el("p", { className: "small" }, rich(text)));
      if (!right) block.append(el("button", { type: "button", id: "place-known", onclick: () => {
        place(t, m.by, m.name, m.should);
        changed([t]);
      } }, `Move the spectrum by ${minus(m.by.toFixed(digits))} ppm`));
    }
    const [from, to] = [0, 1].map((i) => {
      const b = el("input", { type: "number", step: "any" });
      b.setAttribute("aria-label", i ? "Where that peak belongs, in ppm" : "Where a peak is now, in ppm");
      return b;
    });
    const go = el("button", { type: "button", id: "place-peak", onclick: () => {
      const [a, b] = [from, to].map((q) => (q.value.trim() === "" ? NaN : Number(q.value)));
      if (!Number.isFinite(a) || !Number.isFinite(b)) return;
      // the nearest peak is meant, as nobody reads a shift to the last digit
      const near = linesOf(t, 0.0005).peaks.filter((q) => Math.abs(q.at - a) < (H ? 0.02 : 0.2)).sort((p, q) => Math.abs(p.at - a) - Math.abs(q.at - a))[0]?.at ?? a;
      place(t, b - near, nameAt(t, b) ?? "a known peak", b);
      changed([t]);
    } }, "Move");
    block.append(el("div", { className: "row place" }, "The peak at ", from, " belongs at ", to, " ppm ", go));
    if (how.moved || how.by) {
      block.append(el("p", { className: "small" }, rich(`Moved by ${minus(how.moved.toFixed(digits + 1))} ppm${how.by ? `, with ${how.by}` : ""}. `), el("button", { type: "button", className: "undo", id: "place-back", onclick: () => {
        treat(t, { moved: 0, by: undefined });
        changed([t]);
      } }, "Move it back")));
    }
    return block;
  }

  /** The same for several spectra. Each goes by its own peak, and those that somebody placed stay. */
  function references(list: (Trace & NmrTrace)[]): HTMLElement {
    const block = el("fieldset", {}, el("legend", {}, "Referencing (0 ppm)"));
    const digits = list.every((t) => t.nmr.nucleus === "1H") ? 3 : 2;
    const { move, right, unsure, unknown, placed } = placesOf(list);
    const of = (n: number) => (n < list.length ? `${n} of the ${list.length} spectra` : n === 2 ? "both spectra" : `all ${n} spectra`);
    const range = (by: number[]) => [...new Set([Math.min(...by), Math.max(...by)].map((v) => minus(v.toFixed(digits))))].join(" to ");
    const line = (text: string, ...more: HTMLElement[]) => block.append(el("p", { className: "small" }, rich(text), ...more));
    if (move.length) {
      const names = [...new Set(move.map(({ m }) => m.name))];
      const [one] = names;
      line(`In ${of(move.length)}, ${names.length === 1 ? one : "the solvent or the reference"} isn\u2019t where it belongs. To put it there, ${move.length === 1 ? "it moves" : "they move"} by ${range(move.map(({ m }) => m.by))} ppm.`);
      block.append(el("button", { type: "button", id: "place-each", onclick: () => {
        for (const { t, m } of move) place(t, m.by, m.name, m.should);
        changed(move.map(({ t }) => t));
      } }, `Set each to its own ${names.length === 1 ? bare(one) : "solvent"}`));
    }
    if (right.length) line(`In ${of(right.length)}, the solvent or the reference is where it belongs.`);
    const quoted = (some: Trace[]) => some.map((t) => `\u201c${t.name}\u201d`).join(", ");
    if (unsure.length) line(`In ${quoted(unsure.map(({ t }) => t))}, a line could be ${unsure[0].m.name}, but nothing else confirms it. Choose the spectrum above to look at it.`);
    if (unknown.length) line(`No known peak was found in ${quoted(unknown)}.`);
    if (placed.length) line(`Moved: ${of(placed.length)}, by ${range(placed.map((t) => t.nmr.how.moved))} ppm. `, el("button", { type: "button", className: "undo", id: "places-back", onclick: () => {
      for (const t of placed) treat(t, { moved: 0, by: undefined });
      changed(placed);
    } }, "Move them back"));
    return block;
  }

  function render(): void {
    const list = usable();
    root.hidden = !list.length;
    if (root.hidden || !root.open) return;
    if (target !== EVERY && !list.some((t) => String(t.id) === target)) target = EVERY;
    const now = targets();
    const one = now.length === 1 ? now[0] : undefined;
    const body: HTMLElement[] = [];
    if (list.length > 1) body.push(el("div", { className: "fields" }, field("Spectrum", choice([[EVERY, "All that are plotted"], ...menuNames(list.map((t) => t.name)).map((name, i): [string, string] => [String(list[i].id), bare(name)])], target, "Which spectrum to change", (v) => {
      target = v;
      render();
    }))));

    const both = now.every((t) => t.nmr.fid && t.nmr.made);
    const steps = el("div", { className: "fields" });
    if (both) {
      steps.append(field("Begin with", choice([["file", "The spectrum in the file"], ["signal", "The FID"], ...(common((t) => t.nmr.how.from) ? [] : [["", "Differs"] as [string, string]])], common((t) => t.nmr.how.from) ?? "", "What to begin with", (v) => v && set((t) => {
        // each of the two has steps that suit it, but the shifts stay where they were put
        const { moved, by, mirror } = t.nmr.how;
        const usual = startWith(v === "signal" ? { nucleus: t.nmr.nucleus, fid: t.nmr.fid } : t.nmr);
        return { ...usual, moved, by, mirror, phase: undefined };
      }))));
    }
    const fromSignal = now.every((t) => t.nmr.fid && t.nmr.how.from === "signal");
    if (fromSignal) {
      steps.append(
        field("Line broadening (Hz)", numberBox(common((t) => t.nmr.how.broaden), "Line broadening, in Hz", (v) => v >= 0 && v < 1000 && set({ broaden: v }))),
        field("Zero filling", choice([["0", "To a power of two"], ["1", "Twice the points"], ["2", "Four times the points"], ["3", "Eight times the points"], ...(common((t) => t.nmr.how.fill) === undefined ? [["", "Differs"] as [string, string]] : [])], String(common((t) => t.nmr.how.fill) ?? ""), "Zero filling", (v) => v && set({ fill: Number(v) }))),
      );
    }
    const flat = el("input", { type: "checkbox", checked: now.every((t) => t.nmr.how.flat) });
    flat.id = "nmr-flat";
    flat.onchange = () => set({ flat: flat.checked });
    steps.append(el("label", { className: "check" }, flat, " Subtract the baseline"));
    body.push(steps);

    if (one && canTurn(one.nmr)) body.push(phase(one));
    else if (!one) body.push(el("p", { className: "small" }, "Choose one spectrum to change its phase or to move it by hand."));
    body.push(one ? reference(one) : references(now));

    const nucleus = common((t) => t.nmr.nucleus)!;
    const about = el("fieldset", {}, el("legend", {}, "About the spectrum"));
    const fields = el("div", { className: "fields" });
    if (now.some((t) => t.nmr.guessed)) about.append(el("p", { className: "warn" }, "The file doesn\u2019t say all of this, so some of it is a guess."));
    fields.append(
      field("Nucleus", choice([...new Set([nucleus, ...NUCLEI])].map((n): [string, string] => [n, n]), nucleus, "Nucleus", (v) => set({}, { nucleus: v, guessed: undefined }))),
      field("Its frequency (MHz)", numberBox(common((t) => Number(t.nmr.mhz.toFixed(4))), "Frequency of the nucleus, in MHz", (v) => v > 0 && v < 2000 && set({}, { mhz: v, guessed: undefined }))),
      field("Solvent", choice([["", "Not known"], ...Object.entries(SOLVENT).map(([k, s]): [string, string] => [k, bare(s.text)])], common((t) => t.nmr.solvent) ?? "", "Solvent", (v) => set({}, { solvent: v || undefined }))),
    );
    const turned = el("input", { type: "checkbox", checked: now.every((t) => t.nmr.how.mirror === true) });
    turned.onchange = () => set({ mirror: turned.checked || undefined });
    fields.append(el("label", { className: "check" }, turned, " The axis runs the wrong way"));
    about.append(fields);
    body.push(about);
    inside.replaceChildren(...body);
  }

  return { render, name: (t: Trace) => nmrInShort(t) };
}

/** What a spectrum is, for the list: "¹H, 400 MHz, CDCl₃". */
export function nmrInShort(t: Trace): string {
  const n = t.nmr!;
  return [nucleusText(n.nucleus), n.mhz && `${Math.round(n.mhz)} MHz${n.guessed ? "?" : ""}`, n.solvent && (SOLVENT[n.solvent]?.text ?? n.solvent)].filter(Boolean).join(", ");
}
