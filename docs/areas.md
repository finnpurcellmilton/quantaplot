# By what you work on

[Guide](README.md) · [How do I …?](how-do-i.md) · [Open Quantaplot](https://finnpurcellmilton.github.io/quantaplot/)

Quantaplot is for every chemistry lab. This page says where to begin with your kind of samples, and what isn't there yet.

## Tools for your field

The page only offers tools that suit the file you opened, and most of those are for everybody. A few are for some fields only. They stand under **More tools**, below the others, until you say what you work on. Tick it there, or on the page that you see before you open a file.

| Tick | These then stand with the other tools |
| --- | --- |
| Dyes and luminescence | Stokes shift, Quantum yield, Energy transfer |
| Metal complexes | Stokes shift, Quantum yield, g-factor |
| MOFs and zeolites | Band gap |
| Semiconductors and photocatalysts | Band gap |
| Quantum dots | Dot size, Band gap, Stokes shift, Quantum yield, Energy transfer, g-factor |

- You can tick several, or none.
- Some come by themselves when your data ask for them: **Quantum yield** with an emission spectrum, **Stokes shift** once there is an absorption spectrum as well, **Band gap** with a diffuse reflectance spectrum, and **g-factor** with a CD spectrum.
- No number depends on what you tick, and nothing is switched off. It only says which tools you see first.
- Your browser remembers it on this computer. It isn't part of saved work, so a colleague who opens your work sees all that you did, with their own choice of tools.

## Where to begin

| You work on | Pages of the guide |
| --- | --- |
| Organic synthesis | [NMR](nmr.md), from the FID to the list for a paper. [HPLC and GC](chromatography.md). [Infrared](spectra.md). [Structures and schemes](equations.md) |
| Metal complexes | [Absorption and emission](spectra.md), with quantum yields. [Cyclic voltammetry](electrochemistry.md), with half-wave potentials, HOMO and LUMO. [Lifetimes](lifetimes.md). [NMR](nmr.md) |
| MOFs and zeolites | [Gas adsorption](adsorption.md): BET areas by the rules of Rouquerol, micropores, uptake. [Powder diffraction](diffraction.md), against the CIF file of your structure. [TGA](thermal.md) |
| Dyes and luminescence | [Spectra](spectra.md): quantum yields, quenching, energy transfer. [Lifetimes](lifetimes.md) |
| Semiconductors and photocatalysts | [Band gaps](spectra.md) from diffuse reflectance. [Powder diffraction](diffraction.md). [XPS](xps.md). [Impedance](impedance.md) |
| Catalysts and batteries | [Tafel slopes and overpotentials](electrochemistry.md#tafel-slopes). [Battery cycles](electrochemistry.md#batteries). [Impedance](impedance.md). [XPS](xps.md) |
| Polymers | [DSC and TGA](thermal.md): glass transitions, crystallinity, mass losses. [Infrared](spectra.md). [NMR](nmr.md), with diffusion |
| Colloids and nanoparticles | [Light scattering](scattering.md): sizes and zeta potentials. [Electron micrographs and AFM images](microscopy.md). [Spectra](spectra.md) |
| Quantum dots | [Sizes from a spectrum](spectra.md), quantum yields and band gaps. [Lifetimes](lifetimes.md) as a smooth spread. [Five weeks with quantum dots](five-weeks.md), with practice files |
| Analysis | [Calibration lines](spectra.md#measuring), with limits of detection. [HPLC and GC](chromatography.md). [Many files at once](many.md) |

## What isn't there yet

- **MOFs and zeolites.** The list of known crystals has none of them, so open the CIF file of yours. Pore sizes come from the BJH method, which doesn't suit micropores, and not from density functional theory (DFT).
- **Metal complexes.** No magnetic moments by the method of Evans, and no Job plots.
- **Polymers.** No molar masses from size exclusion chromatography (GPC).
- **Mass spectra.** There are no tools for them. Runs of GC–MS and LC–MS open as the total ion chromatogram.

Is something missing that your field needs? [Say so](https://github.com/finnpurcellmilton/quantaplot/issues/new/choose), if you can with a file that you are free to share.
