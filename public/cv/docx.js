import { SIMPLE_STYLE, toBlocks } from "./style.js";
import { readZip, writeZip } from "./zip.js";

/**
 * @typedef {import('./parse.js').Cv} Cv
 * @typedef {import('./extract.js').Extraction} Extraction
 * @typedef {import('./style.js').Style} Style
 * @typedef {import('./style.js').TextStyle} TextStyle
 * @typedef {{ start: number, end: number, text: string }} Unit Piece of text and its place in the XML.
 * @typedef {{ start: number, end: number, units: Unit[], text: string }} Paragraph
 */

const ENTITIES = /** @type {Record<string, string>} */ ({
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&apos;": "'",
});

/** @param {string} text */
const decodeXml = (text) =>
  text
    .replace(/&(?:lt|gt|quot|apos);/g, (entity) => ENTITIES[entity])
    .replace(/&#(\d{1,7});/g, (_, code) => String.fromCodePoint(Math.min(Number(code), 0x10ffff)))
    .replace(/&amp;/g, "&");

/**
 * Fallback repeats, for old versions of Word, a text box that is already there.
 * @param {string} xml
 */
export const withoutFallback = (xml) => xml.replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, "");

/**
 * The paragraphs of a WordprocessingML part. One can contain others, inside a text box.
 * @param {string} xml Without fallbacks.
 */
export const scanParagraphs = (xml) => {
  /** @type {Paragraph[]} */
  const paragraphs = [];
  /** @type {Paragraph[]} */
  const open = [];
  for (const match of xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<[^>]+>/g)) {
    const [tag, run] = match;
    const start = match.index;
    const end = start + tag.length;
    if (/^<w:p(?:\s[^>]*)?>$/.test(tag) && !tag.endsWith("/>")) {
      const paragraph = { start, end, units: [], text: "" };
      paragraphs.push(paragraph);
      open.push(paragraph);
    } else if (tag === "</w:p>") {
      const paragraph = open.pop();
      if (paragraph) paragraph.end = end;
    } else {
      const text =
        run !== undefined
          ? decodeXml(run)
          : /^<w:tab\s?\/>/.test(tag)
            ? " "
            : /^<w:(?:br|cr)\b/.test(tag)
              ? "\n"
              : "";
      const paragraph = open.at(-1);
      if (text && paragraph) {
        paragraph.units.push({ start, end, text });
        paragraph.text += text;
      }
    }
  }
  return paragraphs;
};

/**
 * Text in the biggest letters of the document, usually the name.
 * @param {string} xml
 * @param {Paragraph[]} paragraphs
 */
export const largestText = (xml, paragraphs) => {
  let largest = { size: 0, text: "" };
  for (const { start, end, text } of paragraphs) {
    const own = xml.slice(start, end);
    if (!text.trim() || /<w:p[ >][\s\S]*<w:p[ >]/.test(own)) continue;
    const isTitle = /<w:pStyle w:val="(?:Title|T[ií]tulo|Puesto)"/.test(own);
    const sizes = [...own.matchAll(/<w:sz w:val="(\d{1,3})"/g)].map(([, size]) => Number(size));
    const size = Math.max(isTitle ? 56 : 0, ...sizes);
    if (size > largest.size) largest = { size, text: text.replace(/\s+/g, " ").trim() };
  }
  return largest.text;
};

/** @param {string} xml */
const partText = (xml) =>
  scanParagraphs(withoutFallback(xml))
    .map(({ text }) => text)
    .join("\n");

/** @param {string} name */
export const isMargin = (name) => /^word\/(?:header|footer)\d*\.xml$/.test(name);

/**
 * @param {ArrayBuffer} buffer
 * @returns {Promise<Extraction>}
 */
export const readDocx = async (buffer) => {
  const parts = await readZip(buffer, (name) => name === "word/document.xml" || isMargin(name));
  const decoder = new TextDecoder();
  const main = parts.get("word/document.xml");
  if (!main) throw new Error("Not a Word document");
  const document = withoutFallback(decoder.decode(main));
  const margins = [...parts]
    .filter(([name]) => isMargin(name))
    .map(([, xml]) => partText(decoder.decode(xml)))
    .join("\n");
  return {
    text: `${margins}\n${partText(document)}`.trim(),
    pages: null,
    scanned: false,
    columns: /<w:cols\b[^>]*w:num="[2-9]"/.test(document),
    tables: /<w:tbl>/.test(document),
    textBoxes: /<w:txbxContent>/.test(document),
    images: /<pic:pic\b|<v:imagedata\b/.test(document),
    headerText: margins.trim(),
    largestText: largestText(document, scanParagraphs(document)),
    source: { type: "docx", buffer },
  };
};

