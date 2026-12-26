import { setTimeout } from "node:timers/promises";
import { decodeEntities, htmlToText, isInSpain, spanishPlaces } from "./text.js";

/**
 * @typedef {import('./sources.js').Source} Source
 * @typedef {import('./sources.js').WorkdaySource} WorkdaySource
 * @typedef {import('./sources.js').SmartRecruitersSource} SmartRecruitersSource
 * @typedef {import('./sources.js').SuccessFactorsSource} SuccessFactorsSource
 * @typedef {import('./sources.js').PhenomSource} PhenomSource
 * @typedef {{ ref: string, title: string, location: string, posted: string | null, url: string }} Listing
 * @typedef {{ open: boolean, description: string, location: string, posted: string | null, closes: string | null, url: string }} Detail
 */

// Workday uses the same identifier for Spain on every site.
const WORKDAY_SPAIN = "bd34c524a6a04ae6915f5d96fa086199";
const WORKDAY_PAGE = 20;
const MAX_LISTINGS = 400;
const MAX_BYTES = 5_000_000;
const TIMEOUT_MS = 15_000;
const BUSY = new Set([429, 503]);
const RETRIES = 2;
const DEFAULT_WAIT_S = 5;
const MAX_WAIT_S = 30;
// Requests at once to one employer: quick enough for the person, gentle enough for the site.
const DETAIL_CONCURRENCY = 4;

// Sign-up lists for possible vacancies: there is no job to apply for yet.
const TALENT_POOL =
  /future (?:roles?|opportunit)|talent (?:pool|community|pipeline)|(?:spontaneous|speculative|general) application|(?:candidatura|solicitud) espont[aá]nea|bolsa de (?:empleo|trabajo)/i;

/** @param {string} title */
export const isTalentPool = (title) => TALENT_POOL.test(title);

