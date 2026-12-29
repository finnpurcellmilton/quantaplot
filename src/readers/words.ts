/*
 * Titles in other languages. The readers look for English words in them, so those are put in their place first. Only the
 * words that spectrometers and spreadsheets write over spectra are here. Most other columns are known by their unit.
 */

const WORDS: [words: RegExp, english: string][] = [
  // German, French, Spanish, Portuguese, Italian, Dutch, Polish, Turkish, Russian, Chinese or Japanese, Korean
  [/wellenla(?:e)?nge|longueurs? d['\u2019 ]?ondes?|longitud de onda|comprimento de onda|lunghezza d['\u2019 ]?onda|golflengte|d[l\u0142]ugosc fali|dalga ?boyu|\u0434\u043b\u0438\u043d\u0430 \u0432\u043e\u043b\u043d\u044b|\u6ce2[\u957f\u9577]|\ud30c\uc7a5/gi, "wavelength"],
  [/wellenzahl(?:en)?|nombres? d['\u2019 ]?ondes?|numero d(?:e |['\u2019 ]?)onda|golfgetal|liczba falowa|dalga say[i\u0131]s[i\u0131]|\u0432\u043e\u043b\u043d\u043e\u0432\u043e\u0435 \u0447\u0438\u0441\u043b\u043e|\u6ce2[\u6570\u6578]|\ud30c\uc218/gi, "wavenumber"],
  // "Extinktionskoeffizient" is none
  [/absor[bv]anc(?:ia|ja)|absorbanz|extinktion(?!s)|extinctie(?!c)|optische dichte|densite optique|densidade? op?tica|densita ottica|gestosc optyczna|assorb(?:anza|imento)|\u043f\u043e\u0433\u043b\u043e\u0449\u0435\u043d\u0438\u0435|\u043e\u043f\u0442\u0438\u0447\u0435\u0441\u043a\u0430\u044f \u043f\u043b\u043e\u0442\u043d\u043e\u0441\u0442\u044c|\u5438\u5149\u5ea6|\u5438[\u6536\u53ce]|\ud761\uad11\ub3c4/gi, "absorbance"],
  [/emis(?:ion|sao|sie|ja|yon)|(?:\u0444\u043b\u0443\u043e\u0440|\u043b\u044e\u043c\u0438\u043d)\u0435\u0441\u0446\u0435\u043d\u0446\u0438[\u044f\u0438]|[\u8367\u87a2\u86cd]\u5149|[\u53d1\u767c]\u5c04|\u767a\u5149|\ud615\uad11/gi, "emission"],
  [/anregung|eccitazione|excita(?:cion|cao|tie)|wzbudzeni[ea]|\u0432\u043e\u0437\u0431\u0443\u0436\u0434\u0435\u043d\u0438[\u0435\u044f]|\u6fc0[\u53d1\u767c]|\u52b1\u8d77/gi, "excitation"],
  [/trasmittanza|durchlassigkeit|\u043f\u0440\u043e\u043f\u0443\u0441\u043a\u0430\u043d\u0438[\u0435\u044f]|\u900f[\u8fc7\u904e]\u7387|\ud22c\uacfc\uc728/gi, "transmittance"],
  [/reflexion(?:sgrad)?|riflettanza|\u043e\u0442\u0440\u0430\u0436\u0435\u043d\u0438[\u0435\u044f]|\u53cd\u5c04\u7387|\ubc18\uc0ac\uc728/gi, "reflectance"],
  [/intensit(?:at|e|a|eit)|intensidade?|intensywnosc|\u0438\u043d\u0442\u0435\u043d\u0441\u0438\u0432\u043d\u043e\u0441\u0442\u044c|\u5f3a\u5ea6|\u5f37\u5ea6|\uc138\uae30/gi, "intensity"],
];
const ANY = new RegExp(WORDS.map(([words]) => words.source).join("|"), "i");

/** Letters without their accents. That of an angstrom is part of a unit. */
const unaccented = (s: string): string => s.normalize("NFC").replace(/[\u00c0-\u017f]/g, (c) => (/[\u00c5\u00e5]/.test(c) ? c : c.normalize("NFD")[0]));

/** A title as the readers look at it: in English words, and with one blank for the underscores of a program or for several blanks. */
export function plainTitle(title: string): string {
  const bare = unaccented(title.replace(/[_\s]+/g, " "));
  if (!ANY.test(bare)) return bare;
  const all = WORDS.reduce((t, [words, english]) => t.replace(words, ` ${english} `), bare);
  // the "d'" and "de" between two of them say nothing
  return all.replace(/\b(d['\u2019]\s*|d[aeio]\s+)/gi, " ").replace(/\s+/g, " ").trim();
}
