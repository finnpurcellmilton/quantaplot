# OpenReadout, WebAssembly build

These files are an unmodified copy of [OpenReadout](https://github.com/openreadout/openreadout) 0.5.0, used under the MIT licence (`LICENSE-MIT`). They read most of the instrument formats that Quantaplot opens.

The WebAssembly package is not on npm yet, so `index.js` and `pkg/` were taken from the project's own demo page, <https://openreadout.github.io/openreadout/demo/>, on 22 December 2026. Their SHA-256, which `tests/release.test.ts` compares:

```
45297631682966d0ae5d06a3ede28933ab2ce6262ddc8cdc8d755b5babc43b21  index.js
df2d015130e14c777874e62b6a725f2a94e70afb3b71373efcb1b23d4e626235  pkg/openreadout.js
4ed48c26577e843658b1beec33b1a9a12154fad90025d30ae51b6646e874fb5f  pkg/openreadout_bg.wasm
```

Notices for the code and fonts inside it are in `NOTICE` and `THIRD-PARTY-NOTICES.md`.

## A newer version

1. Read [what has changed](https://github.com/openreadout/openreadout/blob/main/CHANGELOG.md). It may read a format by itself now that `src/readers` has a reader for.
2. Replace `index.js` and `pkg/`: from npm if `openreadout-wasm` is there by then, or else from the demo page. Take the licences and notices from the tag of that version.
3. Change the version, the day and the sums above. `sha256sum index.js pkg/*` in this folder prints them as they stand here.
4. Run `npm test`, `npm run build` and `npm run smoke`. The tests open files through it (`tests/engine.ts`), and the browser check loads it as the page does.
5. Open real files with it, as the tests have only made-up ones. With `QUANTAPLOT_PAIRS`, `npm test` compares files of your instrument with their exports as text (see the main [README](../../../README.md)).
