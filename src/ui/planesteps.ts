import { byHDO, coefficientText, waterIn } from "../core/diffusion";
import { areasOf, developDosy, dosySignals, factorsOf, firstRow, fitDecay, ofHDO, type Dosy, type DosyHow, type Rows } from "../core/dosy";
import { nucleusText } from "../core/nmr";
import { crossPeaks, developPlane, onlySizes, sameNucleus, signed, skyline, startPlane, usualLevels, type Plane, type PlaneHow, type Sort, type Turn } from "../core/plane";
import { hasNmr } from "../core/nmrsignals";
import { menuNames } from "../core/names";
import { namesApart } from "../core/planetext";
import { offsetTo, solventOn } from "../core/planeview";
import { SOLVENT } from "../core/shifts";
import type { Trace } from "../core/trace";
import { choice, el, field, rich } from "./dom";
import { keeping } from "./leaving";
import type { NmrHost } from "./nmrsteps";

const bare = (s: string) => s.replace(/[_^]\{([^{}]*)\}/g, "$1");
const minus = (s: string) => s.replace(/-(?=\d)/g, "\u2212");
const SORTS: [Sort, string][] = [["COSY", "COSY"], ["TOCSY", "TOCSY"], ["NOESY", "NOESY"], ["ROESY", "ROESY"], ["HSQC", "HSQC"], ["HMQC", "HMQC"], ["HMBC", "HMBC"], ["H2BC", "H2BC"], ["HSQC-TOCSY", "HSQC-TOCSY"], ["HMQC-TOCSY", "HMQC-TOCSY"], ["2D", "Another"]];

type PlaneTrace = Trace & { plane: Plane };
type DosyTrace = Trace & { dosy: Dosy };

/** Take the steps from the signals to the map again, after one of them was changed. */
export function treatPlane(t: Trace, how: Partial<PlaneHow>, about: Partial<Plane> = {}): void {
  t.plane = { ...t.plane!, ...about, how: { ...t.plane!.how, ...how } };
  const { x, y } = skyline(developPlane(t.plane).sheet, "x");
  [t.x, t.y] = [x, y];
}

/** The same for a diffusion experiment. */
export function treatDosy(t: Trace, how: Partial<DosyHow>, about: Partial<Dosy> = {}): void {
  t.dosy = { ...t.dosy!, ...about, how: { ...t.dosy!.how, ...how } };
  const rows = developDosy(t.dosy);
  [t.x, t.y] = [rows.x, firstRow(t.dosy, rows)];
}

