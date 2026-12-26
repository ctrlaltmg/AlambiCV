import { AREAS, detectLanguage, normalize } from "./cv/lexicon.js";
import { cvToText, PROVINCES } from "./cv/parse.js";
import { compare, requirementsOf, tailorCv } from "./cv/tailor.js";
import { byId, checkbox, h, outside } from "./dom.js";
import { EMPLOYERS, OTHER_EMPLOYERS, SOURCES } from "./jobs/employers.js";
import { affinities, areasOf, filterJobs, fitOf, levelOf, sortJobs } from "./jobs/match.js";
import { list, t, uiLanguage } from "./language.js";

/**
 * @typedef {import('./cv/parse.js').Cv} Cv
 * @typedef {import('./cv/lexicon.js').Area} Area
 * @typedef {import('./jobs/match.js').Job} Job
 * @typedef {import('./jobs/match.js').Level} Level
 * @typedef {import('./jobs/match.js').Order} Order
 * @typedef {'es' | 'en'} Language
 * @typedef {{ open: boolean, description?: string, location?: string, closes?: string | null, url?: string }} Detail
 * @typedef {{
 *   cvFor: (language: Language) => { cv: Cv, language: Language },
 *   download: (cv: Cv, language: Language, company: string) => Promise<void>,
 *   print: (cv: Cv, language: Language, company: string) => void,
 *   createVersion: (language: Language) => void
 * }} Tools What the page can do with the CV.
 */

const PAGE = 40;

/** @param {number} value */
const number = (value) =>
  new Intl.NumberFormat(uiLanguage(), { useGrouping: "always", maximumFractionDigits: 0 }).format(
    value,
  );

/** @param {string} iso */
const formatDate = (iso) =>
  new Intl.DateTimeFormat(uiLanguage() === "es" ? "es-ES" : "en-GB", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(iso));

/** @returns {Record<Level, string>} */
const levels = () => ({
  entry: t("Internships, trainees and junior"),
  open: t("No level in the title"),
  senior: t("Senior and managers"),
});
const kinds = () => ({
  lab: t("Pharmaceutical companies"),
  services: t("Service companies (CRO, CDMO, testing)"),
});

/** @type {{ tools: Tools | null, jobs: Job[], failed: string[], updated: string | null, loading: boolean, started: boolean, shown: number, context: string }} */
const state = {
  tools: null,
  jobs: [],
  failed: [],
  updated: null,
  loading: false,
  started: false,
  shown: PAGE,
  context: "",
};
const filters = {
  city: "",
  remote: true,
  levels: new Set(/** @type {Level[]} */ (["entry", "open"])),
  areas: new Set(/** @type {Area[]} */ ([])),
  kinds: new Set(/** @type {('lab' | 'services')[]} */ (["lab", "services"])),
  days: 0,
  include: "",
  exclude: "",
};

/** @param {string} id */
const facts = (id) => {
  const { merco, mercoGeneral, topEmployer, employees, revenue } = EMPLOYERS[id];
  const year = (/** @type {number | null} */ value) => (value ? ` (${value})` : "");
  return `${[
    merco && t("No. {0} in Merco Talent Pharma 2026", merco),
    mercoGeneral && t("No. {0} of the industry in Merco Talent Spain 2026", mercoGeneral),
    topEmployer && t("Top Employer Spain 2026"),
    !merco && !mercoGeneral && !topEmployer && t("Not in the lists consulted"),
    employees
      ? `${number(employees.amount)} ${t("employees worldwide")}${year(employees.year)}`
      : t("no data on size"),
    revenue
      ? t(
          "revenue of {0} million {1}{2}",
          number(revenue.amount * 1000),
          revenue.currency,
          year(revenue.year),
        )
      : t("no data on revenue"),
  ]
    .filter(Boolean)
    .join(", ")}.`;
};

