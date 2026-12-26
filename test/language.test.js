import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { AREAS } from "../public/cv/lexicon.js";
import { SOURCES } from "../public/jobs/employers.js";
import { setUiLanguage, t } from "../public/language.js";
import { SPANISH } from "../public/spanish.js";

test("every text of the page and every source has its Spanish translation", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const texts = [...html.matchAll(/data-text[^>]*>([^<]*)</g)].map(([, text]) =>
    text.replace(/\s+/g, " ").trim(),
  );
  assert.ok(texts.length > 20);
  for (const text of [...texts, ...SOURCES.map(({ label }) => label)]) {
    assert.ok(Object.hasOwn(SPANISH, text), text);
  }
});

test("a translation has the same values as the original", () => {
  const values = (/** @type {string} */ text) => (text.match(/\{\d\}/g) ?? []).sort().join();
  for (const [english, spanish] of Object.entries(SPANISH)) {
    assert.equal(values(spanish), values(english), english);
  }
});

test("values go in their place", (context) => {
  context.after(() => setUiLanguage("en"));
  assert.equal(t("“{0}”", "$& {0}"), "“$& {0}”");
  setUiLanguage("es");
  assert.equal(t("“{0}”", "HPLC"), "«HPLC»");
  assert.equal(AREAS.quality.es, "Calidad");
});
