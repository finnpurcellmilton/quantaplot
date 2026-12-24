import { describe, expect, test } from "vitest";
import { openFile } from "../src/readers";
import { streamsIn } from "../src/readers/nrbf";

/** Writes objects the way .NET does, as far as these tests need it. */
class Writer {
  readonly bytes: number[] = [];
  private next = 100;
  constructor() {
    this.bytes.push(0);
    this.int(1, -1, 1, 0);
    this.bytes.push(12);
    this.int(2);
    this.text("EcoChemie.Shared, Version=1.8.0.0, Culture=neutral, PublicKeyToken=null");
  }
  id() {
    return this.next++;
  }
  int(...v: number[]) {
    for (const n of v) this.bytes.push(n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >> 24) & 255);
  }
  text(s: string) {
    const b = [...new TextEncoder().encode(s)];
    for (let n = b.length; ; n >>= 7) {
      this.bytes.push((n & 127) | (n > 127 ? 128 : 0));
      if (n < 128) break;
    }
    this.bytes.push(...b);
  }
  /** A class with its parts, each of which writes itself. Numbers are 4 bytes long. */
  thing(name: string, parts: Record<string, number | (() => void)>, id = this.id()) {
    this.bytes.push(5);
    this.int(id);
    this.text(name);
    this.int(Object.keys(parts).length);
    for (const p of Object.keys(parts)) this.text(p);
    for (const v of Object.values(parts)) this.bytes.push(typeof v === "number" ? 0 : 2);
    for (const v of Object.values(parts)) if (typeof v === "number") this.bytes.push(8);
    this.int(2);
    for (const v of Object.values(parts)) if (typeof v === "number") this.int(v);
      else v();
  }
  string(s: string) {
    this.bytes.push(6);
    this.int(this.id());
    this.text(s);
  }
  ref(id: number) {
    this.bytes.push(9);
    this.int(id);
  }
  list(items: (() => void)[], room = items.length) {
    this.bytes.push(16);
    this.int(this.id(), room);
    for (const i of items) i();
    // empty places are counted, and not written one by one
    if (room > items.length) this.bytes.push(13, room - items.length);
  }
  doubles(id: number, v: number[]) {
    this.bytes.push(15);
    this.int(id, v.length);
    this.bytes.push(6, ...new Uint8Array(Float64Array.from(v).buffer));
  }
  end() {
    this.bytes.push(11);
    return this;
  }
}

type Signals = Record<string, [unit: string, values: number[]]>;
/** A file of NOVA with one command for each set of signals. */
function nox(commands: Signals[], instrument = "\u03bc3AUT70001"): Uint8Array {
  const first = new Writer();
  first.thing("EcoChemie.Shared.ProcedureDescription", { name: () => first.string("made up"), count: 1 });
  first.end();
  const w = new Writer();
  const later: [number, number[]][] = [];
  const command = (signals: Signals) => () => w.thing("EcoChemie.Autolab.FHLevel", {
    "FunctionHandler+_name": () => w.string("FHLevel"),
    "FunctionHandler+_commandParameters13": () => w.thing("EcoChemie.Utils.Sequencer.CommandParameters13", {
      "CollectionBase+list": () => w.thing("System.Collections.ArrayList", {
        _items: () => w.list([
          () => w.thing("EcoChemie.Utils.Sequencer.ParameterObject", { _value: () => w.string(instrument) }),
          ...Object.entries(signals).map(([title, [unit, values]]) => () => w.thing("EcoChemie.Utils.Sequencer.CommandParameterDataArray", {
            "CommandParameter+_text": () => w.string(title),
            "CommandParameter+_unit": () => w.string(unit),
            _parameter: () => w.thing("EcoChemie.Utils.Sequencer.ParameterObject", {
              _value: () => w.thing("System.Collections.Generic.List`1[[System.Double, mscorlib, Version=4.0.0.0]]", {
                _items: () => {
                  const id = w.id();
                  // the numbers follow at the end of the file, with room for more than there are
                  later.push([id, [...values, 0, 0, 0]]);
                  w.ref(id);
                },
                _size: values.length,
              }),
            }),
          })),
        ], 12),
        _size: 1 + Object.keys(signals).length,
      }),
    }),
  });
  w.list(commands.map(command));
  for (const [id, v] of later) w.doubles(id, v);
  w.end();
  return Uint8Array.from([...first.bytes, ...w.bytes]);
}
const n = 300;
const times = (from: number) => Array.from({ length: n }, (_, i) => Number((from + 0.1 * i).toFixed(6)));
const open = async (b: Uint8Array) => {
  const o = await openFile(b, "run.nox");
  if (!("traces" in o)) throw new Error("no traces");
  return o.traces;
};

describe("files of NOVA", () => {
  test("a voltammogram with its scan rate and instrument", async () => {
    const e = Array.from({ length: n }, (_, i) => (i < n / 2 ? i : n - 1 - i) * 0.01);
    const i = e.map((v, k) => (k < n / 2 ? 1 : -1) * 1e-6 * (1 + v));
    const [s, ...more] = await open(nox([{ "Potential applied": ["V", e], Time: ["s", times(12)], "WE(1).Current": ["A", i], Scan: ["", e.map(() => 1)], "WE(1).Potential": ["V", e] }]));
    expect(more).toEqual([]);
    expect([s.name, s.kind, s.xUnit, s.yUnit, s.recorded, s.sweeps?.map((w) => w.down)]).toEqual(["run", "cv", "V", "A", { instrument: "Metrohm \u03bcAutolab III", scan: "100 mV/s" }, [false, true]]);
    expect(Math.max(...s.y)).toBeCloseTo(1e-6 * (1 + e[n / 2 - 1]), 12);
  });

  test("potentials held one after the other are one recording against time", async () => {
    const step = (from: number, v: number) => ({ Time: ["s", times(from)], "WE(1).Potential": ["V", times(0).map(() => v)], "WE(1).Current": ["A", times(0).map((t) => 1e-6 * v * Math.exp(-t))] }) as Signals;
    const [s, ...more] = await open(nox([step(0, 0.1), step(40, 0.5)], "AUT80001"));
    expect(more).toEqual([]);
    expect([s.kind, s.xTitle, s.yTitle, s.x.length, s.x[0], s.x.at(-1), s.recorded?.instrument]).toEqual(["other", "Time (s)", "WE(1).Current (A)", 2 * n, 0, 69.9, "Metrohm Autolab"]);
  });

  test("the current that was measured counts, and not the one that was asked for", async () => {
    const e = times(0).map((t) => t / 40);
    const all = await open(nox([{ "Current applied": ["A", e.map((v) => 1e-3 * v)], Time: ["s", times(0)], "WE(1).Potential": ["V", e], "WE(1).Current": ["A", e.map((v) => 1.01e-3 * v)] }]));
    expect(all).toHaveLength(1);
    expect(all[0].y[n - 1]).toBeCloseTo(1.01e-3 * e[n - 1], 9);
  });

  test("a procedure without readings, and a file that breaks off, say what to do", async () => {
    await expect(open(nox([]))).rejects.toThrow("has no readings");
    const whole = nox([{ Time: ["s", times(0)], "WE(1).Current": ["A", times(1)] }]);
    await expect(open(whole.slice(0, whole.length - 500))).rejects.toThrow("breaks off");
  });

  test("a list of an impossible length isn't tried", () => {
    const w = new Writer();
    w.bytes.push(17);
    w.int(5, 2_000_000_000);
    expect(() => streamsIn(Uint8Array.from(w.bytes))).toThrow("no sensible length");
  });
});
