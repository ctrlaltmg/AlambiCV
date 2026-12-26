import { AREAS, findTerms, normalize } from "../cv/lexicon.js";
import { spanishCity } from "../cv/parse.js";
import { EMPLOYERS } from "./employers.js";

/**
 * @typedef {import('../cv/lexicon.js').Area} Area
 * @typedef {'entry' | 'open' | 'senior'} Level
 * @typedef {{ ref: string, title: string, location: string, posted: string | null, url: string, detail?: Published }} Listing
 * @typedef {{ closes: string | null, requirements: import('../cv/tailor.js').Requirements }} Published
 *   What the published site knows of an offer. When it is missing, the offer is read live.
 * @typedef {Listing & { employer: string, level: Level, areas: Area[], fit: number }} Job
 * @typedef {{
 *   city: string, remote: boolean, levels: ReadonlySet<Level>, areas: ReadonlySet<Area>,
 *   kinds: ReadonlySet<'lab' | 'services'>, days: number, include: string, exclude: string
 * }} Filters
 * @typedef {'employer' | 'fit' | 'employees' | 'revenue' | 'date'} Order
 */

const ENTRY =
  /\b(?:intern(?:ship)?|trainee|graduate|becari[oa]|beca|practicas|estudiante|student|junior|jr|apprentice|entry.level|working student|new grad)\b/;
const SENIOR =
  /\b(?:senior|sr|snr|lead|leader|head|director|directora|manager|mgr|principal|chief|vp|vice president|jefe|jefa|gerente|responsable|supervisor|supervisora|coordinador|expert|ii|iii|iv|2|3|scra|kam|avp|executive|president)\b/;

/**
 * Level that a job title suggests. "Open" titles need a look at the description.
 * @param {string} title
 * @returns {Level}
 */
export const levelOf = (title) => {
  const plain = normalize(title);
  if (ENTRY.test(plain)) return "entry";
  return SENIOR.test(plain) ? "senior" : "open";
};

/** @param {string} title */
export const areasOf = (title) => {
  const plain = normalize(title);
  return /** @type {Area[]} */ (
    Object.entries(AREAS)
      .filter(([, area]) => area.title.test(plain))
      .map(([id]) => id)
  );
};

/**
 * Weight from 0 to 1 of each area that a text mentions. The square root is generous with the
 * areas mentioned least: somebody starting out has only touched most of them.
 * @param {string} text
 */
export const affinities = (text) => {
  /** @type {Partial<Record<Area, number>>} */
  const counts = {};
  for (const { area } of findTerms(text)) if (area) counts[area] = (counts[area] ?? 0) + 1;
  const top = Math.max(1, ...Object.values(counts));
  return /** @type {Partial<Record<Area, number>>} */ (
    Object.fromEntries(
      Object.entries(counts).map(([area, count]) => [area, Math.sqrt(count / top)]),
    )
  );
};

/**
 * How well a job suits someone looking for a first position, from 0 to 100.
 * @param {string} title
 * @param {Partial<Record<Area, number>>} interests
 */
export const fitOf = (title, interests) => {
  const area = Math.max(0, ...areasOf(title).map((id) => interests[id] ?? 0));
  const level = { entry: 1, open: 0.6, senior: 0 }[levelOf(title)];
  return Math.round(100 * (0.6 * area + 0.4 * level));
};

// Rounded rates of late 2026. They only put revenues in order: the page shows the original currency.
const EUROS = { EUR: 1, USD: 0.86, GBP: 1.15, CHF: 1.07, DKK: 0.134 };

/** @param {string} id */
export const revenueInEuros = (id) => {
  const revenue = EMPLOYERS[id].revenue;
  return revenue ? revenue.amount * EUROS[revenue.currency] : null;
};

/**
 * Position of a value between two bounds on a logarithmic scale, from 0 to 1.
 * @param {number} value
 * @param {number} low
 * @param {number} high
 */
const logScale = (value, low, high) =>
  Math.min(1, Math.max(0, Math.log(value / low) / Math.log(high / low)));

/** @param {number | undefined} position */
const mercoValue = (position) => (position ? 1 - (position - 1) * 0.06 : 0);

/**
 * Employer score from 0 to 100: 60 for public recognition, 20 for size and 20 for revenue. When a
 * figure is unknown its weight goes to the others, so a company is not punished for missing data.
 * @param {string} id
 */
