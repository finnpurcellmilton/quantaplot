# A formula of your own

[Guide](README.md) · [How do I …?](how-do-i.md) · [Open Quantaplot](https://finnpurcellmilton.github.io/quantaplot/)

Type a formula, such as `y = a*exp(-x/t) + c`, and it is fitted to a trace or to a series of samples. The names in it become the values to find.

![The card for a formula, with made-up emission intensities between 80 and 400 K. Above are the points, the fitted curve and the residuals, and below are the formula, its values with their units, and the results with errors and 95% ranges](formula.png)

- **One trace.** Press "Fit a formula" under "Measure". It works for spectra, decays, infrared, Raman, voltammograms, current–voltage curves, DSC and TGA, correlograms, gas adsorption, and any table of numbers. Drag across the plot to fit only a part.
- **A series.** Under "Series", choose "A formula of your own" as what the points follow. The points can be a value read from each spectrum, or typed.
- **Known formulas to start from.** There are 21 in a menu: decays, growth, Michaelis–Menten, Hill, dose–response, Langmuir, Freundlich, Arrhenius, Varshni, Gaussian and Lorentzian bands, steps and others. Change them as you like.
- **No start values are needed.** Quantaplot tries hundreds of sets, follows the best ones, and says how many of these end at the same values. If you do type a start value, the search begins there. You are told if another place gives a better fit.
- **Hold a value** that you know, and the others are fitted around it.
- **Units** follow from the formula and the axes: in `a*exp(-x/t)`, t has the unit of x. Where they can't be found that way, type them.
- **The answer** has a standard error and a 95% range for each value, the residuals, and the working, with one point calculated in numbers so that you can check it with a calculator. The formula goes into the caption, the results and the methods text.
- **Many samples.** "Fit all plotted traces this way" puts them into one table, and the same fit can be [repeated on many files](many.md).

## How to write it

| | |
| --- | --- |
| Multiply | `a*x`. The `*` can't be left out, since `ax` could be a name |
| Powers | `x^2` or `x**2`. `-x^2` is −(x²), and `2^3^2` is 2^(3²) |
| Functions | `exp` `ln` `log` (base 10) `log2` `sqrt` `abs` `sin` `cos` `tan` `asin` `acos` `atan` `sinh` `cosh` `tanh` `erf` `erfc` `min` `max`, with brackets: `exp(-x/t)` |
| Angles | in radians |
| Numbers | `1.5e-3`, `pi` and `e`, with a point and not a comma |
| Names | letters, or letters and digits: `k`, `t1`, `Vmax`, `tau`. They are written as in a paper: τ, V<sub>max</sub> |
| The axis | `x`, or the usual letter for it, such as `t` for a time or `T` for a temperature. If there is a doubt, you are asked |
| Two parts | `a + b*x + c*max(0, x - x0)` is a line that bends at x0 |

## Good to know

- **A good fit doesn't prove a formula.** With enough values, a formula fits almost anything. Look at the residuals: if they run in waves, something is missing.
- **Values that can't be told apart.** In `a*b*x` only the product of a and b matters. Quantaplot finds such pairs and says which value to hold. If two are only hard to tell apart, their error bars are large and their correlation stands in the working.
- **Another answer that fits as well** is named, if one is found. A few evenly spaced points can't tell a slow oscillation from a fast one, for example.
- **The uncertainty of a reading** is taken to be the same for all. For counts, choose the root of the number, which is what decays start with. If the scatter grows with the value, choose the same in percent.
- **Neighbouring readings** of a spectrum often miss the curve in the same direction. The error bars are made longer for that.
- **Decays** are fitted from behind the pulse, and the time is counted from there. The width of the pulse isn't taken into account, so use [the fit for lifetimes](lifetimes.md) for anything as short as the instrument response.
- **Infrared spectra** are fitted as absorbance, because bands don't add up in transmittance.
- **A gas constant** needs temperatures in K. For an axis in °C, write `(x + 273.15)` in place of `x`.
- **There are limits:** 12 values, one variable, and no integrals or sums. It can miss the best fit where a formula has a pole between the readings, or oscillates faster than they were taken. Then type a start value.
- **What you type isn't run as a program.** It is read as arithmetic and nothing else.

How it was checked: all 26 certified nonlinear fits of NIST that have one variable [come out right without start values](../validation/RESULTS.md#typed-formulas-on-the-certified-fits-of-nist), and in simulated data the 95% ranges [hold the true value as often as they should](../validation/RESULTS.md#typed-formulas-on-simulated-data).
