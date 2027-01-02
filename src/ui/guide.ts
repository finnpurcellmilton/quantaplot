/* Which page of the guide on GitHub fits what is plotted. */

const GUIDE = "https://github.com/finnpurcellmilton/quantaplot/blob/main/docs/";

const PAGES: Record<string, string> = {
  photon: "spectra.md", infrared: "spectra.md", raman: "spectra.md", ns: "lifetimes.md", keV: "microscopy.md", xrd: "diffraction.md", min: "chromatography.md",
  V: "electrochemistry.md", h: "electrochemistry.md#batteries", ohm: "impedance.md", heat: "thermal.md", mins: "thermal.md", size: "scattering.md", lag: "scattering.md", mV: "scattering.md", "p/p0": "adsorption.md", kPa: "adsorption.md",
  BE: "xps.md", name: "figures.md#bar-charts", image: "microscopy.md", other: "figures.md", nmr: "nmr.md", "2d": "nmr.md#two-dimensional-spectra", dosy: "nmr.md#diffusion-dosy", chemistry: "equations.md",
};

/** The address for a group of traces, such as "photon" or "nmr 1H", for the page of equations ("chemistry"), or for nothing at all. */
export const guideFor = (group: string): string => GUIDE + (PAGES[group.split(" ")[0]] ?? "README.md");
