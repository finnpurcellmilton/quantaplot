# Many files at once

[Guide](README.md) · [How do I …?](how-do-i.md) · [Open Quantaplot](https://finnpurcellmilton.github.io/quantaplot/)

Measure one sample as usual. Then let Quantaplot do the same with all the others, and look only at the ones that stand out.

![The card for many files, with made-up absorption spectra: peaks and dot sizes of nine samples in one table. One lies far from the others, one was measured over a shorter range, and one file couldn't be read](many.png)

## How it works

1. **Measure one.** Open a file, prepare the data if it needs that, and measure it.
2. **Press "Do the same for many files"** under the answer. A table opens below, with one row for each trace of this kind that you have open.
3. **Press "Add files…"** and choose the others. They are prepared like the first one. They stay off the figure, so two hundred spectra don't cover it.
4. **Look at the ones with a remark.** Click a name to see that sample on the figure, with its working.
5. **Take the table with you.** Copy it into Excel or Word, save it as CSV, draw a bar chart of a column, plot it against the times or amounts in the names, or have it described in the methods text, with the table under the results. In that plot, repeats are one point with their mean and standard deviation, and each kind of samples is a trace of its own.

You can add more measurements to the same table, such as a peak and then a band gap. It is saved with your work, and every step can be undone. The other panels of a figure have tables of their own. If "+ Add a panel" gives these traces a panel, the table goes along with them.

**For one sample alone.** Click its name and change what you like, such as the range of a fit. You can then use this for that sample only, for the whole table, or as more columns. The table and the methods text say which samples have settings of their own.

**In Word and Excel.** Pasted into Word, the copied table looks as it would on paper. Excel gets numbers that it can count with, with all the figures that stand on the page and each error in a column of its own. If your samples have names such as 001 or 12 Dec, copy the table: Excel makes a number or a date of them when it opens a CSV file. From Safari, Word gets the same table as Excel, because Safari takes out what is meant for Word alone.

**Repeats.** Tick "They are repeats" for the mean and standard deviation of each column. Untick a sample under "Counts" to leave it out.

## Which measurements

| Data | Measurements |
| --- | --- |
| Absorption, emission, CD, Raman, infrared | Peaks, Fit bands, Band gap, Dot size |
| Emission with absorption | [Quantum yield](#quantum-yields-of-many-samples) against a reference dye |
| Decays | Lifetime |
| HPLC and GC | Peaks and areas |
| Voltammograms, catalysts, batteries, solar cells, impedance | Redox peaks, Tafel slope, Battery cycles, Solar cell, Fit a circuit, Check the data |
| DSC and TGA | Transitions, Mass losses |
| Light scattering | Particle sizes, Z-average and PdI, Zeta potential |
| Gas adsorption | Surface area (BET), Micropores (t-plot), Pore sizes (BJH), Uptake |
| XPS | Fit peaks |
| Powder diffraction | Peaks and sizes, Fit the pattern |
| Most of these, and tables of numbers | [Fit a formula](formula.md) |

NMR spectra, micrographs, EDX spectra and quantum yields in a sphere are still measured one by one. For how a value changes from sample to sample, use "Series". If some samples don't count, press "Use the … counted samples in Series" under the table, and it leaves out the same ones.

### Quantum yields of many samples

1. Open the emission and the absorption spectra of all samples and of the dye.
2. Measure the quantum yield of one sample, and press "Do the same for many files".

Each emission spectrum is a row, with its absorbance, its area and its yield, all against the same dye. The dye isn't in the table, and neither is a solvent that you subtracted as a blank.

The absorbance is read from the absorption spectrum of the same sample, which is found by its name. "Dots 2 h emission" and "Dots 2 h absorption" belong together, and so do "S3 PL" and "S3 UV-Vis", or two spectra that are both called "S3". If no spectrum fits, or more than one, the table says so and gives no yield. Click the name of the sample, choose the spectrum, and press "Use them only for" that sample.

If you prepare both spectra of the first sample, such as with a blank, "Prepare all like" does the same with the others.

## What it points out

- **What couldn't be measured,** and why: no peak near the place, no edge, too few readings, or a file that can't be read.
- **Values far from the others.** They are coloured in the table. How far is far depends on how many samples you have and how much they scatter. See [below](#how-far-is-far).
- **The doubts of each measurement,** as you would see them above its working. A doubt that most samples share is said once, above the table.
- **Traces that don't fit in:** the same readings under two names, or a shorter range than most of the others.

## Good to know

- **Your settings are the same for all.** So are the number of bands or lifetimes and the circuit that were found for the first sample, because the columns wouldn't match otherwise. What you left to Quantaplot, such as the range for a band gap or a BET area, is chosen for each sample anew. Set it yourself if it has to be the same.
- **Which peak?** For spectra it is the main peak of each sample, unless you chose another one. In the other cases it is the peak near the place where the first sample has it. Near means within 25 nm, 25 cm⁻¹ or 0.1 eV in spectra, 1% of the time (at least 0.05 min) in a chromatogram, 60 mV for redox peaks, 6 °C in DSC, 15 °C in TGA, and 0.5° in 2θ. If there is none, the table says so and takes no other.
- **Preparation is copied,** but not what belongs to one sample alone: its mass, the resistance of its cell, and the correction for the light that it absorbs itself. A blank is copied, so use the blank that fits all.
- **Files that hold many traces,** such as workbooks, projects or runs with several detectors, ask you which ones to take. Quantaplot takes the same from the next files, by their names or places, and asks again only if they aren't there.
- **Runs in folders,** such as Agilent's `.D` folders: use "Open a folder". All traces of this kind that are open are in the table, however they were opened.
- **Dot sizes** use the material in the name of each sample. If a name doesn't say, it is that of the first sample.
- **A remark isn't a verdict.** A value can be far from the others because the sample is special. And a value without a remark can still be wrong, above all if all are wrong in the same way. Look at a few of them.
- **Fits take longer.** Peaks of 200 spectra take a second or so, and fits of several bands more like a quarter of a minute. The page stays usable meanwhile.

### How far is far

For each column, Quantaplot takes the median, and the usual distance from it (the median of the distances, scaled to match a standard deviation). A value is marked when it is many times that distance away. The limit is wide for few samples, because their scatter isn't well known: 19 times for five samples, 7 times for ten, 5 times for thirty. With fewer than five samples nothing is marked.

The limits come from simulations. If nothing is wrong and the values scatter like a bell curve, about one column in a hundred still has a marked value. A value that is off by ten standard deviations is found four times in five among ten samples, but only one time in three among six.

A series that rises evenly, or that doubles from sample to sample, has no such values, because a value also has to be far away on a logarithmic scale. Differences within the last digit, or within the errors of the values, are never marked.
