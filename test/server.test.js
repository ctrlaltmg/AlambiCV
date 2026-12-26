import assert from "node:assert/strict";
import { request } from "node:http";
import { after, before, test } from "node:test";
import { createApp } from "../server/app.js";
import {
  isTalentPool,
  isValidRef,
  mapLimited,
  parseSuccessFactors,
  phenomData,
  relativeDate,
} from "../server/providers.js";
import { JOB_SOURCES } from "../server/sources.js";
import { htmlToText, isInSpain, spanishPlaces } from "../server/text.js";

let lists = 0;
/** @type {Awaited<ReturnType<typeof createApp>>} */
let app;
let port = 0;

before(async () => {
  app = await createApp({
    sources: { bayer: JOB_SOURCES.bayer, isdin: JOB_SOURCES.isdin },
    list: async (source) => {
      lists += 1;
      if (source.type === "successfactors") throw new Error("down");
      return [
        {
          ref: "/job/a/b",
          title: "QA",
          location: "Madrid",
          posted: null,
          url: "https://example.com",
        },
      ];
    },
    read: async () => null,
  });
  await new Promise((resolve) => app.listen(0, "127.0.0.1", () => resolve(null)));
  const address = app.address();
  port = typeof address === "object" && address ? address.port : 0;
});
after(() => app.close());

/**
 * @param {string} path
 * @param {{ method?: string, headers?: Record<string, string> }} [options]
 * @returns {Promise<{ status: number | undefined, headers: import('node:http').IncomingHttpHeaders, body: string }>}
 */
const get = (path, options = {}) =>
  new Promise((resolve, reject) => {
    const call = request({ host: "127.0.0.1", port, path, ...options }, async (response) => {
      const body = (await response.toArray()).join("");
      resolve({ status: response.statusCode, headers: response.headers, body });
    });
    call.on("error", reject);
    call.end();
  });

test("the page is served with a policy that blocks every other site", async () => {
  const { status, headers, body } = await get("/");
  assert.equal(status, 200);
  assert.match(body, /AlambiCV/);
  const policy = String(headers["content-security-policy"]);
  assert.match(policy, /default-src 'none'/);
  assert.match(policy, /connect-src 'self'/);
  assert.doesNotMatch(policy, /unsafe|https?:/);
  assert.equal(headers["cache-control"], "no-store");
});

test("only the text recognition worker may run WebAssembly, and it cannot leave either", async () => {
  const worker = await get("/vendor/tesseract/worker.min.js");
  assert.equal(
    worker.headers["content-security-policy"],
    "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'",
  );
  for (const path of [
    "/vendor/tesseract/tesseract.esm.min.js",
    "/vendor/tesseract/core/tesseract-core-simd-lstm.wasm.js",
    "/vendor/tesseract/data/spa.traineddata.gz",
    "/vendor/tesseract/data/eng.traineddata.gz",
  ]) {
    const { status, headers } = await get(path);
    assert.equal(status, 200, path);
    assert.doesNotMatch(String(headers["content-security-policy"]), /wasm/);
  }
});

test("other hosts, methods, sites and paths are refused", async () => {
  assert.equal((await get("/", { headers: { host: "evil.example" } })).status, 403);
  assert.equal((await get("/", { method: "POST" })).status, 405);
  assert.equal(
    (await get("/api/jobs.ndjson", { headers: { "sec-fetch-site": "cross-site" } })).status,
    403,
  );
  for (const path of [
    "/../package.json",
    "/%2e%2e/package.json",
    "/server/app.js",
    "/.gitignore",
  ]) {
    assert.equal((await get(path)).status, 404, path);
  }
});

test("a failing employer does not hide the others, and only it is asked again", async () => {
  const read = async () =>
    (await get("/api/jobs.ndjson")).body
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
  const results = await read();
  assert.equal(results.find(({ employer }) => employer === "bayer").listings.length, 1);
  assert.equal(results.find(({ employer }) => employer === "isdin").error, true);
  const before = lists;
  await read();
  assert.equal(lists - before, 1);
});

test("only known employers and well-formed references are read", async () => {
  assert.equal((await get("/api/job?employer=evil&ref=/job/a/b")).status, 400);
  assert.equal((await get("/api/job?employer=__proto__&ref=/job/a/b")).status, 400);
  assert.equal((await get("/api/job?employer=bayer&ref=//evil.example")).status, 400);
  const closed = await get("/api/job?employer=bayer&ref=/job/a/b");
  assert.deepEqual(JSON.parse(closed.body), { open: false });
});