/** Fit depends on the CV, on what the person adds and on the areas they have ticked. */
const rate = () => {
  const cv = state.tools?.cvFor(uiLanguage()).cv;
  const interests = affinities(cv ? cvToText(cv) : "");
  const context = normalize(state.context);
  for (const [id, { title }] of Object.entries(AREAS)) {
    const area = /** @type {Area} */ (id);
    if (filters.areas.has(area) || (context && title.test(context))) interests[area] = 1;
  }
  for (const [area, weight] of Object.entries(affinities(state.context))) {
    const key = /** @type {Area} */ (area);
    interests[key] = Math.max(interests[key] ?? 0, weight);
  }
  for (const job of state.jobs) job.fit = fitOf(job.title, interests);
};

/** @param {Cv} cv */
export const withoutEmpty = (cv) => ({
  ...cv,
  sections: cv.sections.filter(({ lines }) => lines.length > 0),
});

/**
 * @param {Job} job
 * @param {import('./cv/tailor.js').Requirements} requirements
 * @param {HTMLElement} fit Label of the row, corrected if the offer asks for experience.
 * @returns {(Node | false)[]}
 */
const adaptation = (job, requirements, fit) => {
  const tools = /** @type {Tools} */ (state.tools);
  const wanted = requirements.language;
  const { cv, language } = tools.cvFor(wanted);
  const comparison = compare(cv, requirements);
  const { matched, missing, warnings, years } = comparison;
  if (detectLanguage(cvToText(cv)) !== language) {
    warnings.unshift(
      t("This version of your CV is not translated yet: finish it under “Improvements”."),
    );
  }
  if (years >= 2) {
    fit.textContent = t("Asks for {0} years", years);
    fit.className = "fit";
  }

  /** @type {Set<string>} */
  const confirmed = new Set();
  const tailored = () => tailorCv(withoutEmpty(cv), job.title, comparison, language, confirmed);
  const company = EMPLOYERS[job.employer].name;
  const apply = h(
    "button",
    { type: "button", className: "button apply" },
    t("Download adapted CV and open the offer"),
  );
  apply.addEventListener("click", () => {
    // The new tab has to open during the click, or the browser blocks it.
    window.open(job.url, "_blank", "noopener,noreferrer");
    tools.download(tailored(), language, company);
  });
  const { print } = tools;
  const pdf = h("button", { type: "button", className: "secondary" }, t("Save adapted CV as PDF"));
  pdf.addEventListener("click", () => print(tailored(), language, company));

  const otherLanguage = h("p", {});
  if (wanted !== language) {
    const create = h(
      "button",
      { type: "button", className: "secondary" },
      wanted === "en" ? t("Create English version") : t("Create Spanish version"),
    );
    create.addEventListener("click", () => tools.createVersion(wanted));
    otherLanguage.append(
      wanted === "en"
        ? t("The offer is in English and your CV in Spanish. ")
        : t("The offer is in Spanish and your CV in English. "),
      create,
    );
  }

  return [
    wanted !== language && otherLanguage,
    warnings.length > 0 && h("h4", {}, t("Before you apply")),
    warnings.length > 0 && h("ul", {}, ...warnings.map((warning) => h("li", {}, warning))),
    h("h4", {}, t("What it asks for and your CV already has")),
    h(
      "p",
      {},
      matched.length > 0
        ? `${matched.map((term) => term[uiLanguage()]).join(", ")}. ${t("It comes first in the adapted CV.")}`
        : t("None of the industry terms that AlambiCV recognises match."),
    ),
    missing.length > 0 &&
      h("h4", {}, t("What it asks for and is missing: tick only what you can do")),
    missing.length > 0 &&
      h(
        "div",
        { className: "terms" },
        ...missing.map((term) =>
          checkbox(term[uiLanguage()], false, (checked) => {
            if (checked) confirmed.add(term.id);
            else confirmed.delete(term.id);
          }),
        ),
      ),
    h("div", { className: "actions" }, apply, pdf),
  ];
};

/** @param {string} iso */
const formatMoment = (iso) =>
  new Intl.DateTimeFormat(uiLanguage() === "es" ? "es-ES" : "en-GB", {
    dateStyle: "long",
    timeStyle: "short",
  }).format(new Date(iso));

