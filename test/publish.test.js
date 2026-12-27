import assert from "node:assert/strict";
import { test } from "node:test";
import { readJob, secondsToWait } from "../server/providers.js";
import { allFailed, publishEmployer, withPolicy } from "../server/publish.js";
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
  const { listings, unread } = await publishEmployer("bayer", JOB_SOURCES.bayer, {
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
  assert.deepEqual(unread, ["broken"], "closed and withdrawn offers were read");
  const published = listings?.[0].detail;
  assert.equal(published?.closes, "2027-01-31");
  assert.equal(published?.requirements.years, 3);
  assert.ok(published?.requirements.terms.includes("gmp"));
  assert.doesNotMatch(JSON.stringify(listings), /Texto de la empresa/);
});

test("an employer that does not answer is reported, and none at all stops the publication", async () => {
  const failed = await publishEmployer("bayer", JOB_SOURCES.bayer, {
    list: async () => {
      throw new Error("down");
    },
  });
  assert.deepEqual(failed, { employer: "bayer", error: "down" });
  assert.equal(allFailed([failed, failed]), true);
  assert.equal(allFailed([failed, failed, { employer: "gsk", listings: [] }]), false);
});

test("an employer that lists its offers but refuses to show them has not answered", async () => {
  const refused = await publishEmployer("bayer", JOB_SOURCES.bayer, {
    list: async () => ["one", "two"].map(listing),
    read: async () => {
      throw new Error("Unexpected status 429");
    },
  });
  assert.deepEqual(refused, { employer: "bayer", error: "Unexpected status 429" });
});

test("a busy site is asked again when it says, and one that refuses is not", () => {
  assert.equal(secondsToWait(429, "7", 0), 7);
  assert.equal(secondsToWait(503, null, 1), 10);
  assert.equal(secondsToWait(429, "7", 2), null, "it does not insist forever");
  assert.equal(secondsToWait(429, "3600", 0), null);
  assert.equal(secondsToWait(403, "7", 0), null);
});

test("the published page carries its security policy, or is not published", () => {
  const html = withPolicy('<head><meta charset="utf-8" /></head>', "default-src 'none'");
  assert.match(html, /http-equiv="Content-Security-Policy" content="default-src 'none'"/);
  assert.throws(() => withPolicy("<head></head>", "default-src 'none'"));
});

test("a busy site is not taken for a closed offer", async (context) => {
  const answer = (/** @type {number} */ status) =>
    context.mock.method(
      globalThis,
      "fetch",
      async () => new Response("", { status, headers: { "retry-after": "3600" } }),
    );
  answer(429);
  await assert.rejects(readJob(JOB_SOURCES.baxter, "/job/Madrid/Example_1"), /429/);
  answer(404);
  assert.equal(await readJob(JOB_SOURCES.baxter, "/job/Madrid/Example_1"), null);
});
