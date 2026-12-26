import { t } from "../language.js";
import { readDocx } from "./docx.js";
import { findPhoto, imageBoxes, inspectPage } from "./pdf-look.js";

/**
 * Where the text came from, to give the new version the look of the original.
 * @typedef {{ type: 'docx', buffer: ArrayBuffer } | { type: 'pdf', looks: import('./style.js').Look[], page: import('./pdf-look.js').PageLook | null } | null} Source
 */

/**
 * What an automatic system gets from a file, and the layout problems found on the way.
 * @typedef {{
 *   text: string, pages: number | null, scanned: boolean, columns: boolean, tables: boolean,
 *   textBoxes: boolean, images: boolean, headerText: string, largestText: string, source: Source
 * }} Extraction
 * @typedef {{ text: string, x: number, y: number, width: number, size: number, font?: string, color?: string, bold?: boolean, italic?: boolean }} Piece
 * @typedef {{ y: number, pieces: Piece[] }} Row
 */

export const MAX_FILE_BYTES = 10_000_000;
const MAX_PAGES = 15;
const MAX_SCANNED_PAGES = 5;
/** Width of a sheet of A4 in points, the measure of a PDF. */
export const PAGE_WIDTH = 595;

/** An error whose message is meant for the person using the page. */
export class ReadError extends Error {}

/**
 * Joins pieces of text into rows, by height on the page.
 * @param {Piece[]} pieces
 */
const toRows = (pieces) => {
  /** @type {Row[]} */
  const rows = [];
  for (const piece of pieces.toSorted((a, b) => b.y - a.y || a.x - b.x)) {
    const row = rows.at(-1);
    if (row && Math.abs(row.y - piece.y) < Math.max(2, piece.size * 0.4)) row.pieces.push(piece);
    else rows.push({ y: piece.y, pieces: [piece] });
  }
  for (const row of rows) row.pieces.sort((a, b) => a.x - b.x);
  return rows;
};

/** @param {Row} row */
const rowText = ({ pieces }) => {
  let text = "";
  let end = Number.NEGATIVE_INFINITY;
  for (const piece of pieces) {
    if (text && piece.x - end > piece.size * 0.15) text += " ";
    text += piece.text;
    end = piece.x + piece.width;
  }
  return text.replace(/\s+/g, " ").trim();
};

/**
 * The text in the biggest letters, which on a CV is nearly always the name.
 * @param {Piece[]} pieces
 */
const findLargest = (pieces) => {
  const visible = pieces.filter((piece) => piece.text.trim());
  const size = Math.max(0, ...visible.map((piece) => piece.size));
  return toRows(visible.filter((piece) => piece.size > size * 0.95))
    .slice(0, 2)
    .map(rowText)
    .join(" ");
};

/**
 * Finds the vertical gap between two columns: a height of the page that almost no row crosses,
 * with plenty of text on both sides. Dates aligned to the right are too little text to count.
 * @param {Row[]} rows
 * @param {number} pageWidth
 */
const findGutter = (rows, pageWidth) => {
  const pieces = rows.flatMap((row) => row.pieces);
  const total = pieces.reduce((sum, piece) => sum + piece.text.length, 0);
  if (rows.length < 12) return null;
  for (let x = pageWidth * 0.25; x <= pageWidth * 0.75; x += 4) {
    const crossing = pieces.filter((piece) => piece.x < x - 2 && piece.x + piece.width > x + 2);
    if (crossing.length > rows.length * 0.08) continue;
    const right = pieces.filter((piece) => piece.x >= x - 2);
    const rightLength = right.reduce((sum, piece) => sum + piece.text.length, 0);
    const share = rightLength / total;
    if (share > 0.2 && share < 0.8 && new Set(right.map((piece) => piece.y)).size >= 8) return x;
  }
  return null;
};

/**
 * The columns of a page, or a single one with everything. The main column goes first: it usually
 * starts with the name, and a sidebar rarely does.
 * @param {Piece[]} pieces
 * @param {number} pageWidth
 */
const splitColumns = (pieces, pageWidth) => {
  const visible = pieces.filter((piece) => piece.text.trim());
  const gutter = findGutter(toRows(visible), pageWidth);
  if (gutter === null) return [visible];
  const length = (/** @type {Piece[]} */ side) =>
    side.reduce((sum, piece) => sum + piece.text.length, 0);
  return [
    visible.filter((piece) => piece.x < gutter - 2),
    visible.filter((piece) => piece.x >= gutter - 2),
  ].sort((a, b) => length(b) - length(a));
};

/**
 * @param {Piece[]} pieces
 * @param {number} pageWidth
 */
export const layoutPage = (pieces, pageWidth) => {
  const sides = splitColumns(pieces, pageWidth);
  return {
    columns: sides.length > 1,
    text: sides.map((side) => toRows(side).map(rowText).join("\n")).join("\n"),
  };
};

/** @param {unknown} value */
const toHex = (value) =>
  typeof value === "string" && /^#[\da-f]{6}$/i.test(value) ? value.toLowerCase() : null;