/**
 * An offer of the published site, collected a few hours ago.
 * @param {Job} job
 * @param {import('./jobs/match.js').Published} detail
 * @param {HTMLElement} container
 * @param {HTMLElement} fit
 */
const showPublished = (job, detail, container, fit) =>
  container.replaceChildren(
    h(
      "div",
      {},
      h(
        "p",
        {},
        detail.closes && `${t("Open until")} ${formatDate(detail.closes)}. `,
        state.updated &&
          `${t("It was still open when last checked")}: ${formatMoment(state.updated)}. `,
        outside(job.url, t("Read the full offer on the employer's site")),
      ),
      ...adaptation(job, detail.requirements, fit),
    ),
  );

/**
 * @param {Job} job
 * @param {HTMLElement} container
 * @param {HTMLElement} fit
 */
const showOffer = async (job, container, fit) => {
  if (job.detail) {
    showPublished(job, job.detail, container, fit);
    return;
  }
  const site = (/** @type {string} */ className) =>
    outside(job.url, t("See on the employer's site"), className);
  container.replaceChildren(h("p", {}, t("Checking that it is still open…")));
  /** @type {Detail} */
  let detail;
  try {
    const query = new URLSearchParams({ employer: job.employer, ref: job.ref });
    const response = await fetch(`api/job?${query}`);
    if (!response.ok) throw new Error("Unavailable");
    detail = await response.json();
  } catch {
    container.replaceChildren(
      h(
        "p",
        { className: "closed" },
        t(
          "The employer's site is not responding. Close the offer and open it again, or see it on their site.",
        ),
      ),
      site("secondary"),
    );
    return;
  }
  if (!detail.open) {
    container.replaceChildren(
      h("p", { className: "closed" }, t("The employer has closed this offer.")),
    );
    return;
  }

  const description = detail.description ?? "";
  container.replaceChildren(
    h(
      "div",
      {},
      h(
        "p",
        {},
        detail.closes
          ? `${t("Open until")} ${formatDate(detail.closes)}. `
          : `${t("Open right now, with no closing date published.")} `,
        site(""),
      ),
      ...adaptation(job, requirementsOf(job.title, description), fit),
      h("h4", {}, t("Description")),
      h(
        "div",
        { className: "description", tabIndex: 0 },
        description || t("The employer does not publish it here."),
      ),
    ),
  );
};

/**
 * @param {Job} job
 */
const jobRow = (job) => {
  const offer = h("div", { className: "offer" });
  const [text, high] =
    job.fit >= 70
      ? [t("Good fit"), true]
      : job.fit >= 40
        ? [t("Fair fit"), false]
        : [t("Low fit"), false];
  const label = h("span", { className: high ? "fit high" : "fit" }, text);
  const { name } = EMPLOYERS[job.employer];
  const row = h(
    "details",
    { className: "job" },
    h(
      "summary",
      {},
      h("span", { className: "logo", ariaHidden: "true" }, name.slice(0, 1)),
      h(
        "span",
        { className: "what" },
        h("h3", {}, job.title),
        h("span", { className: "employer" }, name),
        h(
          "span",
          { className: "tags" },
          job.location && h("span", {}, job.location),
          job.level === "entry" && h("span", {}, t("Internship or junior")),
          job.posted && h("span", {}, `${t("Published on")} ${formatDate(job.posted)}`),
        ),
      ),
      h(
        "span",
        { className: "side" },
        label,
        h("span", { className: "cta" }, t("View and adapt CV")),
      ),
    ),
    offer,
  );
  row.addEventListener("toggle", () => {
    if (row.open) showOffer(job, offer, label);
  });
  return row;
};

