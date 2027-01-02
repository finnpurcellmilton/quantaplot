# Voltammograms, catalysts, batteries and solar cells

[Guide](README.md) · [How do I …?](how-do-i.md) · [Open Quantaplot](https://finnpurcellmilton.github.io/quantaplot/)

![A figure of two panels from simulated data: cyclic voltammograms of one molecule at four scan rates, with the lines from which the peak currents are measured, and the peak currents against the square root of the scan rate](voltammetry.png)

Open files of BioLogic, Gamry and Autolab (NOVA), text exports of other potentiostats, or paste the columns. A curve that runs back is one entry in the list, and you choose which cycles to plot.

- **Redox peaks.** For each couple you get the half-wave potential, the peak separation, both peak currents and their ratio, which tells how much comes back on the return scan. The current of a peak goes on falling under all that come after it, also when the scan turns and in the next cycles, and their heights are measured from there. If the scan turns too soon to show any level current, [Nicholson's formula](https://doi.org/10.1021/ac60242a030) gives the share that comes back. Drag across the level part of the curve to choose the line yourself.
- **HOMO and LUMO.** From the onset of the first oxidation and the first reduction, once you type in where ferrocene lies. Papers put it at −4.8 or −5.1 eV, so the text always says which value was used.
- **Scan rates.** Peak currents against the square root of the scan rate, or as logarithms. You see whether the molecule diffuses or is adsorbed on the electrode, and get its diffusion coefficient with its error (Randles and Ševčík). Slow electron transfer and the solution resistance move the peaks apart and make the coefficient too small, by a quarter when the peaks are 115 mV apart. It is then given as the least that it can be.
- **Catalysts.** The overpotential at 10 mA cm⁻², or at a current density that you type, and the Tafel slope, for the evolution of hydrogen or oxygen or for another reaction. The exchange current density is given where the line doesn't have to be carried on too far. [More about it](#tafel-slopes).
- **Potentials against another electrode.** Convert between Ag/AgCl (with saturated, 3 M or 1 M KCl), SCE, Hg/HgO, Hg/Hg₂SO₄, SHE and RHE (type the pH), or give them against ferrocene. If yours isn't in the list, or its maker gives another value, type its potential against SHE. Under "Prepare the data" you can also correct for the solution resistance (iR correction), divide by the area of the electrode, subtract a blank, or invert the current. Whether oxidation gives a positive or a negative current is told from the curve, and you can change it there. The methods text says each of these.
- **Batteries.** Capacity, coulombic efficiency and capacity retention, from the recording of a battery cycler. [More about it](#batteries).
- **Solar cells.** Efficiency, open-circuit voltage, short-circuit current and fill factor from a current–voltage curve under light, for both directions of the scan. A curve that no solar cell can have gets no numbers, and you read why.

A recording at a held potential is plotted as current against time. There is no tool to measure it yet. Impedances have [a page of their own](impedance.md).

## Tafel slopes

![Tafel plots of two simulated catalysts that make oxygen from water: the overpotential against the logarithm of the current density, with a dashed line along the straight part of each](tafel.png)

Open a slow sweep of each catalyst, or its steady currents, and choose **Tafel slope** under **Tools**. For overpotentials the page needs the potentials against RHE and the area of the electrode. Type both under "Prepare the data", and the resistance of the solution too.

- **Where the line goes.** A Tafel plot is rarely straight all the way. At low currents the electrode is being charged, and at high ones the resistance, bubbles and diffusion hold the current back. All of these make the slope larger. So the page looks for a decade of current where the slope is lowest and steady, and goes on from there for as long as it stays the same. Drag across the plot to choose the range yourself.
- **Other waves.** A nickel electrode is oxidised just before it makes oxygen. That peak or wave is left out, and the page says so.
- **The ±** is half of what the slope differs by between equal parts of the range. If it is large, the line isn't straight, and the slope means little.
- **How good it is.** In simulated sweeps with a little charging current and 0.3 Ω cm² or less left uncorrected, the slopes came out up to 5% too large, mostly 3%. With 1 Ω cm² left it is about 10%, and with 5 Ω cm² about 20%. After a wave of nickel it can be a little more: in the picture the true slopes are 41 and 62 mV/decade. On platinum hydrogen forms so close to its equilibrium potential that the reaction also runs back, and a slope of 30 mV/decade comes out about 15% too small.
- **Several catalysts.** Those on the figure are drawn together, each with its slope in the legend, and are listed in a table.

Published values differ for three reasons, so give all three in a paper: the resistance that you corrected for, the scan rate, and the currents between which you fitted. The text for Word has the first and the last. Add the scan rate yourself.

## Batteries

![Two simulated cells: on the left the voltage of one of them against its capacity in five cycles, and on the right the discharge capacity and the coulombic efficiency of both against the cycle number](batteries.png)

Open the file of the cycler, as text, CSV or Excel, or the `.mpr` file of a BioLogic instrument. [These were tried](files.md). All of its columns become one recording, and **Battery cycles** under **Tools** finds every charge and discharge in it.

- **For the whole cell, each gram or each cm².** Type the mass of the active material in mg, or the area of the electrode. Some files say the mass, or have the capacity for each gram beside the other one, and the page takes it from there.
- **What a cycle begins with.** A cathode against lithium is charged first, and an anode against lithium is discharged first. The page takes what came first, unless each charge is larger than the discharge before it: then the cell was partly full when the test began, and its cycles begin with the charge. You can choose it yourself. The coulombic efficiency is what comes out, divided by what was put in before.
- **Coulombic efficiency of the later cycles.** In a cycle with another current than the one before, the battery isn't emptied to the same point. In the simulated cells of the page such a cycle has 92%, where the others have 99.5%. So it is left out of the mean, and the page says which one it was. The table has all of them.
- **Capacity retention.** The last cycle is compared with the first one at the same current, as the first few are often slower. You can choose both cycles. Compare two cells after the same number of cycles.
- **On the figure** you see the voltage against the capacity, for the cycles that you type, such as "1, 2, 50", or the capacity and the coulombic efficiency of every cycle. There all cells on the figure are drawn together, and a table lists them.
- **How good it is.** Cyclers count the charge many times a second, and the page uses what they counted. Without a capacity in the file, it adds up the current times the time. In seven of nine real files that came within 0.01% of what the instrument had counted, and within 0.1% in the other two, as these have a reading wherever the current was switched. Where yours has none, the page says how far a capacity can be out. An efficiency of 99.9% means little then.
- **Short pulses** of less than 1% of the capacity, such as those that measure the resistance, are counted with the charge or discharge around them.

In a paper, say what the capacity was divided by (the active material alone, or the whole electrode), the current, the limits of the voltage and the temperature. The text for Word has gaps for what the file doesn't say.

## Good to know

- Peaks of a voltammogram lie further apart when the solution has a resistance. Record ferrocene in the same cell: what its peaks have above 59 mV comes from the resistance, and not from your molecule.
- A half-wave potential is only as good as the reference electrode. A silver wire drifts, so measure ferrocene in the same solution and give potentials against it.
- The potential of an Hg/HgO electrode depends on the hydroxide in it: 0.108 V against SHE in 1 M NaOH and 0.105 V in 1 M KOH, as [measured and calculated](https://doi.org/10.1021/acscatal.2c05655). Many papers use 0.098 or 0.14 V, which moves their overpotentials by as much as 32 mV. Say which value you used.
- If a file doesn't say what the current is in, choose the unit in the list. Without it there are no areas, resistances or efficiencies.
