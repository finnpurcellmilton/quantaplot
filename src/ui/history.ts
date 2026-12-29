import type { Work } from "../core/work";

/*
 * Undo and redo. Each step is all of the work, which costs little because the numbers of the traces are shared and never
 * changed in place. What is only looked at, such as another panel, is no step of its own.
 */

const STEPS = 60;
/** So many bytes may be held by older steps alone, such as micrographs that were removed. */
const HELD = 300e6;
/** Typing that goes on within this time, in ms, stays one step, or a paragraph would push out all that was done before it. */
const PAUSE = 3000;

interface Step {
  /** The work as the change left it, which is where Redo leads. */
  made: Work;
  /** The work as it was last on the screen, which is where Undo leads: just before the next change, in the panel where that was made. */
  seen: Work;
  /** `seen` as text: the figure, and the caption and methods. */
  figure: string;
  text: string;
  /** The numbers in it. */
  held: Set<ArrayBufferLike>;
  /** When the caption or the methods were typed, if nothing else changed. */
  typed: number;
}

export interface History {
  /** Something may have changed. Changes that follow each other quickly become one step. */
  note(): void;
  /** What was typed so far is a step, however soon the next change follows. */
  settle(): void;
  /** Do something that only puts something else on the screen. */
  showing(work: () => void): void;
  /** Start again from what is there now. */
  begin(): void;
  undo(): Promise<void>;
  redo(): Promise<void>;
}

export function createHistory(host: { take(): Work; put(w: Work): Promise<void>; told(can: { undo: boolean; redo: boolean }): void; /** Something is being dragged. */ busy(): boolean }, most = HELD): History {
  const names = new WeakMap<object, number>();
  let last = 0;
  const nameOf = (o: object): number => {
    if (!names.has(o)) names.set(o, ++last);
    return names.get(o)!;
  };
  /** The parts of the work as text, with each array of numbers by a name, to see whether anything changed. */
  function signs(w: Work): Pick<Step, "figure" | "text" | "held"> {
    const held = new Set<ArrayBufferLike>();
    const sign = (v: unknown): string => JSON.stringify(v, (_, o) => (ArrayBuffer.isView(o) ? (held.add(o.buffer), `#${nameOf(o)}`) : o)) ?? "";
    return { figure: sign({ ...w, text: undefined }), text: sign(w.text), held };
  }
  let steps: Step[] = [];
  let at = -1;
  let timer = 0;
  let resting = false;

  const tell = () => host.told({ undo: at > 0, redo: at < steps.length - 1 });
  /** Drop the oldest steps while they hold too much that is nowhere else. The last change can be taken back whatever it weighs. */
  function lighten(): void {
    const held = new Set(steps[at].held);
    let weight = 0;
    for (let i = at - 1; i >= 0; i--) {
      const own = [...steps[i].held].filter((b) => !held.has(b));
      for (const b of own) held.add(b);
      weight += own.reduce((sum, b) => sum + b.byteLength, 0);
      if (!own.length || weight <= most || i === at - 1) continue;
      steps = steps.slice(i + 1);
      at = steps.length - 1;
      return;
    }
  }
  function look(): void {
    clearTimeout(timer);
    timer = 0;
    if (resting) return;
    if (host.busy()) return void (timer = window.setTimeout(look, 300));
    const work = host.take();
    const now = signs(work);
    const was = steps[at];
    if (was?.figure === now.figure && was.text === now.text) return;
    const typed = was?.figure === now.figure ? Date.now() : 0;
    if (typed && typed - was.typed < PAUSE) at--;
    steps = [...steps.slice(0, at + 1), { made: work, seen: work, ...now, typed }].slice(-STEPS);
    at = steps.length - 1;
    lighten();
    tell();
  }
  /** What is on the page now is still the step at hand. */
  function keep(): void {
    const seen = host.take();
    steps[at] = { ...steps[at], seen, ...signs(seen) };
  }
  async function go(to: 1 | -1): Promise<void> {
    if (timer) look();
    const next = at + to;
    if (resting || !steps[next]) return;
    resting = true;
    try {
      at = next;
      await host.put(to < 0 ? steps[at].seen : steps[at].made);
      // small things, such as numbers given out anew, aren't a change
      keep();
    } finally {
      resting = false;
      tell();
    }
  }
  return {
    note() {
      if (resting) return;
      clearTimeout(timer);
      timer = window.setTimeout(look, 350);
    },
    settle() {
      if (timer) look();
      if (steps[at]) steps[at] = { ...steps[at], typed: 0 };
    },
    showing(work) {
      if (timer) look();
      // while something is being dragged, a change can't be told from a look
      const late = timer !== 0;
      work();
      if (late || resting || !steps[at]) return;
      clearTimeout(timer);
      timer = 0;
      keep();
    },
    begin() {
      steps = [];
      at = -1;
      look();
    },
    undo: () => go(-1),
    redo: () => go(1),
  };
}
