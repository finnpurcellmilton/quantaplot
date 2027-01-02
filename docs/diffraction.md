# X-ray powder diffraction

[Guide](README.md) · [How do I …?](how-do-i.md) · [Open Quantaplot](https://finnpurcellmilton.github.io/quantaplot/)

- **Plots diffraction patterns with the lines of known crystals.** The angle or q runs along the bottom, and each crystal has a row of lines under the pattern, in a colour of its own. Patterns made with different X-rays, such as copper and molybdenum, are moved to the same angles.

![Two simulated patterns of titania, as it was made and after heating. On the left, the lines of anatase and rutile under them and the planes named on the peaks. On the right, a fit of the second one that gives the share, cell and size of each crystal](diffraction.png)

- **Peaks and sizes.** Peaks are found and fitted together on a smooth background, so that wide ones that overlap are told apart. You get the angle, the spacing d, the width and the crystallite size from Scherrer's equation. Kα₂ lines and the instrumental broadening are allowed for.
- **Identify phases.** The whole pattern is compared with those of 65 crystals, mostly semiconductors, metals and oxides, or with any other whose CIF file you open. Tick the ones that your sample can be, and their lines go under the plot and their planes on the peaks. What the first one leaves over is compared as well, which finds mixtures.
- **Fit the pattern.** A fit of the whole pattern gives the cell, the crystallite size and, for a mixture, how much there is of each crystal, all with error bars ([Rietveld, 1969](https://doi.org/10.1107/S0021889869006558)). Sample displacement (a sample that lies too high or too low) and microstrain can be allowed for. So can preferred orientation, as long as you tick only one crystal: every line then has an intensity of its own ([Pawley, 1981](https://doi.org/10.1107/S0021889881009618)). If the pattern shows that the sample wasn't at the right height, the page says how much that changes the cell. The atoms stay where the crystal structure has them, so this isn't a full structure refinement.
- **The calculated pattern.** From any of these crystals or a CIF file, at the size you type in.

## Good to know

- Many crystals have nearly the same diffraction pattern, above all when they are small. Zinc blende CdSe, InAs and ZnTe can't be told apart by it. What went into the sample has to decide.
- A crystallite size from diffraction isn't a particle size. A particle can hold several crystals, large ones count for more, and microstrain and faults widen peaks as well. A shape factor K of 0.9 is the usual choice in Scherrer's equation; for the diameter of spheres it is 1.07, which makes the size 19% larger. Say in your paper which one you used.
- In small wurtzite dots, such as CdSe, CdS, ZnS and ZnO, the lines (100), (002) and (101) run together into one hump. Scherrer's equation takes it for one line and makes the crystals up to three times too small. Quantaplot looks for such lines, gives the size as "over", names them, and starts with a peak that is one line if there is one. The fit of the whole pattern knows where all lines lie and gives the right size.
- The ± of a share holds only the noise. A background that the curve doesn't quite follow, such as the hump of a glass holder near 20°, can move a share by 1 or 2% more. Let the fit begin elsewhere and see how much it changes. The pattern above was made with 70% rutile. The fit gives 70.5 ± 0.4% from 21.2° on, and 71.7 ± 0.3% from 18°.
- A size is given as "at least" when the peak is hardly wider than what the diffractometer does by itself.
- Diffractometers widen peaks themselves, by about 0.1° (instrumental broadening). For crystallites over 15 nm this matters, so measure a standard such as LaB₆ or silicon and type in its width.
- Dots under about 5 nm have few planes, and their cells come out about 0.1% wrong whatever the error bar says. Dots that mix zinc blende and wurtzite layers fit neither crystal well, and Quantaplot doesn't model such faults.
- Copper with both Kα lines is assumed where a file doesn't name its X-rays. A menu in the list lets you correct that, also to Kα₁ alone for an instrument with a monochromator that takes Kα₂ out.
- Patterns that reach further than copper can, to q above 8.2 Å⁻¹, are compared with the crystals and fitted up to there.
- Open patterns as recorded where you can. Smoothing with a running mean or after Savitzky and Golay is noticed and allowed for, whether it was done here or in another program. Smoothing with a Gaussian or a Fourier filter isn't, and then ripples of the noise can come out as peaks.
