import assert from "node:assert/strict";
import { test } from "node:test";
import { EMPLOYERS } from "../public/jobs/employers.js";
import {
  areasOf,
  employerScore,
  filterJobs,
  fitOf,
  levelOf,
  matchesCity,
  sortJobs,
} from "../public/jobs/match.js";
import { JOB_SOURCES } from "../server/sources.js";

/** @typedef {import('../public/jobs/match.js').Job} Job */

/** @param {Partial<Job>} values @returns {Job} */
const job = (values) => ({
  ref: "/job/a/b",
  title: "Técnico de calidad",
  location: "Madrid",
  posted: "2026-12-20",
  url: "https://example.com",
  employer: "bayer",
  level: "open",
  areas: ["quality"],
  fit: 50,
  ...values,
});
/** @type {import('../public/jobs/match.js').Filters} */
const ALL = {
  city: "",
  remote: true,
  levels: new Set(/** @type {const} */ (["entry", "open", "senior"])),
  areas: new Set(),
  kinds: new Set(/** @type {const} */ (["lab", "services"])),
  days: 0,
  include: "",
  exclude: "",
};

test("every source has employer data and the other way round", () => {
  assert.deepEqual(Object.keys(JOB_SOURCES).sort(), Object.keys(EMPLOYERS).sort());
});

test("levels are read from the title", () => {
  assert.equal(levelOf("Digital Procurement Intern"), "entry");
  assert.equal(levelOf("Beca Departamento Médico"), "entry");
  assert.equal(levelOf("Sr. Manager, Value and Access"), "senior");
  assert.equal(levelOf("Clinical Research Associate II"), "senior");
  assert.equal(levelOf("Técnico MSAT (Temporal)"), "open");
  assert.equal(levelOf("International Analyst"), "open");
});

test("areas are read from the title", () => {
  assert.deepEqual(areasOf("Analista Control de Calidad"), ["quality", "research"]);
  assert.deepEqual(areasOf("Drug Safety Associate"), ["safety"]);
});

test("a suitable first job fits better than a senior one", () => {
  assert.equal(fitOf("Quality Assurance Intern", { quality: 1 }), 100);
  assert.ok(fitOf("Quality Director", { quality: 1 }) < 70);
  assert.equal(fitOf("Director", {}), 0);
});

test("recognised employers come first and scores stay within bounds", () => {
  const scores = Object.keys(EMPLOYERS).map(employerScore);
  assert.ok(scores.every((score) => score >= 0 && score <= 100));
  assert.ok(employerScore("bayer") > employerScore("gsk"));
  assert.ok(employerScore("sanofi") > employerScore("gilead"), "the general list counts too");
  assert.ok(employerScore("isdin") > employerScore("ipsen"), "missing figures are not a penalty");
});

test("cities include their metropolitan area, but not others", () => {
  assert.ok(matchesCity("Sant Cugat del Vallès, Spain", "Barcelona", false));
  assert.ok(matchesCity("Alcobendas", "madrid", false));
  assert.ok(!matchesCity("Alcobendas", "Barcelona", true));
  assert.ok(matchesCity("Spain", "Granada", true));
  assert.ok(!matchesCity("Spain", "Granada", false));
  assert.ok(matchesCity("Sevilla", "Seville", false));
  assert.ok(matchesCity("Seville, Spain", "Sevilla", false));
  assert.ok(matchesCity("A Coruña", "La Coruña", false));
  assert.ok(matchesCity("León, Castilla y León, ES", "Leon", false));
});

test("filters combine", () => {
  const jobs = [
    job({}),
    job({ title: "Senior QA", level: "senior" }),
    job({ location: "Barcelona" }),
    job({ posted: "2026-10-01" }),
    job({ employer: "icon" }),
  ];
  const now = new Date("2026-12-26");
  const count = (/** @type {object} */ changes) =>
    filterJobs(jobs, { ...ALL, ...changes }, now).length;
  assert.equal(count({}), 5);
  assert.equal(count({ levels: new Set(["open"]) }), 4);
  assert.equal(count({ city: "Madrid" }), 4);
  assert.equal(count({ days: 30 }), 4);
  assert.equal(count({ kinds: new Set(["lab"]) }), 4);
  assert.equal(count({ areas: new Set(["clinica"]) }), 0);
  assert.equal(count({ include: "tecnico, qa" }), 5);
  assert.equal(count({ exclude: "QA" }), 4);
});

test("orders are applied, with fit deciding ties", () => {
  const jobs = [
    job({ employer: "ipsen", fit: 90 }),
    job({ employer: "bayer", fit: 10 }),
    job({ employer: "bayer", fit: 80 }),
    job({ employer: "isdin", posted: "2026-12-25" }),
  ];
  const order = (/** @type {import('../public/jobs/match.js').Order} */ by) =>
    sortJobs(jobs, by).map(({ employer, fit }) => `${employer} ${fit}`);
  assert.deepEqual(order("employer"), ["bayer 80", "bayer 10", "isdin 50", "ipsen 90"]);
  assert.equal(order("fit")[0], "ipsen 90");
  assert.equal(order("date")[0], "isdin 50");
  assert.equal(order("revenue").at(-1), "isdin 50");
});
