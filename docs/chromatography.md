# HPLC and GC

[Guide](README.md) · [How do I …?](how-do-i.md) · [Open Quantaplot](https://finnpurcellmilton.github.io/quantaplot/)

![A figure of two panels from simulated data: HPLC runs of five standards and a tea with the names over their peaks, and the calibration line for caffeine with the tea on it](chromatograms.png)

Open runs from an HPLC or a GC, many together if you like. For Agilent instruments, open the folder that holds the `.D` folders.

- **Peaks and areas.** Every peak gets its retention time, area, share of all areas, height, width, plate number, symmetry factor, resolution and signal to noise, as the [pharmacopoeias define them](https://www.pmda.go.jp/files/000242735.pdf). With a dead time you get the retention factor too, and with the length of the column the plate height. The area that the instrument's own program found stands beside yours, if it is in the file. A button copies the table for Excel.
- **You see where each area ends.** A baseline is drawn under every peak. Overlapping peaks are separated by a perpendicular drop, and a small one on the tail of a large one by a tangent skim. You can also choose the drop for all of them, or valley to valley. To set the ends yourself, drag across the peak, in one run or in all of them.
- **Names.** Name a peak once, and it has that name in every run and on the figure. Untick a peak that shouldn't count, such as that of the solvent.
- **From run to run.** One table has the same peak in every run, with the mean and the relative standard deviation. Another has all named peaks.
- **Calibration.** "Series" takes the area of a peak from each run, over that of an internal standard if there is one. You get the line, the detection limit and the amount in each sample. Type `? 5` for a sample that should have 5, and you get the recovery.
- **Only as good as the peak.** An area has a "~" in front of it when the baseline under the peak climbs or falls so much, or a dip lies so close to it, that the area depends on where the line is drawn. Subtract a blank run then, or draw the ends yourself. You are also told when a top is cut off, when two peaks aren't fully separated, when there are too few readings across a peak, and when the instrument's area differs by more than 10%. Peaks that point down, as a refractive index detector gives them, aren't in the table, but a sentence below it says where they are.

## Good to know

- Very small peaks aren't in the table at first. Under it you see how many there are and what share of all areas they have, which matters when you report a purity.
- The dip of the solvent with a refractive index detector is often far deeper than the peaks are high. The peaks beside it are measured from the baseline around both, and not from the tip of the dip.
- Where one area ends is a choice, and programs choose differently. Use one program and one setting for all runs of a calibration, and look at the lines under small peaks.
- A plate number describes the column only if the mobile phase, or the temperature of a GC, stayed the same during the run.
- Runs from a mass spectrometer open as the total ion chromatogram (TIC). Those that only watched chosen ions (SIM or MRM) don't open yet, except as text.
