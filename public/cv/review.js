import { list, t } from "../language.js";
import { detectLanguage, findTerms, normalize } from "./lexicon.js";
import { isStandardHeading, SECTIONS } from "./parse.js";
import { reviewWriting } from "./writing.js";

/**
 * @typedef {import('./parse.js').Cv} Cv
 * @typedef {import('./parse.js').SectionKind} SectionKind
 * @typedef {import('./extract.js').Extraction} Extraction
 * @typedef {{ level: 'error' | 'warning' | 'good', title: string, detail: string, fixed?: boolean, rewrites?: Rewrite[] }} Finding
 * @typedef {{ before: string, after: string }} Rewrite
 */

// Data that Spanish employers do not need and that can lead to discrimination or identity theft.
const PRIVATE_DATA = [
  /\b(?:dni|nie|nif)\b\s*[:.]?|\b[XYZ]?\d{7,8}-?[A-Z]\b|\b(?:passport|id (?:number|card)|national id)\b/i,
  /fecha de nacimiento|\bnacid[oa] (?:en|el)\b|\bedad\s*:|\b\d{2} años\b(?! de experiencia)/i,
  /date of birth|\bborn (?:in|on)\b|\bage\s*:|\b\d{2} years old\b/i,
  /estado civil|\bsolter[oa]\b|\bcasad[oa]\b|(?:marital|civil) status/i,
  /nacionalidad\s*:|nationality\s*:/i,
  /^(?:direcci[oó]n\s*:|(?:home )?address\s*:|c\/|calle |avda|avenida |plaza )/i,
];

/** @type {readonly SectionKind[]} */
const ORDER = ["profile", "education", "experience", "skills", "languages", "courses", "other"];

const YEAR = /\b(?:19|20)\d{2}\b/;
// Fonts with icons and damaged fonts leave these characters behind.
const BROKEN_GLYPHS = /[\ue000-\uf8ff\ufffd]/g;
const BULLET = /^(?:[-–—*•▪●○◦‣⁃∙·►➢✓✔❖■□]|o(?= ))\s*/;
const WEAK =
  /^(?:responsable de|encargad[oa] de|ayud[eéa]|funciones|tareas|responsible for|in charge of|helped|assisted (?:with|in)|duties|tasks|worked on)/i;

/** @param {Cv} cv @param {SectionKind} kind */
const linesOf = (cv, kind) =>
  cv.sections.filter((section) => section.kind === kind).flatMap((section) => section.lines);

/** @param {string} line */
const isPrivate = (line) => PRIVATE_DATA.some((pattern) => pattern.test(line));

/**
 * A line without broken symbols and with a standard bullet. Empty if it holds private data.
 * @param {string} line
 */
export const cleanLine = (line) => {
  if (isPrivate(line)) return "";
  const clean = line
    .replace(BROKEN_GLYPHS, "")
    .trim()
    .replace(BULLET, "• ")
    // The same dash between dates everywhere.
    .replace(/((?:19|20)\d{2})\s*[-–—]\s*(?=\p{L}*\.? ?\d)/gu, "$1 – ")
    .trim();
  return clean === "•" ? "" : clean;
};

/**
 * Corrections that need no decision: they only remove noise or use standard names.
 * @param {Cv} cv
 * @param {'es' | 'en'} language
 * @returns {Cv}
 */
export const improveCv = (cv, language) => {
  /** @type {Map<SectionKind, string[]>} */
  const merged = new Map();
  for (const { kind, lines } of cv.sections) {
    merged.set(kind, [...(merged.get(kind) ?? []), ...lines.map(cleanLine).filter(Boolean)]);
  }
  return {
    ...cv,
    sections: ORDER.filter((kind) => merged.get(kind)?.length).map((kind) => ({
      kind,
      title: SECTIONS[kind][language],
      lines: merged.get(kind) ?? [],
    })),
  };
};

/**
 * Drops an opening that says nothing: "Responsable del control de lotes" → "Control de lotes".
 * It only removes words, so it cannot claim anything new. Null when the line needs a person.
 * @param {string} line
 * @returns {string | null}
 */
export const strengthen = (line) => {
  const [, bullet, text] = /^(• ?)?(.*)$/.exec(line) ?? ["", "", line];
  const rest =
    /^(?:responsable del?|encargad[oa] del?|(?:mis )?(?:funciones|tareas)(?: principales)?:|responsible for|in charge of|(?:main )?(?:duties|tasks)(?: included)?:)\s+(?:(?:el|la|los|las|the)\s+)?(.{4,})$/i.exec(
      text,
    )?.[1];
  return rest ? `${bullet ?? ""}${rest[0].toUpperCase()}${rest.slice(1)}` : null;
};

