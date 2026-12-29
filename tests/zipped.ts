import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
import type { Trace } from "../src/core/trace";
import { readFile } from "../src/readers";
import { openZip } from "../src/readers/zip";
import { engine } from "./engine";

/* A page of the guide and the zip of practice files that goes with it. */

const DOCS = join(import.meta.dirname, "..", "docs");

/** The text of a page on one line, so that a sentence can be looked for. */
export const textOf = (page: string): string => readFileSync(join(DOCS, page), "utf8").replace(/\s+/g, " ");

const digits = (v: string) => v.split(".")[1]?.length ?? 0;

/** What `made` holds is what the script writes today; the zip is what a student gets. */
export function zipped(file: string, folder: string, made: Record<string, string>) {
  const zip = openZip(new Uint8Array(readFileSync(join(DOCS, file))));
  const text = async (name: string): Promise<string> => (await zip.text(`${folder}/${name}`))!;
  let id = 0;
  return {
    names: Object.keys(made),
    text,
    /** The one trace in a file, as the page reads it. */
    async open(name: string): Promise<Trace> {
      const got = await readFile((await zip.read(`${folder}/${name}`))!, name.split("/").at(-1)!, engine);
      expect(got, name).toHaveLength(1);
      return { ...got[0], id: ++id, visible: true };
    },
    /** Compares the two. Another computer may round the last digit of a number in another way. */
    async expectSame() {
      expect(zip.names).toEqual(Object.keys(made).map((n) => `${folder}/${n}`));
      const cells = (t: string) => t.split("\r\n").map((l) => l.split(/[\t,]/));
      for (const [name, today] of Object.entries(made)) {
        const [now, was] = [today, await text(name)].map(cells);
        expect(was.length, name).toBe(now.length);
        was.forEach((l, i) => l.forEach((v, k) => (v !== now[i][k] ? expect(Math.abs(Number(v) - Number(now[i][k])), `${name}: ${l}`).toBeLessThan(1.1 * 10 ** -digits(v)) : undefined)));
      }
    },
  };
}