/** @param {string} text */
export const escapeXml = (text) =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    // Control characters are not allowed in XML, and Word refuses to open the file.
    .replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "");

/**
 * @param {string} text
 * @param {string} [style]
 */
const paragraph = (text, style) =>
  `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}<w:r><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const WORD_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml";

/**
 * @param {string} id
 * @param {string} name
 * @param {string} paragraphFormat
 * @param {TextStyle} look
 */
const style = (id, name, paragraphFormat, look) =>
  `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:pPr>${paragraphFormat}${look.centered ? '<w:jc w:val="center"/>' : ""}${id === "Heading1" ? '<w:outlineLvl w:val="0"/>' : ""}</w:pPr><w:rPr>${look.bold ? "<w:b/>" : ""}${look.italic ? "<w:i/>" : ""}${look.upper ? "<w:caps/>" : ""}<w:color w:val="${look.color.slice(1)}"/><w:sz w:val="${Math.round(look.size * 2)}"/></w:rPr></w:style>`;

/**
 * @param {'es' | 'en'} language
 * @param {Style} look
 */
const styles = (language, look) => {
  const { body, name, heading, aside } = look;
  const font = escapeXml(look.font);
  const contact = { ...body, centered: name.centered };
  const headingFormat = '<w:keepNext/><w:spacing w:before="240" w:after="80"/>';
  const bulletFormat = '<w:numPr><w:numId w:val="1"/></w:numPr>';
  const sidebar = aside
    ? `${style("SidebarText", "Sidebar Text", "", aside.body)}${style("SidebarHeading", "Sidebar Heading", `${headingFormat}<w:outlineLvl w:val="0"/>`, aside.heading)}${style("SidebarBullet", "Sidebar Bullet", bulletFormat, aside.body)}`
    : "";
  return `${XML}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/><w:color w:val="${body.color.slice(1)}"/><w:sz w:val="${Math.round(body.size * 2)}"/><w:lang w:val="${language === "es" ? "es-ES" : "en-GB"}"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="60" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>${style("Title", "Title", '<w:spacing w:after="40"/>', name)}${style("Subtitle", "Subtitle", '<w:spacing w:after="40"/>', { ...contact, size: body.size + 1.5 })}${style("Contact", "Contact", "", contact)}${style("Heading1", "heading 1", headingFormat, heading)}${style("ListBullet", "List Bullet", bulletFormat, body)}${sidebar}</w:styles>`;
};

/** @type {Record<import('./style.js').BlockType, { main: string | undefined, aside: string }>} */
const STYLE_IDS = {
  name: { main: "Title", aside: "Title" },
  subtitle: { main: "Subtitle", aside: "SidebarText" },
  contact: { main: "Contact", aside: "SidebarText" },
  heading: { main: "Heading1", aside: "SidebarHeading" },
  bullet: { main: "ListBullet", aside: "SidebarBullet" },
  text: { main: undefined, aside: "SidebarText" },
};

/** Measures of Word: twentieths of a point for the page, and English metric units for images. */
const PAGE = { width: 11906, height: 16838 };
const MARGIN = 1134;
const EMU_PER_TWENTIETH = 635;
const DRAWING =
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

/**
 * @param {number} id
 * @param {string} name
 * @param {number} width
 * @param {number} height
 */
const picture = (id, name, width, height) =>
  `<wp:docPr id="${id}" name="${name}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId1${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${width}" cy="${height}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>`;

/** @param {import('./pdf-look.js').Photo} photo */
const photoParagraph = (photo) => {
  const [width, height] = [photo.width, photo.height].map((points) =>
    Math.round(points * 20 * EMU_PER_TWENTIETH),
  );
  return `<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${width}" cy="${height}"/>${picture(1, "Photo", width, height)}</wp:inline></w:drawing></w:r></w:p>`;
};

/**
 * The colour of the sidebar goes in the header, behind the text, so that every page has it.
 * @param {import('./style.js').Sidebar} sidebar
 */
const colorHeader = ({ left, share }) => {
  const width = Math.round(PAGE.width * share) * EMU_PER_TWENTIETH;
  const height = PAGE.height * EMU_PER_TWENTIETH;
  const start = left ? 0 : PAGE.width * EMU_PER_TWENTIETH - width;
  return `${XML}<w:hdr ${W} ${DRAWING}><w:p><w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="1" behindDoc="1" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${start}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="${width}" cy="${height}"/><wp:wrapNone/>${picture(2, "Sidebar", width, height)}</wp:anchor></w:drawing></w:r></w:p></w:hdr>`;
};

