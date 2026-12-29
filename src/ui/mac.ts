/** The keys as this computer calls them. A Mac and an iPad have the Command key in place of Ctrl, and do a thing again with Shift. */
export const keysHere = (text: string, mac = /^(Mac|iP)/.test(navigator.platform)): string =>
  mac ? text.replace("Ctrl+Y", "\u21e7\u2318Z").replace(/Ctrl\+?/g, "\u2318") : text;
