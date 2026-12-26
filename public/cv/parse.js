import { normalize } from "./lexicon.js";

/**
 * @typedef {'profile'|'education'|'experience'|'skills'|'languages'|'courses'|'other'} SectionKind
 * @typedef {{ kind: SectionKind, title: string, lines: string[] }} Section
 * @typedef {{ name: string, headline: string, email: string, phone: string, city: string, links: string[], sections: Section[] }} Cv
 */

/** @type {Record<SectionKind, { es: string, en: string, pattern: RegExp }>} */
export const SECTIONS = {
  profile: {
    es: "Perfil profesional",
    en: "Professional profile",
    pattern:
      /^(?:perfil(?: profesional| personal)?|sobre mi|acerca de mi|resumen(?: profesional)?|extracto|objetivo(?: profesional)?|(?:professional |personal )?(?:profile|summary)|about(?: me)?|(?:career )?objective|quien soy)$/,
  },
  education: {
    es: "Formación académica",
    en: "Education",
    pattern:
      /^(?:formacion(?: academica| reglada| universitaria)?|educacion|estudios|titulacion(?:es)?|datos academicos|formacio(?: academica)?|(?:academic )?education|academic background)$/,
  },
  experience: {
    es: "Experiencia profesional",
    en: "Work experience",
    pattern:
      /^(?:experiencia(?:s)?(?: profesional(?:es)?| laboral(?:es)?| y practicas)?|practicas(?: profesionales| externas| curriculares)?|trayectoria(?: profesional)?|(?:work |professional )?experience|employment(?: history)?|internships?)$/,
  },
  skills: {
    es: "Competencias técnicas",
    en: "Technical skills",
    pattern:
      /^(?:competencias?(?: tecnicas| digitales| informaticas| profesionales| clave)?|habilidades(?: tecnicas| digitales| informaticas| y competencias)?|aptitudes|conocimientos(?: tecnicos| informaticos)?|informatica|herramientas|(?:technical |key |computer |digital |it |core |professional |laboratory )?(?:skills|competenc(?:es|ies))|software)$/,
  },
  languages: {
    es: "Idiomas",
    en: "Languages",
    pattern: /^(?:idiomas|lenguas|idiomes|languages?(?: skills)?)$/,
  },
  courses: {
    es: "Cursos y certificaciones",
    en: "Courses and certifications",
    pattern:
      /^(?:cursos(?: y (?:certificaciones|seminarios|congresos))?|certificaciones|certificados|formacion (?:complementaria|adicional|continua)|congresos|courses(?: and certifications)?|certifications?|certificates|(?:additional )?training)$/,
  },
  other: {
    es: "Otros datos de interés",
    en: "Additional information",
    pattern:
      /^(?:otros(?: datos)?(?: de interes)?|datos de interes|informacion adicional|voluntariado|publicaciones|premios(?: y becas)?|intereses|aficiones|hobbies|referencias|additional information|volunteering|publications|awards|interests|references)$/,
  },
};

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;
// Spanish numbers, or any with its country code. It must not match a range of years.
const PHONE =
  /(?<!\d)(?:(?:\+34[\s.-]?)?[6-9]\d{2}(?:[\s.-]?\d{2,3}){2,3}|\+\d(?:[\s.-]?\d){8,13})(?!\d)/;
const LINK = /(?:https?:\/\/)?(?:www\.)?(?:linkedin\.com\/in|orcid\.org|github\.com)\/[\w%./-]+/gi;

export const PROVINCES = [
  "A Coruña",
  "Albacete",
  "Alicante",
  "Almería",
  "Asturias",
  "Ávila",
  "Badajoz",
  "Barcelona",
  "Bilbao",
  "Burgos",
  "Cáceres",
  "Cádiz",
  "Cantabria",
  "Castellón",
  "Ciudad Real",
  "Córdoba",
  "Cuenca",
  "Girona",
  "Granada",
  "Guadalajara",
  "Huelva",
  "Huesca",
  "Jaén",
  "La Rioja",
  "Las Palmas",
  "León",
  "Lleida",
  "Lugo",
  "Madrid",
  "Málaga",
  "Murcia",
  "Navarra",
  "Oviedo",
  "Ourense",
  "Palencia",
  "Palma",
  "Pamplona",
  "Pontevedra",
  "Salamanca",
  "San Sebastián",
  "Santa Cruz de Tenerife",
  "Santander",
  "Santiago de Compostela",
  "Segovia",
  "Sevilla",
  "Soria",
  "Tarragona",
  "Teruel",
  "Toledo",
  "Valencia",
  "Valladolid",
  "Vigo",
  "Vitoria",
  "Zamora",
  "Zaragoza",
];

