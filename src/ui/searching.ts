import { findParticles, type Finding } from "../core/particles";
import type { Asked } from "./searcher";

/* The search for particles takes seconds in large pictures, so the page goes on beside it, and it can be stopped. */

const painted = () => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done)));

export interface Searcher {
  /** What was found, or null if the search was stopped. A search that is still running gives way to a new one. */
  find(asked: Asked): Promise<Finding | null>;
  stop(): void;
}

export function createSearcher(): Searcher {
  let worker: Worker | null = null;
  let end: ((found: Finding | null) => void) | null = null;
  const finish = (found: Finding | null) => {
    end?.(found);
    end = null;
  };
  const stop = () => {
    if (!end) return;
    worker?.terminate();
    worker = null;
    finish(null);
  };
  return {
    stop,
    find(asked) {
      stop();
      return new Promise((done, fail) => {
        const mine = (end = done);
        // where a browser can't work beside the page, the page has to wait
        const here = () => painted().then(() => end === mine && finish(findParticles(asked.m, asked.rect, asked.search))).catch(fail);
        try {
          worker ??= new Worker(new URL("./searcher.ts", import.meta.url), { type: "module" });
        } catch {
          return void here();
        }
        const w = worker;
        w.onmessage = ({ data }: MessageEvent<Finding>) => finish(data);
        w.onerror = (e) => {
          e.preventDefault();
          w.terminate();
          worker = null;
          void here();
        };
        const { data, width, height } = asked.m;
        w.postMessage({ ...asked, m: { data, width, height } });
      });
    },
  };
}
