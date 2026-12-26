import { fromText, ReadError, readFile } from "./cv/extract.js";
import { detectLanguage } from "./cv/lexicon.js";
import { recognize } from "./cv/ocr.js";
import { joinWrapped, parseCv } from "./cv/parse.js";
import { improveCv } from "./cv/review.js";
import { loadSpelling } from "./cv/spelling.js";
import { copyFor, translateCv } from "./cv/translate.js";
import { withTranslator } from "./cv/translator.js";
import { byId, h } from "./dom.js";
import { showJobs, translateJobs, withoutEmpty } from "./jobs-view.js";
import { setUiLanguage, t, uiLanguage } from "./language.js";
import { downloadDocx, printCv } from "./output.js";
import { showEditor, showFindings } from "./review-view.js";
import { guardPage, workerAddress } from "./workers.js";

/**
 * @typedef {import('./cv/parse.js').Cv} Cv
 * @typedef {import('./cv/extract.js').Extraction} Extraction
 * @typedef {'es' | 'en'} Language
 */

// The CV lives only in this variable: it is never written to the disk or sent anywhere.
/** @type {{ file: Extraction, original: Cv, language: Language, shown: Language, versions: Partial<Record<Language, Cv>> } | null} */
let current = null;

/** @type {import('./cv/spelling.js').Correct | null} */
let spelling = null;

/** @typedef {'cv' | 'review' | 'jobs'} Step */
const STEPS = /** @type {const} */ (["cv", "review", "jobs"]);

const drop = byId("drop");

guardPage();

const loadPdfjs = async () => {
  // A variable keeps the type checker from looking for this file on the disk.
  const library = new URL("vendor/pdf.min.mjs", import.meta.url).href;
  /** @type {typeof import('pdfjs-dist')} */
  const pdfjs = await import(library);
  pdfjs.GlobalWorkerOptions.workerPort ??= new Worker(workerAddress("pdf"), { type: "module" });
  return pdfjs;
};

/**
 * Makes a change on the page with a transition, where the browser has them.
 * @param {() => void} change
 */
const animate = (change) => {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (still || !document.startViewTransition) {
    change();
    return;
  }
  // A new transition cuts the previous one short, which is no problem.
  document.startViewTransition(change).ready.catch(() => {});
};

/** @param {Step} step */
const showStep = (step) => {
  for (const name of STEPS) {
    byId(`step-${name}`).hidden = name !== step;
    const button = document.querySelector(`[data-step="${name}"]`);
    if (name === step) button?.setAttribute("aria-current", "step");
    else button?.removeAttribute("aria-current");
  }
  if (step === "jobs") showJobs(tools());
  byId(`${step}-title`).focus();
  window.scrollTo(0, 0);
};

/** @param {Step} step */
const goTo = (step) => {
  const shown = STEPS.findIndex((name) => !byId(`step-${name}`).hidden);
  // The new step comes in from the side it is on: see app.css.
  document.documentElement.dataset.direction = STEPS.indexOf(step) < shown ? "back" : "forward";
  animate(() => showStep(step));
};

/** The version in a language, or the original one when there is none. @param {Language} wanted */
const cvFor = (wanted) => {
  if (!current) throw new Error("No CV");
  const { versions, language } = current;
  const version = versions[wanted];
  return version
    ? { cv: version, language: wanted }
    : { cv: /** @type {Cv} */ (versions[language]), language };
};

const keepsStyle = () => /** @type {HTMLSelectElement} */ (byId("design")).value === "original";

/** @param {Cv} cv @param {Language} language @param {string} [suffix] */
const output = (cv, language, suffix) => {
  if (!current) throw new Error("No CV");
  return {
    cv,
    language,
    suffix,
    original: current.original,
    translated: language !== current.language,
    source: keepsStyle() ? current.file.source : null,
  };
};

/** @param {import('./output.js').Output} result */
const print = (result) =>
  printCv(result).catch(() => {
    window.alert(
      t("The PDF could not be created. Download the Word file and save it as PDF there."),
    );
  });

/** @returns {import('./jobs-view.js').Tools} */
const tools = () => ({
  cvFor,
  download: (cv, language, company) => downloadDocx(output(cv, language, company)),
  print: (cv, language, company) => print(output(cv, language, company)),
  createVersion: (language) => {
    goTo("review");
    createVersion(language);
  },
});

