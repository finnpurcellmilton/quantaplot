/** Advance widths of the letters of Arial, in thousandths of the letter size, so that text can be placed without a browser. */
const table = (rows: Record<number, string>): Map<string, number> => new Map(Object.entries(rows).flatMap(([w, letters]) => [...letters].map((c): [string, number] => [c, Number(w)])));

const PLAIN = table({
  188: "\u2032", 191: "'", 222: "ijl\u2018\u2019\u03b9", 260: "|", 278: " \u00a0!,./:;I[\\]ft\u0399", 333: "()-`r\u00b7\u201c\u201d", 334: "{}", 350: "\u2022", 354: "\u2033", 355: '"', 389: "*", 395: "\u03c4", 400: "\u00b0",
  441: "\u03b6", 446: "\u03b5", 448: "\u03be", 469: "^", 482: "\u03c2", 500: "Jcksvxyz\u2191\u2193\u03b3\u03ba\u03bb\u03bd", 525: "\u03c7", 547: "\u03c5", 549: "\u00b1\u2248\u2264\u2265\u2260", 551: "\u0393",
  556: "#$0123456789?L_abdeghnopqu\u2013\u2020\u2021\u00e9\u00f6\u00fc\u00e5\u00e4\u03b7\u03b8\u03bf", 557: "\u03b4", 569: "\u03c1", 575: "\u03b2", 576: "\u00b5\u03bc", 578: "\u03b1", 583: "\u2261", 584: "+<=>~\u00d7\u2212", 611: "FTZ\u0396\u03a4", 617: "\u03c3", 618: "\u03a3", 648: "\u03c6", 650: "\u039e",
  667: "&ABEKPSVXY\u00c5\u0391\u0392\u0395\u039a\u03a1\u03a5\u03a7", 668: "\u0394\u039b", 690: "\u03c0", 713: "\u221e\u03c8", 722: "CDHNRUw\u0397\u039d\u03a0", 748: "\u03a9", 778: "GOQ\u0398\u039f", 781: "\u03c9", 798: "\u03a6", 833: "Mm\u039c", 834: "\u00bd\u00bc\u00be", 835: "\u03a8", 889: "%", 944: "W", 1000: "\u2014\u2190\u2192\u2194\u2026", 1015: "@",
});
const BOLD = table({
  238: "'", 278: " \u00a0,./I\\ijl\u2018\u2019", 280: "|", 333: "!()-:;[]`ft\u00b7", 350: "\u2022", 389: "*r{}", 400: "\u00b0", 474: '"', 500: "z\u201c\u201d", 556: "#$0123456789J_aceksvxy\u2013", 584: "+<=>^~\u00d7\u2212", 611: "?FLTZbdghnopqu",
  667: "EPSVXY", 722: "&ABCDHKNRU", 778: "GOQw", 833: "M", 889: "%m", 944: "W", 975: "@", 1000: "\u2014",
});

/** How far a text runs, in the unit of its size. */
export function widthOf(text: string, size: number, bold = false): number {
  let sum = 0;
  for (const c of text) sum += (bold ? BOLD.get(c) : undefined) ?? PLAIN.get(c) ?? 600;
  return (sum * size) / 1000;
}

/** The height of capitals, as a share of the size. */
export const CAP = 0.716;
