/*
 * Opens the page where there is no internet, for those who asked to keep it on their computer. The browser runs this
 * beside the page. The build writes FILES above it: each file of this version, with the SHA-256 of what is in it.
 */
const STORE = "quantaplot";
const key = (file) => `${file}?${FILES[file]}`;
const kept = async (file) => (await caches.open(STORE)).match(key(file));
const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** A file under the name of its content, so that two versions can lie side by side. What is there already isn't fetched again. */
async function keep(file) {
  if (await kept(file)) return;
  const got = await fetch(file, { cache: "no-cache" });
  const bytes = await got.arrayBuffer();
  // while a new version goes online, some files can still be those of the one before
  if (!got.ok || hex(await crypto.subtle.digest("SHA-256", bytes)) !== FILES[file]) throw new Error(`${file} couldn't be fetched as it should be`);
  await (await caches.open(STORE)).put(key(file), new Response(bytes, { headers: { "Content-Type": got.headers.get("Content-Type") ?? "" } }));
}

// all of them or none: if one fails, this version isn't used, and the one before stays as it was
addEventListener("install", (e) => e.waitUntil(Promise.all(Object.keys(FILES).map(keep))));

/** Once no window shows the version before, its files can go. */
async function tidy() {
  const store = await caches.open(STORE);
  const mine = new Set(Object.keys(FILES).map((file) => new URL(key(file), registration.scope).href));
  for (const old of await store.keys()) if (!mine.has(old.url)) await store.delete(old);
}
addEventListener("activate", (e) => e.waitUntil(tidy()));

/** What is online comes first, so that nobody measures with an old version who could have the new one. */
async function newest(request, file) {
  const got = await fetch(request).catch(() => undefined);
  return got?.ok ? got : ((await kept(file)) ?? got ?? Response.error());
}

addEventListener("fetch", (e) => {
  const { request } = e;
  const { href, origin, pathname } = new URL(request.url);
  if (request.method !== "GET" || !href.startsWith(registration.scope)) return;
  const file = (origin + pathname).slice(registration.scope.length) || "index.html";
  if (!(file in FILES)) return;
  // these have their content in their names, so they never change
  e.respondWith(file.startsWith("assets/") ? kept(file).then((k) => k ?? fetch(request)) : newest(request, file));
});
