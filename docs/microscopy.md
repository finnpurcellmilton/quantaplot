# Electron micrographs, AFM images and EDX

[Guide](README.md) · [How do I …?](how-do-i.md) · [Open Quantaplot](https://finnpurcellmilton.github.io/quantaplot/)

## Electron micrographs and EDX

- **Puts micrographs in figures.** TEM, STEM and SEM pictures open with the scale that is in the file, and get a scale bar in the emptiest corner. For a PNG or a scan, draw along the bar that is printed on it. Change the brightness and contrast, zoom to a part, and put pictures, histograms and spectra side by side as panels.

![A simulated micrograph of nanoparticles with an outline around each and a scale bar. Beside it are the choices for the search, and the mean and median diameter](micrographs.png)

- **Particle sizes.** It finds the particles, cuts touching ones apart, and outlines each. In crowded or grainy pictures, such as those of quantum dots at high magnification, it looks for roundish particles one by one. Click to remove a wrong one or add one that was missed. What was seen and not counted has a dashed circle, with the reason. You get the mean and standard deviation, the median, and a histogram with a normal or log-normal curve, from one picture or several together. Choose the colour of its columns, for example the one that the sample has in the other panels. Length and width are there for rods.
- **Distances and line profiles.** Draw a line to measure along it, or to plot the brightness. If there are fringes, you get their spacing.
- **Lattice spacings.** From the Fourier transform of a high-resolution picture or from a diffraction pattern, as spots with the angles between them, or as rings, whose radial average can be plotted. They are compared with 65 crystals from the [Crystallography Open Database](https://www.crystallography.net) and the literature, or with a cell that you type in, and the planes are named on the figure.
- **Elements.** Peaks in an EDX spectrum are compared with the [X-ray lines of the elements (Elam, Ravel and Sieber, 2002)](https://doi.org/10.1016/S0969-806X(01)00227-4). Tick the elements that you expect, and their lines are named on the figure.

![A simulated dot at high resolution: the spots of its Fourier transform with their spacings, and the crystals that fit them](lattice.png)

## AFM images

![A figure of four panels from simulated data: an AFM image of flakes with a bar of colours for the heights, the profile of a line over the edge of one with a step of 0.909 nm, an image of particles with outlines, and the histogram of their heights](afm.png)

Open the files of Bruker, Asylum Research, JPK, Nanosurf, NT-MDT, Nanonis, WSxM and Gwyddion as they are. You see the heights first, and can open the other channels, such as phase, beside them.

- **Level.** The tilt (a plane) is subtracted when a file opens. Flakes and particles don't pull on it, because Quantaplot looks for the background between them. If the background is still bent or the scan lines jump, it tells you, and one click corrects that. You can also choose a 2nd or 3rd order and flatten the lines yourself, mark the parts that are flat, and go back to the values as they were recorded.
- **Step heights.** Draw a line over an edge to get the thickness of a flake or the depth of a groove, with an error.
- **Particle heights.** The tip makes particles look wider than they are, but not higher. So Quantaplot gives the height of each one above the substrate around it, with a histogram.
- **Roughness.** Sq (also called RMS), Sa and more, for the whole image or for a box that you draw. The levels of a layered sample are shown as peaks in the distribution of heights.
- **Colours.** A bar beside the image says which colour stands for which height. Type in the lowest and highest value, or give several images the same colours so that they can be compared.
- **Images from a scanning tunnelling microscope** (Nanonis) open too.

## Good to know

### Electron micrographs

- The scale in a microscope's files is often a few percent off, and always in the same direction. Check it with a known lattice or grating before you compare sizes with those of others.
- The rim of a round particle is thin and faint, so where its edge is depends on its shape. Quantaplot reads the shape from how the edges fade. In small or blurred pictures it can't, and says how uncertain that makes the sizes. If you know whether the particles are round or flat, choose it.
- Piles and overlapping particles need a person. Look at the outlines before you use the numbers.
- In crowded or grainy micrographs, trust the mean diameter more than the spread. A single outline is typically 10 to 15% too large or too small there. This hardly changes the mean, but makes the standard deviation larger than it is, and the page says by about how much.
- To check the outlines, choose Distances and draw lines across 20 or more particles, large and small ones as they come. The report on the particles then compares each outline with its line, and says how far they are apart. The spread of the lines is the better one.
- A picture with thousands of particles can take a minute or more. The page goes on working meanwhile, and "Stop" ends the search. Particles that are less than about 15 pixels across often run together where they crowd. A higher magnification helps more than any setting.
- The Fourier transform is taken of a square of up to 2048 pixels. In larger pictures you choose which part.
- Several crystals often fit the same spacings. Choose the one that your sample can be, and don't take the list as proof.
- The elements tool suggests what could give each peak. It gives no amounts, and some elements share lines. Copper and carbon usually come from the grid.
- For a picture from a Hitachi or JEOL microscope, open the `.txt` file that was saved with it at the same time.

### AFM images

- An AFM's height scale is only as good as its last calibration, and errors of a few percent are common. Measure a step or grating of known height now and then.
- Take the size of round particles from their height in an AFM image, never from their width. The tip adds 5 to 20 nm to the width.
- The first layer of a flake often measures 0.3 to 1 nm more than its thickness, because water lies under it. Steps from one layer to the next don't have this error.
- Compare the roughness of two AFM images only if they are of the same size and have the same number of points.
- Flattening line by line can put a line at the wrong height if a flake covers nearly all of it. Look for streaks beside wide things.
- Force curves can't be opened yet, and neither can AFM files in HDF5 (`.nhf`, `.h5-jpk`, `.ardf`). Save those images as `.gwy` with [Gwyddion](https://gwyddion.net), which is free.
