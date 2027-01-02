import type { Crystal } from "../core/lattice";
import type { Micrograph, Shot } from "../core/micrograph";
import { piecesInXml, type Pieces } from "../core/pieces";
import { withScans } from "../core/scan";
import { ReadError, tidy, type Spectrum } from "../core/types";
import { isWork } from "../core/work";
import { readProbe, readProbeTiff } from "./afm";
import { noSpectrum } from "./cary";
import { isCif, readCif } from "./cif";
import { baseName } from "./columns";
import { isCdx, isCdxml, readChemDraw, type Drawing } from "./chemdraw";
import { isCompound, openCompound } from "./compound";
import { canReadJascoFlat, readJascoFlat } from "./jasco";
import { isBrukerRaw, isPhilipsRaw, isRas, isRigakuText, isUdf, isUxd, isXrdml, readBrml, readBrukerRaw, readPhilipsRaw, readRas, readRasx, readRigakuText, readUdf, readUxd, readXrdml } from "./diffraction";
import { isDm, readDm } from "./dm";
import { canReadMattson, readMattson } from "./mattson";
import { isMrc, readMrc } from "./mrc";
import { readWithOpenReadout, type Engine } from "./openreadout";
import { isOrigin, readOrigin } from "./origin";
import { isPerkinDown, readPerkinDown } from "./perkin";
import { cannotReadPhoto, isCasa, isPhi, isScienta, isSpecs, isThermo, isVamas, readCasa, readPhi, readScienta, readSpecs, readThermo, readVamas, type Found } from "./photo";
import { isEmi, isSer, readEmi, readSer } from "./ser";
import { isPdf } from "../core/pdf";
import { isSvg, piecesInPicture, readDocx } from "./pieces";
import { gridOf, namedInText, tracesFrom } from "./named";
import type { Collection } from "./sets";
import { areResults, offersIn } from "./table";
import { isRunText, readRunText } from "./runtext";
import { isNox, readNox } from "./autolab";
import { isDts, readSizerText, readZmes } from "./sizer";
import { isSqlite } from "./sqlite";
import { readImpedanceText } from "./impedance";
import { readBatteryText } from "./battery";
import { isQps, isSmp, readQps, readSmp, readSorptionText } from "./isotherm";
import { cannotRead, isThermalText, plainThermal, readThermalText } from "./thermal";
import { isLvm, readLvm } from "./lvm";
import { lyingInText } from "./lying";
import { decode, isBlank, linesOf, looksLikeText, readTables, unquoted, widest } from "./text";
import { isJcampNmr, readJcampNmr } from "./jcampnmr";
import { isJeol, isNmrPart, isTopspinText, nmrFolders, readFolders, readJeol, readTopspinText, type Loose } from "./nmr";
import { bySize, pairsIn, plainPairs } from "./shimadzu";
import { isTiff, readSidecar, readTiff } from "./tiff";
import { emptyEnd, mendText, refusal } from "./trouble";
import { readOldWorkbook } from "./xls";
import { readWorkbook } from "./xlsx";
import { isZip, openZip } from "./zip";

/** Text files that have a format of their own, which OpenReadout knows. */
const STRUCTURED = /^\s*##\s*TITLE\s*=|^PE\s.*\bPEDS\b|^\s*EC-Lab ASCII FILE|^EXPLAIN\s|^mode\tox\/red\t|^[^\n]*\btime\/s\t[^\n]*<?Ewe\b/i;

/** Files of chromatographs that are something else as well, such as an archive or a text. */
const RUNS = /\.(cmbx|dx|rx|arw)$/i;

/** What a file turned out to hold. */
export type Opened = { traces: Spectrum[]; /** What couldn't be read, and why. */ left?: string[] } | { collection: Collection; left?: string[] } | { drawing: Drawing } | { work: string } | { pictures: Micrograph[] } | { about: About } | { crystals: Crystal[] } | { pieces: Pieces };

