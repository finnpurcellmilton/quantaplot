# Files it opens

[Guide](README.md) · [How do I …?](how-do-i.md) · [Open Quantaplot](https://finnpurcellmilton.github.io/quantaplot/)

If a table comes out wrong, you can [say how to read it](#how-a-file-was-read).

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
| Igor Pro experiments `.pxp` | OpenReadout | Only tried with made-up ones. Waves open with their names. Those with more than one dimension, such as maps, don't. If the wavelengths are in a wave of their own, the curves are drawn against the number of each reading; save them together as text in Igor, and open that. **If you have a real one, please check it, and tell me how it went** |
| Excel `.xlsx`, `.xlsm` | Quantaplot | 170 real `.xlsx` workbooks. The 862,387 cells agree with openpyxl. `.xlsm` is the same format, but no real one was tried |
| Excel 97 to 2003 `.xls` | Quantaplot | 73 real workbooks. The 1,940,680 cells agree with xlrd |
| Chromeleon archives `.cmbx` and its text exports | OpenReadout and Quantaplot | 14 real archives open. For 6 of their runs there is an export by Chromeleon too, and all 55,440 readings agree |
| Agilent ChemStation and OpenLab: `.D` folders with `.ch`, `.uv` and `.ms`, and `.dx` | OpenReadout and Quantaplot | 53 real `.ch`, `.uv` and `.ms` files and 5 `.dx` open. Areas agree with the instrument's own in the files that have them |
| Shimadzu LabSolutions `.lcd`, `.gcd`, `.qgd` and text exports | OpenReadout and Quantaplot | 17 real files open. Another 6, from mass spectrometers that watched chosen ions, don't yet. In one file, 18,000 readings could be compared with an export, and are the same but for a constant factor |
| Waters Empower `.arw` | Quantaplot | 24 real files open |
| Chromatograms in the AIA (ANDI) format, `.cdf` | OpenReadout and Quantaplot | 32 real files open |
| BioLogic EC-Lab `.mpr` and its text export `.mpt` | OpenReadout and Quantaplot | 32 real `.mpr` and 30 real `.mpt` files open, with voltammograms, held potentials and currents, and impedances with their frequencies. 19 recordings were saved both ways, and their 20,424 readings agree. One other, with a single reading, doesn't open |
| Gamry `.dta` | OpenReadout and Quantaplot | 7 real files open, and 2 more with impedances |
| Impedances as text: ZPlot and ZView `.z`, CH Instruments, Autolab, PowerSuite, VersaStudio `.par`, and tables with the frequency and Z′ and Z″, or \|Z\| and the phase | Quantaplot | 14 real files open, from the examples of [impedance.py](https://github.com/ECSHackWeek/impedance.py). For the formats that it reads as well, the readings agree |
| Autolab `.nox`, from NOVA 1 | Quantaplot | 77 real recordings open. For 64 of them there is a text export by NOVA too, and all readings agree. Files with nothing but raw readings don't open, and none from NOVA 2 was tried |
| LabVIEW measurement files `.lvm` | Quantaplot | 9 real files open, from the examples of the [lvm_read package](https://github.com/ladisk/lvm_read) |
| NETZSCH `.ngb-sd7`, `.ngb-ss3` and others of this kind | OpenReadout and Quantaplot | 23 real files open, from DSC, TGA and instruments that do both. For 19 curves there is an export by Proteus too. The heat flows agree to about 0.002 W/g. Sharp peaks differ more, because the export corrects for the time that the sensor lags behind. Files in the older format don't open |
| TA Instruments TRIOS `.tri` | OpenReadout and Quantaplot | 7 real files open. 2 of them were exported too, and agree to 0.0003 W/g. Files of old versions don't open, and neither did the one run with a modulated temperature that I tried |
| TA Universal Analysis `.001` | OpenReadout and Quantaplot | 6 real files open. For 5 of them there is an export, and it agrees |
| Text exports of PerkinElmer Pyris, Mettler Toledo STARe, NETZSCH Proteus and TA, and workbooks of NETZSCH and TA | Quantaplot | 44 real ones open: 3 from Pyris, 3 from STARe, 24 from NETZSCH and 14 from TA. Those from Pyris are all TGA. **If you have a DSC export from Pyris, please check it, and tell me how it went** |
| Malvern Zetasizer Nano `.dts` | Quantaplot | 20 real files open, with sizes, correlograms and zeta potentials. Where they were exported too, the numbers agree |
| Zetasizer Pro and Ultra `.zmes` | Quantaplot | 2 real files open, both with sizes. **If you have one with zeta potentials, please check it, and tell me how it went** |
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
| TIFF pictures | Quantaplot | 170 real ones agree with tifffile. The scale is read from Zeiss, Tescan, Olympus, AMT and ImageJ files, tried on 135 real ones; 72 of those could be compared with RosettaSciIO, and agree. For FEI/Thermo, Gatan and OME files, and the `.txt` files that Hitachi and JEOL microscopes save beside a picture, it was only tried with made-up ones |
| MRC `.mrc`, EMSA `.msa` spectra | Quantaplot | Only tried with made-up ones |
| PNG, JPEG, BMP, GIF, WebP | The browser | Automated tests. They have no scale, so draw along the printed bar |
| Bruker NanoScope AFM files, `.spm` and `.001` | Quantaplot | 4 real files open. 9 channels of 2 of them agree with [AFMReader](https://github.com/AFM-SPM/AFMReader) and [pySPM](https://github.com/scholi/pySPM). The other 2 are from an older version of the program. AFMReader couldn't open them, and they look right |
| Asylum Research AFM files, `.ibw` | Quantaplot | 1 real file. Its heights agree with AFMReader, forwards and backwards |
| JPK `.jpk` and `.jpk-qi-image` | Quantaplot | 2 real files. 7 channels agree with AFMReader |
| Nanosurf `.nid` | Quantaplot | 5 real files. 13 channels of 4 of them agree with [NSFopen](https://pypi.org/project/NSFopen/), Nanosurf's own reader |
| Nanonis `.sxm` (AFM and STM) | Quantaplot | 2 real files. All 10 channels agree with [nanonispy](https://github.com/underchemist/nanonispy) |
| WSxM `.stp` and `.top`, Gwyddion `.gwy` | Quantaplot | 4 and 1 real files. All 12 channels agree with AFMReader and [gwyfile](https://github.com/tuxu/gwyfile) |
| Gwyddion's simple format, `.gsf` | Quantaplot | Only tried with made-up ones |
| NT-MDT `.mdt` | Quantaplot | 6 real files open. One has the newer kind of frame, and agrees with [PyMDT](https://github.com/symartin/PyMDT). The other five look right, but I had no other program to compare them with |
| Park Systems `.tiff` | Quantaplot | Only tried with a made-up one, laid out after a description of the format. **If you have a real one, please check it, and tell me how it went** |
| Bruker NMR folders (`fid`, `1r`) | Quantaplot | 15 real experiments. The 442,368 points of TopSpin's spectra agree with a separate reader in Python |
| Bruker 2D NMR and DOSY folders (`ser`, `2rr`) | Quantaplot | 10 real 2D experiments on three samples, and one real DOSY experiment, open. Where there are proton and carbon spectra of the same sample, the peaks match them |
| Varian and Agilent NMR folders (`fid` with `procpar`) | Quantaplot | 2 real 1D and 3 real 2D experiments on one sample |
| JEOL `.jdf` | Quantaplot | 5 real 1D files (proton, carbon, fluorine, phosphorus) and 3 real 2D files |
| NMR as JCAMP-DX, `.dx` and `.jdx` | Quantaplot | 4 real 2D files. Those with one spectrum were only tried with made-up ones |
| TopSpin's text export, or two columns in ppm | Quantaplot | Only tried with made-up ones. **If you have a real one of any of these NMR files, please check it against the spectrometer's own software, and tell me how it went** |
| XPS in the VAMAS format (ISO 14976), `.vms` | Quantaplot | 25 of 26 real files open, and the other one is damaged. 156 of their spectra were also read with the [vamas package](https://pypi.org/project/vamas/), and all 82,194 readings agree |
| PHI MultiPak, `.spe` and `.pro` | Quantaplot | 2 real files open, a survey and a depth profile with 84 spectra. Values not compared with an export |
| XPS as text from SPECS (SpecsLab `.xy`), Scienta (SES) and CasaXPS | Quantaplot | 3, 4 and 2 real files open |
| Thermo Avantage, `.vgd` | Quantaplot | Only tried with made-up ones, laid out after a description of the format. **If you have a real one, please check it against an export, and tell me how it went** |
| XPS as tables with binding or kinetic energies, and workbooks that Avantage exports | Quantaplot | Automated tests |
| Bruker and Siemens diffraction, `.uxd` and `.raw` (RAW1.01) | Quantaplot | 5 real `.uxd` files open. 2 of them were saved as `.raw` too, and hold the same numbers |
| Other diffraction files: Bruker `.brml` and other kinds of `.raw`, PANalytical `.xrdml`, Philips `.udf` and `.rd`, Rigaku `.ras`, `.rasx` and `.asc` | Quantaplot | Only tried with made-up ones, laid out after descriptions of the formats. **If you have a real one, please check it against an export, and tell me how it went** |
| Diffraction as `.xy`, `.xye` or other text | Quantaplot | Automated tests, and traces in 3 real Origin projects |
| Crystal structures, `.cif` | Quantaplot | 68 of 68 give the same atoms as GEMMI |
| ChemDraw `.cdx`, `.cdxml` | Quantaplot | 104 real files with 160 molecules. The 133 without typed labels have the same atoms and bonds as in RDKit. The other 27 are drawn with their labels as they stand |
| Molecules as `.mol`, `.sdf` (the first one) or SMILES | OpenChemLib | Automated tests |
| Equations and structures saved here as `.png`, `.svg`, `.pdf` or `.docx` | Quantaplot | Automated tests, and after Word had saved the file again |
| Shimadzu UV/Vis, fluorescence and infrared spectra as text, from UVProbe, LabSolutions UV-Vis, LabSolutions RF and the infrared programs | Quantaplot | 19 real exports that others have made public open with their kinds and names: 16 of absorption, transmittance or reflectance, 2 of an RF-6000 and 1 infrared. Values not compared with the instrument's own files |
| Shimadzu LabSolutions UV-Vis `.vspd` | Quantaplot | Only tried with made-up ones, laid out after [another reader](https://github.com/chemyibinjiang/shimadzu-uvvis-automation). The file isn't asked whether it holds absorbance, so look at the kind in the list. **If you have a real one, please check it against its text export, and tell me how it went** |
| Spectra and decays that programs of Edinburgh Instruments export as text, with the properties of each scan above the readings | Quantaplot | Only tried with made-up ones, laid out after the header that the manual of the F900 prints. **If you have a real one, please check it against the instrument's own software, and tell me how it went** |
| JCAMP-DX, Shimadzu UVProbe `.spc`, Bruker OPUS, Thermo OMNIC, Renishaw, GRAMS `.spc`, other JASCO `.jws` | OpenReadout | By OpenReadout; not tested here on real files beyond JCAMP-DX. For infrared, `.spa` and OPUS files were only tried with made-up ones |

"Match" means the same number of points, with every value within 1 part in 100,000 of the tallest.

Edinburgh Instruments `.fs` files, the workbooks `.xlsb`, `.ods` and `.numbers`, Velox `.emd` files and MestReNova `.mnova` documents don't open yet. Export the first as CSV or text, together with the properties of the scan, save the workbooks as `.xlsx`, export the pictures as TIFF, and save the last as JCAMP-DX. The page says so too when you open one.

## How a file was read

Text files and workbooks don't always say what their columns hold. Quantaplot then guesses, and "How it was read" appears under the trace in the list. It is also there when a part of the file was left out. For any other table you find it under "Look".

![The window for a made-up file of a home-made spectrometer: which line has the titles, where the readings begin and end, what each column holds, and a small plot of what this gives](reading.png)

The window shows the lines of the file, and what Quantaplot took them for. You can change:

- how the cells are parted, and whether decimals have a point or a comma,
- the line with the titles, and the first and last line with readings,
- which tables to read, if there are several, or which sheet of a workbook,
- what each column holds: positions, readings, their errors or names, or nothing that you need,
- what the numbers are, such as a Raman shift in cm⁻¹ or a transmittance in %.

If no column holds the positions, type the first one and the step. The small plot shows what comes out, before you decide.

- **The next file like it.** Tick "Read files like this one the same way from now on". Such files are known by the titles of their columns, and numbers in the titles may differ. Without titles they are known by their ending, how many columns they have, and the range of the positions. The list then says "Read the way you set for files like this". Lines that you left out at the beginning of a table are left out again, and a caution says so. Lines at the end are read, because they were left out for one file only.
- **Files that are open already** can be read in the same way at once. Those that aren't like this one are left as they were, and you are told which.
- **Nothing of yours is lost.** Names, colours and lines that you chose stay. So does what you did under "Prepare the data", unless the numbers now mean something else. Undo works too.
- **To go back,** press "Let Quantaplot read it by itself". This also forgets what was kept for such files.
- **A file that couldn't be read** as a table leads to the same window, by "Say how to read it".
- **Several files that don't say what they measure.** Choose it in the list for one. Those of the same kind that you opened with it are set too, and the page says so. "Only this one" takes that back for the others.

You are also told, under the trace in the list, when

- a file holds other tables that were not read, or more than 500 spectra,
- cells hold no number, or have a formula without its result, as in workbooks that a program wrote and Excel never saved,
- a number such as 1.234 or a time such as 10:30 can be read in two ways, and which one was taken,
- commas seem to stand both inside the numbers and between them,
- a temperature has no unit and could be in kelvin.

The same scan recorded again and again, one below the other, becomes a trace for each scan.

What you set is kept in this browser, on this computer, and nowhere else. It holds the titles of the columns, or the range of the positions, and the name of one file of each kind, but no readings. The list at the end of the window lets you remove each kind. Safari forgets all of it after a week without a visit.

- Only tables in text files, workbooks and pasted cells can be read by hand. Files that instruments save in their own formats, and Origin projects, say what they hold.
- A column of a sheet that has the same number in every row is left out. The window lets you add it.
- Saved work holds the traces and not the files. After you open it again, "How it was read" is no longer there.

## If it doesn't open

The page then says what is the matter, and what to do. What stands in brackets at the end are the words of the reader, which help to find the cause.

If a file doesn't open or looks wrong, please [open an issue](https://github.com/finnpurcellmilton/quantaplot/issues/new/choose). A sample file helps, as long as you are free to share it publicly.
