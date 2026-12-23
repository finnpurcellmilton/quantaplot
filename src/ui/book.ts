import { KNOWN, type Crystal } from "../core/lattice";

/* The crystals that patterns and micrographs are compared with: those that the program knows, and those that the user opened. */

let own: Crystal[] = [];

export const crystals = (): Crystal[] => [...own, ...KNOWN];
export const ownCrystals = (): Crystal[] => own;
export const crystalNamed = (name: string): Crystal | undefined => crystals().find((c) => c.name === name);
export const setCrystals = (list: Crystal[]): void => void (own = list);

const same = (a: Crystal, b: Crystal) => a.cell.every((v, i) => Math.abs(v - b.cell[i]) < 1e-5 * Math.abs(v)) && a.atoms?.length === b.atoms?.length;

/** Take in crystals from a file. Two with the same name get to be told apart, and the same one isn't kept twice. */
export function addCrystals(more: Crystal[]): Crystal[] {
  return more.map((c) => {
    const had = crystals().filter((k) => k.name === c.name || k.name.startsWith(`${c.name} (`));
    const twin = had.find((k) => same(k, c));
    if (twin) return twin;
    const added = had.length ? { ...c, name: `${c.name} (${had.length + 1})` } : c;
    own = [...own, added];
    return added;
  });
}
