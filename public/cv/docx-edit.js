import { escapeXml, isMargin, largestText, scanParagraphs, withoutFallback } from "./docx.js";
import { collapse, isStandardHeading, outline, parseCv, SECTIONS, spanishCity } from "./parse.js";
import { cleanLine } from "./review.js";
import { readZip, writeZip } from "./zip.js";

/**
 * @typedef {import('./parse.js').Cv} Cv
 * @typedef {import('./parse.js').Entry} Entry
 * @typedef {import('./parse.js').SectionKind} SectionKind
 * @typedef {import('./docx.js').Paragraph} Paragraph
 * @typedef {{ paragraph: number, index: number, raw: string }} Place A line and the paragraph that has it.
 * @typedef {{ start: number, end: number, text: string }} Edit
 */

const LINKS = "word/_rels/document.xml.rels";
const PROPERTIES = "docProps/core.xml";
// The preview of macOS hangs when any of these namespaces is missing, used or not.
const EMPTY_PROPERTIES =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"></cp:coreProperties>';
const APP_PROPERTIES = "docProps/app.xml";
const TYPED_BULLET = /^\s*([-–—*•▪●○◦‣·►]\s*)/;

/**
 * Pairs the old lines with the new ones: equal lines first, and what is left between them in order.
 * @param {string[]} before
 * @param {string[]} after
 * @returns {{ old: number | null, next: number | null }[]}
 */
export const alignLines = (before, after) => {
  const common = Array.from({ length: before.length + 1 }, () =>
    new Array(after.length + 1).fill(0),
  );
  for (let i = before.length - 1; i >= 0; i -= 1) {
    for (let j = after.length - 1; j >= 0; j -= 1) {
      common[i][j] =
        before[i] === after[j]
          ? common[i + 1][j + 1] + 1
          : Math.max(common[i + 1][j], common[i][j + 1]);
    }
  }
  /** @type {{ old: number | null, next: number | null }[]} */
  const pairs = [];
  /** @type {number[]} */
  let removed = [];
  /** @type {number[]} */
  let added = [];
  const flush = () => {
    for (let k = 0; k < Math.max(removed.length, added.length); k += 1) {
      pairs.push({ old: removed[k] ?? null, next: added[k] ?? null });
    }
    removed = [];
    added = [];
  };
  let i = 0;
  let j = 0;
  while (i < before.length || j < after.length) {
    if (i < before.length && j < after.length && before[i] === after[j]) {
      flush();
      pairs.push({ old: i, next: j });
      i += 1;
      j += 1;
    } else if (j >= after.length || (i < before.length && common[i + 1][j] >= common[i][j + 1])) {
      removed.push(i);
      i += 1;
    } else {
      added.push(j);
      j += 1;
    }
  }
  flush();
  return pairs;
};

/** @param {string} text */
const runs = (text) =>
  text
    .split("\n")
    .map((line) => `<w:t xml:space="preserve">${escapeXml(line)}</w:t>`)
    .join("<w:br/>");

/**
 * Changes the text of a paragraph and touches only the characters that differ, so a line with
 * half its words in bold keeps them.
 * @param {Paragraph} paragraph
 * @param {string} text
 * @returns {Edit[]}
 */
const replaceText = ({ units, text: old }, text) => {
  let prefix = 0;
  while (prefix < Math.min(old.length, text.length) && old[prefix] === text[prefix]) prefix += 1;
  let suffix = 0;
  const longest = Math.min(old.length, text.length) - prefix;
  while (suffix < longest && old.at(-1 - suffix) === text.at(-1 - suffix)) suffix += 1;
  const middle = text.slice(prefix, text.length - suffix);

  /** @type {Edit[]} */
  const edits = [];
  const removesText = prefix < old.length - suffix;
  let position = 0;
  let placed = false;
  for (const unit of units) {
    const from = position;
    const to = position + unit.text.length;
    position = to;
    const touched = from < old.length - suffix && to > prefix;
    /** @type {boolean} */
    const insertsHere =
      !placed && middle !== "" && from <= prefix && prefix <= to && (touched || !removesText);
    if (!touched && !insertsHere) continue;
    const head = unit.text.slice(0, Math.max(0, prefix - from));
    const tail = unit.text.slice(
      Math.max(0, Math.min(unit.text.length, old.length - suffix - from)),
    );
    edits.push({
      start: unit.start,
      end: unit.end,
      text: runs(head + (insertsHere ? middle : "") + tail),
    });
    placed ||= insertsHere;
  }
  return edits;
};

