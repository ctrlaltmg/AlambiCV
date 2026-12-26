/** An invented person, with the usual mistakes. */
export const SAMPLE_CV = `Currículum Vitae
Lucía Ejemplo Prueba
Granada | 600 000 000 | lucia@example.com
DNI: 00000000T
Sobre mí
Graduada en Farmacia, sin FIR, con interés en calidad.
Mi formación
Estudios
Máster en Industria Farmacéutica, Universidad de Granada, 2026
Grado en Farmacia, Universidad de Granada, 2020 - 2025
Prácticas
Control de calidad en laboratorio universitario, 2025
- Responsable de análisis por HPLC
- Revisión de PNT según NCF
Conocimientos
Excel, HPLC, NCF, inglés técnico
Idiomas
Inglés nivel medio`;

/** Another invented person, writing in English. */
export const ENGLISH_CV = `Resume
Ana Example Sample
Seville | +34 600 000 000 | ana@example.com
Date of birth: 01/01/2000
About me
Pharmacy graduate without FIR, interested in drug safety.
Education
Master's in Pharmaceutical Industry, University of Seville, 2026
Degree in Pharmacy, University of Seville, 2020 - 2025
Internships
Pharmacovigilance trainee, invented company, Feb 2025 - Jul 2025
- Responsible for the review of adverse events in MedDRA
- Drafted SOPs and prepared the literature review
Computer skills
Excel, MedDRA, SOPs, Argus
Languages
Spanish native, English intermediate
Interests
Hiking`;

/**
 * The smallest PDF with text at the given positions.
 * @param {{ x: number, y: number, text: string, size?: number, color?: string }[]} pieces
 * @returns {ArrayBuffer}
 */
export const makePdf = (pieces) => {
  const stream = pieces
    .map(
      ({ x, y, text, size = 10, color = "0 0 0" }) =>
        `${color} rg BT /F1 ${size} Tf ${x} ${y} Td (${text}) Tj ET`,
    )
    .join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const start = pdf.length;
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`;
  return new Uint8Array(Buffer.from(pdf, "latin1")).buffer;
};
