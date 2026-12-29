# Gas adsorption

[Guide](README.md) · [How do I …?](how-do-i.md) · [Open Quantaplot](https://finnpurcellmilton.github.io/quantaplot/)

![A figure of two panels from simulated data: isotherms of nitrogen on three solids, with filled symbols for adsorption and hollow ones for desorption, and the pore sizes of two of them, with a peak at 8 nm for the silica with pores](adsorption.png)

Open sample files of Micromeritics (`.smp`) and Quantachrome (`.qps`) as they are, the reports and tables of these and other makers, or the open formats AIF and JSON.

- **Surface area (BET).** Quantaplot chooses the range of the fit by the rules of Rouquerol, and shows for each rule whether it holds. Drag across the plot to choose your own range. It warns you when the BET equation doesn't suit the sample, such as a zeolite, or when there was too little sample in the tube.
- **Micropores (t-plot).** The micropore volume (pores narrower than 2 nm) and the external surface area, with one of four thickness curves. The fit takes the relative pressures that suit the curve, and you can drag across the plot to choose your own range.
- **Pore sizes (BJH).** From the adsorption or the desorption branch, as dV/dlog D, dV/dD or the cumulative volume. The peak near 3.8 nm that isn't from pores gets a warning.
- **Uptake.** How much gas is adsorbed at a pressure, in mmol/g, cm³/g and mg/g, for carbon dioxide, hydrogen and other gases.
- **Both branches of an isotherm** are one curve, with filled symbols for adsorption and hollow ones for desorption. Amounts can be in cm³(STP)/g, mmol/g or mg/g.

## Good to know

- A BET area depends on the range of the fit. Give the range and the value of C with it. For solids with pores narrower than 2 nm, call it an apparent surface area.
- Dry the sample well before gas adsorption, weigh it after that, and have at least some square metres in the tube. Quantaplot can't see from the readings that a sample was wet or its mass wrong.
- BJH gives pores below about 10 nm as 20 to 30% too narrow. The methods from density functional theory (DFT) do better, and Quantaplot doesn't have them.
- The program of a Micromeritics instrument lets you correct the free space of the tube after a run. A `.smp` file has what was saved last, so check its result against the report once.
