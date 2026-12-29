# DSC and TGA

[Guide](README.md) · [How do I …?](how-do-i.md) · [Open Quantaplot](https://finnpurcellmilton.github.io/quantaplot/)

![A figure of two panels from simulated data: DSC curves of PET, heated, cooled and heated again, with the glass transitions and the temperatures of the peaks written on them, and the TGA curve of calcium oxalate monohydrate with the three steps in which it loses mass](thermal.png)

Open files of NETZSCH and TA Instruments as they are, or text exports of PerkinElmer (Pyris), Mettler Toledo (STARe), NETZSCH and TA. A run is split into heating and cooling, and each part becomes a curve.

- **Transitions (DSC).** Glass transitions, melting and crystallisation are found for you. A peak gets its temperature, onset, end and enthalpy. A glass transition gets its midpoint, onset, end and the step in the heat capacity. The lines that the numbers are measured from are drawn on the figure. Drag across a peak or a step to mark it yourself.
- **Crystallinity.** For PE, PP, PET, PBT and PLA, or for another polymer if you type the heat of melting of a perfect crystal. What crystallised while the sample was heated is subtracted. Untick a peak that isn't melting, such as that of water in a first heating.
- **Mass losses (TGA).** Every step gets its loss in % and mg, its onset and end, and the temperature at which it is fastest (the DTG peak). You also get the residue at the end, and where 5, 10 and 50% are lost. If something leaves early, such as water or a solvent, a second row counts these from the dry sample. One button adds the derivative (DTG).
- **What was lost.** Type the formula of the compound, such as `CaC2O4·H2O`. Each loss is then given in g/mol, with the small molecules that weigh as much, such as H₂O or CO₂.
- **Exothermic up or down.** Programs draw exothermic heat flow upwards or downwards. Quantaplot reads from the file which it is, says so on the axis, and lets you choose the other way. If the file doesn't say, you are told that it is a guess.
- **Prepare the data.** Type the mass of the sample if the file lacks it, subtract an empty pan, or take 100% at another temperature, such as after the water is gone.

## Good to know

- PerkinElmer's own DSC and TGA files (`.ds8d`, `.tg8d` and the like) don't open. In Pyris, export the run as text, and open that.
- A peak or a loss that is still going on when the run ends is listed with a warning, because a part of it is missing. Let the next run go on until the curve is level.
- Holds and uneven ramps aren't plotted against the temperature. You are told what they are, and the whole run against time is in the list, hidden at first.
- A first heating shows what was done to a sample before, and a second one shows the material. Compare samples by the same one.
- Where a DSC peak begins and ends is a choice, above all for broad melting. Look at the line under it, and use the same limits for all samples.
- The heat of melting of a perfect crystal comes from the literature, which has several values for most polymers. Compare crystallinities only where the same one was used.
- Steps and peaks move to higher temperatures when you heat faster. Give the rate with every temperature. The methods text does.
- A balance tells how much left, and not what. Check the molecules that Quantaplot suggests with infrared or mass spectra of the gas.
