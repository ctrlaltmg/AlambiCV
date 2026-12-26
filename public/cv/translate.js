import { SECTIONS } from "./parse.js";

/**
 * @typedef {import('./translator.js').Language} Language
 * @typedef {import('./parse.js').Cv} Cv
 */

/**
 * Words of the trade that a general translator gets wrong. Some change to a clearer synonym
 * before translating, and the others are corrected afterwards.
 * @type {Record<Language, Record<'before' | 'after', [RegExp, string][]>>} By the language of the text.
 */
const GLOSSARY = {
  es: {
    before: [
      [/\b(?:TFM|trabajo (?:de )?fin de m[aá]ster)\b/gi, "Tesis de máster"],
      [/\bTFG\b/g, "Trabajo de fin de grado"],
      [/\boficinas? de farmacia\b/gi, "farmacia comunitaria"],
      [/\bprácticas tuteladas\b/gi, "Prácticas supervisadas"],
      [/\bnota media\b/gi, "calificación media"],
      [/\btitulad[oa] en\b/gi, "Graduado en"],
      [/\bfarmacéutic[oa] adjunt[oa]\b/gi, "Farmacéutico asistente"],
    ],
    after: [
      [/\bIA\b/g, "AI"],
      [/\bPNTs?\b/g, "SOP"],
      [/\bNCF\b/g, "GMP"],
      [/\bBPL\b/g, "GLP"],
      [/\bBPC\b/g, "GCP"],
      [/\bBPD\b/g, "GDP"],
      [/\bstandard work(?:ing)? procedures\b/gi, "standard operating procedures"],
    ],
  },
  en: {
    before: [
      [/\bplacement\b/gi, "internship"],
      [/\bintern\b/gi, "internship"],
    ],
    after: [
      [/\bAI\b/g, "IA"],
      // The name in Spanish law, and the one that offers use.
      [/\bdispositivos médicos\b/gi, "productos sanitarios"],
      [/\bdispositivo médico\b/gi, "producto sanitario"],
      [/\bbuenas? prácticas? clínicas?\b/gi, "Buenas Prácticas Clínicas"],
      [/\bacceso a los mercados\b/gi, "Acceso al mercado"],
      [/\bSOPs?\b/g, "PNT"],
      [/\bGMP\b/g, "NCF"],
      [/\bGLP\b/g, "BPL"],
      [/\bGCP\b/g, "BPC"],
      [/\bGDP\b/g, "BPD"],
      [/\buna maestría\b/gi, "un máster"],
      [/\bmaestría\b/gi, "Máster"],
      [/\b(?:licenciatura|programa de grado) en\b/gi, "Grado en"],
      [
        /\bproyecto (?:de grado final|final de grado|de fin de grado)\b/gi,
        "Trabajo de Fin de Grado",
      ],
    ],
  },
};

/** @param {string} text @param {[RegExp, string][]} changes */
const applyAll = (text, changes) =>
  changes.reduce((result, [pattern, replacement]) => result.replace(pattern, replacement), text);

/** @param {string} line */
const isCapitals = (line) => /\p{Lu}{2}.*\p{Lu}{4}/u.test(line) && line === line.toUpperCase();

/** Short words that a title leaves in small letters, in both languages. */
const LINKS = new Set(
  "a al and at by con de del e el en for from in la las los o of on or para por the to with y".split(
    " ",
  ),
);
const ACRONYMS = new Set([
  "AI",
  "IA",
  "EMA",
  "FDA",
  "AEMPS",
  "ICH",
  "ISO",
  "CRO",
  "CRA",
  "UE",
  "EU",
]);

/**
 * The translator leaves words of a line in capitals undone, or takes names for common words.
 * Written like a title, it does well.
 * @param {string} line
 */
export const toTitle = (line) =>
  line.replace(/[\p{L}\p{M}]+(?:['’]\p{L}+)?/gu, (word, position) => {
    if (ACRONYMS.has(word) || !/[AEIOUYÁÉÍÓÚÜª]/.test(word)) return word;
    const small = word.toLowerCase();
    if (position > 0 && LINKS.has(small)) return small;
    return word[0] + small.slice(1);
  });

/** @param {string} text @returns {string[]} */
const abbreviations = (text) => text.match(/\b[A-Z]{2,6}(?=s?\b)/g) ?? [];

/**
 * Puts back the abbreviations that the translator scrambles, such as GLP turned into LPG.
 * @param {string} original
 * @param {string} translated
 */
export const keepAbbreviations = (original, translated) => {
  const before = abbreviations(original);
  const after = abbreviations(translated);
  const missing = before.filter((word) => !after.includes(word));
  const invented = after.filter((word) => !before.includes(word));
  // With different amounts there is no telling which one is which.
  if (missing.length !== invented.length) return translated;
  return invented.reduce(
    (text, word, index) => text.replace(new RegExp(`\\b${word}(?=s?\\b)`), missing[index]),
    translated,
  );
};

/**
 * The CV with the headings of another language and the text still to be translated by hand.
 * @param {Cv} cv
 * @param {Language} to
 * @returns {Cv}
 */
export const copyFor = (cv, to) => ({
  ...cv,
  sections: cv.sections.map((section) => ({
    ...section,
    title: SECTIONS[section.kind][to],
    lines: [...section.lines],
  })),
});

/**
 * @param {Cv} cv
 * @param {Language} from
 * @param {Language} to
 * @param {import('./translator.js').Translate} translate
 * @returns {Promise<Cv>}
 */
export const translateCv = async (cv, from, to, translate) => {
  const copy = copyFor(cv, to);
  // Dates and numbers on their own need no translation.
  const places = copy.sections.flatMap(({ lines }) =>
    lines.flatMap((line, index) => (/\p{L}{2}/u.test(line) ? [{ lines, index }] : [])),
  );
  const bullet = (/** @type {string} */ line) => (line.startsWith("• ") ? "• " : "");
  const { before, after } = GLOSSARY[from];
  const capitals = places.map(({ lines, index }) => isCapitals(lines[index]));
  const originals = places.map(({ lines, index }, order) => {
    const text = lines[index].slice(bullet(lines[index]).length);
    return applyAll(capitals[order] ? toTitle(text) : text, before);
  });
  const translated = await translate(originals);
  places.forEach(({ lines, index }, order) => {
    const kept = keepAbbreviations(originals[order], translated[order]);
    // "Mª" is short for María, and the translator reads it as "Ma".
    const named = originals[order].includes("Mª") ? kept.replace(/\bMa\b/, "Mª") : kept;
    const text = applyAll(named, after).trim();
    lines[index] = bullet(lines[index]) + (capitals[order] ? text.toUpperCase() : text);
  });
  return copy;
};
