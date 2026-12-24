import { ReadError } from "../core/types";

/*
 * Objects as programs for Microsoft .NET write them to files, after Microsoft's open specification [MS-NRBF]. Only the
 * numbers, words and lists are taken out, and nothing that such a file names is ever run.
 */

/** A thing with named parts. Its class is under "#". */
export interface Thing {
  "#": string;
  [part: string]: unknown;
}
/** A place that is filled by another object of the file. */
class Ref {
  constructor(readonly id: number) {}
}
class Nulls {
  constructor(readonly count: number) {}
}

const HEAD = [0, 1, 0, 0, 0, 0xff, 0xff, 0xff, 0xff, 1, 0, 0, 0, 0, 0, 0, 0];
export const isNrbf = (b: Uint8Array): boolean => b.length > 40 && HEAD.every((v, i) => b[i] === v);

/** No list that anybody measured is longer, and a broken file can ask for any length. */
const LONGEST = 5e6;

type Members = { name: string; parts: string[]; types?: { kind: number; more?: number }[] };

/** One stream of objects, and where the next one begins. */
export class Stream {
  readonly objects = new Map<number, unknown>();
  private readonly classes = new Map<number, Members>();
  private readonly view: DataView;
  end: number;

  constructor(private readonly bytes: Uint8Array, at: number) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.end = at;
    while (this.end < bytes.length && this.record() !== Stream.END);
  }

  /** What a part holds, with places that point to another object followed to it. */
  get(v: unknown): unknown {
    return v instanceof Ref ? this.objects.get(v.id) : v;
  }
  part(o: unknown, name: string): unknown {
    return isThing(o) ? this.get(o[name]) : undefined;
  }

  private static readonly END = Symbol("end");
  private static readonly SKIP = Symbol("skip");

  private byte(): number {
    return this.view.getUint8(this.end++);
  }
  private int(): number {
    const v = this.view.getInt32(this.end, true);
    this.end += 4;
    return v;
  }
  private length(): number {
    const n = this.int();
    if (n < 0 || n > LONGEST) throw new ReadError("This file is damaged: a list in it has no sensible length.");
    return n;
  }
  private text(): string {
    let [n, shift] = [0, 0];
    for (let c = 128; c & 128; shift += 7) n |= ((c = this.byte()) & 127) << shift;
    if (n < 0 || this.end + n > this.bytes.length) throw new RangeError();
    this.end += n;
    return new TextDecoder().decode(this.bytes.subarray(this.end - n, this.end));
  }

  private simple(type: number): unknown {
    const [v, at] = [this.view, this.end];
    const take = <T>(size: number, value: T): T => ((this.end += size), value);
    switch (type) {
      case 1: return take(1, v.getUint8(at) !== 0);
      case 2: return take(1, v.getUint8(at));
      case 3: {
        const first = v.getUint8(at);
        const n = first < 0x80 ? 1 : first < 0xe0 ? 2 : 3;
        return take(n, new TextDecoder().decode(this.bytes.subarray(at, at + n)));
      }
      case 5: case 18: return this.text();
      case 6: return take(8, v.getFloat64(at, true));
      case 7: return take(2, v.getInt16(at, true));
      case 8: return take(4, v.getInt32(at, true));
      case 9: case 12: case 13: return take(8, Number(v.getBigInt64(at, true)));
      case 10: return take(1, v.getInt8(at));
      case 11: return take(4, v.getFloat32(at, true));
      case 14: return take(2, v.getUint16(at, true));
      case 15: return take(4, v.getUint32(at, true));
      case 16: return take(8, Number(v.getBigUint64(at, true)));
      default: throw new ReadError("This file is damaged, or of a kind that isn\u2019t known here.");
    }
  }

  private typeOf(kind: number): { kind: number; more?: number } {
    if (kind === 0 || kind === 7) return { kind, more: this.byte() };
    if (kind === 3) this.text();
    if (kind === 4) {
      this.text();
      this.int();
    }
    return { kind };
  }

  private thing(id: number, c: Members): Thing {
    const o: Thing = { "#": c.name };
    this.objects.set(id, o);
    c.parts.forEach((p, i) => {
      const t = c.types?.[i];
      const v = t?.kind === 0 ? this.simple(t.more!) : this.value();
      if (p !== "#" && p !== "__proto__") o[p] = v instanceof Nulls ? null : v;
    });
    return o;
  }

  private value(): unknown {
    for (;;) {
      const v = this.record();
      if (v === Stream.END) throw new RangeError();
      if (v !== Stream.SKIP) return v;
    }
  }

  private list(id: number, n: number, one: () => unknown): unknown[] {
    const out: unknown[] = [];
    this.objects.set(id, out);
    while (out.length < n) {
      const v = one();
      if (v instanceof Nulls) for (let k = 0; k < v.count && out.length < n; k++) out.push(null);
      else out.push(v);
    }
    return out;
  }

  private record(): unknown {
    const kind = this.byte();
    switch (kind) {
      case 0: this.end += 16; return Stream.SKIP;
      case 1: {
        const [id, like] = [this.int(), this.classes.get(this.int())];
        if (!like) throw new RangeError();
        this.classes.set(id, like);
        return this.thing(id, like);
      }
      case 2: case 3: case 4: case 5: {
        const [id, name] = [this.int(), this.text()];
        const parts = Array.from({ length: this.length() }, () => this.text());
        const types = kind > 3 ? parts.map(() => this.byte()).map((k) => this.typeOf(k)) : undefined;
        if (kind === 3 || kind === 5) this.int();
        const c: Members = { name, parts, types };
        this.classes.set(id, c);
        return this.thing(id, c);
      }
      case 6: {
        const id = this.int();
        const s = this.text();
        this.objects.set(id, s);
        return s;
      }
      case 7: {
        const [id, shape, rank] = [this.int(), this.byte(), this.length()];
        const n = Array.from({ length: rank }, () => this.length()).reduce((a, b) => a * b, 1);
        if (n > LONGEST) throw new RangeError();
        if (shape > 2) this.end += 4 * rank;
        const t = this.typeOf(this.byte());
        return this.list(id, n, t.kind === 0 ? () => this.simple(t.more!) : () => this.value());
      }
      case 8: return this.simple(this.byte());
      case 9: return new Ref(this.int());
      case 10: return null;
      case 11: return Stream.END;
      case 12: this.int(); this.text(); return Stream.SKIP;
      case 13: return new Nulls(this.byte());
      case 14: return new Nulls(this.length());
      case 15: {
        const [id, n, type] = [this.int(), this.length(), this.byte()];
        return this.list(id, n, () => this.simple(type));
      }
      case 16: case 17: {
        const [id, n] = [this.int(), this.length()];
        return this.list(id, n, () => this.value());
      }
      default: throw new RangeError();
    }
  }
}

export const isThing = (v: unknown): v is Thing => typeof v === "object" && v !== null && "#" in v;

/** Every stream of a file. They stand one after the other. */
export function streamsIn(b: Uint8Array): Stream[] {
  const out: Stream[] = [];
  for (let at = 0; at < b.length; ) {
    if (!isNrbf(b.subarray(at))) break;
    const s = new Stream(b, at);
    out.push(s);
    at = s.end;
  }
  return out;
}