/** What a job reference may look like, by type of site: anything else is refused. */
const REF_PATTERN = {
  workday: /^\/job\/[^?#\\\s]{1,400}$/,
  smartrecruiters: /^\d{5,25}$/,
  phenom: /^[A-Z0-9]{5,80}$/,
  successfactors: /^\/job\/[^?#\\\s]{1,400}\/\d{5,20}\/$/,
};

/**
 * @param {Source} source
 * @param {string} ref
 */
export const isValidRef = (source, ref) =>
  REF_PATTERN[source.type].test(ref) && !/(^|\/)(\.|%2e){1,2}(\/|$)/i.test(ref);

/**
 * How long a site that has been asked too often wants us to wait. Null means not to insist.
 * @param {number} status
 * @param {string | null} retryAfter Seconds. The form with a date is hardly used.
 * @param {number} attempt From 0.
 */
export const secondsToWait = (status, retryAfter, attempt) => {
  if (!BUSY.has(status) || attempt >= RETRIES) return null;
  const asked = Number.parseInt(retryAfter ?? "", 10);
  const seconds = Number.isNaN(asked) ? DEFAULT_WAIT_S * (attempt + 1) : asked;
  return seconds <= MAX_WAIT_S ? seconds : null;
};

/**
 * Redirects are never followed: a closed opening redirects, and so would a hijacked site.
 * @param {string} url
 * @param {RequestInit} [options]
 * @param {number} [attempt]
 * @returns {Promise<{ status: number, body: string }>}
 */
const request = async (url, options = {}, attempt = 0) => {
  const response = await fetch(url, {
    ...options,
    redirect: "manual",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    await response.body?.cancel();
    const wait = secondsToWait(response.status, response.headers.get("retry-after"), attempt);
    if (wait === null) {
      // A busy site says nothing about the offer: it must not pass for a closed one.
      if (BUSY.has(response.status)) throw new Error(`Unexpected status ${response.status}`);
      return { status: response.status, body: "" };
    }
    await setTimeout(wait * 1000);
    return request(url, options, attempt + 1);
  }
  const decoder = new TextDecoder();
  let body = "";
  let bytes = 0;
  for await (const chunk of response.body ?? []) {
    bytes += chunk.byteLength;
    if (bytes > MAX_BYTES) throw new Error("Response too large");
    body += decoder.decode(chunk, { stream: true });
  }
  return { status: response.status, body: body + decoder.decode() };
};

/**
 * @param {string} url
 * @param {RequestInit} [options]
 */
const requestJson = async (url, options) => {
  const { status, body } = await request(url, options);
  if (status !== 200) throw new Error(`Unexpected status ${status}`);
  return JSON.parse(body);
};

/** @param {WorkdaySource} source */
const workdayApi = (source) => `https://${source.host}/wday/cxs/${source.tenant}/${source.site}`;

/**
 * @param {WorkdaySource} source
 * @param {string} ref
 */
const workdayInfo = async (source, ref) => {
  const { status, body } = await request(workdayApi(source) + ref, {
    headers: { accept: "application/json" },
  });
  return status === 200 ? (JSON.parse(body).jobPostingInfo ?? null) : null;
};

/** @param {any} info */
const workdayLocations = (info) =>
  [info.location, ...(info.additionalLocations ?? [])].filter((place) => typeof place === "string");

/** @param {any} info */
const workdayIsInSpain = (info) =>
  info.country?.id === WORKDAY_SPAIN || workdayLocations(info).some(isInSpain);

/**
 * "Posted Today", "Posted 5 Days Ago", "Posted 30+ Days Ago" → date.
 * @param {string | undefined} text
 * @param {Date} [now]
 */
export const relativeDate = (text, now = new Date()) => {
  const days = /today/i.test(text ?? "")
    ? 0
    : /yesterday/i.test(text ?? "")
      ? 1
      : Number(/(\d+)\+? days?/i.exec(text ?? "")?.[1] ?? Number.NaN);
  if (Number.isNaN(days)) return null;
  return new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);
};

/**
 * Like Promise.all over a map, with a limit on how many run at once. Keeps the order.
 * @template T, R
 * @param {T[]} items
 * @param {number} limit
 * @param {(item: T) => Promise<R>} task
 */
export const mapLimited = async (items, limit, task) => {
  /** @type {R[]} */
  const results = new Array(items.length);
  const queue = items.entries();
  const worker = async () => {
    for (const [index, item] of queue) results[index] = await task(item);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
};

/**
 * @param {WorkdaySource} source
 * @param {any} posting
 * @returns {Promise<Listing | null>}
 */
const toWorkdayListing = async (source, posting) => {
  if (!posting.title || !isValidRef(source, posting.externalPath ?? "")) return null;
  let location = posting.locationsText ?? "";
  // "3 Locations" hides the places, so ask for them.
  if (/^\d+ locations$/i.test(location)) {
    const info = await workdayInfo(source, posting.externalPath);
    // A site with a country filter has already told us that the opening is in Spain.
    if (!info || !(source.countryFacet || workdayIsInSpain(info))) return null;
    location = workdayLocations(info).join("; ");
  } else if (!source.countryFacet && !isInSpain(location)) {
    return null;
  }
  return {
    ref: posting.externalPath,
    title: posting.title,
    location: spanishPlaces(location),
    posted: relativeDate(posting.postedOn),
    url: `https://${source.host}/${source.site}${posting.externalPath}`,
  };
};

/** @param {WorkdaySource} source */
const listWorkday = async (source) => {
  const postings = [];
  let total = 0;
  for (let offset = 0; offset < MAX_LISTINGS; offset += WORKDAY_PAGE) {
    const page = await requestJson(`${workdayApi(source)}/jobs`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        appliedFacets: source.countryFacet ? { [source.countryFacet]: [WORKDAY_SPAIN] } : {},
        searchText: source.countryFacet ? "" : "Spain",
        limit: WORKDAY_PAGE,
        offset,
      }),
    });
    // Only the first page reports the total reliably.
    if (offset === 0) total = page.total;
    postings.push(...page.jobPostings);
    if (page.jobPostings.length < WORKDAY_PAGE || postings.length >= total) break;
  }

  const listings = await mapLimited(postings, DETAIL_CONCURRENCY, (posting) =>
    toWorkdayListing(source, posting),
  );
  return listings.filter((listing) => listing !== null);
};

/**
 * @param {WorkdaySource} source
 * @param {string} ref
 * @returns {Promise<Detail | null>}
 */
const readWorkday = async (source, ref) => {
  const info = await workdayInfo(source, ref);
  if (!info) return null;
  const today = new Date().toISOString().slice(0, 10);
  return {
    open: info.posted !== false && info.canApply !== false && !(info.endDate < today),
    description: htmlToText(info.jobDescription ?? ""),
    location: workdayLocations(info).join("; "),
    posted: info.startDate ?? null,
    closes: info.endDate ?? null,
    url: `https://${source.host}/${source.site}${ref}`,
  };
};

