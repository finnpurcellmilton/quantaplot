# Changelog

## 0.5.0 (22 December 2026)

Infrared spectra.

- Infrared spectra have a plot of their own, from high to low wavenumber, and never share an axis with UV-visible ones.
- Absorbance and % transmittance converted into each other, so that files saved either way can be compared.
- A baseline can be taken off, and traces moved apart. Saved values stay as they were before moving.
- Bands found and measured in absorbance, with their strengths, the working, and a list for a report. Bands that are cut off or may come from the air are marked.
- Band positions written upright on the figure, spread out where they crowd together.
- Opens Mattson FTIR `.abs` files, reads the scans and resolution from Thermo, Bruker and JASCO infrared files, and recognises infrared text files without titles.
- Caption and methods text for infrared.
- Fixed: in very noisy data a width could come out wrong or even negative.
- Fixed: the last number on the horizontal axis could be cut off at the edge.

## 0.4.0 (22 December 2026)

Chemical structures, and text for Word.

- Structures on the figure from SMILES, a molfile, a list of common dyes and ligands, or drawn by hand. They are placed where they cover no data, and can be dragged, resized and named.
- A caption, results and methods text written from the files and the settings, with gaps where the files don't say.
- The figure and all its text copied for Word, or saved as a Word file, with a caption that Word numbers.
- Instrument, scan speed, bandwidth and other settings read from Cary and JASCO files.

## 0.3.0 (22 December 2026)

Lifetimes and g-factors, each with its working shown.

- Decays fitted with one, two or three exponentials, with or without an instrument response, by maximum likelihood for photon counts.
- Both average lifetimes, radiative and non-radiative rates, error bars, and residuals under the figure.
- Several decays fitted at once, in a table to copy.
- g-factors at every wavelength from CD and absorbance, leaving out readings with too little light.
- Time axes in ns, μs or ms, and text files with times in any of these, ps or s.
- Reads the prompt stored beside a HORIBA decay, and fits saved with their report.

## 0.2.0 (22 December 2026)

Measurements, each with its working shown.

- Peak position, height and width in nm and eV, with shoulders, and labels on the figure.
- Stokes shift between an absorption and an emission band.
- Band gap from a Tauc plot, direct or indirect, fitted by dragging across the edge.
- Relative quantum yield from single solutions or dilution series, with five reference dyes.
- Warnings when something makes an answer doubtful.
- Impossible absorbance readings, such as where the solvent absorbs everything, are left out of measurements.

## 0.1.0 (22 December 2026)

First version.

- Opens Cary, JASCO, PerkinElmer and other instrument files, JCAMP-DX, text and CSV.
- Overlays traces, normalises them, and switches between nm, eV and cm⁻¹.
- Saves figures at printed size as PNG or SVG, and the plotted numbers as CSV.
- Warns about JASCO files whose g-values were divided by the detector voltage.