/** From the recorded signals to a two-dimensional spectrum, or to the spectra of a diffusion experiment. */
export function createPlaneSteps(root: HTMLDetailsElement, host: NmrHost & { /** The spectra that are drawn along the axes of the map. */ beside(): (Trace | undefined)[] }) {
  let target: number | undefined;
  const inside = el("div", { className: "inside" });
  root.append(inside);
  root.ontoggle = () => render();
  const usable = () => host.traces().filter((t) => t.plane || t.dosy);
  const changed = (t: Trace) => keeping(() => host.changed([t]));

  function numberBox(value: string, label: string, change?: (v: number) => void): HTMLInputElement {
    const b = el("input", { type: "number", step: "any", value });
    b.setAttribute("aria-label", label);
    if (change) b.onchange = () => b.value.trim() !== "" && Number.isFinite(Number(b.value)) && change(Number(b.value));
    return b;
  }
  const check = (label: string, on: boolean, id: string, change: (on: boolean) => void) => {
    const b = el("input", { type: "checkbox", checked: on, id, onchange: () => change(b.checked) });
    return el("label", { className: "check" }, b, ` ${label}`);
  };
  const read = (b: HTMLInputElement) => (b.value.trim() === "" ? NaN : Number(b.value));

  /** Two sliders for one axis, or for all spectra of a diffusion experiment, which have only one. `to` puts the new phase in use. */
  function sliders(axis: string, now: Turn, to: (t: Turn) => void, done: () => void): HTMLElement[] {
    const own = { ...now };
    return ([["zero", "Zero-order phase", 180], ["first", "First-order phase", 400]] as const).map(([key, name, most]) => {
      const label = axis ? `${axis}: ${name.toLowerCase()}` : name;
      const slider = el("input", { type: "range", min: String(-most), max: String(most), step: "1", value: String(own[key]) });
      const box = el("input", { type: "number", step: "1", value: own[key].toFixed(0).replace(/^-0$/, "0") });
      slider.setAttribute("aria-label", `${label}, slider`);
      box.setAttribute("aria-label", `${label}, in degrees`);
      slider.oninput = () => {
        own[key] = Number(slider.value);
        box.value = slider.value;
        to({ ...own });
        host.quick();
      };
      slider.onchange = done;
      box.onchange = () => {
        if (!Number.isFinite(Number(box.value))) return;
        own[key] = Number(box.value);
        to({ ...own });
        done();
      };
      return el("label", { className: "wide" }, `${label} (\u00b0)`, el("span", { className: "slide" }, slider, box));
    });
  }

  /* ---------- two-dimensional spectra ---------- */

  function planeBody(t: PlaneTrace): HTMLElement[] {
    const p = t.plane;
    const { how } = p;
    const set = (h: Partial<PlaneHow>, about: Partial<Plane> = {}) => {
      treatPlane(t, h, about);
      changed(t);
    };
    const body: HTMLElement[] = [];
    const steps = el("div", { className: "fields" });
    if (p.fid && p.made) steps.append(field("Begin with", choice([["file", "The spectrum in the file"], ["signal", "The FIDs"]], how.from, "What to begin with", (v) => set({ ...startPlane(p), from: v as PlaneHow["from"], phase: undefined, flip: undefined, moved: how.moved, by: how.by }))));
    const own = how.from === "signal" && p.fid !== undefined;
    if (sameNucleus(p)) steps.append(check("Symmetrise: keep only what is on both sides of the diagonal", how.even === true, "plane-even", (on) => set({ even: on || undefined })));
    if (signed(p) && !onlySizes(p.sort)) steps.append(check("Invert the signs of all peaks", how.flip === true, "plane-flip", (on) => set({ flip: on || undefined })));
    if (steps.childElementCount) body.push(steps);

    if (own && p.fid!.mode !== "size") {
      const block = el("fieldset", {}, el("legend", {}, "Phase"));
      const { phase } = developPlane(p);
      const [across, up] = (phase ?? [{ zero: 0, first: 0 }, { zero: 0, first: 0 }]).map((q) => ({ ...q }));
      const now = { across, up };
      const put = (key: "across" | "up") => (v: Turn) => {
        now[key] = v;
        treatPlane(t, { phase: [now.across, now.up] });
      };
      const [a, b] = p.nuclei.map((n) => bare(nucleusText(n)));
      block.append(el("div", { className: "fields" }, ...(onlySizes(p.sort) ? [] : sliders(sameNucleus(p) ? "Across" : `Across (${a})`, across, put("across"), () => changed(t))), ...sliders(sameNucleus(p) ? "Upwards" : `Upwards (${b})`, up, put("up"), () => changed(t))));
      if (how.phase) block.append(el("div", { className: "row" }, el("button", { type: "button", className: "quiet", id: "plane-phase-again", onclick: () => set({ phase: undefined }) }, "Automatic phase correction")));
      body.push(block);
    }

    const place = el("fieldset", {}, el("legend", {}, "Referencing (0 ppm)"));
    const { sheet } = developPlane(p);
    const digits = p.nuclei.map((n) => (n === "1H" ? 2 : 1));
    const known = solventOn(sheet, p);
    const move = (by: [number, number], name: string) => set({ moved: [how.moved[0] + by[0], how.moved[1] + by[1]], by: name });
    const said = ([x, y]: [number, number]) => (sameNucleus(p) ? minus(x.toFixed(digits[0])) : `${minus(x.toFixed(digits[0]))} and ${minus(y.toFixed(digits[1]))}`);
    if (known) {
      const by: [number, number] = [known.should[0] - known.at[0], known.should[1] - known.at[1]];
      const right = by.every((v, i) => Math.abs(v) < (p.nuclei[i] === "1H" ? 0.01 : 0.1));
      place.append(el("p", { className: "small" }, rich(right ? `The solvent (${known.name}) is at ${said(known.should)} ppm, where it belongs.` : `The solvent (${known.name}) seems to be at ${said(known.at)} ppm, and belongs at ${said(known.should)} ppm.`)));
      if (!right) place.append(el("button", { type: "button", id: "place-plane-known", onclick: () => move(by, `${known.name} at ${said(known.should)} ppm`) }, "Move the spectrum there"));
    }
    // or by the spectra along its axes, which are easier to get right
    const along = host.beside();
    const found = [0, 1].map((i) => {
      const q = along[i];
      return q && hasNmr(q) && q.nmr.nucleus === p.nuclei[i] ? offsetTo(sheet, i ? "y" : "x", q) : undefined;
    });
    // both axes of one nucleus were recorded with one frequency, so they are off by the same, which the sharper one says best
    const same = sameNucleus(p) ? (found[0] ?? found[1]) : undefined;
    const off = [same ?? found[0] ?? 0, same ?? found[1] ?? 0] as [number, number];
    const far = off.map((v, i) => Math.abs(v) >= (p.nuclei[i] === "1H" ? 0.01 : 0.1));
    if (far.includes(true)) {
      const which = [...new Set(along.flatMap((q, i) => (q && far[i] ? [bare(q.name)] : [])))].join(" and ");
      const by = (v: number, i: number) => `${Math.abs(v).toFixed(digits[i] + 1)} ppm ${v < 0 ? "higher" : "lower"}`;
      place.append(el("p", { className: "small" }, `The shifts of the map are ${same !== undefined ? by(same, 0) : off.flatMap((v, i) => (far[i] ? [`${by(v, i)} ${i ? "upwards" : "across"}`] : [])).join(" and ")} than those of ${which}. `), el("button", { type: "button", id: "line-up", onclick: () => move(off, along.some((q) => q?.nmr?.how.by) ? `the one-dimensional spectra, with ${along.find((q) => q?.nmr?.how.by)!.nmr!.how.by}` : "the one-dimensional spectra") }, "Line it up"));
    }
    const [x0, y0, x1, y1] = ["Where a peak is now across, in ppm", "Where it is now upwards, in ppm", "Where it belongs across, in ppm", "Where it belongs upwards, in ppm"].map((label) => numberBox("", label));
    place.append(el("div", { className: "row place" }, "The peak at ", x0, " and ", y0, " belongs at ", x1, " and ", y1, " ppm ", el("button", { type: "button", id: "place-plane", onclick: () => {
      const [a, b, c, d] = [x0, y0, x1, y1].map(read);
      if (![a, b, c, d].every(Number.isFinite)) return;
      // the nearest peak is meant, as nobody reads a shift to the last digit
      const near = crossPeaks(sheet, p, usualLevels(sheet).least / 2).filter((q) => Math.abs(q.x - a) < (p.nuclei[0] === "1H" ? 0.05 : 0.6) && Math.abs(q.y - b) < (p.nuclei[1] === "1H" ? 0.05 : 0.6)).sort((q, r) => Math.hypot(q.x - a, q.y - b) - Math.hypot(r.x - a, r.y - b))[0] ?? { x: a, y: b };
      move([c - near.x, d - near.y], `a known peak at ${said([c, d])} ppm`);
    } }, "Move")));
    if (how.by || how.moved.some(Boolean)) place.append(el("p", { className: "small" }, rich(`Moved by ${how.moved.map((v, i) => minus(v.toFixed(digits[i] + 1))).join(" and ")} ppm${how.by ? `, with ${how.by}` : ""}. `), el("button", { type: "button", className: "undo", id: "plane-back", onclick: () => set({ moved: [0, 0], by: undefined }) }, "Move it back")));
    body.push(place);

    const about = el("fieldset", {}, el("legend", {}, "About the spectrum"));
    const mirror = how.mirror ?? [false, false];
    about.append(el("div", { className: "fields" },
      field("Experiment", choice(SORTS, p.sort, "Experiment", (v) => set({}, { sort: v as Sort }))),
      field("Solvent", choice([["", "Not known"], ...Object.entries(SOLVENT).map(([k, s]): [string, string] => [k, bare(s.text)])], p.solvent ?? "", "Solvent", (v) => set({}, { solvent: v || undefined }))),
      ...(p.sort === "HSQC" || p.sort === "HMQC" ? [check("CH\u2082 peaks have the opposite sign (multiplicity-edited)", p.edited === true, "plane-edited", (on) => set({}, { edited: on || undefined }))] : []),
      ...(own ? [check("The horizontal axis runs the wrong way", mirror[0], "plane-mirror-x", (on) => set({ mirror: on || mirror[1] ? [on, mirror[1]] : undefined })), check("The vertical axis runs the wrong way", mirror[1], "plane-mirror-y", (on) => set({ mirror: on || mirror[0] ? [mirror[0], on] : undefined }))] : []),
    ));
    body.push(about);
    return body;
  }

  /* ---------- diffusion ---------- */

  /** The signal around a shift: from there down to where hardly anything is left, on both sides. */
  function signalAt(d: Dosy, r: Rows, at: number): { from: number; to: number; at: number } | null {
    const y = firstRow(d, r);
    const step = (r.x[r.x.length - 1] - r.x[0]) / (r.x.length - 1);
    const reach = Math.round(0.05 / step);
    const k = Math.round((at - r.x[0]) / step);
    if (k < reach || k > y.length - reach) return null;
    let top = k;
    for (let i = k - reach; i <= k + reach; i++) if (y[i] > y[top]) top = i;
    if (!(y[top] > 10 * r.noise)) return null;
    let [i, j] = [top, top];
    while (i > 0 && y[i] > Math.max(0.02 * y[top], 2 * r.noise)) i--;
    while (j < y.length - 1 && y[j] > Math.max(0.02 * y[top], 2 * r.noise)) j++;
    return { from: r.x[i], to: r.x[j], at: r.x[top] };
  }

  function dosyBody(t: DosyTrace): HTMLElement[] {
    const d = t.dosy;
    const { how } = d;
    const set = (h: Partial<DosyHow>, about: Partial<Dosy> = {}) => {
      treatDosy(t, h, about);
      changed(t);
    };
    const rows = developDosy(d);
    const H = d.nucleus === "1H";
    const body: HTMLElement[] = [];
    body.push(el("div", { className: "fields" },
      field("Line broadening (Hz)", numberBox(String(how.broaden), "Line broadening, in Hz", (v) => v >= 0 && v < 1000 && set({ broaden: v }))),
      check("Subtract the baseline", how.flat, "dosy-flat", (on) => set({ flat: on })),
    ));

    const phase = el("fieldset", {}, el("legend", {}, "Phase of all spectra"));
    phase.append(el("div", { className: "fields" }, ...sliders("", { zero: rows.phase.zero, first: rows.phase.first }, (v) => treatDosy(t, { phase: v }), () => changed(t))));
    if (how.phase) phase.append(el("div", { className: "row" }, el("button", { type: "button", className: "quiet", id: "dosy-phase-again", onclick: () => set({ phase: undefined }) }, "Automatic phase correction")));
    body.push(phase);

    /* the experiment */
    const pulses = el("fieldset", {}, el("legend", {}, "Gradients"));
    if (d.guessed && how.strength === undefined) pulses.append(el("p", { className: "warn" }, "The file doesn\u2019t say how strong the gradients of the probe are, so a usual value was taken. Calibrate them with a substance whose D is known."));
    else if (d.guessed === "steps") pulses.append(el("p", { className: "warn" }, "The file doesn\u2019t say in which steps the gradients rose, so even ones were taken. Type in the right ones if you know them."));
    const learnt = (key: string) => {
      const left = d.unknown?.filter((k) => k !== key);
      return { unknown: left?.length ? left : undefined };
    };
    for (const k of d.unknown ?? []) pulses.append(el("p", { className: "warn" }, `The file doesn\u2019t say ${k === "pulse" ? "how long the gradient pulses (\u03b4)" : "how long the molecules had to move (\u0394)"}${k === "pulse" ? " are" : ""}, so a usual value was taken. Type in the right one. `, el("button", { type: "button", className: "undo", onclick: () => set({}, learnt(k)) }, `${Number((d[k] * 1e3).toPrecision(6))} ms is right`)));
    const time = (key: "pulse" | "wait" | "gap", label: string, name: string) => field(label, numberBox(String(Number((d[key] * 1e3).toPrecision(6))), name, (v) => {
      if (v > 0 || (key === "gap" && v === 0)) set({}, { [key]: v / 1e3, ...learnt(key) });
    }));
    const list = el("textarea", { rows: 2, value: d.gradients.map((g) => String(Number((g * 100).toPrecision(5)))).join(", ") });
    list.setAttribute("aria-label", "Strength of the gradient for each spectrum, in G/cm");
    list.onchange = () => {
      const g = list.value.split(/[\s,;]+/).filter(Boolean).map(Number);
      const count = d.fid.re.length / d.fid.points;
      if (g.length === count && g.every(Number.isFinite) && new Set(g.map(Math.abs)).size > 2) set({}, { gradients: g.map((v) => v / 100), guessed: undefined });
      else [wrong.hidden, wrong.textContent] = [false, g.length === count ? "At least three of them have to differ." : `This needs ${count} numbers, one for each spectrum, and has ${g.length}.`];
    };
    const wrong = el("p", { className: "warn", hidden: true });
    wrong.setAttribute("role", "status");
    pulses.append(
      el("div", { className: "fields" },
        time("pulse", d.way === "bipolar" ? "\u03b4, both pulses of a pair (ms)" : "\u03b4 (ms)", "Length of the gradient pulse, in ms"),
        time("wait", "\u0394 (ms)", "Diffusion time, in ms"),
        field("Pulses", choice([["single", "Single"], ["bipolar", "Bipolar pairs"]], d.way, "Kind of gradient pulses", (v) => set({}, { way: v as Dosy["way"] }))),
        ...(d.way === "bipolar" ? [time("gap", "Between the two of a pair (ms)", "Time between the pulses of a pair, in ms")] : []),
        field("Their shape", choice([["sine", "Half a sine"], ["rectangle", "Rectangle, or smoothed square"]], d.shape, "Shape of the gradient pulses", (v) => set({}, { shape: v as Dosy["shape"] }))),
      ),
      el("label", { className: "all" }, "Strength for each spectrum, as the mean over the pulse (G/cm)", list),
      wrong,
    );
    body.push(pulses);

    /* calibration */
    const measure = el("fieldset", {}, el("legend", {}, "Calibration"));
    // many use HDO for this, if the sample was measured in D2O
    const water = d.solvent === "D2O" && H;
    const hdo = water ? waterIn(d, dosySignals(d, rows)) : undefined;
    const known = water && d.temperature ? ofHDO(d.temperature) : undefined;
    const usual = known ? (known * 1e10).toFixed(2) : "";
    const at = numberBox(hdo?.at.toFixed(2) ?? "", "Shift of the signal whose D is known, in ppm");
    const D = numberBox(usual, "Its known D, in 10\u207b\u00b9\u2070 m\u00b2/s");
    const out = el("p", { className: "small" });
    out.setAttribute("role", "status");
    measure.append(el("div", { className: "row place" }, "The signal at ", at, " ppm has D = ", D, el("span", {}, rich("\u00d7 10^{\u221210} m^{2}/s")), el("button", { type: "button", id: "calibrate", onclick: () => {
      const [x, should] = [read(at), read(D) * 1e-10];
      if (!Number.isFinite(x) || !(should > 0)) return;
      const s = signalAt(d, rows, x);
      const areas = s && areasOf(rows, s.from, s.to);
      const fit = areas && fitDecay(factorsOf({ ...d, how: { ...how, strength: undefined } }).slice(0, areas.length), areas);
      if (!s || !fit) return void (out.textContent = "There is no signal with a decay at that shift.");
      const own = known && D.value === usual && hdo && Math.abs(s.at - hdo.at) < 0.01;
      set({ strength: Math.sqrt(fit.species[0].D / should), scaledBy: own ? byHDO({ at: s.at, should: known, temperature: d.temperature! }) : `the signal at ${minus(s.at.toFixed(H ? 2 : 1))} ppm, taken as D = ${coefficientText(should)} m^{2}/s` });
    } }, "Calibrate")), out);
    if (water) measure.append(el("p", { className: "small" }, rich(`${known ? `HDO in pure D_{2}O has D = ${usual} at ${(d.temperature! - 273.15).toFixed(0)} \u00b0C, the temperature in the file.` : d.temperature ? "What HDO has in pure D_{2}O is only known here from 4 to 60 \u00b0C." : "The file doesn\u2019t say the temperature. HDO in pure D_{2}O has D = 19.0 at 25 \u00b0C, and about 2.7% more or less for each degree from there."} It is only right for a tube that holds little else.`)));
    if (how.strength) measure.append(el("p", { className: "small" }, rich(`The gradients are taken as ${(100 * how.strength).toFixed(1)}% of what the file says${how.scaledBy ? `, from ${how.scaledBy}` : ""}. `), el("button", { type: "button", className: "undo", id: "calibrate-back", onclick: () => set({ strength: undefined, scaledBy: undefined }) }, "Take the values of the file")));
    body.push(measure);

    /* shifts and solvent */
    const about = el("fieldset", {}, el("legend", {}, "Shifts and solvent"));
    const [from, to] = [numberBox("", "Where a peak is now, in ppm"), numberBox("", "Where that peak belongs, in ppm")];
    about.append(el("div", { className: "row place" }, "The peak at ", from, " belongs at ", to, " ppm ", el("button", { type: "button", id: "place-dosy", onclick: () => {
      const [a, b] = [read(from), read(to)];
      if (!Number.isFinite(a) || !Number.isFinite(b)) return;
      set({ moved: how.moved + b - (signalAt(d, rows, a)?.at ?? a), by: `a known peak at ${minus(b.toFixed(H ? 2 : 1))} ppm` });
    } }, "Move")));
    if (how.moved || how.by) about.append(el("p", { className: "small" }, `Moved by ${minus(how.moved.toFixed(3))} ppm. `, el("button", { type: "button", className: "undo", id: "dosy-back", onclick: () => set({ moved: 0, by: undefined }) }, "Move it back")));
    about.append(el("div", { className: "fields" }, field("Solvent", choice([["", "Not known"], ...Object.entries(SOLVENT).map(([k, s]): [string, string] => [k, bare(s.text)])], d.solvent ?? "", "Solvent", (v) => set({}, { solvent: v || undefined })))));
    body.push(about);
    return body;
  }

  function render(): void {
    const list = usable();
    root.hidden = !list.length;
    if (root.hidden || !root.open) return;
    const t = list.find((q) => q.id === target) ?? list.find((q) => q.visible) ?? list[0];
    const names = menuNames(namesApart(list));
    const which = list.length > 1 ? [el("div", { className: "fields" }, field("Spectrum", choice(list.map((q, i): [string, string] => [String(q.id), bare(names[i])]), String(t.id), "Which spectrum to change", (v) => {
      target = Number(v);
      render();
    })))] : [];
    inside.replaceChildren(...which, ...(t.plane ? planeBody(t as PlaneTrace) : dosyBody(t as DosyTrace)));
  }

  return { render };
}
