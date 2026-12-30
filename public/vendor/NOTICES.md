# What Quantaplot has from others

Quantaplot is under the [MIT licence](https://github.com/finnpurcellmilton/quantaplot/blob/main/LICENSE). What is listed here stays under the licence of those who made it.

## Programs and fonts

- **OpenReadout**, in `openreadout/`: MIT licence, in `openreadout/LICENSE-MIT`. The notices of the code inside it are in `openreadout/NOTICE` and `openreadout/THIRD-PARTY-NOTICES.md`.
- **OpenChemLib**, which is built into the page: BSD licence, in `openchemlib/LICENSE`.
- **Liberation Sans** 2.1.5, in `liberation/`: SIL Open Font License, in `liberation/LICENSE`.
- **Inter** 4.001 and **Newsreader** 1.003, the letters of the page, cut down to the characters that it needs: SIL Open Font License, in `inter/LICENSE` and `newsreader/LICENSE`.

## Tables of numbers

- **GEMMI** (https://github.com/project-gemmi/gemmi), copyright 2019-2020 Global Phasing Ltd.: the factors in `src/core/scattering.ts`, which say how strongly atoms scatter X-rays and electrons. They are under the Mozilla Public License 2.0, which is at https://mozilla.org/MPL/2.0/.
- **ColorBrewer** (https://colorbrewer2.org), copyright (c) 2002 Cynthia Brewer, Mark Harrower, and The Pennsylvania State University: the scales "blues" and "redblue" in `src/core/scales.ts`. They are under the Apache License 2.0, which is at http://www.apache.org/licenses/LICENSE-2.0. This product includes color specifications and designs developed by Cynthia Brewer (http://colorbrewer.org/).
- **Matplotlib** (https://matplotlib.org), copyright (c) 2012- Matplotlib Development Team; All Rights Reserved: the scales "viridis", "inferno", "cividis" and "turbo" in `src/core/scales.ts`, which are some of its colours at even steps. Its licence is at https://matplotlib.org/stable/project/license.html.
- **xraylib** (https://github.com/tschoonj/xraylib): the cross sections of photoelectrons in `src/core/levels.ts`. Its licence is this:

```
Copyright (c) 2009, Bruno Golosio, Antonio Brunetti, Manuel Sanchez del Rio, Tom Schoonjans and Teemu Ikonen
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:
    * Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.
    * Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.
    * The names of the contributors may not be used to endorse or promote products derived from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY Bruno Golosio, Antonio Brunetti, Manuel Sanchez del Rio, Tom Schoonjans and Teemu Ikonen ''AS IS'' AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL Bruno Golosio, Antonio Brunetti, Manuel Sanchez del Rio, Tom Schoonjans and Teemu Ikonen BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

Crystal structures from the Crystallography Open Database and energies of X-rays from XrayDB are in the public domain. The papers that single numbers come from are named beside them in the source code.
