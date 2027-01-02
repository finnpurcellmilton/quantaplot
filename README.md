# Quantaplot

**Plot and measure the data of a chemistry lab in your browser.** Drop in files as the instruments saved them, measure with the working shown, and take the figure, its caption and the methods text to Word.

**[Open Quantaplot](https://finnpurcellmilton.github.io/quantaplot/)** · [Your first day](docs/first-day.md) · [How do I …?](docs/how-do-i.md) · [By what you work on](docs/areas.md) · [Guide](docs/README.md) · [Changes](CHANGELOG.md) · [Report a problem](https://github.com/finnpurcellmilton/quantaplot/issues/new/choose)

It is free and open source, there is nothing to install, and [your files stay on your computer](#your-data). It needs Chrome 111, Edge 111, Firefox 127, Safari 18.4 or a newer version. If you have no file at hand, the start page has simulated ones of nineteen kinds to try.

![Quantaplot showing simulated absorption spectra of an indicator at seven values of pH, with the peaks of one of them in a table beside the figure and the working under it](docs/screenshot.png)

## What it can do

| Data | Opens | Measures |
| --- | --- | --- |
| [Absorption, emission, CD, Raman, infrared](docs/spectra.md) | Cary, JASCO, PerkinElmer, Shimadzu, HORIBA, Bruker, Thermo, Renishaw and others | Peaks, overlapping bands, quantum yields, band gaps, energy transfer, g-factors, sizes of quantum dots |
| [Series of samples](docs/spectra.md#measuring) | Any of these, or a table | Calibration lines, quenching, rates, binding, pKa, activation energies |
| [Lifetimes](docs/lifetimes.md) | HORIBA, Edinburgh Instruments\*, text | One to three lifetimes or a smooth spread, with the instrument response |
| [NMR](docs/nmr.md) | Bruker, Varian, JEOL, JCAMP-DX | Phase and baseline, shifts, couplings, integrals, COSY, HSQC, HMBC, DOSY |
| [HPLC and GC](docs/chromatography.md) | Agilent, Shimadzu, Chromeleon, Empower, AIA | Areas, resolution, plate numbers, calibration |
| [Voltammograms, catalysts, solar cells](docs/electrochemistry.md) | BioLogic, Gamry, Autolab, text | Half-wave potentials, diffusion coefficients, HOMO and LUMO, overpotentials, Tafel slopes, efficiencies |
| [Batteries](docs/electrochemistry.md#batteries) | Neware, Arbin, Maccor, Landt and others, BioLogic | Capacities, coulombic efficiencies, capacity retention |
| [Impedance](docs/impedance.md) | BioLogic, Gamry, ZPlot, CH Instruments, text | Nyquist and Bode plots, the Kramers–Kronig check, fits with circuits |
| [DSC and TGA](docs/thermal.md) | NETZSCH, TA Instruments, text exports of others | Glass transitions, melting, crystallinity, mass losses |
| [Light scattering](docs/scattering.md) | Zetasizer, Litesizer | Sizes, zeta potentials, isoelectric points |
| [Gas adsorption](docs/adsorption.md) | Micromeritics, Quantachrome, AIF, reports of others | Surface areas (BET), t-plots, pore sizes (BJH) |
| [XPS](docs/xps.md) | VAMAS, PHI, Thermo\*, and text of SPECS, Scienta and CasaXPS | Elements, charge correction, fitted peaks, atomic percentages |
| [Powder diffraction](docs/diffraction.md) | Bruker, PANalytical, Rigaku and others, CIF | Crystallite sizes, phases, fits of the whole pattern (Rietveld) |
| [Electron micrographs, EDX](docs/microscopy.md) | Gatan, FEI, TIFF, MRC | Particle sizes, lattice spacings, elements |
| [AFM images](docs/microscopy.md#afm-images) | Bruker, Asylum, JPK, Nanosurf, Nanonis, Gwyddion and others | Steps, roughness, heights of particles |
| [Tables](docs/figures.md#bar-charts) | Excel, CSV, Origin projects, cells you paste | Bar charts with error bars |

\* Not tried with a real file yet. [Every format, and how well it was tried](docs/files.md).

When a table doesn't say what its columns hold, you see what was guessed, and [can correct it](docs/files.md#how-a-file-was-read) for all files of that kind.

- **Figures at the size of the journal.** [Several panels](docs/figures.md), two axes, insets, notes, breaks, contour maps and 3D plots, saved as PNG, TIFF, SVG or PDF.
- **For your field.** Say what you work on, such as metal complexes, MOFs or quantum dots, and [the tools for it](docs/areas.md) stand with the others. The rest stays out of the way.
- **Many files at once.** Measure one sample and [do the same with all the others](docs/many.md). One table holds the results, and marks what failed or stands out.
- **A formula of your own.** [Type it](docs/formula.md), and it is fitted to a trace or a series, with error bars and without start values.
- **The working is shown.** Every answer is written out line by line with your numbers, so you can check it with a calculator. What was left out, and what makes an answer doubtful, stands beside it.
- **Text for your paper.** A numbered caption, the results, the methods and their references go to Word with one button. What the files don't say is left as a yellow gap, and what makes a number doubtful goes with it.
- **Chemistry.** Draw structures, and write [equations and schemes](docs/equations.md) that Word can edit.

![A figure of four panels made from simulated data: spectra with a chemical structure, a fitted decay, infrared spectra and a CD spectrum fitted with four bands](docs/panels.png)

## Can you trust the numbers?

Check for yourself. `npm run validate` measures data whose answers are known: certified fits of NIST, and 16 sets of simulated data. It runs on GitHub before any new version goes online. Here are [the results](validation/RESULTS.md).

The readers and the measurements were also compared with instrument software, other programs and real files. [These tables](docs/checks.md) say how far they agree, and where they don't. Even so, look at the plot and the working before you publish a number, and read the notes at the end of each page of the guide.

If a version gave wrong numbers, the [list of changes](CHANGELOG.md) says so under "Corrected".

## Without the internet

Is there no internet in the lab, or at the instrument? Open the page once where there is some, and press **Keep Quantaplot on this computer**. It then opens without, and reads the same files. [More about it](docs/figures.md#without-the-internet).

## Your data

Quantaplot has no server of its own. Your browser reads and measures your files, and they aren't sent anywhere. The page also tells the browser to load from and connect to no address but its own. So even a mistake in the program couldn't upload your data to another website.

GitHub hosts the page and sees that you visited it, as the host of any website does. Links to papers and to GitHub open those sites when you click them.

Work that you haven't saved stays in your browser for a while, so that you don't lose it. [What is kept there, and how to remove it](docs/figures.md#saved-and-unsaved-work).

## Citing it

"Cite this repository", at the right of this page, gives you the reference. Please name the version, which stands at the end of the methods text.

## For developers

```bash
npm install
npm run dev       # work on it
npm test          # unit tests
npm run validate  # measure data with known answers
npm run build     # make the page in dist/
npm run smoke     # drive the built page in Chrome
```

`src/core` has the science and the drawing, with no browser code. `src/readers` turns files into spectra and pictures. `src/ui` is the page.

To compare the readers with exports from your own instrument, put pairs such as `a.jws` and `a.txt` in a folder and run `npm test` with `QUANTAPLOT_PAIRS` set to its path. Sample files of formats that don't open yet are welcome, as long as you are free to share them publicly.

## Credits

Quantaplot is made by [Finn Purcell-Milton](https://orcid.org/0000-0002-3591-9477). Most of the code was written with Claude Code, Anthropic's coding agent. Files of Cary, PerkinElmer, Agilent, BioLogic, NETZSCH and some other makers are read by [OpenReadout](https://github.com/openreadout/openreadout), molecules by [OpenChemLib](https://github.com/cheminfo/openchemlib-js), and Spectragryph was the inspiration. [All sources](docs/credits.md)

MIT licence. OpenReadout is included under its own [MIT licence](public/vendor/openreadout/README.md), OpenChemLib under its [BSD licence](public/vendor/openchemlib/LICENSE), and the fonts Inter, Newsreader and Liberation Sans under the [SIL Open Font License](public/vendor/inter/LICENSE). [Notices for all that comes from others](public/vendor/NOTICES.md)
