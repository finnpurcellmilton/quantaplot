import type { Work } from "../core/work";

/* Undo and redo. Each step is all of the work, which costs little because the numbers of the traces are shared and never changed in place. */

const STEPS = 60;

export interface History {
  /** Something may have changed. Changes that follow each other quickly become one step. */
  note(): void;
  /** Start again from what is there now. */
  begin(): void;
  undo(): Promise<void>;
  redo(): Promise<void>;
}

export function createHistory(host: { take(): Work; put(w: Work): Promise<void>; told(can: { undo: boolean; redo: boolean }): void; /** Something is being dragged. */ busy(): boolean }): History {
  const names = new WeakMap<object, number>();
  let last = 0;
  const nameOf = (o: object): number => {
    if (!names.has(o)) names.set(o, ++last);
    return names.get(o)!;
  };
  /** The work as text, with each array of numbers by a name, to see whether anything changed. */
  const sign = (w: Work) => JSON.stringify(w, (_, v) => (ArrayBuffer.isView(v) ? `#${nameOf(v)}` : v));
  let steps: { work: Work; sign: string }[] = [];
  let at = -1;
  let timer = 0;
  let resting = false;

  const tell = () => host.told({ undo: at > 0, redo: at < steps.length - 1 });
  function look(): void {
    clearTimeout(timer);
    timer = 0;
    if (resting) return;
    if (host.busy()) return void (timer = window.setTimeout(look, 300));
    const work = host.take();
    const s = sign(work);
    if (steps[at]?.sign === s) return;
    steps = [...steps.slice(0, at + 1), { work, sign: s }].slice(-STEPS);
    at = steps.length - 1;
    tell();
  }
  async function go(to: number): Promise<void> {
    if (timer) look();
    const next = at + to;
    if (resting || !steps[next]) return;
    resting = true;
    try {
      at = next;
      await host.put(steps[at].work);
      // small things, such as numbers given out anew, aren't a change
      steps[at] = { ...steps[at], sign: sign(host.take()) };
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
    begin() {
      steps = [];
      at = -1;
      look();
    },
    undo: () => go(-1),
    redo: () => go(1),
  };
}
