import assert from "node:assert/strict";
import { test } from "node:test";
import { failedMost, publishEmployer, withPolicy } from "../server/publish.js";
import { JOB_SOURCES } from "../server/sources.js";

const listing = (/** @type {string} */ ref) => ({
  ref,
  title: "Técnico de calidad",
  location: "Madrid",
  posted: null,
  url: `https://example.com/${ref}`,
});
const detail = {
  open: true,
  description: "Buscamos a una persona con 3 años de experiencia en NCF. Texto de la empresa.",
  location: "Madrid",
  posted: null,
  closes: "2027-01-31",
  url: "https://example.com",
};

test("only open offers are published, with what they ask for and without their text", async () => {
  const { listings } = await publishEmployer("bayer", JOB_SOURCES.bayer, {
    list: async () => ["open", "closed", "gone", "broken"].map(listing),
    read: async (_, ref) => {
      if (ref === "broken") throw new Error("down");
      if (ref === "gone") return null;
      return { ...detail, open: ref === "open" };
    },
  });
  assert.deepEqual(
    listings?.map(({ ref }) => ref),
    ["open"],
  );
  const published = listings?.[0].detail;
  assert.equal(published?.closes, "2027-01-31");
  assert.equal(published?.requirements.years, 3);
  assert.ok(published?.requirements.terms.includes("gmp"));
  assert.doesNotMatch(JSON.stringify(listings), /Texto de la empresa/);
});

test("an employer that does not answer is reported, and too many stop the publication", async () => {
  const failed = await publishEmployer("bayer", JOB_SOURCES.bayer, {
    list: async () => {
      throw new Error("down");
    },
  });
  assert.deepEqual(failed, { employer: "bayer", error: true });
  assert.equal(failedMost([failed, failed, { employer: "gsk", listings: [] }]), true);
  assert.equal(failedMost([failed, { employer: "gsk", listings: [] }]), false);
});

test("the published page carries its security policy, or is not published", () => {
  const html = withPolicy('<head><meta charset="utf-8" /></head>', "default-src 'none'");
  assert.match(html, /http-equiv="Content-Security-Policy" content="default-src 'none'"/);
  assert.throws(() => withPolicy("<head></head>", "default-src 'none'"));
});
