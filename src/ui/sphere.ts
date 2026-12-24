import type { FigureLabel, Series } from "../core/figure";
import { DISTINCT } from "../core/palette";
import { photons, sphereRanges, sphereReport, sphereYield, type Filled, type SphereInput } from "../core/sphere";
import type { Trace } from "../core/trace";
import { exampleSphere } from "../example";
import { choice, el } from "./dom";
import { taken, type Parts, type ToolPanel, type View } from "./panel";

const num = (v: string) => (v.trim() === "" || !Number.isFinite(Number(v)) ? undefined : Number(v));
type Role = "blank" | "sample" | "beside";
const ROLE: Record<Role, string> = { blank: "Without the sample", beside: "Sample beside the beam", sample: "Sample in the beam" };

/** Quantum yields from an integrating sphere, without a reference. `way` is the menu that leads to the other way. */
export function sphereTool(p: Parts, way: () => HTMLElement): ToolPanel {
  const { host, form, answer, field, check, options, say, show, refresh, again } = p;
  const start = () => ({
    blank: undefined as number | undefined,
    sample: undefined as number | undefined,
    beside: undefined as number | undefined,
    /** Scans of the line of excitation, if they aren't those of the emission. */
    apart: false,
    blankLine: undefined as number | undefined,
    sampleLine: undefined as number | undefined,
    besideLine: undefined as number | undefined,
    three: false,
    weaker: "1",
    lineFrom: "",
    lineTo: "",
    from: "",
    to: "",
    power: false,
    background: true,
    thin: undefined as number | undefined,
    red: "",
  });
  let set = start();

  const scans = () => host.traces().filter((t) => t.kind === "emission");
  const byId = (id: number | undefined) => scans().find((t) => t.id === id);
  const roles = (): Role[] => (set.three ? ["blank", "beside", "sample"] : ["blank", "sample"]);

  /** What was chosen, or what is still needed. */
  function input(): (SphereInput<Trace> & { traces: Trace[] }) | string {
    const need: string[] = [];
    const of = (role: Role): Filled<Trace> | undefined => {
      const band = byId(set[role]);
      const line = set.apart ? byId(set[`${role}Line`]) : band;
      if (!band) need.push(`the scan ${{ blank: "without the sample", sample: "with the sample in the beam", beside: "with the sample beside the beam" }[role]}`);
      else if (!line) need.push(`the scan of the excitation ${{ blank: "without the sample", sample: "with the sample in the beam", beside: "with the sample beside the beam" }[role]}`);
      return band && line && { line, band };
    };
    const [blank, sample, beside] = [of("blank"), of("sample"), set.three ? of("beside") : undefined];
    if (need.length || !blank || !sample) return `Still needed: ${need.join("; ")}.`;
    const auto = sphereRanges(blank);
    const range = (a: string, b: string, usual: [number, number]): [number, number] => [num(a) ?? usual[0], num(b) ?? usual[1]];
    const thin = byId(set.thin);
    const from = num(set.red);
    if (thin && from === undefined) return "Still needed: the wavelength on the red side of the band from which on nothing is absorbed again.";
    const all = [blank, sample, ...(beside ? [beside] : [])];
    return {
      blank, sample, beside,
      line: range(set.lineFrom, set.lineTo, auto.line),
      band: range(set.from, set.to, auto.band),
      weaker: set.apart ? (num(set.weaker) ?? 1) : 1,
      power: set.power,
      background: set.background,
      ...(thin && { thin: { trace: thin, from: from! } }),
      traces: [...new Set([...all.flatMap((f) => [f.band, f.line]), ...(thin ? [thin] : [])])],
    };
  }

  function build(): void {
    form.append(way());
    if (scans().length < 2) return;
    const now = input();
    const auto = typeof now === "string" ? undefined : sphereRanges(now.blank);
    const box = (label: string, said: string, key: "lineFrom" | "lineTo" | "from" | "to" | "weaker" | "red", hint = "") => {
      const b = el("input", { type: "number", step: "any", value: set[key], placeholder: hint });
      b.setAttribute("aria-label", said);
      b.oninput = () => {
        set[key] = b.value;
        refresh();
        host.redraw();
      };
      return field(label, b);
    };
    const scan = (label: string, said: string, key: Role | `${Role}Line` | "thin", none = "Choose\u2026") =>
      field(label, choice([["", none], ...options(scans())], byId(set[key]) ? String(set[key]) : "", said, (v) => {
        set[key] = v ? Number(v) : undefined;
        again();
      }));
    const change = (key: "apart" | "power" | "background") => (on: boolean) => {
      set[key] = on;
      again();
    };
    form.append(
      field("Scans", choice([["two", "Without the sample, and with it in the beam"], ["three", "Also with the sample beside the beam"]], set.three ? "three" : "two", "Which scans were recorded", (v) => {
        set.three = v === "three";
        again();
      })),
      el("fieldset", {}, el("legend", {}, set.apart ? "Scans of the emission" : "Scans"), el("div", { className: "fields" }, ...roles().map((r) => scan(ROLE[r], `${ROLE[r]}, emission`, r)))),
    );
    form.append(check("The excitation was scanned on its own", set.apart, change("apart")));
    if (set.apart) {
      form.append(el("fieldset", {}, el("legend", {}, "Scans of the excitation"), el("div", { className: "fields" },
        ...roles().map((r) => scan(ROLE[r], `${ROLE[r]}, excitation`, `${r}Line`)),
        box("They are weaker by a factor of", "How many times weaker the scans of the excitation were recorded", "weaker", "1"),
      )));
    }
    form.append(
      el("fieldset", {}, el("legend", {}, "Ranges"), el("div", { className: "fields" },
        box("Excitation from (nm)", "Excitation from, in nm", "lineFrom", auto ? String(auto.line[0]) : ""),
        box("to (nm)", "Excitation to, in nm", "lineTo", auto ? String(auto.line[1]) : ""),
        box("Emission from (nm)", "Emission from, in nm", "from", auto ? String(auto.band[0]) : ""),
        box("to (nm)", "Emission to, in nm", "to", auto ? String(auto.band[1]) : ""),
        check("Take off a straight line under the excitation", set.background, change("background")),
        check("The values are power, not numbers of photons", set.power, change("power")),
      )),
      el("fieldset", {}, el("legend", {}, "Emission that is absorbed again"), el("div", { className: "fields" },
        scan("Emission of a dilute sample", "Emission of a dilute sample", "thin", "Don\u2019t correct for it"),
        ...(byId(set.thin) ? [box("Both agree from (nm)", "Wavelength from which on nothing is absorbed again, in nm", "red")] : []),
      )),
    );
  }

  const corrected = (o: { traces: Trace[] }) => o.traces.every((t) => t.prep?.response !== undefined);

  function result(): void {
    if (scans().length < 2) {
      say("This needs two emission scans of the whole range in an integrating sphere, from below the excitation to the end of the emission: one without the sample and one with it.");
      answer.append(el("button", { type: "button", id: "example-sphere", onclick: example }, "Try simulated data"));
      return;
    }
    const o = input();
    if (typeof o === "string") return say(o);
    const r = sphereYield(o);
    if (typeof r === "string") return say(r);
    show(`Absolute quantum yield of ${o.sample.band.name}`, sphereReport(o, r, corrected(o)), {
      key: `sphere ${o.sample.band.id}`,
      traces: o.traces,
      again: () => {
        const now = sphereYield(o);
        return typeof now === "string" ? null : sphereReport(o, now, corrected(o));
      },
    });
  }

  /** The scans over each other, with the emission as many times higher as it takes to see it beside the excitation. */
  function view(): View | null {
    const o = input();
    if (typeof o === "string") return null;
    const states = [o.blank, ...(o.beside ? [o.beside] : []), o.sample];
    const within = (t: Trace, [a, b]: [number, number]) => {
      const q = photons(t, o.power);
      const at = [...q.x.keys()].filter((i) => q.x[i] >= a && q.x[i] <= b);
      return { x: Float64Array.from(at, (i) => q.x[i]), y: Float64Array.from(at, (i) => q.y[i]) };
    };
    const highest = (list: { y: Float64Array }[]) => list.reduce((m, s) => s.y.reduce((n, v) => Math.max(n, v), m), 0);
    const [lines, bands] = [states.map((f) => within(f.line, o.line)), states.map((f) => within(f.band, o.band))];
    const top = highest(lines) * o.weaker;
    const room = (0.6 * top) / (highest(bands) || 1);
    const times = room < 2 ? 1 : [1, 2, 5].map((v) => v * 10 ** Math.floor(Math.log10(room))).findLast((v) => v <= room)!;
    const scaled = (y: Float64Array, by: number) => y.map((v) => (v * by) / (top || 1));
    // scans that aren't ticked have no colour of their own, and would all be alike
    const used = states.filter((f) => f.band.visible).map((f) => host.look(f.band).color);
    const free = DISTINCT.filter((c) => !used.includes(c));
    const series: Series[] = states.flatMap((f, i): Series[] => {
      const look = f.band.visible || f.band.color ? host.look(f.band) : { color: free[i], dash: "" };
      return [
        { label: f.band.name, ...look, x: lines[i].x, y: scaled(lines[i].y, o.weaker) },
        { label: f.band.name, ...look, unnamed: true, x: bands[i].x, y: scaled(bands[i].y, times) },
      ];
    });
    const last = series.length - 1;
    const peak = series[last].y.reduce((b, v, i, y) => (v > y[b] ? i : b), 0);
    const labels: FigureLabel[] = times > 1 && series[last].x.length ? [{ x: series[last].x[peak], y: series[last].y[peak], text: `\u00d7 ${times}`, of: last }] : [];
    return {
      series,
      labels,
      yLabel: "Photons (normalised)",
      unit: "nm",
      ownUnit: true,
      from: o.traces,
      view: [o.line[0] - 5, o.band[1]],
      caption: `Excitation and emission of [sample] in [solvent] in an integrating sphere, without the sample${o.beside ? ", with it beside the beam" : ""} and with it in the beam, scaled to the highest value of the excitation.${times > 1 ? ` The emission is shown ${times} times as high.` : ""}`,
    };
  }

  function example(): void {
    const first = Math.max(0, ...host.traces().map((t) => t.id));
    host.add(exampleSphere());
    const [blank, beside, sample] = host.traces().filter((t) => t.id > first).map((t) => t.id);
    set = { ...start(), blank, beside, sample, three: true };
    again();
  }

  return {
    form: build,
    result,
    view,
    dragFits: () => false,
    dragged() {},
    reset() {
      set = start();
    },
    state: () => ({ ...set }),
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