/**
 * Gives each piece its colour. The page draws the same letters in the same order, with the
 * changes of colour in between.
 * @param {Piece[]} pieces
 * @param {{ fnArray: number[], argsArray: any[] }} operators
 * @param {typeof import('pdfjs-dist').OPS} OPS
 */
const addColors = (pieces, { fnArray, argsArray }, OPS) => {
  let color = "#000000";
  /** @type {string[]} */
  const saved = [];
  let letters = "";
  /** @type {string[]} */
  const colors = [];
  fnArray.forEach((operator, index) => {
    if (operator === OPS.setFillRGBColor) color = toHex(argsArray[index]?.[0]) ?? color;
    else if (operator === OPS.save) saved.push(color);
    else if (operator === OPS.restore) color = saved.pop() ?? color;
    else if (operator === OPS.showText) {
      for (const glyph of argsArray[index]?.[0] ?? []) {
        for (const letter of (glyph?.unicode ?? "").replace(/\s/g, "")) {
          letters += letter;
          for (let unit = 0; unit < letter.length; unit += 1) colors.push(color);
        }
      }
    }
  });
  let cursor = 0;
  for (const piece of pieces) {
    const wanted = piece.text.replace(/\s/g, "");
    const found = wanted ? letters.indexOf(wanted, cursor) : -1;
    if (found < 0) continue;
    piece.color = colors[found];
    cursor = found + wanted.length;
  }
};

/**
 * @param {Piece[]} pieces
 * @param {number} pageWidth
 * @param {boolean} aside
 * @returns {import('./style.js').Look[]}
 */
const toLooks = (pieces, pageWidth, aside) =>
  toRows(pieces.filter((piece) => piece.text.trim())).map((row) => {
    const main = row.pieces.reduce((a, b) => (b.text.length > a.text.length ? b : a));
    const left = row.pieces[0].x;
    const last = row.pieces[row.pieces.length - 1];
    const right = pageWidth - last.x - last.width;
    return {
      text: rowText(row),
      aside,
      font: main.font ?? "",
      size: main.size,
      color: main.color ?? "#000000",
      bold: main.bold ?? false,
      italic: main.italic ?? false,
      centered: left > pageWidth * 0.2 && Math.abs(left - right) < pageWidth * 0.04,
    };
  });

/**
 * @param {Piece[][]} sides The main column and the sidebar, if there is one.
 * @returns {import('./pdf-look.js').Side | null}
 */
const sidebarOf = ([main, side]) => {
  if (!side) return null;
  const start = (/** @type {Piece[]} */ pieces) => Math.min(...pieces.map(({ x }) => x));
  const left = start(side) < start(main);
  // Halfway between the text of one and the start of the other.
  const [first, second] = left ? [side, main] : [main, side];
  const next = start(second);
  const ends = first.map(({ x, width }) => x + width).filter((end) => end < next);
  return { left, edge: (Math.max(0, ...ends) + next) / 2 };
};

/**
 * @param {ArrayBuffer} buffer
 * @param {typeof import('pdfjs-dist')} pdfjs
 * @param {typeof inspectPage | null} [inspect] It needs to draw, which only a browser can do.
 * @returns {Promise<Extraction>}
 */
export const readPdf = async (buffer, pdfjs, inspect = null) => {
  const task = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    enableXfa: false,
    // Includes the names of the fonts.
    fontExtraProperties: true,
    stopAtErrors: false,
    verbosity: 0,
  });
  try {
    const pdf = await task.promise;
    const imageOperators = new Set([
      pdfjs.OPS.paintImageXObject,
      pdfjs.OPS.paintInlineImageXObject,
    ]);
    const texts = [];
    /** @type {import("./style.js").Look[]} */
    const looks = [];
    let columns = false;
    let images = false;
    let largestText = "";
    /** @type {import("./pdf-look.js").PageLook | null} */
    let look = null;
    for (let number = 1; number <= Math.min(pdf.numPages, MAX_PAGES); number += 1) {
      const page = await pdf.getPage(number);
      const { items } = await page.getTextContent();
      // This also loads the fonts, whose names are needed below.
      const operators = await page.getOperatorList();
      /** @param {string} id */
      const fontOf = (id) => {
        const font = page.commonObjs.has(id) ? page.commonObjs.get(id) : null;
        const name = String(font?.name ?? "");
        return {
          font: name,
          bold: Boolean(font?.bold) || /bold|black|heavy/i.test(name),
          italic: Boolean(font?.italic) || /italic|oblique/i.test(name),
        };
      };
      /** @type {Piece[]} */
      const pieces = items.flatMap((item) =>
        "str" in item
          ? [
              {
                text: item.str,
                x: item.transform[4],
                y: item.transform[5],
                width: item.width,
                size: Math.hypot(item.transform[2], item.transform[3]) || 10,
                ...fontOf(item.fontName),
              },
            ]
          : [],
      );
      if (number === 1) largestText = findLargest(pieces);
      addColors(pieces, operators, pdfjs.OPS);
      const { width, height } = page.getViewport({ scale: 1 });
      const layout = layoutPage(pieces, width);
      const sides = splitColumns(pieces, width);
      if (number === 1 && inspect) {
        const photo = findPhoto(imageBoxes(operators, pdfjs.OPS, height));
        const side = sidebarOf(sides);
        // Without its colours and its photo, the text is still useful.
        if (side || photo) look = await inspect(page, side, photo).catch(() => null);
      }
      looks.push(
        ...(layout.columns ? sides : [pieces]).flatMap((side, index) =>
          toLooks(side, width, index > 0),
        ),
      );
      texts.push(layout.text);
      columns ||= layout.columns;
      images ||= operators.fnArray.some((operator) => imageOperators.has(operator));
    }
    const text = texts.join("\n").trim();
    return {
      text,
      pages: pdf.numPages,
      scanned: text.length < 100,
      columns,
      tables: false,
      textBoxes: false,
      images,
      headerText: "",
      largestText,
      source: { type: "pdf", looks, page: look },
    };
  } finally {
    await task.destroy();
  }
};

