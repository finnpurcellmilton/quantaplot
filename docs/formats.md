# How each format was tried

[Guide](README.md) · [How do I …?](how-do-i.md) · [Open Quantaplot](https://finnpurcellmilton.github.io/quantaplot/)

This is the evidence behind the table of [files that Quantaplot opens](files.md): how many real files of each format were tried, and what they were compared with.

If you have a real file of a kind that was only tried with made-up ones, please compare it once with the instrument's own program, and [tell me how it went](https://github.com/finnpurcellmilton/quantaplot/issues/new/choose).

"Match" means the same number of points, with every value within 1 part in 100,000 of the tallest. "Read by" names the program that reads the file: Quantaplot itself, or [OpenReadout](https://github.com/openreadout/openreadout), which is built into it.

| Files | Read by | Checked how |
| --- | --- | --- |
| Varian and Agilent Cary `.dsw`, `.bsw` | OpenReadout | 165 `.dsw` files match the CSV the instrument software exported |
| Cary Eclipse fluorescence `.fdsw` | OpenReadout, and Quantaplot for the settings | The readings of real files match the CSV the instrument software exported. The kind, the excitation and the slits were only tried with made-up ones |
| JASCO CD `.jws` (flat files, such as from a J-810) | Quantaplot | 119 files match the instrument software's text export |
| Mattson FTIR `.abs` | Quantaplot | 119 files match the tables the instrument software exported, to the 2 decimals it prints |
| PerkinElmer `.sp`, including LS 55 fluorescence | OpenReadout, and Quantaplot for the settings | 192 files open: 75 UV/Vis spectra scanned from long to short wavelengths and 117 fluorescence spectra, 115 of them with their excitation and slits. Values not compared with an export. Infrared `.sp` files, and the settings in the binary `.sp` files that an LS 55 leaves after smoothing, were only tried with made-up ones |
| DataMax `.SPC` from SPEX and Jobin Yvon fluorometers | OpenReadout, and Quantaplot for the settings | 48 files open with their kind and excitation. Values not compared with an export |
| HORIBA (IBH) decay text files, with the prompt if it is in the file | Quantaplot | Opened on 18 real files |
| Origin projects `.opj`, `.opju` | Quantaplot | 296 real projects, from Origin 7.5 to 2019. 292 open, with 67,712 traces, and the other 4 hold nothing to plot. In 167 of them, 3,824 traces could be paired with the instrument's own file: 3,810 agree at every point, to 0.04% of the range, and in 14 the project itself holds other numbers. A project saved in both formats gives the same 253 traces |
| Igor Pro experiments `.pxp` | OpenReadout | One real experiment of 38 MB opens. Its 746 curves are offered by folder, with their names and the titles of their axes. Its 298 waves with more than one dimension, such as maps, are named as not opened. Values not compared with an export. If the wavelengths are in a wave of their own, the curves are drawn against the number of each reading; save them together as text in Igor, and open that |
| Excel `.xlsx`, `.xlsm` | Quantaplot | 170 real `.xlsx` workbooks. The 862,387 cells agree with openpyxl. `.xlsm` is the same format, but no real one was tried |
| Excel 97 to 2003 `.xls` | Quantaplot | 73 real workbooks. The 1,940,680 cells agree with xlrd |
| Chromeleon archives `.cmbx` and its text exports | OpenReadout and Quantaplot | 14 real archives open. For 6 of their runs there is an export by Chromeleon too, and all 55,440 readings agree |
| Agilent ChemStation and OpenLab: `.D` folders with `.ch`, `.uv` and `.ms`, and `.dx` | OpenReadout and Quantaplot | 53 real `.ch`, `.uv` and `.ms` files and 5 `.dx` open. Areas agree with the instrument's own in the files that have them |
| Shimadzu LabSolutions `.lcd`, `.gcd`, `.qgd` and text exports | OpenReadout and Quantaplot | 17 real files open. Another 6, from mass spectrometers that watched chosen ions, don't yet. In one file, 18,000 readings could be compared with an export, and are the same but for a constant factor |
| Waters Empower `.arw` | Quantaplot | 24 real files open |
| Chromatograms in the AIA (ANDI) format, `.cdf` | OpenReadout and Quantaplot | 32 real files open |
| BioLogic EC-Lab `.mpr` and its text export `.mpt` | OpenReadout and Quantaplot | 32 real `.mpr` and 30 real `.mpt` files open, with voltammograms, held potentials and currents, and impedances with their frequencies. 19 recordings were saved both ways, and their 20,424 readings agree. One other, with a single reading, doesn't open |
| Battery cyclers, as text, CSV or Excel: Neware, Maccor, Landt, PEC, Arbin, BaSyTec, Novonix and BT-Lab of BioLogic | Quantaplot | 10 real files open as one recording each, from the examples of [cellpy](https://github.com/jepegit/cellpy) and [PyProBE](https://github.com/ImperialCollegeLondon/PyProBE). 3 of them, of Neware and Maccor, were measured with a short script in Python too, and the capacities of their 46 charges and discharges agree. Those of Arbin, BaSyTec and Novonix are short pieces. Tables that don't say the unit of the current open as columns |
| Batteries in BioLogic `.mpr` | OpenReadout and Quantaplot | 5 real files open as one recording each. 2 of them were exported too, and the 236 charges and discharges in these agree within 0.001% |
| Gamry `.dta` | OpenReadout and Quantaplot | 7 real files open, and 2 more with impedances |
| Impedances as text: ZPlot and ZView `.z`, CH Instruments, Autolab, PowerSuite, VersaStudio `.par`, and tables with the frequency and Z′ and Z″, or \|Z\| and the phase | Quantaplot | 14 real files open, from the examples of [impedance.py](https://github.com/ECSHackWeek/impedance.py). For the formats that it reads as well, the readings agree |
| Autolab `.nox`, from NOVA 1 | Quantaplot | 77 real recordings open. For 64 of them there is a text export by NOVA too, and all readings agree. Files with nothing but raw readings don't open, and none from NOVA 2 was tried |
| LabVIEW measurement files `.lvm` | Quantaplot | 9 real files open, from the examples of the [lvm_read package](https://github.com/ladisk/lvm_read) |
| NETZSCH `.ngb-sd7`, `.ngb-ss3` and others of this kind | OpenReadout and Quantaplot | 23 real files open, from DSC, TGA and instruments that do both. For 19 curves there is an export by Proteus too. The heat flows agree to about 0.002 W/g. Sharp peaks differ more, because the export corrects for the time that the sensor lags behind. Files in the older format don't open |
| TA Instruments TRIOS `.tri` | OpenReadout and Quantaplot | 7 real files open. 2 of them were exported too, and agree to 0.0003 W/g. Files of old versions don't open, and neither did the one run with a modulated temperature that I tried |
| TA Universal Analysis `.001` | OpenReadout and Quantaplot | 6 real files open. For 5 of them there is an export, and it agrees |
| Text exports of PerkinElmer Pyris, Mettler Toledo STARe, NETZSCH Proteus and TA, and workbooks of NETZSCH and TA | Quantaplot | 44 real ones open: 3 from Pyris, 3 from STARe, 24 from NETZSCH and 14 from TA. Those from Pyris are all TGA, and no DSC export from there was tried |
| Malvern Zetasizer Nano `.dts` | Quantaplot | 20 real files open, with sizes, correlograms and zeta potentials. Where they were exported too, the numbers agree |
| Zetasizer Pro and Ultra `.zmes` | Quantaplot | 2 real files open, both with sizes. None had zeta potentials |
| Exports of the Zetasizer program as text, CSV or `.xlsx`, and distributions copied from it | Quantaplot | 19 real exports open, 4 of them with the curves, and 8 copied distributions |
| Anton Paar Litesizer workbooks (Kalliope) | Quantaplot | 39 real ones open, with sizes, correlograms and zeta potentials |
| Micromeritics sample files `.smp` | Quantaplot | 10 real files open, of an ASAP 2020 and a TriStar II Plus. For 9 of them there is a report. 8 agree to 6 digits or more. The other was saved before the free space of the tube was typed in, and you are told so |
| Quantachrome `.qps`, of a NOVA, an Autosorb or a Quadrasorb | Quantaplot | 24 real files open. 5 of them were exported too, and agree within 0.0004% |
| Adsorption information files `.aif`, and isotherms as `.json` from the [database of NIST](https://adsorption.nist.gov/) and from pyGAPS | Quantaplot | 14 real files of the first kind open, one of the second, and 30 of the third |
| Reports and tables of gas adsorption as workbooks, CSV or text, from Micromeritics, Quantachrome, BELSORP, 3P, Anton Paar Kaomi and Hiden | Quantaplot | 32 real ones open. 7 were also read with [another program](https://github.com/AIF-development-team/adsorption-file-parser), and give the same numbers |
| CSV and text with columns of numbers, or cells pasted from a spreadsheet. A curve that runs back, such as a voltammogram, a hysteresis loop or an isotherm, keeps both its ways | Quantaplot | Automated tests |
| Tables with names down the first column, for bar charts, from the same files | Quantaplot | Automated tests |
| 3D scans of excitation and emission as text or CSV, from HORIBA (Aqualog, FluoroMax), Hitachi F-7000, Agilent Cary Eclipse and Shimadzu, or any table with the wavelengths across the top | Quantaplot | One real file of each opens, from the examples of the [eemR package](https://github.com/PMassicotte/eemR). The one from an older Shimadzu instrument doesn't hold the excitation wavelengths, so you type the first and the step. One from an RF-6000 does, and opens as it is |
| Gatan DigitalMicrograph `.dm3`, `.dm4` | Quantaplot | 172 real pictures. Every pixel and every scale agrees with RosettaSciIO |
| TIA (FEI) `.ser`, with the settings from the `.emi` beside it | Quantaplot | 27 real pictures agree with RosettaSciIO in the same way. 13 files of EDX spectra open |
| TIFF pictures | Quantaplot | 170 real ones agree with tifffile. The scale is read from Zeiss, Tescan, Olympus, AMT and ImageJ files, tried on 135 real ones; 72 of those could be compared with RosettaSciIO, and agree. For OME files, and the `.txt` files that Hitachi and JEOL microscopes save beside a picture, it was only tried with made-up ones |
| Scale in `.tif` pictures of Thermo (FEI), Gatan and TVIPS | Quantaplot | 2, 1 and 1 real pictures have the same scale as in RosettaSciIO. Pictures of JEOL's SightX open without their scale, so draw along the bar |
| MRC `.mrc` | Quantaplot | 8 small real files open. The one with a scale has the same as in [RosettaSciIO](https://github.com/hyperspy/rosettasciio) |
| EMSA `.msa` | Quantaplot | 10 small example files open, 2 of EDX and 8 of energy losses, and agree with RosettaSciIO |
| PNG, JPEG, BMP, GIF, WebP | The browser | Automated tests. They have no scale, so draw along the printed bar |
| Bruker NanoScope AFM files, `.spm` and `.001` | Quantaplot | 4 real files open. 9 channels of 2 of them agree with [AFMReader](https://github.com/AFM-SPM/AFMReader) and [pySPM](https://github.com/scholi/pySPM). The other 2 are from an older version of the program. AFMReader couldn't open them, and they look right |
| Asylum Research AFM files, `.ibw` | Quantaplot | 1 real file. Its heights agree with AFMReader, forwards and backwards |
| JPK `.jpk` and `.jpk-qi-image` | Quantaplot | 2 real files. 7 channels agree with AFMReader |
| Nanosurf `.nid` | Quantaplot | 5 real files. 13 channels of 4 of them agree with [NSFopen](https://pypi.org/project/NSFopen/), Nanosurf's own reader |
| Nanonis `.sxm` (AFM and STM) | Quantaplot | 2 real files. All 10 channels agree with [nanonispy](https://github.com/underchemist/nanonispy) |
| WSxM `.stp` and `.top`, Gwyddion `.gwy` | Quantaplot | 4 and 1 real files. All 12 channels agree with AFMReader and [gwyfile](https://github.com/tuxu/gwyfile) |
| Gwyddion's simple format, `.gsf` | Quantaplot | Only tried with made-up ones |
| NT-MDT `.mdt` | Quantaplot | 6 real files open. One has the newer kind of frame, and agrees with [PyMDT](https://github.com/symartin/PyMDT). The other five look right, but I had no other program to compare them with |
| Park Systems `.tiff` | Quantaplot | Only tried with a made-up one, laid out after a description of the format |
| Bruker NMR folders (`fid`, `1r`) | Quantaplot | 15 real experiments. The 442,368 points of TopSpin's spectra agree with a separate reader in Python |
| Bruker 2D NMR and DOSY folders (`ser`, `2rr`) | Quantaplot | 10 real 2D experiments on three samples, and one real DOSY experiment, open. Where there are proton and carbon spectra of the same sample, the peaks match them |
| Varian and Agilent NMR folders (`fid` with `procpar`) | Quantaplot | 2 real 1D and 3 real 2D experiments on one sample |
| JEOL `.jdf` | Quantaplot | 5 real 1D files (proton, carbon, fluorine, phosphorus) and 3 real 2D files |
| NMR as JCAMP-DX, `.dx` and `.jdx` | Quantaplot | 4 real 2D files, and 2 with one spectrum each, of protons and of carbon. The 65,536 readings of these two agree with [nmrglue](https://github.com/jjhelmus/nmrglue) |
| TopSpin's text export, or two columns in ppm | Quantaplot | Only tried with made-up ones |
| XPS in the VAMAS format (ISO 14976), `.vms` | Quantaplot | 25 of 26 real files open, and the other one is damaged. 156 of their spectra were also read with the [vamas package](https://pypi.org/project/vamas/), and all 82,194 readings agree |
| PHI MultiPak, `.spe` and `.pro` | Quantaplot | 2 real files open, a survey and a depth profile with 84 spectra. Values not compared with an export |
| XPS as text from SPECS (SpecsLab `.xy`), Scienta (SES) and CasaXPS | Quantaplot | 3, 4 and 2 real files open |
| Thermo Avantage, `.vgd` | Quantaplot | Only tried with made-up ones, laid out after a description of the format |
| XPS as tables with binding or kinetic energies, and workbooks that Avantage exports | Quantaplot | Automated tests |
| Bruker and Siemens diffraction, `.uxd` and `.raw` (RAW1.01) | Quantaplot | 5 real `.uxd` files and 4 real `.raw` files open. Measurements that were saved as both hold the same numbers |
| Bruker `.raw` (RAW4.00) | Quantaplot | 2 real files open. Values not compared with an export. Other kinds of `.raw` were only tried with made-up ones |
| Bruker `.brml` | Quantaplot | 5 real files open, and every count is the one in the column that the file names. 2 are maps of reciprocal space of silicon wafers, for which the file gives the angles only by the place of the detector. Their strongest reflections, 004 and 224, come out at 69.14° and 88.05°, and belong at 69.13° and 88.03°. Rocking curves were only tried with made-up ones |
| PANalytical `.xrdml` | Quantaplot | 29 real files open, with up to 401 scans each: powders, films, rocking curves, pole figures and maps of reciprocal space. The counts are those in the files, with the attenuator put back. Where the first scan could be compared with [xrayutilities](https://github.com/dkriegner/xrayutilities), its angles agree |
| Rigaku `.ras` and `.rasx` | Quantaplot | 3 and 7 real files open. Those of the first kind agree with xrayutilities, and the second hold what their text says |
| Other diffraction files: Philips `.udf` and `.rd`, Rigaku `.asc` | Quantaplot | Only tried with made-up ones, laid out after descriptions of the formats |
| Diffraction as `.xy`, `.xye` or other text | Quantaplot | Automated tests, and traces in 3 real Origin projects |
| Crystal structures, `.cif` | Quantaplot | 68 of 68 give the same atoms as GEMMI |
| ChemDraw `.cdx`, `.cdxml` | Quantaplot | 104 real files with 160 molecules. The 133 without typed labels have the same atoms and bonds as in RDKit. The other 27 are drawn with their labels as they stand |
| Molecules as `.mol`, `.sdf` (the first one) or SMILES | OpenChemLib | Automated tests |
| Equations and structures saved here as `.png`, `.svg`, `.pdf` or `.docx` | Quantaplot | Automated tests, and after Word had saved the file again |
| Shimadzu UV/Vis, fluorescence and infrared spectra as text, from UVProbe, LabSolutions UV-Vis, LabSolutions RF and the infrared programs | Quantaplot | 19 real exports that others have made public open with their kinds and names: 16 of absorption, transmittance or reflectance, 2 of an RF-6000 and 1 infrared. Values not compared with the instrument's own files |
| Shimadzu LabSolutions UV-Vis `.vspd` | Quantaplot | Only tried with made-up ones, laid out after [another reader](https://github.com/chemyibinjiang/shimadzu-uvvis-automation). The file isn't asked whether it holds absorbance, so look at the kind in the list |
| Spectra and decays that programs of Edinburgh Instruments export as text, with the properties of each scan above the readings | Quantaplot | Only tried with made-up ones, laid out after the header that the manual of the F900 prints |
| Renishaw `.wdf` | OpenReadout | 17 real files open. The first, the middle and the last spectrum of each agree with [renishawWiRE](https://github.com/alchem0x2A/py-wdf-reader) |
| Bruker OPUS, `.0` and so on | OpenReadout | 14 real files open. All their spectra and interferograms agree with [brukeropus](https://github.com/joshduran/brukeropus) |
| Thermo OMNIC `.spa` and `.spg` | OpenReadout | 11 real files with one spectrum and 1 with 19 open. The readings agree with [SpectroChemPy](https://github.com/spectrochempy/spectrochempy), and the wavenumbers within 0.001 cm⁻¹ |
| GRAMS `.spc` | OpenReadout | 53 real files open, and agree with [spc-parser](https://github.com/cheminfo/spc-parser). Another 10 don't, and you are told so: most are older files with many spectra in one, or files in which each spectrum has x values of its own |
| Shimadzu UVProbe `.spc` | OpenReadout | 3 real files open, and agree with spc-parser. 2 files of an older kind don't open |
| Other JASCO `.jws`: infrared, Raman, UV/Vis and fluorescence | OpenReadout | 16 real files open. 3 of them were exported too, and agree |
| PerkinElmer infrared and other `.sp` | OpenReadout | 3 real files open, and agree with spc-parser. 1 is infrared |
| Other JCAMP-DX | OpenReadout | A few real files open |
