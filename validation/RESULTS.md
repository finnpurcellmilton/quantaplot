# Results

Written by `npm run validate -- --write` for version 0.29.0. [What this is](README.md).

## Gas adsorption

Isotherms of nitrogen at 77 K: from the BET equation itself, and from solids whose pores are cylinders that empty where Kelvin's equation says so.

| What | On what | Result | Limit |
| --- | --- | --- | --- |
| Surface area (BET), in the usual range | 100 exact isotherms of 5 to 1000 m²/g | Half within 0.000001%, 95% within 0.000001% | 0.00001% and 0.00001% |
| The constant C | the same | Half within 0.000001%, 95% within 0.000001% | 0.00001% and 0.00001% |
| Surface area, in the range that Quantaplot chooses | the same, with noise of 0.2% | Half within 0.079%, 95% within 0.23% | 0.2% and 0.6% |
| Volume of micropores (t-plot) | 60 solids, noise 0.1% | Half within 0.26%, 95% within 0.66% | 0.8% and 2% |
| The surface outside of them | the same | Half within 1.8%, 95% within 12% | 5% and 20% |
| Width of pores (BJH) | 60 solids with pores of 4 to 25 nm | Half within 3%, 95% within 8.5% | 8% and 15% |
| Their volume | the same | Half within 0.52%, 95% within 1.1% | 1.5% and 3% |

## AFM images

Surfaces whose heights are known, tilted and with noise.

| What | On what | Result | Limit |
| --- | --- | --- | --- |
| What levelling leaves of a tilt, beyond the noise | 40 images with a flake on a tilted ground, noise 0.05 nm | Half within 0.15 pm, 95% within 0.46 pm | 0.4 pm and 1.2 pm |
| Thickness of the flakes after levelling | the same, 0.7 to 5 nm | Half within 0.57 pm, 95% within 1.3 pm | 1.5 pm and 4 pm |
| Height of a step along a line | 200 lines over steps of 0.5 to 5 nm on a slope, noise 0.1 nm | Half within 23 pm, 95% within 70 pm | 60 pm and 200 pm |
| Two error bars | the same | The truth is inside in 96.0% | 95% promised, 88 to 99% allowed |
| Roughness Sq of a wave | 20 sine waves | Half within 0.000001%, 95% within 0.000001% | 0.00001% and 0.00001% |
| Roughness Sa of a wave | the same | Half within 0.013%, 95% within 0.084% | 0.04% and 0.25% |

## Peaks and bands

Spectra added up from bands at random places, with noise.

| What | On what | Result | Limit |
| --- | --- | --- | --- |
| Place of an emission band | 200 spectra, noise 0.5% | Half within 0.038 nm, 95% within 0.1 nm | 0.1 nm and 0.25 nm |
| Its width | the same | Half within 0.26%, 95% within 0.72% | 0.8% and 2% |
| Its place once the axis is in eV | the same, against the exact answer | Half within 0.021 meV, 95% within 0.21 meV | 0.06 meV and 0.6 meV |
| Its area in eV, against that in nm (Jacobian) | the same | Half within 0.00027%, 95% within 0.00043% | 0.0008% and 0.0012% |
| Overlapping bands, taken apart | 90 spectra of one to three bands, noise 1% | 180 of 180 found, and none that weren't there | at least 177, and at most 0 wrong |
| Their places | the same | Half within 0.24 meV, 95% within 0.72 meV | 0.6 meV and 2 meV |
| Their areas | the same | Half within 0.3%, 95% within 1.1% | 0.8% and 3% |
| One error bar | the same, for places, widths and heights | The truth is inside in 70.0% | 68% promised, 60 to 78% allowed |
| Two error bars | the same | The truth is inside in 95.6% | 95% promised, 90 to 99% allowed |
| Infrared bands | 40 spectra in % transmittance, noise 0.05% | 400 of 400 found, and none that weren't there | at least 396, and at most 2 wrong |
| Their places | the same, read every 2 cm⁻¹ | Half within 0.024 cm⁻¹, 95% within 0.066 cm⁻¹ | 0.06 cm⁻¹ and 0.2 cm⁻¹ |

## Chromatograms

Simulated runs of 10 minutes with four to seven peaks, some of them tailing, on a baseline that drifts.

