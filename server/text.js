const NAMED = /** @type {Record<string, string>} */ ({
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  bull: "•",
  rsquo: "’",
  lsquo: "‘",
  ldquo: "“",
  rdquo: "”",
  hellip: "…",
  euro: "€",
});
for (const [letters, suffix] of [
  ["áéíóúÁÉÍÓÚ", "acute"],
  ["ñÑãõ", "tilde"],
  ["üöäÜÖÄ", "uml"],
  ["àèò", "grave"],
  ["çÇ", "cedil"],
]) {
  for (const letter of letters) NAMED[letter.normalize("NFD")[0] + suffix] = letter;
}

/** @param {string} text */
export const decodeEntities = (text) =>
  text.replace(/&(#x[\da-f]{1,6}|#\d{1,7}|\w{1,10});/gi, (whole, code) => {
    if (code[0] !== "#") return NAMED[code] ?? whole;
    const value = /^#x/i.test(code) ? Number.parseInt(code.slice(2), 16) : Number(code.slice(1));
    return value > 0 && value <= 0x10ffff ? String.fromCodePoint(value) : "";
  });

/**
 * Turns an employer's HTML into plain text. The page shows it as text, never as markup.
 * @param {string} html
 */
export const htmlToText = (html) =>
  decodeEntities(
    html
      .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, " ")
      .replace(/\s+/g, " ")
      .replace(/<li\b[^>]*>/gi, "\n• ")
      .replace(/<(br|\/p|\/div|\/h\d|\/ul|\/ol|\/tr)\b[^>]*>/gi, "\n")
      .replace(/<[^>]*>/g, ""),
  )
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

// Cities that appear on their own, with no country, in some employers' listings.
const SPANISH_CITIES =
  /^((?:madrid|barcelona|sant cugat|esplugues|parets|sant feliu|sant andreu)\b.*|alcobendas|tres cantos|alcal[aá] de henares|valencia|val[eè]ncia|sevilla|bilbao|zaragoza|m[aá]laga|granada|vigo|porri[ñn]o|le[oó]n|burgos|aranda de duero|sant joan desp[ií]|toledo|valladolid|murcia|alicante|a coru[ñn]a|santiago de compostela|pamplona|oviedo|salamanca|huesca|barber[aà] del vall[eè]s)$/i;

/** @param {string | undefined} location */
export const isInSpain = (location) => {
  const text = (location ?? "").trim();
  return (
    /\b(spain|españa|espanya|ESP)\b/i.test(text) ||
    /(^|[-,]\s*)ES($|\s*-)/.test(text) ||
    SPANISH_CITIES.test(text)
  );
};

/**
 * Keeps the Spanish places of a "Lisbon; Madrid, Spain; Madrid, Spain" list, once each.
 * @param {string} location
 */
export const spanishPlaces = (location) => {
  const places = [...new Set(location.split(";").map((place) => place.trim()))].filter(Boolean);
  const spanish = places.filter(isInSpain);
  return (spanish.length > 0 ? spanish : places).join("; ") || "Spain";
};