export const employerScore = (id) => {
  const { merco, mercoGeneral, topEmployer, employees } = EMPLOYERS[id];
  const revenue = revenueInEuros(id);
  const parts = [
    { weight: 40, value: mercoValue(merco ?? mercoGeneral) },
    { weight: 20, value: topEmployer ? 1 : 0 },
    ...(employees ? [{ weight: 20, value: logScale(employees.amount, 1000, 150_000) }] : []),
    ...(revenue ? [{ weight: 20, value: logScale(revenue, 0.5, 85) }] : []),
  ];
  const total = parts.reduce((sum, { weight }) => sum + weight, 0);
  return Math.round(
    (100 * parts.reduce((sum, { weight, value }) => sum + weight * value, 0)) / total,
  );
};

// Towns around the two big hubs, where most laboratories really are.
const METRO = /** @type {Record<string, string>} */ ({
  madrid:
    "madrid|alcobendas|tres cantos|alcala de henares|getafe|leganes|pozuelo|las rozas|san sebastian de los reyes|boadilla|coslada|torrejon|majadahonda|mostoles|alcorcon|fuenlabrada",
  barcelona:
    "barcelona|sant cugat|esplugues|sant joan despi|cornella|hospitalet|parets|rubi|terrassa|sabadell|martorell|barbera|cerdanyola|sant boi|el prat|viladecans|mollet|granollers|gava|santa perpetua|montcada|badalona|castellbisbal|palau.solita",
});

const REMOTE = /remot|field|home.?based|teletrabajo/;
const WHOLE_COUNTRY = /^(?:spain|espana|espanya)$/;

/**
 * @param {string} location
 * @param {string} city
 * @param {boolean} remote Accept remote jobs, and those that only say "Spain", as well.
 */
export const matchesCity = (location, city, remote) => {
  const wanted = normalize(spanishCity(city)).trim();
  if (!wanted) return true;
  const places = normalize(spanishCity(location));
  if (remote && (REMOTE.test(places) || WHOLE_COUNTRY.test(places.trim()))) return true;
  const metro = METRO[wanted];
  return metro ? new RegExp(`\\b(?:${metro})\\b`).test(places) : places.includes(wanted);
};

/** @param {string} text */
const words = (text) =>
  normalize(text)
    .split(",")
    .map((word) => word.trim())
    .filter(Boolean);

/**
 * @param {Job[]} jobs
 * @param {Filters} filters
 * @param {Date} [now]
 */
export const filterJobs = (jobs, filters, now = new Date()) => {
  const include = words(filters.include);
  const exclude = words(filters.exclude);
  const oldest = new Date(now.getTime() - filters.days * 86_400_000).toISOString().slice(0, 10);
  return jobs.filter((job) => {
    const text = normalize(`${job.title} ${EMPLOYERS[job.employer].name}`);
    return (
      matchesCity(job.location, filters.city, filters.remote) &&
      filters.levels.has(job.level) &&
      filters.kinds.has(EMPLOYERS[job.employer].kind) &&
      (filters.areas.size === 0 || job.areas.some((area) => filters.areas.has(area))) &&
      (filters.days === 0 || !job.posted || job.posted >= oldest) &&
      (include.length === 0 || include.some((word) => text.includes(word))) &&
      !exclude.some((word) => text.includes(word))
    );
  });
};

/**
 * Sorts by the chosen criterion. Ties go to the best fit, and then to the newest.
 * @param {Job[]} jobs
 * @param {Order} order
 */
export const sortJobs = (jobs, order) => {
  /** @type {Record<Order, (job: Job) => number>} */
  const value = {
    employer: ({ employer }) => employerScore(employer),
    fit: ({ fit }) => fit,
    employees: ({ employer }) => EMPLOYERS[employer].employees?.amount ?? -1,
    revenue: ({ employer }) => revenueInEuros(employer) ?? -1,
    date: ({ posted }) => Date.parse(posted ?? "") || 0,
  };
  return jobs.toSorted(
    (a, b) =>
      value[order](b) - value[order](a) ||
      (order === "fit" ? employerScore(b.employer) - employerScore(a.employer) : b.fit - a.fit) ||
      value.date(b) - value.date(a),
  );
};
