import assert from "node:assert/strict";
import { test } from "node:test";
import { deflateRawSync } from "node:zlib";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { readDocx, writeDocx } from "../public/cv/docx.js";
import { layoutPage, readFile, readPdf } from "../public/cv/extract.js";
import { parseCv } from "../public/cv/parse.js";
import { improveCv } from "../public/cv/review.js";
import { readZip, writeZip } from "../public/cv/zip.js";
import { makePdf, SAMPLE_CV } from "./helpers.js";

const library = /** @type {typeof import('pdfjs-dist')} */ (/** @type {unknown} */ (pdfjs));
const rows = (/** @type {number} */ count, /** @type {number} */ x, /** @type {string} */ text) =>
  Array.from({ length: count }, (_, index) => ({
    x,
    y: 780 - index * 16,
    text: `${text} ${index}`,
  }));

test("a single-column PDF is read in order", async () => {
  const result = await readPdf(makePdf(rows(20, 60, "Linea de texto del curriculum")), library);
  assert.equal(result.columns, false);
  assert.equal(result.scanned, false);
  assert.equal(result.pages, 1);
  assert.match(result.text, /^Linea de texto del curriculum 0\nLinea de texto del curriculum 1\n/);
});

test("a two-column PDF is detected and read column by column, main column first", async () => {
  const pieces = [
    ...rows(20, 40, "Contacto e idiomas"),
    ...rows(20, 300, "Experiencia en laboratorio"),
  ];
  const result = await readPdf(makePdf(pieces), library);
  assert.equal(result.columns, true);
  assert.ok(result.text.indexOf("laboratorio 19") < result.text.indexOf("idiomas 0"));
});

test("dates aligned to the right are not a second column", () => {
  const pieces = Array.from({ length: 20 }, (_, index) => [
    {
      text: "Tecnico de control de calidad en laboratorio",
      x: 40,
      y: 800 - index * 16,
      width: 230,
      size: 10,
    },
    { text: "2024", x: 520, y: 800 - index * 16, width: 24, size: 10 },
  ]).flat();
  const layout = layoutPage(pieces, 595);
  assert.equal(layout.columns, false);
  assert.match(layout.text, /laboratorio 2024/);
});

test("a PDF without text is reported as an image", async () => {
  assert.equal((await readPdf(makePdf([]), library)).scanned, true);
});

test("a written Word file can be read back, with special characters", async () => {
  const cv = improveCv(parseCv(SAMPLE_CV), "es");
  cv.sections[0].lines.push('I+D & <calidad> "ñ" 😀\u0000');
  const result = await readDocx(writeDocx(cv, "es").buffer);
  assert.match(result.text, /I\+D & <calidad> "ñ" 😀/);
  assert.match(result.text, /Formación académica/);
  assert.deepEqual(
    [result.columns, result.tables, result.images, result.textBoxes],
    [false, false, false, false],
  );
  const parsed = parseCv(result.text);
  assert.equal(parsed.name, "Lucía Ejemplo Prueba");
  assert.equal(parsed.email, "lucia@example.com");
});

test("tables, columns, text boxes and header contact details are found in Word files", async () => {
  const body =
    '<w:document><w:tbl><w:p><w:r><w:t>Celda</w:t></w:r></w:p></w:tbl><w:txbxContent><w:p><w:t>Caja</w:t></w:p></w:txbxContent><mc:Fallback><w:t>Caja</w:t></mc:Fallback><w:cols w:num="2"/></w:document>';
  const file = writeZip({
    "word/document.xml": body,
    "word/header1.xml": "<w:p><w:t>ana@example.com</w:t></w:p>",
  });
  const result = await readDocx(file.buffer);
  assert.ok(result.tables && result.columns && result.textBoxes);
  assert.equal(result.headerText, "ana@example.com");
  assert.equal(result.text.match(/Caja/g)?.length, 1);
});

/** @param {Buffer} data @param {number} size */
const compressedZip = (data, size) => {
  const name = Buffer.from("word/document.xml");
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(size, 24);
  central.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(30 + name.length + data.length, 16);
  return new Uint8Array(Buffer.concat([local, name, data, central, name, end])).buffer;
};

test("compressed entries are read, and a ZIP bomb is stopped", async () => {
  const text = "<w:p><w:t>Hola</w:t></w:p>";
  const normal = await readZip(compressedZip(deflateRawSync(text), text.length), () => true);
  assert.equal(new TextDecoder().decode(normal.get("word/document.xml")), text);
  const bomb = deflateRawSync(Buffer.alloc(25_000_000));
  await assert.rejects(
    readZip(compressedZip(bomb, 10), () => true),
    /too large/,
  );
});

test("files of other types and damaged files get a helpful message", async () => {
  const never = async () => assert.fail("must not load anything");
  await assert.rejects(readFile(new File(["hola"], "cv.pdf"), never, never), /PDF, Word/);
  await assert.rejects(
    readFile(new File(["PK\u0003\u0004roto"], "cv.docx"), never, never),
    /damaged/,
  );
});

test("a photo of a CV goes through text recognition, column by column", async () => {
  const photo = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0])], "cv.png");
  const never = async () => assert.fail("must not load the PDF library");
  const word = (
    /** @type {string} */ text,
    /** @type {number} */ x,
    /** @type {number} */ row,
  ) => ({
    text,
    x,
    y: -row * 20,
    width: 90,
    size: 10,
  });
  const words = Array.from({ length: 15 }, (_, row) => [
    word(`lateral${row}`, 40, row),
    word(`principal ${row} laboratorio`, 300, row),
  ]).flat();
  words.push(word("ana G example.com", 40, 15));
  const result = await readFile(photo, never, async (images) => {
    assert.deepEqual(images, [photo]);
    return [words];
  });
  assert.deepEqual([result.scanned, result.source], [true, null]);
  assert.ok(result.text.indexOf("principal 14") < result.text.indexOf("lateral0"));
  assert.match(result.text, /ana@example\.com/);
  await assert.rejects(
    readFile(photo, never, async () => [[]]),
    /sharper/,
  );
});