// Short names that every system knows, so they are not worth changing.
const COMMON_HEADING =
  /^(?:perfil|formacion|experiencia|experiencia laboral|competencias|habilidades|idiomas|cursos|profile|summary|education|experience|skills|languages|certifications)\W*$/;

/**
 * @param {string} title
 * @param {SectionKind} kind
 */
export const isStandardHeading = (title, kind) =>
  COMMON_HEADING.test(normalize(title)) ||
  [SECTIONS[kind].es, SECTIONS[kind].en].some((name) => normalize(name) === normalize(title));

/** @param {string} line */
export const sectionKind = (line) => {
  if (line.length > 50) return null;
  const plain = normalize(line)
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^mis? /, "");
  for (const [kind, { pattern }] of Object.entries(SECTIONS)) {
    if (pattern.test(plain)) return /** @type {SectionKind} */ (kind);
  }
  return null;
};

const CONTACT_HEADING =
  /^(?:(?:datos|informacion) (?:de contacto|personal(?:es)?)|contacto|contacta|contact(?: details| information)?|personal details)\W*$/;

/**
 * Uses the Spanish names of the cities that are written differently in English.
 * @param {string} text
 */
export const spanishCity = (text) =>
  text
    .replace(/\bseville\b/gi, "Sevilla")
    .replace(/\bsaragossa\b/gi, "Zaragoza")
    .replace(/\b(?:la |a )?(?:corunna|coru[nñ]a)(?!\p{L})/giu, "A Coruña");

/** @param {string} text */
const findCity = (text) => {
  const plain = ` ${normalize(spanishCity(text)).replace(/[^a-z]+/g, " ")} `;
  return PROVINCES.find((city) => plain.includes(` ${normalize(city)} `)) ?? "";
};

/** @param {string} line */
const looksLikeName = (line) =>
  /^[\p{L}'’.-]+(?: [\p{L}'’.-]+){1,5}$/u.test(line) && !/curr[ií]cul|vitae|resume/i.test(line);

/** @param {string} line */
const withoutContact = (line) =>
  line
    .replace(new RegExp(EMAIL, "g"), "")
    .replace(LINK, "")
    .replace(new RegExp(PHONE, "g"), "")
    .replace(
      /\b(?:e-?mail|correo(?: electr[oó]nico)?|tel[eé]fono|tel|m[oó]vil|phone|linkedin)\b\s*[:.]*/gi,
      "",
    )
    .replace(/^[\s|·•,;:/()-]+|[\s|·•,;:/()-]+$/g, "")
    .trim();

/**
 * What each line of a CV is. "Content" of the preamble, before any heading, belongs to the profile.
 * @typedef {{ role: 'name' | 'contact' | 'noise' | 'heading' | 'content', kind: SectionKind | null, section: number, line: string, text: string }} Entry
 */

/** @param {string} line */
export const collapse = (line) => line.replace(/\s+/g, " ").trim();

/**
 * Classifies the lines of a CV the way a recruitment system does: by its headings.
 * @param {string[]} lines Without extra spaces and without empty lines.
 * @param {string} [largestText] Text in the biggest letters: the name, when it is not at the top.
 * @returns {Entry[]}
 */
export const outline = (lines, largestText = "") => {
  const hint = looksLikeName(largestText) && !sectionKind(largestText) ? largestText : "";
  let section = -1;
  let count = 0;
  /** @type {SectionKind | null} */
  let kind = null;
  /** @type {Entry[]} */
  const entries = lines.map((line) => {
    if (line === hint) {
      // After a sidebar, the name starts the main part, with its own contact details.
      kind = null;
      section = -1;
    }
    const heading = sectionKind(line);
    if (heading) {
      kind = heading;
      section = count;
      count += 1;
      return { role: "heading", kind, section, line, text: line };
    }
    if (CONTACT_HEADING.test(normalize(line))) {
      kind = null;
      section = -1;
      return { role: "noise", kind, section, line, text: "" };
    }
    return { role: "content", kind, section, line, text: line };
  });

  const preamble = entries.filter((entry) => entry.role === "content" && entry.section < 0);
  const name = hint || (preamble.find(({ line }) => looksLikeName(line))?.line ?? "");
  const city = findCity(preamble.map(({ line }) => line).join(" "));
  for (const entry of entries) {
    if (entry.role !== "content") continue;
    const text = withoutContact(entry.line);
    if (entry.line === name) entry.role = "name";
    else if (text === "") entry.role = "contact";
    else if (entry.section < 0) {
      if (/^(?:curr[ií]cul|r[eé]sum[eé]$|cv$)/i.test(entry.line)) entry.role = "noise";
      else if (text.length <= 2 || normalize(spanishCity(text)) === normalize(city)) {
        entry.role = "contact";
      } else {
        entry.text = text;
        entry.kind = "profile";
      }
    }
  }
  return entries;
};

