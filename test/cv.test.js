import assert from "node:assert/strict";
import { test } from "node:test";
import { fromText } from "../public/cv/extract.js";
import { detectLanguage, findTerms, TERMS } from "../public/cv/lexicon.js";
import { cvToText, parseCv } from "../public/cv/parse.js";
import { improveCv, reviewCv, strengthen } from "../public/cv/review.js";
import { compare as compareWith, requirementsOf, tailorCv } from "../public/cv/tailor.js";
import { keepAbbreviations, toTitle, translateCv } from "../public/cv/translate.js";
import { setUiLanguage } from "../public/language.js";
import { ENGLISH_CV, SAMPLE_CV } from "./helpers.js";

const compare = (
  /** @type {import('../public/cv/parse.js').Cv} */ cv,
  /** @type {string} */ title,
  /** @type {string} */ description,
) => compareWith(cv, requirementsOf(title, description));
const titles = (/** @type {string} */ text) =>
  reviewCv(fromText(text), parseCv(text)).map(({ title }) => title);
const improved = () => improveCv(parseCv(SAMPLE_CV), "es");

test("contact details and sections are recognised", () => {
  const cv = parseCv(SAMPLE_CV);
  assert.equal(cv.name, "Lucía Ejemplo Prueba");
  assert.equal(cv.email, "lucia@example.com");
  assert.equal(cv.phone, "600 000 000");
  assert.equal(cv.city, "Granada");
  assert.deepEqual(
    cv.sections.map(({ kind }) => kind),
    ["profile", "education", "education", "experience", "skills", "languages"],
  );
  // The two headings for the same thing become one.
  assert.deepEqual(
    improved().sections.map(({ kind }) => kind),
    ["profile", "education", "experience", "skills", "languages"],
  );
});

test("a sentence that starts like a heading is not one", () => {
  const cv = parseCv(
    "Ana Ejemplo\nExperiencia\nExperiencia en laboratorio de análisis\nIdiomas\nInglés C1",
  );
  assert.deepEqual(cv.sections[0].lines, ["Experiencia en laboratorio de análisis"]);
});

test("the review finds the mistakes of the sample", () => {
  const found = titles(SAMPLE_CV);
  for (const expected of [
    /personal data/,
    /master's is in progress/,
    /do not say what you did/,
    /languages have no level/,
    /do not have the FIR/,
    /LinkedIn/,
    /unusual names/,
  ]) {
    assert.ok(
      found.some((title) => expected.test(title)),
      `${expected} in ${found.join("; ")}`,
    );
  }
});

test("a CV that was an image is pointed out, and its text reviewed like any other", () => {
  const found = reviewCv({ ...fromText(SAMPLE_CV), scanned: true }, parseCv(SAMPLE_CV));
  assert.deepEqual([found[0].title, found[0].fixed], ["The file was an image", true]);
  assert.ok(found.some(({ title }) => /personal data/.test(title)));
});

test("a weak phrase loses only its empty opening", () => {
  assert.equal(strengthen("• Responsable de análisis por HPLC"), "• Análisis por HPLC");
  assert.equal(strengthen("Encargada del control de lotes"), "Control de lotes");
  assert.equal(strengthen("• Responsible for the review of ICSRs"), "• Review of ICSRs");
  assert.equal(strengthen("Ayudé en el laboratorio"), null);
  assert.equal(strengthen("Análisis por HPLC"), null);
});

test("the review comes in the language of the page, with nothing left to fill in", (context) => {
  context.after(() => setUiLanguage("en"));
  const spanish = /[áéíóúñ¿¡]|\b(?:que|para|los|las|con)\b/i;
  const quoted = /«[^»]*»|“[^”]*”/g;
  for (const text of [SAMPLE_CV, ENGLISH_CV]) {
    const read = (/** @type {import('../public/language.js').Language} */ language) => {
      setUiLanguage(language);
      return reviewCv(fromText(text), parseCv(text)).map(({ title, detail }) =>
        `${title} ${detail}`.replace(quoted, ""),
      );
    };
    const english = read("en");
    for (const finding of english) assert.doesNotMatch(finding, spanish);
    read("es").forEach((finding, index) => {
      assert.notEqual(finding, english[index]);
      assert.doesNotMatch(finding, /\{\d\}/);
    });
  }
});