const showDesign = () => {
  const type = current?.file.source?.type;
  /** @type {HTMLSelectElement} */ (byId("design")).disabled = !type;
  byId("design-note").textContent = !type
    ? t("There is no original design to copy, so a simple one is used.")
    : !keepsStyle()
      ? t("One column, with no tables or images: what automatic systems read best.")
      : type === "docx"
        ? t(
            "Only the text inside your own file changes. The PDF is drawn by this page, so compare it with the Word file: some shapes can come out differently.",
          )
        : t(
            "It keeps the columns, photo, font, sizes and colours of your PDF. It does not copy icons or lines.",
          );
};

const showReview = () => {
  if (!current) return;
  const { file, original, shown, versions } = current;
  const cv = /** @type {Cv} */ (versions[shown]);
  const update = () =>
    showFindings(file, original, cv, spelling, (rewrites) => {
      const changes = new Map(rewrites.map(({ before, after }) => [before, after]));
      for (const section of cv.sections) {
        section.lines = section.lines.map((line) => changes.get(line) ?? line);
      }
      showReview();
    });
  showEditor(cv, shown, update);
  update();
  showDesign();

  const names = { es: t("In Spanish"), en: t("In English") };
  const create = {
    es: t("Create Spanish version"),
    en: t("Create English version"),
  };
  byId("versions").replaceChildren(
    .../** @type {Language[]} */ (["es", "en"]).map((language) => {
      const exists = Boolean(versions[language]);
      const button = h(
        "button",
        { type: "button", className: "secondary" },
        exists ? names[language] : create[language],
      );
      button.setAttribute("aria-pressed", String(language === shown));
      button.addEventListener("click", () => {
        if (!exists) createVersion(language);
        else if (current) {
          current.shown = language;
          byId("version-status").textContent = "";
          showReview();
        }
      });
      return button;
    }),
  );
};

/** @param {Language} language */
const createVersion = async (language) => {
  if (!current || current.versions[language]) return;
  const owner = current;
  const from = owner.language;
  const cv = /** @type {Cv} */ (owner.versions[from]);
  const status = byId("version-status");
  /** @type {Cv} */
  let version;
  let message = t(
    "Translated on your computer. Check all of it before using it, especially the names of degrees and institutions.",
  );
  try {
    version = await withTranslator(
      from,
      language,
      (progress) => {
        status.textContent =
          progress < 1
            ? `${t("Downloading the translator, about 40 MB")}: ${Math.round(progress * 100)} %`
            : t("Translating on your computer…");
      },
      (translate) => translateCv(cv, from, language, translate),
    );
  } catch {
    version = copyFor(cv, language);
    message = t(
      "The translator could not start: check your connection and try again after reloading. The headings have changed, and you can translate the rest here.",
    );
  }
  // Another CV may have been opened in the meantime.
  if (current !== owner) return;
  owner.versions[language] = version;
  owner.shown = language;
  status.textContent = message;
  showReview();
};

/** @param {Extraction} file */
const use = (file) => {
  // In Word a line is a whole paragraph. In the others it can be a piece of one.
  const text = file.source?.type === "docx" ? file.text : joinWrapped(file.text);
  const original = parseCv(text, file.largestText);
  const language = detectLanguage(file.text);
  current = {
    file,
    original,
    language,
    shown: language,
    versions: { [language]: improveCv(original, language) },
  };
  byId("version-status").textContent = "";
  showReview();
  for (const button of document.querySelectorAll("[data-step]")) {
    /** @type {HTMLButtonElement} */ (button).disabled = false;
  }
  byId("erase").hidden = false;
  goTo("review");
  checkSpelling();
};

/** The dictionaries take a moment, so the rest of the review does not wait for them. */
const checkSpelling = async () => {
  if (spelling) return;
  // Without them only the spelling goes unchecked.
  spelling = await loadSpelling().catch(() => null);
  if (spelling) showReview();
};

