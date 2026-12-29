/** Runs the lanes of the browser check side by side. One that stops counts as failed, and the others go on to their end. */
import { AsyncLocalStorage } from "node:async_hooks";

/** What belongs to one lane alone: the pages that it opened, and the errors in their consoles. */
export interface Lane {
  name: string;
  pages: { context(): { close(): Promise<void> } }[];
  errors: string[];
}

const running = new AsyncLocalStorage<Lane>();
/** The lane that this is called from, however many run at the same time. */
export const lane = () => running.getStore();

/**
 * Run the lanes with these names, so many at a time. Each is handed its own list of errors. `ended` hears of every one,
 * with what stopped it if it didn't come to its end or took longer than `limit`, in ms.
 */
export async function sideBySide(lanes: Record<string, (errors: string[]) => Promise<void>>, names: string[], atOnce: number, ended: (of: Lane, stopped: Error | undefined, ms: number) => void, limit = 600_000): Promise<void> {
  const waiting = [...names];
  const next = async () => {
    for (let name = waiting.shift(); name; name = waiting.shift()) {
      const mine: Lane = { name, pages: [], errors: [] };
      const began = Date.now();
      let clock: NodeJS.Timeout | undefined;
      const late = new Promise<never>((_, stop) => (clock = setTimeout(() => stop(new Error(`not done after ${limit / 1000} s`)), limit)));
      const stopped = await Promise.race([running.run(mine, async () => lanes[name](mine.errors)), late]).then(() => undefined, (e: Error) => e);
      clearTimeout(clock);
      ended(mine, stopped, Date.now() - began);
    }
  };
  await Promise.all(Array.from({ length: Math.min(names.length, atOnce) }, next));
}
