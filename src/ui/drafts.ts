import type { Work } from "../core/work";
import { el } from "./dom";

/*
 * Work that wasn't saved, kept in this browser in case the page closes. Each open page has a draft of its own. The
 * numbers of the traces never change in place, so each list of them is written once, and a draft costs little after that.
 */

const [DRAFTS, NUMBERS] = ["drafts", "numbers"];
const OFF = "quantaplot-no-drafts";
/** That copies are kept here was said before. */
const TOLD = "quantaplot-told-drafts";
/** After this long, in ms, a draft is thrown away. */
const WEEK = 7 * 24 * 3600 * 1000;
/** After the last change, and at most this long after the first one. */
const [SOON, LATEST] = [1500, 10_000];

export interface Draft {
  id: string;
  /** When it was written. */
  at: number;
  version: string;
  /** What is in it, by name. */
  names: string[];
  /** The work as JSON, with a number in the place of every list of numbers. */
  text: string;
  parts: number[];
}

const isSet = (key: string): boolean => {
  try {
    return localStorage.getItem(key) !== null;
  } catch {
    return false; // this browser doesn't let the page keep anything, which the store will say as well
  }
};
/** Where that isn't allowed, it holds for this visit. */
function set(key: string, on: boolean): void {
  try {
    on ? localStorage.setItem(key, "1") : localStorage.removeItem(key);
  } catch {
    // said by the store
  }
}

type List = Exclude<ArrayBufferView, DataView>;
const isList = (v: unknown): v is List => ArrayBuffer.isView(v) && !(v instanceof DataView);

/** The work as text, and the lists of numbers in it, each under a number that stays the same as long as the list does. */
export function takeApart(work: Work, numberOf: (list: List) => number): { text: string; lists: Map<number, List> } {
  const lists = new Map<number, List>();
  const text = JSON.stringify(work, (_, v: unknown) => {
    if (!isList(v)) return v;
    const n = numberOf(v);
    lists.set(n, v);
    return { "#list": n };
  });
  return { text, lists };
}

export function putTogether(text: string, lists: Map<number, unknown>): Work {
  return JSON.parse(text, (_, v: unknown) => {
    const n = typeof v === "object" && v !== null ? (v as { "#list"?: number })["#list"] : undefined;
    if (n === undefined) return v;
    if (!lists.has(n)) throw new Error("a part of it is missing");
    return lists.get(n);
  }) as Work;
}

/** What a request to the browser's storage comes to. */
const answer = <T>(r: IDBRequest<T>): Promise<T> => new Promise((yes, no) => ((r.onsuccess = () => yes(r.result)), (r.onerror = () => no(r.error))));
const finished = (t: IDBTransaction): Promise<void> => new Promise((yes, no) => ((t.oncomplete = () => yes()), (t.onabort = t.onerror = () => no(t.error))));

function openStore(): Promise<IDBDatabase> {
  const r = indexedDB.open("quantaplot", 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore(DRAFTS, { keyPath: "id" });
    r.result.createObjectStore(NUMBERS);
  };
  return answer(r);
}

const LOCK = "quantaplot draft ";
const lockOf = (id: string) => LOCK + id;
/** Everything that belongs to one draft. */
const partsOf = (id: string) => IDBKeyRange.bound([id, 0], [id, Infinity]);

export interface DraftsHost {
  /** The work on the page, or null if there is nothing worth keeping. */
  take(): { work: Work; names: string[] } | null;
  /** Something is being dragged or put on the page. */
  busy(): boolean;
  /** Is there room to offer work from before? */
  empty(): boolean;
  /** Put a message where it is seen. */
  say(text: string): HTMLElement;
  /** Take away what else this page keeps in the browser. */
  forget(): void;
  open(work: Work, version: string): Promise<void>;
}