/** @param {File | undefined} file */
const open = async (file) => {
  if (!file) return;
  const status = byId("read-status");
  drop.ariaBusy = "true";
  status.textContent = t("Reading the file…");
  try {
    const extraction = await readFile(file, loadPdfjs, (images) => {
      const text = t("It is an image: recognising the text on your computer…");
      status.textContent = text;
      return recognize(images, (progress) => {
        status.textContent = `${text} ${Math.round(progress * 100)} %`;
      });
    });
    status.textContent = "";
    use(extraction);
  } catch (error) {
    if (!(error instanceof ReadError)) throw error;
    status.textContent = error.message;
  } finally {
    drop.ariaBusy = "false";
  }
};

const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");

const isDark = () =>
  (document.documentElement.dataset.theme ?? (systemTheme.matches ? "dark" : "light")) === "dark";

const labelTheme = () => {
  byId("theme").textContent = isDark() ? t("Light mode") : t("Dark mode");
};

/** @param {Language} language */
const showLanguage = (language) => {
  setUiLanguage(language);
  document.documentElement.lang = language;
  for (const element of document.querySelectorAll("[data-text]")) {
    const { dataset } = /** @type {HTMLElement} */ (element);
    // Kept in English, which is the key of every translation.
    dataset.text ||= element.textContent.replace(/\s+/g, " ").trim();
    element.textContent = t(/** @type {import('./language.js').Text} */ (dataset.text));
  }
  document.querySelector("nav")?.setAttribute("aria-label", t("Steps"));
  const button = byId("language");
  button.textContent = uiLanguage() === "es" ? "English" : "Español";
  button.lang = uiLanguage() === "es" ? "en" : "es";
  labelTheme();
  byId("read-status").textContent = "";
  byId("version-status").textContent = "";
  showReview();
  translateJobs();
};

systemTheme.addEventListener("change", labelTheme);
// Like the language, it lasts until the tab is closed: nothing is stored.
byId("theme").addEventListener("click", () =>
  animate(() => {
    document.documentElement.dataset.theme = isDark() ? "light" : "dark";
    labelTheme();
  }),
);
byId("language").addEventListener("click", () =>
  animate(() => showLanguage(uiLanguage() === "es" ? "en" : "es")),
);
// Spanish for anybody whose browser uses a language of Spain; English for everybody else.
showLanguage(/^(?:es|ca|gl|eu)\b/i.test(navigator.language) ? "es" : "en");

const input = /** @type {HTMLInputElement} */ (byId("file"));
input.addEventListener("change", async () => {
  await open(input.files?.[0]);
  // Lets the same file be chosen again after correcting it.
  input.value = "";
});

drop.addEventListener("dragover", () => drop.classList.add("over"));
drop.addEventListener("dragleave", () => drop.classList.remove("over"));
drop.addEventListener("drop", (event) => {
  drop.classList.remove("over");
  open(event.dataTransfer?.files[0]);
});
// Without this, a file dropped outside the box would replace the page.
for (const type of ["dragover", "drop"]) {
  window.addEventListener(type, (event) => event.preventDefault());
}

byId("use-pasted").addEventListener("click", () => {
  const text = /** @type {HTMLTextAreaElement} */ (byId("pasted")).value.trim();
  if (text.length < 100) {
    byId("read-status").textContent = t("Paste the whole CV: there is too little text to review.");
    return;
  }
  byId("read-status").textContent = "";
  use(fromText(text));
});

for (const button of document.querySelectorAll("[data-step], [data-go]")) {
  const { step, go } = /** @type {HTMLElement} */ (button).dataset;
  button.addEventListener("click", () => goTo(/** @type {Step} */ (step ?? go)));
}
byId("design").addEventListener("change", showDesign);
byId("download").addEventListener("click", () => {
  if (current) downloadDocx(output(withoutEmpty(cvFor(current.shown).cv), current.shown));
});
byId("print").addEventListener("click", () => {
  if (current) print(output(withoutEmpty(cvFor(current.shown).cv), current.shown));
});
for (const id of ["editor", "filters"]) {
  byId(id).addEventListener("submit", (event) => event.preventDefault());
}

// Reloading is the surest way to forget everything.
byId("erase").addEventListener("click", () => {
  current = null;
  window.location.reload();
});
window.addEventListener("beforeunload", (event) => {
  if (current) event.preventDefault();
});
