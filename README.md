# Quantaplot

Plot absorption, emission, infrared (FTIR), CD, NMR, HPLC and GC, voltammograms, DSC and TGA, particle sizes and zeta potentials, gas adsorption (BET), X-ray diffraction, EDX and decay data, and open electron micrographs and AFM images, straight from the instrument's own files, Origin projects or Excel. Measure peaks, overlapping bands, band gaps, quantum yields, lifetimes, g-factors, sizes of quantum dots, particles and crystallites, and lattice spacings with the working shown. Draw excitation–emission scans as maps or in 3D. Turn an NMR signal into a spectrum and its list of peaks for a paper, see which signals belong together in COSY, HSQC and HMBC spectra, and measure diffusion (DOSY). Measure the peaks of chromatograms and voltammograms, the transitions of a polymer and the mass that a compound loses as it is heated. Work out particle sizes and zeta potentials from light scattering, and surface areas and pore sizes from gas adsorption. Level AFM images, and measure steps, roughness and the heights of particles. Follow a series of samples to a calibration line, a rate or a binding constant, compare samples in a bar chart, and save a figure at journal size, with several panels if you need them. Add a chemical structure to it, and take the figure, caption and methods text to Word together. On a page of their own, write chemical equations and draw reaction schemes for papers and Word files.

