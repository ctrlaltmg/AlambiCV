import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { OFFERS_FILE, withRetries } from "./offers.js";

/**
 * Leaves the offers collected by collect-offers.js in a release of the repository and asks GitHub
 * to publish the site again. It uses the session of the GitHub command line.
 */
const RELEASE = "offers";

/** @param {string[]} options */
const github = (...options) =>
  withRetries(() => promisify(execFile)("gh", options, { cwd: import.meta.dirname }));

const { stdout } = await github("release", "list", "--json", "tagName");
const exists = JSON.parse(stdout).some(
  (/** @type {{ tagName: string }} */ { tagName }) => tagName === RELEASE,
);
if (!exists) {
  const notes = "Public offers collected for the site. Not a version of AlambiCV.";
  await github("release", "create", RELEASE, "--prerelease", "--title", "Offers", "--notes", notes);
}
await github("release", "upload", RELEASE, OFFERS_FILE, "--clobber");
await github("workflow", "run", "publish.yml");
console.log("Sent. The site will be updated in a few minutes.");
