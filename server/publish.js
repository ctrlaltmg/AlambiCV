import { requirementsOf } from "../public/cv/tailor.js";
import { listJobs, mapLimited, readJob } from "./providers.js";

/**
 * @typedef {import('./sources.js').Source} Source
 * @typedef {import('./providers.js').Listing} Listing
 * @typedef {Listing & { detail: import('../public/jobs/match.js').Published }} PublishedListing
 * @typedef {{ employer: string, listings?: PublishedListing[], unread?: string[], error?: string }} Result
 *   Unread are the references of the offers that are listed but could not be read.
 */

const READ_CONCURRENCY = 3;

/**
 * The open offers of an employer and what they ask for. Their text is not kept: it belongs to
 * the employer, and the page links to it.
 * @param {string} employer
 * @param {Source} source
 * @param {{ list?: typeof listJobs, read?: typeof readJob }} [options]
 * @returns {Promise<Result>}
 */
export const publishEmployer = async (
  employer,
  source,
  { list = listJobs, read = readJob } = {},
) => {
  try {
    const found = await list(source);
    /** @type {unknown[]} */
    const failures = [];
    /** @type {string[]} */
    const unread = [];
    const listings = await mapLimited(found, READ_CONCURRENCY, async (listing) => {
      // An offer that cannot be read may be closed, so it is left out until the next time.
      const detail = await read(source, listing.ref).catch((error) => {
        failures.push(error);
        unread.push(listing.ref);
        return null;
      });
      if (!detail?.open) return null;
      const requirements = requirementsOf(listing.title, detail.description);
      return { ...listing, detail: { closes: detail.closes, requirements } };
    });
    // Saying that it has no offers would be false.
    if (found.length > 0 && failures.length === found.length) throw failures[0];
    return {
      employer,
      listings: listings.filter((listing) => listing !== null),
      ...(unread.length > 0 && { unread }),
    };
  } catch (error) {
    return { employer, error: error instanceof Error ? error.message : "Unknown error" };
  }
};

/** @param {Result[]} results */
export const allFailed = (results) => results.every(({ error }) => error);

/**
 * A host that only serves files cannot send the policy, so the page carries it.
 * @param {string} html
 * @param {string} policy
 */
export const withPolicy = (html, policy) => {
  const mark = '<meta charset="utf-8" />';
  if (!html.includes(mark)) throw new Error("The page has no place for its policy");
  return html.replace(
    mark,
    () =>
      `${mark}\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />\n    <meta name="referrer" content="no-referrer" />`,
  );
};
