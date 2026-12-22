import { readFile as read } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Engine } from "../src/readers/openreadout";

const dir = new URL("../public/vendor/openreadout/", import.meta.url);

/** The vendored reader, loaded from disk instead of over HTTP. */
export async function engine(): Promise<Engine> {
  const m = await import(/* @vite-ignore */ pathToFileURL(fileURLToPath(new URL("index.js", dir))).href);
  await m.load(await read(new URL("pkg/openreadout_bg.wasm", dir)));
  return m;
}
