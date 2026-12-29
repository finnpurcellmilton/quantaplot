# Particle sizes and zeta potentials from light scattering

[Guide](README.md) · [How do I …?](how-do-i.md) · [Open Quantaplot](https://finnpurcellmilton.github.io/quantaplot/)

![A figure of two panels from simulated data: size distributions of titanium dioxide particles in water at two pH values, three runs of each, with the mean sizes written at the peaks, and the zeta potential against pH, which crosses zero at pH 6.1](scattering.png)

Open files of a Zetasizer as they are (`.dts` and `.zmes`), its exports, or the workbooks of an Anton Paar Litesizer. You choose from the list of measurements: sizes by intensity, volume or number, correlograms, zeta potentials, or the means of all samples as bars.

- **Particle sizes.** The Z-average and the polydispersity index from the file, and the mean, width and share of every peak. Runs of one sample are put together, with their mean and standard deviation. A warning tells you when the sample is too broad for the method, or when a distribution by number was only calculated.
- **Size from the decay.** The correlogram is what was really measured. Quantaplot fits it (by the method of cumulants), draws the fit over it, and shows how the size follows from the temperature, viscosity and angle. Correct the viscosity and you get the corrected size. It also tells you when 6% or more of the light comes from dust or clumps, and that is about how much larger they make the size.
- **Zeta potential.** The value in the file, or one worked out again from the mobility with Smoluchowski's, Hückel's or Henry's equation. The programs of the instruments use Smoluchowski's, which is for large particles. For those below about 100 nm in little salt, the choice changes the answer by up to a half. A caution gives the factor for your sample.
- **Isoelectric point.** Plot the zeta potential against pH, and get the pH at which it is zero.
- **A logarithmic axis** for sizes and delay times, or a plain one if you prefer.

## Good to know

- Light scattering counts big particles far more than small ones, and sees the ligands and the liquid that move with a particle. Expect larger sizes than from an electron microscope.
- For light scattering, compare Z-averages only between samples with one narrow peak. If the polydispersity index is above about 0.5, take the size as a rough guide.
- A distribution by volume or number is calculated from the one by intensity, with the refractive index that was typed for the particles. Show the one by intensity too.
- A zeta potential belongs to one pH and one concentration of salt. Give both, and the equation that was used.