/** What a file says about a picture that is kept in another one with the same name. */
export type About = Partial<Pick<Micrograph, "pixel" | "unit">> & { recorded: Shot };

/** Up to this many traces are plotted at once. With more, the user is asked which. */
const FEW = 8;

/** Read a file, whatever wrote it. Rejects with a message meant for the user. */
export async function openFile(bytes: Uint8Array, name: string, engine?: () => Promise<Engine>): Promise<Opened> {
  if (bytes.length === 0) throw new ReadError("This file is empty.");
  if (bytes.length > 64 && bytes.every((b) => b === 0)) throw new ReadError("This file holds nothing but zeros, so its readings are gone. That happens when copying or syncing breaks off. Look for another copy, or for an older version of it in your cloud storage.");
  // an NMR experiment that was stopped ends in empty rows
  const { bytes: whole, lost = isNmrPart(name) ? undefined : emptyEnd(bytes), torn } = mendText(bytes);
  try {
    const o = await readAny(whole, name, engine);
    if ("traces" in o ? !o.traces.length : "collection" in o && !o.collection.sets.some((s) => s.offers.length)) throw new ReadError(("left" in o && o.left?.[0]) || "No curve was found in this file. It may have broken off early, or hold only the settings of a measurement.");
    if ("pictures" in o && lost) return { pictures: o.pictures.map((p) => ({ ...p, warnings: [...p.warnings, lost] })) };
    if (!("traces" in o) && !("collection" in o)) return o;
    // some readers know themselves how many readings there should be
    const told = lost || ("traces" in o && o.traces.some((t) => t.warnings.some((w) => /cut off|too early/.test(w))));
    const left = [...(o.left ?? []), ...(lost ? [lost] : []), ...(torn && !told ? [torn] : [])].map((w) => `${name}: ${w}`);
    return left.length ? { ...o, left } : o;
  } catch (e) {
    throw refusal(e, name, looksLikeText(whole) ? decode(whole.subarray(0, 400)) : undefined, lost);
  }
}