/** @param {string} text @returns {Extraction} */
export const fromText = (text) => ({
  text,
  pages: null,
  scanned: false,
  columns: false,
  tables: false,
  textBoxes: false,
  images: false,
  headerText: "",
  largestText: "",
  source: null,
});

// The @ of an address is often taken for a loose letter: "ana G example.com".
const MISREAD_AT = /([\w.+-]{2,}) [G©®] ((?:[\w-]+\.)+[a-z]{2,4})\b/g;

/** @param {Piece[][]} pages @returns {Extraction} */
const fromScan = (pages) => ({
  ...fromText(
    pages
      .map((pieces) => layoutPage(pieces, PAGE_WIDTH).text)
      .join("\n")
      .replace(MISREAD_AT, "$1@$2"),
  ),
  largestText: findLargest(pages[0] ?? []),
  scanned: true,
});

/**
 * Draws the pages of a scanned PDF, for the text recognition to look at.
 * @param {ArrayBuffer} buffer
 * @param {typeof import('pdfjs-dist')} pdfjs
 */
const drawPages = async (buffer, pdfjs) => {
  const task = pdfjs.getDocument({ data: new Uint8Array(buffer), enableXfa: false, verbosity: 0 });
  try {
    const pdf = await task.promise;
    /** @type {HTMLCanvasElement[]} */
    const canvases = [];
    for (let number = 1; number <= Math.min(pdf.numPages, MAX_SCANNED_PAGES); number += 1) {
      const page = await pdf.getPage(number);
      const { width } = page.getViewport({ scale: 1 });
      // About 240 dots per inch on a sheet of A4: enough to read, and safe for any page size.
      const viewport = page.getViewport({ scale: 2000 / width });
      const canvas = document.createElement("canvas");
      canvas.width = viewport.width;
      canvas.height = Math.min(viewport.height, 4000);
      await page.render({ canvas, viewport }).promise;
      canvases.push(canvas);
    }
    return canvases;
  } finally {
    await task.destroy();
  }
};

/**
 * Reads a CV inside the browser. The file is never uploaded.
 * @param {File} file
 * @param {() => Promise<typeof import('pdfjs-dist')>} loadPdfjs
 * @param {(images: (HTMLCanvasElement | File)[]) => Promise<Piece[][]>} recognize
 * @returns {Promise<Extraction>}
 */
export const readFile = async (file, loadPdfjs, recognize) => {
  if (file.size > MAX_FILE_BYTES) {
    throw new ReadError(t("The file is over 10 MB. Export it with smaller images and try again."));
  }
  const buffer = await file.arrayBuffer();
  // The content decides the type: an extension can be wrong.
  const signature = String.fromCharCode(...new Uint8Array(buffer.slice(0, 4)));
  const isPdf = signature === "%PDF";
  const isImage = signature === "\u0089PNG" || signature.startsWith("\u00ff\u00d8\u00ff");
  if (!isPdf && !isImage && signature !== "PK\u0003\u0004") {
    throw new ReadError(
      t(
        "Only PDF, Word (.docx), JPG and PNG files can be read. Export it in one of those formats or paste the text.",
      ),
    );
  }
  /** @type {Extraction} */
  let result;
  try {
    if (isImage) result = fromScan(await recognize([file]));
    else if (isPdf) {
      const pdfjs = await loadPdfjs();
      result = await readPdf(buffer.slice(0), pdfjs, inspectPage);
      if (result.scanned) {
        const scan = fromScan(await recognize(await drawPages(buffer, pdfjs)));
        result = { ...scan, pages: result.pages };
      }
    } else result = await readDocx(buffer);
  } catch {
    throw new ReadError(
      t(
        "The file could not be read: it may be damaged or have a password. Try exporting it again or paste the text.",
      ),
    );
  }
  if (result.text.trim().length < 100) {
    throw new ReadError(
      t("Hardly any text was recognised. Try a sharper, straighter image, or paste the text."),
    );
  }
  return result;
};
