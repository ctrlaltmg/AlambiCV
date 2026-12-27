import assert from "node:assert/strict";
import { test } from "node:test";
import {
  mergeOffers,
  parseOffers,
  readOffers,
  withRetries,
  writeOffers,
} from "../server/offers.js";

const NOW = new Date("2027-01-10T12:00:00Z");
const offer = (/** @type {string | null} */ closes, url = "https://example.com/1") => ({
  ref: "/job/Madrid/Example_1",
  title: "Técnico de calidad",
  location: "Madrid",
  posted: null,
  url,
  detail: { closes, requirements: { terms: [], years: null } },
});
const answered = (/** @type {string} */ checked, /** @type {any[]} */ ...listings) => ({
  employer: "bayer",
  checked,
  listings,
});
const refused = { employer: "bayer", checked: NOW.toISOString(), error: "Unexpected status 429" };

test("offers from a computer fill in for an employer that does not answer", () => {
  const saved = answered("2027-01-09T12:00:00Z", offer("2027-01-31"), offer("2027-01-09"));
  const [result] = mergeOffers([refused], [saved], NOW);
  assert.equal(result.listings?.length, 1, "the closed one is left out");
  assert.equal(result.checked, saved.checked);

  const fresh = answered(NOW.toISOString());
  assert.deepEqual(mergeOffers([fresh], [saved], NOW), [fresh]);
});

test("offers that are too old are not used", () => {
  const old = answered("2027-01-06T12:00:00Z", offer(null));
  assert.deepEqual(mergeOffers([refused], [old], NOW), [refused]);
});

test("the date shown is that of the oldest answer", () => {
  const text = writeOffers([
    answered(NOW.toISOString()),
    { ...answered("2027-01-09T12:00:00Z"), employer: "gsk" },
    { ...refused, employer: "ucb", checked: "2027-01-01T12:00:00Z" },
  ]);
  assert.deepEqual(JSON.parse(text.split("\n")[0]), { updated: "2027-01-09T12:00:00Z" });
});

test("the file is read back without strange employers or links", async () => {
  const results = [
    answered(NOW.toISOString(), offer(null), offer(null, "javascript:alert(1)")),
    { ...answered(NOW.toISOString()), employer: "unknown" },
    refused,
  ];
  const parsed = parseOffers(writeOffers(results));
  assert.deepEqual(parsed, [answered(NOW.toISOString(), offer(null))]);
  assert.deepEqual(await readOffers("/does/not/exist"), []);
});

test("a dropped connection is tried again, but not forever", async () => {
  let calls = 0;
  const failsUntil = (/** @type {number} */ success) => async () => {
    calls += 1;
    if (calls < success) throw new Error("connection reset");
    return "sent";
  };
  assert.equal(await withRetries(failsUntil(3), { waitMs: 0 }), "sent");
  assert.equal(calls, 3);
  calls = 0;
  await assert.rejects(withRetries(failsUntil(9), { waitMs: 0 }), /connection reset/);
  assert.equal(calls, 4);
});

test("offers that an employer lists but does not show come from the computer", () => {
  const named = (/** @type {string} */ ref) => ({ ...offer(null), ref });
  const saved = answered("2027-01-09T12:00:00Z", named("read"), named("unread"), named("closed"));
  const partial = { ...answered(NOW.toISOString(), named("read")), unread: ["unread"] };
  const [result] = mergeOffers([partial], [saved], NOW);
  assert.deepEqual(
    result.listings?.map(({ ref }) => ref),
    ["read", "unread"],
    "one that the employer no longer lists does not come back",
  );
  assert.equal(result.checked, saved.checked);
  assert.equal(result.unread, undefined);
});