async function readAny(bytes: Uint8Array, name: string, engine?: () => Promise<Engine>): Promise<Opened> {
  if (isOrigin(bytes)) {
    const { left, ...found } = readOrigin(bytes, name);
    return { ...few(found), ...(left && { left }) } as Opened;
  }
  // Chromeleon and OpenLab keep their runs in archives too
  if (isZip(bytes) && !RUNS.test(name)) {
    const { names } = openZip(bytes);
    if (names.some((n) => /^xl\/workbook\.bin$/i.test(n))) throw refusal(null, "a.xlsb");
    if (names.some((n) => /^xl\//.test(n))) return few(await readWorkbook(bytes, name));
    if (names.some((n) => /RawData\d*\.xml$/i.test(n))) return { traces: await readBrml(bytes, name) };
    if (names.some((n) => /Profile\d*\.txt$/i.test(n))) return { traces: await readRasx(bytes, name) };
    if (names.some((n) => /^Streams\/stream_\d+\.table$/i.test(n))) return opened(await readWithOpenReadout(bytes, name, engine)); // NETZSCH
    if (names.some((n) => /^word\//.test(n))) return { pieces: await readDocx(bytes) };
    const inside = openZip(bytes);
    const found = nmrFolders(names.filter((n) => !n.endsWith("/")).map((path) => ({ path, read: async () => (await inside.read(path))! })));
    if (found.folders.length) return openFolders(found.folders);
    throw new ReadError("This is a zip archive or another office file, and not a workbook. Unpack it, or copy the numbers out, and open those.");
  }
  if (isCompound(bytes)) {
    const streams = openCompound(bytes);
    if (streams.has("Workbook") || streams.has("Book") || streams.has("EncryptedPackage")) return few(readOldWorkbook(bytes, name));
    if (isThermo(streams)) return fromPhoto(readThermo(streams, name));
    if (isDts(streams)) return opened(await readWithOpenReadout(bytes, name, engine));
  }
  if (isSqlite(bytes)) return opened(readZmes(bytes, name));
  const probed = readProbe(bytes, name);
  if (probed) return { pictures: [probed] };
  if (isSmp(bytes)) return { traces: readSmp(bytes, name) };
  if (isQps(bytes)) return { traces: readQps(bytes, name) };
  if (isDm(bytes)) return { pictures: [readDm(bytes, name)] };
  if (isTiff(bytes)) return { pictures: [(await readProbeTiff(bytes, name)) ?? (await readTiff(bytes, name))] };
  if (isMrc(bytes)) return { pictures: [readMrc(bytes, name)] };
  if (isSer(bytes)) {
    const s = readSer(bytes, name);
    return "picture" in s ? { pictures: [s.picture] } : few(s.spectra);
  }
  if (isEmi(bytes)) {
    const recorded = readEmi(bytes);
    if (recorded) return { about: { recorded } };
    throw new ReadError("This .emi file holds only settings. The picture or spectrum is in the .ser file of the same name.");
  }
  if (isJeol(bytes)) return { traces: [readJeol(bytes, name)] };
  if (isNmrPart(name)) throw new ReadError("This is one file of the folder that an NMR spectrometer writes for each experiment. Drop the whole folder here, or press \u201cOpen a folder\u201d.");
  if (isPhi(bytes)) return fromPhoto(readPhi(bytes, name));
  const elsewhere = cannotReadPhoto(name);
  if (elsewhere) throw new ReadError(elsewhere);
  if (isNox(bytes)) return { traces: readNox(bytes, name) };
  if (isBrukerRaw(bytes)) return { traces: readBrukerRaw(bytes, name) };
  if (isPhilipsRaw(bytes)) return { traces: readPhilipsRaw(bytes, name) };
  if (isCdx(bytes)) return { drawing: readChemDraw(bytes) };
  if (isPdf(bytes)) {
    const pieces = piecesInPicture(bytes);
    if (pieces) return { pieces };
    throw new ReadError("Only PDFs of equations and structures that were saved here can be opened again. For a figure, open the saved work it came from (.quantaplot).");
  }
  if (looksLikeText(bytes)) {
    const top = decode(bytes.subarray(0, 4000));
    if (isCdxml(top)) return { drawing: readChemDraw(bytes) };
    if (isWork(top)) return { work: decode(bytes) };
    if (isSvg(top)) {
      const pieces = piecesInXml(decode(bytes));
      if (pieces) return { pieces };
      throw new ReadError("Only pictures of equations and structures can be opened again. For a figure, open the saved work it came from (.quantaplot).");
    }
    if (isVamas(top)) return fromPhoto(readVamas(decode(bytes), name));
    if (isSpecs(top)) return fromPhoto(readSpecs(decode(bytes), name));
    if (isScienta(top)) return fromPhoto(readScienta(decode(bytes), name));
    if (isCasa(top)) return fromPhoto(readCasa(decode(bytes), name));
    const sizes = readSizerText(decode(bytes), name);
    if (sizes) return opened(sizes);
    const taken = readSorptionText(decode(bytes), name);
    if (taken) return opened(taken);
    const cells = readImpedanceText(decode(bytes), name);
    if (cells) return few(asSet(cells, "Impedance spectra"));
    const cycled = readBatteryText(decode(bytes), name);
    if (cycled) return { traces: cycled };
    if (isRunText(decode(bytes))) return few(asSet(readRunText(decode(bytes), name)));
    if (isThermalText(decode(bytes))) return opened(readThermalText(decode(bytes), name));
    if (isPerkinDown(decode(bytes))) return { traces: readPerkinDown(bytes, name) };
    if (isTopspinText(top)) return { traces: [readTopspinText(decode(bytes), name)] };
    if (/^\s*##\s*TITLE\s*=/i.test(top)) {
      const all = decode(bytes);
      if (isJcampNmr(all)) return { traces: readJcampNmr(all, name) };
    }
    if (isUxd(top)) return { traces: readUxd(decode(bytes), name) };
    if (isLvm(top)) return { traces: readLvm(decode(bytes), name) };
    if (isXrdml(top)) return { traces: readXrdml(decode(bytes), name) };
    if (isRas(top)) return { traces: readRas(decode(bytes), name) };
    if (isRigakuText(top)) return { traces: readRigakuText(decode(bytes), name) };
    if (isUdf(top)) return { traces: readUdf(decode(bytes), name) };
    // before the text reader, which would take the first loop of numbers for a spectrum
    if (/\.cif$/i.test(name) && isCif(decode(bytes))) return { crystals: readCif(decode(bytes), name) };
    const beside = readSidecar(decode(bytes));
    if (beside) return { about: beside };
  }
  return opened(await readParts(bytes, name, engine));
}
/** The regions of one sample belong together, so they are all listed, and those that aren't looked at first start hidden. */
const fromPhoto = ({ set, left }: Found): Opened => ({ ...(set.sets.length > 1 ? { collection: set } : { traces: set.sets[0].offers.map((o) => (o.first ? o.read() : { ...o.read(), hidden: true })) }), ...(left && { left }) });
const opened = (found: Spectrum[] | Collection): Opened => {
  if (!Array.isArray(found)) return { ...few(found), ...(found.left && { left: found.left }) } as Opened;
  // a battery that was measured fifty times over
  const cells = found.filter((s) => s.kind === "eis");
  return cells.length > FEW ? few(asSet(cells, "Impedance spectra")) : { traces: withScans(found) };
};

/** Read the experiments in folders of an NMR spectrometer. */
export async function openFolders(folders: { path: string; files: Loose[] }[]): Promise<Opened> {
  const { set, left } = await readFolders(folders);
  const o = few({ sets: [set] });
  return { ...o, ...(left.length && { left }) };
}

const asSet = (list: Spectrum[], title = "Chromatograms"): Collection => ({ sets: [{ kind: "part", title, about: "", offers: list.map((s) => ({ name: s.name, detail: s.yUnit, points: s.x.length, read: () => s })) }] });

function few(c: Collection): Opened {
  const offers = c.sets[0].offers;
  if (c.sets.length > 1 || c.sets[0].ask) return { collection: c };
  if (offers.length > FEW) {
    // the spectra of one 3D scan belong together, and nobody wants to tick them one by one
    const all = withScans(offers.map((o) => o.read()));
    return all.every((s) => s.scan !== undefined && s.scan === all[0].scan) ? { traces: all } : { collection: c };
  }
  const some = offers.some((o) => o.first);
  return { traces: withScans(offers.map((o) => (some && !o.first ? { ...o.read(), hidden: true } : o.read()))) };
}

/** The spectra in a text. Where several tables hold very many, the user picks some. */
function fromText(text: string, name: string): Spectrum[] | Collection {
  const tables = readTables(text, name);
  const all = tables.flat();
  const results = areResults(all) ? byNames(text, name) : null;
  if (results) return results;
  if (tables.length < 2 || all.length <= FEW) return all;
  return { sets: [{ kind: "part", title: `${tables.length} tables in this file`, about: "", offers: tables.flatMap((list, i) => list.map((s) => ({ name: s.name, detail: `table ${i + 1}`, points: s.x.length, read: () => s }))) }] };
}

/** A text with a name in each row, which is no table of numbers to the reader for those. It is read like the same cells in a sheet. */
function byNames(text: string, name: string): Spectrum[] | Collection | null {
  const lines = text.split(/\r\n|\n|\r/).filter((l) => !isBlank(l)).length;
  if (lines > MOST_NAMED) return null;
  const title = baseName(name);
  const named = namedInText(text, title);
  const sets = offersIn([gridOf(text, title)], name);
  // the names can stand behind the readings as well, and most of the text has to belong to them
  const points = sets.some((s) => !s.bars && s.offers.some((o) => (named || o.points + 3 >= lines) && o.read().called));
  return points ? { sets } : named && tracesFrom(named, name);
}
const MOST_NAMED = 400;

/** A text with the positions across its top and a sample in each row. It is read like the same cells in a sheet. */
function onItsSide(text: string, name: string): Collection | null {
  const sets = offersIn(lyingInText(text, baseName(name)), name);
  return sets.length ? { sets } : null;
}

/** Cells copied from a spreadsheet, or any other text with columns of numbers. */
export function readPasted(text: string): Opened {
  const rows = linesOf(text.replace(/[\r\n]+$/, "")).map((l) => l.split("\t"));
  const columns = Array.from({ length: widest(rows) }, (_, c) => rows.map((r) => unquoted(r[c]?.trim() ?? "") || undefined));
  // Excel and other programs copy numbers as this computer writes them
  const usual = new Intl.NumberFormat().format(1.5).includes(",") ? "," : ".";
  const sets = columns.length > 1 ? offersIn([{ title: "Pasted", columns, usual }], "Pasted") : [];
  if (sets.length) return few({ sets });
  try {
    const cells = readImpedanceText(text, "Pasted");
    return cells ? few(asSet(cells, "Impedance spectra")) : opened(onItsSide(text, "Pasted") ?? plainThermal(text, "Pasted") ?? fromText(text, "Pasted"));
  } catch (e) {
    const named = byNames(text, "Pasted");
    if (named) return opened(named);
    throw e;
  }
}

/** What was measured isn't known from the numbers alone, so the user is told what they were taken for. */
function fromShimadzuFile({ x, y }: { x: Float64Array; y: Float64Array }, name: string): Spectrum {
  const by = bySize([{ y }]);
  return { ...tidy(x, y), name: baseName(name), source: name, kind: by?.kind ?? "other", xUnit: "nm", yUnit: by?.kind === "transmittance" ? "%" : "", warnings: [by?.note ?? "The file doesn\u2019t say what was measured. If it is emission or excitation, choose that in the list."] };
}

/** Read every trace in a file from an instrument, or in text. */
export async function readFile(bytes: Uint8Array, name: string, engine?: () => Promise<Engine>): Promise<Spectrum[]> {
  const found = await readParts(bytes, name, engine);
  return Array.isArray(found) ? found : found.sets.flatMap((s) => s.offers.map((o) => o.read()));
}

async function readParts(bytes: Uint8Array, name: string, engine?: () => Promise<Engine>): Promise<Spectrum[] | Collection> {
  if (bytes.length === 0) throw new ReadError("This file is empty.");
  if (canReadJascoFlat(bytes)) return readJascoFlat(bytes, name);
  if (canReadMattson(bytes)) return readMattson(bytes, name);

  let textProblem: unknown;
  if (looksLikeText(bytes) && !RUNS.test(name)) {
    const text = decode(bytes);
    const pairs = plainPairs(text);
    if (pairs) return [fromText(pairs.table, name)].flat().map((s) => ("sets" in s ? s : { ...s, ...(pairs.name && { name: pairs.name }), at: undefined })) as Spectrum[];
    if (!STRUCTURED.test(text.slice(0, 400))) {
      try {
        return onItsSide(text, name) ?? plainThermal(text, name) ?? fromText(text, name);
      } catch (e) {
        textProblem = e;
        const named = byNames(text, name);
        if (named) return named;
      }
    }
  }
  try {
    return await readWithOpenReadout(bytes, name, engine);
  } catch (e) {
    const kept = isCompound(bytes) ? pairsIn(openCompound(bytes)) : null;
    if (kept) return [fromShimadzuFile(kept, name)];
    if (e instanceof ReadError) throw e;
    const known = cannotRead(bytes, (e as Error).message ?? "") ?? noSpectrum((e as Error).message ?? "", name);
    if (known) throw new ReadError(known);
    throw textProblem instanceof ReadError ? new ReadError(`${textProblem.message} Export the curve itself, as columns of numbers.`) : refusal(textProblem ?? e, name);
  }
}
