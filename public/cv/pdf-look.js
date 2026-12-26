/**
 * What a PDF looks like beyond its text: the colours behind the columns and the photo.
 * @typedef {{ x: number, y: number, width: number, height: number }} Box In points, from the top left.
 * @typedef {{ png: Uint8Array, width: number, height: number, aside: boolean }} Photo
 * @typedef {{ left: boolean, share: number, color: string | null, swatch: Uint8Array | null }} Sidebar
 *   Its share of the width of the page, its colour, and that colour as an image of one pixel.
 * @typedef {{ sidebar: Sidebar | null, photo: Photo | null }} PageLook
 * @typedef {{ left: boolean, edge: number }} Side Where the text of the sidebar is, and where it ends.
 */

/** Dots drawn for each point. Enough for a photo to print well. */
const SCALE = 3;

/** @param {number[]} outer @param {number[]} inner */
const multiply = ([a, b, c, d, e, f], [a2, b2, c2, d2, e2, f2]) => [
  a * a2 + c * b2,
  b * a2 + d * b2,
  a * c2 + c * d2,
  b * c2 + d * d2,
  a * e2 + c * f2 + e,
  b * e2 + d * f2 + f,
];

/**
 * Where the images of a page are. Each one fills a square of side 1, moved and stretched by the
 * transformations in force.
 * @param {{ fnArray: number[], argsArray: any[] }} operators
 * @param {typeof import('pdfjs-dist').OPS} OPS
 * @param {number} pageHeight
 * @returns {Box[]}
 */
export const imageBoxes = ({ fnArray, argsArray }, OPS, pageHeight) => {
  let matrix = [1, 0, 0, 1, 0, 0];
  /** @type {number[][]} */
  const saved = [];
  /** @type {Box[]} */
  const boxes = [];
  fnArray.forEach((operator, index) => {
    const args = argsArray[index];
    if (operator === OPS.save) saved.push(matrix);
    else if (operator === OPS.restore || operator === OPS.paintFormXObjectEnd)
      matrix = saved.pop() ?? matrix;
    else if (operator === OPS.transform) matrix = multiply(matrix, [...args]);
    else if (operator === OPS.paintFormXObjectBegin) {
      saved.push(matrix);
      if (args?.[0]) matrix = multiply(matrix, [...args[0]]);
    } else if (operator === OPS.paintImageXObject || operator === OPS.paintInlineImageXObject) {
      const [a, b, c, d, e, f] = matrix;
      const xs = [e, e + a, e + c, e + a + c];
      const ys = [f, f + b, f + d, f + b + d];
      const [x, top] = [Math.min(...xs), Math.max(...ys)];
      boxes.push({
        x,
        y: pageHeight - top,
        width: Math.max(...xs) - x,
        height: top - Math.min(...ys),
      });
    }
  });
  return boxes;
};

/** The biggest image with the size and shape of a photo of a person. @param {Box[]} boxes */
export const findPhoto = (boxes) =>
  boxes
    .filter(
      ({ width, height }) =>
        width >= 40 && width <= 220 && height >= 40 && width / height > 0.6 && width / height < 1.5,
    )
    .toSorted((a, b) => b.width * b.height - a.width * a.height)
    .at(0) ?? null;

/** @param {{ data: Uint8ClampedArray, width: number, height: number }} image @param {number} x @param {number} y */
const colorAt = ({ data, width }, x, y) => {
  const start = (y * width + x) * 4;
  return `#${[...data.subarray(start, start + 3)].map((value) => value.toString(16).padStart(2, "0")).join("")}`;
};

/** @param {string[]} values */
const mostCommon = (values) => {
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].reduce((best, entry) => (entry[1] > best[1] ? entry : best), ["", 0]);
};

/** Rows looked at to know the colour of a column of the page. */
const SAMPLES = 60;

/**
 * The colour behind a sidebar and the place where that colour ends.
 * @param {{ data: Uint8ClampedArray, width: number, height: number }} image The page, drawn.
 * @param {Side} side With the edge as a share of the width.
 */
export const findBackground = (image, { left, edge }) => {
  /** @param {number} x */
  const behind = (x) => {
    const [color, count] = mostCommon(
      Array.from({ length: SAMPLES }, (_, index) =>
        colorAt(image, x, Math.floor(((index + 0.5) * image.height) / SAMPLES)),
      ),
    );
    return count > SAMPLES / 2 ? color : null;
  };
  const limit = Math.round(edge * image.width);
  // The margin of the sidebar, where there is no text.
  const start = left
    ? Math.round(limit * 0.04)
    : Math.round(image.width - (image.width - limit) * 0.04);
  const color = behind(start);
  if (!color || color === "#ffffff") return { color: null, share: left ? edge : 1 - edge };
  // From the text towards the other column, until the colour changes.
  const step = left ? 1 : -1;
  let end = limit;
  while (end > 0 && end < image.width - 1 && behind(end) === color) end += step;
  return { color, share: (left ? end : image.width - end) / image.width };
};

/** @param {HTMLCanvasElement} canvas */
const toPng = async (canvas) => {
  /** @type {Blob | null} */
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("The image could not be created");
  return new Uint8Array(await blob.arrayBuffer());
};

/**
 * Draws the first page to copy its colours and its photo, with the shape it has there.
 * @param {import('pdfjs-dist').PDFPageProxy} page
 * @param {Side | null} side
 * @param {Box | null} box
 * @returns {Promise<PageLook>}
 */
export const inspectPage = async (page, side, box) => {
  const viewport = page.getViewport({ scale: SCALE });
  const canvas = document.createElement("canvas");
  canvas.width = Math.min(viewport.width, 3000);
  canvas.height = Math.min(viewport.height, 4500);
  await page.render({ canvas, viewport }).promise;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("The page could not be drawn");

  /** @type {Sidebar | null} */
  let sidebar = null;
  if (side) {
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    const pageWidth = viewport.width / SCALE;
    const { color, share } = findBackground(image, { ...side, edge: side.edge / pageWidth });
    let swatch = null;
    if (color) {
      const dot = document.createElement("canvas");
      dot.width = 1;
      dot.height = 1;
      const paint = dot.getContext("2d");
      if (paint) {
        paint.fillStyle = color;
        paint.fillRect(0, 0, 1, 1);
        swatch = await toPng(dot);
      }
    }
    sidebar = { left: side.left, share, color, swatch };
  }

  /** @type {Photo | null} */
  let photo = null;
  if (box) {
    const cut = document.createElement("canvas");
    cut.width = Math.round(box.width * SCALE);
    cut.height = Math.round(box.height * SCALE);
    cut
      .getContext("2d")
      ?.drawImage(
        canvas,
        box.x * SCALE,
        box.y * SCALE,
        cut.width,
        cut.height,
        0,
        0,
        cut.width,
        cut.height,
      );
    const center = box.x + box.width / 2;
    const aside = side !== null && (side.left ? center < side.edge : center > side.edge);
    photo = { png: await toPng(cut), width: box.width, height: box.height, aside };
  }
  return { sidebar, photo };
};