export function createDrafts(root: HTMLElement, box: HTMLInputElement, version: string, host: DraftsHost) {
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const numbers = new WeakMap<object, number>();
  let last = 0;
  const numberOf = (list: List) => {
    if (!numbers.has(list)) numbers.set(list, ++last);
    return numbers.get(list)!;
  };
  /** The lists of this page's draft that are in the store. */
  let there = new Set<number>();
  /** The text of what is in the store, or of what the user saved to a file. */
  let known: string | null = null;
  let [timer, since] = [0, 0];
  /** One after the other, as two at once could take each other's lists away. */
  let queue: Promise<unknown> = Promise.resolve();
  let store: Promise<IDBDatabase> | undefined;
  const db = () => (store ??= openStore());
  let [off, told] = [isSet(OFF), isSet(TOLD)];
  let left: Draft[] = [];

  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work);
    queue = next.catch(() => undefined);
    return next;
  };
  async function remove(which: string[]): Promise<void> {
    const t = (await db()).transaction([DRAFTS, NUMBERS], "readwrite");
    for (const k of which) {
      t.objectStore(DRAFTS).delete(k);
      t.objectStore(NUMBERS).delete(partsOf(k));
    }
    await finished(t);
    if (which.includes(id)) there = new Set();
  }

  async function write(): Promise<void> {
    const now = host.take();
    if (!now) {
      if (there.size || known !== null) await remove([id]);
      known = null;
      return;
    }
    const { text, lists } = takeApart(now.work, numberOf);
    if (text === known) return;
    const t = (await db()).transaction([DRAFTS, NUMBERS], "readwrite");
    try {
      const all = t.objectStore(NUMBERS);
      // a list that is a part of a longer one would take all of that with it
      for (const [n, v] of lists) if (!there.has(n)) all.put(v.byteLength < v.buffer.byteLength ? (v as Float64Array).slice() : v, [id, n]);
      for (const n of there) if (!lists.has(n)) all.delete([id, n]);
      t.objectStore(DRAFTS).put({ id, at: Date.now(), version, names: now.names, text, parts: [...lists.keys()] } satisfies Draft);
      // said at once, so that it holds even when the page is closing
      t.commit?.();
    } catch (e) {
      // or else the half of it would take the place of the last copy
      t.abort();
      throw e;
    }
    await finished(t);
    there = new Set(lists.keys());
    known = text;
    if (!told && !notice?.isConnected) tellOnce();
  }

  let notice: HTMLElement | undefined;
  /** At a computer that others use, the next person is offered what this one left. So this is said with the first copy. */
  function tellOnce(): void {
    const seen = () => set(TOLD, (told = true));
    notice = host.say("A copy of unsaved work stays in this browser, where others who use this computer can open it. ");
    notice.querySelector("span")!.append(el("button", { type: "button", className: "link", onclick: forget }, "Keep no copies here"));
    notice.addEventListener("click", seen);
    // the next file takes all messages away, perhaps before this one was read
    setTimeout(() => notice?.isConnected && seen(), 8000);
  }
  /** Nothing of this page stays in the browser. */
  function forget(): void {
    notice?.remove();
    if (box.checked) box.click();
    host.forget();
  }

  function look(): void {
    clearTimeout(timer);
    timer = 0;
    if (off) return;
    if (host.busy()) return void (timer = window.setTimeout(look, 500));
    since = 0;
    // most often there is no room for it. The last copy that there was room for stays, as nothing of this one was written
    inTurn(write).then(() => tell(""), () => tell("This browser has no room for a copy of your unsaved work, or doesn\u2019t allow one. Press \u201cSave the work\u201d now and then, or what you do from here on is lost if the page closes."));
  }
  const said = el("span", { className: "small", role: "status" });
  box.closest("label")!.after(said);
  let above: HTMLElement | undefined;
  /** Beside the setting, and once among the messages, where it is seen. */
  const tell = (text: string) => {
    if (said.textContent === text) return;
    said.textContent = text;
    above?.remove();
    above = text ? host.say(text) : undefined;
  };

  /* what was left by pages that are gone */

  /** Pages that were open when this one looked. */
  const others = new Set<string>();
  /** Ends the waiting for them. */
  let waiting = new AbortController();
  async function find(): Promise<void> {
    const held = new Set((await navigator.locks?.query())?.held?.flatMap((l) => l.name ?? []) ?? []);
    // after a reload the page from before is often still closing, so look again as soon as one of them is gone
    for (const name of held) {
      if (!name.startsWith(LOCK) || name === lockOf(id) || others.has(name)) continue;
      others.add(name);
      void navigator.locks.request(name, { signal: waiting.signal }, () => undefined).then(() => inTurn(find)).catch(() => undefined);
    }
    const all = await answer((await db()).transaction(DRAFTS).objectStore(DRAFTS).getAll() as IDBRequest<Draft[]>);
    const mine = all.filter((d) => d.id !== id && !held.has(lockOf(d.id)));
    const old = mine.filter((d) => !(Date.now() - d.at < WEEK));
    if (old.length) await remove(old.map((d) => d.id));
    left = mine.filter((d) => !old.includes(d)).sort((a, b) => b.at - a.at);
    render();
  }

  async function bring(d: Draft): Promise<void> {
    const t = (await db()).transaction(NUMBERS);
    const lists = new Map<number, unknown>();
    await Promise.all(d.parts.map(async (n) => {
      const v: unknown = await answer(t.objectStore(NUMBERS).get([d.id, n]) as IDBRequest<unknown>);
      if (isList(v)) lists.set(n, v);
    }));
    await host.open(putTogether(d.text, lists), d.version);
  }

  function render(): void {
    root.hidden = off || !left.length || !host.empty();
    if (root.hidden) return void root.replaceChildren();
    root.replaceChildren(
      el("p", {}, left.length > 1 ? "These weren\u2019t saved to a file when the page closed:" : "This wasn\u2019t saved to a file when the page closed:"),
      el("ul", {}, ...left.slice(0, 5).map((d) => {
        const drop = async () => {
          left = left.filter((q) => q !== d);
          render();
          await inTurn(() => remove([d.id])).catch(() => undefined);
        };
        const what = d.names.length > 3 ? `${d.names.slice(0, 3).join(", ")} and ${d.names.length - 3} more` : d.names.join(", ");
        const open = el("button", { type: "button", className: "primary", onclick: async () => {
          open.disabled = true;
          try {
            await bring(d);
          } catch (e) {
            open.disabled = false;
            return void row.append(el("p", { className: "warn" }, `That didn\u2019t work: ${(e as Error).message}.`));
          }
          // it is on this page now, and gets a draft of its own before the old one goes
          left = left.filter((q) => q !== d);
          render();
          await inTurn(write).then(() => inTurn(() => remove([d.id]))).catch(() => undefined);
          look();
        } }, "Open it again");
        const row = el("li", {}, el("span", {}, el("strong", {}, what), ` ${when(d.at)}`), open, el("button", { type: "button", className: "quiet", onclick: () => void drop() }, "Throw it away"));
        return row;
      })),
      // the switch for this is among the settings, where nobody looks for it who finds the work of somebody else
      el("p", { className: "small" }, "Do others use this computer too? ", el("button", { type: "button", className: "link", onclick: forget }, "Throw all of it away and keep no copies here"), "."),
    );
  }

  box.checked = !off;
  box.addEventListener("change", () => {
    off = !box.checked;
    set(OFF, off);
    tell("");
    if (!off) return look();
    clearTimeout(timer);
    [known, left] = [null, []];
    render();
    // everything goes, also what other pages keep, as this is most often a computer that others use
    void inTurn(async () => {
      const t = (await db()).transaction([DRAFTS, NUMBERS], "readwrite");
      t.objectStore(DRAFTS).clear();
      t.objectStore(NUMBERS).clear();
      await finished(t);
      there = new Set();
    }).catch(() => undefined);
  });
  // held as long as this page is open, so that others know that its draft isn't left over
  let letGo = (): void => undefined;
  const hold = () => void navigator.locks?.request(lockOf(id), () => new Promise<void>((done) => (letGo = done))).catch(() => undefined);
  hold();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && timer) look();
  });
  addEventListener("pagehide", () => {
    if (timer) look();
    // on a busy computer, a browser can take many seconds to do this for a page that is gone
    letGo();
    // it would be the next to get the draft of another page, and keep it from those that are open
    waiting.abort();
  });
  addEventListener("pageshow", (e) => {
    if (!e.persisted) return;
    // back again, and another page may have taken the draft meanwhile
    hold();
    waiting = new AbortController();
    others.clear();
    void inTurn(find).catch(() => undefined);
    there = new Set();
    known = null;
    look();
  });
  void inTurn(find).catch(() => undefined);

  return {
    /** Something may have changed. */
    note(): void {
      if (off) return;
      clearTimeout(timer);
      since ||= Date.now();
      timer = window.setTimeout(look, Math.min(SOON, Math.max(0, since + LATEST - Date.now())));
    },
    /** The work is in a file now, so the copy isn't needed until something changes. */
    saved(work: Work): void {
      clearTimeout(timer);
      [timer, since] = [0, 0];
      const { text } = takeApart(work, numberOf);
      void inTurn(async () => {
        await remove([id]);
        known = text;
      }).catch(() => undefined);
    },
    render,
  };
}

/** "today at 14:32", "yesterday at 09:05" or "on Monday at 17:20". */
function when(at: number): string {
  const d = new Date(at);
  const day = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const ago = Math.round((day(Date.now()) - day(at)) / (24 * 3600 * 1000));
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return `${ago <= 0 ? "today" : ago === 1 ? "yesterday" : `on ${d.toLocaleDateString("en-GB", { weekday: "long" })}`} at ${time}`;
}
