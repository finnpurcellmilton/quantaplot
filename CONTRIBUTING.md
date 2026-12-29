# Helping with Quantaplot

You don't have to write code to help. A wrong number that you report, or a file that doesn't open, is worth as much.

## Report a problem

[Open an issue](https://github.com/finnpurcellmilton/quantaplot/issues/new/choose) and say:

- which version you used (it stands at the end of the methods text, and from 0.31.0 also at the top of the page),
- what you did, what you got, and what you expected,
- for a wrong number, where the right one comes from: other software, a certificate, or a sum by hand.

**Issues are public.** Don't attach unpublished data, or files that name a person or a sample you can't share. Instrument files often hold the operator's name. If you can't share the file, say which instrument and which software wrote it.

## Send a sample file

Most readers were written without documents from the makers, so real files matter. They are most useful with an export of the same measurement as text, because the two can then be compared number by number. Please send only files that you are free to make public.

## Change the code

```bash
npm install
npm run dev       # work on it
npm test          # unit tests
npm run validate  # measure data with known answers
npm run build     # make the page in dist/
npm run smoke     # drive the built page in Chrome
npm run pictures  # make the pictures in docs/ from the built page
```

It needs [Node](https://nodejs.org) 24 or later. `src/core` has the science and the drawing, with no browser code. `src/readers` turns files into spectra and pictures. `src/ui` is the page. [AGENTS.md](AGENTS.md) says more about how it is built, how to add something, and what is easy to get wrong. It is for people as much as for AI agents.

For anything larger than a small fix, open an issue first, so that we can agree on it. A pull request should have:

- **a test that fails without the change.** Use made-up data, not a file from your lab.
- **for a new measurement,** a source for the method, the working shown on the page, and a check against data with a known answer in `validation/`.
- **a line in `CHANGELOG.md`.** If an earlier version gave wrong numbers, it goes under "Corrected".

You may use an AI tool, as this project does. Say so in the pull request, and check the result yourself.

## What to expect

One person looks after Quantaplot beside a full-time job. Wrong numbers come first, then files that don't open, then new features. An answer can take a week or two.

By contributing you agree that your work is released under the [MIT licence](LICENSE).
