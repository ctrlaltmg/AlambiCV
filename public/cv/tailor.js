import { t } from "../language.js";
import { detectLanguage, findTerms, normalize, TERMS } from "./lexicon.js";
import { cvToText, SECTIONS } from "./parse.js";

/**
 * @typedef {import('./parse.js').Cv} Cv
 * @typedef {import('./lexicon.js').Term} Term
 * @typedef {'fir' | 'licence' | 'agreement' | 'disability'} Need
 * @typedef {{ language: 'es' | 'en', terms: string[], years: number, needs: Need[] }} Requirements
 *   What an offer asks for, without its text. The terms are identifiers.
 * @typedef {{ language: 'es' | 'en', matched: Term[], missing: Term[], warnings: string[], years: number }} Comparison
 */

/** @type {Record<Need, RegExp>} */
const NEEDS = {
  fir: /\bfir\b|farmaceutic[oa] especialista|especialidad (?:en |de )?farmacia hospitalaria/,
  licence: /carn(?:et|e) de conducir|permiso de conducir|driving licen[cs]e/,
  agreement:
    /convenio (?:de practicas|con (?:la |tu )?universidad)|internship agreement|enrolled (?:in|at)/,
  disability: /certificado de discapacidad|disability certificate/,
};

/** @param {Need} need */
const warningFor = (need) =>
  ({
    fir: t("It mentions the FIR or a specialty: check whether it is essential."),
    licence: t("It asks for a driving licence."),
    agreement: t(
      "It asks for an internship agreement or enrolment: ask your master's office before applying.",
    ),
    disability: t("It mentions a disability certificate: check whether it is a requirement."),
  })[need];

/**
 * @param {string} title
 * @param {string} description
 * @returns {Requirements}
 */
export const requirementsOf = (title, description) => {
  const offer = `${title}\n${description}`;
  const plain = normalize(offer);
  const years = [
    ...plain.matchAll(
      /(\d{1,2})\s*(?:\+|-\s*\d{1,2}|(?:a|to|o mas|or more)\s*\d{0,2})?\s*(?:anos|years)[^.\n]{0,40}(?:experien|trayectoria)/g,
    ),
    ...plain.matchAll(
      /experien[^.\n]{0,40}?(\d{1,2})\s*(?:\+|(?:-|a|to)\s*\d{1,2})?\s*(?:anos|years)/g,
    ),
  ].map((match) => Number(match[1]));
  return {
    language: detectLanguage(description || title),
    terms: findTerms(offer).map(({ id }) => id),
    years: years.length > 0 ? Math.min(...years) : 0,
    needs: /** @type {Need[]} */ (Object.keys(NEEDS)).filter((need) => NEEDS[need].test(plain)),
  };
};

/**
 * Compares a CV with what an offer asks for.
 * @param {Cv} cv
 * @param {Requirements} requirements
 * @returns {Comparison}
 */
export const compare = (cv, { language, terms, years, needs }) => {
  const own = new Set(findTerms(cvToText(cv)).map(({ id }) => id));
  const asked = TERMS.filter(({ id }) => terms.includes(id));
  const experience = years >= 2 ? [t("It asks for at least {0} years of experience.", years)] : [];
  return {
    language,
    years,
    matched: asked.filter(({ id }) => own.has(id)),
    missing: asked.filter(({ id }) => !own.has(id)),
    warnings: [...experience, ...needs.map(warningFor)],
  };
};

/**
 * Adapts a CV to an offer: it puts first what the offer asks for and uses its words. It never
 * adds a skill unless the person has confirmed it.
 * @param {Cv} cv
 * @param {string} title
 * @param {Comparison} comparison
 * @param {'es' | 'en'} language Language of the CV.
 * @param {ReadonlySet<string>} confirmed Identifiers of the missing terms the person does have.
 * @returns {Cv}
 */
export const tailorCv = (cv, title, comparison, language, confirmed) => {
  const { matched, missing } = comparison;
  const relevance = (/** @type {string} */ text) => {
    const plain = normalize(text);
    return matched.filter(({ pattern }) => pattern.test(plain)).length;
  };
  /** @param {string[]} items */
  const byRelevance = (items) => items.toSorted((a, b) => relevance(b) - relevance(a));

  const added = missing.filter(({ id }) => confirmed.has(id)).map((entry) => entry[language]);
  const sections = cv.sections.map((section) => {
    const heading = { ...section, title: SECTIONS[section.kind][language] };
    if (section.kind !== "skills") return heading;
    const lines = section.lines.map((line) => {
      // "Label: a, b, c" keeps its label; a sentence with commas is left alone.
      const [, label = "", list = line] = /^([^:,]{1,40}:\s*)(.*)$/.exec(line) ?? [];
      const items = list.replace(/\.$/, "").split(/,\s*(?![^(]*\))/);
      const isList = items.length > 2 && items.every((item) => item.length < 60);
      if (!isList) return line;
      const bullet = !label && line.startsWith("• ") ? "• " : "";
      return `${label}${bullet}${byRelevance(items.map((item) => item.replace(/^• /, ""))).join(", ")}`;
    });
    return { ...heading, lines: [...added.map((skill) => `• ${skill}`), ...byRelevance(lines)] };
  });
  if (added.length > 0 && !sections.some(({ kind }) => kind === "skills")) {
    sections.push({
      kind: "skills",
      title: SECTIONS.skills[language],
      lines: added.map((skill) => `• ${skill}`),
    });
  }
  // Employers add "(m/f/d)" or "(H/M)" to their titles.
  const position = title.replace(/\s*\(?\b[mfhdxw](?:[/,][mfhdxw]){1,3}\b\)?/gi, "").trim();
  // Said as an application, so that nobody reads it as a job the person already holds.
  const headline = `${language === "es" ? "Candidatura" : "Application"}: ${position}`;
  return { ...cv, headline, sections };
};
