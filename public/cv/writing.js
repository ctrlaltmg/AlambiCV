import { list, t } from "../language.js";
import { detectLanguage, findTerms, normalize } from "./lexicon.js";

/**
 * Advice on how a CV is written, beyond what an automatic system needs.
 * @typedef {import('./parse.js').Cv} Cv
 * @typedef {import('./parse.js').SectionKind} SectionKind
 * @typedef {import('./review.js').Finding} Finding
 */

/** Names that people write in several ways. @type {[RegExp, string][]} */
const PRODUCTS = [
  [/\bpower\s+point\b/gi, "PowerPoint"],
  [/\blinked\s+in\b/gi, "LinkedIn"],
  [/\bexcell\b/gi, "Excel"],
  [/\bchat\s+gpt\b/gi, "ChatGPT"],
];

/** @param {string} line */
const isCapitals = (line) =>
  (line.match(/\p{L}/gu)?.length ?? 0) > 3 && line === line.toUpperCase();

/** Places where people study and work, whose names look like mistakes to a dictionary. */
const INSTITUTION =
  /universi|hospital|cl[ií]nic|farmacia |pharmacy|pharma\b|facult|colegio|school|college|institut|centro |center|centre|laboratori|fundaci|foundation|\bat\b|\bs\.? ?[al]\b/i;

/**
 * A phrase found in the plain text, with the accents that the CV gives it.
 * @param {string} source
 * @param {string} phrase
 */
const withAccents = (source, phrase) => {
  const written = source.normalize("NFC").replace(/\s+/g, " ").toLowerCase();
  const start = normalize(written).indexOf(phrase);
  return start < 0 ? phrase : written.slice(start, start + phrase.length);
};

/** In capitals, a short word is often an acronym or a name. */
const ENOUGH_CAPITALS = 8;

/**
 * Corrects a line. Words that may be a name are only compared with the technical ones: those
 * that start with a capital, and those in capitals if they are short or the line names a place.
 * @param {string} line
 * @param {import('./spelling.js').Correct} correct
 */
export const correctLine = (line, correct) => {
  const inCapitals = isCapitals(line);
  const hasNames = inCapitals && INSTITUTION.test(line);
  const checked = line.replace(/(?<![\p{L}\d@./_-])\p{L}+(?![\p{L}\d@_]|[./-]\p{L})/gu, (word) => {
    const isPlain = inCapitals
      ? !hasNames && word.length >= ENOUGH_CAPITALS
      : word === word.toLowerCase();
    return correct(word, !isPlain) ?? word;
  });
  return PRODUCTS.reduce(
    (text, [pattern, name]) => text.replace(pattern, inCapitals ? name.toUpperCase() : name),
    checked,
  );
};

/** @param {string} line */
const phrasesOf = (line) =>
  normalize(line)
    .split(/[.;•:]|, /)
    .map((phrase) => phrase.trim())
    .filter((phrase) => phrase.includes(" "));

/**
 * What a pattern finds, up to the end of the word: some look only for its beginning.
 * @param {string} text
 * @param {RegExp} pattern
 */
const wholeWords = (text, pattern) => {
  const found = pattern.exec(text);
  return found && found[0] + (/^[a-z]*/.exec(text.slice(found.index + found[0].length))?.[0] ?? "");
};

/** Phrases that a section says more than once, alone or inside another. @param {string[]} lines */
const repeatedPhrases = (lines) => {
  const phrases = lines.flatMap(phrasesOf);
  return [...new Set(phrases)].filter(
    (phrase) =>
      phrase.length > 12 &&
      !INSTITUTION.test(phrase) &&
      phrases.filter((other) => ` ${other} `.includes(` ${phrase} `)).length > 1,
  );
};

/** Year in which each job ended, in the order of the CV. @param {string[]} lines */
const endYears = (lines) =>
  lines.flatMap((line) => {
    const years = line.match(/\b(?:19|20)\d{2}\b/g);
    if (/actual|present|today|hoy/i.test(line) && years) return [9999];
    return years ? [Number(years.at(-1))] : [];
  });

const CLICHES =
  /pro-?activ[eoa]|team player|hard.?working|(?:strong )?willingness to learn|eager to learn|fast learner|quick learner|motivated|passionate|dynamic person|trabajador[a]?\b|ganas de aprender|(?:persona )?dinamic[oa]|responsable y|motivad[oa]|apasionad[oa]|resolutiv[oa]/g;

const OFFICE = /\b(?:excel|office|word|ofimatica)\b/;
const LEVEL =
  /advanced|intermediate|basic|proficien|expert|avanzad|intermedi|basic|nivel|level|pivot|tablas? dinamicas?|macros|vlookup|buscarv|formulas/;
const AI = /\b(?:ai|ia|inteligencia artificial|artificial intelligence)\b/;
const AI_NAMES = /chatgpt|claude|copilot|gemini|perplexity|midjourney/;

