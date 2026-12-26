import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

/**
 * Translation models by Mozilla (MPL-2.0), the ones Firefox uses. They are too big for the
 * repository, so they are downloaded once; the fingerprint makes sure they are the expected ones.
 */
const SOURCE =
  "https://firefox-settings-attachments.cdn.mozilla.net/main-workspace/translations-models";
const CACHE = join(import.meta.dirname, "../node_modules/.cache/alambicv");

/** @type {ReadonlyMap<string, { file: string, sha256: string }>} */
export const MODELS = new Map([
  [
    "vocabulary.spm",
    {
      file: "8695cc3d-7897-4c29-808b-bc983a93d1cd.spm",
      sha256: "5ae254fa9b15aa182e70fd2a6186b1333c63a29a48043a9224c6aa4fcac058ad",
    },
  ],
  [
    "es-en/model.bin",
    {
      file: "d7256ea9-7731-4f15-866c-62998eef93b9.bin",
      sha256: "4aed7734152ae0045d1a69ae49c86cfda18f53c61f90e95e1d1de1c7c7c3b033",
    },
  ],
  [
    "es-en/shortlist.bin",
    {
      file: "a55a9cf2-8a8c-4942-a528-91e93d081746.bin",
      sha256: "e2610211d3b9577d012638fe7e7e74ed7b4b708ce96b9e792e67c282a6492daa",
    },
  ],
  [
    "en-es/model.bin",
    {
      file: "a4ba0e94-16de-4058-9a44-5bbbbb3c8640.bin",
      sha256: "3b1c399511c01c84c36fae5c0524df44096288efdc8236e182b5c97d7ad2244c",
    },
  ],
  [
    "en-es/shortlist.bin",
    {
      file: "1834a61e-0331-4c4a-bbc0-dda02afa8188.bin",
      sha256: "7d51237c0a07027dcd61643cfbbb0f8c48597d19907ef53d2cae9d6bec2cf25c",
    },
  ],
]);

/** @param {string} name */
const download = async (name) => {
  const response = await fetch(`${SOURCE}/${name}`, { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error(`Model not available: ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
};

/**
 * @param {string} name One of the keys of MODELS.
 * @param {{ fetchFile?: (name: string) => Promise<Buffer>, cache?: string }} [options]
 */
export const readModel = async (name, { fetchFile = download, cache = CACHE } = {}) => {
  const model = MODELS.get(name);
  if (!model) throw new Error("Unknown model");
  const isExpected = (/** @type {Buffer} */ body) =>
    createHash("sha256").update(body).digest("hex") === model.sha256;

  const path = join(cache, model.file);
  const saved = await readFile(path).catch(() => null);
  if (saved && isExpected(saved)) return saved;

  const body = await fetchFile(model.file);
  if (!isExpected(body)) throw new Error(`Unexpected content in the model ${name}`);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, body);
  return body;
};
