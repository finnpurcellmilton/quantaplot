import type { Atom, Bond } from "./structure";

/** The length that a bond gets in the file, as in most programs. */
const LENGTH = 1.5;

/** Write a molfile (V2000), which ChemDraw and nearly every other chemistry program can open. */
export function writeMolfile(atoms: Atom[], bonds: Bond[]): string {
  if (atoms.length > 999 || bonds.length > 999) throw new Error("this structure is too large for a molfile");
  const pad = (v: number | string, n = 3) => String(v).padStart(n);
  const place = (v: number) => pad((v * LENGTH).toFixed(4).replace(/^-(0\.0+)$/, "$1"), 10);
  const lines = ["", "  Quantaplot", "", `${pad(atoms.length)}${pad(bonds.length)}  0  0${pad(bonds.some((b) => b.stereo === "up" || b.stereo === "down") ? 1 : 0)}  0  0  0  0  0999 V2000`];
  for (const a of atoms) {
    // a label or an R group stands on a carbon, or on an atom of any kind
    const symbol = a.custom ? "C" : a.symbol === "R" ? "A" : a.symbol;
    lines.push(`${place(a.x)}${place(-a.y)}${place(0)} ${symbol.padEnd(3)} 0  0  0  0  0${pad(a.valence === undefined ? 0 : a.valence || 15)}  0  0  0  0  0  0`);
  }
  for (const b of bonds) lines.push(`${pad(b.a + 1)}${pad(b.b + 1)}${pad(b.weak ? 9 : b.order)}${pad({ up: 1, down: 6, wavy: 4, either: 3 }[b.stereo!] ?? 0)}`);
  atoms.forEach((a, i) => a.custom && lines.push(`A  ${pad(i + 1)}`, a.symbol));
  const list = (what: string, of: (a: Atom) => number | undefined) => atoms.forEach((a, i) => of(a) && lines.push(`M  ${what}  1 ${pad(i + 1)} ${pad(of(a)!)}`));
  list("CHG", (a) => a.charge);
  list("RAD", (a) => (a.radical ? 2 : 0));
  list("ISO", (a) => a.mass);
  lines.push("M  END", "");
  return lines.join("\n");
}
