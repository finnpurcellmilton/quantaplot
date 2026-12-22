import { ReadError, type Spectrum } from "../core/types";
import { canReadJascoFlat, readJascoFlat } from "./jasco";
import { canReadMattson, readMattson } from "./mattson";
import { readWithOpenReadout, type Engine } from "./openreadout";
import { decode, looksLikeText, readText } from "./text";

/** Text files that have a format of their own, which OpenReadout knows. */
const STRUCTURED = /^\s*##\s*TITLE\s*=|^PE\s.*\bPEDS\b/i;

const NOT_YET: Record<string, string> = {
  cdx: "ChemDraw files can't be opened yet. In ChemDraw, save it as an MDL Molfile (.mol) and open that, or use Edit, Copy As, SMILES and paste that under Add a structure.",
  cdxml: "ChemDraw files can't be opened yet. In ChemDraw, save it as an MDL Molfile (.mol) and open that, or use Edit, Copy As, SMILES and paste that under Add a structure.",
  opj: "Origin projects can't be opened yet. In Origin, export the worksheet as CSV and open that.",
  opju: "Origin projects can't be opened yet. In Origin, export the worksheet as CSV and open that.",
  xlsx: "Excel workbooks can't be opened yet. Save the sheet as CSV and open that.",
  xls: "Excel workbooks can't be opened yet. Save the sheet as CSV and open that.",
};

/** Read every trace in a file, whatever wrote it. Rejects with a message meant for the user. */
export async function readFile(bytes: Uint8Array, name: string, engine?: () => Promise<Engine>): Promise<Spectrum[]> {
  if (bytes.length === 0) throw new ReadError("This file is empty.");
  const ext = name.split(".").pop()!.toLowerCase();
  if (ext in NOT_YET) throw new ReadError(NOT_YET[ext]);
  if (canReadJascoFlat(bytes)) return readJascoFlat(bytes, name);
  if (canReadMattson(bytes)) return readMattson(bytes, name);

  let textProblem: unknown;
  if (looksLikeText(bytes)) {
    const text = decode(bytes);
    if (!STRUCTURED.test(text.slice(0, 400))) {
      try {
        return readText(text, name);
      } catch (e) {
        textProblem = e;
      }
    }
  }
  try {
    return await readWithOpenReadout(bytes, name, engine);
  } catch (e) {
    if (e instanceof ReadError) throw e;
    if (textProblem) throw textProblem;
    const code = (e as { code?: string }).code;
    if (code) throw new ReadError(`This file could not be read (${(e as Error).message}).`);
    throw new ReadError("The reader for this kind of file did not load. Check your connection and try again.");
  }
}
