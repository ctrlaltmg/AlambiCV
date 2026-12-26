/**
 * Vocabulary of the pharmaceutical industry. It links the different ways of writing the same
 * thing (GMP, NCF, BPF…), so a CV in Spanish can be compared with an offer in English.
 *
 * @typedef {'quality'|'regulatory'|'safety'|'clinical'|'production'|'research'|'medical'|'access'|'commercial'|'data'} Area
 * @typedef {{ id: string, es: string, en: string, area: Area | null, pattern: RegExp }} Term
 */

/** @type {Record<Area, { es: string, en: string, title: RegExp }>} */
export const AREAS = {
  quality: {
    es: "Calidad",
    en: "Quality",
    title: /calidad|quality|\bq[ac]\b|microbiolog|valida|qualification|cualificaci/,
  },
  regulatory: {
    es: "Asuntos regulatorios",
    en: "Regulatory affairs",
    title: /regulat|registros|artwork|labell?ing|submission/,
  },
  safety: {
    es: "Farmacovigilancia",
    en: "Pharmacovigilance",
    title: /vigilan|safety|\bpv\b|drug safety/,
  },
  clinical: {
    es: "Ensayos clínicos",
    en: "Clinical trials",
    title:
      /clinic|\bcr[ac]\b|\bcta\b|ensayo|study|site (?:activation|start|specialist)|start.?up|trial/,
  },
  production: {
    es: "Producción y técnica",
    en: "Production and engineering",
    title: /producci|manufactur|fabricaci|process|msat|packaging|acondicion|supply|planta|galen/,
  },
  research: {
    es: "I+D y laboratorio",
    en: "R&D and laboratory",
    title: /research|investiga|scientist|laborator|analis|analyst|formulat|desarrollo|development/,
  },
  medical: {
    es: "Médico y MSL",
    en: "Medical and MSL",
    title:
      /\bmsl\b|medical (?:science|advisor|affairs|information|education|manager)|medico|cientific/,
  },
  access: {
    es: "Acceso al mercado",
    en: "Market access",
    title: /access|acceso|pricing|heor|outcomes|real world|\brwe\b|farmacoeconom/,
  },
  commercial: {
    es: "Marketing y ventas",
    en: "Marketing and sales",
    title:
      /market(?!.?access)|brand|sales|ventas|delegad|visitador|comercial|account|product manager/,
  },
  data: {
    es: "Datos y tecnología",
    en: "Data and technology",
    title: /\bdata|datos|biostat|bioestad|statistic|programmer|digital|software|\bai\b|\bit\b/,
  },
};

/**
 * Patterns run on text without accents and in lower case.
 * @param {string} id
 * @param {string} es
 * @param {string} en
 * @param {Area | null} area
 * @param {RegExp} pattern
 * @returns {Term}
 */
const term = (id, es, en, area, pattern) => ({ id, es, en, area, pattern });

