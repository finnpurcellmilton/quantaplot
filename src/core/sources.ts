export interface Source {
  text: string;
  url: string;
}

/** Works cited in the methods text, as they go in a list of references. Details from Crossref. */
export const CITE = {
  mooney: { text: "J. Mooney and P. Kambhampati, J. Phys. Chem. Lett., 2013, 4, 3316\u20133318", url: "https://doi.org/10.1021/jz401508t" },
  makula: { text: "P. Maku\u0142a, M. Pacia and W. Macyk, J. Phys. Chem. Lett., 2018, 9, 6814\u20136817", url: "https://doi.org/10.1021/acs.jpclett.8b02892" },
  brouwer: { text: "A. M. Brouwer, Pure Appl. Chem., 2011, 83, 2213\u20132228", url: "https://doi.org/10.1351/PAC-REP-10-09-31" },
  laurence: { text: "T. A. Laurence and B. A. Chromy, Nat. Methods, 2010, 7, 338\u2013339", url: "https://doi.org/10.1038/nmeth0510-338" },
  li: { text: "Y. Li, S. Natakorn, Y. Chen, M. Safar, M. Cunningham, J. Tian and D. D.-U. Li, Front. Phys., 2020, 8, 576862", url: "https://doi.org/10.3389/fphy.2020.576862" },
  vanDriel: { text: "A. F. van Driel, I. S. Nikolaev, P. Vergeer, P. Lodahl, D. Vanmaekelbergh and W. L. Vos, Phys. Rev. B, 2007, 75, 035329", url: "https://doi.org/10.1103/PhysRevB.75.035329" },
  kohlrausch: { text: "M. N. Berberan-Santos, E. N. Bodunov and B. Valeur, Chem. Phys., 2005, 315, 171\u2013182", url: "https://doi.org/10.1016/j.chemphys.2005.04.006" },
  becquerel: { text: "M. N. Berberan-Santos, E. N. Bodunov and B. Valeur, Chem. Phys., 2005, 317, 57\u201362", url: "https://doi.org/10.1016/j.chemphys.2005.05.026" },
  jasco: { text: "JASCO, Circular dichroism spectroscopy", url: "https://jascoinc.com/learning-center/theory/spectroscopy/circular-dichroism-spectroscopy/" },
  jascoTips: { text: "JASCO, Circular dichroism tips and tricks", url: "https://jascoinc.com/learning-center/best-practices/circular-dichroism-tips-tricks/" },
  savitzky: { text: "A. Savitzky and M. J. E. Golay, Anal. Chem., 1964, 36, 1627\u20131639", url: "https://doi.org/10.1021/ac60214a047" },
  cod: { text: "S. Gra\u017eulis, D. Chateigner, R. T. Downs, A. F. T. Yokochi, M. Quir\u00f3s, L. Lutterotti, E. Manakova, J. Butkus, P. Moeck and A. Le Bail, J. Appl. Crystallogr., 2009, 42, 726\u2013729", url: "https://doi.org/10.1107/S0021889809016690" },
  elam: { text: "W. T. Elam, B. D. Ravel and J. R. Sieber, Radiat. Phys. Chem., 2002, 63, 121\u2013128", url: "https://doi.org/10.1016/S0969-806X(01)00227-4" },
  langford: { text: "J. I. Langford and A. J. C. Wilson, J. Appl. Crystallogr., 1978, 11, 102\u2013113", url: "https://doi.org/10.1107/S0021889878012844" },
  halder: { text: "N. C. Halder and C. N. J. Wagner, Acta Crystallogr., 1966, 20, 312\u2013313", url: "https://doi.org/10.1107/S0365110X66000628" },
  rietveld: { text: "H. M. Rietveld, J. Appl. Crystallogr., 1969, 2, 65\u201371", url: "https://doi.org/10.1107/S0021889869006558" },
  thompson: { text: "P. Thompson, D. E. Cox and J. B. Hastings, J. Appl. Crystallogr., 1987, 20, 79\u201383", url: "https://doi.org/10.1107/S0021889887087090" },
  hill: { text: "R. J. Hill and C. J. Howard, J. Appl. Crystallogr., 1987, 20, 467\u2013474", url: "https://doi.org/10.1107/S0021889887086199" },
  photochemistry: { text: "S. E. Braslavsky, Pure Appl. Chem., 2007, 79, 293\u2013465", url: "https://doi.org/10.1351/pac200779030293" },
  thordarson: { text: "P. Thordarson, Chem. Soc. Rev., 2011, 40, 1305\u20131323", url: "https://doi.org/10.1039/C0CS00062K" },
  ich: { text: "ICH guideline Q2(R2), Validation of analytical procedures, 2023", url: "https://database.ich.org/sites/default/files/ICH_Q2%28R2%29_Guideline_2023_1130_ErrorCorrection_2025.pdf" },
  yu: { text: "W. W. Yu, L. Qu, W. Guo and X. Peng, Chem. Mater., 2003, 15, 2854\u20132860", url: "https://doi.org/10.1021/cm034081k" },
  jasieniak: { text: "J. Jasieniak, L. Smith, J. van Embden, P. Mulvaney and M. Califano, J. Phys. Chem. C, 2009, 113, 19468\u201319474", url: "https://doi.org/10.1021/jp906827m" },
  aubert: { text: "T. Aubert, A. A. Golovatenko, M. Samoli, L. Lermusiaux, T. Zinn, B. Ab\u00e9cassis, A. V. Rodina and Z. Hens, Nano Lett., 2022, 22, 1778\u20131785", url: "https://doi.org/10.1021/acs.nanolett.2c00056" },
  moreels: { text: "I. Moreels, K. Lambert, D. Smeets, D. De Muynck, T. Nollet, J. C. Martins, F. Vanhaecke, A. Vantomme, C. Delerue, G. Allan and Z. Hens, ACS Nano, 2009, 3, 3023\u20133030", url: "https://doi.org/10.1021/nn900863a" },
  toufanian: { text: "R. Toufanian, X. Zhong, J. C. Kays, A. M. Saeboe and A. M. Dennis, Chem. Mater., 2021, 33, 7527\u20137536", url: "https://doi.org/10.1021/acs.chemmater.1c02501" },
  xia: { text: "C. Xia, W. Wu, T. Yu, X. Xie, C. van Oversteeg, H. C. Gerritsen and C. de Mello Donega, ACS Nano, 2018, 12, 8350\u20138361", url: "https://doi.org/10.1021/acsnano.8b03641" },
  meulenkamp: { text: "E. A. Meulenkamp, J. Phys. Chem. B, 1998, 102, 5566\u20135572", url: "https://doi.org/10.1021/jp980730h" },
  kuno: { text: "M. Kuno, I. Gushchina, S. Toso and V. Trepalin, J. Phys. Chem. C, 2022, 126, 11867\u201311874", url: "https://doi.org/10.1021/acs.jpcc.2c04734" },
  zepp: { text: "R. G. Zepp, W. M. Sheldon and M. A. Moran, Mar. Chem., 2004, 89, 15\u201336", url: "https://doi.org/10.1016/j.marchem.2004.02.006" },
  bahram: { text: "M. Bahram, R. Bro, C. Stedmon and A. Afkhami, J. Chemom., 2006, 20, 99\u2013105", url: "https://doi.org/10.1002/cem.978" },
  gottlieb: { text: "H. E. Gottlieb, V. Kotlyar and A. Nudelman, J. Org. Chem., 1997, 62, 7512\u20137515", url: "https://doi.org/10.1021/jo971176v" },
  fulmer: { text: "G. R. Fulmer, A. J. M. Miller, N. H. Sherden, H. E. Gottlieb, A. Nudelman, B. M. Stoltz, J. E. Bercaw and K. I. Goldberg, Organometallics, 2010, 29, 2176\u20132179", url: "https://doi.org/10.1021/om100106e" },
  bharti: { text: "S. K. Bharti and R. Roy, TrAC, Trends Anal. Chem., 2012, 35, 5\u201326", url: "https://doi.org/10.1016/j.trac.2012.02.007" },
} satisfies Record<string, Source>;
