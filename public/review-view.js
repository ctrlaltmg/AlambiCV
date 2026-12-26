import { SECTIONS } from "./cv/parse.js";
import { reviewCv } from "./cv/review.js";
import { byId, h, outside } from "./dom.js";
import { t, uiLanguage } from "./language.js";

/**
 * @typedef {import('./cv/parse.js').Cv} Cv
 * @typedef {import('./cv/parse.js').SectionKind} SectionKind
 * @typedef {import('./cv/extract.js').Extraction} Extraction
 * @typedef {import('./cv/review.js').Finding} Finding
 */

/** Read in December 2026. @type {{ text: import('./language.js').Text, url: string }[]} */
const ADVICE_SOURCES = [
  { text: "Europass", url: "https://europass.europa.eu/en/create-europass-cv" },
  {
    text: "A guide for pharmacy graduates (The Pharmaceutical Journal)",
    url: "https://pharmaceutical-journal.com/article/ld/writing-an-effective-cv-for-pharmacy-roles-a-guide-for-graduates",
  },
  {
    text: "CV tips (University of Wisconsin School of Pharmacy)",
    url: "https://students.pharmacy.wisc.edu/wp-content/uploads/CV-Tips-Sheet.pdf",
  },
  {
    text: "Mistakes in a CV for the pharmaceutical industry (The Power, in Spanish)",
    url: "https://thepower.education/blog/pharma/cv-industria-farmaceutica-errores-y-como-corregirlos",
  },
];

/** @param {Finding} finding */
const stateOf = ({ level, fixed }) => {
  if (fixed) return t("Corrected");
  if (level === "good") return t("Good");
  return level === "error" ? t("Important") : t("Recommended");
};

/** @param {number} pending @param {number} fixed */
const summary = (pending, fixed) => {
  const left =
    pending === 0
      ? t("Nothing is left to correct")
      : pending === 1
        ? t("1 improvement is left")
        : t("{0} improvements are left", pending);
  return `${left}. ${t("Already corrected")}: ${fixed}.`;
};

/**
 * What was already corrected comes from the original CV; what is left to do, from the edited one.
 * @param {Extraction} file
 * @param {Cv} original
 * @param {Cv} edited
 * @param {import('./cv/spelling.js').Correct | null} correct
 * @param {(rewrites: import('./cv/review.js').Rewrite[]) => void} onRewrite
 */
export const showFindings = (file, original, edited, correct, onRewrite) => {
  const pending = reviewCv(file, edited, correct).filter(
    ({ fixed, level }) => !fixed && level !== "good",
  );
  const done = reviewCv(file, original).filter(({ fixed, level }) => fixed || level === "good");
  byId("review-summary").textContent = summary(
    pending.length,
    done.filter(({ fixed }) => fixed).length,
  );
  byId("findings").replaceChildren(
    ...[...pending, ...done].map((finding) => {
      const { level, title, detail, fixed, rewrites } = finding;
      const item = h(
        "li",
        { className: fixed || level === "good" ? "done" : level },
        h("span", { className: "state" }, stateOf(finding)),
        h("strong", {}, title),
        h("span", {}, detail),
      );
      if (rewrites) {
        const button = h(
          "button",
          { type: "button", className: "secondary" },
          t("Apply these changes"),
        );
        button.addEventListener("click", () => onRewrite(rewrites));
        item.append(
          ...rewrites.map(({ before, after }) =>
            h("p", { className: "rewrite" }, `${before} → ${after}`),
          ),
          button,
        );
      }
      return item;
    }),
  );
  byId("raw").textContent = file.text;
  byId("advice-sources").replaceChildren(
    t("This advice follows public guides: "),
    ...ADVICE_SOURCES.flatMap(({ text, url }, index) => [
      index > 0 ? ", " : "",
      outside(url, t(text)),
    ]),
    ".",
  );
};

/**
 * @param {Cv} cv Edited in place, so it always holds what is on screen.
 * @param {'es' | 'en'} language Language of the CV, for the headings of the sections.
 * @param {() => void} onChange
 */
export const showEditor = (cv, language, onChange) => {
  let counter = 0;
  /**
   * @param {string} label
   * @param {HTMLInputElement | HTMLTextAreaElement} control
   * @param {(value: string) => void} save
   */
  const field = (label, control, save) => {
    counter += 1;
    control.id = `field-${counter}`;
    control.addEventListener("input", () => save(control.value));
    control.addEventListener("change", onChange);
    return h("div", {}, h("label", { htmlFor: control.id }, label), control);
  };
  /** @param {string} value */
  const input = (value) => h("input", { value });

  // Every usual section is offered, so a missing one can be filled in straight away.
  for (const kind of /** @type {SectionKind[]} */ (Object.keys(SECTIONS))) {
    if (!cv.sections.some((section) => section.kind === kind)) {
      cv.sections.push({ kind, title: SECTIONS[kind][language], lines: [] });
    }
  }

  byId("editor").replaceChildren(
    field(t("Full name"), input(cv.name), (value) => {
      cv.name = value.trim();
    }),
    h(
      "div",
      { className: "pair" },
      field(t("Email"), input(cv.email), (value) => {
        cv.email = value.trim();
      }),
      field(t("Phone"), input(cv.phone), (value) => {
        cv.phone = value.trim();
      }),
      field(t("City"), input(cv.city), (value) => {
        cv.city = value.trim();
      }),
      field("LinkedIn", input(cv.links.join(" ")), (value) => {
        cv.links = value.split(/\s+/).filter(Boolean);
      }),
    ),
    h(
      "p",
      { className: "hint" },
      t("One idea per line. Start with • the ones you want as a bullet."),
    ),
    ...cv.sections.map((section) =>
      field(
        SECTIONS[section.kind][uiLanguage()],
        h("textarea", { value: section.lines.join("\n"), rows: 3 }),
        (value) => {
          section.lines = value
            .split("\n")
            .map((line) => line.trim())
            .filter(Boolean);
        },
      ),
    ),
  );
};
