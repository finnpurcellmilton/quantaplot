import { curveName, curvesFor, dots, dotsReport, firstPlace, materialIn, MATERIALS, placesIn, typedPlace, type Curve, type DotsInput, type Place } from "../core/dots";
import type { Trace } from "../core/trace";
import { exampleDots } from "../example";
import { choice, copyable, el } from "./dom";
import { bandAt, taken, type Parts, type ToolPanel } from "./panel";

const flat = (s: string) => s.replace(/[_^]\{([^{}]*)\}/g, "$1");
const num = (v: string) => (v.trim() === "" || !Number.isFinite(Number(v)) ? undefined : Number(v));
const TYPES: Partial<Record<Place["type"], string>> = { shoulder: " (shoulder)", half: " (half height)" };

/** The size and concentration of quantum dots, from the first band of their absorption spectrum. */
export function dotsTool(p: Parts): ToolPanel {
  const { host, form, answer, field, check, pick, options, say, show, refresh, again } = p;
  const start = () => ({
    trace: undefined as number | undefined,
    /** Empty while it is taken from the name of the trace. */
    material: "",
    /** For a trace whose name says nothing, where the others are made of this. */
    otherwise: "",
    /** The sizing curve; empty for the one that comes first. */
    sizing: "",
    /** The chosen band, and the trace that it was chosen on. On others the first one is taken. */
    at: undefined as number | undefined,
    on: undefined as number | undefined,
    typed: "",
    background: false,
    path: "1",
    diluted: "1",
    widen: false,
  });
  let set = start();

  const list = () => host.traces().filter((t) => t.kind === "absorption" || t.kind === "transmittance");
  const materialOf = (t: Trace) => (set.material in MATERIALS ? set.material : materialIn(t.name) ?? (set.otherwise in MATERIALS ? set.otherwise : undefined));
  const curveOf = (t: Trace): Curve | undefined => {
    const all = curvesFor(materialOf(t) ?? "");
    return all.find((c) => c.id === set.sizing) ?? all[0];
  };

  function placeOf(t: Trace, c: Curve): Place | undefined {
    const typed = num(set.typed);
    if (typed !== undefined && typed > 0) return typedPlace(t, typed, set.background);
    return bandIn(t, c, placesIn(t, c, set.background));
  }
  const bandIn = (t: Trace, c: Curve, places: Place[]): Place | undefined => bandAt(places, set.at, (q) => q.at, set.on === t.id ? 0.02 * Math.abs(t.x[t.x.length - 1] - t.x[0]) : 0) ?? firstPlace(t, c, set.background);

  const input = (t: Trace, curve: Curve, place: Place): DotsInput => ({ trace: t, curve, place, background: set.background, path: num(set.path) ?? NaN, diluted: num(set.diluted) ?? NaN, widen: set.widen });

  function build(): void {
    if (!list().length) return;
    const t = pick(set.trace, list());
    const [material, c] = [materialOf(t), curveOf(t)];
    const box = (label: string, key: "typed" | "path" | "diluted", hint = "") => {
      const b = el("input", { type: "number", step: "any", value: set[key], placeholder: hint });
      b.setAttribute("aria-label", label);
      b.oninput = () => {
        set[key] = b.value;
        refresh();
      };
      return field(label, b);
    };
    const first = el("div", { className: "fields" },
      field("Absorption", choice(options(list()), String(t.id), "Absorption trace of the dots", (v) => {
        Object.assign(set, { trace: Number(v), at: undefined, typed: "" });
        again();
      })),
      field("Made of", choice([...(material ? [] : [["", "Choose\u2026"] as [string, string]]), ...Object.entries(MATERIALS).map(([k, v]): [string, string] => [k, flat(v)])], material ?? "", "What the dots are made of", (v) => {
        Object.assign(set, { material: v, sizing: "", at: undefined, widen: false });
        again();
      })),
    );
    form.append(first);
    if (!c) return;
    const places = placesIn(t, c, set.background);
    const chosen = bandIn(t, c, places);
    first.append(
      Object.assign(field("Sizing curve", choice(curvesFor(material!).map((q) => [q.id, `${curveName(q)} (${q.by}, ${q.sizes[0]} to ${q.sizes[1]} nm)`]), c.id, "Sizing curve", (v) => {
        Object.assign(set, { sizing: v, at: undefined, widen: false });
        again();
      })), { className: "wide" }),
      ...(places.length ? [field("First band", choice(places.map((q) => [String(q.at), `${q.nm.toFixed(1)} nm${TYPES[q.type] ?? ""}`]), String(chosen?.at), "First absorption band", (v) => {
        Object.assign(set, { at: Number(v), on: t.id, typed: "" });
        again();
      }))] : []),
      box(places.length ? "or at (nm)" : "First band at (nm)", "typed", places.length ? "optional" : ""),
    );
    if (c.epsilon) first.append(box("Path length (cm)", "path"), box("Diluted (times)", "diluted"));
    form.append(check("Subtract a flat background", set.background, (on) => {
      set.background = on;
      again();
    }));
    if (c.epsilon?.width) form.append(check("Correct for the width of the band", set.widen, (on) => {
      set.widen = on;
      again();
    }));
  }

  function result(): void {
    if (!list().length) {
      say("This finds the size of quantum dots, and how many there are, from their absorption spectrum.");
      answer.append(el("button", { type: "button", id: "example-dots", onclick: example }, "Try simulated data"));
      return;
    }
    const t = pick(set.trace, list());
    const c = curveOf(t);
    if (!c) return say("Choose what the dots are made of.");
    const place = placeOf(t, c);
    if (!place) return say("No band was found. Type the wavelength of the first one.");
    const o = input(t, c, place);
    const found = dots(o);
    if (typeof found === "string") say(found);
    else show(`${t.name}, size of the dots`, dotsReport(o, found), { key: `dots ${t.id}`, traces: [t] });
    every(t, c, place);
  }

  /** The same for all the spectra of dots of this material, each at its own first band. */
  function every(own: Trace, c: Curve, chosen: Place): void {
    const same = list().filter((t) => t === own || (t.visible && [undefined, c.material].includes(materialIn(t.name))));
    if (same.length < 2) return;
    const rows = same.map((t) => {
      const place = t === own ? chosen : firstPlace(t, c, set.background);
      const found = place && dots(input(t, c, place));
      return { t, place, found: found && typeof found !== "string" ? found : undefined };
    });
    const top = Math.max(0, ...rows.map((q) => q.found?.c ?? 0));
    const [by, unit] = top >= 1e-3 ? [1e3, "mM"] : top >= 1e-6 ? [1e6, "\u03bcM"] : [1e9, "nM"];
    const head = ["Sample", "First band (nm)", `${c.what === "diameter" ? "Diameter" : "Edge length"} (nm)`, ...(top ? [`Concentration (${unit})`] : [])];
    const cells = rows.map(({ t, place, found }) => [t.name, place?.nm.toFixed(1) ?? "\u2013", found ? `${found.d.toFixed(2)}${found.inside ? "" : " (a guess)"}` : "\u2013", ...(top ? [found?.c === undefined ? "\u2013" : String(Number((found.c * by).toPrecision(3)))] : [])]);
    answer.append(el("h3", {}, `All ${same.length} spectra, with this curve${top ? ", path length and dilution" : ""}`), ...copyable(head, cells, "sizes"));
  }

  function example(): void {
    const first = Math.max(0, ...host.traces().map((t) => t.id));
    host.add(exampleDots());
    set = { ...start(), trace: host.traces().find((t) => t.id > first)?.id };
    again();
  }

  return {
    form: build,
    result,
    view: () => null,
    dragFits: () => false,
    dragged() {},
    reset() {
      set = start();
    },
    state(of) {
      if (!of) return { ...set };
      const c = curveOf(of[0]);
      return { ...set, trace: of[0].id, material: c?.material ?? "", otherwise: c?.material ?? "", sizing: c?.id ?? "" };
    },
    load(saved) {
      set = taken(start(), saved);
      // up to 0.34.0 an empty one was that of Yu for CdSe, and saved work keeps it
      const { curve } = (saved ?? {}) as { curve?: unknown };
      if (typeof curve === "string") set.sizing = curve || "cdse-yu";
    },
    swap(next) {
      const was = set;
      set = (next as typeof set | undefined) ?? start();
      return was;
    },
  };
}