/** @param {Extraction} file @returns {Finding[]} */
const reviewFile = (file) => {
  /** @type {Finding[]} */
  const findings = [];
  /** @param {Finding['level']} level @param {string} title @param {string} detail @param {boolean} fixed */
  const add = (level, title, detail, fixed) => findings.push({ level, title, detail, fixed });
  // The layout stays unless the person chooses the simple design. Of a PDF, columns and photo do.
  const isWord = file.source?.type === "docx";
  const page = file.source?.type === "pdf" ? file.source.page : null;
  const keepsColumns = isWord || Boolean(page?.sidebar);
  const keepsImages = isWord || Boolean(page?.photo);
  const simple = t(
    "It is kept to respect your style. If an employer's site fills in your details wrongly after uploading it, choose “Simple design” when downloading.",
  );

  if (file.scanned) {
    add(
      "error",
      t("The file was an image"),
      t(
        "An automatic system receives it empty. The text has been recognised on your computer, and the version you download has it as real text. Check it: some letters may be wrong.",
      ),
      true,
    );
  }
  if (file.columns) {
    add(
      "warning",
      t("It is laid out in columns"),
      keepsColumns
        ? `${t("Some systems mix the columns up.")} ${simple}`
        : t(
            "Many systems read from side to side and mix the columns up. The version you download keeps your fonts and colours in a single column.",
          ),
      !keepsColumns,
    );
  }
  if (file.tables || file.textBoxes) {
    add(
      "warning",
      file.tables ? t("It uses tables") : t("It uses text boxes"),
      `${t("Their content can be read out of order.")} ${simple}`,
      false,
    );
  }
  if (/@|\d{3}[\s.-]?\d{3}/.test(file.headerText)) {
    add(
      "warning",
      t("The contact details are in the header or footer"),
      t("Some systems do not read that area, so they are repeated in the body of the document."),
      true,
    );
  }
  if (file.images) {
    add(
      "warning",
      t("It includes a photo, a logo or icons"),
      keepsImages
        ? `${t("Systems do not read them, and a photo can lead to bias.")} ${simple}`
        : t(
            "Systems do not read them, and a photo can lead to bias. The version you download leaves them out.",
          ),
      !keepsImages,
    );
  }
  if (file.pages !== null && file.pages > 2) {
    add(
      "warning",
      t("It has {0} pages", file.pages),
      t("For a first job one is enough, two at most. Keep what is closest to the offer."),
      false,
    );
  }
  if (file.text.search(BROKEN_GLYPHS) >= 0) {
    add(
      "warning",
      t("Some symbols are read wrongly"),
      t(
        "They are usually phone or email icons, or stars for a level. They have been removed from the texts.",
      ),
      true,
    );
  }
  return findings;
};

/** @param {Cv} cv @returns {Finding[]} */
const reviewContact = (cv) => {
  /** @type {Finding[]} */
  const findings = [];
  const missing = [
    !cv.name && t("your name"),
    !cv.email && t("your email"),
    !cv.phone && t("your phone"),
    !cv.city && t("your city"),
  ].flatMap((item) => item || []);
  if (missing.length > 0) {
    findings.push({
      level: cv.email && cv.name ? "warning" : "error",
      title: t("Missing: {0}", list(missing)),
      detail: t("Fill it in under the contact details. The city is enough: no address is needed."),
    });
  }
  if (!cv.links.some((link) => /linkedin/i.test(link))) {
    findings.push({
      level: "warning",
      title: t("The link to LinkedIn is missing"),
      detail: t(
        "It is optional. Add it if your profile is up to date and says the same as your CV.",
      ),
    });
  }
  return findings;
};

