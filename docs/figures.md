# Making a figure

[Guide](README.md) · [How do I …?](how-do-i.md) · [Open Quantaplot](https://finnpurcellmilton.github.io/quantaplot/)

Drop files onto the page and they are plotted. What is said here holds for all kinds of data. The other pages of the guide are about one kind each.

## From files to a figure

- **Opens native files.** Drop in files from different instruments together, with no exporting first.
- **Opens Origin projects and Excel workbooks.** You see the graphs and sheets inside, with a preview, and tick the traces you want. Origin itself isn't needed. You can also copy cells in a spreadsheet and paste them onto the page.

![Choosing traces from a made-up Origin project: its graphs and sheets on the left, the traces of one graph with a preview on the right](origin.png)

- **Keeps the figure in view.** The tools stand beside it, and each says what it is for until you choose one. On a laptop, the settings and the buttons to save are behind tabs in the same column. Move the mouse over a row in a table of results, and a line on the figure shows where it is.
- **Shows how it read a table.** If Quantaplot had to guess what a column holds, or left something out, "How it was read" shows the lines of the file, and lets you correct it. It remembers this for the next file of the same kind. [How that works](files.md#how-a-file-was-read).
- **Overlays and normalises.** Scale to the highest point, the first absorption band, the area, or one wavelength. Traces in different units are normalised for you, because their raw heights can't be compared. For dots, each absorption spectrum is then 1 at its first band, the one that "Peaks" finds, and each emission spectrum at its highest point. The stronger absorption beyond that band runs out of the figure, and a button below it shows all of it. Absorbances where no light came through don't count for the scale. They run out of the figure, which is said below it. A map or 3D plot leaves them out, and says so too.
- **Switches between nm, eV and cm⁻¹.** Emission is rescaled when the axis becomes energy, so that band areas and peak positions are right ([Mooney and Kambhampati, 2013](https://doi.org/10.1021/jz401508t)). Absorbance is left alone.
- **Prepares the data.** Subtract a blank, set the baseline to zero, correct for a dilution, average repeats, smooth, or cut the range. The mean of points has the standard deviation of the repeats as error bars. The recorded readings are kept, so any step can be changed or undone, and each one goes into the methods text. Smoothing is by [Savitzky and Golay's method (1964)](https://doi.org/10.1021/ac60214a047).
- **Repeats a measurement on many files.** Measure one, press "Do the same for many files", and get one table for all. [How that works](many.md).
- **Puts several plots in one figure.** Finish a plot, press "+ Add a panel" and make the next one beside it. A file that you open while the whole figure is on screen joins a panel of its kind, or gets one of its own. Each panel keeps its own traces, axes, measurements and structures. The frames line up, the panels are lettered, and the caption and methods cover them all.

![A figure of four panels made from simulated data: spectra with a chemical structure, a fitted decay, infrared spectra and a CD spectrum fitted with four bands](panels.png)

- **Plots points and error bars.** Tables of a few points are drawn as points, and repeats as their mean with the standard deviation. A column called "SD", "SE", "Error" or "±" beside the readings becomes their error bars, and so does `52 ± 3` in one cell. Point at a dot to read off the name that its sample has in the table. Rows that are in no order, such as measured against predicted values, have no line through them. "Draw as" makes any trace a line, points or both.
- **Draws bar charts.** Paste a table of samples and values, or type one. Repeats become a mean with its error bar. [More below](#bar-charts).
- **Draws maps and 3D plots.** A scan of excitation and emission becomes a contour map, a surface, or a row of lines in 3D, which you turn with the mouse. So does any series of spectra, over time or temperature for example. [More below](#maps-and-3d-plots).
- **Lets you finish the figure here.** Two vertical axes, a second scale along the top, a break in the axis, insets, arrows and text, and a line style for each trace. Every step can be undone. [More below](#finishing-a-figure).
- **Saves at the printed size.** Choose the column width of your journal, or the width of a page in Word, and the text comes out at the point size you set. That size stands under the figure, and the settings say when it is higher than journals print. PNG and TIFF are saved at 600 dpi, or at 300 or 1200 if you choose that under "Resolution and unsaved work". They carry their resolution, so Word places them at the right size. A PDF is one page of the size of the figure, with sharp lines, its text as text, and its font inside. SVG and CSV are there too.
- **Saves your work.** One file holds the figure with its traces, settings, measurements, structures and text. Open it later and go on where you stopped, or give it to somebody else.
- **Puts chemical structures on the figure.** Open a ChemDraw or `.mol` file, paste SMILES, draw the molecule, or start from a common dye or ligand. It goes where it covers no data, and you can drag it somewhere else. Bonds and letters keep the ACS proportions that ChemDraw uses.
- **Writes the caption and methods for Word.** One button copies the figure, a numbered caption, your results, the methods and their references. Another saves them as a Word file. The text repeats what your files and settings say, such as the instrument and its scan speed. What they don't say, such as the solvent, is left as a yellow gap for you to fill in. What there is to check about a number stands behind it, also in yellow. If you keep two or more results, their values stand in a table as well, and so does the table of many files. Change what you like: your own sentences stay as they are, and the others go on following the data.

![What the page copies for Word: a figure with a chemical structure on it, a numbered caption, the results, the methods and a reference](word.png)

## Finishing a figure

![A figure of four panels from simulated data: absorption and emission with an axis each, energies along the top, an arrow and a dashed line; infrared spectra with a break in the axis; emission from 80 to 300 K in blue to red, with the intensities in an inset; and an absorption spectrum with its Tauc plot in an inset](styling.png)

- **Two vertical axes.** When traces measure different things, press "Use two vertical axes". The axes take the colours of their traces. "Look", beside each trace, moves it from one axis to the other.
- **The axes your way.** Type where each axis starts and ends, or hold Shift and drag a box to zoom in. Put a second scale along the top: eV over nm, μm over cm⁻¹, or the spacing d over 2θ. Put a break into the axis where nothing happens, which suits infrared spectra. Set the step between the numbers, and choose the frame and grid lines. Sizes, times, and tables without values below zero, such as doses, can have a logarithmic horizontal axis. Long numbers share one power of ten, which stands in the title, as in "Intensity (10⁵ counts)". A title that you type stays as you typed it, and each number has the power instead.
- **Notes.** Add text, arrows, boxes, circles, shaded parts, and vertical or horizontal lines. Drag them into place, or type exactly where they stand. They stay with the data when you zoom or change from nm to eV. Micrographs take text, arrows, boxes and circles too, in white with a dark rim. There are buttons for Greek letters and other symbols.
- **Insets.** "+ Add an inset" puts a small copy of the plot inside it. Zoom that in on a part, or show something else in it: another spectrum, a Tauc plot, a table of points or a micrograph. It starts at a size at which it hides nothing. Drag it where you want it, or let it find a free place, for which the vertical axis can grow a little. If an inset covers something, the page says so.
- **The style of each trace.** "Look", beside it in the list, has dashed or dotted lines, their width, the shape of the points, hollow points, a tinted area, and the order. Five sets of colours cover separate samples, a series, and print in black and grey.
- **Lines that don't run together.** NMR, infrared, Raman, XRD, EDX and XPS spectra and decays have thinner lines than other plots, so that close bands and noise stay apart. Points are smaller where they would lie on each other. A width that you choose is used as it is.
- **A series in its order.** Files that are opened together come in the order of the times, concentrations or other amounts in their names, with 30 min before 1 h. For traces that were opened one after the other, press "Put in order" above the list. "Untick all" hides all of them at once, when you want to look at only one or two.
- **A series is seen as one.** When the names of four or more traces give a time, a concentration, a pH or a temperature that only rises or falls, the colours go from blue for the lowest to red for the highest. The page says so under the figure, and you can choose others under Settings.
- **Colours for every eye.** All colours stand out from white as journals ask for lines, and colour-blind readers can tell the eight for separate samples apart. With more than eight samples on one plot, the colours come again with dashed lines. Work saved with version 0.34 or before keeps the colours it had, until you untick "Colours and lines of version 0.34" under Settings.
- **One colour for each sample.** Traces with the same name have the same colour in every panel, whatever was measured, and the legend names each sample once. If you choose another colour for one of them, you can give it to the others too. "Same name, same colour" under Settings turns this off.
- **The same style every time.** "Save this style for other figures", at the end of the settings, keeps the style of a figure under a name, for the next ones. Samples of the same name get the colours they had there, in whatever order you open them. You can also take it from a saved work file, for example from somebody else in the group.
- **Where a close-up is from.** When one panel or inset shows a part of a micrograph that another panel shows whole, a dashed box marks the place, with the letter of the panel.
- **Undo.** You can go back through the last 60 steps, and forth again. [All keys](keys.md#keys).

The caption for Word knows about all this. It says which axis is for what, what was left out and what the inset shows.

## Bar charts

![A figure of four panels from made-up data: quantum yields in four solvents as bars with error bars and each measurement as a small circle; the composition of dots as stacked bars; a micrograph with one dot circled and a dashed box; and the part in that box, larger, with an arrow](bars.png)

- **From a table with names.** Copy cells in Excel and paste them onto the page, open a CSV file or workbook, or press "make a bar chart" and type. The table stays beside the figure, where you can change the numbers, add rows and series, or swap rows and columns.
- **Repeats and errors.** Repeats can be in columns ("Run 1", "Run 2"), in rows with the same name, or in one cell as `52; 55; 49`. The bar is their mean. Type `52 ± 3`, or have a column "SD", if you have only the mean.
- **Error bars you choose.** Standard deviation, standard error or 95% confidence interval. The caption says which, and of how many measurements.
- **Each measurement can be shown** as a small circle on its bar, which journals ask for more and more.
- **Five ways to draw them.** Side by side, stacked, stacked to 100%, as points, or as points and lines. Bars can be filled, tinted, outlined or striped, in the order of the table or of their height, with the values written on them.
- **Two axes** when the table holds things in two units, such as a quantum yield in % and a lifetime in ns. "Use one vertical axis" undoes that. With three units or more, use a panel for some of them.
- **From the tools here.** The tables of dot sizes, lifetimes and fitted bands have a button "Make a bar chart".

## Maps and 3D plots

![A figure of four panels from simulated data: a contour map of excitation and emission, the same as a surface in 3D, three spectra extracted from it, and emission spectra from 80 to 300 K as lines in 3D](maps.png)

Open the file of a 3D scan and the map is there. Or plot at least three spectra and press "Map and 3D".

- **Three ways to draw it.** A contour map with a scale of colours, a surface (with a map under it if you like), or each spectrum as a line that hides what is behind it. Drag to turn a surface, and drag across a map to zoom in.
- **Removes scattered light.** The lines at the excitation wavelength, at two and three times that and at half of it are found, and their width is measured. The last three are there because a grating also lets through light of a half and a third of the wavelength it is set to. They are left white ([Zepp and others, 2004](https://doi.org/10.1016/j.marchem.2004.02.006)) or bridged ([Bahram and others, 2006](https://doi.org/10.1002/cem.978)), and you can show them or type another width. The Raman line of the solvent can go too.
- **Finds the maxima.** Each gets its excitation and emission wavelength, in a table and on the figure. Scattered light isn't among them, even if you show it. You also see whether the emission moves with the excitation wavelength.
- **Extracts single spectra.** Click on the map, and add the emission spectrum or the excitation spectrum there to your traces.
- **In nm, eV or cm⁻¹,** with seven scales of colour, linear or logarithmic heights, and each spectrum scaled on its own if you want. "CSV" saves the heights as one table.

## Good to know

### Files

- From an Origin project you get the numbers, the names and which traces belong together. Where no column holds X, as after importing a scan, it comes from the start and step that Origin keeps for the column. Colours, fonts, fitted curves drawn as functions, and matrices stay behind. Projects from versions after 2019 haven't been tried.
- In a workbook, X is the column that Excel's own chart uses, or else the first column of a table. Two samples side by side can each have an X of their own: call them alike, as in "Conc. dye (µM)", "Abs dye" and "Conc. dots (µM)", "Abs dots". Put a heading over each column and it becomes the name of the trace.
- Text files may have marks between the thousands (1,234.5 or 1.234,5), words where a reading is missing (nan, OVER, <0.001), remarks between the rows and several tables. You are told below the trace what was left out, and how a number was read that can mean two things, such as 1,234.
- Tables with fewer than 12 rows are usually read as tables of points and not as spectra. Correct it in the list if that's wrong.
- Some text files don't name their units. The unit is then a guess, and a menu appears beside the trace so you can correct it.
- In a table of names, a comma between digits is a decimal comma, unless every one of them could mark thousands.

### Figures

- What you do under "Prepare the data" holds for the trace in every panel. To show it both ways, copy the trace first.
- With two vertical axes, only the heights on the same axis can be compared. Where two curves cross then depends on the scales and means nothing.
- The column widths in the "Size" menu are those that the publishers asked for in December 2026, as far as I could find them. Journals differ, so check the guide of yours.
- A note keeps its height on the paper when you scale the traces in another way. Check the arrows after normalising.
- Styles are kept in your browser on this computer. They go when you clear its data, and Safari removes them after a week without a visit. Save the work too, and take the style from that file.

### Bars and maps

- Bars start at zero, because their length is what people compare. If you cut the axis, a note says so. Points don't have this problem, so where all of them lie far from zero, the axis is fitted to them. Type 0 at its lower end to see the zero as well.
- Error bars mean different things, and a standard error is always shorter than a standard deviation. Say which one you show. With two or three measurements, a 95% confidence interval is very long, and that is honest.
- Spectra become one scan when at least five in a file have a wavelength in their names, such as "ex 350 nm". "Treat them one by one" undoes that.
- Between two spectra of a map, heights are straight lines. A maximum in the excitation is only as good as the steps you measured in.
- A dark sample absorbs its own light, which moves and lowers the maxima of a map. Quantaplot corrects single spectra for this, but not maps, so dilute until the absorbance is below about 0.1.
- A surface in 3D hides what is behind it, and heights are hard to read off. Use the map for reading, and 3D for the impression.

### Texts and structures

- Read the methods text before you use it. The settings in it are those stored in the file, and only you know whether the rest is true of your experiment.
- To describe a measurement, press "Add it to the methods text" under its working.
- Bonds drawn to the middle of a ring in ChemDraw, as in ferrocene, are left out, and a message says so.
- Write `CuInS_{2}` for a subscript and `cm^{-1}` for a superscript, in names, titles and notes.

### Without the internet

- On the page that you see before you open a file, press "Keep Quantaplot on this computer". It downloads 24 MB, once. From then on the same address opens without the internet, in this browser, and reads the same files.
- Where there is internet, you always get the newest version. The one that is kept follows by itself, and is used from the next time that you open the page. The version stands at the top of the page and in the methods text.
- You can also install it with the menu of the browser, as an app with a window of its own. In Chrome and Edge, look for "Install" in the address bar or the menu. In Safari, it is "Add to Dock", or "Add to Home Screen" on an iPhone or iPad.
- Safari can remove what a page has kept if you don't open the page for a week, unless it was installed like this.
- "Remove it" on the same page takes it from the computer again. Your saved work isn't touched.

### Saved and unsaved work

- A saved work file (`.quantaplot`) is text and holds your data, so share it as you would share the data. With micrographs or 2D NMR spectra it can be large.
- Work that you haven't saved is kept in your browser, on this computer, and offered when you open the page again. It is thrown away once you save the work to a file, and otherwise when the page is next opened after more than a week. On a computer that others use, press "Keep no copies here" in the message that comes with the first copy, or "Throw all of it away and keep no copies here" where work is offered. Both also remove the styles and the ways to read tables that are kept in this browser. To stop the copies alone, untick "Keep unsaved work in this browser" under "Resolution and unsaved work". This is a safety net and no archive: clearing the browser's data removes it, so save what matters.