/**
 * A table of one row and two cells. The colour is in the cell too, because Word dims what is in
 * the header while the document is being edited.
 * @param {import('./style.js').Sidebar} sidebar
 * @param {string} main
 * @param {string} side
 */
const columnsTable = ({ left, share, color }, main, side) => {
  const sideWidth = Math.round(PAGE.width * share) - MARGIN / 2;
  const mainWidth = PAGE.width - MARGIN - sideWidth;
  const shade = color ? `<w:shd w:val="clear" w:color="auto" w:fill="${color.slice(1)}"/>` : "";
  const columns = [
    { width: sideWidth, format: shade, content: side },
    { width: mainWidth, format: "", content: main },
  ];
  if (!left) columns.reverse();
  // Only the edge between both needs room: the page has its own margins.
  const inner = ['<w:right w:w="200" w:type="dxa"/>', '<w:left w:w="340" w:type="dxa"/>'];
  const cells = columns.map(
    ({ width, format, content }, index) =>
      `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${format}<w:tcMar>${inner[index]}</w:tcMar></w:tcPr>${content || "<w:p/>"}</w:tc>`,
  );
  // Word asks for a paragraph after a table; this one takes no room.
  return `<w:tbl><w:tblPr><w:tblW w:w="${sideWidth + mainWidth}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${columns.map(({ width }) => `<w:gridCol w:w="${width}"/>`).join("")}</w:tblGrid><w:tr>${cells.join("")}</w:tr></w:tbl><w:p><w:pPr><w:spacing w:after="0" w:line="20" w:lineRule="exact"/></w:pPr></w:p>`;
};

/**
 * A Word file with real headings and no metadata. It has a single column, the layout that
 * recruitment systems read best, unless the look to copy has a sidebar.
 * @param {Cv} cv
 * @param {'es' | 'en'} language
 * @param {Style} [look]
 */
export const writeDocx = (cv, language, look = SIMPLE_STYLE) => {
  const { aside, photo } = look;
  const blocks = toBlocks(cv, look);
  /** @param {boolean} inSidebar */
  const column = (inSidebar) =>
    (photo && (photo.aside && Boolean(aside)) === inSidebar ? photoParagraph(photo) : "") +
    blocks
      .filter((block) => block.aside === inSidebar)
      .map(({ type, text }) => paragraph(text, STYLE_IDS[type][inSidebar ? "aside" : "main"]))
      .join("");
  const content = aside ? columnsTable(aside.sidebar, column(false), column(true)) : column(false);
  const swatch = aside?.sidebar.swatch;
  const side = aside ? MARGIN / 2 : MARGIN;

  /** @param {string} id @param {string} type @param {string} target */
  const link = (id, type, target) =>
    `<Relationship Id="${id}" Type="${OFFICE}/${type}" Target="${target}"/>`;
  /** @param {string} links */
  const relationships = (links) =>
    `${XML}<Relationships xmlns="${PACKAGE}/relationships">${links}</Relationships>`;

  return writeZip({
    "[Content_Types].xml": `${XML}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="${WORD_TYPE}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${WORD_TYPE}.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="${WORD_TYPE}.numbering+xml"/>${swatch ? `<Override PartName="/word/header1.xml" ContentType="${WORD_TYPE}.header+xml"/>` : ""}</Types>`,
    "_rels/.rels": relationships(link("rId1", "officeDocument", "word/document.xml")),
    "word/_rels/document.xml.rels": relationships(
      link("rId1", "styles", "styles.xml") +
        link("rId2", "numbering", "numbering.xml") +
        (photo ? link("rId11", "image", "media/photo.png") : "") +
        (swatch ? link("rId3", "header", "header1.xml") : ""),
    ),
    "word/styles.xml": styles(language, look),
    "word/numbering.xml": `${XML}<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="360" w:hanging="240"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`,
    ...(photo && { "word/media/photo.png": photo.png }),
    ...(aside &&
      swatch && {
        "word/header1.xml": colorHeader(aside.sidebar),
        "word/_rels/header1.xml.rels": relationships(link("rId12", "image", "media/sidebar.png")),
        "word/media/sidebar.png": swatch,
      }),
    "word/document.xml": `${XML}<w:document ${W} ${DRAWING}><w:body>${content}<w:sectPr>${swatch ? '<w:headerReference w:type="default" r:id="rId3"/>' : ""}<w:pgSz w:w="${PAGE.width}" w:h="${PAGE.height}"/><w:pgMar w:top="${MARGIN}" w:right="${side}" w:bottom="${MARGIN}" w:left="${side}" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`,
  });
};