| What | On what | Result | Limit |
| --- | --- | --- | --- |
| Peaks | 120 runs, 10 to 500 mAU high, noise 0.05 mAU | 660 of 660 found, and none that weren't there | at least 647, and at most 2 wrong |
| Areas of peaks that stand apart | those with 12 standard deviations or more to a neighbour | Half within 0.25%, 95% within 0.81% | 0.8% and 2.5% |
| Areas of close neighbours | the others, unless a neighbour is ten times as large | Half within 0.23%, 95% within 1% | 0.6% and 2.5% |
| Retention times | all peaks without a tail | Half within 0.0014 s, 95% within 0.008 s | 0.004 s and 0.02 s |
| Plate numbers | peaks that stand apart, without a tail | Half within 0.38%, 95% within 0.81% | 1% and 2.5% |

## Powder diffraction

Patterns with lines where Bragg's law puts them and as wide as Scherrer's equation says, from copper with both of its Kα lines, spread by an instrument of 0.1°, and counted.

| What | On what | Result | Limit |
| --- | --- | --- | --- |
| Peaks | 30 patterns of gold crystals, 6 to 30 nm | 120 of 120 found, and 1 that wasn't there | at least 118, and at most 2 wrong |
| Angles | the same | Half within 0.0012°, 95% within 0.0086° | 0.003° and 0.025° |
| Sizes of the crystals | the same, from each peak | Half within 1.3%, 95% within 5.7% | 4% and 15% |
| Two error bars | the same | The truth is inside in 95.8% | 95% promised, 88 to 100% allowed |
| Lines of the cubic crystals in the list | 300 lines, against Bragg's law | Half within 0.000001°, 95% within 0.000001° | 0.00001° and 0.00001° |

## DSC and TGA

Simulated runs of polymers at 10 °C/min, with a sensor that lags behind, and of compounds that lose mass in steps after Arrhenius.

| What | On what | Result | Limit |
| --- | --- | --- | --- |
| Glass transitions and melting | 100 DSC runs with one of each | 200 of 200 found, and none that weren't there | at least 196, and at most 2 wrong |
| Midpoints of the glass transitions | the same, less the lag of the sensor | Half within 0.15 °C, 95% within 0.54 °C | 0.4 °C and 1.5 °C |
| Steps in the heat capacity | the same | Half within 3.2%, 95% within 11% | 8% and 20% |
| Temperatures of the melting peaks | the same, against the run without noise | Half within 0.000001 °C, 95% within 0.17 °C | 0.1 °C and 0.5 °C |
| Heats of melting | the same | Half within 0.34%, 95% within 0.62% | 1% and 2% |
| Mass losses | 100 TGA runs with one to three steps | 199 of 199 found, and none that weren't there | at least 198, and at most 1 wrong |
| How much is lost | the same, in % of the sample | Half within 0.077%, 95% within 0.24% | 0.2% and 0.6% |
| Where it is fastest | the same | Half within 0.39 °C, 95% within 3.3 °C | 1 °C and 6 °C |

## Impedance

Cells put together from resistors, constant phase elements and diffusion, with complex numbers written out here. Diffusion through a layer is a ladder of 600 thin slices, each with its own resistance and capacity.

| What | On what | Result | Limit |
| --- | --- | --- | --- |
| Resistance of the charge transfer | 50 cells with diffusion, noise 0.5% | Half within 0.13%, 95% within 0.54% | 0.4% and 1.5% |
| Capacitance behind the constant phase element, by the equation of Brug | the same | Half within 0.24%, 95% within 1.2% | 0.8% and 3% |
| Diffusion coefficient | the same, with 1 to 10 mM of both forms | Half within 0.5%, 95% within 2.2% | 1% and 4% |
| Rate constant k⁰ | the same | Half within 0.13%, 95% within 0.6% | 0.4% and 1.5% |
| Both resistances of two arcs | 30 cells whose arcs overlap, noise 0.5% | Half within 0.18%, 95% within 0.96% | 0.6% and 3% |
| Resistance and time of diffusion through a layer | 20 cells, half with a wall that lets nothing out | Half within 0.45%, 95% within 2.3% | 1.5% and 6% |
| Ranges of 1.96 standard errors | every value of these 100 cells | The truth is inside in 93.1% | 95% promised, 91 to 99% allowed |
| The circuit that is suggested | the same cells | 87 of 100 right, 13 with fewer elements, none with more | at least 80 right, and at most 3 with more |
| The check for a cell that changed | 40 cells whose resistance grows while they are measured, and the 100 that don't change | 38 of 40 noticed, and none of the 100 blamed | at least 36, and at most 2 blamed |

## Lifetimes

Photons counted one by one, as in time-correlated single photon counting, after a pulse of 0.4 ns. The decay is worked out channel by channel here, without the program's own formulas.