/**
 * @param {SmartRecruitersSource} source
 * @param {string} ref
 */
const smartRecruitersUrl = (source, ref) =>
  `https://jobs.smartrecruiters.com/${source.company}/${ref}`;

/** @param {SmartRecruitersSource} source */
const smartRecruitersApi = (source) =>
  `https://api.smartrecruiters.com/v1/companies/${source.company}/postings`;

/** @param {SmartRecruitersSource} source */
const listSmartRecruiters = async (source) => {
  /** @type {Listing[]} */
  const listings = [];
  for (let offset = 0; offset < MAX_LISTINGS; offset += 100) {
    const page = await requestJson(
      `${smartRecruitersApi(source)}?country=es&limit=100&offset=${offset}`,
    );
    for (const posting of page.content) {
      if (posting.location?.country !== "es" || !isValidRef(source, String(posting.id))) continue;
      listings.push({
        ref: String(posting.id),
        title: posting.name,
        location: posting.location.city ?? "Spain",
        posted: posting.releasedDate?.slice(0, 10) ?? null,
        url: smartRecruitersUrl(source, posting.id),
      });
    }
    if (offset + 100 >= page.totalFound) break;
  }
  return listings;
};

/**
 * @param {SmartRecruitersSource} source
 * @param {string} ref
 * @returns {Promise<Detail | null>}
 */
const readSmartRecruiters = async (source, ref) => {
  const { status, body } = await request(`${smartRecruitersApi(source)}/${ref}`);
  if (status !== 200) return null;
  const posting = JSON.parse(body);
  const sections = Object.values(posting.jobAd?.sections ?? {});
  return {
    open: posting.active !== false,
    description: sections
      .filter((section) => section?.text)
      .map((section) => `${section.title ?? ""}\n${htmlToText(section.text)}`)
      .join("\n\n")
      .trim(),
    location: posting.location?.city ?? "Spain",
    posted: posting.releasedDate?.slice(0, 10) ?? null,
    closes: null,
    url: smartRecruitersUrl(source, ref),
  };
};

/**
 * SuccessFactors has two layouts, a table and tiles. Both repeat each title for phones.
 * @param {string} html
 * @param {SuccessFactorsSource} source
 */
export const parseSuccessFactors = (html, source) => {
  /** @type {Map<string, Listing>} */
  const listings = new Map();
  for (const block of html.split(/<(?:li class="job-tile|tr class="data-row)/).slice(1)) {
    const link = /<a\b[^>]*\bjobTitle-link\b[^>]*>([^<]*)</.exec(block);
    const ref = decodeEntities(/\bhref="([^"]*)"/.exec(link?.[0] ?? "")?.[1] ?? "");
    const location =
      /\bid="[^"]*section-(?:location|city)-value"[^>]*>([^<]*)</.exec(block)?.[1] ??
      /class="jobLocation">([^<]*)</.exec(block)?.[1] ??
      "";
    if (!link || !isValidRef(source, ref)) continue;
    const posted = /(?:\bid="[^"]*section-date-value"|class="jobDate")[^>]*>([^<]*)</.exec(block);
    const date = Date.parse(`${posted?.[1].trim()} UTC`);
    listings.set(ref, {
      ref,
      title: decodeEntities(link[1]).trim(),
      location: decodeEntities(location).trim() || "Spain",
      posted: Number.isNaN(date) ? null : new Date(date).toISOString().slice(0, 10),
      url: `https://${source.host}${ref}`,
    });
  }
  return [...listings.values()];
};

/** @param {SuccessFactorsSource} source */
const listSuccessFactors = async (source) => {
  /** @type {Map<string, Listing>} */
  const listings = new Map();
  while (listings.size < MAX_LISTINGS) {
    const { status, body } = await request(
      `https://${source.host}/search/?q=&locationsearch=Spain&startrow=${listings.size}`,
    );
    if (status !== 200) throw new Error(`Unexpected status ${status}`);
    const before = listings.size;
    for (const listing of parseSuccessFactors(body, source)) listings.set(listing.ref, listing);
    if (listings.size === before) break;
  }
  return [...listings.values()];
};

/**
 * @param {SuccessFactorsSource} source
 * @param {string} ref
 * @returns {Promise<Detail | null>}
 */
