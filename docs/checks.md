# How the measurements were checked

[Guide](README.md) · [Open Quantaplot](https://finnpurcellmilton.github.io/quantaplot/)

Two kinds of checks were made.

- **Checks that you can run yourself.** `npm run validate` measures data with a known answer: certified fits of [NIST](https://www.itl.nist.gov/div898/strd/), and simulated spectra, decays, runs and pictures. They also run on GitHub before any new version is published. See the [results](../validation/RESULTS.md) and [how they work](../validation/README.md).
- **Checks against real files and other programs,** which are listed here. The files belong to others or hold unpublished work, so they aren't in this repository. The simulated sets in these tables are larger or harder than those that you can run. Most were measured when a tool was written or changed, and not all of them again for the newest version. The checks that you can run yourself are made again for each version.

## Peaks, bands and series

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
| [Typed formulas](formula.md) | The 26 certified nonlinear fits of NIST that have one variable, without start values | All 26 are found. The values agree to 6 figures or more, and the errors to 7. From the poorer of the two guesses that NIST gives, 23 are found, and the other three come with a warning that there is a better fit |
| Typed formulas put together at random | 873 formulas with up to 9 values, on made-up curves with noise | In 863, the fit is at least as close to the readings as the true curve, give or take 5%. In the other 10 it isn't. These have very high powers, poles between the readings, waves faster than the readings, or an axis that hardly changes |
| Sizes and concentrations of quantum dots | 390 simulated spectra with noise, for 13 of the curves, with the answers worked out separately in Python | Sizes are within 0.4%, and concentrations within 1.1%. This checks the sums and the reading of the band, not the published curves themselves |
| Förster distances | 120 simulated pairs, integrated with SciPy, with the constant worked out from Avogadro's number | All within 0.2% |

## Baselines and corrections

| What | Against | Result |
| --- | --- | --- |
| Curved baselines | 1,560 simulated Raman spectra, with no to much noise and backgrounds up to 50 times as strong as the bands. The width of the widest band was given | Where the background is at most as strong as the bands and the noise is up to 2%, the heights of bands are typically 3 to 5% out, and 90% are within 14%. With backgrounds 50 times as strong they are typically 6% out, and 90% are within 20%. Where the background itself bends within 250 to 400 cm⁻¹, as that of glass can, 90% are within 26% |
| Curved baselines | 25 real Raman spectra, at the settings that are suggested. Their true background isn't known, so this was judged by eye | The curve follows the background in all of them. In one it runs a little above the readings in places, and the page says so. No band was taken for a spike |
| Spikes | 600 simulated Raman spectra with 1,181 spikes of one to three readings | 1,120 found, and 1 wrong one. Most of those missed are small and three readings wide, as sharp bands are too |
| Scattered light | 500 simulated absorption spectra with noise | The power of the wavelength is typically 0.01 out, and the absorbance subtracted at the band 0.0006 |
| Scattered light | 70 real absorption spectra without any, to which a known amount was added: an absorbance of 0.01 to 0.2 at 600 nm, with n from 1.5 to 4 | At 400 nm, where that is 0.02 to 1.0, the amount subtracted is typically 0.01 to 0.02 out, and 90% are within 0.11 |
| Scattered light | 863 real absorption spectra, most of them of quantum dots | In 677 of them something is subtracted. In the other 186 the page says why nothing can be. No result goes more than 0.01 below zero, unless the spectrum did so before or the page says that the readings there can't be trusted |
| Inner filter effect | 12 pairs of an excitation and an absorption spectrum of a dye, which should have the same shape. The concentration wasn't recorded, so it was fitted | They differ by 13 to 24% before, and by 3 to 9% after. A detector close to its limit would explain some of that too |

## Quantum yields and lifetimes

| What | Against | Result |
| --- | --- | --- |
| Absolute quantum yield | 500 simulated measurements in a sphere, with counting noise | Typically 0.2 percentage points out, and 95% within 0.6. If the lamp changes by 0.5% between scans, it is 0.4 and 2.5 |
| Relative quantum yield | 84 yields worked out earlier in spreadsheets | 72 match when the spreadsheets' formula is used. In the other 12, a number couldn't be traced to its file |
| Lifetimes, tail fits | 12 fits by HORIBA's DAS6 software of real decays, over the same range | 17 of 18 lifetimes agree within 1.3%. The other differs by 10%, where this program's fit is slightly closer to the data |
| Lifetimes, two or three with an instrument response or from the tail | 7 full DAS6 reports | In 5, all 14 lifetimes agree within their error bars. The settings of the other 2 couldn't be matched |
| Lifetimes and their error bars | 240 simulated decays with known lifetimes and an instrument response | Averages are within 0.5% of the truth, and the error bars match the real scatter |
| Smooth spreads of rates | Separate programs in Python: 18 fits of 6 real decays, and 28 of simulated ones, over the same range | All lifetimes and widths agree to the figures shown, and so do the averages of the real ones |
| Smooth spreads of rates, simulated | 170 decays added up from many emitters with a log-normal or gamma spread, with an instrument response or from the tail | With a response, lifetimes, widths and averages are on average within 0.5% of the truth. From the tail, lifetimes and averages come out up to 4% too long |
| Telling a spread from separate lifetimes | The same 170, and 200 with two or three real lifetimes | For all 170 it says that a smooth spread does as well as two lifetimes. It never prefers a spread for the 200. The warning that lifetimes change with the range came up wrongly for 5 of the 170 decays that have two real lifetimes |

Those spreadsheets used absorbance itself where the exact equation has 1 − 10^−A. Quantaplot uses the exact form, and shows what the shortcut would give when the two differ. Band gaps from Tauc plots have been checked on simulated edges and by eye on real ones, not against published values. The g-factor sums are checked too, but not yet against values worked out by other software.

## Maps

| What | Against | Result |
| --- | --- | --- |
| Maps: contours and heights | contourpy and SciPy, on 60 made-up landscapes | The 300 areas inside contours and 1,200 heights are the same, to rounding |
| Maps: maxima | 300 simulated scans with noise and 586 known bands, three quarters of them with scattered light | All found, and none that weren't there. Half of the emission maxima are within 0.1 nm of the truth and 95% within 0.5 nm. For excitation, in steps of 5 or 10 nm, it is 0.3 nm and 1.5 nm |
| Maps: scattered light | The same scans | Found in all 225 that have it, and in 2 of the 75 that don't, where a band lies close to the excitation |

## Electron microscopy

| What | Against | Result |
| --- | --- | --- |
| Particle sizes | 150 simulated micrographs with 34,093 particles, 12 to 80 pixels across, flat or round, some touching, with noise and blur | 92% found, and 1.5% extra that weren't there. The mean diameter of a picture is typically 1% out. For particles more than 24 pixels across, 95% of the means are within 3%. For smaller ones they can be 10 to 15% out, and a note says so |
| Particle sizes in crowded, high-resolution pictures | 72 simulated pictures with 11,662 roundish quantum dots, with film grain and uneven support | 94% found, and 41 that weren't there. The mean diameter of a picture is typically 0.6% out, and 95% are within 3.5%. The worst, very faint dots of 3 nm, are 9% too small. The spread comes out about 8% too wide |
| Thousands of small particles in a large picture | 18 simulated pictures, 2048 and 4096 pixels wide, with 118,000 particles 12 to 70 pixels across | Where they lie apart, 97 to 100% are found and the mean is within 2%. In a crowd, 92 to 99% are found and the mean is 1 to 8% too small. For those only 12 pixels across, 76% are found, and some of the outlines hold two |
| Particle sizes in real pictures | 90 high-resolution pictures of seven samples of quantum dots, with 4,303 lines drawn across 3,193 dots by hand in ImageJ | 88% of the dots found. Of the 88 pictures with at least 8 lines, the mean is typically 4% from the one by hand, within 10% in 92%, and 20% out in the worst. A single outline is 10 to 15% out in four pictures of five, and one dot in eight is more than 20% out. This makes the spread 1.2 to 1.8 times as wide as by hand. Nothing in a picture told how far out its outlines are, and taking off a fixed amount helped some pictures and spoilt others. So the page says what the spread may be nearer to, and compares the outlines with lines that you draw |
| Lattice spacings from spots | 240 simulated high-resolution pictures of the 65 crystals, with much noise | Half of the 1,259 spacings are within 0.08% of the truth, and 95% within 0.5%. One spot wasn't real. The right crystal is in the list of six in 228, and first in 167 |
| Spacings from rings | 150 simulated diffraction patterns, most with a beam stop | 95% are within 0.3%. The right crystal is in the list of six in 135, and first in 87 |
| Spacings from rings, real patterns | A separate calculation in Python, on 2 patterns | All 6 agree within 0.3% |
| Lines of a crystal | pymatgen and GEMMI, for 67 crystals | Every line is where they have it. Strengths typically agree within 0.2% |

## AFM images

| What | Against | Result |
| --- | --- | --- |
| Levelling of AFM images, simulated | 240 images of flakes that cover 20 to 55% of a tilted ground, some also bent or with jumping scan lines | Nothing but the noise was left in any of them. The thickness of the flakes is typically 0.2 to 0.3% out. If each scan line is only matched to the last, it comes out 3% too low |
| Step heights, simulated | 1,200 lines over steps of 0.34 to 100 nm | For 1 nm with noise of 0.1 nm, typically 0.02 nm out on a levelled image and 0.035 nm on a tilted one. The error bars fit where the noise is random. On ground with slow waves, they are too short by up to half. Where the noise is about a quarter of the step, 11 to 16% of the steps weren't found |
| Lines without a step | 1,200 simulated ones, half of them over wavy ground | No step was found on plain noise. On wavy ground, one was found by mistake in 5 to 9% of the lines |
| Heights of particles, simulated | 480 balls of 5 to 11 nm, felt by a tip with a radius of 10 nm | All found, and none that weren't there. The mean is within 0.02 nm of the truth, and a single height is typically 0.1 nm out |
| Roughness | SciPy, on 53 channels of real AFM files | Sq, Sa, Sz, skewness and kurtosis are the same to 10 digits |

## XPS

| What | Against | Result |
| --- | --- | --- |
| Fits of states | SciPy, on 45 regions of 12 real files | In 36, both find the same best fit. The energies of its 70 states agree within 0.0002 eV, and their areas within 0.003% of the whole. The other nine hold no clear line. The two end up apart there, and Quantaplot warns you |
| Tougaard's background | CasaXPS, on a real Fe 2p region | Within 0.05% |
| Distance of the two lines of a level, when it is fitted | The table that the program uses otherwise, on real spectra | Pt 4f 3.32 eV (3.35 in the table), Pd 3d 5.29 (5.26), Ag 3d 6.01 (6.00), Ti 2p of TiO₂ 5.71 (5.75) |
| Elements in surveys | 24 real surveys of metals and compounds that the file names, such as CuO, NiO, Cr₂O₃ and SnO₂ | The elements of the compound are suggested in all. Some weak ones that are hardly there come up as well, such as Mg in CuO. Judge for yourself |
| States, compositions, cross sections and escape depths | Simulated spectra and published values | Part of the [checks that you can run](../validation/RESULTS.md) |

## Powder diffraction

| What | Against | Result |
| --- | --- | --- |
| Diffraction peaks | 65 simulated patterns of 12 nm crystals, with noise, each with 200, 500, 2,000 and 10,000 counts at the tallest peak above a background of 100. They have 240 peaks that stand alone | 230 to 238 found, and at most five that weren't there. Half are within 0.002° of the truth with 2,000 counts, and within 0.009° with 200. Sizes are typically 0.5% out with 10,000 counts, 1.2% with 2,000, 3% with 500 and 6% with 200. The truth is within twice the error for 94 to 97% of them |
| Which crystal it is | 260 such patterns, with crystals of 4, 12, 30 and 50 nm, the 30 nm ones all lying partly in one direction | The right crystal is in the first three in all 260, and first in 225. Where another comes first, their patterns are nearly the same |
| Fits of the whole pattern | The same patterns | Sizes are typically 1% out at 4 and 12 nm and 3% at 50 nm, and the worst is 25% out. Cells are typically 0.1% out at 4 nm and 0.02% at 12 nm |
| Shares in a mixture | 11 simulated mixtures | 10 within 1.2 percentage points of the truth. The other, PbS with silicon, gives 63.7% where pymatgen's pattern has 60%, because that leaves out part of how lead scatters X-rays |
| Sizes of quantum dots | 12 patterns added up atom by atom (Debye's formula) for balls of CdSe and PbS, 2.5 to 7 nm across | Diameters are within 3% and cells within 0.3% |

## NMR

| What | Against | Result |
| --- | --- | --- |
| NMR signals | 200 simulated proton signals of 3 to 7 groups of H each, 1,031 in all, with noise and at a random phase. They were turned into spectra and listed without any help | 1,029 found, and one that wasn't there. All shifts are within 0.01 ppm, 95% of the couplings within 0.01 Hz, and 95% of the areas within 1.2%. The pattern is right for 1,018, and most of the others are septets whose outer lines are lost in the noise. All numbers of H are guessed right in 188 of the 200 |
| NMR patterns that are harder | 720 simulated signals of 14 patterns, with couplings down to 1.3 Hz in lines 1 to 1.6 Hz wide, some leaning to one side | 671 have the right pattern and couplings. The others mostly miss the smallest coupling |
| NMR phase | 240 simulated signals, turned by any angle | All set right within 6° |
| NMR spectra from the signal | TopSpin's spectra of the same 15 real signals, proton and carbon at 400 MHz | 190 of its 194 peaks (at least 5% of the tallest) are found, half of them within 0.02 Hz and 95% within 0.4 Hz. Of 69 areas, half agree within 2% and 56 within 8%. The others are weak signals beside strong or wide ones, where the baseline decides |
| Peaks of 2D NMR spectra | 200 simulated spectra (HSQC, COSY and HMBC) with 1,805 peaks that don't overlap, with noise and at a random phase | All found, and none that weren't there. Shifts are within 0.02 ppm for hydrogen and 0.05 ppm for carbon. The sign of CH₂ groups is right in 119 of the 120 edited HSQC spectra |
| 2D NMR spectra from the signals | TopSpin's own spectra of cyclosporin (COSY, HSQC, HMBC) | 177 of its 180 peaks (at least 10% of the tallest) are found here too, all with the same sign. They are typically 0.001 ppm apart for hydrogen and less than 0.1 ppm for carbon |
| Diffusion | 120 simulated mixtures of one to three molecules, whose coefficients differ by 40% or more | The right number of molecules in 119. All their coefficients are within 1%. Those of the 691 single signals are typically 0.2% out, and 2.6% at most |
| The time in the equation of diffusion | The gradients added up in small steps, for single and bipolar pulses, rectangular and half-sine | All agree within 0.005% |

## HPLC and GC

| What | Against | Result |
| --- | --- | --- |
| Areas of chromatogram peaks | 400 simulated runs with 2,261 peaks, 10 to 1,000 mAU high, with noise, some tailing and a baseline that climbs or falls evenly. Neighbours are at least a resolution of about 1 apart | 2,243 found, and none that weren't there. Areas are typically within 0.3% where a peak stands apart (95% within 2.5%), and 0.6% where neighbours overlap (95% within 5%). Next to a peak more than ten times as high they are typically 4% too small, and up to 26% |
| The same, where the baseline bends | 800 simulated runs with 5,408 peaks, whose baseline climbs by 5 to 20 mAU as in a gradient, or swings in waves | With little tailing, areas are typically within 0.3%, but 4% of them are more than 10% out. With long tails they are typically within 2%, and 19% are more than 10% out. Quantaplot marks six in ten of these with "~". In 446 of the runs it also lists the end of the gradient or a wave as a peak |
| Areas of chromatogram peaks, real runs | The areas in the instruments' own results, for 382 peaks in Chromeleon, LabSolutions, ChemStation and AIA files | Of 208 peaks that stand alone, half agree within 2% and three quarters within 10%. The rest differ in where the line under the peak goes. Of all 382, 65% agree within 5%. Retention times are typically within 0.001 min |
| Plate numbers and symmetry factors, real runs | The same files, where they list them (161 and 149 peaks) | Half agree within 1.3% and 2.4%, and nine in ten within 7% and 11% |

## Voltammograms

| What | Against | Result |
| --- | --- | --- |
| Redox couples | 1,200 simulated voltammograms of 240 molecules at five scan rates each, from the equation of diffusion, with fast electrons, up to 1% noise and some current that charges the electrode | All found, and 2 that weren't there. Half-wave potentials are typically 0.4 mV from the truth (95% within 1.2 mV). Peak currents are within 0.5% of the Randles–Ševčík equation (95% within 1.7%), and the share that comes back within 0.5% (95% within 2.1%) |
| Diffusion coefficients from scan rates | The same molecules | Typically 1% out (95% within 5%, the worst 14%) |
| Overpotentials and Tafel slopes | 200 simulated sweeps of catalysts for hydrogen or oxygen, with slopes of 30 to 120 mV/decade, 1% noise, some current that charges the electrode, and up to 0.3 Ω cm² left uncorrected | Overpotentials at 10 mA cm⁻² are within 0.1 mV (95% within 0.4 mV). Slopes are typically 3% too large (95% within 5%), and within twice the error given in 94% |
| The same, real sweeps | [Three NiFe catalysts](https://doi.org/10.5281/zenodo.8031660) in 1 M KOH, measured again with a short script in Python | Overpotentials agree within 0.3 mV, and slopes over nearly the same range within 3% |

## Batteries

| What | Against | Result |
| --- | --- | --- |
| Capacities, real files | The charges and discharges in 3 files of Neware and Maccor, added up with a short script in Python from the steps and the capacities in the files | All 46 agree |
| Capacities from the current and the time, real files | What the instrument had counted, in 9 files of Neware, Maccor, PEC, Landt and BioLogic | Typically within 0.01% in 7 of them, and within 0.1% in the other 2 |
| The same, and coulombic efficiencies | 60 simulated cells with 510 cycles, of which half have no capacity in the file, and some of these no reading where the current is switched. [You can run it yourself](../validation/RESULTS.md) | All cycles are found. Without such a reading, capacities are typically 0.7% out (95% within 4%), and never by more than the page says. Coulombic efficiencies that the instrument counted are within 0.04% in 95% |

## Impedance

| What | Against | Result |
| --- | --- | --- |
| Reading files | The 17 sample files of [impedance.py](https://github.com/ECSHackWeek/impedance.py), from seven makers' programs, read by impedance.py itself | All 855 readings are the same |
| Fits of circuits | The same files, 148 fits, each continued by impedance.py from where Quantaplot stopped | 132 can't be improved. In the other 16 impedance.py goes where Quantaplot doesn't let a value go, such as an n below 0.4. None of these is a circuit that Quantaplot would suggest |
| The check of the data (Kramers–Kronig) | The same files, impedance.py's "lin-KK" with as many elements | What is left over is the same, to 0.00003 of the size of the impedance |
| Fits, D, k⁰ and the check again | Simulated cells, with diffusion worked out in 600 slices | See [Results](../validation/RESULTS.md#impedance) |

## DSC and TGA

| What | Against | Result |
| --- | --- | --- |
| Glass transitions | 2,000 simulated DSC runs of polymers, at 5, 10 and 20 °C/min, with noise and a bent baseline. 40% of the samples had aged | 1,987 found. Of the other 13, three were put at a temperature 20 to 30 °C too high, and one was taken for a peak. Midpoints are typically 0.06 °C from the truth (95% within 0.5 °C), and 0.4 °C (95% within 1 °C) in aged samples. The step in the heat capacity is typically 3% out (95% within 15%, and within 22% in aged samples) |
| Melting and crystallisation | The same runs. Half of them crystallise as they are heated | All 2,000 melting peaks and 987 of the 1,000 others found. Temperatures are typically 0.1 °C out (95% within 0.5 °C). Heats of melting are typically within 0.3% where the peak stands apart (95% within 1.3%), and 1.2% where it runs into another (95% within 6.5%). For crystallisation on heating it is 0.8% (95% within 4.5%) and 2.6% (95% within 16%) |
| Mass losses | 1,000 simulated TGA curves with 2,536 steps, with noise | All 1,769 steps that stand apart found, and none that weren't there. Losses are typically 0.06% of the sample's mass out (95% within 0.17%), and temperatures 0.4 °C (95% within 2 °C). Of the 767 steps that run into another, 742 were found, with losses typically 0.14% out (95% within 1.6%, the worst 14%) |
| Mass losses, a real run | The four losses that the operator of the instrument had marked | The same to 0.004% of the mass, between the same temperatures |

## Light scattering

| What | Against | Result |
| --- | --- | --- |
| Particle sizes from the decay (DLS) | The Z-averages in 20 real Zetasizer files, for 1,103 correlograms, with the range that its program had fitted | For narrow samples (polydispersity index up to 0.3) half agree within 0.13% and 90% within 2.9%. From 0.3 to 0.6 half agree within 1.9%, and above that within 13%, because the answer then depends on the way of fitting. If Quantaplot chooses the range, it is 0.19%, 4.2% and 16% |
| The same, from another instrument | The mean sizes in 39 workbooks of a Litesizer, all of broad samples | They typically differ by 10%. Its program must fit differently, and I couldn't find out how |
| The same, simulated | 1,000 correlograms with noise, of particles of 10 to 1,000 nm | Sizes are typically within 0.2% where the polydispersity index is below 0.1, 0.6% up to 0.2, and 2% up to 0.43. The index comes out too low for broad samples, by 0.03 at 0.15 and 0.11 at 0.3, as is known of this method |
| Peaks of size distributions | The export of the Zetasizer program, for 151 measurements | Mean sizes agree within 0.03%, and shares within 0.1 percentage points |
| D10, D50 and D90 | 17 values from the undersize columns of a Zetasizer's exports, and 167 values that a Litesizer's program states | Zetasizer: half agree within 0.02%, and all within 0.07%. Litesizer: half within 0.06% and 90% within 0.08%. The other 12 are nearly all D10 by number, where the stated value doesn't fit the file's own distribution either |
| Zeta potentials | The values in the same files, for 310 measurements | The means of the curves are the same. Worked out from the mobility, they agree within 0.3% |

## Many files at once

| What | Against | Result |
| --- | --- | --- |
| Values marked as far from the others, where nothing is wrong | 30,000 simulated columns for each number of samples from 5 to 40, and 8,000 for 60 to 200, with values that scatter like a bell curve | 0.7 to 1.3% of the columns have a marked value. The aim was 1% |
| The same, where one value is off by ten standard deviations | The same columns | Found in 15% with 5 samples, 36% with 6, 83% with 10, 94% with 15 and 99% with 20 |

## Gas adsorption

| What | Against | Result |
| --- | --- | --- |
| Surface areas (BET) | The areas in five reports of a Micromeritics program, fitted over the same range | The same within 0.0001 m²/g, and C within 0.002%. The micropore volumes of the t-plots agree within 0.0005% |
| Surface areas, chosen range | Nitrogen on four reference materials of BAM (P109, P114, P115 and P116), whose certified areas are 1396, 24.5, 147 and 325 m²/g | 1375, 24.7, 150 and 335 m²/g, which is 1 to 3% away. All but the third are within the uncertainty of the certificate |
| Surface areas and t-plots | [pyGAPS](https://github.com/pauliacomi/pyGAPS), a Python package, over the same ranges of the same four | The same to all digits |
| Pore sizes (BJH) | pyGAPS, for the same four | Volumes agree within 2%, and the peaks within 0.2 nm for pores up to 5 nm |
| The same, against reports | Ten distributions in the same five reports, all of active carbons | Volumes agree within 0.01% in six. In the other four, the report shifts all diameters by the same 0.1 to 0.5 nm, and I couldn't find out why. That moves pores across the limit of 1.7 nm, and the volumes then differ by 5 to 80%. Don't use this method for solids whose pores are nearly all that narrow |
| Pore sizes, simulated | 1,000 isotherms with noise, of cylinders 3 to 30 nm wide | The peak is typically 3% from the true width (95% within 12%), which is about the distance between two readings |
| Micropore volumes, simulated | 1,000 isotherms with noise, 0.05 to 0.45 cm³/g | Typically 1.7% out (95% within 2.3%) |

## Chemistry and Word

| What | Against | Result |
| --- | --- | --- |
| Formulas and molar masses of structures | PubChem, for the 53 molecules in the list | All agree |
| Balancing of equations | A separate solution with SymPy, for 70 equations, 23 of them with charges | The same numbers in 66. The other 4 can't be balanced, or in more than one way, and it says so |
| Molar masses of formulas | pymatgen, for 59 formulas, some with brackets or water of crystallisation | All agree within 0.04% |
| Equations for Word and LaTeX | Word for Windows, 103 equations, and pdfLaTeX with mhchem, 628 equations, with every special sign | All open, without errors |
| The page for Word | Pasted into, and opened in, Word for Windows | The figure keeps its size and Word numbers the caption. Other word processors haven't been tried |
| The sums in the working | Done again by a script, on 420 real spectra, 117 CD files, 11 decays, 332 infrared spectra and 301 spectra with fitted bands | All 22,144 agree to the last figure shown |

## PDF files

These are 264 drawings of every kind that the page makes, from plots and maps to micrographs and equations.

| What | Against | Result |
| --- | --- | --- |
| How they look | Chrome's own drawing at 288 dpi, with the same font, against the PDF in MuPDF, Poppler, and PDFium, which Chrome and Edge use | The typical one differs in 0.2 of 10,000 dots, and 90% in fewer than 1. The worst, a tiny equation in PDFium, differs in 50, because the program rounds the page to whole dots |
| Their text | The words of the drawings, 6,226 in all | All are in the file, and can be searched for and copied |
| Their form | Ghostscript, set to stop at any warning, and qpdf | No complaints |
| In LaTeX | pdfLaTeX, with 40 of them | All are taken in |

They haven't been tried in Illustrator, Acrobat or Affinity.