/**
 * @param {Cv} cv
 * @param {import('./spelling.js').Correct | null} correct Null until the dictionaries are loaded.
 * @returns {Finding[]}
 */
export const reviewWriting = (cv, correct) => {
  /** @type {Finding[]} */
  const findings = [];
  /** @param {string} title @param {string} detail @param {Partial<Finding>} [more] */
  const add = (title, detail, more) => findings.push({ level: "warning", title, detail, ...more });
  /** @param {SectionKind} kind */
  const linesOf = (kind) =>
    cv.sections.filter((section) => section.kind === kind).flatMap(({ lines }) => lines);
  const all = cv.sections.flatMap(({ lines }) => lines);

  const spelling = correct
    ? all.flatMap((before) => {
        const after = correctLine(before, correct);
        return after === before ? [] : [{ before, after }];
      })
    : [];
  if (spelling.length > 0) {
    add(
      t("Possible spelling mistakes"),
      t("A mistake makes a keyword invisible to a system. Check that each change is right."),
      { rewrites: spelling },
    );
  }

  const topics = linesOf("experience").filter((line) => {
    const phrases = line.split(/[.;]\s*/).filter(Boolean);
    const words = line.split(/\s+/).length;
    return phrases.length >= 3 && words / phrases.length <= 7;
  });
  if (topics.length > 0) {
    add(
      t("The experience lists topics instead of what you did"),
      t(
        "Write one line for each task, starting with a verb and saying with what, how much or what for. For example, “Reviewed the stock every week and removed expired medicines”. The lines to split: {0}.",
        list(topics.map((line) => t("“{0}”", `${line.replace(/^• /, "").slice(0, 60)}…`))),
      ),
    );
  }

  const skills = linesOf("skills");
  // The dictionary of terms covers more than each CV says, so its own words are shown.
  const inSkills = findTerms(normalize(skills.join("\n")));
  const whole = all.join("\n");
  const text = normalize(whole);
  const elsewhere = findTerms(text)
    .filter((term) => !inSkills.includes(term))
    .flatMap(({ pattern }) => wholeWords(text, pattern) ?? []);
  if (skills.length > 0 && elsewhere.length > 0) {
    add(
      t("The skills section leaves out keywords that you mention elsewhere"),
      t(
        "Add only the ones you have worked with and can talk about in an interview: {0}.",
        list(elsewhere.map((phrase) => t("“{0}”", withAccents(whole, phrase)))),
      ),
    );
  }

  const repeated = [...new Set(cv.sections.flatMap(({ lines }) => repeatedPhrases(lines)))];
  if (repeated.length > 0) {
    add(
      t("Some phrases are repeated"),
      t(
        "Say each thing once and use the room for something new: {0}.",
        list(repeated.map((phrase) => t("“{0}”", withAccents(whole, phrase)))),
      ),
    );
  }

  const cliches = normalize(linesOf("profile").join(" ")).match(CLICHES) ?? [];
  if (cliches.length > 0) {
    add(
      t("The profile uses phrases that everybody uses"),
      t(
        "Replace them with a fact that shows it, and name the area where you want to work: {0}.",
        list([...new Set(cliches)].map((phrase) => t("“{0}”", withAccents(whole, phrase)))),
      ),
    );
  }

  const tools = normalize(skills.join(" "));
  if (OFFICE.test(tools) && !LEVEL.test(tools)) {
    add(
      t("The office programs have no level"),
      t(
        "Say what you can do with them, above all with Excel: for example “Excel: pivot tables and lookup formulas”.",
      ),
    );
  }
  if (AI.test(tools) && !AI_NAMES.test(tools)) {
    add(
      t("It does not say which AI tools you use"),
      t("Name them and what you use them for, for example to search scientific literature."),
    );
  }

  const years = endYears(linesOf("experience"));
  if (years.some((year, index) => index > 0 && year > years[index - 1])) {
    add(
      t("The experience does not start with the most recent"),
      t("Put the latest one first and go backwards: it is what recruiters expect."),
    );
  }

  const languages = normalize(linesOf("languages").join(" "));
  if (
    detectLanguage(whole) === "en" &&
    languages &&
    !/espanol|castellano|spanish/.test(languages)
  ) {
    add(
      t("Spanish is not among your languages"),
      t("Add it with its level, for example “native”, so that nobody has to guess it."),
    );
  }

  const capitals = all.filter((line) => isCapitals(line) && line.length > 35);
  if (capitals.length > 1) {
    add(
      t("Long titles are in capitals"),
      t(
        "They take more effort to read. Use capitals only for the names of the sections. For example, change: {0}.",
        t("“{0}”", capitals[0]),
      ),
    );
  }

  if (
    /in progress|en curso|expected|previst/.test(text) &&
    !/convenio|agreement|disponib|availab|incorporacion/.test(text)
  ) {
    add(
      t("It does not say when you can start"),
      t(
        "Add to the profile from which date, how many hours a day, and whether your master's can sign an internship agreement. Some internships ask for one.",
      ),
    );
  }
  return findings;
};