test("a translated CV keeps its structure, and dates are not sent to the translator", async () => {
  /** @type {string[]} */
  let asked = [];
  const cv = improved();
  cv.sections[1].lines.push("2020 - 2025");
  const result = await translateCv(cv, "es", "en", async (texts) => {
    asked = texts;
    return texts.map((text) => `EN ${text}`);
  });
  assert.equal(result.sections[1].title, "Education");
  assert.equal(result.sections[1].lines.at(-1), "2020 - 2025");
  // The abbreviations of the trade are changed first: a translator does not know them.
  assert.ok(cvToText(result).includes("• EN Revisión de SOP según GMP"));
  assert.ok(!asked.includes("2020 - 2025"));
  assert.ok(!asked.some((text) => /lucia@example|600 000|Lucía/.test(text)));
  assert.equal(improved().sections[1].title, "Formación académica");
});

test("improving removes private data and keeps everything else", () => {
  const text = cvToText(improved());
  assert.doesNotMatch(text, /00000000T/);
  assert.match(text, /• Responsable de análisis por HPLC/);
  assert.match(text, /Grado en Farmacia, Universidad de Granada, 2020 – 2025/);
  const quoted = reviewCv(fromText(SAMPLE_CV), parseCv(SAMPLE_CV)).find(({ title }) =>
    /personal data/.test(title),
  );
  assert.match(quoted?.detail ?? "", /00000000T/);
});

test("every term is found by its own Spanish and English name", () => {
  for (const { id, es, en } of TERMS) {
    assert.ok(
      findTerms(es).some((term) => term.id === id),
      `${id}: ${es}`,
    );
    assert.ok(
      findTerms(en).some((term) => term.id === id),
      `${id}: ${en}`,
    );
  }
});

test("NCF in the CV matches GMP in an English offer", () => {
  const { matched, missing, language } = compare(
    improved(),
    "QC Analyst (m/f/d)",
    "You will work in the laboratory with HPLC under GMP and with Veeva Vault for the site.",
  );
  assert.equal(language, "en");
  assert.ok(matched.some(({ id }) => id === "gmp"));
  assert.ok(missing.some(({ id }) => id === "veeva"));
});

test("requirements that matter to a first job are pointed out", () => {
  const warn = (/** @type {string} */ text) =>
    compare(improved(), "Técnico", text).warnings.join(" ");
  assert.match(
    warn("Buscamos una persona con al menos 3 años de experiencia en calidad"),
    /3 years/,
  );
  assert.match(warn("Experiencia mínima de 2-3 años en el sector de la industria"), /2 years/);
  assert.match(warn("Se requiere FIR para el puesto"), /FIR/);
  assert.match(warn("Es necesario un convenio de prácticas con la universidad"), /agreement/);
  assert.equal(warn("La empresa tiene 50 años y un equipo de calidad en la planta"), "");
});

test("tailoring puts what is asked first and never invents a skill", () => {
  const cv = improved();
  const comparison = compare(
    cv,
    "Técnico de calidad (H/M)",
    "Buscamos a alguien para la revisión de NCF con SAP y TrackWise",
  );
  const plain = cvToText(tailorCv(cv, "Técnico de calidad (H/M)", comparison, "es", new Set()));
  assert.match(plain, /Candidatura: Técnico de calidad\n/);
  assert.match(plain, /\nNCF, Excel/);
  assert.doesNotMatch(plain, /SAP|TrackWise/);
  const confirmed = cvToText(tailorCv(cv, "Técnico", comparison, "es", new Set(["sap"])));
  assert.match(confirmed, /• SAP/);
  assert.doesNotMatch(confirmed, /TrackWise/);
});

test("the language is detected", () => {
  assert.equal(detectLanguage("Buscamos a una persona para el equipo de calidad"), "es");
  assert.equal(detectLanguage("We are looking for a person to join the quality team"), "en");
});

test("a line with only years is kept, and a foreign phone is recognised", () => {
  const cv = parseCv(
    "Ana Ejemplo\n+351 912 345 678\nEstudios\nGrado en Farmacia\n2020-2025\n2020 - 2025",
  );
  assert.equal(cv.phone, "+351 912 345 678");
  assert.deepEqual(cv.sections[0].lines, ["Grado en Farmacia", "2020-2025", "2020 - 2025"]);
});

