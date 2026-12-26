import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { fromText } from "../public/cv/extract.js";
import { joinWrapped, parseCv } from "../public/cv/parse.js";
import { improveCv, reviewCv } from "../public/cv/review.js";
import { createSpelling, isKnown, readDictionary } from "../public/cv/spelling.js";
import { correctLine, reviewWriting } from "../public/cv/writing.js";

/** @param {string} language */
const dictionary = async (language) => {
  const [rules, words] = await Promise.all(
    ["aff", "dic"].map((type) =>
      readFile(
        new URL(`../node_modules/dictionary-${language}/index.${type}`, import.meta.url),
        "utf8",
      ),
    ),
  );
  return readDictionary(rules, words);
};
const [english, spanish] = await Promise.all(["en", "es"].map(dictionary));
const correct = createSpelling([english, spanish]);

/** An invented CV cut as a PDF cuts it: topics after dots, titles in capitals, dates below. */
const WRAPPED = `Ana Example Sample
Granada · ana@example.com · 600 000 000
ABOUT
Recent chemistry graduate who wants to start in the quality department of a manufacturer of tablets.
Proactive, curious about medical devices and laboratory automation, and used to keeping careful
records.
EDUCATION
MASTER IN MANUFACTURING OF MEDICINES
· EXINV
· Stability of tablets and capsules. Cleaning of equipment. Pharmacovigilance and signal detection.
Stability of tablets and capsules. Packaging materials. Statistics for laboratories. Water systems.
Good Manufacturing Practice.
· 2025 – 2026 (in progress)
THESIS: COMPARISON OF THREE RAPID TESTS THAT DETECT ANTIBODIES AGAINST
HELYCOBACTER PYLORI
· 2019-2025
WORK EXPERIENCE
LABORATORY INTERN AT SANTA SOFÍA HOSPITAL
· Sample reception. Treatment validation. Shared calendars. Cleaning of glassware.
· March 2025 – May 2025
LANGUAGES
ENGLISH
· B2
DIGITAL SKILLS
SEARCHES WITH AI
OFFICE: EXCEL, POWER POINT`;

const read = () => improveCv(parseCv(joinWrapped(WRAPPED)), "en");
const findings = () => reviewCv(fromText(WRAPPED), read(), correct);

test("lines cut by the end of the paper are joined, and the others are not", () => {
  const cv = read();
  assert.deepEqual(
    cv.sections.map(({ kind, lines }) => [kind, lines.length]),
    [
      ["profile", 1],
      ["education", 6],
      ["experience", 3],
      ["skills", 2],
      ["languages", 2],
    ],
  );
  assert.match(
    cv.sections[1].lines[2],
    /signal detection\. Stability .* Good Manufacturing Practice\.$/,
  );
  assert.match(cv.sections[1].lines[4], /AGAINST HELYCOBACTER PYLORI$/);
  assert.equal(cv.sections[1].lines[5], "• 2019 – 2025");
});

test("short lines of a similar length are separate items", () => {
  const items = [
    "Tested 40 samples of raw material by HPLC",
    "Reviewed 12 procedures with the quality team",
    "Advised patients and reviewed the stock weekly",
  ].join("\n");
  assert.equal(joinWrapped(items), items);
});

test("the review gives the advice that a person would give", () => {
  const titles = findings().map(({ title }) => title);
  for (const expected of [
    /spelling/,
    /topics instead of what you did/,
    /leaves out keywords/,
    /repeated/,
    /everybody uses/,
    /no level/,
    /AI tools/,
    /Spanish is not among/,
    /when you can start/,
  ]) {
    assert.ok(
      titles.some((title) => expected.test(title)),
      `${expected} in ${titles.join("; ")}`,
    );
  }
  assert.ok(!titles.some((title) => /skills section$|master's is in progress/.test(title)));
});

test("a keyword is quoted as the CV says it, without adding anything", () => {
  const detail = findings().find(({ title }) => /leaves out keywords/.test(title))?.detail ?? "";
  assert.match(detail, /“medical devices”/);
  assert.doesNotMatch(detail, /MDR|validation/i);
});

test("experience in the wrong order is pointed out", () => {
  const review = (/** @type {string[]} */ years) =>
    reviewCv(
      fromText(""),
      parseCv(`Ana Example\nExperience\n${years.map((year) => `Intern\n${year}`).join("\n")}`),
    ).some(({ title }) => /most recent/.test(title));
  assert.equal(review(["2021 – 2022", "2023 – 2024"]), true);
  assert.equal(review(["2023 – present", "2021 – 2022"]), false);
});

test("the dictionaries know plurals, verbs and words with a prefix", () => {
  for (const word of ["laboratories", "unorganized", "validated"]) {
    assert.ok(isKnown(english, word), word);
  }
  for (const word of ["desviaciones", "redacté", "analizando", "farmacéuticas"]) {
    assert.ok(isKnown(spanish, word), word);
  }
  assert.ok(!isKnown(english, "transmited"));
  assert.ok(!isKnown(spanish, "responsavilidad"));
});

test("slips are corrected, also in capitals", () => {
  const fix = (/** @type {string} */ line) => correctLine(line, correct);
  assert.equal(fix("VIRUSES TRANSMITED BY TICKS"), "VIRUSES TRANSMITTED BY TICKS");
  assert.equal(fix("TESTS FOR HELYCOBACTER PYLORI"), "TESTS FOR HELICOBACTER PYLORI");
  assert.equal(fix("Tests for Helycobacter pylori"), "Tests for Helicobacter pylori");
  assert.equal(fix("Tuve la responsavilidad del archivo"), "Tuve la responsabilidad del archivo");
  assert.equal(fix("Word and power point"), "Word and PowerPoint");
});

test("names, technical words, addresses and British spellings are left alone", () => {
  for (const line of [
    "LABORATORY INTERN AT SANTA SOFÍA HOSPITAL",
    "• CESID",
    "Hospital Santa Sofía, Universidad de Granada",
    "Laboratorios Normon, Almirall y Grifols",
    "Dermopharmaceutical and pharmacotherapeutic counselling, haematology and labelling",
    "farmacovigilancia, espectrofotometría y microbiota",
    "sofia.exampel@example.com",
  ]) {
    assert.equal(correctLine(line, correct), line);
  }
});

test("terms are recognised in Spanish and quoted with their accents", () => {
  const cv = parseCv(
    [
      "Ana Ejemplo Prueba",
      "FORMACIÓN",
      "Máster en industria. Comunicación científica. Buena Práctica Clínica.",
      "Acceso a los mercados. Comunicación científica. Revisión de la literatura.",
      "EXPERIENCIA",
      "Validación del tratamiento en un hospital",
      "HABILIDADES",
      "Excel avanzado",
    ].join("\n"),
  );
  const details = reviewWriting(cv, null)
    .map(({ detail }) => detail)
    .join("\n");
  assert.match(details, /“buena práctica clínica”/);
  assert.match(details, /“acceso a los mercados”/);
  assert.match(details, /“revisión de la literatura”/);
  assert.match(details, /“comunicación científica”/);
  assert.doesNotMatch(details, /validaci/, "checking a prescription is not validating a process");
});
