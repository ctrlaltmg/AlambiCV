import { copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { PAGE_POLICY } from "./app.js";
import { loadFiles } from "./files.js";
import { MODELS, readModel } from "./models.js";
import { mapLimited } from "./providers.js";
import { allFailed, publishEmployer, withPolicy } from "./publish.js";
import { JOB_SOURCES } from "./sources.js";

/**
 * Builds the version for a host that only serves files, such as GitHub Pages: the page and the
 * offers that are open now. Nothing about the people who use it is involved.
 */
const ROOT = join(import.meta.dirname, "..");
const OUTPUT = join(ROOT, "dist");

// Many employers share a platform, which refuses whoever asks for all of them at once.
const EMPLOYERS_AT_ONCE = 4;

const results = await mapLimited(
  Object.entries(JOB_SOURCES),
  EMPLOYERS_AT_ONCE,
  ([employer, source]) => publishEmployer(employer, source),
);
for (const { employer, listings, error } of results) {
  console.log(`${employer}: ${listings ? `${listings.length} offers` : `no answer (${error})`}`);
}
// The page says which employers are missing. With none, the site already online is better.
if (allFailed(results)) throw new Error("No employer answered: nothing is published");

await rm(OUTPUT, { recursive: true, force: true });
/** @param {string} path @param {string | Buffer} content */
const save = async (path, content) => {
  const target = join(OUTPUT, path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, content);
};

for (const [path, { body }] of await loadFiles()) {
  await save(path, path === "/index.html" ? withPolicy(String(body), PAGE_POLICY) : body);
}
for (const name of MODELS.keys()) await save(`vendor/translator/${name}`, await readModel(name));
await save(
  "api/jobs.ndjson",
  `${[{ updated: new Date().toISOString() }, ...results].map((line) => JSON.stringify(line)).join("\n")}\n`,
);
// The licences of the libraries ask for a copy next to them.
for (const [from, to] of [
  ["pdfjs-dist/LICENSE", "vendor/LICENSE-pdfjs.txt"],
  ["dictionary-en/license", "vendor/spelling/LICENSE-en.txt"],
  ["dictionary-es/license", "vendor/spelling/LICENSE-es.txt"],
  ["docx-preview/LICENSE", "vendor/LICENSE-docx-preview.txt"],
  ["tesseract.js/LICENSE.md", "vendor/tesseract/LICENSE.txt"],
  ["tesseract.js-core/LICENSE", "vendor/tesseract/core/LICENSE.txt"],
]) {
  await copyFile(join(ROOT, "node_modules", from), join(OUTPUT, to));
}
