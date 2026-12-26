import { SPANISH } from "./spanish.js";

/**
 * Language of the page. The code is written in English, and spanish.js has the translation.
 * @typedef {'es' | 'en'} Language
 * @typedef {keyof typeof SPANISH} Text
 */

/** @type {Language} */
let current = "en";

export const uiLanguage = () => current;

/** @param {Language} language */
export const setUiLanguage = (language) => {
  current = language;
};

/**
 * A text in the language of the page.
 * @param {Text} text
 * @param {...(string | number)} values The ones that replace {0}, {1}…
 */
export const t = (text, ...values) =>
  (current === "es" ? SPANISH[text] : text).replace(/\{(\d)\}/g, (_, index) =>
    String(values[Number(index)]),
  );

/** @param {string[]} items */
export const list = (items) => new Intl.ListFormat(current).format(items);
