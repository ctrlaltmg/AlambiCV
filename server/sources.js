/**
 * Where each employer publishes its openings. Only sites whose robots.txt allows automated
 * reading are listed. Hosts are fixed here: nothing a browser sends can change them.
 *
 * @typedef {{ type: 'workday', host: string, tenant: string, site: string, countryFacet?: string }} WorkdaySource
 * @typedef {{ type: 'smartrecruiters', company: string }} SmartRecruitersSource
 * @typedef {{ type: 'successfactors', host: string }} SuccessFactorsSource
 * @typedef {{ type: 'phenom', host: string }} PhenomSource
 * @typedef {WorkdaySource | SmartRecruitersSource | SuccessFactorsSource | PhenomSource} Source
 */

/**
 * @param {string} tenant
 * @param {string} shard
 * @param {string} site
 * @param {string} [countryFacet] Name of the site's country filter. Without it the site is
 *   searched by text and every result is checked for a Spanish location.
 * @returns {WorkdaySource}
 */
const workday = (tenant, shard, site, countryFacet) => ({
  type: "workday",
  host: `${tenant}.${shard}.myworkdayjobs.com`,
  tenant,
  site,
  ...(countryFacet && { countryFacet }),
});

/** @type {Readonly<Record<string, Source>>} */
export const JOB_SOURCES = Object.freeze({
  abbvie: { type: "smartrecruiters", company: "AbbVie" },
  abbott: workday("abbott", "wd5", "abbottcareers", "Location_Country"),
  alcon: workday("alcon", "wd5", "careers_alcon"),
  almirall: workday("almirall", "wd3", "External"),
  amgen: workday("amgen", "wd1", "Careers"),
  astrazeneca: workday("astrazeneca", "wd3", "Careers"),
  baxter: workday("baxter", "wd1", "baxter", "Country"),
  bayer: workday("bayer", "wd103", "Bayer_External_Career_Site", "country"),
  beone: workday("beigene", "wd5", "BeiGene"),
  biogen: workday("biibhr", "wd3", "external", "locationCountry"),
  bms: workday("bristolmyerssquibb", "wd5", "BMS"),
  boehringer: { type: "successfactors", host: "jobs.boehringer-ingelheim.com" },
  csl: workday("csl", "wd1", "CSL_External", "locationCountry"),
  eurofins: { type: "smartrecruiters", company: "Eurofins" },
  ferring: workday("ferring", "wd3", "Ferring", "Location_Country"),
  fortrea: workday("fortrea", "wd1", "Fortrea", "locationCountry"),
  galderma: workday("galderma", "wd3", "External", "alocationCountry"),
  gilead: workday("gilead", "wd1", "gileadcareers"),
  gsk: workday("gsk", "wd5", "GSKCareers", "Location_Country"),
  icon: workday("icon", "wd3", "broadbean_external", "locationCountry"),
  ipsen: workday("ipsen", "wd103", "Ipsen_Careers", "locationCountry"),
  iqvia: workday("iqvia", "wd1", "IQVIA", "Location_Country"),
  isdin: { type: "successfactors", host: "jobs.isdin.com" },
  jnj: workday("jj", "wd5", "JJ"),
  lonza: workday("lonza", "wd3", "Lonza_Careers", "locationCountry"),
  merck: { type: "phenom", host: "careers.merckgroup.com" },
  msd: workday("msd", "wd5", "SearchJobs"),
  novartis: workday("novartis", "wd3", "Novartis_Careers", "locationCountry"),
  novonordisk: { type: "successfactors", host: "careers.novonordisk.com" },
  parexel: workday("parexel", "wd1", "Parexel_External_Careers"),
  pfizer: workday("pfizer", "wd1", "PfizerCareers", "Location_Country"),
  regeneron: workday("regeneron", "wd1", "Careers"),
  roche: workday("roche", "wd3", "roche-ext"),
  sanofi: workday("sanofi", "wd3", "SanofiCareers", "locationCountry"),
  syneos: workday("syneoshealth", "wd12", "Syneos_Health_External_Site"),
  ucb: { type: "phenom", host: "careers.ucb.com" },
  viatris: workday("viatris", "wd5", "External", "Country"),
});
