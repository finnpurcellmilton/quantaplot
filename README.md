# Quantaplot

Plot absorption, emission, infrared (FTIR), CD and decay data straight from the instrument's own files, Origin projects or Excel. Measure peaks, overlapping bands, band gaps, quantum yields, lifetimes and g-factors with the working shown, and save a figure at journal size, with several panels if you need them. Add a chemical structure to it, and take the figure, caption and methods text to Word together.

**[Open Quantaplot](https://finnpurcellmilton.github.io/quantaplot/)**. It runs in the browser on Windows, Mac or Linux. There is nothing to install, and your files stay on your computer.

![Quantaplot showing the absorption and emission of a simulated quantum dot, with the peak position, its width and the working below](docs/screenshot.png)

## What it does

- **Opens native files.** Drop in files from different instruments together, with no exporting first.
- **Opens Origin projects and Excel workbooks.** You see the graphs and sheets inside, with a preview, and tick the traces you want. Origin itself isn't needed. You can also copy cells in a spreadsheet and paste them onto the page.
- **Overlays and normalises.** Scale to the highest point, the area, or one wavelength. Traces in different units are normalised for you, because their raw heights can't be compared.
- **Switches between nm, eV and cm⁻¹.** Emission is rescaled when the axis becomes energy, so that band areas and peak positions are right ([Mooney and Kambhampati, 2013](https://doi.org/10.1021/jz401508t)). Absorbance is left alone.
- **Plots infrared the usual way.** Wavenumbers run from high to low, in absorbance or in % transmittance, whichever way each file was saved. It can take off the baseline, and move traces apart so that a series of samples can be compared.
- **Prepares the data.** Subtract a blank, set the baseline to zero, correct for a dilution, average repeats, smooth, or cut the range. The recorded readings are kept, so any step can be changed or undone, and each one goes into the methods text. Smoothing is by [Savitzky and Golay's method (1964)](https://doi.org/10.1021/ac60214a047).
- **Puts several plots in one figure.** Finish a plot, press "+ Add a panel" and make the next one beside it. Each panel keeps its own traces, axes, measurements and structures. The frames line up, the panels are lettered, and the caption and methods cover them all.
- **Saves at the printed size.** Choose a column width and the text comes out at the point size you set. PNG files carry their resolution, so Word places them at the right size. SVG and CSV are there too.
- **Saves your work.** One file holds the figure with its traces, settings, measurements, structures and text. Open it later and go on where you stopped, or give it to somebody else.
- **Puts chemical structures on the figure.** Open a ChemDraw or `.mol` file, paste SMILES, draw the molecule, or start from a common dye or ligand. It goes where it covers no data, and you can drag it somewhere else. Bonds and letters keep the ACS proportions that ChemDraw uses.
- **Writes the caption and methods for Word.** One button copies the figure, a numbered caption, your results, the methods and their references. Another saves them as a Word file. The text repeats what your files and settings say, such as the instrument and its scan speed. What they don't say, such as the solvent, is left as a yellow gap for you to fill in.

![A figure of four panels made from simulated data: spectra with a chemical structure, a fitted decay, infrared spectra and a CD spectrum fitted with four bands](docs/panels.png)

![Choosing traces from a made-up Origin project: its graphs and sheets on the left, the traces of one graph with a preview on the right](docs/origin.png)

![A page in Word with a figure that has a chemical structure on it, a numbered caption, the results, the methods and a reference](docs/word.png)

## What it measures

Every answer comes with its working, written out line by line with your numbers, so you can check it with a calculator or copy it into a lab book.

- **Peaks.** Position, height and full width at half maximum, in nm and in eV. Shoulders are found too, and marked as less certain. Tick a band to write its position on the figure.
- **Overlapping bands.** Gaussian, Lorentzian or pseudo-Voigt bands, up to eight, fitted to absorption, emission, CD (with bands of either sign), Raman or infrared spectra. Fits with fewer and more bands are shown side by side, each with its R² and a word on whether its residuals look like noise. You get positions, widths and areas with error bars, and the bands, their sum and the residuals go on the figure. Several samples can be fitted the same way at once.
- **Infrared bands.** Position, width, height and strength (s, m or w), measured in absorbance even when the plot shows transmittance. You get the list as papers print it, such as 2922 (s), 1708 (s), 1464 (w) cm⁻¹, and the positions are written on the figure without overlapping. Bands that are cut off because the sample was too thick are marked, and so are those that may come from water vapour or CO₂ in the air, or from the diamond of an ATR accessory.
- **Stokes shift.** The gap between an absorption band and an emission band, worked out in energy.
- **Band gap.** A Tauc plot for direct or indirect transitions, from absorbance, transmittance or reflectance (Kubelka–Munk). Drag across the straight part to fit it. The line can go to zero or to the baseline below the edge ([Makuła, Pacia and Macyk, 2018](https://doi.org/10.1021/acs.jpclett.8b02892)). You also see how far the answer moves if the range does.
- **Relative quantum yield.** From one solution or a series of dilutions, against one of five reference dyes or your own. The equation and the reference values are from the [IUPAC technical report by Brouwer (2011)](https://doi.org/10.1351/PAC-REP-10-09-31).
- **Lifetimes.** One, two or three exponentials, fitted to photon counts by maximum likelihood ([Laurence and Chromy, 2010](https://doi.org/10.1038/nmeth0510-338)), with the instrument response if you recorded it. All three fits are shown side by side, and the program suggests the fewest lifetimes that describe the data. You get both average lifetimes, told apart, and the radiative and non-radiative rates if you type in a quantum yield. The fit and its residuals go on the figure. A whole series of decays can be fitted at once.
- **g-factors.** From a CD trace in mdeg and an absorbance trace, at every wavelength. Solvent scans and a baseline offset can be taken off first. Readings where the absorbance is too low, or the detector voltage is 700 V or more, are left out ([JASCO's advice](https://jascoinc.com/learning-center/best-practices/circular-dichroism-tips-tricks/)).

![A simulated CD spectrum fitted with four overlapping bands, with the residuals underneath and the fits with one to five bands listed below](docs/bands.png)

![Simulated infrared spectra of a fatty acid, free and bound to quantum dots, with the bands named on the figure and listed in a table below](docs/infrared.png)

![A simulated decay fitted with two lifetimes, with the residuals underneath and the choice of one, two or three below](docs/lifetime.png)

It also points out common problems: absorbance above 0.1, emission cut off at the end of the scan, scattered excitation light, a saturated detector, too few readings across a band, a Tauc plot used on quantum dots, more lifetimes than the data support, or an instrument response from another measurement.

### How the measurements were checked

| What | Against | Result |
| --- | --- | --- |
| Emission peak position | A separate skewed-Gaussian fit in SciPy, 48 clean real spectra | Half agree within 0.1 nm, 95% within 1.1 nm. In one the trace drops suddenly beside its top, and the two differ by 4.9 nm |
| Absorption peak position | 150 simulated spectra with 374 known peaks, many of them close together, and noise of 0.001 | Half are within 0.1 nm of the truth, 95% within 0.4 nm, and the worst is out by 2.2 nm |
| Emission width (FWHM) | The same fits | All within 1% |
| Both, on 38 noisy real spectra | The same fits | Half agree within 0.5 nm and 1%. The worst are out by 6 nm and 24% |
| Infrared bands | 240 simulated spectra with 2,621 known bands and noise. In a third of them, readings are filled in as FTIR software does | All found, and none that weren't there. Half are within 0.1 cm⁻¹ of the truth, and 95% within 0.7 cm⁻¹. Widths and heights are typically 2% out, and 95% are within 15% |
| Infrared bands, real spectra | SciPy's peak finder, on 8 ATR spectra from a PerkinElmer Spectrum Two | 97 of its 124 bands are found within 3 cm⁻¹, and half of those within 0.3 cm⁻¹. Ten more are broad and differ by up to 7 cm⁻¹. The other 17 are mostly water vapour, or noise near 400 cm⁻¹ |
| Overlapping bands | 480 simulated spectra of one to four known bands, with noise of 1%. The fit was told the shape, the kind of baseline and the number of bands | All found. Half of the positions are within 0.3 meV of the truth, and 95% within 2 meV. Half of the areas are within 0.9%, and 95% within 7% |
| Their error bars | The same spectra | 59 to 75% of the values are within one error bar of the truth (68% expected), and 89 to 96% within two (95% expected). They are a little too short when the noise of neighbouring readings is alike |
| Overlapping bands, real spectra | SciPy, starting from 12 random guesses, on 90 absorption, emission and CD spectra | In 84, SciPy finds no better fit. In five it lowers the sum of squares by 3 to 11%, and in one by almost three times. The error bars are typically the same |
| Smoothing | SciPy's Savitzky–Golay filter | The same, to 13 figures |
| Relative quantum yield | 84 yields worked out earlier in spreadsheets | 72 match when the spreadsheets' formula is used. In the other 12, a number couldn't be traced to its file |
| Lifetimes, tail fits | 12 fits by HORIBA's DAS6 software of real decays, over the same range | 17 of 18 lifetimes agree within 1.3%. The other differs by 10%, where this program's fit is slightly closer to the data |
| Lifetimes, two or three with an instrument response or from the tail | 7 full DAS6 reports | In 5, all 14 lifetimes agree within their error bars. The settings of the other 2 couldn't be matched |
| Lifetimes and their error bars | 240 simulated decays with known lifetimes and an instrument response | Averages are within 0.5% of the truth, and the error bars match the real scatter |
| Formulas and molar masses of structures | PubChem, for the 13 molecules in the list | All agree |
| The page for Word | Pasted into, and opened in, Word for Windows | The figure keeps its size and Word numbers the caption. Other word processors haven't been tried |
| The sums in the working | Done again by a script, on 420 real spectra, 117 CD files, 11 decays, 332 infrared spectra and 301 spectra with fitted bands | All 22,144 agree to the last figure shown |

Those spreadsheets used absorbance itself where the exact equation has 1 − 10^−A. Quantaplot uses the exact form, and shows what the shortcut would give when the two differ. Band gaps from Tauc plots have been checked on simulated edges and by eye on real ones, not against published values. The g-factor sums are checked too, but not yet against values worked out by other software.

### Two average lifetimes

A decay with several lifetimes has two averages, and they can differ by a factor of two. The **amplitude average** (ΣBτ/ΣB) goes with quantum yields and rate constants ([Li and others, 2020](https://doi.org/10.3389/fphy.2020.576862)). The **intensity average** (ΣBτ²/ΣBτ) is the mean time at which a photon arrives. Some instrument software, DAS6 included, prints Bτ/ΣBτ under the name "relative amplitude". Averaging with those numbers gives the intensity average.

Without an instrument response, only the tail can be fitted. The lifetimes come out right, but the amplitude average is too long, by 5 to 19% in the simulations.

## Files it opens

| Files | Read by | Checked how |
| --- | --- | --- |
| Varian and Agilent Cary `.dsw`, `.bsw` | OpenReadout | 165 `.dsw` files match the CSV the instrument software exported |
| JASCO CD `.jws` (flat files, such as from a J-810) | Quantaplot | 119 files match the instrument software's text export |
| Mattson FTIR `.abs` | Quantaplot | 119 files match the tables the instrument software exported, to the 2 decimals it prints |
| PerkinElmer `.sp`, including LS 55 fluorescence | OpenReadout | 19 files open; values not compared with an export. Infrared `.sp` files were only tried with made-up ones |
| HORIBA (IBH) decay text files, with the prompt if it is in the file | Quantaplot | Opened on 18 real files |
| Origin projects `.opj`, `.opju` | Quantaplot | 167 real projects, from Origin 7.5 to 2019, with 40,119 traces. 3,824 of these could be paired with the instrument's own file: 3,810 agree at every point, to 0.04% of the range, and in 14 the project itself holds other numbers. A project saved in both formats gives the same 253 traces |
| Excel `.xlsx`, `.xlsm` | Quantaplot | 170 real `.xlsx` workbooks. The 862,387 cells agree with openpyxl. `.xlsm` is the same format, but no real one was tried |
| Excel 97 to 2003 `.xls` | Quantaplot | 73 real workbooks. The 1,940,680 cells agree with xlrd |
| CSV and text with columns of numbers, or cells pasted from a spreadsheet | Quantaplot | Automated tests |
| ChemDraw `.cdx`, `.cdxml` | Quantaplot | 104 real files with 160 molecules. The 133 without typed labels have the same atoms and bonds as in RDKit. The other 27 are drawn with their labels as they stand |
| Molecules as `.mol`, `.sdf` (the first one) or SMILES | OpenChemLib | Automated tests |
| JCAMP-DX, Shimadzu, Bruker OPUS, Thermo OMNIC, Renishaw, GRAMS `.spc`, other JASCO `.jws` | OpenReadout | By OpenReadout; not tested here on real files beyond JCAMP-DX. For infrared, `.spa` and OPUS files were only tried with made-up ones |

"Match" means the same number of points, with every value within 1 part in 100,000 of the tallest.

Edinburgh Instruments `.fs` files and Excel `.xlsb` workbooks don't open yet. Export the first as CSV or text, and save the second as `.xlsx`.

If a file doesn't open or looks wrong, please [open an issue](https://github.com/finnpurcellmilton/quantaplot/issues). A sample file helps, as long as you are free to share it publicly.

## A warning about JASCO g-values

In some JASCO files where the software worked out the g-value, it divided CD by the detector (HT) voltage instead of by absorbance. The result is hundreds of times too small. Quantaplot checks for this and tells you. The g-factor tool works it out again from the absorbance.

## Good to know

- PerkinElmer fluorescence files don't say plainly whether a scan is emission or excitation. They open as emission; change it in the list if that's wrong, because only emission is rescaled in energy.
- From an Origin project you get the numbers, the names and which traces belong together. Colours, fonts, fitted curves drawn as functions, and matrices stay behind. Projects from versions after 2019 haven't been tried.
- In a workbook, X is the column that Excel's own chart uses, or else the first column of a table. Put a heading over each column and it becomes the name of the trace.
- Work saved with version 0.6.0 opens as before. If 0.6.0 opens a figure with several panels, it shows only the one that was on screen.
- A saved work file (`.quantaplot`) is text and holds your data, so share it as you would share the data. Nothing is saved on its own: the page warns you if you close it with unsaved work.
- Bonds drawn to the middle of a ring in ChemDraw, as in ferrocene, are left out, and a message says so.
- Some text files don't name their units. The unit is then a guess, and a menu appears beside the trace so you can correct it.
- Infrared text files often have no titles. The range and the values then decide whether they are in absorbance or % transmittance; correct it in the list if that's wrong.
- Infrared strengths compare each band with the strongest one in the same spectrum, above two thirds (s) and below one third (w). Papers differ on where these limits are.
- ATR makes bands at low wavenumber stronger than they are in transmission. Quantaplot doesn't correct for this.
- More bands always fit better, so a good fit doesn't prove that the bands are real. Take the fewest that leave no waves in the residuals and that you can explain. The error bars don't cover the choice of shape, baseline or number of bands.
- With many broad bands, very different fits can be almost equally good, and Quantaplot may not find the very best one. Type the positions you expect to start from those.
- Bands are fitted against energy, except in infrared and Raman spectra, where they are fitted against wavenumber.
- What you do under "Prepare the data" holds for the trace in every panel. To show it both ways, copy the trace first.
- Smoothing makes narrow bands lower and wider. Fit and measure the readings as recorded where you can, and smooth only for the eye.
- The peak list and the Tauc range are suggestions. Look at the plot and choose for yourself.
- A quantum yield needs both emission spectra measured with the same excitation wavelength, slits and detector settings, and corrected for the detector's response. Quantaplot can't tell whether they were.
- For lifetimes, open the raw counts. Normalised decays can be fitted, but their error bars mean nothing.
- Name the instrument response file with "IRF" or "prompt" and it is recognised. Otherwise, set its kind in the list.
- Read the methods text before you use it. The settings in it are those stored in the file, and only you know whether the rest is true of your experiment.
- To describe a measurement, press "Add it to the methods text" under its working.
- For a label such as CO2H in a structure, use the "?…" tool. Structures with typed labels or R groups have no formula, because the atoms aren't known.
- Write `CuInS_{2}` for a subscript and `cm^{-1}` for a superscript.

## What's next

What comes next depends on what people need, so please [ask](https://github.com/finnpurcellmilton/quantaplot/issues).

## For developers

```bash
npm install
npm run dev      # work on it
npm test         # unit tests
npm run build    # make the page in dist/
npm run smoke    # drive the built page in Chrome
```

`src/core` has the science and the drawing, with no browser code. `src/readers` turns files into spectra. `src/ui` is the page.

To compare the readers with exports from your own instrument, put pairs such as `a.jws` and `a.txt` in a folder and run `npm test` with `QUANTAPLOT_PAIRS` set to its path.

## Credits

Quantaplot is made by [Finn Purcell-Milton](https://orcid.org/0000-0002-3591-9477). Most of the code was written with Claude Code, Anthropic's coding agent. Most instrument formats are read by [OpenReadout](https://github.com/openreadout/openreadout), and Spectragryph was the inspiration. Molecules are read and edited with [OpenChemLib](https://github.com/cheminfo/openchemlib-js), and the ones in the list come from [PubChem](https://pubchem.ncbi.nlm.nih.gov). The Origin, Excel and ChemDraw readers were written for Quantaplot, from real files, [Microsoft's](https://learn.microsoft.com/openspecs/office_file_formats/ms-xls/) and [CambridgeSoft's](https://iupac.github.io/IUPAC-FAIRSpec/cdx_sdk/) descriptions of their formats, and I. Radulov's finding of [how Origin packs its numbers](https://github.com/iliya-radulov/origin_data_rescue).

MIT licence. OpenReadout is included under its own [MIT licence](public/vendor/openreadout/README.md), and OpenChemLib under its [BSD licence](public/vendor/openchemlib/LICENSE).
