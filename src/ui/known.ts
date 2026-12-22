/**
 * Molecules to start from: the reference dyes of the quantum yield tool, and ligands often used on
 * quantum dots. The SMILES are from PubChem (https://pubchem.ncbi.nlm.nih.gov).
 */
export const KNOWN: [group: string, [name: string, smiles: string][]][] = [
  [
    "Reference dyes",
    [
      ["Rhodamine 6G", "CCNC1=CC2=C(C=C1C)C(=C3C=C(C(=[NH+]CC)C=C3O2)C)C4=CC=CC=C4C(=O)OCC.[Cl-]"],
      ["Fluorescein", "C1=CC=C2C(=C1)C(=O)OC23C4=C(C=C(C=C4)O)OC5=C3C=CC(=C5)O"],
      ["Quinine", "COC1=CC2=C(C=CN=C2C=C1)[C@H]([C@@H]3C[C@@H]4CCN3C[C@@H]4C=C)O"],
      ["9,10-Diphenylanthracene", "C1=CC=C(C=C1)C2=C3C=CC=CC3=C(C4=CC=CC=C42)C5=CC=CC=C5"],
      // PubChem's record named only "cresyl violet" is another dye, with three more methyl groups
      ["Cresyl violet perchlorate", "C1=CC=C2C(=C1)C(=[NH2+])C=C3C2=NC4=C(O3)C=C(C=C4)N.[O-]Cl(=O)(=O)=O"],
    ],
  ],
  [
    "Ligands",
    [
      ["L-Cysteine", "C([C@@H](C(=O)O)N)S"],
      ["D-Cysteine", "C([C@H](C(=O)O)N)S"],
      ["L-Glutathione", "C(CC(=O)N[C@@H](CS)C(=O)NCC(=O)O)[C@@H](C(=O)O)N"],
      ["3-Mercaptopropionic acid", "C(CS)C(=O)O"],
      ["Oleic acid", "CCCCCCCC/C=C\\CCCCCCCC(=O)O"],
      ["Oleylamine", "CCCCCCCC/C=C\\CCCCCCCCN"],
      ["Trioctylphosphine oxide", "CCCCCCCCP(=O)(CCCCCCCC)CCCCCCCC"],
      ["1-Dodecanethiol", "CCCCCCCCCCCCS"],
    ],
  ],
];
