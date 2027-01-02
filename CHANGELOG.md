# Changelog

## Unreleased

**Tried on real files.** More than 200 files that other projects have made public were opened, of formats that had mostly been tried with made-up ones. Where another program could read them too, the numbers were compared. Most formats agree. What was wrong is below, and [the evidence for each format](docs/formats.md) is in the guide.

**For every chemistry lab.** The page began with quantum dots, and it showed. Now it begins with what every lab measures. All that is there for quantum dots is still there.

- **Say what you work on:** dyes, metal complexes, MOFs and zeolites, semiconductors or quantum dots, on the start page or under "More tools". The tools for it then stand with the others. Without a tick, the six tools that only some fields need are folded away under "More tools". Four of them come out by themselves when your data ask for them: "Quantum yield" with an emission spectrum, "Stokes shift" once there is an absorption spectrum too, "Band gap" with a diffuse reflectance spectrum and "g-factor" with a CD spectrum. "Dot size" and "Energy transfer" wait for a tick or a press. Your browser remembers the choice. No number depends on it. [More about it](docs/areas.md).
- **If you work on quantum dots,** tick that once, and all tools are where they were.
- "Quantum dots in the tube" in "Quantitative NMR" is now "Particles in the tube", as it counts the ligands on any kind of particle. Saved work keeps what was typed there.
- Most of the simulated data are of other samples now, or have neutral names. The example for powder diffraction is titania as it was made and after heating, where anatase turns into rutile.

**Corrected**

- **Bruker `.brml` files that also hold places in reciprocal space,** as those of high-resolution diffraction and reflectivity do. One of these places was plotted in place of the counts: a curve between −0.14 and −0.13, or a flat line at 0. Open such files again, as saved work holds the wrong numbers. Patterns of powders were read rightly.
- **Scans of another angle than 2θ.** A rocking curve in a `.brml` file, or a scan of ω or φ in a Rigaku `.rasx` file, was shown as a pattern against 2θ, or refused. Now the axis has the name of the angle that was turned.
- **Counts per second in `.rasx` files** were called counts. The time for each step is read from these files now too.
- **Angles at the end of a long scan,** in `.raw` files of Bruker. The step was rounded to five digits, so the last angles could be wrong, by 0.0005° in a real file and by up to about 0.003° with a finer step.
- **A number and its ± in a legend** stay on one line. A long name could be broken between them.
- **Rigaku `.ras` files that give 0 for the attenuator.** All their counts became 0.

**New**