const render = () => {
  const order = /** @type {Order} */ (/** @type {HTMLSelectElement} */ (byId("order")).value);
  const jobs = sortJobs(filterJobs(state.jobs, filters), order);
  const visible = jobs.slice(0, state.shown);
  const grouped = order === "employer" || order === "employees" || order === "revenue";

  /** @type {HTMLElement[]} */
  const rows = [];
  let previous = "";
  for (const job of visible) {
    if (grouped && job.employer !== previous) {
      previous = job.employer;
      rows.push(
        h(
          "div",
          { className: "company" },
          h("h2", {}, EMPLOYERS[job.employer].name),
          h("p", { className: "facts" }, facts(job.employer)),
        ),
      );
    }
    rows.push(jobRow(job));
  }
  if (rows.length === 0 && !state.loading) {
    rows.push(
      h(
        "p",
        {},
        t("No open offer meets these filters. Try clearing the city or ticking more levels."),
      ),
    );
  }
  byId("results").ariaBusy = String(state.loading);
  byId("results").replaceChildren(...rows);
  byId("more").hidden = jobs.length <= state.shown;
  byId("job-status").textContent = [
    t("{0} of {1} open offers in Spain.", number(jobs.length), number(state.jobs.length)),
    state.updated && `${t("Checked on")} ${formatMoment(state.updated)}.`,
    state.loading && t("Searching more employers…"),
    state.failed.length > 0 &&
      `${t("No response from")} ${list(state.failed.map((id) => EMPLOYERS[id]?.name ?? t("the offers service: check your connection and reload")))}.`,
  ]
    .filter(Boolean)
    .join(" ");
};

const refresh = () => {
  state.shown = PAGE;
  rate();
  render();
  showElsewhere();
};

/** Offers can close between two collections. @param {import('./jobs/match.js').Listing} listing */
const isCurrent = ({ detail }) =>
  !detail?.closes || detail.closes >= new Date().toISOString().slice(0, 10);

const load = async () => {
  state.started = true;
  state.loading = true;
  try {
    const response = await fetch("api/jobs.ndjson");
    if (!response.ok || !response.body) throw new Error("Unavailable");
    let pending = "";
    for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
      const lines = (pending + chunk).split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) {
        const { updated, employer, listings } = JSON.parse(line);
        if (updated) state.updated = updated;
        else if (listings) {
          state.jobs.push(
            ...listings
              .filter(isCurrent)
              .map((/** @type {import('./jobs/match.js').Listing} */ listing) => ({
                ...listing,
                employer,
                level: levelOf(listing.title),
                areas: areasOf(listing.title),
                fit: 0,
              })),
          );
        } else state.failed.push(employer);
      }
      rate();
      // Results that arrive later must not close the offer being read.
      if (!document.querySelector(".job[open]")) render();
    }
  } catch {
    state.failed.push("");
  }
  state.loading = false;
  byId("results").ariaBusy = "false";
  if (!document.querySelector(".job[open]")) render();
  else {
    byId("job-status").textContent = t("Search finished. Change a filter to see the latest ones.");
  }
};

/**
 * @param {string} label
 * @param {HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement} control
 * @param {string} [hint]
 */
const labelled = (label, control, hint) =>
  h(
    "div",
    {},
    h("label", { htmlFor: control.id }, label),
    control,
    hint && h("p", { className: "hint" }, hint),
  );

/**
 * @template {string} Value
 * @param {string} legend
 * @param {Record<Value, string>} options
 * @param {Set<Value>} selected
 */
const choices = (legend, options, selected) =>
  h(
    "fieldset",
    {},
    h("legend", {}, legend),
    .../** @type {[Value, string][]} */ (Object.entries(options)).map(([value, text]) =>
      checkbox(text, selected.has(value), (checked) => {
        if (checked) selected.add(value);
        else selected.delete(value);
        refresh();
      }),
    ),
  );

