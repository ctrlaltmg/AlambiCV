import { writeDocx } from "./cv/docx.js";
import { editDocx } from "./cv/docx-edit.js";
import { deriveStyle, SIMPLE_STYLE, toBlocks } from "./cv/style.js";
import { byId, h } from "./dom.js";
import { showWord } from "./print-word.js";

/**
 * @typedef {import('./cv/parse.js').Cv} Cv
 * @typedef {import('./cv/extract.js').Source} Source
 * @typedef {import('./cv/style.js').TextStyle} TextStyle
 * @typedef {{ cv: Cv, language: 'es' | 'en', translated: boolean, source: Source, original: Cv, suffix?: string }} Output
 *   The source is null when the person prefers the simple design.
 */

/** @param {string} text */
const fileName = (text) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\w]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);

/** @param {Output} output */
const styleOf = ({ source, original }) =>
  source?.type === "pdf" ? deriveStyle(source.looks, original.name, source.page) : SIMPLE_STYLE;

/** The CV as a Word file, inside the original one if it was of that type. @param {Output} output */
const toWord = async (output) => {
  const { cv, language, translated, source } = output;
  return source?.type === "docx"
    ? await editDocx(source.buffer, cv, translated)
    : writeDocx(cv, language, styleOf(output));
};

/** @param {Output} output */
export const downloadDocx = async (output) => {
  const { cv, suffix = "" } = output;
  const url = URL.createObjectURL(
    new Blob([await toWord(output)], {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    }),
  );
  h("a", { href: url, download: `${fileName(`CV ${cv.name} ${suffix}`)}.docx` }).click();
  // The download needs the address for a moment after the click.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
};

/**
 * @template {HTMLElement} Element
 * @param {Element} element
 * @param {TextStyle} look
 */
const dress = (element, look) => {
  Object.assign(element.style, {
    fontSize: `${look.size}pt`,
    color: look.color,
    fontWeight: look.bold ? "700" : "400",
    fontStyle: look.italic ? "italic" : "normal",
    textTransform: look.upper ? "uppercase" : "none",
    textAlign: look.centered ? "center" : "left",
  });
  return element;
};

/** @param {import('./cv/style.js').Photo} photo */
const photoElement = async ({ png, width, height }) => {
  const url = URL.createObjectURL(new Blob([/** @type {BlobPart} */ (png)], { type: "image/png" }));
  const image = h("img", { src: url, alt: "" });
  Object.assign(image.style, { width: `${width}pt`, height: `${height}pt` });
  await image.decode();
  URL.revokeObjectURL(url);
  return image;
};

/**
 * Lays the CV out on the sheet that is printed, with the look of the original.
 * @param {Output} output
 * @param {HTMLElement} sheet
 */
const layOut = async (output, sheet) => {
  const style = styleOf(output);
  const { font, body, name, heading, aside, photo } = style;
  sheet.style.fontFamily = `"${font}", Calibri, Carlito, Arial, sans-serif`;

  /** @param {boolean} inSidebar */
  const column = async (inSidebar) => {
    const looks = inSidebar && aside ? aside : { body, heading };
    const intro = { ...looks.body, centered: name.centered && !inSidebar };
    const create = {
      name: (/** @type {string} */ text) => dress(h("h1", {}, text), name),
      subtitle: (/** @type {string} */ text) =>
        dress(h("p", {}, text), { ...intro, size: intro.size + 1.5 }),
      contact: (/** @type {string} */ text) => dress(h("p", {}, text), intro),
      heading: (/** @type {string} */ text) => dress(h("h2", {}, text), looks.heading),
      bullet: (/** @type {string} */ text) => h("ul", {}, h("li", {}, text)),
      text: (/** @type {string} */ text) => h("p", {}, text),
    };
    const hasPhoto = photo && (photo.aside && Boolean(aside)) === inSidebar;
    return dress(
      h(
        "div",
        {},
        hasPhoto && (await photoElement(photo)),
        ...toBlocks(output.cv, style)
          .filter((block) => block.aside === inSidebar)
          .map(({ type, text }) => create[type](text)),
      ),
      looks.body,
    );
  };

  const main = await column(false);
  if (!aside) {
    sheet.replaceChildren(main);
    return;
  }
  const { left, share, color } = aside.sidebar;
  const side = await column(true);
  const percent = `${(share * 100).toFixed(1)}%`;
  sheet.classList.add("columns");
  sheet.style.gridTemplateColumns = left ? `${percent} 1fr` : `1fr ${percent}`;
  sheet.replaceChildren(...(left ? [side, main] : [main, side]));
  // On the root, so that the colour reaches the end of the last page.
  document.documentElement.style.setProperty(
    "--print-background",
    `linear-gradient(to ${left ? "right" : "left"}, ${color ?? "#ffffff"} ${percent}, #ffffff ${percent})`,
  );
};

/**
 * Prints the CV alone. "Save as PDF" in the print window gives a PDF with real text.
 * @param {Output} output
 */
export const printCv = async (output) => {
  const { cv, language, source, suffix = "" } = output;
  const sheet = byId("sheet");
  sheet.replaceChildren();
  sheet.removeAttribute("style");
  sheet.className = "";
  sheet.lang = language;
  let cleanUp = () => {};
  if (source?.type === "docx") {
    sheet.className = "word";
    cleanUp = await showWord((await toWord(output)).buffer, sheet);
  } else await layOut(output, sheet);

  const title = document.title;
  document.title = fileName(`CV ${cv.name} ${suffix}`);
  window.addEventListener(
    "afterprint",
    () => {
      document.title = title;
      cleanUp();
      sheet.replaceChildren();
      document.documentElement.style.removeProperty("--print-background");
    },
    { once: true },
  );
  window.print();
};
