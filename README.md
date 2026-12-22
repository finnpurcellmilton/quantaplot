# Quantaplot

Plot absorption, emission, CD and decay data straight from the instrument's own files, and save a figure at journal size.

**[Open Quantaplot](https://finnpurcellmilton.github.io/quantaplot/)**. It runs in the browser on Windows, Mac or Linux. There is nothing to install, and your files stay on your computer.

![Quantaplot showing the absorption and emission of a simulated quantum dot](docs/screenshot.png)

## What it does

- **Opens native files.** Drop in files from different instruments together, with no exporting first.
- **Overlays and normalises.** Scale to the highest point, the area, or one wavelength. Traces in different units are normalised for you, because their raw heights can't be compared.
- **Switches between nm, eV and cm⁻¹.** Emission is rescaled when the axis becomes energy, so that band areas and peak positions are right ([Mooney and Kambhampati, 2013](https://doi.org/10.1021/jz401508t)). Absorbance is left alone.
- **Saves at the printed size.** Choose a column width and the text comes out at the point size you set. PNG files carry their resolution, so Word places them at the right size. SVG and CSV are there too.

## Files it opens

| Files | Read by | Checked how |
| --- | --- | --- |
| Varian and Agilent Cary `.dsw`, `.bsw` | OpenReadout | 165 `.dsw` files match the CSV the instrument software exported |
| JASCO CD `.jws` (flat files, such as from a J-810) | Quantaplot | 119 files match the instrument software's text export |
| PerkinElmer `.sp`, including LS 55 fluorescence | OpenReadout | 19 files open; values not compared with an export |
| HORIBA (IBH) decay text files | Quantaplot | Opened on a few real files |
| CSV and text with columns of numbers | Quantaplot | Automated tests |
| JCAMP-DX, Shimadzu, Bruker OPUS, Thermo OMNIC, Renishaw, GRAMS `.spc`, other JASCO `.jws` | OpenReadout | By OpenReadout; not tested here beyond JCAMP-DX |

"Match" means the same number of points, with every value within 1 part in 100,000 of the tallest.

Origin projects (`.opj`, `.opju`), Excel workbooks and Edinburgh Instruments `.fs` files don't open yet. Export them as CSV or text.

If a file doesn't open or looks wrong, please [open an issue](https://github.com/finnpurcellmilton/quantaplot/issues). A sample file helps, as long as you are free to share it publicly.

## A warning about JASCO g-values

In some JASCO files where the software worked out the g-value, it divided CD by the detector (HT) voltage instead of by absorbance. The result is hundreds of times too small. Quantaplot checks for this and tells you.

## Good to know

- PerkinElmer fluorescence files don't say plainly whether a scan is emission or excitation. They open as emission; change it in the list if that's wrong, because only emission is rescaled in energy.
- Some text files don't name their units. The unit is then a guess, and a menu appears beside the trace so you can correct it.
- Write `CuInS_{2}` for a subscript and `cm^{-1}` for a superscript.

## What's next

1. Peak position, width, Stokes shift, Tauc plots and relative quantum yield, with the working shown.
2. Lifetime fitting, and g-factors from CD and absorbance.
3. Chemical structures on the figure.

## For developers

```bash
npm install
npm run dev      # work on it
npm test         # unit tests
npm run build    # make the page in dist/
npm run smoke    # drive the built page in Chrome
```

`src/core` has the science and the drawing, with no browser code. `src/readers` turns files into spectra. `src/ui` is the page.

To compare the readers with exports from your own instrument, put pairs such as `a.jws` and `a.txt` in a folder and run `npm test` with `QUANTAPLOT_PAIRS` set to its path.

## Credits

Quantaplot is made by [Finn Purcell-Milton](https://orcid.org/0000-0002-3591-9477). Most of the code was written with Claude Code, Anthropic's coding agent. Most instrument formats are read by [OpenReadout](https://github.com/openreadout/openreadout), and Spectragryph was the inspiration.

MIT licence. OpenReadout is included under its own [MIT licence](public/vendor/openreadout/README.md).
