# How do I …?

[Guide](README.md) · [Open Quantaplot](https://finnpurcellmilton.github.io/quantaplot/)

Look for a word of your question on this page with Ctrl+F (⌘F on a Mac). Names in **bold** are what you read in Quantaplot. **Tools**, **Settings** and **Save** are above the column beside the figure. On a wide screen there is room for all three, so you see what is in them at once.

The page shows only the tools and settings that fit the traces on the figure. If you can't find one, look at the list on the left. Is the right trace ticked, and is it set to what was measured?

[Change the figure](#change-the-figure) · [Prepare the data](#prepare-the-data) · [Measure](#measure) · [Save and write](#save-and-write) · [Open files](#open-files)

## Change the figure

| How do I … | Where it is |
| --- | --- |
| bring spectra to the same height (normalise, normalize) | **Settings**, **Normalise** |
| bring the first absorption band of dots to 1, beside their emission | **Settings**, **Normalise**, then **To the first band of each**. It is there when an absorption spectrum is on the figure |
| use two y axes | **Settings**, **Use two vertical axes**. The button is there when the traces are in different units |
| put spectra above each other (stack them with an offset) | **Settings**, **Stack the traces**, then **Offset (%)** |
| move or hide the legend (the key) | **Settings**, **Legend** |
| change a name in the legend | Click the name in the list on the left, and type |
| change the order of the traces | **Look**, under the name in the list, and then the arrows ↑ ↓ |
| change the colours | **Settings**, **Colours**. For one trace, click the coloured dot before its name |
| draw dashed lines, thicker lines or points | **Look**, under the name in the list |
| zoom in, or set the range of an axis | Drag across the figure, or type it under **Settings**, **From** and **To** |
| change from nm to eV or cm⁻¹ | **Settings**, **Horizontal axis** |
| show infrared in absorbance or in transmittance | **Settings**, **Show infrared as** |
| use a log scale | **Settings**, **Logarithmic vertical axis** |
| add a scale in eV along the top | **Settings**, **Titles and details of the axes**, **Second scale on top** |
| change the title of an axis | **Settings**, **Titles and details of the axes** |
| leave out a part of the axis (axis break) | **Settings**, **Titles and details of the axes**, **Axis break, from** |
| write a subscript or a superscript | Type `CuInS_{2}` or `cm^{-1}` in any name or title |
| write a Greek letter | **Settings**, **Titles and details of the axes**. The letters there go to where you typed last |
| add an arrow, a text, a line or a shaded part | **Arrow**, **Text**, **Vertical line**, **Shaded part** and others, on the left |
| put a small plot inside a large one (inset) | **+ Add an inset**, above the figure |
| put several plots into one figure (a, b, c) | **+ Add a panel**, above the figure |
| put a chemical structure on the figure | **Add a structure**, on the left |
| fit the column of a journal | **Settings**, **Size** |
| make the letters larger | **Settings**, **Text (pt)** |
| give all my figures the same style | **Settings**, **Save this style for other figures** |
| take a step back | **Undo**, above the figure |
| use Quantaplot without the internet | **Keep Quantaplot on this computer**, on the page that you see before you open a file. [More](figures.md#without-the-internet) |

[More about figures](figures.md)

## Prepare the data

| How do I … | Where it is |
| --- | --- |
| subtract a blank (the solvent, a background) | **Tools**, **Prepare the data**, **Subtract a blank** |
| subtract a baseline | **Tools**, **Prepare the data**, **Subtract a baseline**. For infrared, **Settings**, **Subtract the baseline** |
| remove scattered light from an absorption spectrum | **Tools**, **Prepare the data**, **Subtract a baseline**, **Scattered light, a power of the wavelength** |
| smooth a noisy spectrum | **Tools**, **Prepare the data**, **Smoothing (Savitzky–Golay)** |
| cut the ends off a spectrum | **Tools**, **Prepare the data**, **Keep only** |
| correct for a dilution | **Tools**, **Prepare the data**, **Multiply by** |
| average repeats of a spectrum | Plot only these, then **Tools**, **Prepare the data**, and press "Average the … plotted traces" |
| correct emission for the detector | Open the file with the correction factors of your instrument too. Then **Tools**, **Prepare the data**: choose the emission next to **Trace**, and that file next to **Correct for the detector with** |
| correct for the inner filter effect | **Tools**, **Prepare the data**: choose the emission next to **Trace**, and its absorption spectrum next to **Correct the inner filter effect with** |
| correct the phase of an NMR spectrum | **Tools**, **Process the spectrum**, **Phase**. If several are plotted, choose one next to **Spectrum** first |
| reference an NMR spectrum to the solvent or TMS | **Tools**, **Process the spectrum**, **Referencing (0 ppm)** |
| correct for charging in XPS (C 1s at 284.8 eV) | **Tools**, **Prepare the data**, **Correct the charge with** |
| give potentials against another reference electrode (SHE, RHE, ferrocene) | **Tools**, **Prepare the data**: choose yours next to **Measured against**, and the other one next to **Give them against** |

[What each step does](spectra.md)

## Measure

| How do I … | Where it is |
| --- | --- |
| get the position, height and width (FWHM) of a peak | **Tools**, **Peaks** |
| separate bands that overlap (peak fitting, deconvolution) | **Tools**, **Fit bands**. For XPS, **Fit peaks** |
| see the tools for my field at once | Tick it under **What do you work on?**, in **More tools** or on the start page. [More about it](areas.md) |
| make a Tauc plot, get a band gap | **Tools**, **Band gap**. It can be under **More tools** |
| get the size of quantum dots from a spectrum | **Tools**, **More tools**, **Dot size** |
| measure a quantum yield | **Tools**, **Quantum yield**. [Step by step](first-day.md#5-measure-a-quantum-yield) |
| measure an absolute quantum yield, in an integrating sphere | **Tools**, **Quantum yield**, and **In an integrating sphere** next to **Measured** |
| get a Stokes shift | **Tools**, **Stokes shift** |
| make a calibration line (calibration curve, standard curve, Beer–Lambert) | **Tools**, **Series**, **A straight line**. [Step by step](five-weeks.md#7-read-an-amount-from-a-calibration-line) |
| get a molar absorption coefficient (molar absorptivity, extinction coefficient) | The same, with the **Path length (cm)** |
| find the concentration of an unknown sample | The same. Type `?` as the value of that sample. For a table, use **Values of unknown samples** |
| get the detection limit (LOD) and the quantification limit (LOQ) | The same. Both are in the answer, as **Detection limit** |
| get a rate constant or a half-life | **Tools**, **Series**, **Reaction rate**, if you changed the time. [Step by step](five-weeks.md#5-find-out-how-fast-they-fade) |
| make a Stern–Volmer plot, get a quenching constant | **Tools**, **Series**, **Stern–Volmer quenching**, if you changed a concentration. [Step by step](five-weeks.md#6-quench-them) |
| get a binding constant or a dissociation constant (K<sub>d</sub>) | **Tools**, **Series**, **Binding, one to one**, if you changed a concentration |
| get a pK<sub>a</sub> (Henderson–Hasselbalch) | **Tools**, **Series**, **pKa**, if you changed the pH |
| get an activation energy | **Tools**, **Series**, **Activation energy (Arrhenius)**, if you changed the temperature |
| fit an equation of my own | **Tools**, **Fit a formula** |
| get a fluorescence lifetime | **Tools**, **Lifetime** |
| get a Förster distance (FRET) | **Tools**, **More tools**, **Energy transfer** |
| make a contour map of excitation and emission (EEM) | **Tools**, **Map and 3D** |
| get a g-factor from CD | **Tools**, **g-factor** |
| list NMR signals with multiplicity, coupling constants (*J*) and integrals | **Tools**, **Signals** |
| list every line of an NMR spectrum | **Tools**, **NMR peaks** |
| get a purity or a concentration from NMR (qNMR) | **Tools**, **Quantitative NMR** |
| see which shifts belong together in 2D NMR (COSY, HSQC, HMBC) | **Tools**, **Cross peaks** |
| get peak areas from HPLC or GC | **Tools**, **Peaks and areas** |
| see if a redox couple is reversible | **Tools**, **Redox peaks**, which gives the peak separation and the ratio of the two currents |
| get the overpotential or the Tafel slope of a catalyst (HER, OER) | **Tools**, **Tafel slope** |
| get the capacity and the coulombic efficiency of a battery | **Tools**, **Battery cycles** |
| get the efficiency and the fill factor of a solar cell | **Tools**, **Solar cell** |
| fit an impedance spectrum (EIS, Nyquist plot, equivalent circuit) | **Tools**, **Fit a circuit**. Look at **Check the data** first: it says whether the readings can be trusted (Kramers–Kronig) |
| get a diffusion coefficient | **Tools**, **Scan rates** for voltammograms, **Diffusion** for NMR (DOSY) |
| get a glass transition or a melting point (DSC) | **Tools**, **Transitions** |
| get a mass loss or a residue (TGA) | **Tools**, **Mass losses** |
| get a particle size from light scattering (DLS) | **Tools**, **Particle sizes**. For a correlogram, **Z-average and PdI** |
| get a zeta potential | **Tools**, **Zeta potential** |
| get a surface area from gas adsorption | **Tools**, **Surface area (BET)** |
| get pore sizes from gas adsorption | **Tools**, **Pore sizes (BJH)**. For the volume of pores under 2 nm, **Micropores (t-plot)** |
| see how much gas is adsorbed at a pressure | **Tools**, **Uptake** |
| see which elements are there (EDX, XPS) | **Tools**, **Elements**. For atomic percentages, **Composition** |
| get a crystallite size from XRD (Scherrer) | **Tools**, **Peaks and sizes** |
| find out which crystal it is (phases in XRD) | **Tools**, **Identify phases** |
| fit a whole XRD pattern (Rietveld refinement), get the share of each phase | **Tools**, **Fit the pattern** |
| measure particles in a micrograph (TEM, SEM, AFM) | **Tools**, **Particles**, or **Distances** by hand |
| measure lattice fringes, or index an electron diffraction pattern | **Tools**, **Lattice** |
| measure along a line, such as the height of a step in an AFM image | **Tools**, **Line profile** |
| get the roughness of an AFM image | **Tools**, **Roughness**. If the background is bent, use **Level** first |
| set the scale of a picture that doesn't have one | **Tools**, **Scale** |
| measure many files at once | Measure one of them, and press **Do the same for many files** below the answer. [How that works](many.md) |
| get the mean and standard deviation of repeats | **They are repeats, so add the mean and standard deviation**, below that table |
| make a bar chart with error bars | **+ Bar chart**, on the left. Then **Settings**, **Error bars** |

In **Series**, the page reads from the names what you changed, such as a time or a concentration, and offers what fits it. If it got that wrong, correct it next to **What was changed**. For a table that is **The horizontal axis is**.

## Save and write

| How do I … | Where it is |
| --- | --- |
| save a picture with 300, 600 or 1200 dpi | **Save**, **PNG** or **TIFF**. They have 600 dpi. To change that, open **Resolution and unsaved work** |
| save a picture that stays sharp at any size | **Save**, **PDF** or **SVG** |
| put the figure into Word or PowerPoint | **Save**, **Copy the figure**, and paste it there |
| write the caption and the methods part | **Save**, **Caption and methods for Word** |
| take the numbers to Excel or Origin | **Save**, **CSV**. For a table of many samples, **Copy the table** below it |
| go on tomorrow, or give my work to somebody else | **Save**, **Save the work**. Next time, open that file |
| cite Quantaplot | [Citing it](../README.md#citing-it). The methods text names it too |

## Open files

| How do I … | Where it is |
| --- | --- |
| open the files of my instrument | **Open files**. [Which ones it opens](files.md), and what to export if yours isn't there |
| open NMR data | **Open a folder**, because each experiment is a folder |
| plot numbers from Excel | Copy the cells, and press Ctrl+V on the page |
| change what was measured, such as absorption to emission | The menu under the name in the list |
| correct a table that was read wrongly | **Look**, under the name in the list, then **How it was read** |
| hide a trace for a while | Untick it in the list |
| try the page without files | The buttons on the start page open simulated data |

Is your question missing? [Tell me](https://github.com/finnpurcellmilton/quantaplot/issues/new/choose), and it may be here next time.
