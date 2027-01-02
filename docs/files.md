# Files it opens

[Guide](README.md) · [How do I …?](how-do-i.md) · [Open Quantaplot](https://finnpurcellmilton.github.io/quantaplot/)

Drop a file onto the page as the instrument saved it. If yours isn't in the table, or doesn't open, export it as text or CSV from the program of the instrument, and open that. Where something else is better, the last column says so.

"Real files tried" says how well a format was tested. **Many** means ten or more, and **a few** means fewer. **None yet** means that only made-up files were tried. Compare the first one that you open with the program of your instrument, and please [tell me how it went](https://github.com/finnpurcellmilton/quantaplot/issues/new/choose). [All the evidence](formats.md).

If a table opens wrongly, you can [say how to read it](#how-a-file-was-read).

| Instrument or program | Files | Real files tried | If yours doesn't open |
| --- | --- | --- | --- |
| **Spectra** | | | |
| Cary (Varian, Agilent) | `.dsw`, `.bsw` | many | |
| Cary Eclipse | `.fdsw` | a few | |
| PerkinElmer, absorption and fluorescence | `.sp` | many | |
| PerkinElmer, infrared | `.sp` | a few | |
| JASCO, CD such as from a J-810 | `.jws` | many | |
| JASCO, others | `.jws` | many | |
| Shimadzu UVProbe and LabSolutions | text exports | many | |
| Shimadzu UVProbe | `.spc` | a few | Text |
| Shimadzu LabSolutions UV-Vis | `.vspd` | none yet | Text |
| HORIBA, SPEX, Jobin Yvon (DataMax) | `.spc` | many | |
| HORIBA and IBH, decays | text | many | |
| Edinburgh Instruments | text exports, but not `.fs` | none yet | Text or CSV, with the properties of the scan |
| Bruker OPUS, Thermo OMNIC, Renishaw, GRAMS | `.0`, `.spa`, `.spg`, `.wdf`, `.spc` | many | Text or CSV |
| Mattson infrared | `.abs` | many | |
| Excitation–emission maps of HORIBA, Hitachi, Cary Eclipse and Shimadzu | text, CSV | a few | |
| Any that writes JCAMP-DX | `.dx`, `.jdx` | a few | |
| **NMR** | | | |
| Bruker, 1D, 2D and DOSY | the whole folder | many | JCAMP-DX |
| Varian and Agilent | the whole folder | a few | JCAMP-DX |
| JEOL | `.jdf` | a few | JCAMP-DX |
| Any that writes JCAMP-DX, 2D | `.dx`, `.jdx` | a few | |
| Any that writes JCAMP-DX or text, 1D | `.dx`, `.jdx`, text | a few | |
| MestReNova, ACD/Labs | no `.mnova`, no `.esp` | | The folder of the spectrometer, or JCAMP-DX |
| **HPLC and GC** | | | |
| Agilent ChemStation and OpenLab | `.D` folders, `.dx` | many | AIA (`.cdf`) or text |
| Shimadzu LabSolutions | `.lcd`, `.gcd`, `.qgd`, text | many | |
| Chromeleon | `.cmbx`, text | many | |
| Waters Empower | `.arw` | many | |
| Any that writes AIA (ANDI) | `.cdf` | many | |
| **Electrochemistry** | | | |
| BioLogic | `.mpr`, `.mpt` | many | |
| Gamry | `.dta` | a few | |
| Autolab | `.nox` of NOVA 1 | many | "Export ASCII data" in NOVA |
| Impedances of ZPlot, ZView, CH Instruments, PowerSuite and VersaStudio | `.z`, `.par`, text | many | |
| Battery cyclers of Neware, Maccor, Landt and PEC | text, CSV, `.xlsx` | a few | |
| Battery cyclers of Arbin, BaSyTec, Novonix and BioLogic (BT-Lab) | text, CSV, `.xlsx` | a few, all of them short | |
| The same, as their programs save them | no `.nda`, no `.ndax`, no `.res` | | Text or Excel, with the time, the voltage, the current and the capacity |
| LabVIEW | `.lvm`, but not `.tdms` | a few | |
| **Thermal analysis** | | | |
| NETZSCH | `.ngb-sd7`, `.ngb-ss3` | many | Text or Excel |
| TA Instruments | `.tri`, `.001` | a few | Text or Excel |
| PerkinElmer Pyris, Mettler Toledo STARe | text exports | a few | |
| **Light scattering** | | | |
| Zetasizer Nano | `.dts` | many | |
| Zetasizer Pro and Ultra | `.zmes` | a few | |
| Zetasizer, exports | text, CSV, `.xlsx` | many | |
| Anton Paar Litesizer | `.xlsx` | many | |
| **Gas adsorption** | | | |
| Micromeritics | `.smp` | many | The report as `.xls` or text |
| Quantachrome | `.qps` | many | |
| Reports of these, BELSORP, 3P, Anton Paar and Hiden | workbooks, CSV, text | many | |
| NIST, pyGAPS | `.aif`, `.json` | many | |
| **XPS** | | | |
| Any that writes VAMAS | `.vms` | many | |
| PHI MultiPak | `.spe`, `.pro` | a few | VAMAS |
| SPECS, Scienta, CasaXPS | text | a few | VAMAS |
| Thermo Avantage | `.vgd` | none yet | VAMAS or Excel |
| **X-ray diffraction** | | | |
| Bruker, Siemens | `.uxd`, older `.raw` | a few | `.xy` or `.uxd` |
| Bruker | `.brml`, newer `.raw` | a few | `.xy` or `.uxd` |
| PANalytical | `.xrdml` | many | `.xy` or CSV |
| Philips | `.udf`, `.rd` | none yet | `.xy` or CSV |
| Rigaku | `.ras`, `.rasx` | many | `.xy` or CSV |
| Rigaku, as text | `.asc` | none yet | `.xy` or CSV |
| Any that writes text | `.xy`, `.xye` | a few | |
| Crystal structures | `.cif` | many | |
| **Electron micrographs and EDX** | | | |
| Gatan DigitalMicrograph | `.dm3`, `.dm4` | many | TIFF |
| TIA (FEI) | `.ser`, with its `.emi` | many | TIFF |
| Zeiss, Tescan, Olympus, AMT, ImageJ | `.tif`, with the scale | many | |
| Scale in pictures of Thermo (FEI) and Gatan | `.tif` | a few | |
| Scale in pictures of Hitachi and JEOL | `.tif`, with its `.txt` | none yet | |
| Thermo Velox | no `.emd` | | TIFF |
| MRC, and EDX as EMSA | `.mrc`, `.msa` | a few | TIFF, or text for EDX |
| Other pictures. Draw along the printed bar for the scale | `.png`, `.jpg`, `.bmp` | | |
| **AFM** | | | |
| Bruker, Asylum, JPK, Nanosurf, Nanonis, NT-MDT, WSxM | `.spm`, `.001`, `.ibw`, `.jpk`, `.nid`, `.sxm`, `.mdt`, `.stp`, `.top` | a few | `.gwy`, saved with Gwyddion (free) |
| Gwyddion | `.gwy` | a few | |
| Park, and Gwyddion's simple format | `.tiff`, `.gsf` | none yet | `.gwy`, saved with Gwyddion (free) |
| **Other programs** | | | |
| Excel | `.xlsx`, `.xlsm`, `.xls` | many | `.xlsx`, also from LibreOffice and Numbers |
| Origin | `.opj`, `.opju` | many | The worksheet as CSV |
| Igor Pro | `.pxp`, without maps | a few | Text |
| Any table | CSV, text, copied cells | many | |
| ChemDraw | `.cdx`, `.cdxml` | many | |
| Molecules | `.mol`, `.sdf`, SMILES | | |
| Quantaplot | `.quantaplot`, and saved equations | | |

## How a file was read

Text files and workbooks don't always say what their columns hold. Quantaplot then guesses, and "How it was read" appears under the trace in the list. It is also there when a part of the file was left out. For any other table you find it under "Look".

![The window for a made-up file of a home-made spectrometer: which line has the titles, where the readings begin and end, what each column holds, and a small plot of what this gives](reading.png)

The window shows the lines of the file, and what Quantaplot took them for. You can change:

- what separates the columns, and whether decimals have a point or a comma,
- the line with the titles, and the first and last line with readings,
- which tables to read, if there are several, or which sheet of a workbook,
- what each column holds: positions, readings, their errors or names, or nothing that you need,
- what the numbers are, such as a Raman shift in cm⁻¹ or a transmittance in %.

If no column holds the positions, type the first one and the step. The small plot shows what comes out, before you decide.

- **The next file like it.** Tick "Read files like this one the same way from now on". Such files are known by the titles of their columns, and numbers in the titles may differ. Without titles they are known by their ending, how many columns they have, and the range of the positions. The list then says "Read the way you set for files like this". Lines that you left out at the beginning of a table are left out again, and a caution says so. Lines at the end are read, because they were left out for one file only.
- **Files that are open already** can be read in the same way at once. Those that aren't like this one are left as they were, and you are told which.
- **Nothing of yours is lost.** Names, colours and lines that you chose stay. So does what you did under "Prepare the data", unless the numbers now mean something else. Undo works too.
- **To go back,** press "Read it automatically". This also forgets what was kept for such files.
- **A file that couldn't be read** as a table leads to the same window, by "Say how to read it".
- **Several files that don't say what they measure.** Choose it in the list for one. Those of the same kind that you opened with it are set too, and the page says so. "Only this one" takes that back for the others.

You are also told, under the trace in the list, when

- a file holds other tables that were not read, or more than 500 spectra,
- cells hold no number, or have a formula without its result, as in workbooks that a program wrote and Excel never saved,
- a number such as -9999 lies far from all others and probably stands for a missing reading,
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

If a file still doesn't open, or looks wrong, please [report it](https://github.com/finnpurcellmilton/quantaplot/issues/new/choose). A sample file helps, as long as you are free to share it publicly.
