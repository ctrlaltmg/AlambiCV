/**
 * Spelling checker that runs in the browser, with the open dictionaries of Hunspell. A dictionary
 * is a list of words with marks, and each mark stands for the endings or prefixes it takes.
 * @typedef {{ flag: string, strip: string, add: string, next: string, condition: RegExp | null }} Rule
 * @typedef {{ words: Map<string, string>, suffixes: Map<string, Rule[]>, prefixes: Map<string, Rule[]> }} Dictionary
 * @typedef {(word: string, onlyTrade?: boolean) => string | null} Correct
 *   The right spelling, or null if there is nothing to say. A word that may be a name is only
 *   compared with the technical ones, because a name can look like a mistake.
 */

/** @param {string} rules The .aff file. @param {string} list The .dic file. @returns {Dictionary} */
export const readDictionary = (rules, list) => {
  /** @type {Dictionary} */
  const dictionary = { words: new Map(), suffixes: new Map(), prefixes: new Map() };
  for (const line of rules.split(/\r?\n/)) {
    const [type, flag, strip, added, condition] = line.trim().split(/\s+/);
    if ((type !== "SFX" && type !== "PFX") || condition === undefined) continue;
    const [add, next = ""] = added.split("/");
    const isSuffix = type === "SFX";
    const affixes = isSuffix ? dictionary.suffixes : dictionary.prefixes;
    const key = add === "0" ? "" : add;
    const rule = {
      flag,
      strip: strip === "0" ? "" : strip,
      add: key,
      next,
      condition:
        condition === "." ? null : new RegExp(isSuffix ? `${condition}$` : `^${condition}`),
    };
    affixes.set(key, [...(affixes.get(key) ?? []), rule]);
  }
  for (const line of list.split(/\r?\n/).slice(1)) {
    const [word, flags = ""] = line.split("/");
    if (word) dictionary.words.set(word, (dictionary.words.get(word) ?? "") + flags);
  }
  return dictionary;
};

const LONGEST_AFFIX = 12;

/**
 * Whether a word is in the dictionary, or comes from one that is and that takes all these marks.
 * @param {Dictionary} dictionary
 * @param {string} word
 * @param {string} [flags]
 * @param {number} [depth]
 * @returns {boolean}
 */
export const isKnown = (dictionary, word, flags = "", depth = 0) => {
  const own = dictionary.words.get(word);
  if (own !== undefined && [...flags].every((flag) => own.includes(flag))) return true;
  if (depth === 3) return false;

  /** @param {Rule} rule @param {string} root */
  const comesFrom = ({ flag, next, condition }, root) =>
    root.length > 1 &&
    (!condition || condition.test(root)) &&
    isKnown(
      dictionary,
      root,
      flag + [...flags].filter((each) => !next.includes(each)).join(""),
      depth + 1,
    );

  for (let length = 0; length <= Math.min(LONGEST_AFFIX, word.length - 1); length += 1) {
    const cut = word.length - length;
    const suffixes = dictionary.suffixes.get(word.slice(cut)) ?? [];
    if (suffixes.some((rule) => comesFrom(rule, word.slice(0, cut) + rule.strip))) return true;
    const prefixes = length > 0 ? (dictionary.prefixes.get(word.slice(0, length)) ?? []) : [];
    if (prefixes.some((rule) => comesFrom(rule, rule.strip + word.slice(length)))) return true;
  }
  return false;
};

/** Words of the trade that general dictionaries lack, and that are often misspelt. */
const TRADE = new Set(
  `bioequivalence bioequivalencia biosimilar biotechnology biotecnología chromatography cromatografía
  cosmetovigilance cosmetovigilancia counselling dermopharmaceutical dermofarmacéutica
  dermofarmacia excipient excipiente farma farmacocinética farmacodinamia farmacoeconomía farmacoterapéutica
  farmacoterapéutico farmacovigilancia helicobacter immunology lyophilisation lyophilization liofilización
  microbiota microbioma microbiome nutraceutical parafarmacia parapharmaceutical parafarmacéutica pharmacokinetics
  pharmacodynamics pharmacoeconomics pharmacotherapeutic pharmacotherapy pharmacovigilance
  pharmaceutical pylori spectrophotometry espectrofotometría spectrometry espectrometría
  predictively stakeholder transformative traceability trazabilidad`.split(/\s+/),
);