test("a sidebar with its own contact heading does not hide the name", () => {
  const cv = parseCv(
    "Sobre mí\nFarmacéutica\nMi formación\nGrado en Farmacia\nContacto\nVigo\nana@example.com\nIdiomas\nInglés C1\nANA EJEMPLO",
    "ANA EJEMPLO",
  );
  assert.equal(cv.name, "ANA EJEMPLO");
  assert.equal(cv.city, "Vigo");
  assert.deepEqual(
    cv.sections.map(({ kind, lines }) => [kind, lines]),
    [
      ["profile", ["Farmacéutica"]],
      ["education", ["Grado en Farmacia"]],
      ["languages", ["Inglés C1"]],
    ],
  );
});

test("a CV in English is read, reviewed and improved like one in Spanish", () => {
  assert.equal(detectLanguage(ENGLISH_CV), "en");
  const original = parseCv(ENGLISH_CV);
  assert.equal(original.name, "Ana Example Sample");
  assert.equal(original.phone, "+34 600 000 000");
  assert.equal(original.city, "Sevilla");
  const found = titles(ENGLISH_CV);
  for (const expected of [
    /personal data/,
    /master's is in progress/,
    /do not say what you did/,
    /languages have no level/,
    /do not have the FIR/,
  ]) {
    assert.ok(
      found.some((title) => expected.test(title)),
      `${expected} in ${found.join("; ")}`,
    );
  }
  const cv = improveCv(original, "en");
  assert.deepEqual(
    cv.sections.map(({ title }) => title),
    [
      "Professional profile",
      "Education",
      "Work experience",
      "Technical skills",
      "Languages",
      "Additional information",
    ],
  );
  assert.deepEqual(cv.sections[0].lines, [
    "Pharmacy graduate without FIR, interested in drug safety.",
  ]);
});

test("a CV in English matches an offer in Spanish, whatever its language", () => {
  const cv = improveCv(parseCv(ENGLISH_CV), "en");
  const offer =
    "Buscamos a una persona para el equipo de farmacovigilancia que registre reacciones adversas y redacte PNT";
  const { matched, language } = compare(cv, "Técnico de farmacovigilancia", offer);
  assert.deepEqual(matched.map(({ id }) => id).sort(), ["icsr", "pv", "sop"]);
  assert.equal(language, "es");
});

test("common headings are not reported as unusual", () => {
  const found = titles("Ana Example\nProfile\nPharmacist\nSkills\nHPLC, GMP and the use of LIMS");
  assert.ok(!found.some((title) => /unusual names/.test(title)));
});

test("the age of a company is not taken for private data", () => {
  const text = "Ana Example\nExperience\nInternship in a company with 40 years of history";
  assert.match(cvToText(improveCv(parseCv(text), "en")), /40 years/);
});

test("abbreviations that the translator scrambles are put back", () => {
  assert.equal(
    keepAbbreviations("Conocimientos de GLP y GCP", "Knowledge of LPG and GCP"),
    "Knowledge of GLP and GCP",
  );
  assert.equal(
    keepAbbreviations("Informes de RAM", "ADR reports for the EMA"),
    "ADR reports for the EMA",
  );
});

test("lines in capitals are translated as titles and stay in capitals", async () => {
  assert.equal(toTitle("USE OF AI TOOLS"), "Use of AI Tools");
  assert.equal(
    toTitle("PRÁCTICAS EN EL HOSPITAL SANTA LUCÍA"),
    "Prácticas en el Hospital Santa Lucía",
  );
  assert.equal(toTitle("HPLC AND GMP IN A MASTER'S DEGREE"), "HPLC and GMP in a Master's Degree");

  const cv = parseCv(
    "Ana Example Sample\nEDUCATION\nFINAL DEGREE PROJECT AT Mª LUZ PHARMACY\nBachelor",
  );
  /** @type {string[]} */
  let asked = [];
  const result = await translateCv(cv, "en", "es", async (texts) => {
    asked = texts;
    return ["Proyecto de grado final en la farmacia Ma Luz", "Una maestría"];
  });
  assert.equal(asked[0], "Final Degree Project at Mª Luz Pharmacy");
  assert.deepEqual(result.sections[0].lines, [
    "TRABAJO DE FIN DE GRADO EN LA FARMACIA Mª LUZ",
    "un máster",
  ]);
});
