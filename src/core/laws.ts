/* Formulas that are often fitted, to start from. Each can be changed once it is in the box. */

export interface Law {
  name: string;
  formula: string;
  /** What x has to be, or what the values mean, where the formula alone doesn't say it. */
  note?: string;
  /** It only holds for temperatures in K. */
  kelvin?: true;
  /** Units that follow from a constant in it, which the formula alone doesn't show. */
  units?: Record<string, string>;
}

export const KELVIN = "x has to be in K. For \u00b0C, write (x + 273.15) in place of x.";

export const LAWS: [group: string, Law[]][] = [
  [
    "Lines and powers",
    [
      { name: "Straight line", formula: "y = a + b*x" },
      { name: "Parabola", formula: "y = a + b*x + c*x^2" },
      { name: "Power law", formula: "y = a*x^n" },
      { name: "Two straight lines that meet", formula: "y = a + b*x + c*max(0, x - x0)", note: "They meet at x_{0}, such as a critical micelle concentration. The second slope is b + c." },
    ],
  ],
  [
    "Decay and growth",
    [
      { name: "Exponential decay", formula: "y = a*exp(-x/t) + c" },
      { name: "Two exponential decays", formula: "y = a1*exp(-x/t1) + a2*exp(-x/t2) + c" },
      { name: "Stretched exponential", formula: "y = a*exp(-(x/t)^b) + c" },
      { name: "Growth to a limit", formula: "y = a*(1 - exp(-k*x)) + c" },
      { name: "Oscillation that dies away", formula: "y = a*exp(-x/t)*cos(2*pi*x/p + f) + c", note: "p is the time of one oscillation, and f is where it starts, in radians." },
    ],
  ],
  [
    "Against concentration or pressure",
    [
      { name: "Michaelis\u2013Menten", formula: "v = Vmax*x/(Km + x)" },
      { name: "Hill", formula: "y = a*(x/K)^n/(1 + (x/K)^n)", note: "Half of a is reached at x = K." },
      { name: "Dose and response, four values", formula: "y = d + (a - d)/(1 + (x/c)^b)", note: "a is the value without a dose, d that at the highest, and c the dose half-way between them." },
      { name: "Langmuir isotherm", formula: "q = qmax*K*x/(1 + K*x)" },
      { name: "Freundlich isotherm", formula: "q = K*x^(1/n)" },
    ],
  ],
  [
    "Against temperature in K",
    [
      { name: "Arrhenius", formula: "k = A*exp(-Ea/(8.314463*x))", note: "E_{a} is in J/mol.", kelvin: true, units: { Ea: "J mol-1" } },
      { name: "Emission that fades with heat", formula: "I = I0/(1 + A*exp(-Ea/(0.08617333*x)))", note: "E_{a} is in meV.", kelvin: true, units: { Ea: "meV" } },
      { name: "Band gap (Varshni)", formula: "Eg = E0 - a*x^2/(x + b)", kelvin: true },
      { name: "Vogel\u2013Fulcher\u2013Tammann", formula: "y = y0*exp(B/(x - T0))", note: "For viscosities and relaxation times.", kelvin: true },
    ],
  ],
  [
    "Bands and steps",
    [
      { name: "Gaussian band", formula: "y = h*exp(-4*ln(2)*((x - x0)/w)^2) + c", note: "h is its height, x_{0} its place and w its full width at half of the height." },
      { name: "Lorentzian band", formula: "y = h/(1 + 4*((x - x0)/w)^2) + c", note: "h is its height, x_{0} its place and w its full width at half of the height." },
      { name: "Step (sigmoid)", formula: "y = a + (b - a)/(1 + exp((x0 - x)/w))", note: "It goes from a to b, and is half-way at x_{0}." },
    ],
  ],
];
