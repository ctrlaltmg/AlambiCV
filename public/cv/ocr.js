import { PAGE_WIDTH } from "./extract.js";

const VENDOR = new URL("../vendor/tesseract", import.meta.url).href;
const MAX_WIDTH = 2500;
const LEAST_CONFIDENCE = 30;

/**
 * A photo the right way up, and not bigger than what the recognition needs.
 * @param {File} file
 */
const toCanvas = async (file) => {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, MAX_WIDTH / image.width);
  const canvas = document.createElement("canvas");
  canvas.width = image.width * scale;
  canvas.height = image.height * scale;
  canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return canvas;
};

/**
 * Words in the same measures as those of a PDF, so columns are told apart in the same way.
 * @param {import('tesseract.js').Page} page
 * @param {number} width
 */
const toPieces = ({ blocks }, width) => {
  const scale = PAGE_WIDTH / width;
  return (blocks ?? [])
    .flatMap((block) => block.paragraphs.flatMap((paragraph) => paragraph.lines))
    .flatMap(({ bbox: line, words }) =>
      words
        .filter(({ confidence }) => confidence >= LEAST_CONFIDENCE)
        .map(({ text, bbox }) => ({
          text,
          x: bbox.x0 * scale,
          y: -line.y1 * scale,
          width: (bbox.x1 - bbox.x0) * scale,
          size: (line.y1 - line.y0) * scale,
        })),
    );
};

/**
 * Text recognition with Tesseract, in Spanish and English. The program and its language files are
 * served by AlambiCV itself, so the image never leaves the computer.
 * @param {(HTMLCanvasElement | File)[]} images
 * @param {(progress: number) => void} onProgress From 0 to 1.
 * @returns {Promise<import('./extract.js').Piece[][]>} The words of each page and their position.
 */
export const recognize = async (images, onProgress) => {
  // A variable keeps the type checker from looking for this file on the disk.
  const library = `${VENDOR}/tesseract.esm.min.js`;
  /** @type {{ default: typeof import('tesseract.js') }} */
  const { default: tesseract } = await import(library);
  let page = 0;
  const worker = await tesseract.createWorker(["spa", "eng"], tesseract.OEM.LSTM_ONLY, {
    workerPath: `${VENDOR}/worker.min.js`,
    corePath: `${VENDOR}/core`,
    langPath: `${VENDOR}/data`,
    workerBlobURL: false,
    // The language files would otherwise be stored in the browser.
    cacheMethod: "none",
    logger: ({ status, progress }) => {
      if (status === "recognizing text") onProgress((page + progress) / images.length);
    },
  });
  try {
    const pages = [];
    for (const image of images) {
      const canvas = image instanceof File ? await toCanvas(image) : image;
      const { data } = await worker.recognize(canvas, {}, { blocks: true });
      pages.push(toPieces(data, canvas.width));
      page += 1;
    }
    return pages;
  } finally {
    await worker.terminate();
  }
};
