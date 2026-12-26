import assert from "node:assert/strict";
import { test } from "node:test";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { readDocx, writeDocx } from "../public/cv/docx.js";
import { alignLines, editDocx } from "../public/cv/docx-edit.js";
import { readPdf } from "../public/cv/extract.js";
import { cvToText, parseCv } from "../public/cv/parse.js";
import { findBackground, findPhoto, imageBoxes } from "../public/cv/pdf-look.js";
import { improveCv } from "../public/cv/review.js";
import { deriveStyle, fontFamily, toBlocks } from "../public/cv/style.js";
import { copyFor } from "../public/cv/translate.js";
import { readZip, writeZip } from "../public/cv/zip.js";
import { makePdf } from "./helpers.js";

const library = /** @type {typeof import('pdfjs-dist')} */ (/** @type {unknown} */ (pdfjs));

/** @param {string} text @param {string} [run] @param {string} [format] */
const p = (text, run = "", format = "") =>
  `<w:p><w:pPr>${format}</w:pPr><w:r><w:rPr>${run}</w:rPr><w:t>${text}</w:t></w:r></w:p>`;
const RED = '<w:color w:val="C00000"/>';
const WHITE = '<w:color w:val="FFFFFF"/>';
const PHOTO = "<w:p><w:r><w:drawing><pic:pic/></w:drawing></w:r></w:p>";
const BULLETED = '<w:numPr><w:numId w:val="7"/></w:numPr>';

/** A CV of two columns in a table, with a photo, colours and the contact details in the header. */
const styledCv = () => {
  const side = [
    PHOTO,
    p("IDIOMAS", RED),
    p("Inglés B2", WHITE),
    p("CONOCIMIENTOS", RED),
    p("Excel, HPLC, NCF"),
  ];
  const main = [
    p("Lucía Ejemplo Prueba", '<w:sz w:val="40"/>'),
    p("Granada"),
    p("DNI: 00000000T"),
    p("MI FORMACIÓN", RED),
    p("Grado en Farmacia, Universidad de Granada, 2020 - 2025"),
    p("PRÁCTICAS", RED),
    `<w:p><w:pPr>${BULLETED}</w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Control de calidad</w:t></w:r><w:r><w:t xml:space="preserve"> en laboratorio, 2025</w:t></w:r></w:p>`,
    p("- Revisión de PNT &amp; NCF"),
  ];
  const cell = (/** @type {string[]} */ content) => `<w:tc>${content.join("")}</w:tc>`;
  return writeZip({
    "word/document.xml": `<w:document><w:body><w:tbl><w:tr>${cell(side)}${cell(main)}</w:tr></w:tbl><w:p/><w:sectPr/></w:body></w:document>`,
    "word/header1.xml": `<w:hdr>${p("lucia@example.com | 600 000 000")}</w:hdr>`,
    "word/media/image1.png": new Uint8Array([0x89, 0, 255, 254]),
    "word/_rels/document.xml.rels": '<Relationship Target="mailto:lucia@example.com"/>',
    "docProps/app.xml": "<Properties><Company>Farmacia Ajena</Company></Properties>",
    "docProps/core.xml": "<dc:creator>Otra Persona</dc:creator>",
  }).buffer;
};

/** @param {ArrayBuffer} buffer */
const parseFile = async (buffer) => {
  const { text, largestText } = await readDocx(buffer);
  return parseCv(text, largestText);
};

/** @param {(cv: import('../public/cv/parse.js').Cv) => void} [change] @param {boolean} [english] */
const edited = async (change = () => {}, english = false) => {
  const buffer = styledCv();
  const spanish = improveCv(await parseFile(buffer), "es");
  const cv = english ? copyFor(spanish, "en") : spanish;
  change(cv);
  const result = await editDocx(buffer, cv, english);
  const files = await readZip(result.buffer);
  const read = (/** @type {string} */ name) => new TextDecoder().decode(files.get(name));
  return { files, read, xml: read("word/document.xml"), file: await readDocx(result.buffer), cv };
};

/** @param {string} xml @param {string} tag */
const count = (xml, tag) => xml.split(tag).length - 1;

test("the original design survives: photo, table, colours and formatted words", async () => {
  const { files, read, xml } = await edited();
  assert.ok(xml.includes(PHOTO));
  assert.equal(count(xml, "<w:tc>"), 2);
  assert.equal(count(xml, RED), 4);
  assert.match(xml, /<w:b\/><\/w:rPr><w:t>Control de calidad<\/w:t>/);
  assert.deepEqual([...(files.get("word/media/image1.png") ?? [])], [0x89, 0, 255, 254]);
  assert.match(xml, /<w:t>- Revisión de PNT &amp; NCF<\/w:t>/);
  assert.doesNotMatch(read("docProps/core.xml"), /Otra Persona/);
  // Without them, the preview of macOS never finishes.
  for (const prefix of ["cp", "dc", "dcterms", "dcmitype", "xsi"]) {
    assert.ok(read("docProps/core.xml").includes(`xmlns:${prefix}=`), prefix);
  }
  assert.match(read("docProps/app.xml"), /<Company><\/Company>/);
});