/**
 * A new paragraph with the look of another one.
 * @param {string} xml
 * @param {string} text
 * @param {boolean} [plain] Without its bullet.
 */
const cloneParagraph = (xml, text, plain = false) => {
  let format = /<w:pPr>[\s\S]*?<\/w:pPr>/.exec(xml)?.[0] ?? "";
  format = format.replace(/<w:sectPr[\s\S]*?<\/w:sectPr>/, "");
  if (plain) format = format.replace(/<w:numPr>[\s\S]*?<\/w:numPr>/, "");
  const run =
    /<w:r(?:\s[^>]*)?>\s*(<w:rPr>[\s\S]*?<\/w:rPr>)/.exec(xml.replace(format, ""))?.[1] ?? "";
  return `<w:p>${format}<w:r>${run}${runs(text)}</w:r></w:p>`;
};

/** @param {string} text */
const withoutBullet = (text) => text.replace(/^• /, "");

/** @param {string} line @param {string} model */
const inCaseOf = (line, model) =>
  /\p{L}{3}/u.test(model) && model === model.toUpperCase() ? line.toUpperCase() : line;

/** The changes to a document, collected before touching it. */
class Draft {
  /** @type {Map<number, (string | null)[]>} New lines of the paragraphs that change. */
  #changed = new Map();
  /** @type {Map<number, { before: string, after: string }>} New paragraphs around another. */
  #inserted = new Map();

  /** @param {string} body @param {string} marginText Text of headers and footers. */
  constructor(body, marginText) {
    this.body = body;
    this.paragraphs = scanParagraphs(body);
    /** @type {(Place | null)[]} Null for the lines of headers and footers. */
    this.places = [];
    /** @type {string[]} */
    const lines = [];
    for (const line of marginText.split("\n").map(collapse).filter(Boolean)) {
      lines.push(line);
      this.places.push(null);
    }
    this.paragraphs.forEach(({ text }, paragraph) => {
      text.split("\n").forEach((raw, index) => {
        if (!collapse(raw)) return;
        lines.push(collapse(raw));
        this.places.push({ paragraph, index, raw });
      });
    });
    this.entries = outline(lines, largestText(body, this.paragraphs));
    this.original = parseCv(lines.join("\n"), largestText(body, this.paragraphs));
  }

  /**
   * Position of the lines in the body that have a role.
   * @param {...Entry['role']} roles
   */
  find(...roles) {
    return this.entries.flatMap(({ role }, index) =>
      this.places[index] && roles.includes(role) ? [index] : [],
    );
  }

  /** @param {number} paragraph */
  #lines(paragraph) {
    const lines = this.#changed.get(paragraph) ?? this.paragraphs[paragraph].text.split("\n");
    this.#changed.set(paragraph, lines);
    return lines;
  }

  /** @param {number} entry @param {string | null} text Null removes the line. */
  setLine(entry, text) {
    const place = this.places[entry];
    if (place) this.#lines(place.paragraph)[place.index] = text;
  }

  /** @param {number} paragraph @param {(line: string) => string} change */
  changeParagraph(paragraph, change) {
    const lines = this.#lines(paragraph);
    for (const [index, line] of lines.entries()) if (line) lines[index] = change(line);
  }

  /** @param {number} entry @param {'before' | 'after'} side @param {string} xml */
  insert(entry, side, xml) {
    const place = this.places[entry];
    if (!place) return;
    const current = this.#inserted.get(place.paragraph) ?? { before: "", after: "" };
    current[side] += xml;
    this.#inserted.set(place.paragraph, current);
  }

  /** @param {number} entry */
  xmlOf(entry) {
    const place = this.places[entry];
    if (!place) return "";
    const { start, end } = this.paragraphs[place.paragraph];
    return this.body.slice(start, end);
  }

  /** @param {number} index @returns {Edit[]} */
  #textEdits(index) {
    const lines = this.#changed.get(index);
    if (!lines) return [];
    const paragraph = this.paragraphs[index];
    const { start, end } = paragraph;
    const text = lines.filter((line) => line !== null).join("\n");
    if (text === paragraph.text) return [];
    const holdsMore = /<w:(?:drawing|pict|object|sectPr)\b|<w:p[ >][\s\S]*<w:p[ >]/.test(
      this.body.slice(start, end),
    );
    // A table cell needs a paragraph, so only one that follows another can go.
    const follows = /<\/w:p>\s*$/.test(this.body.slice(Math.max(0, start - 200), start));
    return !text && follows && !holdsMore
      ? [{ start, end, text: "" }]
      : replaceText(paragraph, text);
  }

  finish() {
    const edits = this.paragraphs.flatMap(({ start, end }, index) => {
      const { before, after } = this.#inserted.get(index) ?? { before: "", after: "" };
      return [
        ...this.#textEdits(index),
        ...(before ? [{ start, end: start, text: before }] : []),
        ...(after ? [{ start: end, end, text: after }] : []),
      ];
    });
    return applyEdits(this.body, edits);
  }
}

