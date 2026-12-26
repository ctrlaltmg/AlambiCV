/**
 * Public facts about each employer, with their year, so the ranking can be explained and checked.
 *
 * - merco: position in Merco Talent Pharma, 2nd edition (June 2026). Only the top 10 is public.
 * - mercoGeneral: position among pharmaceutical companies in the general Merco Talent Spain 2026.
 *   Only for companies outside that top 10.
 * - topEmployer: certified by Top Employers Spain 2026.
 * - employees / revenue: worldwide figures from each company's English Wikipedia article, read in
 *   December 2026. For Almirall, Bayer, Ferring, Ipsen, Lonza, Novartis, Roche and UCB, the ones
 *   dated 2025 come from the annual results that each company published. Revenue is in thousands of millions of the reported currency.
 *
 * @typedef {{ amount: number, currency: 'EUR'|'USD'|'GBP'|'CHF'|'DKK', year: number }} Revenue
 * @typedef {{ amount: number, year: number | null }} Headcount
 * @typedef {{
 *   name: string, kind: 'lab' | 'services', merco: number | null, mercoGeneral?: number, topEmployer: boolean,
 *   employees: Headcount | null, revenue: Revenue | null
 * }} Employer
 */

export const SOURCES = [
  {
    label: "Merco Talent Pharma, June 2026",
    url: "https://www.merco.info/es/actualidad/astrazeneca-bayer-y-novartis-lideran-el-ranking-de-las-farmaceuticas-con-mayor-capacidad-para-atraer-y-fidelizar-talento-en-espana",
  },
  {
    label: "Top Employers Spain 2026",
    url: "https://www.diarioestrategia.cl/texto-diario/mostrar/5735047/17-companias-sector-salud-certificadas-entre-146-mejores-empleadoras-top-employers-espana-2026",
  },
  {
    label: "Merco Talent Spain 2026",
    url: "https://www.merco.info/es/ranking-merco-talento",
  },
  { label: "Wikipedia (EN)", url: "https://en.wikipedia.org/" },
];

/**
 * @param {string} name
 * @param {number | null} merco
 * @param {boolean} topEmployer
 * @param {[number, number | null] | null} employees
 * @param {[number, Revenue['currency'], number] | null} revenue
 * @param {Employer['kind']} [kind]
 * @returns {Employer}
 */
const employer = (name, merco, topEmployer, employees, revenue, kind = "lab") => ({
  name,
  kind,
  merco,
  topEmployer,
  employees: employees && { amount: employees[0], year: employees[1] },
  revenue: revenue && { amount: revenue[0], currency: revenue[1], year: revenue[2] },
});

/** @type {Readonly<Record<string, Employer>>} */
export const EMPLOYERS = Object.freeze({
  abbvie: employer("AbbVie", null, false, [57000, 2025], [61.2, "USD", 2025]),
  abbott: employer("Abbott", null, false, [115000, 2025], [44.3, "USD", 2025]),
  alcon: employer("Alcon", null, true, [25599, 2024], [9.91, "USD", 2024]),
  almirall: employer("Almirall", null, true, [2100, 2025], [1.11, "EUR", 2025]),
  amgen: employer("Amgen", null, false, [31500, 2025], [36.8, "USD", 2025]),
  astrazeneca: employer("AstraZeneca", 1, false, [89900, 2025], [58.74, "USD", 2025]),
  baxter: employer("Baxter", null, false, [38000, 2024], [10.6, "USD", 2024]),
  bayer: employer("Bayer", 2, true, [87830, 2026], [45.58, "EUR", 2025]),
  beone: employer("BeOne Medicines", null, false, [12000, 2026], [5.3, "USD", 2025]),
  biogen: employer("Biogen", null, false, [7500, 2025], [9.89, "USD", 2025]),
  bms: employer("Bristol Myers Squibb", null, false, [32500, 2025], [48.2, "USD", 2025]),
  boehringer: employer("Boehringer Ingelheim", null, true, [54300, 2025], [27.8, "EUR", 2025]),
  csl: employer("CSL", null, false, [32000, 2024], [14.8, "USD", 2024]),
  eurofins: employer("Eurofins", null, false, [63000, 2024], [6.95, "EUR", 2024], "services"),
  ferring: employer("Ferring", null, false, [7500, 2025], [2.5, "EUR", 2025]),
  fortrea: employer("Fortrea", null, false, [14300, 2025], [2.72, "USD", 2025], "services"),
  galderma: employer("Galderma", null, false, [6500, 2024], [4.41, "USD", 2024]),
  gilead: employer("Gilead Sciences", null, false, [17000, 2025], [29.44, "USD", 2025]),
  gsk: employer("GSK", 7, false, [65000, 2026], [32.67, "GBP", 2025]),
  icon: employer("ICON", null, false, [40100, 2025], [8.25, "USD", 2025], "services"),
  ipsen: employer("Ipsen", null, false, [5300, null], [3.68, "EUR", 2025]),
  iqvia: employer("IQVIA", null, false, [93000, 2025], [16.3, "USD", 2025], "services"),
  isdin: employer("ISDIN", 8, true, null, null),
  jnj: employer("Johnson & Johnson", 6, false, [138200, 2025], [94.19, "USD", 2025]),
  lonza: employer("Lonza", null, false, [19771, 2025], [6.53, "CHF", 2025], "services"),
  merck: employer("Merck", null, false, [62461, 2025], [21.1, "EUR", 2025]),
  msd: employer("MSD", null, true, [75000, 2025], [65.01, "USD", 2025]),
  novartis: employer("Novartis", 3, false, [75883, 2024], [54.5, "USD", 2025]),
  novonordisk: employer("Novo Nordisk", null, false, [69505, 2025], [309.1, "DKK", 2025]),
  parexel: employer("Parexel", null, false, [24000, 2025], [2.3, "USD", 2017], "services"),
  pfizer: employer("Pfizer", 4, true, [75000, 2025], [62.58, "USD", 2025]),
  regeneron: employer("Regeneron", null, false, [15410, 2025], [14.3, "USD", 2025]),
  roche: employer("Roche", 5, false, [103249, 2024], [61.52, "CHF", 2025]),
  sanofi: {
    ...employer("Sanofi", null, false, [82878, 2024], [43.62, "EUR", 2025]),
    mercoGeneral: 12,
  },
  syneos: employer("Syneos Health", null, false, [28000, 2022], [5.21, "USD", 2021], "services"),
  ucb: employer("UCB", null, false, [10117, 2025], [7.74, "EUR", 2025]),
  viatris: employer("Viatris", null, false, [30000, 2025], [14.3, "USD", 2025]),
});

/** Employers whose sites cannot be read automatically, or do not allow it: linked instead. */
export const OTHER_EMPLOYERS = [
  { name: "Esteve", url: "https://jobs.esteve.com/es" },
  { name: "Ferrer", url: "https://www.ferrer.com/en/careers" },
  { name: "Grifols", url: "https://www.grifols.com/en/careers" },
  { name: "Insud Pharma", url: "https://jobs.insudpharma.com/" },
  { name: "Kern Pharma", url: "https://www.kernpharma.com/es/personas/trabaja-con-nosotros-0" },
  { name: "Lilly", url: "https://careers.lilly.com/es/es" },
  { name: "Sandoz", url: "https://www.sandoz.com/careers/" },
  { name: "Takeda", url: "https://jobs.takeda.com/" },
  { name: "Teva", url: "https://www.careers.teva/careers" },
];