test("private data goes, headings are standard and the header details reach the body", async () => {
  const { xml } = await edited();
  assert.doesNotMatch(xml, /00000000T/);
  assert.match(xml, />FORMACIÓN ACADÉMICA</);
  assert.match(xml, />IDIOMAS</);
  assert.match(xml, /600 000 000 \| |lucia@example.com \| 600 000 000/);
});

test("the edited file reads as the CV on screen", async () => {
  const { file, cv } = await edited((cv) => {
    const experience = cv.sections.find(({ kind }) => kind === "experience");
    experience?.lines.splice(1, 1, "• Revisión de 12 PNT", "• Validación <de> métodos");
    cv.sections.find(({ kind }) => kind === "skills")?.lines.splice(0, 1, "NCF, Excel, HPLC");
    cv.headline = "Candidatura: Técnico de calidad";
  });
  const text = cvToText(improveCv(parseCv(file.text), "es"));
  for (const section of cv.sections) {
    for (const line of section.lines) assert.ok(text.includes(line.replace("• ", "")), line);
  }
  assert.match(file.text, /Lucía Ejemplo Prueba\nCandidatura: Técnico de calidad\n/);
});

test("the headline does not take the white letters of a sidebar", async () => {
  const { xml } = await edited((cv) => {
    cv.headline = "Candidatura: Técnico";
  });
  assert.equal(count(xml, WHITE), 1);
  assert.match(xml, /Candidatura: Técnico/);
});

test("a changed city does not rename the university", async () => {
  const { file } = await edited((cv) => {
    cv.city = "Madrid";
    cv.email = "nuevo@example.com";
  });
  assert.match(file.text, /^Madrid$/m);
  assert.match(file.text, /Universidad de Granada/);
  assert.match(file.text, /nuevo@example\.com/);
  assert.doesNotMatch(file.text, /lucia@example/);
});