/** @param {Cv} cv @returns {Finding[]} */
const reviewContent = (cv) => {
  /** @type {Finding[]} */
  const findings = [];
  const all = cv.sections.flatMap((section) => section.lines);
  const plain = normalize(all.join("\n"));
  /** @param {Finding['level']} level @param {string} title @param {string} detail @param {Partial<Finding>} [more] */
  const add = (level, title, detail, more) => findings.push({ level, title, detail, ...more });

  const language = detectLanguage(plain);
  const renamed = cv.sections.filter(({ kind, title }) => title && !isStandardHeading(title, kind));
  if (renamed.length > 0) {
    const changes = renamed.map(
      ({ kind, title }) => `${t("“{0}”", title)} → ${t("“{0}”", SECTIONS[kind][language])}`,
    );
    add(
      "warning",
      t("Some sections have unusual names"),
      `${t("They now have a standard name")}: ${changes.join("; ")}.`,
      { fixed: true },
    );
  }

  const removed = all.filter(isPrivate);
  if (removed.length > 0) {
    add(
      "warning",
      t("It includes personal data that nobody needs to hire you"),
      `${t("These lines have been removed. If one said something else, write it again without the data")}: ${removed.map((line) => t("“{0}”", line)).join("; ")}.`,
      { fixed: true },
    );
  }

  const education = linesOf(cv, "education");
  if (education.length === 0) {
    add(
      "error",
      t("No education was recognised"),
      t("Add your degree and your master's, with the university and the dates."),
    );
  } else {
    const master = education.findIndex((line) => /m[aá]ster|\bm\.?sc\b/i.test(line));
    if (master < 0) {
      add(
        "warning",
        t("The master's is missing"),
        t("Add it even if it is not finished, with the expected end date."),
      );
    } else if (
      !/en curso|actual|previst|present|expected|ongoing|in progress|current/i.test(
        education.slice(master, master + 6).join(" "),
      )
    ) {
      add(
        "warning",
        t("It is not clear that the master's is in progress"),
        t(
          "If you are still studying it, write the expected end date, for example “in progress, expected June 2027”.",
        ),
      );
    }
    if (!education.some((line) => YEAR.test(line))) {
      add(
        "warning",
        t("The education has no dates"),
        t("Give the start and end year of each qualification."),
      );
    }
  }

  const experience = linesOf(cv, "experience");
  if (experience.length === 0) {
    add(
      "warning",
      t("No experience was recognised"),
      t(
        "Supervised placements, your dissertation, university laboratory work and jobs in a pharmacy all count.",
      ),
    );
  } else {
    if (!experience.some((line) => YEAR.test(line))) {
      add(
        "warning",
        t("The experience has no dates"),
        t("Always use the same format, for example “02/2025 – 07/2025”."),
      );
    }
    if (
      !experience.some((line) =>
        /\d/.test(line.replace(/\b(?:19|20)\d{2}\b|\b\d{1,2}\/\d{2,4}\b/g, "")),
      )
    ) {
      add(
        "warning",
        t("The experience has no figures"),
        t(
          "Add only true ones: samples tested, procedures reviewed, duration. If you have none, an exact sentence is better than a figure that you cannot defend.",
        ),
      );
    }
    const weak = experience.filter((line) => WEAK.test(line.replace(BULLET, "")));
    if (weak.length > 0) {
      const rewrites = weak.flatMap((before) => {
        const after = strengthen(before);
        return after ? [{ before, after }] : [];
      });
      add(
        "warning",
        t("Some phrases do not say what you did"),
        t(
          "It is best to start with a specific verb (analysed, drafted, validated). For example, rewrite: “{0}”.",
          weak[0].replace(BULLET, ""),
        ),
        rewrites.length > 0 ? { rewrites } : {},
      );
    }
  }

  if (linesOf(cv, "skills").length === 0) {
    add(
      "error",
      t("There is no technical skills section"),
      t("It is where systems look for keywords: the techniques, standards and programs you use."),
    );
  }
  const languages = linesOf(cv, "languages").join(" ");
  if (!languages) {
    add(
      "warning",
      t("The languages are missing"),
      t("Almost every offer in the industry asks for English."),
    );
  } else if (!/\b[abc][12]\b/i.test(languages)) {
    add(
      "warning",
      t("The languages have no level"),
      t(
        "Use the European framework (B2, C1) and your certificate if you have one. Avoid “intermediate”.",
      ),
    );
  }
  if (linesOf(cv, "profile").length === 0) {
    add(
      "warning",
      t("There is no profile"),
      t(
        "Two or three lines: what you have studied, the area where you want to start and what you can already do.",
      ),
    );
  }

  if (
    /\b(?:sin|no (?:tengo|dispongo|cuento con)(?: el)?|carezco de(?:l)?|without(?: the| an?)?|(?:do not|don.t) have(?: the| an?)?|no) (?:titulo |especialidad )?(?:de )?fir\b/.test(
      plain,
    )
  ) {
    add(
      "warning",
      t("You say that you do not have the FIR"),
      t(
        "Remove it. The industry hardly ever asks for it, because it is a hospital specialty, and mentioning it only points to a gap.",
      ),
    );
  }
  const terms = findTerms(plain).length;
  if (terms < 6) {
    add(
      "warning",
      t("Few industry terms appear: {0}", terms),
      t(
        "If you have worked with them in your master's or a placement, name the specific standards and techniques: GMP, HPLC, SOPs, pharmacovigilance, ICH.",
      ),
    );
  }
  return findings;
};

/**
 * @param {Extraction} file
 * @param {Cv} cv
 * @param {import('./spelling.js').Correct | null} [correct]
 * @returns {Finding[]}
 */
export const reviewCv = (file, cv, correct = null) => {
  const layout = reviewFile(file);
  const findings = [
    ...layout,
    ...reviewContact(cv),
    ...reviewContent(cv),
    ...reviewWriting(cv, correct),
  ];
  const rank = { error: 0, warning: 1, good: 2 };
  if (layout.length === 0) {
    findings.push({
      level: "good",
      title: t("The layout reads well"),
      detail: t("The text comes out complete and in order."),
    });
  }
  return findings.sort((a, b) => rank[a.level] - rank[b.level]);
};
