import type { Spectrum } from "../core/types";

/*
 * Fluorescence spectra from DataMax, the program of SPEX and Jobin Yvon (now HORIBA) spectrometers. They are ordinary
 * `.SPC` files without any units, but the settings of the scan stand as text behind the readings. Every signal has a
 * file of its own, whose name ends in a letter: A for the first one, B for the second.
 */

const text = (bytes: Uint8Array): string => new TextDecoder("latin1").decode(bytes);

/** What the settings say about the spectrum in a `.SPC` file. `null` if DataMax didn't write it. */
export function fromDatamax(bytes: Uint8Array, source: string): Partial<Spectrum> | null {
  const all = text(bytes.subarray(Math.max(0, bytes.length - 20_000)));
  const at = all.indexOf("[Scan Param]");
  if (at < 0) return null;
  const said = new Map(
    all
      .slice(at)
      .split(/\r?\n/)
      .map((l) => l.split("=", 2) as [string, string])
      .filter((l) => l.length === 2)
      .reverse(),
  );
  const num = (key: string) => Number(said.get(key) || NaN);
  const [start, end, parked] = [num("Start"), num("End"), num("Position1")];
  if (!(end > start)) return null;
  // the type of the scan is often that of the last one, but light is always excited at a shorter wavelength than it is given off
  const kind = parked > 0 && parked < start ? "emission" : parked > end ? "excitation" : said.get("Type") === "0" ? "emission" : said.get("Type") === "1" ? "excitation" : undefined;
  if (!kind) return null;
  const base = source.replace(/\.[^.]+$/, "");
  const which = "ABCDEFGH".indexOf(base.slice(-1).toUpperCase());
  const signal = which >= 0 && which < num("Signals") ? said.get(`Signal${which}`) : undefined;
  const slits = [...new Set([1, 2, 3, 4].map((i) => num(`slit${i}`)))];
  const time = num("Integration Time");
  return {
    kind,
    xUnit: "nm",
    xUnitGuessed: undefined,
    ...(signal && { yUnit: signal === "S" || signal === "R" ? (said.get(`SignalUnits${which}`)?.replace(/[()]/g, "") ?? "") : signal, name: `${base} (${signal})` }),
    ...(parked > 0 && { fixed: parked }),
    recorded: {
      instrument: "HORIBA Jobin Yvon [model]",
      // 33 stands for the bandpass in nm
      ...(said.get("slit_units") === "33" && slits.length === 1 && slits[0] > 0 && { slits: `${slits[0]} nm` }),
      ...(num("Increment") > 0 && { interval: `${num("Increment")} nm` }),
      ...(time > 0 && said.get("time_units") === "6" && { averaging: `${time} s` }),
    },
  };
}
