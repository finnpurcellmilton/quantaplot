import { gAt, gReport, gSpectrum, gText, type GInput, type GSpectrum } from "../core/cd";
import { scaledTitle } from "../core/labels";
import { toUnit } from "../core/process";
import type { Spectrum } from "../core/types";
import { figure, peakRows } from "../core/working";
import { exampleCd } from "../example";
import { choice, el, pointing, rich, table } from "./dom";
import { taken, type Parts, type ToolPanel, type View } from "./panel";
import type { Trace } from "../core/trace";

export function gTool(p: Parts): ToolPanel {
  const { host, form, answer, field, number, pick, options, say, show, again } = p;
  const start = () => ({
    cd: undefined as number | undefined,
    abs: undefined as number | undefined,
    cdBlank: undefined as number | undefined,
    absBlank: undefined as number | undefined,
    zero: "",
    factor: "1",
    least: "0.05",
    /** Wavelength to show the working for: a band in the table, or typed. */
    at: undefined as number | undefined,
    typed: "",
  });
  let set = start();

  const cds = () => host.traces().filter((t) => t.kind === "cd" && !scaledTitle(t));
  const absorptions = () => host.traces().filter((t) => t.kind === "absorption" && !scaledTitle(t));
  const byId = (id: number | undefined) => host.traces().find((t) => t.id === id);
  const ready = () => cds().length > 0 && absorptions().length > 0;
  /** Absorbance recorded with the CD comes first; otherwise a plotted trace. */
  const absFor = (cd: Trace) => absorptions().find((t) => t.id === set.abs) ?? absorptions().find((t) => t.source === cd.source && t.source !== "Example") ?? pick(undefined, absorptions());
  const n = (v: string) => (v.trim() === "" || !Number.isFinite(Number(v)) ? undefined : Number(v));

  function input(): GInput {
    const cd = pick(set.cd, cds());
    return {
      cd,
      absorbance: absFor(cd),
      ht: host.traces().find((t) => t.kind === "ht" && t.source === cd.source),
      cdBlank: byId(set.cdBlank),
      absorbanceBlank: byId(set.absBlank),
      zeroAt: n(set.zero),
      factor: n(set.factor) || 1,
      least: n(set.least) ?? 0.05,
    };
  }

  const asTrace = (name: string, s: GSpectrum): Spectrum => ({ name, source: "g-factor", kind: "g", x: s.x, y: s.y, xUnit: "nm", yUnit: "", warnings: [] });

  function build(): void {
    if (!ready()) return;
    const o = input();
    const blank = (list: Trace[], own: Trace, id: number | undefined, label: string, change: (v: number | undefined) => void) =>
      field(label, choice([["", "None"], ...options(list.filter((t) => t !== own))], byId(id) ? String(id) : "", label, (v) => {
        change(v ? Number(v) : undefined);
        again();
      }));
    /** These change the plot as well as the answer. */
    const box = (value: string, label: string, change: (v: string) => void, placeholder = "") => {
      const b = number(value, label, change, placeholder);
      b.oninput = null;
      b.onchange = () => {
        change(b.value);
        again();
      };
      return b;
    };
    form.append(
      el("div", { className: "fields" },
        field("CD", choice(options(cds()), String((o.cd as Trace).id), "CD trace", (v) => {
          set.cd = Number(v);
          set.at = undefined;
          again();
        })),
        field("Absorbance", choice(options(absorptions()), String((o.absorbance as Trace).id), "Absorbance trace", (v) => {
          set.abs = Number(v);
          again();
        })),
        blank(cds(), o.cd as Trace, set.cdBlank, "CD of the solvent", (v) => (set.cdBlank = v)),
        blank(absorptions(), o.absorbance as Trace, set.absBlank, "Absorbance of the solvent", (v) => (set.absBlank = v)),
      ),
      el("div", { className: "fields" },
        field("Set both to zero at (nm)", box(set.zero, "Set both to zero at, in nm", (v) => (set.zero = v), "don't")),
        field("Multiply absorbance by", box(set.factor, "Multiply absorbance by", (v) => (set.factor = v))),
        field("Leave out absorbance below", box(set.least, "Leave out absorbance below", (v) => (set.least = v))),
        field("Show the working at (nm)", number(set.typed, "Show the working at, in nm", (v) => (set.typed = v), "a band below")),
      ),
    );
  }

  function result(): void {
    if (!ready()) {
      say(cds().length ? "This needs an absorbance trace of the same sample as well." : absorptions().length ? "This needs a CD trace, in mdeg, as well." : "This needs a CD trace in mdeg and an absorbance trace of the same sample.");
      answer.append(el("button", { type: "button", id: "example-cd", onclick: example }, "Try simulated data"));
      return;
    }
    const o = input();
    const s = gSpectrum(o);
    if (typeof s === "string") return say(s);
    if (o.factor === 1 && (o.absorbance as Trace).source !== (o.cd as Trace).source) say("This takes both to be from the same solution in the same cell. If not, multiply the absorbance by the ratio of path length × concentration, CD over absorbance.");
    const rows = peakRows(asTrace("g", s), false).filter((r) => r.feature.type !== "shoulder").map((r) => ({ at: r.feature.at, x: r.own.x }));
    let most = 0;
    for (let i = 1; i < s.x.length; i++) if (Math.abs(s.y[i]) > Math.abs(s.y[most])) most = i;
    const largest = rows.length ? rows.reduce((a, b) => (Math.abs(gAt(s, b.x)?.g ?? 0) > Math.abs(gAt(s, a.x)?.g ?? 0) ? b : a)) : undefined;
    const band = rows.find((r) => r.at === set.at) ?? largest;
    const typed = n(set.typed);
    if (rows.length) answer.append(bands(s, rows, typed === undefined ? band : undefined));
    const x = typed ?? band?.x ?? s.x[most];
    const r = gReport(o, s, x);
    const behind = [o.cd, o.absorbance, o.cdBlank, o.absorbanceBlank].filter((t) => t !== undefined) as Trace[];
    if (r) show(`g-factor of ${o.cd.name}`, r, { key: `g ${behind[0].id} ${x}`, traces: behind, again: () => fresh(o, x) });
    else say(`There is no usable g-factor at ${typed} nm.`);
    answer.append(el("button", { type: "button", id: "keep-g", onclick: () => host.add([asTrace(`${o.cd.name} (g)`, s)]) }, "Keep g as a trace"));
  }

  /** From the readings of the moment, which may have been prepared since. */
  function fresh(o: GInput, x: number) {
    const s = gSpectrum(o);
    return typeof s === "string" ? null : gReport(o, s, x);
  }

  function bands(s: GSpectrum, rows: { at: number; x: number }[], chosen: { at: number } | undefined): HTMLElement {
    const body = rows.flatMap((r) => {
      const v = gAt(s, r.x);
      if (!v) return [];
      const radio = el("input", { type: "radio", name: "g-band", checked: r.at === chosen?.at });
      radio.setAttribute("aria-label", `Show the working at ${r.x.toFixed(1)} nm`);
      radio.onchange = () => {
        set.at = r.at;
        set.typed = "";
        again();
        answer.querySelector<HTMLInputElement>("input[type=radio]:checked")?.focus();
      };
      return [pointing(el("tr", {}, el("td", {}, radio), ...[r.x.toFixed(1), gText(v.g), figure(v.cd, 3), figure(v.a, 3)].map((c) => el("td", {}, rich(c)))), "nm", r.x)];
    });
    return table(["", "nm", "g", "CD, mdeg", "Absorbance"], body);
  }

  function example(): void {
    const first = Math.max(0, ...host.traces().map((t) => t.id));
    host.add(exampleCd());
    const added = host.traces().filter((t) => t.id > first);
    set = { ...start(), cd: added.find((t) => t.kind === "cd")?.id, abs: added.find((t) => t.kind === "absorption")?.id };
    again();
  }

  return {
    form: build,
    result,
    view(): View | null {
      if (!ready()) return null;
      const o = input();
      const s = gSpectrum(o);
      if (typeof s === "string") return null;
      return { series: [{ label: o.cd.name, ...host.look(o.cd as Trace), ...toUnit({ x: s.x, y: s.y, xUnit: "nm", kind: "g" }, host.unit()) }], yLabel: "g-factor", caption: "Dissymmetry factor (g) of [sample] in [solvent].", from: [o.cd as Trace, o.absorbance as Trace] };
    },
    dragFits: () => false,
    dragged() {},
    reset() {
      set = start();
    },
    state: (of) => ({ ...set, ...(of && { cd: of[0].id, abs: of[1].id }) }),
    load(saved) {
      set = taken(start(), saved);
    },
    swap(next) {
      const was = set;
      set = (next as typeof set | undefined) ?? start();
      return was;
    },
  };
}
