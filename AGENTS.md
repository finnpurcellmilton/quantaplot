# For people and AI agents who change this program

Chemists use Quantaplot, and a chemist looks after it. So say in words that a chemist can check what a change does to the answers. How to report a problem or to propose a change stands in [CONTRIBUTING.md](CONTRIBUTING.md).

## Where things are

| Folder | What is in it | What it may use |
| --- | --- | --- |
| `src/core` | The science and the drawing. It knows no page | itself, and a few helpers of `readers` |
| `src/readers` | From a file to traces, pictures or crystals | `core` |
| `src/ui` | The page | everything |
| `src/example*.ts` | Simulated data, for the page, the tests and `validation` | `core`, `readers` |
| `tests` | Unit tests. `make*.ts` write files as instruments do, with made-up data | |
| `validation` | Measurements of data with a known answer, and how far they may be out | |
| `src/ui/keeper.js` | Opens the page without the internet. The build adds the list of files to it, so it works only in the built page | |
| `scripts/smoke.mjs` | The browser check. It drives the built page in Chrome, in lanes that run side by side | |
| `scripts/pictures.mjs` | Makes the pictures of the guide from the built page. Each has an entry of its own there | |
| `docs` | The guide | |

The way of a measurement: a file, `openFile` (`readers/index.ts`), a `Trace` (`core/trace.ts`), a function in `core` that gives a `Report` (`core/working.ts`), and a `ToolPanel` (`ui/panel.ts`) that shows it. A `Report` has the results, the steps of the working, the reasons for doubt, the sources, and the sentences for a paper.

## Rules of the house

1. **The page never leaves data out, changes them or guesses silently.** It marks what it doubts, says so, and lets the user decide. No number is better than a wrong one, and the page says why there is none.
2. **What the page says is short, plain British English** for a chemist or a student: what is the matter, what it does to the number, what to do. No jargon of programmers, no exclamation marks, no em dashes. Comments in the code are the same, and say why.
3. **Keep it small.** Small functions, no classes, no new packages. Change a rule sooner than add a switch.
4. **Work that was saved with an earlier version opens as before.** If its numbers change, the page or `CHANGELOG.md` says so.
5. **No real files, and no names of people or of their samples.** Tests make their own data.
6. **Nothing is loaded from another site.** The browser check fails if something is.

## The words of the page

The term of the textbook and of the instrument's software comes first, and plain words after it where they help, as in "Preferred orientation (every line with an intensity of its own)". The same term stands on the button, in the answer, in the text for Word and in the guide.

| Say | For | Not |
| --- | --- | --- |
| automatic, with the reason in brackets | what the program chooses | to suit, what is usual |
| subtract | a baseline, a background, a blank, a solvent | take off |
| remove | spikes, scattered light | take out |
| invert | a change of sign | turn over |
| calculate | a number that the program makes | work out |
| separate | peaks or steps that overlap | part |
| reading | a measured value | data point |
| style | how a figure looks, chosen or saved | look |
| legend, stacked | parts of a figure | key, moved apart |
| detector voltage, g-factor | circular dichroism | HT voltage, g-value |
| FID, integral, multiplicity, non-uniform sampling | NMR | recorded signal, area, pattern, sparse sampling |
| exothermic, endothermic, enthalpy | thermal analysis | heat that is set free or taken up |
| crystallite size, microstrain | diffraction | size of the crystals, strain |
| background, substrate | pictures from an AFM | ground |

`tests/names.test.ts` fails when one of the old words comes back, and when a message sends the user to a name that isn't on the page.

## What is easy to get wrong

