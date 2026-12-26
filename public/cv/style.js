import { normalize } from "./lexicon.js";
import { sectionKind } from "./parse.js";

/**
 * Look of a CV, taken from the original so that the new version is recognisable. Sizes in points.
 * @typedef {{ size: number, color: string, bold: boolean, italic: boolean, upper: boolean, centered: boolean }} TextStyle
 * @typedef {{ font: string, body: TextStyle, name: TextStyle, heading: TextStyle, aside: Aside | null, photo: Photo | null }} Style
 * @typedef {{ sidebar: Sidebar, body: TextStyle, heading: TextStyle, sections: Set<string>, name: boolean, contact: boolean }} Aside
 *   A sidebar, and what goes in it.
 * @typedef {import('./pdf-look.js').Photo} Photo
 * @typedef {import('./pdf-look.js').Sidebar} Sidebar
 * @typedef {{ text: string, aside: boolean, font: string, size: number, color: string, bold: boolean, italic: boolean, centered: boolean }} Look
 */

/** @type {Style} */
export const SIMPLE_STYLE = {
  font: "Calibri",
  body: { size: 10.5, color: "#000000", bold: false, italic: false, upper: false, centered: false },
  name: { size: 18, color: "#000000", bold: true, italic: false, upper: false, centered: false },
  heading: { size: 13, color: "#1d3a7a", bold: true, italic: false, upper: false, centered: false },
  aside: null,
  photo: null,
};

/**
 * Name of the font family inside a PDF font name: "ABCDEF+OpenSans-SemiBold" → "Open Sans".
 * @param {string} name
 */
export const fontFamily = (name) => {
  const family = name
    .replace(/^[A-Z]{6}\+/, "")
    .replace(/[-,_].*$/, "")
    .replace(/(?:PS)?MT$|PS$/, "")
    .replace(/(?:Semi|Extra)?(?:Bold|Light|Regular|Italic|Medium|Black)+$/, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[^\p{L}\p{N} ]/gu, "")
    .trim();
  return family || SIMPLE_STYLE.font;
};

/**
 * The value that covers most characters.
 * @param {Look[]} looks
 * @param {(look: Look) => string} key
 */
const mostUsed = (looks, key) => {
  /** @type {Map<string, { look: Look, count: number }>} */
  const counts = new Map();
  for (const look of looks) {
    const entry = counts.get(key(look)) ?? { look, count: 0 };
    entry.count += look.text.length;
    counts.set(key(look), entry);
  }
  return [...counts.values()].sort((a, b) => b.count - a.count)[0]?.look;
};

/** @param {string} color From 0, black, to 255, white. */
const brightness = (color) => {
  const [red, green, blue] = [1, 3, 5].map((start) =>
    Number.parseInt(color.slice(start, start + 2), 16),
  );
  return 0.299 * red + 0.587 * green + 0.114 * blue;
};

/**
 * A light text may have been on a dark strip that the new version lacks.
 * @param {string} color
 * @param {string} background
 */
const readable = (color, background) => {
  if (Math.abs(brightness(color) - brightness(background)) > 85) return color;
  return brightness(background) > 128 ? "#000000" : "#ffffff";
};

/**
 * @param {Look | undefined} look
 * @param {TextStyle} fallback
 * @param {[number, number]} sizes Smallest and biggest sensible size.
 * @param {string} [background]
 * @returns {TextStyle}
 */
const toStyle = (look, fallback, [smallest, biggest], background = "#ffffff") =>
  look
    ? {
        size: Math.min(biggest, Math.max(smallest, Math.round(look.size * 2) / 2)),
        color: readable(look.color, background),
        bold: look.bold,
        italic: look.italic,
        upper: /\p{L}{3}/u.test(look.text) && look.text === look.text.toUpperCase(),
        centered: look.centered,
      }
    : { ...fallback, color: readable(fallback.color, background) };

/** @param {TextStyle} look @returns {TextStyle} */
const plain = (look) => ({ ...look, bold: false, italic: false, upper: false, centered: false });

/**
 * The styles of a part of the page: the main column or the sidebar.
 * @param {Look[]} looks
 * @param {string} name
 * @param {string} [background]
 */
const partStyle = (looks, name, background) => {
  const headings = looks.filter(({ text }) => sectionKind(text));
  const rest = looks.filter(
    ({ text }) => !sectionKind(text) && normalize(text) !== normalize(name),
  );
  const main = mostUsed(rest, (look) => `${look.font} ${look.size.toFixed(1)} ${look.color}`);
  const body = plain(toStyle(main, SIMPLE_STYLE.body, [8, 13], background));
  const heading = mostUsed(headings, (look) =>
    [look.size.toFixed(1), look.color, look.bold, look.italic, look.centered].join(),
  );
  return {
    font: fontFamily(main?.font ?? ""),
    body,
    heading: toStyle(heading, SIMPLE_STYLE.heading, [body.size, 24], background),
  };
};

/**
 * @param {Look[]} looks One for each line of the original.
 * @param {string} name
 * @param {import('./pdf-look.js').PageLook | null} [page]
 * @returns {Style}
 */
export const deriveStyle = (looks, name, page = null) => {
  const sidebar = page?.sidebar ?? null;
  // Without the sidebar, everything goes in the same column.
  const main = sidebar ? looks.filter(({ aside }) => !aside) : looks;
  const side = sidebar ? looks.filter(({ aside }) => aside) : [];
  const nameLook = looks.find(({ text }) => normalize(text) === normalize(name));
  const nameAside = side.some((look) => look === nameLook);
  const background = sidebar?.color ?? undefined;
  return {
    ...partStyle(main, name),
    name: toStyle(nameLook, SIMPLE_STYLE.name, [12, 36], nameAside ? background : undefined),
    aside: sidebar && {
      ...partStyle(side, name, background),
      sidebar,
      sections: new Set(side.flatMap(({ text }) => sectionKind(text) ?? [])),
      name: nameAside,
      contact: side.some(({ text }) => /@|\d{3}[\s.-]?\d{3}/.test(text)),
    },
    photo: page?.photo ?? null,
  };
};

/**
 * @typedef {'name' | 'subtitle' | 'contact' | 'heading' | 'bullet' | 'text'} BlockType
 * @typedef {{ type: BlockType, text: string, aside: boolean }} Block A paragraph and its column.
 */

/**
 * The paragraphs of a CV in order, for any kind of file.
 * @param {import('./parse.js').Cv} cv
 * @param {Style} look
 * @returns {Block[]}
 */
export const toBlocks = (cv, { aside }) => {
  const contact = [cv.city, cv.phone, cv.email, ...cv.links].filter(Boolean);
  const nameAside = aside?.name ?? false;
  const contactAside = aside?.contact ?? false;
  /** @type {Block[]} */
  const blocks = [
    { type: "name", text: cv.name, aside: nameAside },
    { type: "subtitle", text: cv.headline, aside: nameAside },
    // A sidebar is too narrow for all of it in a line.
    ...(contactAside ? contact : [contact.join(" | ")]).map((text) => ({
      type: /** @type {const} */ ("contact"),
      text,
      aside: contactAside,
    })),
    ...cv.sections.flatMap(({ kind, title, lines }) => {
      const place = { aside: aside?.sections.has(kind) ?? false };
      return [
        { type: /** @type {const} */ ("heading"), text: title, ...place },
        ...lines.map((line) =>
          line.startsWith("• ")
            ? { type: /** @type {const} */ ("bullet"), text: line.slice(2), ...place }
            : { type: /** @type {const} */ ("text"), text: line, ...place },
        ),
      ];
    }),
  ];
  return blocks.filter(({ text }) => text);
};
