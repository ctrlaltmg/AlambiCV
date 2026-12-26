/** The only programs that this page can start, whatever a library asks for. */
const WORKERS = {
  pdf: "vendor/pdf.worker.min.mjs",
  ocr: "vendor/tesseract/worker.min.js",
  translator: "vendor/translator/translator-worker.js",
};

/** @param {keyof typeof WORKERS} name */
export const workerAddress = (name) => new URL(WORKERS[name], import.meta.url).href;

const allowed = /** @type {(keyof typeof WORKERS)[]} */ (Object.keys(WORKERS)).map(workerAddress);

/** Trusted Types: the browser asks here before running a program or inserting HTML. */
export const guardPage = () => {
  /** @type {any} */ (window).trustedTypes?.createPolicy("default", {
    createScriptURL: (/** @type {string} */ address) => {
      if (allowed.includes(address)) return address;
      throw new Error("Script not allowed");
    },
    // The Word viewer empties its containers and measures a blank. No other HTML gets in. It also
    // reads XML, which stays in a document apart where nothing runs.
    createHTML: (
      /** @type {string} */ html,
      /** @type {string} */ _type,
      /** @type {string} */ sink,
    ) => {
      if (html === "" || html === "&nbsp;" || sink === "DOMParser parseFromString") return html;
      throw new Error("HTML not allowed");
    },
  });
};