| What | On what | Result | Limit |
| --- | --- | --- | --- |
| How many lifetimes there are | 60 decays with 10,000 counts at the top, half with one lifetime and half with two | Right in 60 of 60 | at least 57 |
| One lifetime | 30 of them | Half within 0.071%, 95% within 0.28% | 0.2% and 0.8% |
| Two lifetimes, each | the other 30 | Half within 0.32%, 95% within 2.2% | 0.8% and 6% |
| The amplitude average | all 60 | Half within 0.1%, 95% within 0.51% | 0.25% and 1.5% |
| One error bar | all 60 | The truth is inside in 63.3% | 68% promised, 55 to 82% allowed |
| Two error bars | all 60 | The truth is inside in 93.3% | 95% promised, 88 to 100% allowed |

## Particles in electron micrographs

Simulated pictures with grain and blur, in which the size of every particle is known.

| What | On what | Result | Limit |
| --- | --- | --- | --- |
| Particles that lie apart | 10 pictures, half with balls and half with flat ones | 1204 of 1204 found, and none that weren't there | at least 1180, and at most 3 wrong |
| The size of each | the same, 24 to 44 pixels across | Half within 1.3%, 95% within 3.1% | 4% and 8% |
| The mean size of a picture | the same | Half within 1%, 95% within 1.6% | 2.5% and 4% |
| Crowded dots with lattice fringes | 4 pictures of roundish dots, 50 to 80 pixels across | 172 of 172 found, and none that weren't there | at least 147, and at most 5 wrong |
| The mean size of a picture | the same | Half within 1.1%, 95% within 2% | 3% and 5% |

## Certified fits of NIST

