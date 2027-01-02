/** Keeps the page on this computer for those who ask, so that it opens where there is no internet. src/ui/keeper.js does the work. */

import { el } from "./dom";
import { $ } from "./now";

const place = $("offline");

/** Resolves when every file is there, and fails when one couldn't be fetched. */
function ready(r: ServiceWorkerRegistration): Promise<void> {
  const worker = r.installing ?? r.waiting ?? r.active!;
  return new Promise((done, failed) => {
    const look = () => {
      if (worker.state === "activated") done();
      else if (worker.state === "redundant") failed(new Error("not everything was fetched"));
    };
    worker.addEventListener("statechange", look);
    look();
  });
}

const button = (text: string, click: () => void) => el("button", { type: "button", className: "link", onclick: click }, text);

async function keep(): Promise<void> {
  place.replaceChildren("Downloading. You can go on working meanwhile.");
  // a browser may otherwise clear it when the disk gets full
  void navigator.storage?.persist?.().catch(() => {});
  try {
    await ready(await navigator.serviceWorker.register("./keeper.js"));
    show(true);
  } catch {
    show(false, "Not everything could be downloaded, so nothing was kept. ");
  }
}

async function remove(): Promise<void> {
  await (await navigator.serviceWorker.getRegistration())?.unregister();
  await caches.delete("quantaplot");
  show(false);
}

function show(kept: boolean, trouble = ""): void {
  place.replaceChildren(...(kept
    ? ["Quantaplot is kept on this computer, and opens without the internet. ", button("Remove it", () => void remove())]
    : [trouble || "No internet in the lab? ", button(trouble ? "Try again" : "Keep Quantaplot on this computer", () => void keep()), " (24 MB)."]));
}

/** Who installs it with the menu of the browser wants the same. */
async function begin(): Promise<void> {
  const r = await navigator.serviceWorker.getRegistration();
  place.hidden = false;
  show(!!r?.active);
  if (!r?.active && matchMedia("(display-mode: standalone)").matches) await keep();
  addEventListener("appinstalled", () => void keep());
}

// some browsers have no place for it, such as Firefox in a private window, and there is none while somebody works on the program
if (import.meta.env.PROD && "serviceWorker" in navigator) void begin().catch(() => (place.hidden = true));