const showFilters = () => {
  /** @param {'city' | 'include' | 'exclude'} key @param {string} [options] */
  const text = (key, options) => {
    const input = h("input", { id: `filter-${key}`, value: filters[key] });
    if (options) input.setAttribute("list", options);
    input.addEventListener("input", () => {
      filters[key] = input.value;
      refresh();
    });
    return input;
  };
  const days = h(
    "select",
    { id: "filter-days" },
    ...[
      ["0", t("Any date")],
      ["7", t("Last week")],
      ["14", t("Last two weeks")],
      ["30", t("Last month")],
    ].map(([value, label]) => h("option", { value }, label)),
  );
  days.value = String(filters.days);
  days.addEventListener("change", () => {
    filters.days = Number(days.value);
    refresh();
  });
  const context = h("textarea", { id: "context", rows: 4, value: state.context });
  context.addEventListener("input", () => {
    state.context = context.value;
    refresh();
  });

  byId("filters").replaceChildren(
    labelled(
      t("City"),
      text("city", "cities"),
      t("Madrid and Barcelona include their metropolitan areas."),
    ),
    h("datalist", { id: "cities" }, ...PROVINCES.map((city) => h("option", { value: city }))),
    checkbox(t("Include remote and all of Spain"), filters.remote, (checked) => {
      filters.remote = checked;
      refresh();
    }),
    choices(t("Level"), levels(), filters.levels),
    choices(
      t("Area"),
      /** @type {Record<Area, string>} */ (
        Object.fromEntries(Object.entries(AREAS).map(([id, area]) => [id, area[uiLanguage()]]))
      ),
      filters.areas,
    ),
    labelled(
      t("Tell us more"),
      context,
      t(
        "What you like, what you did in your master's, where you see yourself. It refines the fit and does not leave this page.",
      ),
    ),
    labelled(t("Published"), days),
    labelled(t("Only if it contains"), text("include"), t("Separate the words with commas.")),
    labelled(t("Discard if it contains"), text("exclude")),
    choices(t("Type of company"), kinds(), filters.kinds),
  );
};

const showElsewhere = () => {
  const areas = [...filters.areas].map((id) => AREAS[id].en);
  const query = new URLSearchParams({
    keywords: `${areas[0] ?? "industry"} pharma`,
    // Not the city: it comes from the CV, and nothing from it goes to another site.
    location: "Spain",
  });
  /** @param {{ name?: string, label?: string, url: string }[]} links */
  const linked = (links) =>
    links.flatMap(({ name, label, url }, index) => [
      index > 0 ? ", " : "",
      outside(url, name ?? label ?? url),
    ]);
  byId("elsewhere").replaceChildren(
    h("h2", {}, t("More places to look")),
    h(
      "p",
      {},
      t(
        "The sites of these companies do not allow automatic searches, or do not make them possible. Visit them directly: ",
      ),
      ...linked(OTHER_EMPLOYERS),
      ".",
    ),
    h(
      "p",
      {},
      t("General job sites: "),
      ...linked([
        {
          name: "LinkedIn",
          url: `https://www.linkedin.com/jobs/search/?${query}`,
        },
        { name: "InfoJobs", url: "https://www.infojobs.net/" },
        { name: "SEPE", url: "https://www.empleate.gob.es/" },
      ]),
      ".",
    ),
    h("h2", {}, t("How the companies are ranked")),
    h(
      "p",
      {},
      t(
        "Merco Talent counts for 40%, the Top Employers certificate for 20%, size for 20% and revenue for another 20%. It is a guide: companies apply for certificates and not all of them take part. The figures are worldwide, from Wikipedia and from annual results. Sources: ",
      ),
      ...linked(
        SOURCES.map(({ label, url }) => ({
          label: t(/** @type {import("./language.js").Text} */ (label)),
          url,
        })),
      ),
      ".",
    ),
  );
};

/** Shows everything again in the language of the page. */
export const translateJobs = () => {
  if (!state.started) return;
  showFilters();
  render();
  showElsewhere();
};

/** @param {Tools} tools */
export const showJobs = (tools) => {
  if (!state.tools) filters.city = tools.cvFor("es").cv.city;
  state.tools = tools;
  if (!state.started) {
    showFilters();
    // On a narrow screen the filters would push the offers out of sight.
    /** @type {HTMLDetailsElement} */ (byId("filter-box")).open =
      window.matchMedia("(min-width: 52rem)").matches;
    byId("order").addEventListener("change", refresh);
    byId("more").addEventListener("click", () => {
      state.shown += PAGE;
      render();
    });
    load();
  }
  refresh();
};