The [Statistical Reference Datasets](https://www.itl.nist.gov/div898/strd/) of NIST, the American institute of standards, come with answers that were worked out to 11 figures or more. Quantaplot doesn't see the answers. It starts from the poorer of the two guesses that NIST gives.

| What | On what | Result | Limit |
| --- | --- | --- | --- |
| A calibration line | Norris, 36 readings | Values agree to 14 figures or more, and standard errors to 14 | 8 and 3 |
| A line through zero | NoInt1, 11 readings | Values agree to 14 figures or more, and standard errors to 14 | 8 and 3 |
| Mean and standard deviation of repeats | Michelso, 100 readings | Values agree to 15 figures or more, and standard errors to 13 | 12 and 3 |
| One Gaussian band, found without a guess | Eckerle4, 35 readings | Values agree to 9 figures or more, and standard errors to 9 | 4 and 3 |
| Two bands apart, on a falling background | Gauss1, 250 readings | Values agree to 8 figures or more, and standard errors to 6 | 5 and 3 |
| Two bands that touch | Gauss2, 250 readings | Values agree to 7 figures or more, and standard errors to 6 | 5 and 3 |
| Two bands that overlap strongly | Gauss3, 250 readings | Values agree to 7 figures or more, and standard errors to 6 | 5 and 3 |
| Three lifetimes in one decay | Lanczos3, 24 readings | Values agree to 7 figures or more, and standard errors to 6 | 5 and 3 |
| Growth to a limit (first order) | Misra1a, 14 readings | Values agree to 9 figures or more, and standard errors to 8 | 5 and 3 |
| The same, with six readings | BoxBOD, 6 readings | Values agree to 7 figures or more, and standard errors to 7 | 5 and 3 |
| A power of the temperature | DanWood, 6 readings | Values agree to 8 figures or more, and standard errors to 7 | 5 and 3 |

## NMR

Proton signals as a spectrometer records them, with noise and at a random phase. Each is turned into a spectrum and listed without any help.

| What | On what | Result | Limit |
| --- | --- | --- | --- |
| Signals | 40 spectra with four signals each | 160 of 160 found, and none that weren't there | at least 159, and at most 1 wrong |
| Shifts | the same | Half within 0.0012 ppb, 95% within 0.004 ppb | 0.003 ppb and 0.01 ppb |
| Patterns (s, d, t, q or dd) | the same | Right in 160 of 160 | at least 154 |
| Coupling constants | those with the right pattern | Half within 0.00028 Hz, 95% within 0.001 Hz | 0.0008 Hz and 0.0025 Hz |
| Areas | all of them | Half within 0.25%, 95% within 0.7% | 0.8% and 2% |
| Diffusion coefficients | 200 decays over 16 gradients, noise 0.4% | Half within 0.3%, 95% within 0.94% | 0.8% and 2.5% |
| Two error bars of the coefficient | the same | The truth is inside in 94.0% | 95% promised, 88 to 99% allowed |

## Light scattering

Correlograms added up from 200 sizes, with noise. The diffusion of each size is worked out here from the constants of nature.

| What | On what | Result | Limit |
| --- | --- | --- | --- |
| Mean size from the decay, narrow samples | 100 samples of 10 to 1000 nm, polydispersity index below 0.1 | Half within 0.12%, 95% within 0.41% | 0.3% and 1.2% |
| The same, broader samples | 100 samples, polydispersity index 0.1 to 0.25 | Half within 0.51%, 95% within 1.1% | 1.5% and 3% |
| D50 | 100 distributions in 70 classes | Half within 0.017%, 95% within 0.058% | 0.05% and 0.15% |
| D10 | the same | Half within 0.34%, 95% within 0.8% | 1% and 2% |
| Zeta potential from the mobility (Smoluchowski) | 50 mobilities and viscosities | Half within 0.000001%, 95% within 0.000001% | 0.00001% and 0.00001% |

## Series of samples

Made-up series that follow a known law, with noise. A 95% range that is honest holds the true constant in 95 of 100 series.

| What | On what | Result | Limit |
| --- | --- | --- | --- |
| Slope of a calibration line | 100 series of 8 points, noise 0.005 where the largest value is about 0.8 | Half within 0.53%, 95% within 2.7% | 3% and 12% |
| Its 95% range | the same | The truth is inside in 92.0% | 95% promised, 88 to 100% allowed |
| Stern–Volmer constant | 100 series of 7 points, noise 0.005 where the largest value is about 0.8 | Half within 1.6%, 95% within 5.6% | 3% and 12% |
| Its 95% range | the same | The truth is inside in 95.0% | 95% promised, 88 to 100% allowed |
| Rate constant, first order | 100 series of 10 points, noise 0.005 where the largest value is about 0.8 | Half within 1.3%, 95% within 3.9% | 3% and 12% |
| Its 95% range | the same | The truth is inside in 95.0% | 95% promised, 88 to 100% allowed |
| Dissociation constant of a complex | 100 series of 10 points, noise 0.005 where the largest value is about 0.8 | Half within 2.3%, 95% within 6.4% | 3% and 12% |
| Its 95% range | the same | The truth is inside in 90.0% | 95% promised, 88 to 100% allowed |
| pKₐ | 100 series of 11 points, noise 0.005 where the largest value is about 0.8 | Half within 0.0068, 95% within 0.018 | 0.02 and 0.06 |
| Its 95% range | the same | The truth is inside in 99.0% | 95% promised, 88 to 100% allowed |

## Voltammograms

Worked out from Fick's law of diffusion and the equation of Butler and Volmer, and compared with what theory says about them.

| What | On what | Result | Limit |
| --- | --- | --- | --- |
| Redox couples | 24 molecules at four scan rates, noise 0.4% | 96 of 96 found, and none that weren't there | at least 96, and at most 1 wrong |
| Half-wave potentials | the same | Half within 0.4 mV, 95% within 1.3 mV | 1 mV and 4 mV |
| Distance of the peaks, against 58 mV | the same, with fast electrons (57 to 59 mV depending on where the scan turns) | Half within 0.69 mV, 95% within 2 mV | 2 mV and 5 mV |
| Peak currents, against Randles and Ševčík | the same | Half within 0.32%, 95% within 0.72% | 0.8% and 2% |
| Diffusion coefficients from the scan rates | the 24 molecules | Half within 0.68%, 95% within 1.8% | 2% and 5% |
| Half-wave potentials once a resistance is taken out | the same molecules behind 500 to 2000 Ω | Half within 0.33 mV, 95% within 0.43 mV | 1 mV and 1.2 mV |

## Quantum yields and energy transfer

Emission and absorption made for a known yield, and Förster distances added up here from Avogadro's number.

| What | On what | Result | Limit |
| --- | --- | --- | --- |
| Yield against a reference dye | 100 pairs of solutions with absorbances of 0.02 to 0.1, noise 0.2%, in percentage points | Half within 0.024, 95% within 0.15 | 0.06 and 0.4 |
| Yield in a sphere, two scans | 100 samples with counting noise, in percentage points | Half within 0.035, 95% within 0.14 | 0.1 and 0.4 |
| Yield in a sphere, three scans | the same | Half within 0.039, 95% within 0.16 | 0.1 and 0.4 |
| Förster distance | 60 pairs | Half within 0.016%, 95% within 0.02% | 0.04% and 0.05% |
