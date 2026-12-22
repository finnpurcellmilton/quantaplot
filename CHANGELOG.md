# Changelog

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