/**
 * @param {string} text
 * @param {string} [largestText]
 * @returns {Cv}
 */
export const parseCv = (text, largestText = "") => {
  const entries = outline(text.split(/\r?\n/).map(collapse).filter(Boolean), largestText);
  /** @type {Section[]} */
  const sections = entries
    .filter(({ role }) => role === "heading")
    .map(({ kind, line }) => ({ kind: kind ?? "other", title: line, lines: [] }));
  const profile = [];
  for (const { role, section, text: line } of entries) {
    if (role !== "content") continue;
    if (section < 0) profile.push(line);
    else sections[section].lines.push(line);
  }
  if (profile.length > 0) {
    const existing = sections.find((section) => section.kind === "profile");
    if (existing) existing.lines.unshift(...profile);
    else sections.unshift({ kind: "profile", title: "", lines: profile });
  }

  // A sidebar can leave the contact details below a heading, so look everywhere for them.
  const preamble = entries
    .filter(({ section }) => section < 0)
    .map(({ line }) => line)
    .join("\n");
  return {
    name: entries.find(({ role }) => role === "name")?.line ?? "",
    headline: "",
    email: EMAIL.exec(text)?.[0] ?? "",
    phone: (PHONE.exec(preamble) ?? PHONE.exec(text))?.[0] ?? "",
    city: findCity(preamble),
    links: [...new Set(text.match(LINK) ?? [])],
    sections,
  };
};

const YEARS = /\b(?:19|20)\d{2}\b/;
const STARTS_ITEM = /^(?:[-–—*•▪●○◦‣⁃∙·►➢✓✔❖■□]|\d+[.)] )/;
const HANGING =
  /(?:[,;(]|\b(?:a|against|al|and|as|at|between|by|con|de|del|e|el|en|entre|for|from|how|in|into|la|las|los|of|on|or|para|por|sobre|than|that|the|through|to|un|una|under|with|y))$/i;

/** Letters in a line of a paragraph. Lists have shorter ones, all of a similar length. */
const PARAGRAPH = 80;

/**
 * Joins the lines that were cut only because the paper ended. In a PDF nothing says which ones
 * they are, so it looks at whether the next word would have fitted.
 * @param {string} text
 */
export const joinWrapped = (text) => {
  const lines = text.split(/\r?\n/).map(collapse).filter(Boolean);
  const isCapitals = (/** @type {string} */ line) => line === line.toUpperCase();
  /** @type {string[]} */
  const joined = [];
  lines.forEach((line, index) => {
    const previous = lines[index - 1] ?? "";
    // The width of the column, by the lines around: a sidebar is narrower.
    const width = Math.max(
      ...lines.slice(Math.max(0, index - 8), index + 8).map(({ length }) => length),
    );
    const isNew =
      width < 30 ||
      STARTS_ITEM.test(line) ||
      sectionKind(line) !== null ||
      sectionKind(previous) !== null ||
      isCapitals(line) !== isCapitals(previous) ||
      /@/.test(previous);
    const continues = /^\p{Ll}/u.test(line) || HANGING.test(previous);
    const wasFull = previous.length + 1 + line.split(" ")[0].length > width * 0.85;
    const cut = continues
      ? previous.length > width * 0.5
      : wasFull &&
        width >= PARAGRAPH &&
        /[.;:]$/.test(previous) &&
        !isCapitals(line) &&
        !YEARS.test(line);
    if (joined.length > 0 && !isNew && cut) joined.push(`${joined.pop()} ${line}`);
    else joined.push(line);
  });
  return joined.join("\n");
};

/** @param {Cv} cv */
export const cvToText = (cv) =>
  [
    cv.name,
    cv.headline,
    [cv.city, cv.phone, cv.email, ...cv.links].filter(Boolean).join(" | "),
    ...cv.sections.flatMap((section) => ["", section.title, ...section.lines]),
  ]
    .filter((line, index) => line !== "" || index > 2)
    .join("\n");
