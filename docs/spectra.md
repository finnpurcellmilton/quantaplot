# Absorption, emission, CD, Raman and infrared

[Guide](README.md) · [How do I …?](how-do-i.md) · [Open Quantaplot](https://finnpurcellmilton.github.io/quantaplot/)

Is this your first time? [Your first day](first-day.md) goes through a figure and a quantum yield step by step, with practice files.

Every answer comes with its working, written out line by line with your numbers, so you can check it with a calculator or copy it into a lab book.

## Preparing spectra

- **Plots infrared the usual way.** Wavenumbers run from high to low, in absorbance or in % transmittance, whichever way each file was saved. The baseline can be subtracted, and the traces stacked, so that a series of samples can be compared.
- **Subtracts a curved baseline.** For fluorescence under a Raman spectrum, a smooth curve that passes under the bands. Bands are told from the background by clipping ([Ryan and others, 1988](https://doi.org/10.1016/0168-583X(88)90063-8); [Morháč and others, 1997](https://doi.org/10.1016/S0168-9002(97)01023-1)), and the curve is drawn through the rest ([Eilers, 2003](https://doi.org/10.1021/ac034173t)). The edge of the filter against the laser line is left out. For particles that scatter light, a power of the wavelength fitted where nothing is absorbed, and never more than the spectrum holds. You can plot the curve over the readings to see whether it runs where it should. Spikes from cosmic rays can be removed too.
- **Corrects emission.** For the detector, with the correction factors or the response curve of your instrument. For light that the sample absorbs itself (the inner filter effect), with its absorption spectrum and the paths of both cells ([Kothawala and others, 2013](https://doi.org/10.4319/lom.2013.11.616)). Both are under "Prepare the data". Choose the emission next to "Trace" first, because the two menus offer only the other spectra that are open.

![Two plots from made-up data: a Raman spectrum on a curved background with the fitted baseline under its bands, and three scans in an integrating sphere, where the line of excitation gets lower and emission appears](corrections.png)

## Measuring

A few of these tools are for some fields only. They stand under **More tools** until you [say what you work on](areas.md).

- **Peaks.** Position, height and full width at half maximum, in nm and in eV. Shoulders are found too, and marked as less certain. Tick a band to write its position on the figure.
- **Overlapping bands.** Gaussian, Lorentzian or pseudo-Voigt bands, up to eight, fitted to absorption, emission, CD (with bands of either sign), Raman or infrared spectra. Emission is rescaled for energy first, and a flat baseline is meant as recorded, against wavelength. Fits with fewer and more bands are shown side by side, each with its R² and a word on whether its residuals look like noise. You get positions and widths with error bars and the area of each band, and the bands, their sum and the residuals go on the figure. Several samples can be fitted the same way at once.
- **Infrared bands.** Position, width, height and strength (s, m or w), measured in absorbance even when the plot shows transmittance. You get the list as papers print it, such as 2922 (s), 1708 (s), 1464 (w) cm⁻¹, with a button that copies it for Word, and the positions are written on the figure without overlapping. Bands that are cut off because the sample was too thick are marked, and so are those that may come from water vapour or CO₂ in the air, or from the diamond of an ATR accessory. Water vapour also has narrow lines from 1300 to 2000 cm⁻¹, among the bands of C=O and COO⁻. They are told by their places and sizes, once lines above 3770 cm⁻¹ show that there is vapour. Where such lines lie on bands of your sample, the page says how far they may have moved them.
- **Stokes shift.** The gap between an absorption band and an emission band, calculated in energy.

![A simulated CD spectrum fitted with four overlapping bands, with the residuals underneath and the fits with one to five bands listed beside it](bands.png)

![Simulated infrared spectra of a fatty acid, free and bound to particles, with the bands named on the figure and listed in a table beside it](infrared.png)

- **Band gap.** A Tauc plot for direct or indirect transitions, from absorbance, transmittance or reflectance (Kubelka–Munk). Drag across the straight part to fit it. The line can go to zero or to the baseline below the edge ([Makuła, Pacia and Macyk, 2018](https://doi.org/10.1021/acs.jpclett.8b02892)). You also see what the next stretch up would give, because along a straight edge the answer stays the same. A trace without a straight edge, as many quantum dots have, gets no band gap. Its absorbance gets an onset instead: where it reaches 5% of what it is at 350 nm. That compares samples and is no band gap.
- **Size and concentration of quantum dots.** From the first band in the absorption spectrum, with published sizing curves for CdSe, CdS, CdTe, ZnSe, ZnO, PbS, PbSe, InP, CuInS₂ and CsPbBr₃. You choose the curve and see what the others would give, because curves made from microscope images and from X-ray scattering [can differ by a quarter or more](https://doi.org/10.1021/acs.jpcc.2c04734). Concentrations are given where the same paper has absorption coefficients. A growth series is listed in one table.

![Four simulated absorption spectra of growing CdSe quantum dots, with the size and concentration of one of them beside the plot](dots.png)

- **Series of samples.** One number from each spectrum (a value, an area, a ratio or the place of a band), or the points of a table, against concentration, time, pH or temperature. The amounts are read from the names where they are there, and their unit from the names or from the title of the table: mol/L, mol dm-3 and M are the same to it. Where neither gives a unit that it knows, it asks you for one and doesn't guess. Choose another unit, and the numbers are turned into it. Where the names tell of several kinds of samples, such as “bare 2 h” and “coated 2 h”, each kind is drawn by itself, and you choose the one to fit under “Which samples”. What isn't in the fit is named in the working and in the text, and you are told if the band moves away from the place where it is read. Repeats are drawn as their mean with the standard deviation, and “Keep the means as a trace” makes them points with error bars for other figures. Error bars from a table are drawn too, but don't count in the fit. It fits a calibration line, with the absorption coefficient, the detection limit and the amount in an unknown sample (in a table, type its value, or several as “River: 0.42 0.44, Tap: 0.57”); Stern–Volmer quenching; zero, first and second order rates; one-to-one binding; a pKa; or an activation energy. You can also [type a formula of your own](formula.md). Each constant has an error bar and a 95% range, and you are told when a fuller formula isn't supported by the points.
- **Energy transfer.** The spectral overlap and the Förster distance from a donor's emission and an acceptor's absorption, and the distance between the two if you type in an efficiency or two lifetimes.

![A figure of four panels from simulated data: the overlap of a donor and an acceptor, a calibration line, a Stern–Volmer plot, and a reaction that follows first order](series.png)

- **Relative quantum yield.** From one solution or a series of dilutions, against one of five reference dyes or your own, and for [many samples at once](many.md#quantum-yields-of-many-samples). "Open files of a reference" reads the spectra of the dye for this measurement and leaves them off the figure. In a series, the page points out a cuvette that doesn't fit the others, a bend, and a line that misses zero. The equation and the reference values are from the [IUPAC technical report by Brouwer (2011)](https://doi.org/10.1351/PAC-REP-10-09-31).
- **Absolute quantum yield.** From an integrating sphere, with two scans, or three as [de Mello and others (1997)](https://doi.org/10.1002/adma.19970090308) do it. The excitation can be in scans of its own, recorded with a filter. Self-absorption, where the sample absorbs its own emission again, can be corrected for ([Ahn and others, 2007](https://doi.org/10.1063/1.2768926)).
- **g-factors.** From a CD trace in mdeg and an absorbance trace, at every wavelength. Solvent scans and a baseline offset can be subtracted first. Readings where the absorbance is too low, or the detector voltage is 700 V or more, are left out ([JASCO's advice](https://jascoinc.com/learning-center/best-practices/circular-dichroism-tips-tricks/)).

It also points out common problems: absorbance above 0.1 for a quantum yield or above 2 in a series, scattered light or an offset of the baseline counted as absorbance, emission cut off at the end of the scan, scattered excitation light, a top that is flat because the detector was saturated, a CD band where the detector got too little light (700 V or more) or that went over the end of the scale, too few readings across a band, a Tauc plot without a straight edge, with light scattered below the edge or used on quantum dots with a band, more lifetimes than the data support, lifetimes that change with the range you fit, an instrument response from another measurement, a dot too large or too small for its sizing curve, or a calibration used beyond its last point.

## A warning about g-factors in JASCO files

In some JASCO files where the software calculated the g-factor (g-value), it divided CD by the detector voltage (HT) instead of by absorbance. The result is hundreds of times too small. Quantaplot checks for this and tells you. The tool "g-factor" calculates it again from the absorbance.

## Good to know

### Bands

- The peak list and the Tauc range are suggestions. Look at the plot and choose for yourself.
- Where the solvent, the cuvette or a sample that is too strong takes all the light, the absorbance turns and falls. That top isn't listed as a peak, and the page says where it is. A real band less than about 10 nm from there can't be told from it. Another solvent, a quartz cuvette or a weaker sample shows it.
- In the near infrared, only the patch in which the solvent takes all the light is left out, and the bands on both sides of it are still found. The trace can also jump where the instrument changes its lamp or its detector, often near 350 and 860 nm. That isn't a band. The page names the place and closes the jump before it reads positions, widths and band gaps, but heights on its two sides don't fit together.
- When one trace is measured and others are on the figure, what is doubtful about the others is listed under the answer.
- More bands always fit better, so a good fit doesn't prove that the bands are real. Take the fewest that leave no waves in the residuals and that you can explain. The error bars don't cover the choice of shape, baseline or number of bands.
- With many broad bands, very different fits can be almost equally good, and Quantaplot may not find the very best one. Type the positions you expect to start from those.
- Bands are fitted against energy, except in infrared and Raman spectra, where they are fitted against wavenumber.

### Preparing

- Smoothing makes narrow bands lower and wider. Fit and measure the readings as recorded where you can, and smooth only for the eye.
- A smooth baseline doesn't know what is a band and what isn't. Give it the width of the widest band, and look at the curve with "Plot what was subtracted". Too small a width eats into broad bands. In absorption spectra of quantum dots it would remove real absorption, so subtract scattered light instead.
- Very narrow bands, only two or three readings wide, can be taken for spikes. The page says where each spike was, so look there.
- Scattered light is fitted at long wavelengths and is a guess at short ones. If something still absorbs in the range you give, too much is subtracted. An instrument whose zero is off looks the same as particles that scatter all colours alike.
- The correction for the inner filter effect is for a cell lit from the side, with emission seen from its middle. For a narrow cell, such as one of 10 × 4 mm, type the width that the beam goes through. It holds up to an absorbance of about 1.5 for both wavelengths together, and a dilute sample is always better.

### Infrared

- Infrared text files often have no titles. The range and the values then decide whether they are in absorbance or % transmittance; correct it in the list if that's wrong.
- An infrared band is listed if its top stands out from the dips beside it by 2% of the strongest band. On the flank of a stronger band even a clear one can stand out by less. The page says which are left out, and you can set the limit lower. A shoulder without a dip of its own isn't found.
- Infrared strengths compare each band with the strongest one in the same spectrum, above two thirds (s) and below one third (w). Papers differ on where these limits are.
- ATR makes bands at low wavenumber stronger than they are in transmission. Quantaplot doesn't correct for this.

### Quantum yields and emission

- Some PerkinElmer fluorescence files don't say whether a scan is emission or excitation. They open as emission; change it in the list if that's wrong, because only emission is rescaled in energy.
- A quantum yield needs both emission spectra measured with the same excitation wavelength, slits and detector settings, corrected for the detector's response, and in numbers of photons, not in units of power. Where the files hold these settings, Quantaplot compares them and tells you what was different. Text exports of Shimadzu say whether the program corrected the readings ("CorrectionData") or not ("RawData"). Most other files don't, so you have to know it. If yours weren't corrected, do it under "Prepare the data".
- Emission in a sphere is corrected for the detector only if you or your instrument did so. The line of excitation must not be cut off at its top, and the page warns you if it is.
- A saturated detector is found by its flat top. An instrument that corrects a spectrum while it records it bends that top, so nothing in the readings gives it away. For a bright sample, look at the signal before the correction too.

### Quantum dots, quenching and energy transfer

- Dots whose first band lies beyond the end of a sizing curve get no size from it. Their second band can lie within it, and would give a size that is far too small.
- Sizing curves hold for bare dots of one material. A shell, an alloy, charge or strong coupling between dots moves the band. A paper should say which curve was used: for CdSe that absorbs at 550 nm, they give 3.0 to 3.9 nm.
- Concentrations depend on the curve more than sizes do. For CdSe that absorbs at 550 nm, the coefficient of Yu and co-workers gives 1.7 times as many dots as that of Jasieniak and co-workers, and at 520 nm 2.3 times. Other measurements agree better with the second ([Knauf, Lennox and Dempsey, 2016](https://doi.org/10.1021/acs.chemmater.6b01827)), so it comes first, and the page shows what the other gives. Above 590 nm they agree.
- The absorption coefficients are for bands of one width. A broader band is lower for the same number of dots, so the page says when yours differs, and can allow for it.
- The curves and coefficients were read in the papers, except those of Jasieniak and co-workers. Three later works quote their size curve alike, and the supporting information of their paper confirms the coefficient to within 4%.
- For quenching, correct for the light that the quencher absorbs itself. A straight Stern–Volmer plot doesn't tell whether quenching happens on contact or in a complex; lifetimes do.
- The Förster distance takes 2/3 for the orientation factor, which holds for dyes that turn freely. In dots the donor isn't a point, so distances near the dot's own radius are only a guide.
