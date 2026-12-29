# Lifetimes

[Guide](README.md) · [How do I …?](how-do-i.md) · [Open Quantaplot](https://finnpurcellmilton.github.io/quantaplot/)

Quantaplot fits one, two or three exponentials, or a smooth spread of rates (log-normal, gamma or a stretched exponential), to photon counts by maximum likelihood ([Laurence and Chromy, 2010](https://doi.org/10.1038/nmeth0510-338)), with the instrument response (IRF) if you recorded it. All six fits are shown side by side, and the program suggests the fewest lifetimes that describe the data. It also tells you when those lifetimes [may not mean separate emitters](#two-lifetimes-or-a-spread). You get both average lifetimes, told apart, and the radiative and non-radiative rates if you type in a quantum yield. The fit and its residuals go on the figure. A whole series of decays can be fitted at once.

![A simulated decay fitted with two lifetimes, with the residuals underneath and the six models to choose from beside it](lifetime.png)

## Two average lifetimes

A decay with several lifetimes has two averages, and they can differ by a factor of two. The **amplitude average** (ΣBτ/ΣB) goes with quantum yields and rate constants ([Li and others, 2020](https://doi.org/10.3389/fphy.2020.576862)). The **intensity average** (ΣBτ²/ΣBτ) is the mean time at which a photon arrives. Some instrument software, DAS6 included, prints Bτ/ΣBτ under the name "relative amplitude". Averaging with those numbers gives the intensity average. Quantaplot calls B/ΣB the amplitude fraction of a lifetime, and Bτ/ΣBτ its intensity fraction.

Without an instrument response, only the tail can be fitted. The lifetimes come out right, but the amplitude average is too long, by 5 to 19% in the simulations.

## Two lifetimes, or a spread?

Quantum dots in one sample differ a little in size, surface and surroundings, so their rates are usually spread smoothly. A sum of two or three exponentials follows such a decay well, but its lifetimes then describe the curve and not two or three kinds of dot. Quantaplot looks for this in two ways:

- It fits three smooth spreads beside the exponentials: a log-normal spread of rates ([van Driel and others, 2007](https://doi.org/10.1103/PhysRevB.75.035329)), a gamma spread ([Berberan-Santos, Bodunov and Valeur, 2005](https://doi.org/10.1016/j.chemphys.2005.05.026)) and a stretched exponential ([the same authors, 2005](https://doi.org/10.1016/j.chemphys.2005.04.006)). Each needs a lifetime and a width, where two exponentials need two lifetimes and a second amplitude. You are told when one of them fits as well.
- It fits the early and the late part of the decay again. True lifetimes stay the same in any part. If yours change, you see by how much, and whether the average holds better.

Which spread is the right one is harder to say, because the three give similar curves. Averages from any model that fits are safer to compare than its lifetimes, as long as the decay was followed to its end.

## Good to know

- For lifetimes, open the raw counts. Normalised decays can be fitted, but their error bars mean nothing.
- Name the instrument response file with "IRF" or "prompt" and it is recognised. Otherwise, set it to "Instrument response (IRF)" in the list.
