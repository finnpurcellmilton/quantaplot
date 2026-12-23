export function base64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * Put HTML on the clipboard as it is. The newer clipboard interface cleans HTML first, which takes out the marks that
 * Word knows its own equations and captions by, so it is only used where the older one doesn't work.
 */
export async function toClipboard(html: string, text: string): Promise<void> {
  let taken = false;
  const give = (e: ClipboardEvent) => {
    e.clipboardData!.setData("text/html", html);
    e.clipboardData!.setData("text/plain", text);
    e.preventDefault();
    e.stopImmediatePropagation();
    taken = true;
  };
  document.addEventListener("copy", give, { capture: true });
  try {
    document.execCommand("copy");
  } finally {
    document.removeEventListener("copy", give, { capture: true });
  }
  if (!taken) await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([text], { type: "text/plain" }) })]);
}
