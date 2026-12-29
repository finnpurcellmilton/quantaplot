# Voltammograms and solar cells

[Guide](README.md) · [How do I …?](how-do-i.md) · [Open Quantaplot](https://finnpurcellmilton.github.io/quantaplot/)

![A figure of two panels from simulated data: cyclic voltammograms of one molecule at four scan rates, with the lines from which the peak currents are measured, and the peak currents against the square root of the scan rate](voltammetry.png)

Open files of BioLogic, Gamry and Autolab (NOVA), text exports of other potentiostats, or paste the columns. A curve that runs back is one entry in the list, and you choose which cycles to plot.

- **Redox peaks.** For each couple you get the half-wave potential, the peak separation, both peak currents and their ratio, which tells how much comes back on the return scan. The current of a peak goes on falling under all that come after it, also when the scan turns and in the next cycles, and their heights are measured from there. If the scan turns too soon to show any level current, [Nicholson's formula](https://doi.org/10.1021/ac60242a030) gives the share that comes back. Drag across the level part of the curve to choose the line yourself.
- **HOMO and LUMO.** From the onset of the first oxidation and the first reduction, once you type in where ferrocene lies. Papers put it at −4.8 or −5.1 eV, so the text always says which value was used.
- **Scan rates.** Peak currents against the square root of the scan rate, or as logarithms. You see whether the molecule diffuses or is adsorbed on the electrode, and get its diffusion coefficient with its error (Randles and Ševčík). Slow electron transfer and the solution resistance move the peaks apart and make the coefficient too small, by a quarter when the peaks are 115 mV apart. It is then given as the least that it can be.
- **Potentials against another electrode.** Convert between Ag/AgCl (with saturated, 3 M or 1 M KCl), SCE, Hg/HgO, Hg/Hg₂SO₄, SHE and RHE (type the pH), or give them against ferrocene. If yours isn't in the list, or its maker gives another value, type its potential against SHE. Under "Prepare the data" you can also correct for the solution resistance (iR correction), divide by the area of the electrode, subtract a blank, or invert the current. Whether oxidation gives a positive or a negative current is told from the curve, and you can change it there. The methods text says each of these.
- **Solar cells.** Efficiency, open-circuit voltage, short-circuit current and fill factor from a current–voltage curve under light, for both directions of the scan. A curve that no solar cell can have gets no numbers, and you read why.

A recording at a held potential is plotted as current against time, and a battery's charging curve as potential against time. There are no tools to measure these yet. Impedances have [a page of their own](impedance.md).

## Good to know

- Peaks of a voltammogram lie further apart when the solution has a resistance. Record ferrocene in the same cell: what its peaks have above 59 mV comes from the resistance, and not from your molecule.
- A half-wave potential is only as good as the reference electrode. A silver wire drifts, so measure ferrocene in the same solution and give potentials against it.
- The potential of an Hg/HgO electrode depends on the hydroxide in it: 0.108 V against SHE in 1 M NaOH and 0.105 V in 1 M KOH, as [measured and calculated](https://doi.org/10.1021/acscatal.2c05655). Many papers use 0.098 or 0.14 V, which moves their overpotentials by as much as 32 mV. Say which value you used.
- If a file doesn't say what the current is in, choose the unit in the list. Without it there are no areas, resistances or efficiencies.
