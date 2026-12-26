import { writeFile } from "node:fs/promises";
import { collectOffers, OFFERS_FILE, printSummary, writeOffers } from "./offers.js";
import { allFailed } from "./publish.js";

/**
 * Collects the public offers on this computer. It reads pages from other sites, so package.json
 * runs it without permission to start programs, to read outside this folder or to write any
 * other file.
 */
const results = await collectOffers();
printSummary(results);
if (allFailed(results)) throw new Error("No employer answered: nothing is sent");
await writeFile(OFFERS_FILE, writeOffers(results));
