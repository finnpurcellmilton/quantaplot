# XPS

[Guide](README.md) · [How do I …?](how-do-i.md) · [Open Quantaplot](https://finnpurcellmilton.github.io/quantaplot/)

![A figure of two panels from simulated data: the survey of titanium dioxide with its lines named, and the Ti 2p region of an etched sample, fitted with two states of titanium over a Shirley background, with the residuals below](xps.png)

Open VAMAS files (`.vms`), which every instrument can write, the files of PHI and Thermo Avantage, text exports of SPECS, Scienta and CasaXPS, or a table. Binding energies run from right to left. All regions of all samples come in together, and "Show the region", above the list of traces, puts one region of every sample on the figure.

- **Elements in a survey.** The peaks are compared with the lines of the elements. An element is suggested only if its other strong lines are there too. Tick the ones that you judge to be there, and they are named on the figure.
- **Charge correction.** Under "Prepare the data", set C 1s (adventitious carbon) to 284.8 eV, Au 4f₇/₂ to 84.0 eV, or any line of your own to where it belongs. All regions of the sample move together.
- **Fit peaks.** Choose the background (Shirley, Tougaard or a straight line) and the line shape (GL or SGL: a Gaussian and a Lorentzian, multiplied or added up). The two lines of a doublet, from a p, d or f level, are tied to each other: their areas are 2 : 1, 3 : 2 or 4 : 3, and the spin–orbit splitting comes from a table. You can type another splitting, or have it fitted. Name the states, put them where you want them, or hold them there. Metals can have asymmetric lines.
- **How many states.** Fits with one to five states are listed side by side. The program takes the smallest number after which the fit hardly gets better. The chemistry has the last word.
- **Composition.** Atomic percentages from the narrow regions, or from the survey. The areas are divided by the cross sections, by the transmission of the instrument, if the file holds it, and by the escape depth. If your instrument has sensitivity factors (RSF) of its own, type them in. An element that the survey shows but that has no narrow region is named, because the others come out too high without it.
- **Many samples.** A fit can be [repeated on many files](many.md), and the composition of every sample stands in one table, such as for a depth profile.

## Good to know

- **A good fit proves little.** More states always fit better. In 409 papers with XPS from three good journals, [about 40% of those with fits had major mistakes](https://doi.org/10.1116/6.0000685) in them. Give the background, the shape, what was held and the residuals with every fit. The caption and the methods text do.
- **Where the energies come from.** Carbon from the air isn't always at 284.8 eV, so its use as a reference [is disputed](https://doi.org/10.1016/j.pmatsci.2019.100591). Say what you used. Differences between two lines of the same sample are safer than single energies.
- **Atomic percentages** are usually right to within 10 to 20% of their value. The error bars hold the counting alone. They are larger for a line on a high step, such as Fe 2p, as its area hangs on the few readings at the ends of the range. Compare samples that were measured alike. If the file doesn't hold the transmission of the instrument, elements whose lines lie far apart can be off by a factor of two, and you are told so.
- **One survey among many.** An element that is found in a single survey of a series, such as a depth profile, is named under the table and left out until you add it.
- **Only the top 5 to 10 nm** are seen, and all is taken to be evenly mixed there. Carbon on top weakens the other lines. For quantum dots with a shell, the share of the core comes out too low.
- **Metals with unpaired electrons,** such as Fe³⁺, Co²⁺, Ni²⁺ or Cu²⁺, have several 2p lines and satellites for a single state. One doublet for each state is then wrong. Compare with spectra of pure compounds.
- **Escape depths** are taken to grow with the kinetic energy to the power of 0.75. The formula of [Tanuma, Powell and Penn](https://doi.org/10.1002/sia.1526) gives 0.68 to 0.77 for 13 common solids. You can change it under "Sensitivity factors".
- **CasaXPS** writes its calibration into a VAMAS file as a remark, and leaves the readings as they were. Quantaplot tells you by how much CasaXPS moves the spectrum, and doesn't move it by itself. Its fits can't be read from a VAMAS file. Export them as text to plot them here.
- **Data without a file of its own.** If a table has kinetic energies, they are turned into binding energies for Al Kα. A menu in the list changes the X-rays, for all such files at once the first time.
- **Thermo files** (`.vgd`) were only tried with made-up ones. If you have a real one, please [tell me how it went](https://github.com/finnpurcellmilton/quantaplot/issues/new/choose).