test("sections are added with the look of the others, and emptied cells keep a paragraph", async () => {
  const { xml } = await edited((cv) => {
    cv.sections = cv.sections.filter(({ kind }) => kind !== "languages");
    cv.sections.push({ kind: "courses", title: "Cursos y certificados", lines: ["Curso de NCF"] });
  });
  assert.doesNotMatch(xml, /IDIOMAS|Inglés/);
  assert.match(xml, /C00000"\/><\/w:rPr><w:t xml:space="preserve">CURSOS Y CERTIFICADOS</);
  assert.match(xml, /Curso de NCF/);
  for (const cell of xml.match(/<w:tc>[\s\S]*?<\/w:tc>/g) ?? [])
    assert.match(cell, /<\/w:p><\/w:tc>$/);
  assert.equal(count(xml, "<w:p>"), count(xml, "</w:p>"));
});

test("a translated version changes the headings inside the same design", async () => {
  const { xml } = await edited((cv) => {
    const education = cv.sections.find(({ kind }) => kind === "education");
    if (education) education.lines = ["Degree in Pharmacy, University of Granada, 2020 - 2025"];
  }, true);
  assert.match(xml, />LANGUAGES</);
  assert.match(xml, />EDUCATION</);
  assert.match(xml, /Degree in Pharmacy, University of Granada/);
  assert.equal(count(xml, RED), 4);
});

test("text added at the start, the middle or the end of a formatted line is kept", async () => {
  for (const line of [
    "Gran Control de calidad en laboratorio, 2025",
    "Control de la calidad en laboratorio, 2025",
    "Control de calidad total en laboratorio, 2025",
    "Control de calidad en laboratorio, 2025 y 2026",
    "Calidad",
  ]) {
    const { file } = await edited((cv) => {
      const experience = cv.sections.find(({ kind }) => kind === "experience");
      if (experience) experience.lines[0] = line;
    });
    assert.ok(file.text.split("\n").includes(line), line);
  }
});

test("lines are paired by content first", () => {
  assert.deepEqual(alignLines(["a", "b", "c"], ["a", "x", "c", "d"]), [
    { old: 0, next: 0 },
    { old: 1, next: 1 },
    { old: 2, next: 2 },
    { old: null, next: 3 },
  ]);
});

test("font names inside a PDF become names that Word knows", () => {
  assert.equal(fontFamily("ABCDEF+Calibri-Bold"), "Calibri");
  assert.equal(fontFamily("ArialMT"), "Arial");
  assert.equal(fontFamily("TimesNewRomanPS-BoldMT"), "Times New Roman");
  assert.equal(fontFamily('"><script>'), "script");
  assert.equal(fontFamily(""), "Calibri");
});

test("a new version of a PDF takes its colours, sizes and capitals", async () => {
  const lines = ["Ana Ejemplo Prueba", "ana@example.com", "FORMACION", "Grado en Farmacia, 2025"];
  const pdf = makePdf(
    lines.map((text, index) => ({
      x: 60,
      y: 780 - index * 40,
      text,
      size: index === 0 ? 24 : index === 2 ? 14 : 11,
      color: text === "FORMACION" ? "0.8 0 0" : "0 0 0",
    })),
  );
  const { source, text } = await readPdf(pdf, library);
  assert.equal(source?.type, "pdf");
  const looks = source?.type === "pdf" ? source.looks : [];
  const style = deriveStyle(looks, "Ana Ejemplo Prueba");
  assert.deepEqual([style.name.size, style.heading.size, style.body.size], [24, 14, 11]);
  assert.deepEqual([style.heading.color, style.heading.upper], ["#cc0000", true]);
  assert.equal(style.body.color, "#000000");
  const files = await readZip(writeDocx(improveCv(parseCv(text), "es"), "es", style).buffer);
  const written = new TextDecoder().decode(files.get("word/styles.xml"));
  assert.match(written, /<w:caps\/><w:color w:val="cc0000"\/><w:sz w:val="28"\/>/);
  assert.match(written, /w:ascii="Helvetica"/);
});

test("a PDF with a sidebar and a photo keeps both, in the page and in Word", async () => {
  const rows = (/** @type {number} */ x, /** @type {string[]} */ texts) =>
    texts.map((text, index) => ({ x, y: 780 - index * 20, text }));
  const side = [
    "CONTACT",
    "ana@example.com",
    "SKILLS",
    "HPLC",
    "GMP",
    "LIMS",
    "Excel",
    "LANGUAGES",
  ];
  const main = [
    "Ana Example Sample",
    "PROFILE",
    "Pharmacy graduate finishing a master",
    "EDUCATION",
  ];
  const pdf = makePdf([
    ...rows(24, [...side, "English C1", "Spanish native"]),
    ...rows(230, [...main, ...Array.from({ length: 10 }, (_, line) => `Subject number ${line}`)]),
  ]);
  const image = new Uint8Array([1, 2, 3]);
  const { text, source } = await readPdf(pdf, library, async (_, found) => {
    assert.equal(found?.left, true);
    assert.ok(found && found.edge > 90 && found.edge < 230);
    return {
      sidebar: { left: true, share: 0.35, color: "#103030", swatch: image },
      photo: { png: image, width: 80, height: 100, aside: true },
    };
  });
  assert.ok(source?.type === "pdf");
  const style = deriveStyle(source.looks, "Ana Example Sample", source.page);
  assert.deepEqual([...(style.aside?.sections ?? [])], ["skills", "languages"]);
  assert.equal(style.aside?.contact, true);
  assert.equal(style.aside?.body.color, "#ffffff", "black cannot be read on a dark sidebar");

  const cv = improveCv(parseCv(text), "en");
  const place = (/** @type {string} */ wanted) =>
    toBlocks(cv, style).find((block) => block.text === wanted)?.aside;
  assert.equal(place("HPLC"), true);
  assert.equal(place("ana@example.com"), true);
  assert.equal(place("Subject number 3"), false);

  const files = await readZip(writeDocx(cv, "en", style).buffer);
  const xml = new TextDecoder().decode(files.get("word/document.xml"));
  assert.equal(count(xml, "<w:tc>"), 2);
  assert.ok(files.has("word/media/photo.png"));
  assert.ok(files.has("word/header1.xml"));
  // The text can still be read back by a system.
  assert.match((await readDocx(writeDocx(cv, "en", style).buffer)).text, /Subject number 3/);
});

test("the photo is found among the images of a page, wherever it was moved", () => {
  const { OPS } = library;
  const operators = {
    fnArray: [
      OPS.save,
      OPS.transform,
      OPS.transform,
      OPS.paintImageXObject,
      OPS.restore,
      OPS.transform,
      OPS.paintImageXObject,
    ],
    argsArray: [
      null,
      [1, 0, 0, 1, 50, 700],
      [90, 0, 0, 100, 0, 0],
      ["photo"],
      null,
      [12, 0, 0, 12, 20, 20],
      ["icon"],
    ],
  };
  const boxes = imageBoxes(operators, OPS, 842);
  assert.equal(boxes.length, 2);
  assert.deepEqual(findPhoto(boxes), { x: 50, y: 42, width: 90, height: 100 });
  assert.equal(findPhoto([boxes[1]]), null);
});

test("the colour of a sidebar is found, and where it ends", () => {
  const [width, height] = [200, 120];
  const image = (/** @type {(x: number) => boolean} */ isDark) => ({
    width,
    height,
    data: Uint8ClampedArray.from({ length: width * height * 4 }, (_, index) =>
      isDark(Math.floor(index / 4) % width) ? 16 : 255,
    ),
  });
  assert.deepEqual(
    findBackground(
      image((x) => x < 70),
      { left: true, edge: 0.3 },
    ),
    {
      color: "#101010",
      share: 0.35,
    },
  );
  const right = findBackground(
    image((x) => x >= 130),
    { left: false, edge: 0.7 },
  );
  assert.equal(right.color, "#101010");
  assert.ok(Math.abs(right.share - 0.35) < 0.01);
  assert.equal(
    findBackground(
      image(() => false),
      { left: true, edge: 0.3 },
    ).color,
    null,
  );
});
