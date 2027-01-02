# Five weeks with quantum dots

[Guide](README.md) · [How do I …?](how-do-i.md) · [Open Quantaplot](https://finnpurcellmilton.github.io/quantaplot/)

For a project in which you make quantum dots and find out how brightly they shine, how long they last and what is bound to them. There is one part for each measurement, and you can take them in any order. Do [your first day](first-day.md) before them. It shows how to open files, measure a quantum yield and save your work.

[Download the practice files](https://github.com/finnpurcellmilton/quantaplot/raw/main/docs/practice-weeks.zip) and unpack them. They are simulated, so the right answers are known. Go through a part with them, and then do the same with your own samples. Before each new part, save your work and press **Remove all**.

Names in **bold** are what you read on the page.

| Part | Practice files |
| --- | --- |
| [1. Name your files](#1-name-your-files) | |
| [2. See where the dots begin to absorb](#2-see-where-the-dots-begin-to-absorb) | "Zinc" |
| [3. Measure many quantum yields](#3-measure-many-quantum-yields) | "Zinc" |
| [4. Plot a number against what you changed](#4-plot-a-number-against-what-you-changed) | "Zinc" |
| [5. Find out how fast they fade](#5-find-out-how-fast-they-fade) | "Stability" |
| [6. Quench them](#6-quench-them) | "Quenching" |
| [7. Read an amount from a calibration line](#7-read-an-amount-from-a-calibration-line) | "Calibration.csv" |
| [8. See what is bound to them](#8-see-what-is-bound-to-them) | "Infrared" |
| [9. Write it up](#9-write-it-up) | |

## 1. Name your files

Quantaplot reads two things in the names: which spectra are of the same sample, and what you changed from one sample to the next. Good names save you typing, and mix-ups.

- Write the amount with its unit, such as "Dots Zn 20%", "Coated 24 h" or "Dots 4 mM".
- Put a letter for the batch right behind it: "Dots Zn 20% b". Then a, b and c count as repeats of one sample.
- Give the absorption and the emission of a sample the same name, and keep them in two folders. If you want to write which one it is, put that word in front, as in "Emission Dots Zn 20% b".
- Write the rest the same way every time. "Coated 2 h" and "Shell 5 h" are taken for two kinds of dots.

If your spectra have other names already, click a name in the list on the page and change it.

## 2. See where the dots begin to absorb

Open all twenty files of the folder "Zinc". They are three kinds of dots, made with 0, 20 and 40% zinc, in three batches each, and a dye, rhodamine 6G. Each has an absorption and an emission spectrum.

1. Under **Tools**, open **More tools** and tick **Quantum dots**. The tools for them then stand with the others, also on your next visit. Press **Band gap** and choose "Dots Zn 0% a" next to **Trace**.
2. There is no number, only a dash, because this spectrum has no straight edge. That is the right answer. Many small dots have none, and a line drawn along such a curve can give almost any value.
3. What you get instead is the **Absorption onset**, 2.31 eV. It is where the absorbance reaches 5% of its value at 350 nm.
4. Press **Do the same for many files**. The onset is at 2.31 eV without zinc, 2.41 eV with 20% and 2.51 eV with 40%. More zinc moves it to the blue.

One batch doesn't fit: "Dots Zn 20% b" gives 2.30 eV. This solution is cloudy, and the next part puts that right. The dye is in the table too. Untick it under **Counts**.

An onset compares samples that were measured in the same way. It isn't a band gap, so don't call it one in your report. Your own scan has to go from 800 nm down to 350 nm, in a solvent that absorbs nothing there.

## 3. Measure many quantum yields

Use the same files.

1. Measure the yield of "Dots Zn 0% a" as on your first day. Type `480` under **Excitation (nm)**, and choose **Water** and **Rhodamine 6G in ethanol**. You should get 19%.
2. Press **Do the same for many files**. A second table opens under the one for the onsets, with the heading **Emission** and a line for each of the nine samples. The absorbance is read from the absorption spectrum of the same name.
3. Read the remarks. Four samples have one: a cloudy batch, and the three with 40% zinc.

### The cloudy batch

"Dots Zn 20% b" still seems to absorb at 800 nm, where these dots absorb nothing. That is light which the particles scatter out of the beam. It makes the absorbance too high and the yield too low: 20%, when the other two batches have 32 and 36%. The last column of the table says what the yield would be without this light, 35%. On a small screen, scroll the table to the right to see it. Subtracting a blank doesn't help, because it is the dots themselves that scatter. Subtract the light itself instead:

1. Open **Prepare the data**, and choose **Every plotted trace (20)** next to **Trace**.
2. Next to **Subtract a baseline**, choose **Scattered light, a power of the wavelength**. Both tables are calculated again, and this batch now has 35%.
3. The yellow notes say how much was subtracted: 33% of the absorbance of the cloudy batch, and at most 2% of the others.

### The green dots

With 40% zinc the dots are green, and their emission begins before the scan does. What lies below 490 nm isn't counted, so these yields come out a little too low, here by about one part in twenty. The page can't bring back light that nobody recorded.

Leave **Subtract a straight line between the ends of the range** without a tick. It takes this light for background, and 26% would become 11%.

If your own dots are green, excite them and the dye at 470 nm, and begin both scans at 480 nm. Rhodamine 6G can be excited from 470 to 510 nm.

### What you should get

| Zinc | Quantum yields of a, b and c | The files were made with |
| --- | --- | --- |
| 0% | 19.0, 20.8, 19.9% | 19, 21, 20% |
| 20% | 32.8, 34.9, 36.9% | 33, 35, 37% |
| 40% | 25.8, 28.7, 28.5% | 27, 30, 30% |

Don't tick **They are repeats, so add the mean and standard deviation** here. That takes the mean of the whole table, and these are three kinds of dots. The next part does it for each kind.

## 4. Plot a number against what you changed

1. Under the table with the yields, choose **Quantum yield (%)** next to **Bar chart of**. Then press **or plot it against concentration**.
2. The plot is in a tab of its own, **Other**, above the figure. The three batches of each kind are one point there, with their standard deviation: 19.9 ± 0.9, 34.9 ± 2.1 and 27.7 ± 1.6%.

You can plot any number like this, also one from Excel. Make three columns with the titles `Zinc (%)`, `Quantum yield (%)` and `SD`, copy the cells, and paste them onto the page. The third column becomes the error bars.

## 5. Find out how fast they fade

Open the twelve files of the folder "Stability". They hold the emission of bare dots and of dots with a coat, after 0 to 48 hours.

1. Press **Series**. The times are read from the names. So are the two kinds of dots, and each is drawn by itself.
2. Next to **Take from each**, choose **The area under it**. The height at one wavelength would mislead you if the band moves while the dots fade.
3. Next to **Which samples**, choose **Bare (6)**. The page fits a **Reaction rate**. The bare dots lose half of their light in 11.5 h.
4. Now choose **Coated (6)**. The half-life is 58 h, but the page warns you: after 48 h, more than half of the light was still there. So write "about 60 h", or measure for longer.

For a figure of both, choose **Both kinds, each by itself**, and press **Keep the points as a trace**. They go into the tab **Other**. There, under **Settings**, choose **To the highest point in view** next to **Normalise**, and both kinds start at 1. After 48 h the bare dots have 6% of their light left, and the coated ones 56%.

Real dots often fade fast at first and slowly later. If your points don't lie on the curve, don't give a half-life. Say how much light is left after a certain time.

## 6. Quench them

Open the six files of the folder "Quenching". They hold the emission of dots with 0 to 8 mM of a quencher.

1. Press **Series**, and choose **The area under it** next to **Take from each**.
2. The page fits **Stern–Volmer quenching** by itself, because the light falls as something is added. The constant K<sub>SV</sub> is 150 M⁻¹, and half of the light is gone at 6.7 mM.

The amounts in your names have to be those in the cell, after mixing. When you add a solution to the cell, you also dilute the dots. Correct each spectrum for that with **Multiply by**, under **Prepare the data**.

## 7. Read an amount from a calibration line

Open "Calibration.csv". It holds the absorbance of a dye at 0 to 10 μM, in a cell of 1 cm.

1. Press **Series**. A straight line goes through the points.
2. Type `River: 0.418 0.421` into **Values of unknown samples**, and tick **Take repeats of an unknown sample together**. The river has 5.08 ± 0.04 μM.
3. **Path length (cm)** is 1, which is right for this cell. So the slope gives the absorption coefficient, 82000 ± 400 M⁻¹ cm⁻¹. For another cell, change the 1 first.

A line holds only between its first and its last point. If a sample lies above it, dilute it and measure it again.

## 8. See what is bound to them

Open the two files of the folder "Infrared". One is a ligand by itself, with a thiol at one end and an acid at the other. The other is the dots with this ligand, after they were washed.

Press **Peaks**. You get a list of the bands, as papers print it. Choose the other spectrum next to **Trace**, and compare the two:

| Bond | Ligand | Dots with ligand | What it says |
| --- | --- | --- | --- |
| S–H | 2570 cm⁻¹ | none | The sulfur has lost its hydrogen, as it does when it binds to a metal |
| C=O of an acid | 1705 cm⁻¹ | none | No free acid is left |
| COO⁻ | none | 1560 and 1402 cm⁻¹ | The acid has lost its proton |

To put one spectrum above the other, tick **Stack the traces** under **Settings**.

With your own dots, look out for three things:

- Wash them first. Ligand that is only lying between the dots has the bands of the free ligand.
- The band of S–H is weak. You can call it gone only if the other bands of the ligand are strong in the same spectrum.
- Bands near 2350 cm⁻¹ usually come from CO₂ in the air. The page marks them.

## 9. Write it up

- Use **Save the work** after each part, with a name that says which part it is. You can go on from there months later.
- **Copy the table** takes the table of many samples into Word or Excel.
- **+ Add a panel** puts several plots into one figure.
- **Caption and methods for Word** describes the figure, and each measurement for which you pressed **Add it to the methods text**.
- Before you hand in a number, go through [this list](first-day.md#before-you-hand-in-a-number).
