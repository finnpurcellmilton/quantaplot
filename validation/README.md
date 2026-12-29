# Validation

Quantaplot measures data with a known answer here, and the errors are written down. You can run it yourself, with [Node](https://nodejs.org) 24 or later:

```bash
npm install
npm run validate               # everything, in about a minute
npm run validate -- nist nmr   # only these
```

[The results](RESULTS.md) are those of the last version. The same checks run on GitHub before a new version goes online. If one error gets larger than its limit, the version doesn't.

## What is in it

- **Certified data.** `nist/` holds 29 of the [Statistical Reference Datasets](https://www.itl.nist.gov/div898/strd/) of NIST, as they were downloaded. Each file has the certified answer at its top, which is only used for the comparison. The MIT licence of Quantaplot doesn't cover these files: they are NIST Standard Reference Database 140, copyright by the U.S. Secretary of Commerce on behalf of the United States of America, all rights reserved.
- **Simulated data.** `cases/` has a file for each technique. It makes spectra, decays, runs or pictures from random numbers that are the same every time, adds noise, and hands them to the same functions that the page uses. The simulations follow the physics, such as Fick's law, Bragg's law or the BET equation, and are written apart from the code that measures. Only the thickness of adsorbed layers and Kelvin's constant are taken from there, so these two aren't checked.

"Half within 0.1 nm, 95% within 0.4 nm" means that half of the errors are smaller than 0.1 nm and 19 of 20 are smaller than 0.4 nm. "The truth is inside in 95%" says how often an error bar or a range holds the true value.

## What it doesn't show

Simulated data are kinder than real ones. The noise is random, the bands have the shapes that are fitted, and nothing drifts that wasn't meant to. How Quantaplot does on real files, against instrument software and other programs, is in [these tables](../docs/checks.md).

If you have data with a certified or a trusted answer that you may share, please [open an issue](https://github.com/finnpurcellmilton/quantaplot/issues/new/choose).
