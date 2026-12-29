# NMR

[Guide](README.md) · [How do I …?](how-do-i.md) · [Open Quantaplot](https://finnpurcellmilton.github.io/quantaplot/)

## One-dimensional spectra

![A figure of three panels from simulated data: a proton spectrum of ethyl 4-aminobenzoate with its structure, the signals named and their integrals underneath, its carbon spectrum with the shifts over the peaks, and proton spectra of a ligand, free, on quantum dots, and as a mixture of both](nmr.png)

Press "Open a folder" and choose the folder of your sample. All the experiments in it open together, proton, carbon, fluorine or phosphorus. You can also drop folders on the page.

- **Process the spectrum.** You can start from the recorded signal (FID) or from the spectrum that the spectrometer's software made. The phase and the baseline are corrected for you, and sliders let you change the phase by hand. Line broadening and zero filling are there too.
- **Referencing (0 ppm).** If the solvent isn't where it belongs, you are told, and one button moves the spectrum, or sets each of several to its own solvent, as for a titration. The solvent is recognised by its shift and its multiplicity, such as the five lines of DMSO-d₅. If only one line could be the solvent and nothing else confirms it, you are asked to check that it isn't from your sample. The values are those of [Fulmer and others (2010)](https://doi.org/10.1021/om100106e), and for solvents that aren't in there, such as DMF-d₇, pyridine-d₅ and cyclohexane-d₁₂, those of a [chart of Cambridge Isotope Laboratories](https://nmr.chem.ucsb.edu/docs/nmrchart.pdf). In D₂O the line of water moves by 0.01 ppm for each degree, so its place follows from the temperature in the file, after [Gottlieb and others (1997)](https://doi.org/10.1021/jo971176v). DSS or TSP count more than water where one of them is in the tube.
- **Signals.** Each gets its shift, its multiplicity (d, t, q, dd and so on) with the coupling constants, and its integral. The solvent, water and TMS are recognised and left out. The numbers of H are a guess at first: type the right one for a signal that you are sure of, and the others follow. If the structure of your compound is on the figure, with one proton spectrum, they follow from its formula, and you are told how many of its H are counted. Change a multiplicity, name what a signal comes from, or drag across the plot to mark one that was missed. Signals of less than half an H, which can be impurities or side bands, aren't counted until you tick them, and the weakest are in a list of their own. If the magnet was badly shimmed, so that every line is double, that of the solvent too, the list leaves this splitting out and says so.
- **The list for your paper.** It is written while you work, such as ¹H NMR (400 MHz, CDCl₃) δ 4.31 (q, *J* = 7.1 Hz, 2H), 1.36 (t, *J* = 7.1 Hz, 3H), and goes to Word with one button.
- **Impurities.** Common ones whose known peaks are all there are listed, after [Gottlieb and others (1997)](https://doi.org/10.1021/jo971176v) and [Fulmer and others (2010)](https://doi.org/10.1021/om100106e). There are lists for CDCl₃, CD₂Cl₂, C₆D₆, toluene-d₈, chlorobenzene-d₅, THF-d₈, acetone-d₆, CD₃CN, DMSO-d₆, CD₃OD, trifluoroethanol-d₃ and D₂O. For another solvent you are told that there is none.
- **Quantitative NMR.** From a weighed standard in the tube, you get the concentration of your compound or ligand, how many there are for each quantum dot, or the purity of a solid.
- **On the figure.** Integrals, with or without their curves, shifts over the peaks, assignments and structures. "Taller peaks" brings out small signals, and stays off the spectrum above.

## Two-dimensional spectra

![A figure of four panels from simulated data: HSQC and HMBC spectra of ethyl 4-aminobenzoate over each other, with the proton and carbon spectra along the edges; its COSY spectrum; a DOSY map with a line for chloroform, the ester and a polymer; and the decays of three signals with their fits](nmr2d.png)

COSY, TOCSY, NOESY, ROESY, HSQC, HMQC, HMBC, H2BC and HSQC-TOCSY experiments open from the same folder as the rest of your sample.

- **Process the 2D spectrum.** The phases are corrected for you along both axes, and sliders change them. You can also use the spectrum that the spectrometer's software made. One slider sets the lowest contour.
- **Spectra along the edges.** The proton and carbon spectra that belong to the map are found among those you opened. If the map is a little off beside them, you are told, and one button lines it up.
- **Two maps over each other,** such as HSQC and HMBC, each in its own colour. In an edited HSQC, CH₂ groups have a colour of their own.
- **Which shifts belong together.** You get a table of all peaks and a line for your paper, such as δH/δC 4.31/60.3 (CH₂). Click a peak on the map to write its shifts or a name beside it. Names that you typed for the signals of the spectra along the edges are filled in, as in H-3/C-3.

## Diffusion (DOSY)

- **A coefficient for each signal,** with its error, from the Stejskal–Tanner equation. The kind of pulses, their lengths and the gradients are read from the file, and you can correct them.
- **Which signals belong to one molecule.** Signals with the same coefficient are put together. Give each molecule a name, and it goes on the map.
- **How large it is.** You get the diameter of a ball that moves as fast (Stokes and Einstein). For small molecules in one of nine solvents there is also an estimate of the molar mass, after [Evans and others (2018)](https://doi.org/10.1021/acs.analchem.7b05032).
- **Free and bound ligand.** Where a signal comes from both, tick "Two kinds", and you get both coefficients and the share of the slow one, with its error. The page tells you where one coefficient isn't enough.
- **Calibration.** Choose a signal whose coefficient you know, and the gradients are corrected by it. In D₂O the page compares HDO with its known value by itself, and tells you when the two are apart.
- **The decays** can be plotted with their fits, to see whether one coefficient is enough.

## Good to know

- An NMR integral is right only if the sample had time to recover between two pulses, at least five times its longest T1. Quantaplot reads the time from the file and tells you when it was short. For quantitative NMR, set it to 30 to 60 s before you measure.
- Where narrow lines of free ligands stand on the side of the broad signal of bound ones, both are counted together as one signal, "br". Elsewhere, numbers of H next to a wide signal depend on where you say that it ends. Mark it again by dragging if you don't agree. "Quantitative NMR" tells you when a part of the signal that you chose lies outside its ends.
- The hydrogen of an acid, an OH or an NH can be 100 to 1000 Hz wide. It then has an integral but hardly any height, and you may not see it. Quantaplot looks for such signals by their integral and tells you where one is and how many H it stands for. Tick it to count it.
- A spectrum opens with the part of the axis that has signals in it. The line under the figure says how much more was recorded, and a double-click shows it.
- The foot of a very tall or wide line, such as that of water, can lie under the signals beside it. It is subtracted from them, and the working of each signal says how much that was.
- A septet can look like a sextet, because its outer lines are 20 times lower than the middle one. Type the multiplicity that you know it has.
- Signals that couple strongly, such as those of many aromatic rings, lean and have extra lines. No simple multiplicity fits these, and they are listed as m.
- Carbon spectra are listed without integrals, because those don't tell how many carbons there are.
- Series of spectra that measure T1 or T2, J-resolved and 3D spectra, and DOSY from Varian and JEOL spectrometers don't open yet. 2D spectra recorded with non-uniform sampling (NUS) open if TopSpin's finished spectrum is in the folder.
- Which sign is that of the CH₂ groups in an edited HSQC is judged from where such groups usually are. Check it with a peak that you know. One tick inverts all signs.
- Strong peaks in an edited HSQC often leave a weak trace of the other sign right beside them. Such a peak is listed as "unclear", without a group, and the working names it. Leave it out of the report if it isn't real.
- A strong signal can leave weak ripples along its row and its column of a 2D map. Peaks that can be such ripples are in a list of their own, and are reported only if you tick them.
- A signal of your compound can lie where water, TMS or the solvent usually is. If a signal there is too large for those, you are told, so that you can count it.
- The more water there is in DMSO, acetone or acetonitrile, the higher its line moves, from 3.33 ppm in dry DMSO to 3.6 ppm and more. A single line above the usual place that is far larger than your signals is taken for water, and you are told. A small one is counted, and you are asked to check it.
- Hydrogens that aren't on a carbon can leave signals at the ends of the carbon axis of an HSQC or HMQC spectrum, with noise beside them. Peaks there that can't be told from these are marked "Noise?", have no group, and aren't reported unless you tick them. If you expect a real group within about 10 ppm of an end, look at the map, and record a wider range of shifts if you can. A peak exactly on the edge of a map isn't listed at all.
- HMBC spectra are shown without signs. They can also hold pairs over one bond, as two peaks 120 to 170 Hz apart. If the HSQC spectrum of the sample is on the same tab, such peaks are marked "One bond?", and are reported only if you tick them.
- A diffusion coefficient is only as good as the calibration of the gradients and the temperature. Convection in the tube makes it too high.
- Where the signals of two molecules overlap, the coefficient lies between theirs. Use a signal that stands alone.
- The diameter from diffusion includes ligands and the solvent that moves along, so for quantum dots it is larger than that from a micrograph.