/** @type {readonly Term[]} */
export const TERMS = [
  term(
    "gmp",
    "GMP (NCF)",
    "GMP",
    "quality",
    /\bc?gmp\b|\bncf\b|\bbpf\b|good manufacturing practi|(?:normas de correcta|buenas practicas de) fabricacion/,
  ),
  term(
    "gdp",
    "GDP (buenas prácticas de distribución)",
    "GDP",
    "quality",
    /\bgdp\b|good distribution practi|buenas practicas de distribucion/,
  ),
  term(
    "glp",
    "GLP (BPL)",
    "GLP",
    "research",
    /\bglp\b|\bbpl\b|good laboratory practi|buenas practicas de laboratorio/,
  ),
  term(
    "gcp",
    "GCP (ICH-GCP)",
    "ICH-GCP",
    "clinical",
    /\b(?:ich.?)?gcp\b|\bbpc\b|good clinical practi|buenas? practicas? clinicas?/,
  ),
  term("gvp", "GVP", "GVP", "safety", /\bgvp\b|good (?:pharmaco)?vigilance practi/),
  term("ich", "Guías ICH", "ICH guidelines", "regulatory", /\bich\b(?!.?gcp)/),
  term("iso", "Normas ISO", "ISO standards", "quality", /\biso\b/),
  term(
    "qa",
    "Garantía de calidad (QA)",
    "Quality assurance (QA)",
    "quality",
    /garantia de calidad|aseguramiento de (?:la )?calidad|quality assurance|\bqa\b/,
  ),
  term(
    "qc",
    "Control de calidad (QC)",
    "Quality control (QC)",
    "quality",
    /control de calidad|quality control|\bqc\b/,
  ),
  term(
    "capa",
    "Desviaciones y CAPA",
    "Deviations and CAPA",
    "quality",
    /\bcapas?\b|desviacion|deviation|acciones correctivas|corrective action/,
  ),
  term(
    "change",
    "Control de cambios",
    "Change control",
    "quality",
    /control de cambios|change control/,
  ),
  term(
    "audit",
    "Auditorías e inspecciones",
    "Audits and inspections",
    "quality",
    /auditor|\baudits?\b|inspeccion|inspection/,
  ),
  term(
    "sop",
    "Procedimientos (PNT/SOP)",
    "SOPs",
    "quality",
    /\bpnts?\b|\bsops?\b|procedimientos? normalizados?|standard operating procedure/,
  ),
  term(
    "validation",
    "Validación y cualificación",
    "Validation and qualification",
    "quality",
    /validacion(?! (?:farmaceutica|del? (?:las? |los )?(?:tratamiento|prescripcion|receta|orden)))|(?<!treatment |prescription |therapeutic )\bvalidation|cualificacion|\biq.?oq.?pq\b/,
  ),
  term(
    "batch",
    "Revisión de lotes",
    "Batch record review",
    "quality",
    /batch (?:record|release|review)|liberacion de lotes|guias? de fabricacion|revision de lotes/,
  ),
  term(
    "risk",
    "Gestión de riesgos",
    "Risk management",
    "quality",
    /gestion de(?:l)? riesgos?|risk (?:management|assessment)|analisis de riesgos|\bfmea\b|\bamfe\b/,
  ),
  term(
    "hplc",
    "HPLC y cromatografía",
    "HPLC and chromatography",
    "research",
    /\bu?hplc\b|\buplc\b|cromatogra|chromatogra/,
  ),
  term(
    "spectro",
    "Espectroscopía (UV, IR, MS)",
    "Spectroscopy (UV, IR, MS)",
    "research",
    /espectro(?:sco|foto|metria)|spectro(?:sco|photo|met)|\blc.?ms\b|\bftir\b/,
  ),
  term("micro", "Microbiología", "Microbiology", "research", /microbiolog/),
  term("cell", "Cultivos celulares", "Cell culture", "research", /cultivos? celular|cell culture/),
  term(
    "molbio",
    "Biología molecular (PCR)",
    "Molecular biology (PCR)",
    "research",
    /biologia molecular|molecular biology|\b[qr]?.?pcr\b|western blot|\belisa\b/,
  ),
  term(
    "formulation",
    "Formulación y galénica",
    "Formulation development",
    "research",
    /formulacion|formulation|galenic|preformula/,
  ),
  term(
    "stability",
    "Estudios de estabilidad",
    "Stability studies",
    "research",
    /estabilidad(?! laboral)|stability (?:stud|test)/,
  ),
  term(
    "pharmacopoeia",
    "Farmacopea",
    "Pharmacopoeia",
    "quality",
    /farmacopea|pharmacopo?eia|\busp\b/,
  ),
  term(
    "biologics",
    "Medicamentos biológicos",
    "Biologics",
    "research",
    /biologicos|biologics?\b|biosimilar|anticuerpos? monoclonal|monoclonal antibod/,
  ),
  term(
    "regaffairs",
    "Asuntos regulatorios",
    "Regulatory affairs",
    "regulatory",
    /asuntos regulatorios|regulatory (?:affairs|submission|strategy)|registros? (?:de medicamentos|farmaceutic)/,
  ),
  term(
    "ctd",
    "Dosier CTD/eCTD",
    "CTD/eCTD dossiers",
    "regulatory",
    /\be?ctd\b|\bmodul[eo] 3\b|dosier de registro|registration dossier/,
  ),
  term(
    "agencies",
    "AEMPS y EMA",
    "EMA and AEMPS",
    "regulatory",
    /\baemps\b|\bema\b|european medicines agency|agencia espanola de medicamentos|\bfda\b/,
  ),
  term(
    "variations",
    "Variaciones y renovaciones",
    "Variations and renewals",
    "regulatory",
    /variaciones|\bvariations\b|renovaciones|\brenewals\b/,
  ),
  term(
    "labelling",
    "Ficha técnica y prospecto",
    "Labelling (SmPC, leaflets)",
    "regulatory",
    /ficha tecnica|prospecto|\bsmpc\b|labell?ing|package leaflet/,
  ),
  term(
    "promo",
    "Revisión de material promocional",
    "Promotional material review",
    "regulatory",
    /material(?:es)? promocional|promotional material|codigo (?:de )?(?:buenas practicas de )?farmaindustria/,
  ),
  term(
    "devices",
    "Productos sanitarios",
    "Medical devices",
    "regulatory",
    /productos? sanitarios?|dispositivos? medicos?|medical devices?|\bmdr\b/,
  ),
  term(
    "pv",
    "Farmacovigilancia",
    "Pharmacovigilance",
    "safety",
    /farmacovigilancia|pharmacovigilance|drug safety/,
  ),
  term(
    "icsr",
    "Casos de seguridad (ICSR)",
    "Safety case processing (ICSR)",
    "safety",
    /\bicsrs?\b|case processing|adverse (?:event|reaction)|reacciones adversas|acontecimientos? adversos?/,
  ),
  term(
    "signal",
    "Señales y PSUR/PBRER",
    "Signal detection, PSUR/PBRER",
    "safety",
    /\bpsurs?\b|\bpbrer\b|signal (?:detection|management)|deteccion de senales/,
  ),
  term("meddra", "MedDRA", "MedDRA", "safety", /meddra/),
  term(
    "safetydb",
    "Argus / EudraVigilance",
    "Argus / EudraVigilance",
    "safety",
    /\bargus\b|eudravigilance/,
  ),
  term(
    "trials",
    "Ensayos clínicos",
    "Clinical trials",
    "clinical",
    /ensayos? clinicos?|clinical (?:trial|stud|research)|estudios? clinicos?/,
  ),
  term(
    "monitoring",
    "Monitorización de ensayos",
    "Clinical monitoring",
    "clinical",
    /monitorizacion|(?:site|clinical|study|remote) monitoring|\bcra\b/,
  ),
  term(
    "startup",
    "Puesta en marcha de centros",
    "Site start-up",
    "clinical",
    /site start.?up|start.?up (?:activities|specialist|process)|site activation|puesta en marcha de(?: los)? centros|ethics committee|\bceim\b/,
  ),
  term(
    "tmf",
    "TMF / eTMF",
    "TMF / eTMF",
    "clinical",
    /\be?tmf\b|trial master file|archivo maestro/,
  ),
  term(
    "edc",
    "CRD y EDC",
    "eCRF and EDC",
    "clinical",
    /\bedc\b|\be?crfs?\b|\bcrd\b|electronic data capture|\bmedidata\b/,
  ),
  term(
    "medwriting",
    "Redacción científica",
    "Scientific writing",
    "medical",
    /redaccion (?:cientifica|medica)|(?:medical|scientific) writing/,
  ),
  term(
    "literature",
    "Búsqueda bibliográfica",
    "Literature review",
    "medical",
    /bibliografic|revision de (?:la )?literatura|literature (?:review|search)|pubmed/,
  ),
  term(
    "medinfo",
    "Información médica",
    "Medical information",
    "medical",
    /informacion medica|medical information/,
  ),
  term(
    "access",
    "Acceso al mercado",
    "Market access",
    "access",
    /acceso a(?:l mercado| los mercados)|market access|reembolso|reimbursement/,
  ),
  term(
    "heor",
    "Farmacoeconomía (HEOR)",
    "Health economics (HEOR)",
    "access",
    /farmacoeconom|health economics|\bheor\b|pharmacoeconom|coste.?efectividad|cost.?effectiveness/,
  ),
  term(
    "rwe",
    "Evidencia en vida real (RWE)",
    "Real-world evidence (RWE)",
    "access",
    /real.?world|vida real|\brwe\b/,
  ),
  term("marketing", "Marketing", "Marketing", "commercial", /\bmarketing\b/),
  term(
    "sales",
    "Visita médica y ventas",
    "Sales",
    "commercial",
    /visita medica|\bventas\b|\bsales\b|farmacias comunitarias/,
  ),
  term(
    "stats",
    "Estadística",
    "Statistics",
    "data",
    /estadistic|\bstatistic|biostatistic|\bspss\b/,
  ),
  term(
    "prog",
    "R, Python o SAS",
    "R, Python or SAS",
    "data",
    /\bpython\b|\bsas\b|\brstudio\b|\br studio\b|\blenguaje r\b|\br(?=,? (?:and|or|y|o) (?:python|sas)\b)/,
  ),
  term("bi", "Power BI / Tableau", "Power BI / Tableau", "data", /power ?bi|tableau/),
  term("excel", "Excel", "Excel", null, /\bexcel\b|microsoft office|\bms office\b|paquete office/),
  term("sap", "SAP", "SAP", null, /\bsap\b/),
  term("veeva", "Veeva Vault", "Veeva Vault", null, /\bveeva\b/),
  term("trackwise", "TrackWise", "TrackWise", "quality", /trackwise/),
  term("lims", "LIMS", "LIMS", "research", /\blims\b/),
  term("lean", "Lean / Six Sigma", "Lean / Six Sigma", "production", /\blean\b|six sigma/),
  term(
    "aseptic",
    "Producción aséptica",
    "Aseptic manufacturing",
    "production",
    /aseptic|sala(?:s)? blanca|clean ?room|esteriles/,
  ),
  term(
    "scaleup",
    "Escalado y transferencia",
    "Scale-up and tech transfer",
    "production",
    /escalado|scale.?up|transferencia (?:de tecnologia|tecnologica)|tech(?:nology|nical)? transfer/,
  ),
  term(
    "projects",
    "Gestión de proyectos",
    "Project management",
    null,
    /gestion de proyectos|project management/,
  ),
];

/** @param {string} text */
export const normalize = (text) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ");

/**
 * Terms that a text mentions.
 * @param {string} text
 */
export const findTerms = (text) => {
  const plain = normalize(text);
  return TERMS.filter((entry) => entry.pattern.test(plain));
};

/**
 * Spanish or English, decided by the most frequent small words.
 * @param {string} text
 * @returns {'es' | 'en'}
 */
export const detectLanguage = (text) => {
  const plain = normalize(text);
  const count = (/** @type {RegExp} */ pattern) => plain.match(pattern)?.length ?? 0;
  const spanish = count(/\b(?:de|la|el|en|los|las|para|con|una|del|por|que)\b/g);
  const english = count(/\b(?:the|and|of|to|in|for|with|our|you|is|are|on)\b/g);
  return english > spanish ? "en" : "es";
};