const VOWELS = "aeiouáéíóú";
/** Letters that people take for one another, by sound or by place on the keyboard. */
const CONFUSED = [VOWELS, "bv", "gj", "scz", "ckq", "iy", "mn", "nñ", "uüw"];
/** Shorter words have too many others that look like them. */
const ENOUGH_LETTERS = 9;

const withoutAccents = (/** @type {string} */ word) => word.normalize("NFD").replace(/\p{M}/gu, "");

/**
 * The words that a common slip would have turned into this one: accents, a letter doubled or
 * not, two in the wrong order, one for another that sounds alike, or a vowel left out.
 * Any other change more often turns a technical word into an unrelated one.
 * @param {string} word
 */
const neighbours = (word) => {
  /** @type {string[]} */
  const likely = [];
  /** @type {string[]} */
  const others = [];
  for (let index = 0; index < word.length; index += 1) {
    const [before, letter, after] = [word.slice(0, index), word[index], word.slice(index + 1)];
    likely.push(before + letter + letter + after);
    if (letter === after[0]) likely.push(before + after);
    if (after) likely.push(before + after[0] + letter + after.slice(1));
    for (const group of CONFUSED.filter((letters) => letters.includes(letter))) {
      for (const other of group) others.push(before + other + after);
    }
    if (index > 0 && word.length >= ENOUGH_LETTERS) {
      for (const vowel of VOWELS) others.push(before + vowel + letter + after);
    }
  }
  const accents = others.filter((other) => withoutAccents(other) === withoutAccents(word));
  return [...accents, ...likely, ...others];
};

/** British spellings, which the American dictionary lacks. @param {string} word */
const american = (word) =>
  word
    .replace(/ll(?=ed|ing|er|or)/, "l")
    .replace(/our(?=$|s|ed|ing|able|ite)/, "or")
    .replace(/is(?=e[ds]?$|ing$|ation|ers?$)/, "iz")
    .replace(/^enq/, "inq")
    .replace(/lment/, "llment")
    .replace(/dgement/, "dgment")
    .replace(/ilful/, "illful")
    .replace(/ys(?=e[ds]?$|ing$)/, "yz")
    .replace(/[ao]e/, "e")
    .replace(/tre(?=s?$)/, "ter")
    .replace(/ence$/, "ense")
    .replace(/ogue(?=s?$)/, "og")
    .replace(/mme(?=s?$)/, "m");

/**
 * Says something only when a known word is one letter away. A technical name that no dictionary
 * has is therefore left alone.
 * @param {Dictionary[]} dictionaries
 * @returns {Correct}
 */
export const createSpelling = (dictionaries) => {
  /** @type {Map<string, string | null>} */
  const answers = new Map();
  /** @param {string} word */
  const known = (word) =>
    TRADE.has(word) || dictionaries.some((dictionary) => isKnown(dictionary, word));
  /** @param {string} lower */
  const isRight = (lower) =>
    [lower, lower[0].toUpperCase() + lower.slice(1), american(lower)].some(known);

  return (word, onlyTrade = false) => {
    const lower = word.toLowerCase();
    if (!/^\p{L}{5,25}$/u.test(word)) return null;
    const key = `${lower} ${onlyTrade}`;
    let answer = answers.get(key);
    if (answer === undefined) {
      const isGood = onlyTrade ? (/** @type {string} */ other) => TRADE.has(other) : known;
      answer = isRight(lower) ? null : (neighbours(lower).find(isGood) ?? null);
      answers.set(key, answer);
    }
    if (!answer) return null;
    if (word === word.toUpperCase()) return answer.toUpperCase();
    return word === lower ? answer : answer[0].toUpperCase() + answer.slice(1);
  };
};

/** Downloads the dictionaries from this same site. The words to check stay here. */
export const loadSpelling = async () => {
  const folder = new URL("../vendor/spelling/", import.meta.url);
  const load = async (/** @type {string} */ name) => {
    const response = await fetch(new URL(name, folder));
    if (!response.ok) throw new Error("The dictionary could not be downloaded");
    return response.text();
  };
  return createSpelling(
    await Promise.all(
      ["en", "es"].map(async (language) =>
        readDictionary(
          ...(await Promise.all([load(`${language}-rules.txt`), load(`${language}-words.txt`)])),
        ),
      ),
    ),
  );
};
