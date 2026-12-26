import { workerAddress } from "../workers.js";

/**
 * Translates on the device with Bergamot, the engine of Firefox, so it works in every browser
 * and the text is not sent anywhere. The first time it downloads about 40 MB from this site.
 * @typedef {'es' | 'en'} Language
 * @typedef {(texts: string[]) => Promise<string[]>} Translate
 */

const FOLDER = new URL("../vendor/translator/", import.meta.url);

/**
 * @param {string} name
 * @param {(bytes: number, total: number) => void} onChunk
 */
const loadFile = async (name, onChunk) => {
  const response = await fetch(new URL(name, FOLDER));
  if (!response.ok || !response.body) throw new Error("The translator could not be downloaded");
  const total = Number(response.headers.get("content-length"));
  /** @type {Uint8Array<ArrayBuffer>[]} */
  const chunks = [];
  for await (const chunk of streamOf(response.body)) {
    chunks.push(chunk);
    onChunk(chunk.length, total);
  }
  return new Blob(chunks).arrayBuffer();
};

/** Safari cannot go through a stream with a loop. @param {ReadableStream<Uint8Array<ArrayBuffer>>} stream */
async function* streamOf(stream) {
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    yield value;
  }
}

/** Calls the methods of the engine, which runs in a worker so that the page does not freeze. */
const startEngine = () => {
  const worker = new Worker(workerAddress("translator"));
  /** @type {Map<number, PromiseWithResolvers<any>>} */
  const waiting = new Map();
  let last = 0;
  worker.addEventListener("message", ({ data: { id, result, error } }) => {
    const call = waiting.get(id);
    waiting.delete(id);
    if (error) call?.reject(new Error(error.message));
    else call?.resolve(result);
  });
  worker.addEventListener("error", () => {
    for (const { reject } of waiting.values()) reject(new Error("The translator failed"));
    waiting.clear();
  });
  return {
    /** @param {string} name @param {...unknown} args */
    call: (name, ...args) => {
      /** @type {PromiseWithResolvers<any>} */
      const answer = Promise.withResolvers();
      last += 1;
      waiting.set(last, answer);
      worker.postMessage({ id: last, name, args });
      return answer.promise;
    },
    stop: () => worker.terminate(),
  };
};

/**
 * Gets the translator ready, lends it, and frees its memory afterwards.
 * @template Result
 * @param {Language} from
 * @param {Language} to
 * @param {(progress: number) => void} onDownload From 0 to 1.
 * @param {(translate: Translate) => Promise<Result>} use
 */
export const withTranslator = async (from, to, onDownload, use) => {
  let done = 0;
  const [model, shortlist, vocabulary] = await Promise.all([
    // Nearly all of the download, so its progress stands for the whole.
    loadFile(`${from}-${to}/model.bin`, (bytes, total) => {
      done += bytes;
      if (total) onDownload(Math.min(1, done / total));
    }),
    loadFile(`${from}-${to}/shortlist.bin`, () => {}),
    loadFile("vocabulary.spm", () => {}),
  ]);
  const engine = startEngine();
  try {
    await engine.call("initialize", {});
    await engine.call(
      "loadTranslationModel",
      { from, to },
      { model, shortlist, vocabs: [vocabulary] },
    );
    return await use(async (texts) => {
      /** @type {{ target: { text: string } }[]} */
      const answers = await engine.call("translate", {
        models: [{ from, to }],
        texts: texts.map((text) => ({ text, html: false })),
      });
      return answers.map(({ target }) => target.text);
    });
  } finally {
    engine.stop();
  }
};