**[Open Quantaplot](https://finnpurcellmilton.github.io/quantaplot/)**. It runs in the browser on Windows, Mac or Linux. There is nothing to install, and your files stay on your computer. If you have no file at hand, the start page has simulated ones of seventeen kinds to try.

![Quantaplot showing the absorption and emission of a simulated quantum dot, with the peak position, its width and the working below](docs/screenshot.png)

## What it does

- **Opens native files.** Drop in files from different instruments together, with no exporting first.
- **Opens Origin projects and Excel workbooks.** You see the graphs and sheets inside, with a preview, and tick the traces you want. Origin itself isn't needed. You can also copy cells in a spreadsheet and paste them onto the page.
- **Overlays and normalises.** Scale to the highest point, the area, or one wavelength. Traces in different units are normalised for you, because their raw heights can't be compared.
- **Switches between nm, eV and cm⁻¹.** Emission is rescaled when the axis becomes energy, so that band areas and peak positions are right ([Mooney and Kambhampati, 2013](https://doi.org/10.1021/jz401508t)). Absorbance is left alone.
- **Plots infrared the usual way.** Wavenumbers run from high to low, in absorbance or in % transmittance, whichever way each file was saved. It can take off the baseline, and move traces apart so that a series of samples can be compared.
- **Makes NMR spectra from the recorded signal.** Open the folder of a Bruker experiment, or a file from another spectrometer, and the phase and baseline are done for you. Several spectra are moved apart, with their names on them. [More below](#nmr-spectra).
- **Plots diffraction patterns with the lines of known crystals.** The angle or q runs along the bottom, and each crystal has a row of lines under the pattern, in a colour of its own. Patterns made with different X-rays, such as copper and molybdenum, are moved to the same angles.
- **Prepares the data.** Subtract a blank, set the baseline to zero, correct for a dilution, average repeats, smooth, or cut the range. The recorded readings are kept, so any step can be changed or undone, and each one goes into the methods text. Smoothing is by [Savitzky and Golay's method (1964)](https://doi.org/10.1021/ac60214a047).
- **Takes off a curved baseline.** For fluorescence under a Raman spectrum, a smooth curve that passes under the bands. Bands are told from the background by clipping ([Ryan and others, 1988](https://doi.org/10.1016/0168-583X(88)90063-8); [Morháč and others, 1997](https://doi.org/10.1016/S0168-9002(97)01023-1)), and the curve is drawn through the rest ([Eilers, 2003](https://doi.org/10.1021/ac034173t)). The edge of the filter against the laser line is left out. For particles that scatter light, a power of the wavelength fitted where nothing is absorbed, and never more than the spectrum holds. You can plot the curve over the readings to see whether it runs where it should. Spikes from cosmic rays can be taken away too.
- **Corrects emission.** For the detector, with the correction factors or the response curve of your instrument. For light that the sample absorbs itself (the inner filter effect), with its absorption spectrum and the paths of both cells ([Kothawala and others, 2013](https://doi.org/10.4319/lom.2013.11.616)).
- **Puts several plots in one figure.** Finish a plot, press "+ Add a panel" and make the next one beside it. Each panel keeps its own traces, axes, measurements and structures. The frames line up, the panels are lettered, and the caption and methods cover them all.
- **Puts micrographs in figures.** TEM, STEM and SEM pictures open with the scale that is in the file, and get a scale bar. For a PNG or a scan, draw along the bar that is printed on it. Change the brightness and contrast, zoom to a part, and put pictures, histograms and spectra side by side as panels.
- **Plots points and error bars.** Tables of a few points are drawn as points, and repeats as their mean with the standard deviation. "Draw as" makes any trace a line, points or both.
- **Draws bar charts.** Paste a table of samples and values, or type one. Repeats become a mean with its error bar. [More below](#bar-charts).
- **Draws maps and 3D plots.** A scan of excitation and emission becomes a contour map, a surface, or a row of lines in 3D, which you turn with the mouse. So does any series of spectra, over time or temperature for example. [More below](#maps-and-3d-plots).
- **Lets you finish the figure here.** Two vertical axes, a second scale along the top, a break in the axis, insets, arrows and text, and a line style for each trace. Every step can be undone. [More below](#finishing-a-figure).
- **Saves at the printed size.** Choose the column width of your journal and the text comes out at the point size you set. PNG and TIFF files carry their resolution, so Word places them at the right size. SVG, PDF and CSV are there too.
- **Saves your work.** One file holds the figure with its traces, settings, measurements, structures and text. Open it later and go on where you stopped, or give it to somebody else.
- **Puts chemical structures on the figure.** Open a ChemDraw or `.mol` file, paste SMILES, draw the molecule, or start from a common dye or ligand. It goes where it covers no data, and you can drag it somewhere else. Bonds and letters keep the ACS proportions that ChemDraw uses.
- **Writes the caption and methods for Word.** One button copies the figure, a numbered caption, your results, the methods and their references. Another saves them as a Word file. The text repeats what your files and settings say, such as the instrument and its scan speed. What they don't say, such as the solvent, is left as a yellow gap for you to fill in.

![A figure of four panels made from simulated data: spectra with a chemical structure, a fitted decay, infrared spectra and a CD spectrum fitted with four bands](docs/panels.png)

![Choosing traces from a made-up Origin project: its graphs and sheets on the left, the traces of one graph with a preview on the right](docs/origin.png)

![A page in Word with a figure that has a chemical structure on it, a numbered caption, the results, the methods and a reference](docs/word.png)

![A figure of four panels from simulated data: a micrograph of quantum dots with outlines and a scale bar, the histogram of their diameters, one dot at high resolution with its Fourier transform, and an EDX spectrum with the elements named](docs/micrographs.png)

## Equations, schemes and structures

This page works without a spectrum. Type an equation as you would in an e-mail, and it is set as in a journal while you type.

![The page for equations: a scheme with two drawn structures at the top, the line of text it was made from below, and buttons for Word on the right](docs/equations.png)

| Type | To get |
| --- | --- |
| `2 H2 + O2 -> 2 H2O` | Numbers after letters go down by themselves |
| `Cd2+ + S2- <=> CdS(s)` | Charges, states and an equilibrium. `^` makes a charge certain, as in `SO4^2-` |
| `CdCl2 + Na2Se ->[oleylamine][240 °C, N2] CdSe + 2 NaCl` | Text over and under the arrow, which grows to fit it. There are boxes for this too |
| `{Aspirin} + H2O -> ...` | A drawn structure, by its name |
| `2 H2 + O2 -> 2 H2O ; ΔH = −572 kJ mol^-1` | Something set apart, such as an energy or a potential |

- **Balances equations.** It says which atoms or charges are off, and finds the numbers if there is one answer. Drawn structures count too, by their formulas. Molar masses are listed below.
- **Draws structures.** Bonds, wedges, rings and chains with the mouse, and letters over an atom to change it, as in ChemDraw. Groups such as CO2H, OMe or Boc count in the formula. An atom with too many bonds is circled in red. You can also start from a ChemDraw or `.mol` file, SMILES, or a list of 53 common dyes, ligands, solvents and reagents.
- **Copies to Word.** Equations become Word's own, so you can change them there. Schemes and structures become drawings at their printed size, which stay sharp. Word can number them. After moving one, select everything and press F9 to renumber. "Save all as a Word file" gives you everything at once.
- **Goes elsewhere too.** PNG, SVG and PDF, LaTeX (mhchem), plain text for e-mails, `.mol` files and SMILES.
- **Can be changed later.** Open a picture or Word file that was saved here, and its equations and structures are back. This works even after Word has saved the file again.

![The same scheme and four equations in Word, numbered (1) to (5)](docs/equations-word.png)

![The drawing tools, with a bipyridine ligand and the outline of a ring about to be added](docs/drawing.png)

## Finishing a figure

![A figure of four panels from simulated data: absorption and emission with an axis each, energies along the top, an arrow and a dashed line; infrared spectra with a break in the axis; emission from 80 to 300 K in blue to red, with the intensities in an inset; and an absorption spectrum with its Tauc plot in an inset](docs/styling.png)

- **Two vertical axes.** When traces measure different things, press "Give them an axis each". The axes take the colours of their traces. "Look", beside each trace, moves it from one axis to the other.
- **The axes your way.** Type where each axis starts and ends, or hold Shift and drag a box to zoom in. Put a second scale along the top: eV over nm, μm over cm⁻¹, or the spacing d over 2θ. Leave out a part of the axis where nothing happens, which suits infrared spectra. Set the step between the numbers, and choose the frame and grid lines.
- **Notes.** Add text, arrows, boxes, circles, shaded parts, and upright or level lines. Drag them into place, or type exactly where they stand. They stay with the data when you zoom or change from nm to eV. Micrographs take text, arrows, boxes and circles too, in white with a dark rim. There are buttons for Greek letters and other symbols.
- **Insets.** "+ Add an inset" puts a small copy of the plot inside it. Zoom that in on a part, or show something else in it: another spectrum, a Tauc plot, a table of points or a micrograph. Drag it where you want it, or let it go where it hides least.
- **The look of each trace.** Dashed or dotted lines, their width, the shape of the points, hollow points, a tinted area, and the order. Five sets of colours cover separate samples, a series, a temperature, and print in black and grey.
- **The same look every time.** Keep the look of a figure under a name, and use it for the next one. You can also take it from a saved work file, for example from somebody else in the group.
- **Where a close-up is from.** When one panel or inset shows a part of a micrograph that another panel shows whole, a dashed box marks the place, with the letter of the panel.
- **Undo.** Ctrl+Z and Ctrl+Y go back and forth through the last 60 steps.

The caption for Word knows about all this. It says which axis is for what, what was left out and what the inset shows.

## Bar charts

![A figure of four panels from made-up data: quantum yields in four solvents as bars with error bars and each measurement as a small circle; the composition of dots as stacked bars; a micrograph with one dot circled and a dashed box; and the part in that box, larger, with an arrow](docs/bars.png)

- **From a table with names.** Copy cells in Excel and paste them onto the page, open a CSV file or workbook, or press "make a bar chart" and type. The table stays under the figure, where you can change the numbers, add rows and series, or swap rows and columns.
- **Repeats and errors.** Repeats can be in columns ("Run 1", "Run 2"), in rows with the same name, or in one cell as `52; 55; 49`. The bar is their mean. Type `52 ± 3`, or have a column "SD", if you have only the mean.
- **Error bars you choose.** Standard deviation, standard error or 95% confidence interval. The caption says which, and of how many measurements.
- **Each measurement can be shown** as a small circle on its bar, which journals ask for more and more.
- **Five ways to draw them.** Side by side, stacked, stacked to 100%, as points, or as points and lines. Bars can be filled, tinted, outlined or striped, in the order of the table or of their height, with the values written on them.
- **Two axes** when the table holds two different things, such as a quantum yield and a lifetime.
- **From the tools here.** The tables of dot sizes, lifetimes and fitted bands have a button "Make a bar chart".

## Maps and 3D plots

![A figure of four panels from simulated data: a contour map of excitation and emission, the same as a surface in 3D, three spectra taken out of it, and emission spectra from 80 to 300 K as lines in 3D](docs/maps.png)

Open the file of a 3D scan and the map is there. Or plot at least three spectra and press "Map and 3D".

- **Three ways to draw it.** A contour map with a scale of colours, a surface (with a map under it if you like), or each spectrum as a line that hides what is behind it. Drag to turn a surface, and drag across a map to zoom in.
- **Takes out scattered light.** The lines at the excitation wavelength and at twice that are found, and their width is measured. They are left white ([Zepp and others, 2004](https://doi.org/10.1016/j.marchem.2004.02.006)) or bridged ([Bahram and others, 2006](https://doi.org/10.1002/cem.978)), and you can show them or type another width. The Raman line of the solvent can go too.
- **Finds the maxima.** Each gets its excitation and emission wavelength, in a table and on the figure. You also see whether the emission moves with the excitation wavelength.
- **Takes out single spectra.** Click on the map, and add the emission spectrum or the excitation spectrum there to your traces.
- **In nm, eV or cm⁻¹,** with seven scales of colour, linear or logarithmic heights, and each spectrum scaled on its own if you want. "CSV data" saves the heights as one table.

## NMR spectra

![A figure of three panels from simulated data: a proton spectrum of ethyl 4-aminobenzoate with its structure, the signals named and their areas underneath, its carbon spectrum with the shifts over the peaks, and proton spectra of a ligand, free, on quantum dots, and as a mixture of both](docs/nmr.png)

Press "Open a folder" and choose the folder of your sample. All the experiments in it open together, proton, carbon, fluorine or phosphorus. You can also drop folders on the page.

- **From signal to spectrum.** You can start from the recorded signal or from the spectrum that the spectrometer's software made. The phase and the baseline are found for you, and sliders let you change the phase by hand. Broaden the lines or add points if you want.
- **Where 0 ppm is.** If the solvent isn't where it belongs, you are told, and one button moves the spectrum. The values are those of [Fulmer and others (2010)](https://doi.org/10.1021/om100106e).
- **Signals.** Each gets its shift, its pattern (d, t, q, dd and so on) with the coupling constants, and its area. The solvent, water and TMS are recognised and left out. The numbers of H are a guess at first: type the right one for a signal that you are sure of, and the others follow. Change a pattern, name what a signal comes from, or drag across the plot to mark one that was missed.
- **The list for your paper.** It is written while you work, such as ¹H NMR (400 MHz, CDCl₃) δ 4.31 (q, *J* = 7.1 Hz, 2H), 1.36 (t, *J* = 7.1 Hz, 3H), and goes to Word with one button.
- **Impurities.** Common ones whose known peaks are all there are listed, after [Gottlieb and others (1997)](https://doi.org/10.1021/jo971176v), whose tables cover seven solvents.
- **Amounts.** From a weighed standard in the tube, you get the concentration of your compound or ligand, how many there are for each quantum dot, or the purity of a solid.
- **On the figure.** Areas under the signals, shifts over the peaks, assignments and structures. "Taller peaks" brings out small signals, and stays off the spectrum above.

### Two-dimensional spectra

![A figure of four panels from simulated data: HSQC and HMBC spectra of ethyl 4-aminobenzoate over each other, with the proton and carbon spectra along the edges; its COSY spectrum; a DOSY map with a line for chloroform, the ester and a polymer; and the decays of three signals with their fits](docs/nmr2d.png)

COSY, TOCSY, NOESY, ROESY, HSQC, HMQC, HMBC, H2BC and HSQC-TOCSY experiments open from the same folder as the rest of your sample.

- **From signals to a map.** The phases are found for you along both axes, and sliders change them. You can also use the spectrum that the spectrometer's software made. One slider sets the lowest contour.
- **Spectra along the edges.** The proton and carbon spectra that belong to the map are found among those you opened. If the map is a little off beside them, you are told, and one button lines it up.
- **Two maps over each other,** such as HSQC and HMBC, each in its own colour. In an edited HSQC, CH₂ groups have a colour of their own.
- **Which shifts belong together.** You get a table of all peaks and a line for your paper, such as δH/δC 4.31/60.3 (CH₂). Click a peak on the map to write its shifts or a name beside it.

### Diffusion (DOSY)

- **A coefficient for each signal,** with its error. The kind of pulses, their lengths and the gradients are read from the file, and you can correct them.
- **Which signals belong to one molecule.** Signals with the same coefficient are put together. Give each molecule a name, and it goes on the map.
- **How large it is.** You get the diameter of a ball that moves as fast (Stokes and Einstein). For small molecules in one of nine solvents there is also an estimate of the molar mass, after [Evans and others (2018)](https://doi.org/10.1021/acs.analchem.7b05032).
- **Free and bound ligand.** Where a signal comes from both, tick "Two kinds", and you get both coefficients and the share of the slow one.
- **Calibration.** Choose a signal whose coefficient you know, such as that of HDO in D₂O, and the gradients are corrected by it.
- **The decays** can be plotted with their fits, to see whether one coefficient is enough.

## Chromatograms

![A figure of two panels from simulated data: HPLC runs of five standards and a tea with the names over their peaks, and the calibration line for caffeine with the tea on it](docs/chromatograms.png)

Open runs from an HPLC or a GC, many together if you like. For Agilent instruments, open the folder that holds the `.D` folders.

- **Peaks and areas.** Every peak gets its retention time, area, share of all areas, height, width, plate number, symmetry factor, resolution and signal to noise, as the [pharmacopoeias define them](https://www.pmda.go.jp/files/000242735.pdf). With a dead time you get the retention factor too, and with the length of the column the plate height. The area that the instrument's own program found stands beside yours, if it is in the file.
- **You see where each area ends.** A line is drawn under every peak. Peaks that run together are parted by a vertical line, or from valley to valley if you prefer. To set the ends yourself, drag across the peak, in one run or in all of them.
- **Names.** Name a peak once, and it has that name in every run and on the figure. Untick a peak that shouldn't count, such as that of the solvent.
- **From run to run.** One table has the same peak in every run, with the mean and the relative standard deviation. Another has all named peaks.
- **Calibration.** "Series" takes the area of a peak from each run, over that of an internal standard if there is one. You get the line, the detection limit and the amount in each sample. Type `? 5` for a sample that should have 5, and you get the recovery.
- **Only as good as the peak.** An area has a "~" in front of it when the baseline under the peak climbs or falls so much that the area depends on where the line is drawn. Subtract a blank run then, or draw the ends yourself. You are also told when a top is cut off, when two peaks aren't fully apart, when there are too few readings across a peak, and when the instrument's area differs by more than 10%.

## Voltammograms and solar cells

![A figure of two panels from simulated data: cyclic voltammograms of one molecule at four scan rates, with the lines from which the peak currents are measured, and the peak currents against the square root of the scan rate](docs/voltammetry.png)

Open files of BioLogic, Gamry and Autolab (NOVA), text exports of other potentiostats, or paste the columns. A curve that runs back is one entry in the list, and you choose which cycles to plot.

- **Redox peaks.** For each couple you get the half-wave potential, the distance of the peaks, both peak currents and how much comes back on the return scan. The current on the way back is measured from the first peak's own current as it dies away, and [Nicholson's formula](https://doi.org/10.1021/ac60242a030) is given beside it. Drag across the level part of the curve to choose the line yourself.
- **HOMO and LUMO.** From the onset, once you type in where ferrocene lies. Papers put it at −4.8 or −5.1 eV, so the text always says which value was used.
- **Scan rates.** Peak currents against the square root of the scan rate, or as logarithms. You see whether the molecule diffuses or sticks to the electrode, and get its diffusion coefficient (Randles and Ševčík).
- **Potentials against another electrode.** Convert between Ag/AgCl, SCE, Hg/HgO, Hg/Hg₂SO₄, SHE and RHE (type the pH), or give them against ferrocene. Take out the resistance of the solution, divide by the area of the electrode, subtract a blank, or turn the current over. The methods text says each of these.
- **Solar cells.** Efficiency, open-circuit voltage, short-circuit current and fill factor from a current–voltage curve under light, for both directions of the scan.

A recording at a held potential is plotted as current against time, a battery's charging curve as potential against time, and an impedance as a Nyquist plot. There are no tools to measure these yet.

## Thermal analysis

![A figure of two panels from simulated data: DSC curves of PET, heated, cooled and heated again, with the glass transitions and the temperatures of the peaks written on them, and the TGA curve of calcium oxalate monohydrate with the three steps in which it loses mass](docs/thermal.png)

Open files of NETZSCH and TA Instruments as they are, or text exports of PerkinElmer (Pyris), Mettler Toledo (STARe), NETZSCH and TA. A run is parted into its heating and cooling, and each part becomes a curve.

- **Transitions (DSC).** Glass transitions, melting and crystallisation are found for you. A peak gets its temperature, onset, end and heat. A glass transition gets its midpoint, onset, end and the step in the heat capacity. The lines that the numbers are measured from are drawn on the figure. Drag across a peak or a step to mark it yourself.
- **Crystallinity.** For PE, PP, PET, PBT and PLA, or for another polymer if you type the heat of melting of a perfect crystal. What crystallised while the sample was heated is taken off.
- **Mass losses (TGA).** Every step gets its loss in % and mg, its onset and end, and the temperature at which it is fastest. You also get what is left at the end, and where 5, 10 and 50% are lost. One button adds the derivative (DTG).
- **What left.** Type the formula of the compound, such as `CaC2O4·H2O`. Each loss is then given in g/mol, with the small molecules that weigh as much, such as H₂O or CO₂.
- **Which way is up.** Programs draw heat that is set free up or down. Quantaplot reads from the file which it is, says it on the axis, and turns the curve over if you want. If the file doesn't say, you are told that it is a guess.
- **Prepare the data.** Type the mass of the sample if the file lacks it, subtract an empty pan, or take 100% at another temperature, such as after the water is gone.

## Particle sizes and zeta potentials

![A figure of two panels from simulated data: size distributions of titanium dioxide particles in water at two pH values, three runs of each, with the mean sizes written at the peaks, and the zeta potential against pH, which crosses zero at pH 6.1](docs/scattering.png)

Open files of a Zetasizer as they are (`.dts` and `.zmes`), its exports, or the workbooks of an Anton Paar Litesizer. You choose from the list of measurements: sizes by intensity, volume or number, correlograms, zeta potentials, or the means of all samples as bars.

- **Particle sizes.** The Z-average and the polydispersity index from the file, and the mean, width and share of every peak. Runs of one sample are put together, with their mean and standard deviation. A warning tells you when the sample is too broad for the method, or when a distribution by number was only calculated.
- **Size from the decay.** The correlogram is what was really measured. Quantaplot fits it (by the method of cumulants), draws the fit over it, and shows how the size follows from the temperature, viscosity and angle. Correct the viscosity and you get the corrected size.
- **Zeta potential.** The value in the file, or one worked out again from the mobility with Smoluchowski's, Hückel's or Henry's equation. For particles below about 100 nm in little salt, the choice changes the answer by up to a half.
- **Isoelectric point.** Plot the zeta potential against pH, and get the pH at which it is zero.
- **A logarithmic axis** for sizes and delay times, or a plain one if you prefer.

## Gas adsorption

![A figure of two panels from simulated data: isotherms of nitrogen on three solids, with filled symbols for adsorption and hollow ones for desorption, and the pore sizes of two of them, with a peak at 8 nm for the silica with pores](docs/adsorption.png)

Open sample files of Micromeritics (`.smp`) and Quantachrome (`.qps`) as they are, the reports and tables of these and other makers, or the open formats AIF and JSON.

- **Surface area (BET).** Quantaplot chooses the range of the fit by the rules of Rouquerol, and shows for each rule whether it holds. Drag across the plot to choose your own range. It warns you when the BET equation doesn't suit the sample, such as a zeolite, or when there was too little sample in the tube.
- **Micropores (t-plot).** The volume of pores narrower than 2 nm, and the area outside of them, with one of four equations for the thickness of the layer.
- **Pore sizes (BJH).** From the adsorption or the desorption branch, as dV/dlog D, dV/dD or the sum. The peak near 3.8 nm that isn't from pores gets a warning.
- **Uptake.** How much is taken up at a pressure, in mmol/g, cm³/g and mg/g, for carbon dioxide, hydrogen and other gases.
- **Both ways of an isotherm** are one curve, with filled symbols for adsorption and hollow ones for desorption. Amounts can be in cm³(STP)/g, mmol/g or mg/g.

## AFM images

![A figure of four panels from simulated data: an AFM image of flakes with a bar of colours for the heights, the profile of a line over the edge of one with a step of 0.909 nm, an image of particles with outlines, and the histogram of their heights](docs/afm.png)

Open the files of Bruker, Asylum Research, JPK, Nanosurf, NT-MDT, Nanonis, WSxM and Gwyddion as they are. You see the heights first, and can open the other channels, such as phase, beside them.

- **Levelling.** The tilt is taken off when a file opens. Flakes and particles don't pull on it, because Quantaplot looks for the ground between them. If the ground is bent or the scan lines jump, it tells you, and one click puts that right. You can also mark the parts that are flat yourself, and go back to the values as they were recorded.
- **Step heights.** Draw a line over an edge to get the thickness of a flake or the depth of a groove, with an error.
- **Particle heights.** The tip makes particles look wider than they are, but not higher. So Quantaplot gives the height of each one above the ground around it, with a histogram.
- **Roughness.** Sq (also called RMS), Sa and more, for the whole image or for a box that you draw. The levels of a layered sample are shown as peaks in the distribution of heights.
- **Colours.** A bar beside the image says which colour stands for which height. Type in the lowest and highest value, or give several images the same colours so that they can be compared.
- **Images from a scanning tunnelling microscope** (Nanonis) open too.

## What it measures

Every answer comes with its working, written out line by line with your numbers, so you can check it with a calculator or copy it into a lab book.

- **Peaks.** Position, height and full width at half maximum, in nm and in eV. Shoulders are found too, and marked as less certain. Tick a band to write its position on the figure.
- **Overlapping bands.** Gaussian, Lorentzian or pseudo-Voigt bands, up to eight, fitted to absorption, emission, CD (with bands of either sign), Raman or infrared spectra. Fits with fewer and more bands are shown side by side, each with its R² and a word on whether its residuals look like noise. You get positions, widths and areas with error bars, and the bands, their sum and the residuals go on the figure. Several samples can be fitted the same way at once.
- **Infrared bands.** Position, width, height and strength (s, m or w), measured in absorbance even when the plot shows transmittance. You get the list as papers print it, such as 2922 (s), 1708 (s), 1464 (w) cm⁻¹, and the positions are written on the figure without overlapping. Bands that are cut off because the sample was too thick are marked, and so are those that may come from water vapour or CO₂ in the air, or from the diamond of an ATR accessory.
- **Stokes shift.** The gap between an absorption band and an emission band, worked out in energy.
- **Band gap.** A Tauc plot for direct or indirect transitions, from absorbance, transmittance or reflectance (Kubelka–Munk). Drag across the straight part to fit it. The line can go to zero or to the baseline below the edge ([Makuła, Pacia and Macyk, 2018](https://doi.org/10.1021/acs.jpclett.8b02892)). You also see how far the answer moves if the range does.
- **Size and concentration of quantum dots.** From the first band in the absorption spectrum, with published sizing curves for CdSe, CdS, CdTe, ZnSe, ZnO, PbS, PbSe, InP, CuInS₂ and CsPbBr₃. You choose the curve and see what the others would give, because curves made from microscope images and from X-ray scattering [can differ by a quarter or more](https://doi.org/10.1021/acs.jpcc.2c04734). Concentrations are given where the same paper has absorption coefficients. A growth series is listed in one table.
- **Series of samples.** One number from each spectrum (a value, an area, a ratio or the place of a band), or the points of a table, against concentration, time, pH or temperature. The amounts are read from the names where they are there. It fits a calibration line, with the absorption coefficient, the detection limit and the amount in an unknown; Stern–Volmer quenching; zero, first and second order rates; one-to-one binding; a pKa; or an activation energy. Each constant has an error bar and a 95% range, and you are told when a fuller formula isn't supported by the points.
- **Energy transfer.** The spectral overlap and the Förster distance from a donor's emission and an acceptor's absorption, and the distance between the two if you type in an efficiency or two lifetimes.
- **Relative quantum yield.** From one solution or a series of dilutions, against one of five reference dyes or your own. The equation and the reference values are from the [IUPAC technical report by Brouwer (2011)](https://doi.org/10.1351/PAC-REP-10-09-31).
- **Absolute quantum yield.** From an integrating sphere, with two scans, or three as [de Mello and others (1997)](https://doi.org/10.1002/adma.19970090308) do it. The excitation can be in scans of its own, recorded with a filter. Emission that the sample absorbs again can be corrected for ([Ahn and others, 2007](https://doi.org/10.1063/1.2768926)).

![Two plots from made-up data: a Raman spectrum on a curved background with the fitted baseline under its bands, and three scans in an integrating sphere, where the line of excitation gets lower and emission appears](docs/corrections.png)

- **Lifetimes.** One, two or three exponentials, or a smooth spread of rates (log-normal, gamma or a stretched exponential), fitted to photon counts by maximum likelihood ([Laurence and Chromy, 2010](https://doi.org/10.1038/nmeth0510-338)), with the instrument response if you recorded it. All six fits are shown side by side, and the program suggests the fewest lifetimes that describe the data. It also tells you when those lifetimes [may not mean separate emitters](#two-lifetimes-or-a-spread). You get both average lifetimes, told apart, and the radiative and non-radiative rates if you type in a quantum yield. The fit and its residuals go on the figure. A whole series of decays can be fitted at once.
- **g-factors.** From a CD trace in mdeg and an absorbance trace, at every wavelength. Solvent scans and a baseline offset can be taken off first. Readings where the absorbance is too low, or the detector voltage is 700 V or more, are left out ([JASCO's advice](https://jascoinc.com/learning-center/best-practices/circular-dichroism-tips-tricks/)).

![A figure of four panels from simulated data: the overlap of a donor and an acceptor, a calibration line, a Stern–Volmer plot, and a reaction that follows first order](docs/series.png)

![Four simulated absorption spectra of growing CdSe quantum dots, with the size and concentration of one of them below](docs/dots.png)

From X-ray powder diffraction patterns:

- **Peaks and crystallite sizes.** Peaks are found and fitted together on a smooth background, so that wide ones that overlap are told apart. You get the angle, the spacing d, the width and the size from Scherrer's equation. Lines from Kα₂ and the width of the diffractometer itself are allowed for.
- **Which crystal it is.** The whole pattern is compared with those of 65 crystals, mostly semiconductors, metals and oxides, or with any other whose CIF file you open. Tick the ones that your sample can be, and their lines go under the plot and their planes on the peaks. What the first one leaves over is compared as well, which finds mixtures.
- **A fit of the whole pattern.** It gives the cell, the size of the crystals and, for a mixture, how much there is of each, all with error bars ([Rietveld, 1969](https://doi.org/10.1107/S0021889869006558)). A sample that lies too high, strain, and crystals that lie in one direction can be allowed for. The atoms stay where the crystal structure has them, so this isn't a full structure refinement.
- **The pattern to expect.** From any of these crystals or a CIF file, at the size you type in.

![Two simulated patterns of CdSe quantum dots. On the left, the lines of two crystals under them and the planes named on the peaks. On the right, a fit of one of them that gives the share, cell and size of each crystal](docs/diffraction.png)

And from electron micrographs and EDX spectra:

- **Particle sizes.** It finds the particles, cuts touching ones apart, and outlines each. In crowded or grainy pictures, such as those of quantum dots at high magnification, it looks for roundish particles one by one. Click to remove a wrong one or add one that was missed. You get the mean and standard deviation, the median, and a histogram with a normal or log-normal curve, from one picture or several together. Length and width are there for rods.
- **Distances and line profiles.** Draw a line to measure along it, or to plot the brightness. If there are fringes, you get their spacing.
- **Lattice spacings.** From the Fourier transform of a high-resolution picture or from a diffraction pattern, as spots or as rings, with the angles between spots. They are compared with 65 crystals from the [Crystallography Open Database](https://www.crystallography.net) and the literature, or with a cell that you type in, and the planes are named on the figure.
- **Elements.** Peaks in an EDX spectrum are compared with the [X-ray lines of the elements (Elam, Ravel and Sieber, 2002)](https://doi.org/10.1016/S0969-806X(01)00227-4). Tick the elements that you expect, and their lines are named on the figure.

![A simulated dot at high resolution: the spots of its Fourier transform with their spacings, and the crystals that fit them](docs/lattice.png)

![A simulated CD spectrum fitted with four overlapping bands, with the residuals underneath and the fits with one to five bands listed below](docs/bands.png)

![Simulated infrared spectra of a fatty acid, free and bound to quantum dots, with the bands named on the figure and listed in a table below](docs/infrared.png)

![A simulated decay fitted with two lifetimes, with the residuals underneath and the six models to choose from below](docs/lifetime.png)

It also points out common problems: absorbance above 0.1, emission cut off at the end of the scan, scattered excitation light, a saturated detector, too few readings across a band, a Tauc plot used on quantum dots, more lifetimes than the data support, lifetimes that change with the range you fit, an instrument response from another measurement, a dot too large or too small for its sizing curve, or a calibration used beyond its last point.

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
| Fits to a series | SciPy, on 3,600 simulated series with noise: lines, quenching, rates, binding, pKa and activation energies | The same constants, to a ten-thousandth of their error bars. The 95% ranges hold the true value in 92.5 to 96.5% of the series |
| Sizes and concentrations of quantum dots | 390 simulated spectra with noise, for 13 of the curves, with the answers worked out separately in Python | Sizes are within 0.4%, and concentrations within 1.1%. This checks the sums and the reading of the band, not the published curves themselves |
| Maps: contours and heights | contourpy and SciPy, on 60 made-up landscapes | The 300 areas inside contours and 1,200 heights are the same, to rounding |
| Maps: maxima | 300 simulated scans with noise and 586 known bands, three quarters of them with scattered light | All found, and none that weren't there. Half of the emission maxima are within 0.1 nm of the truth and 95% within 0.5 nm. For excitation, in steps of 5 or 10 nm, it is 0.3 nm and 1.5 nm |
| Maps: scattered light | The same scans | Found in all 225 that have it, and in 2 of the 75 that don't, where a band lies close to the excitation |
| Förster distances | 120 simulated pairs, integrated with SciPy, with the constant worked out from Avogadro's number | All within 0.2% |
| Curved baselines | 1,560 simulated Raman spectra, with no to much noise and backgrounds up to 50 times as strong as the bands. The width of the widest band was given | Where the background is at most as strong as the bands and the noise is up to 2%, the heights of bands are typically 3 to 5% out, and 90% are within 14%. With backgrounds 50 times as strong they are typically 6% out, and 90% are within 20%. Where the background itself bends within 250 to 400 cm⁻¹, as that of glass can, 90% are within 26% |
| Curved baselines | 25 real Raman spectra, at the settings that are suggested. Their true background isn't known, so this was judged by eye | The curve follows the background in all of them. In one it runs a little above the readings in places, and the page says so. No band was taken for a spike |
| Spikes | 600 simulated Raman spectra with 1,181 spikes of one to three readings | 1,120 found, and 1 wrong one. Most of those missed are small and three readings wide, as sharp bands are too |
| Scattered light | 500 simulated absorption spectra with noise | The power of the wavelength is typically 0.01 out, and the absorbance taken off at the band 0.0006 |
| Scattered light | 70 real absorption spectra without any, to which a known amount was added: an absorbance of 0.01 to 0.2 at 600 nm, with n from 1.5 to 4 | At 400 nm, where that is 0.02 to 1.0, the amount taken off is typically 0.01 to 0.02 out, and 90% are within 0.11 |
| Scattered light | 863 real absorption spectra, most of them of quantum dots | In 677 of them something is taken off. In the other 186 the page says why nothing can be. No result goes more than 0.01 below zero, unless the spectrum did so before or the page says that the readings there can't be trusted |
| Inner filter effect | 12 pairs of an excitation and an absorption spectrum of a dye, which should have the same shape. The concentration wasn't recorded, so it was fitted | They differ by 13 to 24% before, and by 3 to 9% after. A detector close to its limit would explain some of that too |
| Absolute quantum yield | 500 simulated measurements in a sphere, with counting noise | Typically 0.2 percentage points out, and 95% within 0.6. If the lamp changes by 0.5% between scans, it is 0.4 and 2.5 |
| Relative quantum yield | 84 yields worked out earlier in spreadsheets | 72 match when the spreadsheets' formula is used. In the other 12, a number couldn't be traced to its file |
| Lifetimes, tail fits | 12 fits by HORIBA's DAS6 software of real decays, over the same range | 17 of 18 lifetimes agree within 1.3%. The other differs by 10%, where this program's fit is slightly closer to the data |
| Lifetimes, two or three with an instrument response or from the tail | 7 full DAS6 reports | In 5, all 14 lifetimes agree within their error bars. The settings of the other 2 couldn't be matched |
| Lifetimes and their error bars | 240 simulated decays with known lifetimes and an instrument response | Averages are within 0.5% of the truth, and the error bars match the real scatter |
| Smooth spreads of rates | Separate programs in Python: 18 fits of 6 real decays, and 28 of simulated ones, over the same range | All lifetimes and widths agree to the figures shown, and so do the averages of the real ones |
| Smooth spreads of rates, simulated | 170 decays added up from many emitters with a log-normal or gamma spread, with an instrument response or from the tail | With a response, lifetimes, widths and averages are on average within 0.5% of the truth. From the tail, lifetimes and averages come out up to 4% too long |
| Telling a spread from separate lifetimes | The same 170, and 200 with two or three real lifetimes | For all 170 it says that a smooth spread does as well as two lifetimes. It never prefers a spread for the 200. The warning that lifetimes change with the range came up wrongly for 5 of the 170 decays that have two real lifetimes |
| Particle sizes | 150 simulated micrographs with 34,093 particles, 12 to 80 pixels across, flat or round, some touching, with noise and blur | 92% found, and 1.5% extra that weren't there. The mean diameter of a picture is typically 1% out. For particles more than 24 pixels across, 95% of the means are within 3%. For smaller ones they can be 10 to 15% out, and a note says so |
| Particle sizes in crowded, high-resolution pictures | 72 simulated pictures with 11,662 roundish quantum dots, with film grain and uneven support | 94% found, and 41 that weren't there. The mean diameter of a picture is typically 0.6% out, and 95% are within 3.5%. The worst, very faint dots of 3 nm, are 9% too small. The spread comes out about 8% too wide |
| Particle sizes in real pictures | 90 high-resolution pictures of seven samples of quantum dots, with 4,303 lines drawn across 3,193 dots by hand in ImageJ | 88% of the dots found. Of the 88 pictures with at least 8 lines, the mean is typically 4% from the one by hand, within 10% in 92%, and 20% out in the worst. One dot in eight is more than 20% out. The spread comes out 1.2 to 1.8 times as wide as by hand |
| Lattice spacings from spots | 240 simulated high-resolution pictures of the 65 crystals | Half of the 1,269 spacings are within 0.03% of the truth, and 95% within 0.2%. Eleven spots weren't real. The right crystal is in the list of six in 237, and first in 194 |
| Spacings from rings | 150 simulated diffraction patterns, most with a beam stop | 95% are within 0.3%. The right crystal is in the list of six in 135, and first in 87 |
| Spacings from rings, real patterns | A separate calculation in Python, on 2 patterns | All 6 agree within 0.3% |
| Lines of a crystal | pymatgen and GEMMI, for 67 crystals | Every line is where they have it. Strengths typically agree within 0.2% |
| NMR signals | 200 simulated proton signals of 3 to 7 groups of H each, 1,031 in all, with noise and at a random phase. They were turned into spectra and listed without any help | 1,029 found, and one that wasn't there. All shifts are within 0.01 ppm, 95% of the couplings within 0.01 Hz, and 95% of the areas within 1.2%. The pattern is right for 1,018, and most of the others are septets whose outer lines are lost in the noise. All numbers of H are guessed right in 188 of the 200 |
| NMR patterns that are harder | 720 simulated signals of 14 patterns, with couplings down to 1.3 Hz in lines 1 to 1.6 Hz wide, some leaning to one side | 671 have the right pattern and couplings. The others mostly miss the smallest coupling |
| NMR phase | 240 simulated signals, turned by any angle | All set right within 6° |
| NMR spectra from the signal | TopSpin's spectra of the same 15 real signals, proton and carbon at 400 MHz | 190 of its 194 peaks (at least 5% of the tallest) are found, half of them within 0.02 Hz and 95% within 0.4 Hz. Of 69 areas, half agree within 2% and 56 within 8%. The others are weak signals beside strong or wide ones, where the baseline decides |
| Peaks of 2D NMR spectra | 200 simulated spectra (HSQC, COSY and HMBC) with 1,805 peaks that don't overlap, with noise and at a random phase | All found, and none that weren't there. Shifts are within 0.02 ppm for hydrogen and 0.05 ppm for carbon. The sign of CH₂ groups is right in 119 of the 120 edited HSQC spectra |
| 2D NMR spectra from the signals | TopSpin's own spectra of cyclosporin (COSY, HSQC, HMBC) | 177 of its 180 peaks (at least 10% of the tallest) are found here too, all with the same sign. They are typically 0.001 ppm apart for hydrogen and less than 0.1 ppm for carbon |
| Diffusion | 120 simulated mixtures of one to three molecules, whose coefficients differ by 40% or more | The right number of molecules in 119. All their coefficients are within 1%. Those of the 691 single signals are typically 0.2% out, and 2.6% at most |
| The time in the equation of diffusion | The gradients added up in small steps, for single and bipolar pulses, rectangular and half-sine | All agree within 0.005% |
| Areas of chromatogram peaks | 400 simulated runs with 2,261 peaks, 10 to 1,000 mAU high, with noise, some tailing and a baseline that climbs or falls evenly. Neighbours are at least a resolution of about 1 apart | 2,243 found, and none that weren't there. Areas are typically within 0.3% where a peak stands apart (95% within 2.5%), and 0.6% where neighbours overlap (95% within 5%). Next to a peak more than ten times as high they are typically 4% too small, and up to 26% |
| The same, where the baseline bends | 800 simulated runs with 5,408 peaks, whose baseline climbs by 5 to 20 mAU as in a gradient, or swings in waves | With little tailing, areas are typically within 0.3%, but 4% of them are more than 10% out. With long tails they are typically within 2%, and 19% are more than 10% out. Quantaplot marks six in ten of these with "~". In 446 of the runs it also lists the end of the gradient or a wave as a peak |
| Areas of chromatogram peaks, real runs | The areas in the instruments' own results, for 382 peaks in Chromeleon, LabSolutions, ChemStation and AIA files | Of 208 peaks that stand alone, half agree within 2% and three quarters within 10%. The rest differ in where the line under the peak goes. Of all 382, 65% agree within 5%. Retention times are typically within 0.001 min |
| Plate numbers and symmetry factors, real runs | The same files, where they list them (161 and 149 peaks) | Half agree within 1.3% and 2.4%, and nine in ten within 7% and 11% |
| Redox couples | 1,200 simulated voltammograms of 240 molecules at five scan rates each, from the equation of diffusion, with fast electrons, up to 1% noise and some current that charges the electrode | All found, and 2 that weren't there. Half-wave potentials are typically 0.4 mV from the truth (95% within 1.2 mV). Peak currents are within 0.5% of the Randles–Ševčík equation (95% within 1.7%), and the share that comes back within 0.5% (95% within 2.1%) |
| Diffusion coefficients from scan rates | The same molecules | Typically 1% out (95% within 5%, the worst 14%) |
| Glass transitions | 2,000 simulated DSC runs of polymers, at 5, 10 and 20 °C/min, with noise and a bent baseline. 40% of the samples had aged | 1,987 found. Of the other 13, three were put at a temperature 20 to 30 °C too high, and one was taken for a peak. Midpoints are typically 0.06 °C from the truth (95% within 0.5 °C), and 0.4 °C (95% within 1 °C) in aged samples. The step in the heat capacity is typically 3% out (95% within 15%, and within 22% in aged samples) |
| Melting and crystallisation | The same runs. Half of them crystallise as they are heated | All 2,000 melting peaks and 987 of the 1,000 others found. Temperatures are typically 0.1 °C out (95% within 0.5 °C). Heats of melting are typically within 0.3% where the peak stands apart (95% within 1.3%), and 1.2% where it runs into another (95% within 6.5%). For crystallisation on heating it is 0.8% (95% within 4.5%) and 2.6% (95% within 16%) |
| Mass losses | 1,000 simulated TGA curves with 2,536 steps, with noise | All 1,769 steps that stand apart found, and none that weren't there. Losses are typically 0.06% of the sample's mass out (95% within 0.17%), and temperatures 0.4 °C (95% within 2 °C). Of the 767 steps that run into another, 742 were found, with losses typically 0.14% out (95% within 1.6%, the worst 14%) |
| Mass losses, a real run | The four losses that the operator of the instrument had marked | The same to 0.004% of the mass, between the same temperatures |
| Particle sizes from the decay (DLS) | The Z-averages in 20 real Zetasizer files, for 1,103 correlograms, with the range that its program had fitted | For narrow samples (polydispersity index up to 0.3) half agree within 0.13% and 90% within 2.9%. From 0.3 to 0.6 half agree within 1.9%, and above that within 13%, because the answer then depends on the way of fitting. If Quantaplot chooses the range, it is 0.19%, 4.2% and 16% |
| The same, from another instrument | The mean sizes in 39 workbooks of a Litesizer, all of broad samples | They typically differ by 10%. Its program must fit differently, and I couldn't find out how |
| The same, simulated | 1,000 correlograms with noise, of particles of 10 to 1,000 nm | Sizes are typically within 0.2% where the polydispersity index is below 0.1, 0.6% up to 0.2, and 2% up to 0.43. The index comes out too low for broad samples, by 0.03 at 0.15 and 0.11 at 0.3, as is known of this method |
| Peaks of size distributions | The export of the Zetasizer program, for 151 measurements | Mean sizes agree within 0.03%, and shares within 0.1 percentage points |
| D10, D50 and D90 | 17 values from the undersize columns of a Zetasizer's exports, and 167 values that a Litesizer's program states | Zetasizer: half agree within 0.02%, and all within 0.07%. Litesizer: half within 0.06% and 90% within 0.08%. The other 12 are nearly all D10 by number, where the stated value doesn't fit the file's own distribution either |
| Zeta potentials | The values in the same files, for 310 measurements | The means of the curves are the same. Worked out from the mobility, they agree within 0.3% |
| Surface areas (BET) | The areas in five reports of a Micromeritics program, fitted over the same range | The same within 0.0001 m²/g, and C within 0.002%. The micropore volumes of the t-plots agree within 0.0005% |
| Surface areas, chosen range | Nitrogen on four reference materials of BAM (P109, P114, P115 and P116), whose certified areas are 1396, 24.5, 147 and 325 m²/g | 1375, 24.7, 150 and 335 m²/g, which is 1 to 3% away. All but the third are within the uncertainty of the certificate |
| Surface areas and t-plots | [pyGAPS](https://github.com/pauliacomi/pyGAPS), a Python package, over the same ranges of the same four | The same to all digits |
| Pore sizes (BJH) | pyGAPS, for the same four | Volumes agree within 2%, and the peaks within 0.2 nm for pores up to 5 nm |
| The same, against reports | Ten distributions in the same five reports, all of active carbons | Volumes agree within 0.01% in six. In the other four, the report shifts all diameters by the same 0.1 to 0.5 nm, and I couldn't find out why. That moves pores across the limit of 1.7 nm, and the volumes then differ by 5 to 80%. Don't use this method for solids whose pores are nearly all that narrow |
| Pore sizes, simulated | 1,000 isotherms with noise, of cylinders 3 to 30 nm wide | The peak is typically 3% from the true width (95% within 12%), which is about the distance between two readings |
| Micropore volumes, simulated | 1,000 isotherms with noise, 0.05 to 0.45 cm³/g | Typically 1.7% out (95% within 2.3%) |
| Levelling of AFM images, simulated | 240 images of flakes that cover 20 to 55% of a tilted ground, some also bent or with jumping scan lines | Nothing but the noise was left in any of them. The thickness of the flakes is typically 0.2 to 0.3% out. If each scan line is only matched to the last, it comes out 3% too low |
| Step heights, simulated | 1,200 lines over steps of 0.34 to 100 nm | For 1 nm with noise of 0.1 nm, typically 0.02 nm out on a levelled image and 0.035 nm on a tilted one. The error bars fit where the noise is random. On ground with slow waves, they are too short by up to half. Where the noise is about a quarter of the step, 11 to 16% of the steps weren't found |
| Lines without a step | 1,200 simulated ones, half of them over wavy ground | No step was found on plain noise. On wavy ground, one was found by mistake in 5 to 9% of the lines |
| Heights of particles, simulated | 480 balls of 5 to 11 nm, felt by a tip with a radius of 10 nm | All found, and none that weren't there. The mean is within 0.02 nm of the truth, and a single height is typically 0.1 nm out |
| Roughness | SciPy, on 53 channels of real AFM files | Sq, Sa, Sz, skewness and kurtosis are the same to 10 digits |
| Diffraction peaks | 65 simulated patterns of 12 nm crystals, with noise, each with 200, 500, 2,000 and 10,000 counts at the tallest peak above a background of 100. They have 240 peaks that stand alone | 230 to 238 found, and at most five that weren't there. Half are within 0.002° of the truth with 2,000 counts, and within 0.009° with 200. Sizes are typically 0.5% out with 10,000 counts, 1.2% with 2,000, 3% with 500 and 6% with 200. The truth is within twice the error for 94 to 97% of them |
| Which crystal it is | 260 such patterns, with crystals of 4, 12, 30 and 50 nm, the 30 nm ones all lying partly in one direction | The right crystal is in the first three in all 260, and first in 225. Where another comes first, their patterns are nearly the same |
| Fits of the whole pattern | The same patterns | Sizes are typically 1% out at 4 and 12 nm and 3% at 50 nm, and the worst is 25% out. Cells are typically 0.1% out at 4 nm and 0.02% at 12 nm |
| Shares in a mixture | 11 simulated mixtures | 10 within 1.2 percentage points of the truth. The other, PbS with silicon, gives 63.7% where pymatgen's pattern has 60%, because that leaves out part of how lead scatters X-rays |
| Sizes of quantum dots | 12 patterns added up atom by atom (Debye's formula) for balls of CdSe and PbS, 2.5 to 7 nm across | Diameters are within 3% and cells within 0.3% |
| Formulas and molar masses of structures | PubChem, for the 53 molecules in the list | All agree |
| Balancing of equations | A separate solution with SymPy, for 70 equations, 23 of them with charges | The same numbers in 66. The other 4 can't be balanced, or in more than one way, and it says so |
| Molar masses of formulas | pymatgen, for 59 formulas, some with brackets or water of crystallisation | All agree within 0.04% |
| Equations for Word and LaTeX | Word for Windows, 103 equations, and pdfLaTeX with mhchem, 628 equations, with every special sign | All open, without errors |
| The page for Word | Pasted into, and opened in, Word for Windows | The figure keeps its size and Word numbers the caption. Other word processors haven't been tried |
| The sums in the working | Done again by a script, on 420 real spectra, 117 CD files, 11 decays, 332 infrared spectra and 301 spectra with fitted bands | All 22,144 agree to the last figure shown |

Those spreadsheets used absorbance itself where the exact equation has 1 − 10^−A. Quantaplot uses the exact form, and shows what the shortcut would give when the two differ. Band gaps from Tauc plots have been checked on simulated edges and by eye on real ones, not against published values. The g-factor sums are checked too, but not yet against values worked out by other software.

### Two average lifetimes

A decay with several lifetimes has two averages, and they can differ by a factor of two. The **amplitude average** (ΣBτ/ΣB) goes with quantum yields and rate constants ([Li and others, 2020](https://doi.org/10.3389/fphy.2020.576862)). The **intensity average** (ΣBτ²/ΣBτ) is the mean time at which a photon arrives. Some instrument software, DAS6 included, prints Bτ/ΣBτ under the name "relative amplitude". Averaging with those numbers gives the intensity average.

Without an instrument response, only the tail can be fitted. The lifetimes come out right, but the amplitude average is too long, by 5 to 19% in the simulations.

### Two lifetimes, or a spread?

Quantum dots in one sample differ a little in size, surface and surroundings, so their rates are usually spread smoothly. A sum of two or three exponentials follows such a decay well, but its lifetimes then describe the curve and not two or three kinds of dot. Quantaplot looks for this in two ways:

- It fits three smooth spreads beside the exponentials: a log-normal spread of rates ([van Driel and others, 2007](https://doi.org/10.1103/PhysRevB.75.035329)), a gamma spread ([Berberan-Santos, Bodunov and Valeur, 2005](https://doi.org/10.1016/j.chemphys.2005.05.026)) and a stretched exponential ([the same authors, 2005](https://doi.org/10.1016/j.chemphys.2005.04.006)). Each needs a lifetime and a width, where two exponentials need two lifetimes and a second height. You are told when one of them fits as well.
- It fits the early and the late part of the decay again. True lifetimes stay the same in any part. If yours change, you see by how much, and whether the average holds better.

Which spread is the right one is harder to say, because the three give similar curves. Averages from any model that fits are safer to compare than its lifetimes, as long as the decay was followed to its end.

## Files it opens

| Files | Read by | Checked how |
| --- | --- | --- |
| Varian and Agilent Cary `.dsw`, `.bsw` | OpenReadout | 165 `.dsw` files match the CSV the instrument software exported |
| JASCO CD `.jws` (flat files, such as from a J-810) | Quantaplot | 119 files match the instrument software's text export |
| Mattson FTIR `.abs` | Quantaplot | 119 files match the tables the instrument software exported, to the 2 decimals it prints |
| PerkinElmer `.sp`, including LS 55 fluorescence | OpenReadout, and Quantaplot for the settings | 192 files open: 75 UV/Vis spectra scanned from long to short wavelengths and 117 fluorescence spectra, 115 of them with their excitation and slits. Values not compared with an export. Infrared `.sp` files were only tried with made-up ones |
| DataMax `.SPC` from SPEX and Jobin Yvon fluorometers | OpenReadout, and Quantaplot for the settings | 48 files open with their kind and excitation. Values not compared with an export |
| HORIBA (IBH) decay text files, with the prompt if it is in the file | Quantaplot | Opened on 18 real files |
| Origin projects `.opj`, `.opju` | Quantaplot | 296 real projects, from Origin 7.5 to 2019. 292 open, with 67,712 traces, and the other 4 hold nothing to plot. In 167 of them, 3,824 traces could be paired with the instrument's own file: 3,810 agree at every point, to 0.04% of the range, and in 14 the project itself holds other numbers. A project saved in both formats gives the same 253 traces |
| Excel `.xlsx`, `.xlsm` | Quantaplot | 170 real `.xlsx` workbooks. The 862,387 cells agree with openpyxl. `.xlsm` is the same format, but no real one was tried |
| Excel 97 to 2003 `.xls` | Quantaplot | 73 real workbooks. The 1,940,680 cells agree with xlrd |
| Chromeleon archives `.cmbx` and its text exports | OpenReadout and Quantaplot | 14 real archives open. For 6 of their runs there is an export by Chromeleon too, and all 55,440 readings agree |
| Agilent ChemStation and OpenLab: `.D` folders with `.ch`, `.uv` and `.ms`, and `.dx` | OpenReadout and Quantaplot | 53 real `.ch`, `.uv` and `.ms` files and 5 `.dx` open. Areas agree with the instrument's own in the files that have them |
| Shimadzu LabSolutions `.lcd`, `.gcd`, `.qgd` and text exports | OpenReadout and Quantaplot | 17 real files open. Another 6, from mass spectrometers that watched chosen ions, don't yet. In one file, 18,000 readings could be compared with an export, and are the same but for a constant factor |
| Waters Empower `.arw` | Quantaplot | 24 real files open |
| Chromatograms in the AIA (ANDI) format, `.cdf` | OpenReadout and Quantaplot | 32 real files open |
| BioLogic EC-Lab `.mpr` and its text export `.mpt` | OpenReadout and Quantaplot | 32 real `.mpr` and 30 real `.mpt` files open, with voltammograms, held potentials and currents, and impedances. 19 recordings were saved both ways, and their 20,424 readings agree. One other, with a single reading, doesn't open |
| Gamry `.dta` | OpenReadout and Quantaplot | 7 real files open |
| Autolab `.nox`, from NOVA 1 | Quantaplot | 77 real recordings open. For 64 of them there is a text export by NOVA too, and all readings agree. Files with nothing but raw readings don't open, and none from NOVA 2 was tried |
| LabVIEW measurement files `.lvm` | Quantaplot | 9 real files open, from the examples of the [lvm_read package](https://github.com/ladisk/lvm_read) |
| NETZSCH `.ngb-sd7`, `.ngb-ss3` and others of this kind | OpenReadout and Quantaplot | 23 real files open, from DSC, TGA and instruments that do both. For 19 curves there is an export by Proteus too. The heat flows agree to about 0.002 W/g. Sharp peaks differ more, because the export corrects for the time that the sensor lags behind. Files in the older format don't open |
| TA Instruments TRIOS `.tri` | OpenReadout and Quantaplot | 7 real files open. 2 of them were exported too, and agree to 0.0003 W/g. Files of old versions don't open, and neither did the one run with a modulated temperature that I tried |
| TA Universal Analysis `.001` | OpenReadout and Quantaplot | 6 real files open. For 5 of them there is an export, and it agrees |
| Text exports of PerkinElmer Pyris, Mettler Toledo STARe, NETZSCH Proteus and TA, and workbooks of NETZSCH and TA | Quantaplot | 44 real ones open: 3 from Pyris, 3 from STARe, 24 from NETZSCH and 14 from TA. Those from Pyris are all TGA. **If you have a DSC export from Pyris, please check it, and tell me how it went** |
| Malvern Zetasizer Nano `.dts` | Quantaplot | 20 real files open, with sizes, correlograms and zeta potentials. Where they were exported too, the numbers agree |
| Zetasizer Pro and Ultra `.zmes` | Quantaplot | 2 real files open, both with sizes. **If you have one with zeta potentials, please check it, and tell me how it went** |
| Exports of the Zetasizer program as text, CSV or `.xlsx`, and distributions copied from it | Quantaplot | 19 real exports open, 4 of them with the curves, and 8 copied distributions |
| Anton Paar Litesizer workbooks (Kalliope) | Quantaplot | 39 real ones open, with sizes, correlograms and zeta potentials |
| Micromeritics sample files `.smp` | Quantaplot | 10 real files open, of an ASAP 2020 and a TriStar II Plus. For 9 of them there is a report. 8 agree to 6 digits or more. The other was saved before the free space of the tube was typed in, and you are told so |
| Quantachrome `.qps`, of a NOVA, an Autosorb or a Quadrasorb | Quantaplot | 24 real files open. 5 of them were exported too, and agree within 0.0004% |
| Adsorption information files `.aif`, and isotherms as `.json` from the [database of NIST](https://adsorption.nist.gov/) and from pyGAPS | Quantaplot | 14 real files of the first kind open, one of the second, and 30 of the third |
| Reports and tables of gas adsorption as workbooks, CSV or text, from Micromeritics, Quantachrome, BELSORP, 3P, Anton Paar Kaomi and Hiden | Quantaplot | 32 real ones open. 7 were also read with [another program](https://github.com/AIF-development-team/adsorption-file-parser), and give the same numbers |
| CSV and text with columns of numbers, or cells pasted from a spreadsheet. A curve that runs back, such as a voltammogram, a hysteresis loop or an isotherm, keeps both its ways | Quantaplot | Automated tests |
| Tables with names down the first column, for bar charts, from the same files | Quantaplot | Automated tests |
| 3D scans of excitation and emission as text or CSV, from HORIBA (Aqualog, FluoroMax), Hitachi F-7000, Agilent Cary Eclipse and Shimadzu, or any table with the wavelengths across the top | Quantaplot | One real file of each opens, from the examples of the [eemR package](https://github.com/PMassicotte/eemR). Shimadzu's doesn't hold the excitation wavelengths, so you type the first and the step |
| Gatan DigitalMicrograph `.dm3`, `.dm4` | Quantaplot | 172 real pictures. Every pixel and every scale agrees with RosettaSciIO |
| TIA (FEI) `.ser`, with the settings from the `.emi` beside it | Quantaplot | 27 real pictures agree with RosettaSciIO in the same way. 13 files of EDX spectra open |
| TIFF pictures | Quantaplot | 170 real ones agree with tifffile. The scale is read from Zeiss, Tescan, Olympus, AMT and ImageJ files, tried on 135 real ones; 72 of those could be compared with RosettaSciIO, and agree. For FEI/Thermo, Gatan and OME files, and the `.txt` files that Hitachi and JEOL microscopes save beside a picture, it was only tried with made-up ones |
| MRC `.mrc`, EMSA `.msa` spectra | Quantaplot | Only tried with made-up ones |
| PNG, JPEG, BMP, GIF, WebP | The browser | Automated tests. They have no scale, so draw along the printed bar |
| Bruker NanoScope AFM files, `.spm` and `.001` | Quantaplot | 4 real files open. 9 channels of 2 of them agree with [AFMReader](https://github.com/AFM-SPM/AFMReader) and [pySPM](https://github.com/scholi/pySPM). The other 2 are from an older version of the program. AFMReader couldn't open them, and they look right |
| Asylum Research AFM files, `.ibw` | Quantaplot | 1 real file. Its heights agree with AFMReader, forwards and backwards |
| JPK `.jpk` and `.jpk-qi-image` | Quantaplot | 2 real files. 7 channels agree with AFMReader |
| Nanosurf `.nid` | Quantaplot | 5 real files. 13 channels of 4 of them agree with [NSFopen](https://pypi.org/project/NSFopen/), Nanosurf's own reader |
| Nanonis `.sxm` (AFM and STM) | Quantaplot | 2 real files. All 10 channels agree with [nanonispy](https://github.com/underchemist/nanonispy) |
| WSxM `.stp` and `.top`, Gwyddion `.gwy` | Quantaplot | 4 and 1 real files. All 12 channels agree with AFMReader and [gwyfile](https://github.com/tuxu/gwyfile) |
| Gwyddion's simple format, `.gsf` | Quantaplot | Only tried with made-up ones |
| NT-MDT `.mdt` | Quantaplot | 6 real files open. One has the newer kind of frame, and agrees with [PyMDT](https://github.com/symartin/PyMDT). The other five look right, but I had no other program to compare them with |
| Park Systems `.tiff` | Quantaplot | Only tried with a made-up one, laid out after a description of the format. **If you have a real one, please check it, and tell me how it went** |
| Bruker NMR folders (`fid`, `1r`) | Quantaplot | 15 real experiments. The 442,368 points of TopSpin's spectra agree with a separate reader in Python |
| Bruker 2D NMR and DOSY folders (`ser`, `2rr`) | Quantaplot | 10 real 2D experiments on three samples, and one real DOSY experiment, open. Where there are proton and carbon spectra of the same sample, the peaks match them |
| Varian and Agilent NMR folders (`fid` with `procpar`) | Quantaplot | 2 real 1D and 3 real 2D experiments on one sample |
| JEOL `.jdf` | Quantaplot | 5 real 1D files (proton, carbon, fluorine, phosphorus) and 3 real 2D files |
| NMR as JCAMP-DX, `.dx` and `.jdx` | Quantaplot | 4 real 2D files. Those with one spectrum were only tried with made-up ones |
| TopSpin's text export, or two columns in ppm | Quantaplot | Only tried with made-up ones. **If you have a real one of any of these NMR files, please check it against the spectrometer's own software, and tell me how it went** |
| Bruker and Siemens diffraction, `.uxd` and `.raw` (RAW1.01) | Quantaplot | 5 real `.uxd` files open. 2 of them were saved as `.raw` too, and hold the same numbers |
| Other diffraction files: Bruker `.brml` and other kinds of `.raw`, PANalytical `.xrdml`, Philips `.udf` and `.rd`, Rigaku `.ras`, `.rasx` and `.asc` | Quantaplot | Only tried with made-up ones, laid out after descriptions of the formats. **If you have a real one, please check it against an export, and tell me how it went** |
| Diffraction as `.xy`, `.xye` or other text | Quantaplot | Automated tests, and traces in 3 real Origin projects |
| Crystal structures, `.cif` | Quantaplot | 68 of 68 give the same atoms as GEMMI |
| ChemDraw `.cdx`, `.cdxml` | Quantaplot | 104 real files with 160 molecules. The 133 without typed labels have the same atoms and bonds as in RDKit. The other 27 are drawn with their labels as they stand |
| Molecules as `.mol`, `.sdf` (the first one) or SMILES | OpenChemLib | Automated tests |
| Equations and structures saved here as `.png`, `.svg` or `.docx` | Quantaplot | Automated tests, and after Word had saved the file again |
| JCAMP-DX, Shimadzu, Bruker OPUS, Thermo OMNIC, Renishaw, GRAMS `.spc`, other JASCO `.jws` | OpenReadout | By OpenReadout; not tested here on real files beyond JCAMP-DX. For infrared, `.spa` and OPUS files were only tried with made-up ones |

"Match" means the same number of points, with every value within 1 part in 100,000 of the tallest.

Edinburgh Instruments `.fs` files, Excel `.xlsb` workbooks, Velox `.emd` files and MestReNova `.mnova` documents don't open yet. Export the first as CSV or text, save the second as `.xlsx`, export the third as TIFF, and save the last as JCAMP-DX.

If a file doesn't open or looks wrong, please [open an issue](https://github.com/finnpurcellmilton/quantaplot/issues). A sample file helps, as long as you are free to share it publicly.

## A warning about JASCO g-values

In some JASCO files where the software worked out the g-value, it divided CD by the detector (HT) voltage instead of by absorbance. The result is hundreds of times too small. Quantaplot checks for this and tells you. The g-factor tool works it out again from the absorbance.

## Good to know

- A BET area depends on the range of the fit. Give the range and the value of C with it. For solids with pores narrower than 2 nm, call it an apparent surface area.
- Dry the sample well before gas adsorption, weigh it after that, and have at least some square metres in the tube. Quantaplot can't see from the readings that a sample was wet or its mass wrong.
- BJH gives pores below about 10 nm as 20 to 30% too narrow. The methods from density functional theory (DFT) do better, and Quantaplot doesn't have them.
- The program of a Micromeritics instrument lets you correct the free space of the tube after a run. A `.smp` file has what was saved last, so check its result against the report once.

- Light scattering counts big particles far more than small ones, and sees the ligands and the liquid that move with a particle. Expect larger sizes than from an electron microscope.
- For light scattering, compare Z-averages only between samples with one narrow peak. If the polydispersity index is above about 0.5, take the size as a rough guide.
- A distribution by volume or number is calculated from the one by intensity, with the refractive index that was typed for the particles. Show the one by intensity too.
- A zeta potential belongs to one pH and one concentration of salt. Give both, and the equation that was used.

- PerkinElmer's own DSC and TGA files (`.ds8d`, `.tg8d` and the like) don't open. In Pyris, export the run as text, and open that.
- A first heating shows what was done to a sample before, and a second one shows the material. Compare samples by the same one.
- Where a DSC peak begins and ends is a choice, above all for broad melting. Look at the line under it, and use the same limits for all samples.
- The heat of melting of a perfect crystal comes from the literature, which has several values for most polymers. Compare crystallinities only where the same one was used.
- Steps and peaks move to higher temperatures when you heat faster. Give the rate with every temperature. The methods text does.
- A balance tells how much left, and not what. Check the molecules that Quantaplot suggests with infrared or mass spectra of the gas.

- Peaks of a voltammogram lie further apart when the solution has a resistance. Record ferrocene in the same cell: what its peaks have above 59 mV comes from the resistance, and not from your molecule.
- A half-wave potential is only as good as the reference electrode. A silver wire drifts, so measure ferrocene in the same solution and give potentials against it.
- The potential of an Hg/HgO electrode depends on the hydroxide in it: 0.108 V against SHE in 1 M NaOH and 0.105 V in 1 M KOH, as [measured and calculated](https://doi.org/10.1021/acscatal.2c05655). Many papers use 0.098 or 0.14 V, which moves their overpotentials by as much as 32 mV. Say which value you used.
- If a file doesn't say what the current is in, choose the unit in the list. Without it there are no areas, resistances or efficiencies.

- Where one area ends is a choice, and programs choose differently. Use one program and one setting for all runs of a calibration, and look at the lines under small peaks.
- A plate number describes the column only if the mobile phase, or the temperature of a GC, stayed the same during the run.
- Runs from a mass spectrometer open as the total of all ions. Those that only watched chosen ions (SIM or MRM) don't open yet, except as text.

- Some PerkinElmer fluorescence files don't say whether a scan is emission or excitation. They open as emission; change it in the list if that's wrong, because only emission is rescaled in energy.
- From an Origin project you get the numbers, the names and which traces belong together. Where no column holds X, as after importing a scan, it comes from the start and step that Origin keeps for the column. Colours, fonts, fitted curves drawn as functions, and matrices stay behind. Projects from versions after 2019 haven't been tried.
- In a workbook, X is the column that Excel's own chart uses, or else the first column of a table. Put a heading over each column and it becomes the name of the trace.
- The scale in a microscope's files is often a few percent off, and always in the same direction. Check it with a known lattice or grating before you compare sizes with those of others.
- The rim of a round particle is thin and faint, so where its edge is depends on its shape. Quantaplot reads the shape from how the edges fade. In small or blurred pictures it can't, and says how uncertain that makes the sizes. If you know whether the particles are round or flat, choose it.
- An AFM's height scale is only as good as its last calibration, and errors of a few percent are common. Measure a step or grating of known height now and then.
- Take the size of round particles from their height in an AFM image, never from their width. The tip adds 5 to 20 nm to the width.
- The first layer of a flake often measures 0.3 to 1 nm more than its thickness, because water lies under it. Steps from one layer to the next don't have this error.
- Compare the roughness of two AFM images only if they are of the same size and have the same number of points.
- Levelling line by line can put a line at the wrong height if a flake covers nearly all of it. Look for streaks beside wide things.
- Force curves can't be opened yet, and neither can AFM files in HDF5 (`.nhf`, `.h5-jpk`, `.ardf`). Save those images as `.gwy` with [Gwyddion](https://gwyddion.net), which is free.
- Piles and overlapping particles need a person. Look at the outlines before you use the numbers.
- In crowded or grainy micrographs, trust the mean diameter more than the spread. A single outline can easily be 20% off there, which makes the standard deviation larger than it is.
- Many crystals have nearly the same diffraction pattern, above all when they are small. Zinc blende CdSe, InAs and ZnTe can't be told apart by it. What went into the sample has to decide.
- A crystallite size from diffraction isn't a particle size. A particle can hold several crystals, large ones count for more, and strain and faults widen peaks as well. K = 0.9 is the usual choice in Scherrer's equation; for the diameter of spheres it is 1.07, which makes the size 19% larger. Say in your paper which one you used.
- Diffractometers widen peaks themselves, by about 0.1°. For crystals over 15 nm this matters, so measure a standard such as LaB₆ or silicon and type in its width.
- Dots under about 5 nm have few planes, and their cells come out about 0.1% wrong whatever the error bar says. Dots that mix zinc blende and wurtzite layers fit neither crystal well, and Quantaplot doesn't model such faults.
- An NMR area is right only if the sample had time to recover between two pulses, at least five times its longest T1. Quantaplot reads the time from the file and tells you when it was short. For amounts, set it to 30 to 60 s before you measure.
- Numbers of H next to a wide signal, such as a ligand on a quantum dot, depend on where you say that it ends. Mark it again by dragging if you don't agree.
- A septet can look like a sextet, because its outer lines are 20 times lower than the middle one. Type the pattern that you know it is.
- Signals that couple strongly, such as those of many aromatic rings, lean and have extra lines. No simple pattern fits these, and they are listed as m.
- Carbon spectra are listed without areas, because those don't tell how many carbons there are.
- Series of spectra that measure T1 or T2, J-resolved and 3D spectra, and DOSY from Varian and JEOL spectrometers don't open yet. 2D spectra recorded with only a part of the waits (NUS) open if TopSpin's finished spectrum is in the folder.
- Which sign is that of the CH₂ groups in an edited HSQC is judged from where such groups usually are. Check it with a peak that you know. One tick turns the signs round.
- HMBC spectra are shown without signs. They can also hold pairs over one bond, as two peaks 120 to 170 Hz apart.
- A diffusion coefficient is only as good as the calibration of the gradients and the temperature. Convection in the tube makes it too high.
- Where the signals of two molecules overlap, the coefficient lies between theirs. Use a signal that stands alone.
- The diameter from diffusion includes ligands and the solvent that moves along, so for quantum dots it is larger than that from a micrograph.
- Copper is assumed where a file doesn't name its X-rays. A menu in the list lets you correct that.
- Several crystals often fit the same spacings. Choose the one that your sample can be, and don't take the list as proof.
- The elements tool suggests what could give each peak. It gives no amounts, and some elements share lines. Copper and carbon usually come from the grid.
- For a picture from a Hitachi or JEOL microscope, open the `.txt` file that was saved with it at the same time.
- Work with micrographs or 2D NMR spectra is saved with all of their data, so the file can be large.
- Work saved with version 0.6.0 opens as before. If 0.6.0 opens a figure with several panels, it shows only the one that was on screen.
- A saved work file (`.quantaplot`) is text and holds your data, so share it as you would share the data.
- Work that you haven't saved is kept in your browser, on this computer, and offered when you open the page again. It is thrown away after a week, or once you save the work to a file. On a computer that others use, untick "Keep unsaved work in this browser" under "Save the work", which also removes what is there. The offer itself has a button that does the same. This is a safety net and no archive: clearing the browser's data removes it, so save what matters.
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
- A smooth baseline doesn't know what is a band and what isn't. Give it the width of the widest band, and look at the curve with "Plot what was taken off". Too small a width eats into broad bands. In absorption spectra of quantum dots it would take away real absorption, so take scattered light off instead.
- Very narrow bands, only two or three readings wide, can be taken for spikes. The page says where each spike was, so look there.
- Scattered light is fitted at long wavelengths and is a guess at short ones. If something still absorbs in the range you give, too much is taken off. An instrument whose zero is off looks the same as particles that scatter all colours alike.
- The correction for the inner filter effect is for a cell lit from the side, with emission seen from its middle. It holds up to an absorbance of about 1.5 for both wavelengths together, and a dilute sample is always better.
- Emission in a sphere is corrected for the detector only if you or your instrument did so. The line of excitation must not be cut off at its top, and the page warns you if it is.
- Sizing curves hold for bare dots of one material. A shell, an alloy, charge or strong coupling between dots moves the band. A paper should say which curve was used: for CdSe that absorbs at 550 nm, they give 3.0 to 3.9 nm.
- The absorption coefficient for CdSe after Jasieniak and co-workers was taken from a program that quotes the paper, because the paper itself couldn't be opened. A note says so where it is used. The other curves and coefficients were read in the papers, except the size curve of the same paper, which three later works quote alike.
- For quenching, correct for the light that the quencher absorbs itself. A straight Stern–Volmer plot doesn't tell whether quenching happens on contact or in a complex; lifetimes do.
- The Förster distance takes 2/3 for the orientation factor, which holds for dyes that turn freely. In dots the donor isn't a point, so distances near the dot's own radius are only a guide.
- Text files may have marks between the thousands (1,234.5 or 1.234,5), words where a reading is missing (nan, OVER, <0.001), remarks between the rows and several tables. You are told below the trace what was left out, and how a number was read that can mean two things, such as 1,234.
- Tables with fewer than 12 rows are usually read as tables of points and not as spectra. Correct it in the list if that's wrong.
- Spectra become one scan when at least five in a file have a wavelength in their names, such as "ex 350 nm". "Treat them one by one" undoes that.
- Between two spectra of a map, heights are straight lines. A maximum in the excitation is only as good as the steps you measured in.
- A dark sample absorbs its own light, which moves and lowers the maxima of a map. Quantaplot corrects single spectra for this, but not maps, so dilute until the absorbance is below about 0.1.
- A surface in 3D hides what is behind it, and heights are hard to read off. Use the map for reading, and 3D for the impression.
- Bars start at zero, because their length is what people compare. If you cut the axis, a note says so. Points don't have this problem.
- Error bars mean different things, and a standard error is always shorter than a standard deviation. Say which one you show. With two or three measurements, a 95% confidence interval is very long, and that is honest.
- In a table of names, a comma between digits is a decimal comma, unless every one of them could mark thousands.
- "PDF" opens the print window of your browser. Choose "Save as PDF" there. The page has the size of the figure, and its text stays text. Safari may put it on a larger page.
- With two vertical axes, only the heights on the same axis can be compared. Where two curves cross then depends on the scales and means nothing.
- The column widths in the "Size" menu are those that the publishers asked for in December 2026, as far as I could find them. Journals differ, so check the guide of yours.
- A note keeps its height on the paper when you scale the traces in another way. Check the arrows after normalising.
- Looks are kept in your browser on this computer. Clearing the browser's data removes them.
- The peak list and the Tauc range are suggestions. Look at the plot and choose for yourself.
- A quantum yield needs both emission spectra measured with the same excitation wavelength, slits and detector settings, and corrected for the detector's response. Quantaplot can't tell whether your instrument did that. If it didn't, do it under "Prepare the data".
- For lifetimes, open the raw counts. Normalised decays can be fitted, but their error bars mean nothing.
- Name the instrument response file with "IRF" or "prompt" and it is recognised. Otherwise, set its kind in the list.
- Read the methods text before you use it. The settings in it are those stored in the file, and only you know whether the rest is true of your experiment.
- To describe a measurement, press "Add it to the methods text" under its working.
- For a label such as CO2H in a structure, use the "Abc" tool, or press Enter over an atom. Structures with R groups or labels of your own have no formula, because the atoms aren't known.
- A balanced equation can still be wrong. Only atoms and charges are counted.
- Word makes pasted pictures coarser when it saves (220 dpi). This happens to schemes that are pasted with a number beside them. For print, use "Save all as a Word file", where they stay sharp.
- Word has no equilibrium arrow with one side shorter, so its own equations show ⇌. Pictures show it as drawn.
- Only pictures and Word files that were saved here open as equations. Pictures from ChemDraw don't, so open the ChemDraw file itself. You get its structures, and not its arrows and text.
- Molecules with bridges or cages can come out badly laid out from SMILES. Move the atoms, or open a drawing of them.
- Write `CuInS_{2}` for a subscript and `cm^{-1}` for a superscript, in names, titles and notes.

## What's next

Tools for impedance could come next, and so could force curves from an AFM, or series of NMR spectra, for T1 and T2 or for following a reaction. That depends on what people need, so please [ask](https://github.com/finnpurcellmilton/quantaplot/issues).

## For developers

```bash
npm install
npm run dev      # work on it
npm test         # unit tests
npm run build    # make the page in dist/
npm run smoke    # drive the built page in Chrome
```

`src/core` has the science and the drawing, with no browser code. `src/readers` turns files into spectra and pictures. `src/ui` is the page.

To compare the readers with exports from your own instrument, put pairs such as `a.jws` and `a.txt` in a folder and run `npm test` with `QUANTAPLOT_PAIRS` set to its path.

## Credits

Quantaplot is made by [Finn Purcell-Milton](https://orcid.org/0000-0002-3591-9477). Most of the code was written with Claude Code, Anthropic's coding agent. Most instrument formats are read by [OpenReadout](https://github.com/openreadout/openreadout), and Spectragryph was the inspiration. Molecules are read and edited with [OpenChemLib](https://github.com/cheminfo/openchemlib-js), and the ones in the list come from [PubChem](https://pubchem.ncbi.nlm.nih.gov). The Origin, Excel and ChemDraw readers were written for Quantaplot, from real files, [Microsoft's](https://learn.microsoft.com/openspecs/office_file_formats/ms-xls/) and [CambridgeSoft's](https://iupac.github.io/IUPAC-FAIRSpec/cdx_sdk/) descriptions of their formats, and I. Radulov's finding of [how Origin packs its numbers](https://github.com/iliya-radulov/origin_data_rescue). The micrograph readers were written for it too, and checked against [RosettaSciIO](https://github.com/hyperspy/rosettasciio) and [tifffile](https://github.com/cgohlke/tifffile). So were those for diffraction, after the notes of other open readers, and the calculated patterns were checked against [pymatgen](https://pymatgen.org) and [GEMMI](https://gemmi.readthedocs.io). The NMR readers follow the layouts that [nmrglue](https://www.nmrglue.com) and the makers describe. They were tried on openly licensed data: the collections of [Bruker](https://github.com/cheminfo/bruker-data-test), [JEOL](https://github.com/cheminfo/jeol-data-test) and [JCAMP-DX](https://github.com/cheminfo/jcamp-data-test) files of the cheminfo project, and spectra from [Schmidt](https://doi.org/10.5281/zenodo.17963035), [Brannon and others](https://doi.org/10.5281/zenodo.4694912) and [Cabral](https://doi.org/10.5281/zenodo.16423019). The equations of diffusion are those of [Stejskal and Tanner (1965)](https://doi.org/10.1063/1.1695690) and [Sinnaeve (2012)](https://doi.org/10.1002/cmr.a.21223). The shifts of solvents and impurities are from the papers named above, and from [Babij and others (2016)](https://doi.org/10.1021/acs.oprd.5b00417) for two alcohols in methanol. Crystal structures come from the [Crystallography Open Database](https://www.crystallography.net).

The scales of colour are those of [Matplotlib](https://matplotlib.org/) and [ColorBrewer](https://colorbrewer2.org/).

MIT licence. OpenReadout is included under its own [MIT licence](public/vendor/openreadout/README.md), and OpenChemLib under its [BSD licence](public/vendor/openchemlib/LICENSE).