- **Never change the numbers of a trace in place.** Make new arrays. Undo, the drafts and many stores of results know data by their arrays.
- **All that an answer depends on has to be in `state` of its `ToolPanel`.** A measurement is kept as its tool, the settings of that and its traces, never as numbers. It is made again when it is needed.
- **A reason to doubt a number goes into `cautions` of its `Report`.** From there it gets to the page, the table over many files, the text for the paper and what is copied.
- **Ask `doneOf(t)` what was done to a trace** (`core/prepare.ts`). `t.prep` is only what was asked for, and `leftOf(t)` says why some of that couldn't be done.
- **What draws a panel reads its settings with `val(id)` and `on(id)`** (`ui/now.ts`), not with `input(id).value`. Panels that aren't on the screen are drawn too (`each` in `ui/panels.ts`), and lend their settings only to those two.
- **A new setting of the figure** goes into `OWN_CONTROLS` or `SHARED_CONTROLS`, and into `NEWER` (`ui/now.ts`). The lane `settings` finds one that is lost somewhere, and the comment above it says where to look.
- **The page has several shapes,** from a phone to four columns on a wide screen. All of them are at the end of `ui/style.css`, each with the width that it begins at. Look at a new part in each of them, and in the dark. A table has to fit the narrowest too. `stacked` (`ui/dom.ts`) puts one column of it below another where it doesn't.
- **A class in `ui/style.css` that a rule names without a place,** such as `.strip`, holds for the whole page. Look for the word in `ui` before you give it to something new.
- **Names of traces in a menu are shortened** to what tells them apart, by `options` (`ui/panel.ts`). A result, a table or a bar chart takes `wholeNames`, or two samples look like repeats.
- **The space between the columns of a table** is one variable in `ui/style.css`, --gap. Each table has as much as it has room for at each width, as numbers that nearly touch are read wrongly.
- **A new part of the page** that shows something of the traces goes into the list in `update` (`ui/list.ts`). Most of the page is drawn anew after each change, and `ui/leaving.ts` gives the keyboard back to the control that it was in. It knows that by its words, so controls that look alike need a `dataset.key` or an `aria-label` each.
- **A new kind of thing in a drawing** has to be known in `core/pdf.ts` too, or no PDF can be made of it.
- **Don't catch an error that you didn't expect.** `ui/mistakes.ts` tells the user about it, and the browser check fails on it, as it should.

## Recipes

**A solvent, a reference dye or another constant.** Change the table, such as `SOLVENTS` or `STANDARDS` in `core/yield.ts`, and name the source in the comment above it. Then `npm run constants` writes `tests/constants.txt` anew. Without that a test fails, so that no number changes by mistake. The test can't tell whether the new number is right, so have somebody compare it with the source.

**A file format.**
1. A new file in `readers` with two functions: one that knows the format by its first lines, and says yes to nothing else, and one that reads it. `readers/lvm.ts` is a good model.
2. One line in `readAny` (`readers/index.ts`), before `readParts`, which takes any table of numbers.
3. A test with a file that the test makes, also one that is cut off or has a gap.
4. A row in `docs/files.md`, and one in `docs/formats.md`, which says how many real files were tried and what they were compared with.

**A measuring tool.** `core/device.ts` and `ui/device.ts`, for solar cells, are a small and complete example.
1. In `core`, a function that gives a `Report`. New sources go into `core/sources.ts`.
2. In `ui`, a `ToolPanel`.
3. In `ui/measure.ts`: `Tool`, `TOOLS`, `Own`, `own`, and `usable`, which says for which data it is offered. Then the sets that it belongs to: `ASIDE` if it only writes on the figure, `ONE` if it measures one trace, `TOLD`, `PLACES`.
4. `OWN_PLOT` in `ui/scale.ts` if it draws a plot of its own, and `SAME` in `ui/many.ts` if many files need the same choices.
5. If it is for some fields only, a line in `FOR` in `ui/areas.ts`. It then stands under "More tools" until somebody ticks that field, or until the data ask for it (`asked`). Nothing may be out of reach, and no number may depend on what is ticked.
6. An icon, 20 by 20 in lines of 1.5, in `ui/icons`, and its rule in `ui/icons.css`. `tests/icons.test.ts` fails without it.
7. A unit test, a case in `validation/cases`, a lane or a part of one in `scripts/smoke.mjs`, and a section in `docs`.

**A kind of data or a unit.** Begin with `Kind` or `XUnit` in `core/types.ts`. The type check then names some of the places, but not all. Search for a kind that is like yours, such as `"tga"`, and look at each place.

## Before you finish

| Command | What it checks | It takes |
| --- | --- | --- |
| `npx tsc --noEmit` | the types | seconds |
| `npx vitest run tests/yields.test.ts` | one file of unit tests | seconds |
| `npm test` | all of them | a few minutes |
| `npm run validate -- yields` | one set of known answers | up to a minute or two |
| `npm run build`, then `LANES=panels,saving npm run smoke` | some lanes of the browser check | up to a minute each |
| `npm run smoke` | all of them | a few minutes |

- **Every fix has a test that fails without it.** See it fail once.
- **The sums in the working have to add up**, as a reader with a calculator would do them. `wrongSums` (`tests/sums.ts`) does all those in a text again, and the lane `kept` does so for every tool.
- A lane gets the list of its errors as its parameter, for one that makes an error on purpose. One that stops is counted as failed, and the others go on.
- On GitHub, some lanes also run in WebKit, which Safari is made of, and in Firefox (`ENGINE` in `scripts/smoke.mjs`). What fails there is only a warning.
- If the page changes where a picture of the guide shows it, and before every release, make the pictures again: `npm run build`, then `npm run pictures`, which takes a few minutes, or `npm run pictures -- dots series` for some. Look at each one that changed, and at the text beside it.
- If a number on the page changes, `CHANGELOG.md` says so under **Corrected**, with what the reader has to look at again.
