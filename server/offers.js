import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { isValidRef, mapLimited } from "./providers.js";
import { publishEmployer } from "./publish.js";
import { JOB_SOURCES } from "./sources.js";

/**
 * @typedef {import('./publish.js').Result} Result
 * @typedef {Result & { checked: string }} Checked With the moment when the employer was asked.
 */

/** The offers collected by a computer that more employers answer than they answer GitHub. */
export const OFFERS_FILE = join(import.meta.dirname, "../offers.ndjson");

// Many employers share a platform, which refuses whoever asks for all of them at once.
const EMPLOYERS_AT_ONCE = 4;
// Older offers may have closed since.
const MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;

/** @returns {Promise<Checked[]>} */
export const collectOffers = () =>
  mapLimited(Object.entries(JOB_SOURCES), EMPLOYERS_AT_ONCE, async ([employer, source]) => ({
    ...(await publishEmployer(employer, source)),
    checked: new Date().toISOString(),
  }));

/**
 * What an employer answers now. What it does not answer, in full or in part, comes from what it
 * answered a computer in the last days.
 * @param {Checked[]} fresh
 * @param {Checked[]} saved
 * @param {Date} now
 * @returns {Checked[]}
 */
export const mergeOffers = (fresh, saved, now) => {
  const today = now.toISOString().slice(0, 10);
  return fresh.map(({ unread, ...result }) => {
    if (result.listings && !unread) return result;
    const other = saved.find(({ employer }) => employer === result.employer);
    if (!other?.listings || !(now.getTime() - Date.parse(other.checked) < MAX_AGE_MS)) {
      return result;
    }
    const open = other.listings.filter(({ detail }) => !(detail.closes && detail.closes < today));
    if (!result.listings) return { ...other, listings: open };
    const missing = open.filter(({ ref }) => unread?.includes(ref));
    if (missing.length === 0) return result;
    // The date is the oldest one, so that the page never promises more than was checked.
    return { ...result, checked: other.checked, listings: [...result.listings, ...missing] };
  });
};

/**
 * One line for each employer, after the date of the oldest answer.
 * @param {Checked[]} results
 */
export const writeOffers = (results) => {
  const dates = results.flatMap(({ listings, checked }) => (listings ? [checked] : []));
  const updated = dates.sort()[0];
  return `${[{ updated }, ...results].map((line) => JSON.stringify(line)).join("\n")}\n`;
};

/**
 * Leaves out what does not belong to a known employer or does not link to its own site.
 * @param {string} text
 * @returns {Checked[]}
 */
export const parseOffers = (text) =>
  text
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .filter(({ employer, listings }) => Object.hasOwn(JOB_SOURCES, employer) && listings)
    .map((result) => ({
      ...result,
      listings: result.listings.filter(
        (/** @type {import('./publish.js').PublishedListing} */ { ref, url }) =>
          isValidRef(JOB_SOURCES[result.employer], ref) && url.startsWith("https://"),
      ),
    }));

/** @param {string} path A file that may not exist. */
export const readOffers = async (path) => {
  try {
    return parseOffers(await readFile(path, "utf8"));
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === "ENOENT") return [];
    throw error;
  }
};

/**
 * Tries again when a task fails: a computer that has just woken up can lose its connection.
 * @template T
 * @param {() => Promise<T>} task
 * @param {{ attempts?: number, waitMs?: number }} [options]
 * @returns {Promise<T>}
 */
export const withRetries = async (task, { attempts = 4, waitMs = 30_000 } = {}) => {
  try {
    return await task();
  } catch (error) {
    if (attempts <= 1) throw error;
    await setTimeout(waitMs);
    return withRetries(task, { attempts: attempts - 1, waitMs });
  }
};

/** @param {Checked[]} results */
export const printSummary = (results) => {
  for (const { employer, listings, error } of results) {
    console.log(`${employer}: ${listings ? `${listings.length} offers` : `no answer (${error})`}`);
  }
};