- **Tafel slopes and overpotentials of catalysts,** under "Tafel slope" in the tools for voltammograms. The page finds the straight part of the plot, says how much the slope changes along it, leaves out the oxidation of nickel before it, and draws several catalysts together. [More about it](docs/electrochemistry.md#tafel-slopes).
- **Batteries.** Files of Neware, Maccor, Landt, PEC, Arbin, BaSyTec, Novonix and BioLogic open as one recording, and no longer as a trace for each column. "Battery cycles" in the tools gives the capacity of the cell, of each gram or of each cm², the coulombic efficiency and the capacity retention, and draws the voltage against the capacity, or the capacity and the efficiency of every cycle. [More about it](docs/electrochemistry.md#batteries).
- **Quantaplot opens without the internet,** if you ask for it. Press "Keep Quantaplot on this computer" on the page that you see before you open a file. You can also install it with the menu of the browser. [More about it](docs/figures.md#without-the-internet).
- **Maps of reciprocal space** in `.brml` files, which were refused. Each scan is a trace.
- **Newer Bruker `.raw` files that keep a second number beside each reading,** which were refused.
- **Spectra in a group of Thermo OMNIC** (`.spg`) have their titles. All had the name of the file.
- **Bruker OPUS and Thermo OMNIC files show the finished spectrum at first.** The interferograms and the light with and without the sample are in the list, without a tick.

## 0.36.0 (30 December 2026)

**A new look.** The whole page is laid out anew, by day and in the dark, on a wide screen and on a phone. Nothing was taken away. Files open as before, saved work too, and no number has changed.

- **Everything has its place.** What you can put on the figure is on the left: files, bar charts, text, arrows, lines and structures, and beside them the list of traces. What you can do with it is on the right: the tools, the settings and the buttons to save.
- **The figure is larger** in most windows, on a wide screen by a third. The size that it has in print stands under it.
- **Every tool has an icon,** and stays in its place when you choose another one.
- **The start page shows what it opens,** with a small plot for each kind of data, the instruments, and an example to try.
- **Tables fit** in half a window and on a phone, where many of them had to be pushed sideways.
- **Long names of files** that begin alike are shown in the list and in menus by the part that differs. A menu has the colour of the trace that is chosen in it.

**What stands somewhere else now**

- "Text", "Arrow" and the other notes, "Add a structure" and "+ Bar chart" are on the left. They were above and below the list of traces.
- "Copy the result and working" is under the result, beside "Add it to the methods text". It was under the working.
- "Copy it all for Word" and "Save as a Word file" are above the text for Word. They were at its end.

**Corrected**

- **Long names that differ only in the middle, or in more than one place.** "CdSe dots with a shell of zinc sulfide made at 280 C and washed three times with ethanol" and the same with 310 C could have one name in the legend, beside a third trace, and so could two runs of two batches. Under bars, the part that differs could be cut off. Look again at figures with such names. Now they show where the names differ.
- **"Untick all" beside a figure of several panels.** It emptied the panel that you had worked on last. It isn't there any more.
- **Elements of an XPS survey that isn't on the figure.** Ticking them seemed to do nothing. Now the page says why, and shows the survey with one click.
- **Smaller things.** On a phone, "How to type it" had its explanations outside the window. In a narrow window, a pasted SMILES was cut through in its box. A printed page had a row of buttons over its foot. Two labels with a subscript, such as those of two glass transitions, could touch on the figure. After the text of the figure was made larger, the list of notes still gave the old size for theirs.

## 0.35.0 (29 December 2026)

The whole program was reviewed with Claude, the AI that most of it was written with: its numbers against simulated data and published values, its readers against damaged and unusual files, and the page as students and researchers would use it. **Some results from earlier versions need another look.** They are listed under "Corrected". Saved work is measured anew when you open it, so a number in it can differ from the one that you have written down. But it holds the readings, and not the files: **what was read wrongly from a file is still wrong in saved work, so open the file itself again.** The page says which version the work comes from.

**Tools and settings go by the names that chemists look for,** and each has one name everywhere. So some buttons are called something else than before: "Fit peaks" for XPS, "Identify phases" for diffraction, "Quantitative NMR", "Z-average and PdI", "Legend", "Stack the traces", "Subtract the baseline". Captions and methods for Word are written in the terms of papers, for every kind of measurement, with the symbols of quantities in italics.

**Corrected: absorption, emission and lifetimes.** Look again at

- **quantum yields where the range cuts the emission off** and a straight line between its ends was subtracted. The line took emission for background: 23% came out as 5.4%. Now you see how much it subtracts, and the yield without it.
- **quantum yields of cloudy samples,** and of those whose absorption doesn't come down to zero. Scattered light counted as absorbed light: 17% came out as 9.2%. Now you are told, and see both.
- **quantum yields with the absorbance from a normalised spectrum,** or from one in molar absorption coefficients. The page read it as an absorbance. Now it asks for the measured value. The same holds for energy transfer with a typed concentration.
- **quantum yields for which you had changed the sample.** The absorption of the sample before could stay. Now that of the same sample is chosen with it.
- **quantum yields with limits typed the wrong way round** (95% in place of 11%), from dilutions with one bad cuvette (29% in place of 32%), below 10% (they had too few figures), and against quinine sulfate (27.0% is now 26.8%, with the refractive index of sulfuric acid). Saved work keeps the index that it had.
- **band gaps of traces without a clear edge,** as of many quantum dots. They were 0.6 to 2 eV too high. Such a trace now has an absorption onset and no gap. Scattered light below a band makes a gap 0.05 to 0.35 eV too low, and an indirect gap read with the baseline comes out 0.1 to 0.2 eV too high. Now the page says so, and gives the better number.
- **peaks in eV and Stokes shifts of broad emission,** as from traps. At a width of 350 meV the peak was typically 0.01 eV too high, and at most 0.03 eV. Narrow emission was right.
- **peaks at the end of the light.** Where the solvent, the cuvette or a strong sample takes all the light, the curve turns down, and that was listed as a band. Where that happens in the near infrared, everything at shorter wavelengths was left out, so that some dots had no peak, gap or size.
- **figures of such spectra.** They opened as a flat line, and a normalised band didn't reach 1.
- **fitted bands of emission on a background.** On a background of 3%, broad emission from traps came out about 0.03 eV too low, 0.1 eV too wide, and too strong.
- **concentrations of CdSe dots below about 4 nm.** The curve that was set first, by Yu, gives 1.7 times as many as Jasieniak's at a band of 550 nm, and almost three times at 500 nm. Other measurements agree better with Jasieniak's, which now comes first. The page shows both. Ligands per dot are off by the same factor, and sizes come out up to 5% larger now. Saved work keeps the curve it had.
- **concentrations of dots with a broad first band.** They were too low without a word. Now the page says by how much, from 15% on, and can correct it.
- **lists of CD bands.** The instrument averages while it scans, which makes slow waves of its noise, and they were often more than half of the list. In files with several CD curves, g-factors were judged by the detector voltage of the first curve.
- **bands and band gaps beside a jump in the trace,** as where the instrument changes its lamp or detector. The jump could be listed as a band, and it moved a gap that was read across it. Now the page names it.
- **emission from a detector at its limit,** if a blank was subtracted or the spectrum was smoothed afterwards. The warning was missing, so a quantum yield could be too high or too low.
- **radiative and non-radiative rates of a series of decays.** The quantum yield that was typed for one was used for all.
- **emission corrected for the inner filter effect in a narrow cell.** The page didn't say which of the two widths to type, and with the wrong one the emission is up to 23% too high. It is the one along the beam.
- **lists of peaks and their errors:** maxima of excitation–emission maps (most of those listed in a real scan were noise, and the highest place could be one at the edge), the errors of g-factors (2 to 22 times too small), lists of infrared bands with 1653, 1684, 1700, 1717 or 1734 in them, which can be water vapour, lists of bands from smoothed spectra, where noise could pass for bands, and the ± of peaks in broad or smoothed bands, which was too small.

**Corrected: the text for Word.** Look again at

- **a text that was copied after the data had been prepared in another way.** Results that had been added kept their old numbers. In one example the text said 48% where the panel said 25%, which was right. Now the text follows the data. Sentences that you changed stay as you wrote them, with a yellow note if their data are different now.
- **methods that name a blank, a detector curve, a baseline or another step.** If it couldn't be used, the text still said that it had been. A blank that doesn't fit also kept all other steps from being taken.
- **methods for several samples that weren't all measured in the same way,** as where the dye has a band gap and the dots have onsets. They told only how the first one was measured.
- **a text begun after "Remove all".** Sample, solvent and excitation of the last figure stayed in it.

What the page doubts now goes to Word with the number, in yellow, as "[Check: ...]". An R² of 0.99999 is no longer rounded to 1. Results that share a table come with the table. Curves over time or potential are no longer called spectra, and names such as [Ru(bpy)3]Cl2 no longer look like gaps to fill in.

**Corrected: tables and files.** Saved work keeps the readings as they were, so open these files again. Look again at what you made from

- **numbers typed with a decimal comma.** In a browser set to English, 1,5 became 15 without a word. A pasted "−5.2" lost its minus, and "2.3 × 10⁵" became 2.310.
- **CSV and text files with an empty column between two samples,** and any table with two samples side by side, each with concentrations of its own. The second sample could be drawn against the wavelengths or concentrations of the first.
- **pasted cells with a gap among the wavelengths.** One sample was drawn against the other.
- **tables that count their rows first,** such as those saved by Python or R. They were drawn against 1, 2, 3 and so on.
- **tables that begin with the readings,** such as "Abs, Conc (mM)". They were drawn on their side, so the slope was that of the concentration over the absorbance.
- **columns such as 100, 99.123, 98.456.** Numbers with three decimals were taken for thousands, so 99.123 became 99123, with a remark.
- **templates whose formulas go on below the readings.** Their rows of zeros pulled the curve down to 0 nm, or one sample was drawn against the other.
- **tables from Excel or the clipboard in which a column has few readings.** It was left out without a word. A remark in the first column of a sheet cut off all that came after it. A short table beside a longer one is still not read, but now the page says so.
- **readings of 9.9E+37 or 9.91E+37,** which many meters send where a reading is missing or beyond their range. They were drawn, with the rest of the curve as a flat line below them. Now they are left out, with a remark. A number such as -9999 far from all others gets a remark too.
- **spectra called "Excitation 400 nm" or "Emission 560 nm".** Emission could be taken for excitation, and the other way round. "Abs Fluorescein" was taken for emission.
- **headings with a power of ten,** such as "Current (10^-6 A)". The currents were a million times too large. Scan rates such as 1,000 mV/s were read as 1.
- **Origin columns in µm, Å, keV or meV, and JCAMP files in keV.** They were read as nm or eV, so they were 10 or 1000 times off.
- **dim spectra from Shimadzu's LabSolutions with decimal commas.** They were a thousand times too high, with a yellow remark on "Numbers such as 5,481".
- **copies that broke off.** NMR (`.jdx`), ChemStation (`.ch`) and diffraction (`.xrdml`) files were stretched over the whole axis, so every peak was in a wrong place. A last number that was cut could stand as it was. Damaged Excel and Thermo files gave wrong numbers. All of these are now read as far as they are whole, with a remark, or refused.
- **files that were read "the way you set for files like this".** If lines had been left out at the end of the first file, the next ones lost as many.
- **ratios such as 1:1 and 2:1** in a workbook or in pasted cells. They were read as the times of a clock. Now they are the names of samples.
- **figures of results over a time or a dose.** "PL lifetime (ns)" or "Emission maximum (nm)" stood under the title "PL intensity (a.u.)", and columns with different headings under "Intensity (a.u.)". The numbers were right.
- **spectra that the program of an LS 55 had smoothed, and Cary Eclipse files.** They opened as "Other".
- **traces whose kind you had chosen more than once.** Each time you set a file with "Time (s)" to "Chromatogram", its times were divided by 60 again, and so were its areas. Radii set to "Particle sizes" doubled each time.

**Corrected: Series.** Look again at

- **concentrations in mol dm⁻³, µmol/L, nmol/L, pM or 10⁻⁴ M.** These units weren't known, and the numbers were taken for mM. So an absorption coefficient was 1000 times too large with mol dm⁻³, 1000 times too small with µmol/L, and a million times with nmol/L.
- **several kinds of samples plotted together,** which were averaged as repeats, several tables in different units, and amounts whose unit was changed after they had been typed. A file that was opened twice counted as a repeat without a word.
- **calibration lines whose standards were read two or three times.** A third to a half of the straight ones were said to bend, with the advice to leave out the strongest samples. And their ± was about half of what it should be, as each reading counted as a sample of its own, which is also how Excel and Origin count. Now the page says so, and gives the better one.
- **normalised absorbances over a concentration.** They gave an absorption coefficient, which means nothing.
- **quenching and rates where the page chose the form.** With few points it took one that was too complicated in up to 14% of plain series.

**Corrected: NMR.** Look again at

- **signals beside a tall or wide line of water.** They were up to twice too large, or missing, and the numbers of H of all others could be half of what they should be. In wet DMSO, acetone, acetonitrile or methanol, water could be listed as the compound.
- **a signal within 0.35 ppm of the solvent's.** It could be taken for the solvent and left out.
- **finished spectra whose baseline was subtracted.** They kept their bend or got a worse one, and a signal that isn't there could be listed. Spectra made from the FID were right.
- **spectra in D₂O that were moved to 4.79 ppm** at another temperature than 23 °C (0.15 ppm off at 37 °C).
- **ligands on particles where free and bound ones overlap.** Their number could be half of what it should be.
- **DOSY in D₂O** (diameters 2% too small at 25 °C, 32% too large at 90 °C), or calibrated with HDO at another temperature than 25 °C (34% too large at 37 °C, so calibrate these again), coefficients of signals with free and bound ligand together, and HMBC lists, which could hold pairs over one bond.

Protons that are too broad to stand out are now found, and a badly shimmed magnet is recognised. Signals of less than half an H, which can be impurities, stay out of the line for a paper until you tick them. You will see this in saved work too.

**Corrected: chromatography and light scattering.** Look again at

- **short or crowded runs.** Peaks were missed, or up to 40% too small. Weak peaks were 1 to 15% too small, which bends the low end of a calibration, and the area of a peak beside a dip was 4 to 98% too large. A dip nearby also counted as noise, so that a clear peak could be said to lie below the limit of detection.
- **runs with a deep dip,** such as that of the solvent with a refractive index detector. A quarter of the peaks beside such dips were left out in simulated runs, one row could have a hundred times the area of all others, and polymers in GPC runs came out up to ten times too large.
- **tables copied from the page with powers of ten.** 1.679 × 10⁵ arrived as 1.679 × 105.

Dust in light scattering is noticed, with what it does to the size. Zeta potentials of small particles say how far the equation of the instrument is off.

**Corrected: electrochemistry and solar cells.** Look again at

- **peak currents of voltammograms whose scan began or turned close to a peak.** The first peak came out too small if the scan began less than 0.2 V before it, by about a third at 0.13 V. The peak on the way back came out too small if the scan turned less than 0.13 V after the first, by a third at 0.1 V and by more than half at 0.08 V. In a couple whose peaks lie far apart, it could be many times too small.
- **voltammograms with two couples.** The second peak, and the one on the way back of the first couple, were up to 40% too high. Where the couples lie less than 0.4 V apart, they could also be 20 to 65% too low.
- **potentials against a normal calomel electrode (NCE).** It was taken for a saturated one, which is 39 mV off. Open these files again.
- **normalised voltammograms.** Each sweep was divided by its own largest value, so the curve was torn where it turns.
- **curves of catalysts, corrected for the resistance.** They could be taken for upside down, which adds the correction in place of subtracting it. Saved work stays as it was, with a warning.
- **solar cells recorded in large steps** (20.9% in place of 18.1% with steps of 50 mV), and diffusion coefficients from peaks more than 70 mV apart, which are now given as "at least".
- **errors of fitted circuits** where the low frequencies scatter more, and good impedance readings that the Kramers–Kronig check called wrong.

**Corrected: solids, heat and micrographs.** Look again at

- **XPS compositions** measured by a level whose two lines lie close together, such as Fe 3p or Cd 4d (up to 1.8 times off), and those with an element whose region shows no clear line, which could get 5 to 50% out of noise. The errors of lines on a high step were too small.
- **sizes of small wurtzite dots from the first diffraction peak** (1.5 to 3 times too small, because three lines run together there), and sizes from two strong lines close together, which could stand as one wide peak (2.2 nm in place of 10).
- **shares of ZnO in a mixture** (84% in place of 80%). Its oxygen had the wrong place.
- **patterns made with Kα₁ alone,** if the file says so. Sizes over about 20 nm came out too large (80 nm or more in place of 60). Open these files again.
- **crystallinities from DSC.** The water in a sample that wasn't dry counted as melting (45% in place of 26%). Now the page says so, and gives the number without it. Where the run went on until the sample decomposed, the crystallinity was too low (18% in place of 32%).
- **the temperature for 5% loss in TGA of wet samples.** It was that of the water. Now the one of the dry sample stands beside it.
- **lattice spacings that the page found by itself** in AFM images, or in pictures without a lattice. They were noise.
- **t-plots with the equations of Halsey, Kruk or for carbon black.** They were fitted at the wrong pressures. The volume of the micropores came out up to 30% too small, and the area outside of them several times too large.

**Corrected: figures and saved work.**

- **The legend** no longer cuts long names, runs off the figure beside a second axis, or loses the names from the 19th trace on.
- **Naming a band on a figure with two vertical axes** no longer stops the page for a minute.
- **Figures in saved work can look a little different.** The legend takes less room, so an axis may end lower, and long numbers share one power of ten in the title.
- **On a phone,** an example opens with its figure in view, and long names no longer cut the numbers beside them (0.499 could be read as 0.49).
- **Each tab keeps its own scaling.** A baseline that was subtracted from infrared spectra was also subtracted from diffraction patterns.
- **A saved style** goes by the names of the samples. It could give them each other's colours.
- **A blank in another unit** is converted. One in AU was subtracted from a run in mAU as it stood. A trace that you set to "Transmittance" after its blank is now divided by the blank, which was subtracted before. Repeats in tables with two rows at the same time are averaged with their own rows.
- **Undo takes back the last thing you did,** and typing is a step of its own. With the keyboard, you keep your place. A trace that becomes another kind stays in every panel.
- **Damaged work still opens,** as far as it is whole.
- **A mistake in the program no longer goes unnoticed.** The page says so, goes on, and offers to save your work.
- **Molar masses with isotopes,** such as `^{13}CO2`, were those without the label.

**New**

- **Many quantum yields in one table,** each against the same dye, with "Do the same for many files".
- **Tables for Word and Excel.** "Copy the table" gives Word a table and Excel numbers to count with, each error in a column of its own. Names such as -OH or 2-1 no longer become formulas or dates.
- **Error bars from a table.** A column called "SD", "SEM" or "±", or cells such as "120 ± 14". Repeats can be kept as means with their standard deviation.
- **CSV files that this page saved open again as they were,** with the names and errors of their points, also after Excel has saved them.
- **More files are read:** diffraction patterns that PANalytical's programs save as CSV, decays of HORIBA instruments with commas or semicolons, and text files of Edinburgh Instruments (made after the manual, and not tried on a real one yet).
- **More tables are read:** those with the wavelengths across the top, as plate readers write them, calibrations with the names of the samples, names and units in several rows, spectra or chromatograms one below the other, and titles in German, French, Spanish, Portuguese, Italian, Dutch, Polish, Turkish, Russian, Chinese, Japanese and Korean.
- **Help that starts from the question.** [How do I …?](docs/how-do-i.md) leads from what you want to do to the button. [Five weeks](docs/five-weeks.md) takes a student on from the first day, with practice files. [Files](docs/files.md) are listed by instrument, with what to export if yours doesn't open.
- **The first band of dots as high as their emission.** "Normalise" has the choice "To the first band of each", and the page takes it by itself where absorption with a clear first band stands beside emission. Stronger absorption runs out of the figure, and a button shows all of it. Saved work keeps its scale.
- **One colour for each sample,** whatever was measured, and a series in its order, from blue to red. The eight colours are new, and can be told apart by colour-blind readers. Lines are thinner where a plot is crowded. Saved work keeps its own.
- **Axes** can be logarithmic along the bottom too. Long numbers share one power of ten in the title. The page gives the size of the figure in cm, and tells you when tables on one axis are in different units.
- **Two units, two axes.** Bars in nm and mV get an axis each. "Word page, 15.9 cm wide" fits a report.
- **"IR (…) 2954 (m), 2925 (m) …"** as a line for a paper. Infrared bands are listed from 2% of the strongest.
- **A bad standard is pointed out,** and unknown samples can be typed with their names.
- **One button sets several NMR spectra to their solvents.** Impurities are known in five more solvents, and nine more solvents by their own peaks.
- **Your own reference electrode,** Ag/AgCl in 1 M KCl, and the electrodes named in files of potentiostats.
- **Files are saved under the name of their sample,** and files opened together can be told once what they are.
- **Safari.** Copying for Word works there. A browser that is too old says so: Quantaplot needs Safari 18.4, Firefox 127, Chrome 111 or Edge 111.
- **Quicker** with many files, many traces, long spectra and smoothed diffraction patterns, which took up to 40 seconds.

Behind the page, a test notices when a table of constants changes by mistake, the sums in the working of every tool are done again before each version, and [AGENTS.md](AGENTS.md) says how the program is built.

## 0.34.0 (26 December 2026)

**Your first day.** A [new page of the guide](docs/first-day.md) is for students who begin to record spectra. It leads through a figure, a peak, a quantum yield and a series of samples, with practice files whose right answers are known. Then it says how to record spectra for a quantum yield, and what to check before you hand in a number.

**Files of Shimadzu spectrometers** were tried on 19 real exports that others have made public. Most of them had not been read as they are meant.

- Names, settings and the wavelength of excitation are read from the files. If all emission spectra were excited at the same wavelength, the quantum yield tool fills it in.
- A relative quantum yield says so if the files show that sample and reference were recorded with other light, other slits or another sensitivity, or that only one of them was corrected for the detector.
- LabSolutions UV-Vis files (`.vspd`) open directly. This was only tried with made-up ones. If you have a real one, please check it against its text export.

**Corrected.** Look again at what you made from

- **3D scans of an RF-6000.** Excitation and emission were swapped.
- **excitation spectra from LabSolutions RF.** They were taken for emission, and so rescaled on an axis in eV.
- **text from UVProbe and LabSolutions UV-Vis.** Many spectra were listed as "Other" and without a name, or with the whole path of the file as the name, which can hold names of people.
- **files in which some lines have a wavelength and no reading.** They didn't open. Neither did text from Shimadzu's infrared programs.
- **an already corrected emission spectrum** that is corrected for the detector a second time. You are now told.

When a series takes the place of a band and the detector was saturated, the page said that the value was too low. It now says that the band can be anywhere in the flat part.

## 0.33.0 (26 December 2026)

Every tool and every reader was checked for data that are left out without a word, and for sentences that promise too much. There were many. **Some results from earlier versions need another look.** They are listed under "Corrected".

**A page that keeps the figure in view**

- **The tools stand beside the figure** instead of below it. On a laptop, the settings and the buttons to save are behind tabs in the same column, and tables fit into it.
- **Each tool says what it is for** until you choose one.
- **Move the mouse over a row** in a table of results, and a line on the figure shows where it is.
- **Doubts about the other traces.** When you measure one trace and others are on the figure too, you see what is doubtful about those.
- **The page answers while particles are looked for,** and "Stop" ends the search. In large pictures it used to freeze for many seconds.

**New for micrographs**

- **Small particles in large pictures.** Pictures at low magnification, with thousands of particles less than a hundredth as wide as the picture, gave next to none where they crowd. Now [most are found](docs/checks.md#electron-microscopy).
- **Check the outlines yourself.** Draw lines across some of the particles with "Distances". The report compares each outline with its line.
- **What was seen and not counted** has a dashed circle and a reason, and a click counts it.

**Corrected: tables and files.** Look again at what you made from

- **pasted cells with marks between the thousands,** such as 1,234. The numbers could be 1,000 times too small.
- **percent cells in Excel.** 85% was read as 0.85.
- **columns in μm, Å, keV, meV or seconds,** which could be taken for nm, eV or minutes. Concentrations in ppm could be taken for an NMR spectrum.
- **workbooks where one X value comes twice.** The X column could be dropped.
- **tables such as Time, Control, Sample A, Sample B,** which could be read as two pairs of X and Y.
- **times written as h:mm:ss.** The column was left out, and the next one became X.
- **Chromeleon runs saved as text,** which ended at the first reading with a mark between the thousands.
- **tables with several DSC or TGA runs.** Only the first was read.
- **JASCO text files against time or temperature.** Seconds were read as nanoseconds, and degrees as nanometres.
- **the same scan recorded again and again, one below the other.** Now each becomes a trace.

You are now told about a second table in a file, formulas without a result, cells that hold no number, and numbers, times and temperatures that can be read in two ways.

**Corrected: measurements.** Look again at

- **sizes of quantum dots** too large for their sizing curve. They could be worked out from the second band, and come out far too small. Now there is no size, and the reason. A spectrum in M⁻¹ cm⁻¹ no longer gives a concentration.
- **sharp bands,** as in Raman spectra. They were smoothed too much before they were measured, and could be moved, merged or missed.
- **emission and quantum yields with a saturated detector.** A flat top went unnoticed in most cases. So did an absorbance above 2 in kinetics, binding and pKa.
- **sizes of particles.** Small, faint and large ones were left out without a word, which can move the mean either way. In crowded pictures you are now told by about how much the errors of the outlines widen the spread.
- **spacings from pictures wider than 2048 pixels.** Only their top left corner was transformed. Now you choose the part.
- **crystallite sizes given as "at least".** Some of these limits were far too high.
- **crystals named for spots and rings.** The text could say "as expected" for one that doesn't fit.
- **NMR lists.** Weak signals, signals that point down in DEPT and APT spectra, and large signals of your compound where water, TMS or a solvent usually is were left out without a word. Peaks of 2D spectra that can be ripples of a strong one were too. Now they are listed and marked.
- **purities from HPLC.** Peaks under 1% weren't counted, which made the purity too high. You now see how many there are, and their share.
- **XPS fits and compositions.** The range that was suggested could cut off a second state. In a series of surveys, an element seen in only one of them was dropped without a word.
- **HOMO and LUMO.** They could come from the second oxidation or reduction if that was the larger one.
- **DSC and TGA runs that end too early.** Melting near the end could be called exothermic, or be missed, and a loss that was still going on was given as complete.
- **lifetimes with the background taken "before the pulse".** Where hardly anything was recorded there, it was fitted instead, and the text didn't say so.
- **half-lives of reactions of zero order** where the signal rises. They meant nothing.
- **DOSY signals** with an uncertain coefficient, which disappeared from the table.

## 0.32.3 (26 December 2026)

- **Peaks near the ends of the carbon axis are no longer left out without telling you.** Version 0.32.2 removed peaks near the top and bottom of the carbon axis of HSQC and HMQC spectra if they could be noise, and some of them can be real. They are now in the list, marked "Noise?", and are reported if you tick them. **If you used 0.32.2, open such spectra again** and look for peaks near the ends of the axis.
- Fewer real peaks there are taken for noise, also in spectra with few steps along the carbon axis, in those recorded with TPPI, and in finished ones of which only a part was kept.
- A CH₂ group beside a strong CH₃ group keeps its name if their carbons have different shifts.

## 0.32.2 (26 December 2026)

- **HSQC and HMQC spectra no longer list false peaks near the top and bottom of the carbon axis.** Signals that belong to no carbon lie at the edge of the axis. They, and the noise beside them, could be listed as groups at shifts such as 168 or 2 ppm, where no such group can be.

## 0.32.1 (26 December 2026)

- **Edited HSQC spectra no longer show CH₂ groups that aren't there.** Strong peaks often leave a weak trace of the other sign right beside them, which was listed as a CH₂ group, or beside a strong CH₂ group as CH or CH₃. Such peaks are now listed as "unclear" and have no group in the line for a paper. If you have reported a very weak CH₂ group from an earlier version, check it.

## 0.32.0 (26 December 2026)

**[PDF files are downloaded directly](docs/figures.md).** The print window is gone.

- **One page of exactly the size of the figure.** Lines stay sharp, text stays text, and the font is inside, as journals ask.
- **Small files.** A plot takes about 20 kB, and micrographs keep every dot of the 600 dpi picture.
- **Any letters.** Chinese, Arabic or rare signs in the name of a sample are drawn too.
- **Equations and structures** saved as a PDF can be opened here again and changed, like PNG and SVG.

## 0.31.0 (26 December 2026)

**[XPS](docs/xps.md).** Open the spectra of an X-ray photoelectron spectrometer, correct their charge, fit the states and get the composition.

- **Files:** VAMAS, PHI, Thermo Avantage, text of SPECS, Scienta and CasaXPS, and tables. All regions of all samples come in together, and one click shows the same region of every sample.
- **Elements in a survey** are suggested from all of their lines, and named on the figure.
- **Fits of states** over a Shirley or Tougaard background or a straight line. The two lines of a level are tied by the right ratio and distance. Fits with one to five states stand side by side, and you are told when a state isn't needed.
- **Charge correction** with C 1s, Au 4f or a line of your own, for all regions of a sample at once.
- **Atomic percentages** from narrow regions or a survey, with the working, for all samples in one table.
- **Caption and methods text** name the background, the shape of the lines and everything that was held.

**[A formula of your own](docs/formula.md).** Type it, such as `y = a*exp(-x/t) + c`, and it is fitted to a trace or to a series of samples.

- **No start values are needed.** All 26 certified nonlinear fits of NIST with one variable come out right without them. You can type some, or hold a value that you know.
- **21 known formulas to start from,** such as Michaelis–Menten, Hill, Langmuir, Arrhenius, a stretched exponential, or two lines that meet.
- **Errors, 95% ranges, residuals and the working,** with one point worked out in numbers. You are told which values can't be told apart, and when other values fit as well.
- **The formula goes into the caption, the results and the methods text,** written as in a paper.
- **For many samples:** all plotted traces in one table, or the same fit on many files.

Also better:

- The version now stands at the top of the page, for when you report a problem.
- A name for a look can be typed again. The box took no letters, only pasted text.

## 0.30.0 (25 December 2026)

**[The same steps on many files](docs/many.md).** Measure one sample, press "Do the same for many files", and add the others.

- **One table with all the results.** It works for 21 kinds of measurements, from peaks and lifetimes to impedance and pore sizes, and you can put several in one table.
- **It shows where to look.** What couldn't be measured, values far from the others, files that are there twice or cover a shorter range, and the doubts that each measurement has. A click on a name shows that sample with its working.
- **Settings for one sample alone** when it needs them. The table and the methods text say so.
- **Take it away** as a table for Excel or Word, as CSV, as a bar chart, or as a sentence in the methods text, with means and standard deviations for repeats.
- **New files are prepared like the first one,** and stay off the figure until you want them there. Where a file asks which of its traces to take, you choose once.

Also better:

- **Opening many files is much faster.** In a long list, the traces that aren't plotted are folded away.
- **Corrected: particle sizes at different pH** were fitted with the curve of an acid when you opened "Series", which gave a p*K*ₐ without meaning. The points are now plotted without a curve. Zeta potentials still give the isoelectric point.
- **Undo** now also covers "Add it to the methods text".
- "Dot size" warns you when the name of a trace says another material than the curve.

## 0.29.0 (25 December 2026)

**[See how a file was read, and correct it](docs/files.md#how-a-file-was-read).** Text files and workbooks don't always say what their columns hold, and then Quantaplot has to guess.

- **"How it was read"** appears under a trace when something was guessed or left out. It shows the lines of the file, which of them are titles and readings, and what each column was taken for.
- **You can change all of it:** how the cells are parted, points or commas for decimals, the lines, the tables or sheets, which column holds what, and in which unit. A small plot shows what comes out. For a file without positions you type the first one and the step.
- **It remembers.** The next file like it is read in the same way, and says so. Files that are open already can follow at once. This stays in your browser.
- **Names, colours and corrections stay** when a file is read again, and undo works.
- **A table that couldn't be read** now offers "Say how to read it".

Also better:

- **Corrected: names from settings.** In a text file with a line such as "Scans; 32" and an empty line above its table, a trace could take its name from the setting.

## 0.28.0 (25 December 2026)

**[Impedance](docs/impedance.md).** For electrochemical cells, coatings, batteries and sensors.

- **Open** files of BioLogic, Gamry, ZPlot, CH Instruments and VersaStudio, text exports of Autolab, PARSTAT, PowerSuite and others, or paste the columns. An Origin project or a workbook with impedances works too.
- **Nyquist and Bode plots.** One ohm is as long on both axes of a Nyquist plot. Frequencies can be written beside the points.
- **Check the data.** The Kramers–Kronig relations show whether the cell changed while it was measured, and which part of the readings you can trust.
- **Fit a circuit.** Eleven usual circuits are tried, and the simplest one that comes down to the noise is suggested. Every value has its error. You are told when other circuits fit as well, and when the readings don’t fix a value. Click a reading to leave it out, or drag across the range to fit.
- **What follows from it:** the capacitance behind a constant phase element, the diffusion coefficient and the rate constant of the electron transfer.
- **Many spectra** are fitted at once, in one table.
- **[Checked](docs/checks.md#impedance)** against the open program impedance.py on 17 files, where all 855 readings are the same, and with [simulated cells](validation/RESULTS.md#impedance).

Also better:

- On axes with powers of ten, very large ranges are written as powers, and both axes in the same way.

## 0.27.3 (25 December 2026)

**A guide, and checks that anyone can repeat.**

- **[A guide](docs/README.md) with a page for each technique** takes the place of the long README. Notes on what to look out for are now at the end of the page they belong to.
- **"Help" leads to the page that fits what you have plotted,** and opens beside your work.
- **[Validation](validation/README.md).** `npm run validate` measures data with known answers: eleven certified data sets of NIST, and simulated data for every technique. [The results](validation/RESULTS.md) list the errors, and a version whose errors grow over their limits doesn't go online.

## 0.27.2 (25 December 2026)

**Only corrections again.** Two reviews of the whole program named these faults, and each was checked before anything was changed. They can change a number, so if you used an earlier version for one of the things below, please look at the result again.

- **Corrected: the potential of the Hg/HgO electrode.** Quantaplot took 0.140 V against SHE in 1 M NaOH, from a manufacturer's table. Measured and calculated it is [0.108 V](https://doi.org/10.1021/acscatal.2c05655), so every potential converted to or from this electrode was 32 mV out, and overpotentials with it. There is now an entry for 1 M KOH (0.105 V) too. Work that you saved keeps the old value until you choose the electrode again.
- **Corrected: taking out the resistance of the solution from curves on which oxidation points down**, the older American way of plotting. The correction went the wrong way there.
- **Corrected: D10, D50 and D90 of Zetasizer files** came out about 7% too small. They now agree with the undersize columns of the instrument's own exports. Those of the Litesizer were right and stay as they were.
- **Corrected: the zeta potential after you change the temperature.** The viscosity of water now changes with it. For another liquid you are asked to type it.
- **Corrected: "5% lost" in a TGA curve** could be set off by one noisy reading. The mass now has to stay below for 10 °C.
- **Corrected: a Tauc plot of a trace without an edge** could give a band gap from its baseline, or one below 0 eV. It now says that there is none, or warns you.
- **Corrected: a quantum yield from an integrating sphere** looks for an overloaded detector in the readings as they were recorded. After a correction, a line that is cut off at its top went unnoticed.
- **Corrected: a quantum yield against a reference dye, if only one of the two was corrected for the inner filter.** Their absorbances were then taken for different cells. The text now names the cell, and warns you if the widths differ.
- **Corrected: minus signs.** A number with a long dash or another kind of minus sign in front was left out or lost its sign. In isotherms, `1,234` in a file with decimal points is now 1234.

Also better:

- **On a phone or tablet** two taps on the figure show everything again, the buttons are large enough for a finger, and the hints speak of taps.
- "Copy the figure" uses the resolution you chose for saving.
- "Bring it back" goes away once you have started something new. It used to stay, and could replace what you had done since.
- The Tab key first finds a link that leads past the top of the page to the figure.
- Damaged ZIP, Office, ChemDraw and TIFF files give a message, and can't hold up the page.

## 0.27.1 (25 December 2026)

**Only corrections.** A review of the whole program found faults that can change a number. If you used an earlier version for one of the things below, please look at the result again.

- **Corrected: numbers with a mark between the thousands could be read as decimals.** `1,234` in a text file, or in cells copied from Excel, became 1.234, and only for the readings above 999. Now 1,234.5, 1.234,5, 1'234.5 and 1 234,5 are all understood. Where `1,234` can mean both, a remark tells you how it was read.
- **Corrected: a file could lose readings without a word.** One "nan", "OVER" or remark between the rows ended the table there. Now the rest is read as well, and a remark tells you where a number is missing.
- **Corrected: only one of several tables in a text file was read.** Now each becomes a trace of its own. You choose from a list if there are many.
- **Corrected: areas of chromatogram peaks on a drifting baseline.** With a gradient, a peak could reach far into the baseline beside it, and in simulated runs one area in seven was more than 20% out. It is now one in thirty-five. With long tails it is still one in eight, so most areas that depend much on the baseline have a "~" in front of them, and a note says what to do.
- **Corrected: crystallite sizes came out too small for weak patterns.** 20 nm was measured as 17.6 nm when the tallest peak had 500 counts, with an error that didn't cover the difference. It is now 20 nm, and the error holds.
- **Corrected: taking out the resistance of the solution** when the current was given per cm². The resistance is then asked for in Ω cm², and not in Ω.
- **Corrected: transmittance in % could be taken for a fraction** in a Tauc plot, or the other way round, because one reading decided it. The title of the column or most of the readings decide now, and the working says which it was.
- **Corrected: the error of a quantum yield left out the error of the reference dye.** It is in it now, and the text says so.
- **Corrected in the README:** the check of chromatogram areas said that the simulated runs had a drifting baseline. They had none. It was repeated with one, and with baselines that bend.

Also better:

- Text files with hundreds of thousands of rows open. They used to stop with an error.
- "Prepare" and "Measure" above the figure lead to the tools below it, which start under the edge of the window on a laptop.
- What the arrow keys read off the figure is told to screen readers, and the keyboard goes on from the figure when an example opens.
- Text saved as UTF-16 without its mark opens.
- The offer to bring back unsaved work has a button that throws all of it away and keeps no copies, for computers that others use too.

## 0.27.0 (25 December 2026)

**AFM images.** The files of Bruker NanoScope (`.spm`), Asylum Research (`.ibw`), JPK (`.jpk`), Nanosurf (`.nid`), NT-MDT (`.mdt`), Nanonis (`.sxm`), WSxM (`.stp`, `.top`), Park (`.tiff`) and Gwyddion (`.gwy`, `.gsf`) open as they are, with all their channels.

- **"Level" takes off the tilt, a bow and the jumps between scan lines** without being misled by flakes or particles. The tilt goes when a file opens, and a note tells you if more is needed.
- **"Line profile" gives the height of a step** with its error, or the period of a grating.
- **"Particles" gives the height of each particle** above the ground around it, because the tip makes its width too large.
- **"Roughness" gives Sq, Sa and more** for the whole image or a box, and the levels of a layered sample.
- **A bar of colours beside the image** says which colour stands for which height. There are six sets of colours, and several images can share one range.
- The caption and the methods text describe all of this, and CSV saves the heights or the roughness of all images.
- The start page has a new example: flakes on silicon and particles on mica.

## 0.26.0 (25 December 2026)

**Gas adsorption.** Isotherms open straight from the sample files of Micromeritics (`.smp`) and Quantachrome (`.qps`), from reports and tables of these, BELSORP, 3P, Anton Paar and Hiden, and from the open formats AIF and JSON (NIST, pyGAPS).

- **"Surface area (BET)" chooses the range of the fit by the rules of Rouquerol** and shows the working. Drag across the plot to choose your own. The volume of all pores comes with it.
- **"Micropores (t-plot)" gives the volume of the narrow pores** and the area outside of them.
- **"Pore sizes (BJH)" draws the distribution** from either branch.
- **"Uptake" reads off how much is taken up** at a pressure, in mmol/g, cm³/g and mg/g.
- Adsorption has filled symbols and desorption hollow ones, and amounts can be in cm³(STP)/g, mmol/g or mg/g.
- "Series" can plot surface areas and pore volumes against anything, such as the temperature a sample was heated to.
- The caption and the methods text describe all of this.
- The start page has a new example: a silica with pores of 8 nm, a carbon with narrow pores, and grains without any.

## 0.25.0 (25 December 2026)

**Particle sizes and zeta potentials.** Files of the Malvern Zetasizer (`.dts` and `.zmes`) open as they are, and so do its exports and the workbooks of the Anton Paar Litesizer.

- **"Particle sizes" lists the Z-average, the polydispersity index and every peak,** and puts the runs of a sample together with their standard deviation.
- **"Size from the decay" fits the correlogram** and shows how the size follows from it. Correct the viscosity or the temperature if they were wrong in the instrument.
- **"Zeta potential" works with the value in the file,** or works it out again from the mobility with Smoluchowski's, Hückel's or Henry's equation.
- **"Series" plots the zeta potential, the mean size or the polydispersity against pH,** a concentration or a time, and finds the isoelectric point.
- **Sizes and delay times have a logarithmic axis,** which you can turn off.
- The means of many samples can be opened as a bar chart straight from the file.
- The caption and the methods text describe all of this.
- The start page has a new example: titanium dioxide that clumps at its isoelectric point.

## 0.24.0 (25 December 2026)

**Thermal analysis.** DSC and TGA runs open straight from the files of NETZSCH and TA Instruments, and from the text exports of PerkinElmer (Pyris), Mettler Toledo (STARe), NETZSCH and TA.

- **"Transitions" finds glass transitions, melting and crystallisation** in DSC curves, with onsets, heats and the step in the heat capacity, and the working for each. Drag across a peak or a step to mark it yourself. For polymers you get the crystallinity.
- **"Mass losses" lists every step of a TGA curve,** in % and mg, with its onset and where it is fastest. Type the formula of the compound and you see which small molecules weigh as much as what was lost. One button adds the derivative (DTG).
- **A run is parted into its heating and cooling,** and each part is one curve.
- **Heat that is set free points the way your instrument draws it,** or the way you choose, and the axis says which.
- "Prepare the data" takes the mass of the sample, an empty pan and another temperature for 100%.
- The caption and the methods text describe DSC and TGA curves.
- The start page has two new examples: PET heated, cooled and heated again, and calcium oxalate.
- The grey line at zero stops where a label stands on it.

Corrections:

- **Corrected: "Give currents in" didn't change the figure** until something else was changed too.
- Long names in the key are cut so that you can still tell them apart.

## 0.23.0 (24 December 2026)

**Voltammograms and solar cells.** Files of BioLogic, Gamry and Autolab (NOVA) open directly, as do text exports of other potentiostats and LabVIEW measurement files (`.lvm`).

- **"Redox peaks" lists every couple** with its half-wave potential, the distance of its peaks, the peak currents and how much comes back, and the working for each. Lines on the figure show what the currents are measured from. With ferrocene as the scale you also get the energy of the HOMO or LUMO.
- **"Scan rates" plots peak currents against the square root of the scan rate** and gives the diffusion coefficient.
- **"Solar cell" gives the efficiency,** open-circuit voltage, short-circuit current and fill factor.
- **"Prepare the data" converts potentials** between common reference electrodes, to RHE or to ferrocene. It also takes out the resistance of the solution, divides by the area of the electrode, and turns the current over.
- **Cycles are told apart.** Plot all of them, all but the first, or one. In the CSV each cycle is one curve.
- A curve that runs back, such as a voltammogram or a hysteresis loop, is now one entry in the list.
- Currents are shown in the unit that suits them. If the file doesn't say what they are in, you choose it in the list.
- The caption and the methods text describe voltammograms and current–voltage curves.
- The start page has a voltammetry example: one molecule at four scan rates.

Corrections:

- **Corrected: in text exports with a potential, the title "E vs. Ag/AgCl (V)" and others like it weren't understood** when the first column was the time, so both columns were plotted against time.

## 0.22.0 (24 December 2026)

**Chromatograms.** Runs from HPLC and GC open straight from the files of Agilent, Shimadzu, Thermo (Chromeleon) and Waters (Empower), in the AIA format, and as text.

- **"Peaks and areas" lists every peak of a run,** with its retention time, area, share, height, width, plate number, symmetry factor, resolution and signal to noise, and the working for each. Lines on the figure show where each area begins and ends. Drag across a peak to set its ends yourself.
- **Peaks have names,** which hold for every run and go on the figure.
- **The same peak in every run** is listed with its mean and relative standard deviation.
- **"Series" makes a calibration from the area of a peak,** with an internal standard if you have one. Type `? 5` for a sample that should have 5, and you get the recovery. That works for spectra too.
- The start page has an HPLC example: five standards and a tea.
- You can open a folder with many runs at once.

Corrections:

- **Corrected: some text exports of potentiostats were plotted against time, or taken for a diffraction pattern.** A table with a potential that was swept is now plotted as current against potential. Where the potential was held, it is current against time.
- When you type only the start of the axis, the box for its end stays empty. Emptying one box now gives back that end alone.

## 0.21.1 (24 December 2026)

- **Corrected: in some pictures where most particles lie apart, a few that touch still got a ragged outline with a piece of the next one, or were missed.** These are now outlined one by one too. The steps and the methods text say for how many.

## 0.21.0 (24 December 2026)

Particle sizes, tried on 90 real high-resolution micrographs of quantum dots that had been measured by hand. **If you measured particles in crowded or grainy pictures with an earlier version, please measure them again.** In these 90, the mean diameter came out typically 12% too large.

- **Corrected: in crowded pictures at high magnification, particles came out too large, several were taken for one, and many were missed.** Roundish particles are now looked for one by one there, each by the closed line around it. The mean diameter of a picture is now typically 4% from the one by hand, and within 10% in 92% of the pictures. Before, it was within 10% in 33%.
- **Corrected: grain of the film could be outlined as thousands of small particles, and in some pictures nothing was found at all.** Empty pictures now give no particles, or hardly any.
- Corrected: a picture with only one or a few particles often gave none.
- The steps and the methods text say which way was used. For the new one, the page also says that the mean can be trusted more than the spread, which comes out too wide.
- Pictures in which particles are looked for one by one take longer, usually 2 to 5 seconds, and up to 15 for a large one full of grain.
- After you close a page with unsaved work, that work is offered sooner when you open Quantaplot again.

## 0.20.0 (24 December 2026)

- **Examples of one kind.** The start page now has simulated data of ten kinds to choose from, such as a decay, a CD spectrum, a map of excitation and emission, or micrographs. Until now there was one example, with all kinds at once. That one is still there, as "Many kinds together".
- **On phones and in narrow windows, buttons at the bottom lead to the figure, the tools, the traces, saving and the settings.** They also remember where you were. So you can change a setting, look at the figure, and go back to that setting with one press.

## 0.19.0 (24 December 2026)

A clearer page, and corrections to scattered light after trying it on real spectra. **If you took scattered light off a spectrum with an earlier version, please look at it again.**

The page:

- **The figure fits the window, and what you save it with is always in view.** Until now the figure was often taller than a laptop screen, and the buttons to save came after some twenty settings.
- **On a wide window, the tools and their results stand beside the figure** instead of far below it.
- **The list of traces shows those of the tab you are on.** The others have one line for each kind, which leads there.
- **Each tab keeps its own axes.** Until now the part you had zoomed to and the unit were lost when you looked at another tab, and a title typed for one axis was also put on the others.
- Long names are shown in full.
- The settings are in groups: axes, traces, size and text.
- Opening "Map and 3D", or another tool with a plot of its own, no longer changes the figure while there is nothing for it to plot.

Corrections:

- **Corrected: "Scattered light" could take off far more than there is.** That happened in more than half of 863 real absorption spectra, most of them of quantum dots. The power of the wavelength now stays between 0 and 4, the curve stays within the spectrum, and saturated readings are passed over. If there is no scattered light to be found, or hardly any light came through, the page says so and leaves the spectrum as it is. It also says where the readings are too noisy or too strong to be trusted.
- Corrected: an absorbance below zero, as after taking off a baseline, made the correction for the inner filter effect lower the emission. It now counts as none.

Files:

- UV/Vis spectra from older PerkinElmer instruments open too when they were scanned from long to short wavelengths.
- Fluorescence files from a PerkinElmer LS 55 give the excitation, the slits and the scan speed, so emission and excitation spectra are told apart.
- `.SPC` files from DataMax, the software of older SPEX and Jobin Yvon fluorometers, give what was measured, the excitation and the slits.
- A file that holds nothing but zeros is now called that, instead of a kind that isn't known.

## 0.18.2 (24 December 2026)

Corrections to Raman spectra and Origin projects, after trying them on more real files. **If you took a smooth baseline off a spectrum with 0.18.0 or 0.18.1, please look at it again.**

- **Corrected: where the background bends within a few hundred wavenumbers, as that of glass does, a smooth baseline could run far below the spectrum or cut through it.** Bands are now told from the background in another way, which is also described in the methods text. The width suggested for Raman spectra is 50 cm⁻¹ instead of 100, and for spectra in nm it is 60 instead of 40.
- **Corrected: Origin projects with numbers stored in four bytes, as after importing some scans, didn't open, or opened without those columns.** If a column can't be read, the page now says so.
- **Corrected: columns that Origin plots from a start and a step, because no column holds X, were left out or plotted against the X of other columns.** Their wavelengths were then wrong.
- Corrected: taking away spikes could take away a real band only three readings wide.
- Raman spectra often begin at the edge of the filter that keeps the laser out. That part is now left out when you take off a baseline, and the page says so.
- What you cut off with "Keep only" no longer bends the baseline.
- The page says when a baseline cuts through the spectrum, and where.
- Corrected: some packed Origin projects (`.opju`) with comments on a graph couldn't be read.

## 0.18.1 (24 December 2026)

- **Corrected: after reloading the page, work that wasn't saved was often not offered at once,** only the next time the page was opened.
- Corrected: work that had just been opened again could be lost if the page closed within a second or two.
- If two pages are open and one closes with unsaved work, the other offers it, as long as it is empty.

## 0.18.0 (24 December 2026)

Unsaved work is kept, and spectra can be corrected before they are measured.

- **Work that you haven't saved comes back.** If the page closes or the browser crashes, the next visit offers to open the work again. It stays in this browser, on this computer, for a week. You can turn this off under "Save the work", which also removes what was kept. Do that on a computer that others use.
- **Curved baselines** for Raman, absorption and emission spectra. A smooth curve that passes under the bands, for fluorescence under a Raman spectrum, or scattered light as a power of the wavelength. Until now only infrared spectra had this. "Plot what was taken off" shows the curve over the readings.
- **Spikes from cosmic rays** can be taken away. The page says where they were.
- **Emission can be corrected for the detector,** with the factors or the response curve of your instrument.
- **Emission can be corrected for light that the sample absorbs itself** (the inner filter effect), with its absorption spectrum. A quantum yield from such spectra counts the light absorbed accordingly.
- **Absolute quantum yields** from an integrating sphere, with two scans or three. They can be corrected for emission that is absorbed again. Under "Quantum yield", choose "In an integrating sphere".
- All of these steps go into the methods text with their sources, are saved with the work, and can be undone.
- Corrected: the methods text and the axis called Raman spectra emission.

## 0.17.1 (24 December 2026)

Corrections to two-dimensional NMR and diffusion, after two reviews of 0.17.0. **If you used 0.17.0 for an edited HSQC spectrum or for diffusion, please open your files again.**

- **Corrected: in edited HSQC spectra shown as the spectrometer's software had left them, CH₂ groups could be labelled as CH and CH₃, and the other way round.** The signs are now judged in the same way as for spectra worked out from the signals. Work saved with 0.17.0 is put right when you open it, unless you turned the signs round yourself.
- **Corrected: water with a little D₂O for the lock was given the viscosity of pure D₂O,** which made diameters from diffusion about 18% too small. It now has its own. Nothing changes for samples in D₂O.
- Corrected: spectra recorded with TPPI could come out with their signals in the wrong place.
- Corrected: a map from a folder that was never processed was up to 0.09 ppm off.
- Corrected: one end of an axis that runs downwards couldn't be typed in on its own.
- Corrected: the names of molecules in a diffusion spectrum were lost when you calibrated the gradients.
- If a diffusion file doesn't say how long the pulses were or how long the molecules had to move, you are told, and can type it in. The methods leave a gap for what isn't known, also for the gradients, instead of a usual value.
- An experiment that was stopped early opens with what was recorded, and tells you.
- The lines of one multiplet are no longer taken for two molecules in the table for diffusion.
- H2BC and HSQC-TOCSY are known as kinds of their own. J-resolved spectra and series such as those of STD and CEST experiments aren't 2D spectra of this kind, and are refused with a reason. Before, they were drawn as if they were.
- The methods say when only a part of the increments was recorded, name the software of the spectrometer, and include the spectra drawn along the edges of a map.
- **Curves that run back, such as voltammograms, hysteresis loops and isotherms, keep their shape.** Before, their points were put in order, which joined both ways into a zigzag. Both ways share a colour and a name in the key.
- A column of potentials, such as 0.2 to 1 V, is no longer taken for photon energies.

## 0.17.0 (24 December 2026)

Two-dimensional NMR and diffusion.

- Opens COSY, TOCSY, NOESY, ROESY, HSQC, HMQC and HMBC experiments from Bruker, Varian and Agilent, and JEOL spectrometers, and as JCAMP-DX. Both phases are found automatically, or the finished spectrum in the file is used.
- The proton and carbon spectra that belong to a map are drawn along its edges, and a map that is off beside them can be lined up.
- Two maps over each other, each with its colour. CH₂ groups have their own colour in edited HSQC spectra.
- A table of all peaks, a line for a paper, and names beside peaks on the figure.
- DOSY experiments from Bruker spectrometers: a coefficient for each signal, which signals belong to one molecule, its size, and an estimate of its molar mass. Two coefficients for a signal of free and bound ligand, a calibration with a known substance, and a plot of the decays.
- **Corrected: signals of real JEOL files (`.jdf`) came out mirrored in 0.16.0.** If you opened any with that version, please open them again.
- Corrected: near 1.4 ppm in CDCl₃, the middle line of a triplet could be taken for water, and was then cut off at the top of the figure.
- In a figure with several panels, choosing another kind of traces shows them at once. Before, you had to tick them first.
- With many kinds of data open, the row of tabs no longer runs over the list of traces.

## 0.16.0 (24 December 2026)

NMR spectra, from the recorded signal to the list in a paper.

- Opens Bruker folders, one or many at a time, and Varian and Agilent folders, JEOL `.jdf`, JCAMP-DX and text files. Only Bruker's have been tried on real files so far.
- The signal becomes a spectrum here. Phase and baseline are found automatically, and can be changed by hand. The file's own spectrum can be used instead.
- A solvent peak that isn't where it belongs is noticed, and one button moves the spectrum.
- Signals with shifts, patterns, coupling constants and areas, written as papers print them. Numbers of H, patterns and assignments can be typed in, and signals can be marked by dragging.
- Common impurities are pointed out, for seven solvents.
- Concentrations, ligands for each quantum dot, and purity, from an internal standard.
- Areas under the signals, shifts over the peaks and assignments on the figure. Several spectra are moved apart with their names on them, and peaks can be made taller without running into the next one.

## 0.15.0 (24 December 2026)

Bar charts, notes on micrographs, and PDF files.

- Bar charts from a table with names, such as samples or solvents: pasted from Excel, opened from a file, or typed. The table stays under the figure and can be changed there.
- Repeats become a mean with its standard deviation, standard error or 95% confidence interval, with each measurement as a small circle. Errors from a column or typed as 52 ± 3 are used too. The caption says which they are, and of how many measurements.
- Bars side by side, stacked, stacked to 100%, or as points; filled, tinted, outlined or striped; with two vertical axes for two different things.
- The tables of dot sizes, lifetimes and fitted bands can be made into bar charts.
- Text, arrows, boxes and circles on micrographs. Plots take boxes and circles too.
- A dashed box shows where a close-up in another panel or an inset comes from.
- PDF files of figures, equations and structures, through the browser's print window, on a page of their own size.

## 0.14.0 (23 December 2026)

Finishing a figure: axes, notes, insets and undo.

- Two vertical axes, for traces that measure different things. They can take the colours of their traces.
- Type where the vertical axis starts and ends, or hold Shift and drag to zoom to a box.
- A second scale along the top (eV, nm, μm, cm⁻¹ or the spacing d), a break in the horizontal axis, your own step between the numbers, three frames, and grid lines.
- Text, arrows, shaded parts and lines on the figure, which can be dragged or typed into place. Buttons for Greek letters and other symbols.
- Insets: a small plot or micrograph inside another one.
- Each trace can have its own line, width, points and tinted area, and its place in the order. Three more sets of colours.
- Undo and redo, with Ctrl+Z and Ctrl+Y.
- "Use this look again" keeps the look of a figure for the next one, or takes it from saved work.
- Column widths of ACS, Nature, Elsevier and Wiley journals, and TIFF files.
- The caption says what each axis is for, what was left out of the axis, and what an inset shows.
- Long titles stay on the paper in small figures.

## 0.13.0 (23 December 2026)

Maps and 3D plots of excitation and emission.

- "Map and 3D" draws a scan of excitation and emission as a contour map, as a surface or as lines in 3D. Turn it with the mouse, zoom into a map, and read it by moving over it. Any series of at least three spectra can be drawn like this, over time, temperature, pH or concentration.
- Scattered light is found and left out, or bridged with straight lines. The maxima are listed with their excitation and emission wavelengths, and named on the figure.
- Single emission and excitation spectra can be taken out of a scan.
- 3D scans open from text files of HORIBA, Hitachi, Agilent Cary Eclipse and Shimadzu spectrometers, from tables with the wavelengths across the top, and from Origin projects. A scan is one row in the list of traces.
- The caption gives the excitation wavelength, and the methods the slits, where the file says them.
- Axes in nm, eV or cm⁻¹, seven scales of colour, and logarithmic heights. "CSV data" saves a map as one table, which opens again as a scan.
- Fixed: with "Series" open and too few spectra for it, the axis could show the wrong unit.

## 0.12.0 (23 December 2026)

Series of samples, the size of quantum dots, and energy transfer.

- "Series" takes one number from each spectrum, or the points of a table, and plots it against concentration, time, pH or temperature. It fits calibration lines (with the absorption coefficient, detection limit and unknown samples), Stern–Volmer quenching, reaction rates, binding, pKa and activation energies, with error bars and 95% ranges.
- "Dot size" gives the size of quantum dots of ten materials from their first absorption band, and their concentration where the same paper has absorption coefficients. It shows what other published curves would give.
- "Energy transfer" gives the spectral overlap and the Förster distance, and the distance between donor and acceptor.
- Figures can have points, error bars and shaded areas. "Draw as" chooses between a line, points or both.
- Tables of only a few rows open too, from text, Excel and Origin, and are drawn as points. Repeats are allowed.
- Fixed: narrow, strong absorption bands scanned in steps of 1 nm, as nanoplatelets and porphyrins can have them, were taken for the place where the solvent blocks the light. The bands beyond them were left out of the peak list and of other measurements. If a sharp band was missing, measure it again.
- Fixed: at some window widths the row of tools ran past the edge.

## 0.11.0 (23 December 2026)

Smooth spreads of decay rates.

- "Lifetime" also fits a log-normal spread of rates, a gamma spread and a stretched exponential, beside one to three exponentials. Each gives its lifetime, its width and both averages, with error bars, working, caption and methods. A series of decays can be fitted with any of them.
- It says when a smooth spread fits as well as two or three lifetimes, when the lifetimes change with the range that is fitted, and when the averages depend on the model.
- Fixed: when the fit began after a short instrument response was over, no error bars were given, and one lifetime could be called enough where two were needed.
- Fixed: the end of an instrument response with no background counts at all was taken for background, which made short lifetimes come out wrong. If you fitted with such a response, fit again.
- Fixed: a fit that began before the pulse could stop at a poor answer when there was almost no background.
- Lifetimes fitted with an instrument response may change slightly, within their error bars, because the response is now moved only as far as the data call for.

## 0.10.1 (23 December 2026)

- When a structure is put on the figure, the page scrolls to it.

## 0.10.0 (23 December 2026)

Chemical equations and reaction schemes, and a better way to draw structures.

- A new page, "Equations and structures", works without a spectrum. Type an equation and it is set as in a journal, with charges, states, isotopes, and text over and under the arrows.
- Equations are checked and balanced, also those with drawn structures in them. Molar masses are listed.
- "Copy for Word" gives Word's own equations, and schemes as sharp drawings at their printed size. Word can number them.
- Saves PNG, SVG, a Word file, LaTeX for mhchem, and `.mol` files. Pictures and Word files saved here can be opened and changed again.
- New drawing tools for structures, on this page and for figures. They show the structure as it will be printed, with ChemDraw's keys, chains, rings that snap on, undo, and labels such as CO2H that count in the formula. An atom with too many bonds is marked.
- 40 more molecules to start from.
- Saved work holds both pages.

## 0.9.0 (23 December 2026)

X-ray powder diffraction.

- Opens Bruker and Siemens `.uxd`, `.raw` and `.brml`, PANalytical `.xrdml`, Philips `.udf` and `.rd`, Rigaku `.ras`, `.rasx` and `.asc`, and text in columns. Only `.uxd` and the first kind of `.raw` could be tried on real files.
- Patterns are plotted against 2θ or q, with a row of lines under the plot for each crystal that you choose. The planes can be written on the peaks.
- "Peaks and sizes" finds peaks and gives spacings, widths and crystallite sizes with Scherrer's equation.
- "Which crystal" compares the whole pattern with 65 crystals and your own, one after the other for mixtures.
- "Fit the pattern" fits all of it at once, for the cell, the size of the crystals and how much there is of each.
- Opens crystal structures, `.cif`. They are compared with diffraction patterns and with micrographs, and kept with saved work.
- "Take off the baseline" works for diffraction patterns too.
- The example has two simulated patterns of CdSe dots.
- Labels of different traces no longer run into each other.
- Fixed: the first click on a tool was lost if the name of a trace had just been edited.

## 0.8.0 (22 December 2026)

Electron micrographs and EDX spectra.

- Opens TEM, STEM and SEM pictures with their scale: Gatan `.dm3` and `.dm4`, TIA `.ser`, MRC, and TIFF from most microscopes. For PNG and JPEG pictures, draw along the printed scale bar.
- Micrographs get a scale bar, brightness, contrast and gamma, can be zoomed, and go beside spectra as panels of one figure. PNG, SVG, the Word file and saved work hold them.
- "Particles" finds, outlines and measures particles, with a histogram of their sizes over one picture or several. Outlines can be added and removed by hand.
- "Distances" and "Line profile" measure along lines, and find the spacing of fringes.
- "Lattice" measures spacings and angles in a Fourier transform or a diffraction pattern, and compares them with 65 crystals or your own cell.
- "Scale" corrects the size of a pixel.
- EDX spectra from `.ser`, `.msa` and text files are plotted in keV, and "Elements" names the lines on the figure.
- The caption and methods text describe all of these.
- The example has two simulated micrographs and an EDX spectrum.

## 0.7.1 (22 December 2026)

- Fixed: the caption of a fit with a single band spoke of several.

## 0.7.0 (22 December 2026)

Figures with several panels, preparing data, and overlapping bands.

- "+ Add a panel" keeps a plot and starts another beside it. Panels can be moved, removed, or take the full width, and are lettered a, b, c in the style you choose. PNG, SVG, CSV, the Word file and saved work hold the whole figure.
- The caption and methods go through the panels, and say once what holds for several of them.
- "Prepare the data" subtracts a blank, sets the baseline to zero, multiplies for a dilution, smooths, cuts the range, and averages repeats. Recorded readings are kept, and each step is written into the methods.
- "Fit bands" takes overlapping bands apart, as Gaussian, Lorentzian or pseudo-Voigt bands on no baseline, a flat one or a sloping one. It gives error bars, residuals and the fits with fewer and more bands, and can fit a series of samples in one go.
- A trace can be copied, to compare it before and after a change.
- Fixed: the position written under a negative CD band could run over the frame.

## 0.6.0 (22 December 2026)

Origin, Excel and ChemDraw files, and saved work.

- Opens Origin projects, `.opj` and `.opju`, without Origin. Graphs come first, because they show which traces belong together, and then the sheets.
- Opens Excel workbooks, `.xlsx`, `.xlsm` and `.xls`. Charts come first, and then the tables in each sheet.
- A window to choose what to plot, with a search and a preview.
- Cells copied from a spreadsheet can be pasted onto the page.
- Puts molecules from ChemDraw files, `.cdx` and `.cdxml`, on the figure.
- "Save the work" keeps the figure with its traces, settings, measurements, structures and text in one file, which opens again as it was. Ctrl+S does the same.
- "Remove all" can be undone, and the page warns you before it closes with unsaved work.
- In text files, columns that only number the rows, or repeat the horizontal axis in another unit, are no longer plotted. Columns of volts and amperes over time are no longer taken for decays.
- Fixed: the caption had a stray comma when one of the traces was of the kind "Other".

## 0.5.1 (22 December 2026)

Corrections, most of them found by trying real ATR infrared spectra.

- Fixed: a peak could be placed several nm from its top, and sometimes much further, when a neighbour was almost as high, because the curve was fitted across both. This affected absorption spectra most, in every version since 0.2.0. If you measured a peak that has a close neighbour, measure it again.
- Fixed: noise in infrared spectra saved with more readings than the resolution gives, as FTIR software often does, could be listed as bands.
- Fixed: transmittance above 115%, which ATR can give, was cut off at the top of the figure.
- Fixed: with many bands ticked, their names could run out of the frame. The weakest are now left out where there is no space, and a message says how many.
- Traces of the diamond in an ATR accessory (1900 to 2400 cm⁻¹) are marked, and so are lines of water vapour that run into each other. Neither goes into the list for a report unless you tick it.
- An infrared band gets no width when the trace stays above half of its height across a neighbour. Before, it got the width of the group.
- Infrared bands are found several times faster.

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