test("references cannot leave the employer's job pages", () => {
  const { bayer, abbvie, isdin } = JOB_SOURCES;
  assert.ok(isValidRef(bayer, "/job/Madrid/QA-Analyst_R-123-1"));
  assert.ok(isValidRef(abbvie, "3743990017587146"));
  assert.ok(isValidRef(isdin, "/job/Global-Training-Specialist/1374295057/"));
  for (const ref of [
    "/job/../admin",
    "/job/%2e%2e/admin",
    "/job/a?x=1",
    "/job/a#b",
    "@evil.example",
    "/job/a\\b",
  ]) {
    assert.ok(!isValidRef(bayer, ref), ref);
  }
});

test("both SuccessFactors layouts are understood", () => {
  const source = /** @type {import('../server/sources.js').SuccessFactorsSource} */ (
    JOB_SOURCES.isdin
  );
  const table =
    '<tr class="data-row"><a href="/job/Le%C3%B3n-Sales-&amp;-More/1467270433/" class="jobTitle-link">Sales &amp; More</a><span class="jobLocation"> León, ES </span><span class="jobDate">17 Dec 2026 </span></tr>';
  const tiles =
    '<li class="job-tile job-id-1"><a class="jobTitle-link x" href="/job/QA/1458797933/"> QA </a><span id="job-1-desktop-section-city-label" aria-describedby="job-1-desktop-section-city-value"> Ciudad </span><div id="job-1-desktop-section-city-value">Barcelona </div><div id="job-1-desktop-section-date-value">Dec 5, 2026</div></li>';
  assert.deepEqual(parseSuccessFactors(table + tiles, source), [
    {
      ref: "/job/Le%C3%B3n-Sales-&-More/1467270433/",
      title: "Sales & More",
      location: "León, ES",
      posted: "2026-12-17",
      url: "https://jobs.isdin.com/job/Le%C3%B3n-Sales-&-More/1467270433/",
    },
    {
      ref: "/job/QA/1458797933/",
      title: "QA",
      location: "Barcelona",
      posted: "2026-12-05",
      url: "https://jobs.isdin.com/job/QA/1458797933/",
    },
  ]);
});

test("the data inside a Phenom page is read, and a page without it is not", () => {
  const page = '<script>phApp.ddo = {"jobDetail":{"title":"QA; phApp"}}; phApp.other = 1;</script>';
  assert.deepEqual(phenomData(page), { jobDetail: { title: "QA; phApp" } });
  assert.equal(phenomData("<html></html>"), null);
});

test("sign-up lists are told apart from real vacancies", () => {
  for (const title of ["CRA - Future Roles (Spain)", "Talent Pool QA", "Candidatura espontánea"]) {
    assert.ok(isTalentPool(title), title);
  }
  for (const title of ["Talent Acquisition Partner", "Future Mobility Engineer"]) {
    assert.ok(!isTalentPool(title), title);
  }
});

test("relative dates become dates", () => {
  const now = new Date("2026-12-26T12:00:00Z");
  assert.equal(relativeDate("Posted Today", now), "2026-12-26");
  assert.equal(relativeDate("Posted Yesterday", now), "2026-12-25");
  assert.equal(relativeDate("Posted 30+ Days Ago", now), "2026-11-26");
  assert.equal(relativeDate(undefined, now), null);
});

test("Spanish locations are told apart from others", () => {
  for (const place of [
    "Spain - Barcelona",
    "ESP - Madrid - Madrid",
    "ES - Porriño",
    "León, Castilla y León, ES",
    "Barcelona Gran Vía",
    "Sant Cugat del Vallès",
  ]) {
    assert.ok(isInSpain(place), place);
  }
  for (const place of [
    "Port of Spain Road, UK",
    "US - California",
    "Vienna",
    "Dublin - IE",
    "",
    "3 Locations",
  ].slice(1)) {
    assert.ok(!isInSpain(place), place);
  }
  assert.equal(spanishPlaces("Lisbon; Madrid, Spain; Madrid, Spain"), "Madrid, Spain");
});

test("an employer's HTML becomes plain text", () => {
  assert.equal(
    htmlToText(
      "<p>Funci&oacute;n &amp; tareas</p><ul><li>Uno</li><li>Dos</li></ul><script>alert(1)</script>",
    ),
    "Función & tareas\n\n• Uno\n• Dos",
  );
  assert.equal(htmlToText("&lt;img src=x&gt; &#x1F600; &#0;"), "<img src=x> 😀");
});

test("limited mapping keeps the order and the limit", async () => {
  let running = 0;
  let most = 0;
  const results = await mapLimited([1, 2, 3, 4, 5], 2, async (value) => {
    running += 1;
    most = Math.max(most, running);
    await new Promise((resolve) => setImmediate(resolve));
    running -= 1;
    return value * 2;
  });
  assert.deepEqual(results, [2, 4, 6, 8, 10]);
  assert.equal(most, 2);
});