/** @param {string} xml @param {Edit[]} edits */
const applyEdits = (xml, edits) =>
  // From the end, so the positions of the ones left to do stay valid.
  edits
    .sort((a, b) => b.start - a.start || b.end - a.end)
    .reduce(
      (result, { start, end, text }) => result.slice(0, start) + text + result.slice(end),
      xml,
    );

/**
 * A section that the original does not have goes at the end, or below its empty heading.
 * @param {Draft} draft
 * @param {number | undefined} heading Its own heading, if there is one.
 * @param {string} title
 * @param {string[]} lines
 */
const addSection = (draft, heading, title, lines) => {
  const model = draft.find("content").at(-1) ?? draft.places.length - 1;
  const other = draft.find("heading").at(-1);
  const titleXml =
    heading !== undefined || other === undefined
      ? ""
      : cloneParagraph(draft.xmlOf(other), inCaseOf(title, draft.entries[other].line));
  draft.insert(
    heading ?? draft.places.length - 1,
    "after",
    titleXml + lines.map((line) => cloneParagraph(draft.xmlOf(model), line, true)).join(""),
  );
};

/**
 * @param {Draft} draft
 * @param {{ index: number, text: string }[]} slots Lines of the original.
 * @param {string[]} lines New ones.
 */
const updateLines = (draft, slots, lines) => {
  const pairs = alignLines(
    slots.map(({ text }) => text),
    lines,
  );
  /** @type {number | null} */
  let previous = null;
  for (const { old, next } of pairs) {
    const slot = old === null ? null : slots[old];
    const line = next === null ? null : withoutBullet(lines[next]);
    if (slot && line === null) draft.setLine(slot.index, null);
    else if (slot && line !== null) {
      const core = withoutBullet(slot.text);
      const raw = draft.places[slot.index]?.raw ?? "";
      // The bullet typed in the original stays.
      if (core !== line) {
        draft.setLine(slot.index, raw.includes(core) ? raw.replace(core, () => line) : line);
      }
    } else if (line !== null) {
      const model = previous ?? slots[0].index;
      const bullet = TYPED_BULLET.exec(draft.places[model]?.raw ?? "")?.[1] ?? "";
      draft.insert(
        model,
        previous === null ? "before" : "after",
        cloneParagraph(draft.xmlOf(model), bullet + line),
      );
    }
    if (slot) previous = slot.index;
  }
};

/**
 * @param {Draft} draft
 * @param {Cv} cv
 * @param {boolean} translated
 */
const updateSections = (draft, cv, translated) => {
  for (const kind of /** @type {SectionKind[]} */ (Object.keys(SECTIONS))) {
    const sections = cv.sections.filter((section) => section.kind === kind);
    const lines = sections.flatMap((section) => section.lines);
    const ofKind = (/** @type {number} */ index) => draft.entries[index].kind === kind;
    const headings = draft.find("heading").filter(ofKind);
    const slots = draft
      .find("content")
      .filter(ofKind)
      .map((index) => ({ index, text: cleanLine(draft.entries[index].text) }));
    for (const { index, text } of slots) if (!text) draft.setLine(index, null);
    const kept = slots.filter(({ text }) => text);

    if (lines.length === 0) {
      for (const index of [...headings, ...kept.map((slot) => slot.index)]) {
        draft.setLine(index, null);
      }
      continue;
    }
    const [{ title }] = sections;
    if (headings.length > 0) {
      const { line } = draft.entries[headings[0]];
      if (translated || !isStandardHeading(line, kind)) {
        draft.setLine(headings[0], inCaseOf(title, line));
      }
    }
    if (kept.length === 0) addSection(draft, headings.at(-1), title, lines);
    else updateLines(draft, kept, lines);
  }
};

/**
 * Changes the contact details that differ and adds the ones that the body lacks.
 * @param {Draft} draft
 * @param {Cv} cv
 * @returns {(text: string, isContact: boolean) => string} The same changes, for other parts.
 */
