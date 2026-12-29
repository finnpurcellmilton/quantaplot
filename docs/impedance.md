# Impedance

[Guide](README.md) · [How do I …?](how-do-i.md) · [Open Quantaplot](https://finnpurcellmilton.github.io/quantaplot/)

![A figure of two panels from simulated data: Nyquist plots of a bare electrode and of one with a film, with fits and with the frequency beside some of the points, and Bode plots of the same two](impedance.png)

Open files of BioLogic, Gamry, ZPlot, CH Instruments and VersaStudio, text exports of other potentiostats, or paste the columns: the frequency with Z′ and Z″, or with |Z| and the phase. A file with several spectra gives you all of them.

- **Nyquist and Bode plots.** One ohm is as long on both axes of a Nyquist plot, so a half-circle looks like one. Tick "Write frequencies at some points" to show where on the curve each power of ten lies. Bode plots have |Z| on the left and the phase on the right.
- **Check the data.** The relations of Kramers and Kronig hold for any cell that answers in proportion and doesn't change while it is measured. Quantaplot tests this for every reading, by the method of [Boukamp](https://doi.org/10.1149/1.2044210) and [Schönleber](https://doi.org/10.1016/j.electacta.2014.01.034), and finds the range that passes.
- **Fit a circuit.** Eleven usual circuits are tried, and the simplest one that comes down to the noise is suggested. Choose another in the list, with one or two arcs, a coating with pores, diffusion, or the inductance of the cables. Every value comes with its error, and the circuit is drawn.
- **Leave readings out.** Click a point, type the frequencies, or drag across a Bode plot. What is left out turns pale.
- **What follows from the fit.** The capacitance behind a constant phase element, by the equations of [Brug](https://doi.org/10.1016/S0022-0728(84)80324-1) and of Hsu and Mansfeld. The diffusion coefficient and the rate constant k⁰ too, once you type the concentration and the area of the electrode.
- **Many spectra** are fitted with the same circuit, in one table that you can copy or turn into a bar chart.
- **Ω cm².** Type the area of the electrode under "Prepare the data".

## The circuits

| Written as | What it stands for |
| --- | --- |
| R₀–(Q₁∥R₁) | The solution (R₀), then one step such as the transfer of electrons (R₁), beside the capacitance of the surface (Q₁). This is one arc, the simple form of Randles' circuit |
| R₀–(Q₁∥(R₁–W)) | The same with diffusion into a deep liquid (semi-infinite, a Warburg element), which is Randles' circuit in full |
| Wₛ and Wₒ in the place of W | Diffusion in a layer (finite), which lets it out at the far side (transmissive, Wₛ) or doesn't (reflective, Wₒ) |
| R₀–(Q₁∥R₁)–(Q₂∥R₂) | Two arcs in series: two steps, one after the other |
| R₀–(Q₁∥(R₁–(Q₂∥R₂))) | A second step inside the first, as at the bottom of the pores in a coating |

A dash means "one after the other", and ∥ means "beside each other". Q is a constant phase element (CPE), which takes the place of a capacitor because real surfaces are uneven. Its n is 1 for a true capacitor.

## Good to know

- **Two different circuits can fit equally well.** With true capacitors, two arcs in a row and an arc inside another give the very same curve, and with constant phase elements nearly so. Quantaplot tells you when other circuits do as well. Only what you know about the cell can decide.
- Check the data before you fit them. If the low frequencies fail, the cell probably changed during the slow readings. Wait until the potential is steady, or fit only the part that passes.
- A cell with a drift that is even and slow can pass the check. Record the spectrum twice: if the second differs from the first, the cell changed.
- An error tells you how well the readings fix a value within this circuit. It doesn't tell you that the circuit is right.
- An arc that isn't complete at the lowest frequency gives a resistance that is little more than a guess. You are warned, and the remedy is to measure at lower frequencies.
- The capacitance behind a constant phase element depends on which equation is used. For n below about 0.8 the two can differ by a factor of two or more, so say which one you took.
- D from the diffusion holds for two forms with the same concentration and the same D, such as 5 mM each of ferrocyanide and ferricyanide.
