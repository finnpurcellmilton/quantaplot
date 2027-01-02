# Your first day

[Guide](README.md) · [How do I …?](how-do-i.md) · [Open Quantaplot](https://finnpurcellmilton.github.io/quantaplot/)

For anyone who begins to record spectra in a lab. You make a figure, measure a peak and a quantum yield, save it all, and compare a series of samples. The practice files are simulated, so the right answers are known and you can see whether you got them. After that come [your own files](#your-own-files), and [what to check before you hand in a number](#before-you-hand-in-a-number).

Names in **bold** are what you read on the page.

## 1. Get the practice files

[Download the practice files](https://github.com/finnpurcellmilton/quantaplot/raw/main/docs/practice-files.zip) and unpack them. On Windows, right-click the file and choose "Extract All…".

You get four spectra, of a solution of quantum dots and of a dye to compare it with, and a folder "Heating" with the emission of six more samples.

## 2. Open four spectra

1. [Open Quantaplot](https://finnpurcellmilton.github.io/quantaplot/). There is nothing to install, and your files stay on your computer.
2. Press **Open files** and choose the four spectra. Dropping them on the page works too.
3. Look at the list on the left. Under each name stands what was measured: two spectra are **Absorption** and two are **Emission**. If this is ever wrong for a file of your own, change it there first, because the tools go by it.

The dye absorbs in a band near 530 nm. The dots have no band. They absorb more and more towards the blue, as many kinds of quantum dots do. Two tools for such samples are under **More tools**. **Dot size** needs a band and **Band gap** a straight edge, so neither gives a number here. That is no mistake of yours. [What to use instead](five-weeks.md#2-see-where-the-dots-begin-to-absorb).

All four reach the same height, although nobody made them equally strong. The line under the figure says why: **Normalised, because these traces are in different units.** You can compare the shapes and places of these bands, but not their heights.

## 3. Change the figure

- Drag across the figure to zoom in. Double-click it to see everything again.
- Click a name in the list to change it. For a subscript, write `CuInS_{2}`.
- The size of the figure, its text and its colours are under **Settings**. On a wide screen the settings stand beside the tools, without a tab.
- **Undo** takes back any step, so you can try things.

## 4. Measure a peak

1. Under **Tools**, press **Peaks**.
2. Next to **Trace**, choose "Dots emission".

The peak is at 613 nm, and it is 103 nm wide at half its height (**FWHM**, the full width at half maximum).

Read the lines under **Working**. They show how each number was found, with the values put in. Check one of them with a calculator. Do this now and then with your own data as well: it is how you find out what a number means.

One thing looks wrong there and isn't. The peak is at 2.00 eV, but 1239.84 / 613 gives 2.02. A step of 1 nm is a bigger step in energy in the blue than in the red, so a broad emission band has its top at another place when it is plotted against energy. The last lines of the working say how far apart the two are.

## 5. Measure a quantum yield

The quantum yield says how many photons come out for each one that is absorbed. You find it by comparing your sample with a dye whose quantum yield is known.

1. Press **Quantum yield**.
2. Type `480` under **Excitation (nm)**. That is the light that both solutions were lit with.
3. Under **Sample**, choose the solvent **Water** and the emission "Dots emission". The absorbance is then taken from "Dots absorption", because its name says that it is the same sample.
4. Under **Reference**, choose **Rhodamine 6G in ethanol** and the emission "Rhodamine 6G emission".

Scroll down in that column to the answer. You should get 32%, which is the value that these files were made with.

Now type `470` under **Excitation (nm)**. The answer becomes 12%, because both absorbances are now read at the wrong place. There is no warning, because these files don't say which light was used, and nobody could see later that this number is wrong. So write the excitation wavelength, the slits and the solvent into your lab book while you measure. Then type `480` again.

![The practice files on the page: the four spectra on the left, and beside them the form for the quantum yield, with the answer 32% and its working](first-day-yield.png)

Press **Add it to the methods text** under the answer. It goes into the text that you save in the next step.

## 6. Save it

Open **Save**, beside **Tools** and **Settings**.

- **Save the work** gives you one file with the figure, its readings, your settings and your measurements. Open it in Quantaplot to go on. Always keep this one.
- **PNG** is for Word and PowerPoint. **PDF** and **SVG** stay sharp at any size.
- **Caption and methods for Word** opens a text about your figure, with the quantum yield in it. What your files don't say, such as the instrument, is left as a yellow gap. Fill in every gap. If you don't know what belongs there, ask, and don't just delete it. A yellow "[Check: ...]" behind a number says what may be wrong with it. Look into it first, and then delete the note.

## 7. Compare a series

The files in "Heating" are samples that were heated for 10 to 60 minutes.

1. Press **Remove all**, then **Open files**, and choose the six files.
2. Press **Peaks**, and under the answer **Do the same for many files**. A table opens with one line for each sample.
3. The table says **1 needs a look.** It is "Dots 40 min". Its top is flat, because more light fell on the detector than it can measure. The peak could be anywhere in the flat part, so its number is no use. With a real sample you would measure again with narrower slits. Here, untick it under **Counts**.

   ![The six emission spectra of the folder "Heating", one of them with a flat top, and the table beside them, which says why that one can't be used](first-day-series.png)

4. Under the table, press **Use the 5 counted samples in Series**. Under **Take from each** choose **The position of the band**, and under **The points follow** choose **Only the points**. The times were read from the names of the files. The box beside "Dots 40 min" is empty, so it is left out.

The band moves from 588 to 628 nm, and more slowly the longer the samples were heated.

It pays to name your files like this, with the number and its unit, such as "Dots 10 min" or "Dye 2 uM". Put a letter for the batch behind it, as in "Dots 10 min b", and repeats become one point with an error bar. [More on names](five-weeks.md#1-name-your-files).

## Your own files

Many instruments save files that Quantaplot opens directly, such as `.sp` from PerkinElmer, `.dsw` from Cary and `.jws` from JASCO. [All of them are listed here](files.md). If yours isn't there, or doesn't open, export the spectrum as text from the program of the instrument.

- From Shimadzu's programs, text exports open with their names and settings. For fluorescence, export the readings that are called "CorrectionData". They are corrected for the lamp and the detector, and those called "RawData" are not.
- If a table opens wrongly, press **Look** beside the trace and then **How it was read**. You see the lines of the file and can say what they mean. This is remembered for the next file of the same kind.
- Keep the files of the instrument as they are. Quantaplot never changes them.

### Recording spectra for a quantum yield

No program can repair these afterwards.

- Record the sample, the dye and the solvent in the same way: the same excitation wavelength, the same slits, and the same sensitivity of the detector. Choose the sensitivity yourself, because "Auto" may choose another one for each sample.
- Keep the absorbance below 0.1 at the excitation wavelength, in a cell of 1 cm. Above that, the front of the cell takes light away from the rest.
- Choose a dye that shines in a similar colour, and excite it where its value holds. For rhodamine 6G in ethanol that is from 470 to 510 nm. Quantaplot tells you if you are outside.
- Begin the emission scan at least 10 nm above the excitation, and go on until no more light comes. The practice files were lit at 480 nm and recorded from 490 to 850 nm. Green dots can shine before the scan begins. The yield is then a little too low, and the page says so. [What to do about it](five-weeks.md#the-green-dots).
- Record the absorbance from 800 nm down to 350 nm. At 800 nm most dots absorb nothing, so what is left there is usually light that the particles scatter. It makes the yield too low, and a blank doesn't remove it. [What to do about it](five-weeks.md#the-cloudy-batch).
- Stay well below the limit of the detector. A flat top can't be used.
- Record the solvent alone, once for absorbance and once for emission, and subtract it under **Prepare the data**.
- Give both spectra of a sample the same name, such as "Dots 2 h emission" and "Dots 2 h absorption". Then you can measure one yield, press **Do the same for many files**, and get [a table of all samples](many.md#quantum-yields-of-many-samples).

## Before you hand in a number

1. Look at the spectrum, not only at the table. Is the band really there? Is it whole?
2. Read what stands under the answer. Doubts are written there in words.
3. Follow the working, and check one line with a calculator.
4. Repeat it. Make and measure at least three samples, and give the mean and the standard deviation. The table for many files calculates them when you tick **They are repeats, so add the mean and standard deviation**. Do that only if every line that counts there is a repeat of the same sample. If there are several kinds, [plot the number against what you changed](five-weeks.md#4-plot-a-number-against-what-you-changed), which takes the mean of each.
5. Give only the digits you can trust. If three samples gave 30, 32 and 35%, the answer is 32 ± 3%, however many digits the page shows.
6. Say how you got it. The methods text names the dye, its quantum yield, the equation and the version of the program.
7. Keep three things together: the files of the instrument, the saved work, and the page of your lab book.

## When you are stuck

- **Help**, at the top of the page, opens the part of this guide that fits what is plotted.
- Ask the person who supervises you, and bring the saved work. They can open it and see every step.
- If the program does something wrong, tell me with **Report a problem**. Everyone can read what you write there, so leave out names and results that aren't published.

Next: [five weeks with quantum dots](five-weeks.md), with practice files for a longer project: many quantum yields, two kinds of samples in one figure, fading, quenching, a calibration line and infrared. Or [making a figure](figures.md), [many files at once](many.md) and [everything about spectra](spectra.md).