const updateContact = (draft, cv) => {
  const { original, paragraphs } = draft;
  const contacts = draft.find("contact");
  const contactText = contacts.map((index) => draft.entries[index].line).join(" ");
  // "Seville" is recognised as Sevilla, but the file has it the other way.
  const city =
    contactText.match(/\p{L}+/gu)?.find((word) => spanishCity(word) === original.city) ??
    original.city;
  /** @param {string} old @param {string} value */
  const differs = (old, value) => Boolean(old && value && old !== value);
  /** @type {[string, string][]} */
  const anywhere = [
    [original.name, cv.name],
    [original.email, cv.email],
    [original.phone, cv.phone],
    ...cv.links.map(
      (link, index) => /** @type {[string, string]} */ ([original.links[index] ?? "", link]),
    ),
  ];
  const swaps = anywhere.filter(([old, value]) => differs(old, value));
  /** @param {string} text @param {boolean} isContact */
  const swap = (text, isContact) => {
    // The city can also be part of the name of a university, which must not change.
    const all = isContact && differs(original.city, cv.city) ? [...swaps, [city, cv.city]] : swaps;
    return all.reduce((result, [old, value]) => result.replaceAll(old, () => value), text);
  };

  const contactParagraphs = new Set(contacts.map((index) => draft.places[index]?.paragraph));
  paragraphs.forEach(({ text }, index) => {
    const isContact = contactParagraphs.has(index);
    if (swap(text, isContact) !== text) {
      draft.changeParagraph(index, (line) => swap(line, isContact));
    }
  });

  const bodyText = paragraphs.map(({ text }) => text).join("\n");
  const missing = [
    !contactText.includes(city || "\n") && cv.city,
    ...anywhere.slice(1).map(([old, value]) => !(old && bodyText.includes(old)) && value),
  ].filter(Boolean);
  const [name] = draft.find("name");
  const anchor = name ?? draft.places.findIndex(Boolean);
  // The text after the name: a sidebar before it can have white letters for its background.
  const texts = draft.find("contact", "content");
  const model = texts.find((index) => index > anchor) ?? texts[0] ?? anchor;
  for (const line of [cv.headline, missing.join(" | ")].filter(Boolean)) {
    draft.insert(
      anchor,
      name === undefined ? "before" : "after",
      cloneParagraph(draft.xmlOf(model), line, true),
    );
  }
  return swap;
};

/**
 * Writes the new content inside the original Word file: fonts, colours, columns, tables and
 * images stay as they were, and only the text that has changed is touched.
 * @param {ArrayBuffer} buffer
 * @param {Cv} cv
 * @param {boolean} translated The new content is in another language, headings included.
 */
export const editDocx = async (buffer, cv, translated = false) => {
  const files = await readZip(buffer);
  const decoder = new TextDecoder();
  const xmlOf = (/** @type {string} */ name) => withoutFallback(decoder.decode(files.get(name)));
  const margins = [...files.keys()].filter(isMargin);
  const marginText = margins.flatMap((name) => scanParagraphs(xmlOf(name)).map(({ text }) => text));

  const draft = new Draft(xmlOf("word/document.xml"), marginText.join("\n"));
  updateSections(draft, cv, translated);
  const swap = updateContact(draft, cv);

  /** @type {Record<string, string | Uint8Array>} */
  const output = Object.fromEntries(files);
  output["word/document.xml"] = draft.finish();
  for (const name of margins) {
    const xml = xmlOf(name);
    output[name] = applyEdits(
      xml,
      scanParagraphs(xml).flatMap((paragraph) => {
        const text = swap(paragraph.text, true);
        return text === paragraph.text ? [] : replaceText(paragraph, text);
      }),
    );
  }
  const { email } = draft.original;
  if (files.has(LINKS) && email && cv.email) {
    output[LINKS] = xmlOf(LINKS).replaceAll(
      `mailto:${email}`,
      () => `mailto:${escapeXml(cv.email)}`,
    );
  }
  // The properties of the file can hold the name of somebody else, a company or old titles.
  if (files.has(PROPERTIES)) output[PROPERTIES] = EMPTY_PROPERTIES;
  if (files.has(APP_PROPERTIES)) {
    output[APP_PROPERTIES] = xmlOf(APP_PROPERTIES).replace(
      /<(Company|Manager)>[^<]*<\/\1>/g,
      "<$1></$1>",
    );
  }
  return writeZip(output);
};