const readSuccessFactors = async (source, ref) => {
  const { status, body } = await request(`https://${source.host}${ref}`);
  const start = body.indexOf('itemprop="description"');
  if (status !== 200 || start < 0) return null;
  const content = body.slice(body.indexOf(">", start) + 1);
  const end = content.search(/class="(?:applylink|job-?footer|jobAlertsSearchForm)|<footer\b/i);
  const date = Date.parse(/itemprop="datePosted" content="([^"]*)"/.exec(body)?.[1] ?? "");
  return {
    open: true,
    // The cut can fall inside a tag: drop its unfinished start.
    description: htmlToText((end < 0 ? content : content.slice(0, end)).replace(/<[^>]*$/, "")),
    location: decodeEntities(
      /itemprop="addressLocality" content="([^"]*)"/.exec(body)?.[1] ?? "Spain",
    ),
    posted: Number.isNaN(date) ? null : new Date(date).toISOString().slice(0, 10),
    closes: null,
    url: `https://${source.host}${ref}`,
  };
};

/**
 * Phenom sites carry the data of each page inside it, as JSON.
 * @param {string} html
 */
export const phenomData = (html) => {
  const marker = "phApp.ddo = ";
  const start = html.indexOf(marker);
  const end = html.indexOf("; phApp.", start);
  return start < 0 || end < 0 ? null : JSON.parse(html.slice(start + marker.length, end));
};

/** @param {PhenomSource} source @param {string} ref */
const phenomUrl = (source, ref) => `https://${source.host}/global/en/job/${ref}`;

/** @param {any} job */
const phenomPlaces = (job) =>
  [job.multi_location ?? []].flat().map((place) => String(place?.location ?? place));

/** @param {PhenomSource} source */
const listPhenom = async (source) => {
  /** @type {Map<string, Listing>} */
  const listings = new Map();
  for (let from = 0; from < MAX_LISTINGS; from += 10) {
    const { status, body } = await request(
      `https://${source.host}/global/en/search-results?keywords=Spain&from=${from}`,
    );
    const results = status === 200 ? phenomData(body)?.eagerLoadRefineSearch : null;
    if (!results?.data) throw new Error("Unexpected page");
    for (const job of results.data.jobs) {
      const several = phenomPlaces(job);
      const places = several.length > 0 ? several : [`${job.city}, ${job.country}`];
      if (!isValidRef(source, job.jobSeqNo ?? "") || !places.some(isInSpain)) continue;
      listings.set(job.jobSeqNo, {
        ref: job.jobSeqNo,
        title: job.title,
        location: spanishPlaces(places.join("; ")),
        posted: job.postedDate?.slice(0, 10) ?? null,
        url: phenomUrl(source, job.jobSeqNo),
      });
    }
    if (results.data.jobs.length === 0 || from + 10 >= results.totalHits) break;
  }
  return [...listings.values()];
};

/**
 * @param {PhenomSource} source
 * @param {string} ref
 * @returns {Promise<Detail | null>}
 */
const readPhenom = async (source, ref) => {
  const { status, body } = await request(phenomUrl(source, ref));
  const job = status === 200 ? phenomData(body)?.jobDetail?.data?.job : null;
  if (!job) return null;
  return {
    open: true,
    description: htmlToText(job.description ?? ""),
    location: phenomPlaces(job).join("; "),
    posted: job.postedDate?.slice(0, 10) ?? null,
    closes: null,
    url: phenomUrl(source, ref),
  };
};

/** @param {Source} source */
const listAll = (source) => {
  switch (source.type) {
    case "workday":
      return listWorkday(source);
    case "smartrecruiters":
      return listSmartRecruiters(source);
    case "successfactors":
      return listSuccessFactors(source);
    case "phenom":
      return listPhenom(source);
  }
};

/**
 * Openings in Spain that the employer is publishing right now.
 * @param {Source} source
 */
export const listJobs = async (source) =>
  (await listAll(source)).filter(({ title }) => !isTalentPool(title));

/**
 * Reads one opening again from the employer. Null means it is no longer published.
 * @param {Source} source
 * @param {string} ref
 */
export const readJob = (source, ref) => {
  switch (source.type) {
    case "workday":
      return readWorkday(source, ref);
    case "smartrecruiters":
      return readSmartRecruiters(source, ref);
    case "successfactors":
      return readSuccessFactors(source, ref);
    case "phenom":
      return readPhenom(source, ref);
  }
};
