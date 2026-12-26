import { readdir, readFile } from "node:fs/promises";
import { extname, join } from "node:path";

const ROOT = join(import.meta.dirname, "..");

const TYPES = /** @type {Record<string, string>} */ ({
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".wasm": "application/wasm",
});

/** Every file that can be served, read once: a request can never reach any other path. */
export const loadFiles = async () => {
  /** @type {Map<string, { type: string, body: Buffer }>} */
  const files = new Map();
  /** @param {string} url @param {string} path */
  const add = async (url, path) =>
    files.set(url, {
      type: TYPES[extname(url)] ?? "application/octet-stream",
      body: await readFile(path),
    });

  for (const entry of await readdir(join(ROOT, "public"), {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile() || !(extname(entry.name) in TYPES)) continue;
    const path = join(entry.parentPath, entry.name);
    await add(path.slice(join(ROOT, "public").length), path);
  }
  for (const name of ["pdf.min.mjs", "pdf.worker.min.mjs"]) {
    await add(`/vendor/${name}`, join(ROOT, "node_modules/pdfjs-dist/build", name));
  }
  const modules = join(ROOT, "node_modules");
  for (const name of ["tesseract.esm.min.js", "worker.min.js"]) {
    await add(`/vendor/tesseract/${name}`, join(modules, "tesseract.js/dist", name));
  }
  for (const name of [
    "translator-worker.js",
    "bergamot-translator-worker.js",
    "bergamot-translator-worker.wasm",
  ]) {
    await add(
      `/vendor/translator/${name}`,
      join(modules, "@browsermt/bergamot-translator/worker", name),
    );
  }
  for (const language of ["en", "es"]) {
    const dictionary = join(modules, `dictionary-${language}`);
    await add(`/vendor/spelling/${language}-rules.txt`, join(dictionary, "index.aff"));
    await add(`/vendor/spelling/${language}-words.txt`, join(dictionary, "index.dic"));
  }
  await add("/vendor/docx-preview.min.js", join(modules, "docx-preview/dist/docx-preview.min.js"));
  // One of these three, depending on what the processor supports.
  for (const variant of ["-relaxedsimd", "-simd", ""]) {
    const name = `tesseract-core${variant}-lstm.wasm.js`;
    await add(`/vendor/tesseract/core/${name}`, join(modules, "tesseract.js-core", name));
  }
  for (const language of ["spa", "eng"]) {
    const name = `${language}.traineddata.gz`;
    await add(
      `/vendor/tesseract/data/${name}`,
      join(modules, "@tesseract.js-data", language, "4.0.0_best_int", name),
    );
  }
  return files;
};
