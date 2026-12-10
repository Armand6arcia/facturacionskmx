// src/lib/parsers/csf-parser.ts
// Extractor inteligente de Constancia de Situación Fiscal (SAT México) para CFDI 4.0

// Polyfills esenciales para entornos Node.js / Linux / Serverless donde pdfjs-dist evalúa DOMMatrix al importar
function ensurePdfPolyfills() {
  const g = globalThis as any;
  if (typeof g.DOMMatrix === "undefined") {
    g.DOMMatrix = class DOMMatrix {
      a = 1; b = 0; c = 0; d = 1; e = 0; f = 0;
      m11 = 1; m12 = 0; m13 = 0; m14 = 0;
      m21 = 0; m22 = 1; m23 = 0; m24 = 0;
      m31 = 0; m32 = 0; m33 = 1; m34 = 0;
      m41 = 0; m42 = 0; m43 = 0; m44 = 1;
      is2D = true;
      isIdentity = true;
      constructor(init?: number[] | Float32Array | Float64Array) {
        if (Array.isArray(init) || ArrayBuffer.isView(init)) {
          const arr = Array.from(init as any) as number[];
          if (arr.length >= 6) {
            [this.a, this.b, this.c, this.d, this.e, this.f] = arr;
            this.m11 = this.a; this.m12 = this.b;
            this.m21 = this.c; this.m22 = this.d;
            this.m41 = this.e; this.m42 = this.f;
          }
        }
      }
      translate() { return this; }
      translateSelf() { return this; }
      scale() { return this; }
      scaleSelf() { return this; }
      multiply() { return this; }
      multiplySelf() { return this; }
      preMultiplySelf() { return this; }
      invertSelf() { return this; }
      inverse() { return this; }
      transformPoint(p: any) { return p || { x: 0, y: 0, z: 0, w: 1 }; }
    };
  }

  if (typeof g.Path2D === "undefined") {
    g.Path2D = class Path2D {
      addPath() {}
      closePath() {}
      moveTo() {}
      lineTo() {}
      bezierCurveTo() {}
      quadraticCurveTo() {}
      arc() {}
      arcTo() {}
      ellipse() {}
      rect() {}
    };
  }

  if (typeof g.ImageData === "undefined") {
    g.ImageData = class ImageData {
      data: Uint8ClampedArray;
      width: number;
      height: number;
      constructor(width = 1, height = 1) {
        this.width = width;
        this.height = height;
        this.data = new Uint8ClampedArray(width * height * 4);
      }
    };
  }
}

ensurePdfPolyfills();

export interface CsfParsedData {
  rfc: string;
  razonSocial: string;
  codigoPostal: string;
  regimenFiscal: string;
  regimenFiscalDesc?: string;
  regimenesVigentes?: { code: string; desc: string }[];
  regimenDetectado: boolean;
  usoCfdiSugerido: string;
  tipoPersona: "MORAL" | "FISICA";
  curp?: string;
  rawText?: string;
}

// Catálogo de regímenes SAT principales (ordenados de más específico a más general)
const REGIMENES_SAT: {
  code: string;
  desc: string;
  fisica: boolean;
  moral: boolean;
  priority: number;
  regex: RegExp;
}[] = [
  { code: "601", desc: "General de Ley Personas Morales", fisica: false, moral: true, priority: 10, regex: /general\s+de\s+ley\s+(?:de\s+)?personas\s+morales/i },
  { code: "603", desc: "Personas Morales con Fines no Lucrativos", fisica: false, moral: true, priority: 8, regex: /fines\s+no\s+lucrativos/i },
  { code: "620", desc: "Sociedades Cooperativas de Producción que optan por diferir sus ingresos", fisica: false, moral: true, priority: 8, regex: /sociedades\s+cooperativas/i },
  { code: "623", desc: "Opcional para Grupos de Sociedades", fisica: false, moral: true, priority: 8, regex: /grupos\s+de\s+sociedades/i },
  { code: "624", desc: "Coordinados", fisica: false, moral: true, priority: 8, regex: /\bcoordinados\b/i },
  { code: "626", desc: "Régimen Simplificado de Confianza", fisica: true, moral: true, priority: 10, regex: /simplificado\s+de\s+confianza/i },
  { code: "625", desc: "Régimen de las Actividades Empresariales con ingresos a través de Plataformas Tecnológicas", fisica: true, moral: false, priority: 10, regex: /plataformas\s+tecnol[oó]gicas/i },
  { code: "612", desc: "Personas Físicas con Actividades Empresariales y Profesionales", fisica: true, moral: false, priority: 10, regex: /actividades\s+empresariales\s+y\s+profesionales/i },
  { code: "621", desc: "Incorporación Fiscal", fisica: true, moral: false, priority: 9, regex: /incorporaci[oó]n\s+fiscal/i },
  { code: "606", desc: "Arrendamiento", fisica: true, moral: false, priority: 8, regex: /\barrendamiento\b/i },
  { code: "622", desc: "Actividades Agrícolas, Ganaderas, Silvícolas y Pesqueras", fisica: true, moral: true, priority: 8, regex: /agr[ií]colas|ganaderas|silv[ií]colas|pesqueras/i },
  { code: "610", desc: "Residentes en el Extranjero sin Establecimiento Permanente en México", fisica: true, moral: true, priority: 7, regex: /residentes\s+en\s+el\s+extranjero/i },
  { code: "607", desc: "Régimen de Enajenación o Adquisición de Bienes", fisica: true, moral: false, priority: 6, regex: /enajenaci[oó]n\s+o\s+adquisici[oó]n\s+de\s+bienes/i },
  { code: "608", desc: "Demás ingresos", fisica: true, moral: false, priority: 4, regex: /dem[aá]s\s+ingresos/i },
  { code: "605", desc: "Sueldos y Salarios e Ingresos Asimilados a Salarios", fisica: true, moral: false, priority: 3, regex: /sueldos\s+y\s+salarios/i },
  { code: "611", desc: "Ingresos por Dividendos (socios y accionistas)", fisica: true, moral: false, priority: 2, regex: /ingresos\s+por\s+dividendos/i },
  { code: "614", desc: "Ingresos por intereses", fisica: true, moral: false, priority: 2, regex: /ingresos\s+por\s+intereses/i },
  { code: "615", desc: "Régimen de los ingresos por obtención de premios", fisica: true, moral: false, priority: 2, regex: /obtenci[oó]n\s+de\s+premios/i },
  { code: "616", desc: "Sin obligaciones fiscales", fisica: true, moral: false, priority: 1, regex: /sin\s+obligaciones\s+fiscales/i },
];

/**
 * CFDI 4.0 exige que el nombre de la Persona Moral NO contenga el régimen societario.
 * (e.g. "S.A. DE C.V.", "S DE RL DE CV", "S.A.P.I. DE C.V.", etc.)
 */
export function limpiarRazonSocialCfdi40(nombre: string): string {
  if (!nombre) return "";

  let limpio = nombre.trim();

  // Expresiones de tipos de sociedad mexicana habituales al final o entre comas
  const regexSociedades = [
    /,\s*S\.?\s*A\.?\s*P\.?\s*I\.?\s*DE\s*C\.?\s*V\.?$/i,
    /\s+S\.?\s*A\.?\s*P\.?\s*I\.?\s*DE\s*C\.?\s*V\.?$/i,
    /,\s*S\.?\s*A\.?\s*P\.?\s*I\.?$/i,
    /\s+S\.?\s*A\.?\s*P\.?\s*I\.?$/i,
    /,\s*S\.?\s*DE\s*R\.?\s*L\.?\s*DE\s*C\.?\s*V\.?$/i,
    /\s+S\.?\s*DE\s*R\.?\s*L\.?\s*DE\s*C\.?\s*V\.?$/i,
    /,\s*S\.?\s*A\.?\s*DE\s*C\.?\s*V\.?$/i,
    /\s+S\.?\s*A\.?\s*DE\s*C\.?\s*V\.?$/i,
    /,\s*S\.?\s*A\.?\s*S\.?$/i,
    /\s+S\.?\s*A\.?\s*S\.?$/i,
    /,\s*S\.?\s*C\.?$/i,
    /\s+S\.?\s*C\.?$/i,
    /,\s*A\.?\s*C\.?$/i,
    /\s+A\.?\s*C\.?$/i,
    /,\s*S\.?\s*A\.?$/i,
    /\s+S\.?\s*A\.?$/i,
    /,\s*S\.?\s*N\.?\s*C\.?$/i,
    /\s+S\.?\s*N\.?\s*C\.?$/i,
    /,\s*S\.?\s*C\.?\s*S\.?$/i,
    /\s+S\.?\s*C\.?\s*S\.?$/i,
    /,\s*S\.?\s*EN\s*C\.?$/i,
    /\s+S\.?\s*EN\s*C\.?$/i,
  ];

  for (const regex of regexSociedades) {
    limpio = limpio.replace(regex, "");
  }

  // Limpiar caracteres remanentes como comas o puntos al final
  limpio = limpio.replace(/[,.-]+$/, "").trim();

  // Espacios dobles
  limpio = limpio.replace(/\s+/g, " ");

  return limpio.toUpperCase();
}

/**
 * Extrae texto de un Buffer PDF de forma segura
 */
export async function extractTextFromPdf(buffer: Buffer): Promise<string> {
  try {
    ensurePdfPolyfills();
    const pdfModule = require("pdf-parse");

    // Soporta pdf-parse v2 (clase PDFParse) y v1 (función por defecto)
    if (pdfModule.PDFParse) {
      // Configurar el worker embebido en base64 (pdf-parse/worker) para evitar el error
      // "Cannot find module '.../pdf.worker.mjs'" en builds standalone de Next.js / Hostinger
      try {
        const workerModule = require("pdf-parse/worker");
        if (workerModule && typeof workerModule.getData === "function") {
          pdfModule.PDFParse.setWorker(workerModule.getData());
        }
      } catch (workerErr) {
        console.warn("[CSF Parser] No se pudo inicializar pdf-parse/worker inline:", workerErr);
      }

      const parser = new pdfModule.PDFParse({ data: buffer });
      await parser.load();
      const result = await parser.getText();
      const text = result?.text || "";
      await parser.destroy();
      return text;
    }

    if (typeof pdfModule === "function") {
      const data = await pdfModule(buffer);
      return data?.text || "";
    }

    throw new Error("Formato de librería pdf-parse no compatible");
  } catch (error: any) {
    throw new Error(`No se pudo leer el archivo PDF: ${error.message}`);
  }
}

/**
 * Parsea el texto extraído de la Constancia de Situación Fiscal
 */
export function parseCsfText(text: string): CsfParsedData {
  if (!text || text.length < 20) {
    throw new Error("El documento no contiene texto legible o es una imagen escaneada sin OCR.");
  }

  // 1. Extraer RFC
  // Formato: 3 letras (Moral) o 4 letras (Física), 6 dígitos (AAMMDD), 3 alfanuméricos (homoclave)
  let rfc = "";
  const rfcMatchExplicit = text.match(/RFC:\s*([A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3})/i);
  if (rfcMatchExplicit) {
    rfc = rfcMatchExplicit[1].toUpperCase();
  } else {
    const rfcMatches = text.match(/\b([A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3})\b/g);
    if (rfcMatches && rfcMatches.length > 0) {
      rfc = rfcMatches[0].toUpperCase();
    }
  }

  if (!rfc) {
    throw new Error("No se encontró ningún RFC válido en la Constancia.");
  }

  const tipoPersona: "MORAL" | "FISICA" = rfc.length === 12 ? "MORAL" : "FISICA";

  // 2. Extraer Razón Social o Nombre
  let razonSocial = "";

  if (tipoPersona === "MORAL") {
    // Buscar Denominación/Razón Social:
    const pmMatch = text.match(/Denominaci[oó]n\/Raz[oó]n\s*Social:\s*([^\n\r]+)/i);
    if (pmMatch && pmMatch[1]) {
      razonSocial = limpiarRazonSocialCfdi40(pmMatch[1]);
    }
  }

  // Si no se encontró como moral o es física, buscar nombres por campos
  if (!razonSocial) {
    const nombreMatch = text.match(/Nombre\s*\(s\):\s*([^\n\r]+)/i);
    const primerApMatch = text.match(/Primer\s*Apellido:\s*([^\n\r]+)/i);
    const segundoApMatch = text.match(/Segundo\s*Apellido:\s*([^\n\r]+)/i);

    const nombre = nombreMatch ? nombreMatch[1].trim() : "";
    const primerAp = primerApMatch ? primerApMatch[1].trim() : "";
    const segundoAp = segundoApMatch ? segundoApMatch[1].trim() : "";

    const partes = [nombre, primerAp, segundoAp].filter(Boolean);
    if (partes.length > 0) {
      razonSocial = partes.join(" ").toUpperCase().trim();
    }
  }

  // Fallback si la estructura es diferente: buscar bloque de identificación
  if (!razonSocial) {
    const backupMatch = text.match(/Raz[oó]n\s*Social:\s*([^\n\r]+)/i);
    if (backupMatch) {
      razonSocial = limpiarRazonSocialCfdi40(backupMatch[1]);
    }
  }

  // 3. Extraer Código Postal
  let codigoPostal = "";
  const cpMatch = text.match(/C[oó]digo\s*Postal:\s*(\d{5})/i);
  if (cpMatch && cpMatch[1]) {
    codigoPostal = cpMatch[1];
  } else {
    // Buscar CP en bloque de domicilio
    const cpBlockMatch = text.match(/\bCP:?\s*(\d{5})\b/i);
    if (cpBlockMatch) {
      codigoPostal = cpBlockMatch[1];
    }
  }

  // 4. Extraer Régimen Fiscal de la sección oficial "Regímenes:" del SAT
  const regimenesCompatibles = REGIMENES_SAT.filter((r) =>
    tipoPersona === "MORAL" ? r.moral : r.fisica
  );

  // Extraer el bloque exclusivo de Regímenes para evitar falsos positivos en Actividades Económicas
  const regimenesSectionMatch = text.match(
    /Reg[ií]menes\s*:?\s*([\s\S]*?)(?=(?:Obligaciones\s*:|Sus\s+datos\s+personales|Cadena\s+Original|Sello\s+Digital|$))/i
  );
  const regimenesBlock = regimenesSectionMatch ? regimenesSectionMatch[1] : "";

  const detectarEnSegmento = (segmento: string) =>
    regimenesCompatibles.find((r) => r.regex.test(segmento));

  const regimenesVigentesMap = new Map<string, { code: string; desc: string; priority: number }>();
  const regimenesHistoricosMap = new Map<string, { code: string; desc: string; priority: number }>();

  // Primero buscar si viene explícito con clave SAT de 3 dígitos (ej. "Régimen Fiscal: 626")
  const numericRegimenMatch = text.match(/R[eé]gimen(?:\s*Fiscal)?\s*:\s*(6\d{2})\b/i);
  if (numericRegimenMatch && numericRegimenMatch[1]) {
    const found = regimenesCompatibles.find((r) => r.code === numericRegimenMatch[1]);
    if (found) {
      regimenesVigentesMap.set(found.code, {
        code: found.code,
        desc: found.desc,
        priority: found.priority,
      });
    }
  }

  if (regimenesBlock && regimenesVigentesMap.size === 0) {
    // Limpiar encabezados de la tabla "Régimen Fecha Inicio Fecha Fin"
    const blockClean = regimenesBlock
      .replace(/R[eé]gimen\s+Fecha\s+Inicio\s+Fecha\s+Fin/gi, "\n")
      .replace(/R[eé]gimen\s*Fecha\s*Inicio\s*Fecha\s*Fin/gi, "\n");

    // Dividir por bloques terminados en una o dos fechas (dd/mm/yyyy)
    // En la CSF oficial del SAT:
    // - Vigente:  "Nombre del Régimen  01/01/2022"
    // - Histórico: "Nombre del Régimen  01/01/2018  31/12/2021"
    const rowRegex = /([\s\S]*?)(\d{2}\/\d{2}\/\d{4})(?:[ \t]*(\d{2}\/\d{2}\/\d{4}))?/g;
    let match: RegExpExecArray | null;
    let matchedRows = 0;

    while ((match = rowRegex.exec(blockClean)) !== null) {
      const textoFila = match[1].replace(/\s+/g, " ").trim();
      const fechaFin = match[3];
      const reg = detectarEnSegmento(textoFila);
      if (reg) {
        matchedRows++;
        const item = { code: reg.code, desc: reg.desc, priority: reg.priority };
        if (fechaFin) {
          regimenesHistoricosMap.set(reg.code, item);
        } else {
          regimenesVigentesMap.set(reg.code, item);
        }
      }
    }

    // Si el bloque de Regímenes no traía fechas (ej. formato simplificado), buscar directamente dentro del bloque
    if (matchedRows === 0) {
      for (const r of regimenesCompatibles) {
        if (r.regex.test(blockClean)) {
          regimenesVigentesMap.set(r.code, { code: r.code, desc: r.desc, priority: r.priority });
        }
      }
    }
  }

  // Fallback si no existía el bloque "Regímenes:" en el PDF
  if (regimenesVigentesMap.size === 0 && regimenesHistoricosMap.size === 0 && !regimenesBlock) {
    for (const r of regimenesCompatibles) {
      if (r.regex.test(text)) {
        regimenesVigentesMap.set(r.code, { code: r.code, desc: r.desc, priority: r.priority });
      }
    }
  }

  const candidatos =
    regimenesVigentesMap.size > 0
      ? Array.from(regimenesVigentesMap.values())
      : Array.from(regimenesHistoricosMap.values());

  candidatos.sort((a, b) => b.priority - a.priority);

  const regimenDetectado = candidatos.length > 0;
  let regimenFiscal = tipoPersona === "MORAL" ? "601" : "612"; // Default de respaldo
  let regimenFiscalDesc = "";

  if (regimenDetectado) {
    regimenFiscal = candidatos[0].code;
    regimenFiscalDesc = candidatos[0].desc;
  }

  // 5. Sugerir Uso de CFDI
  let usoCfdiSugerido = "G03"; // Gastos en general
  if (regimenFiscal === "605" || regimenFiscal === "616") {
    usoCfdiSugerido = "S01"; // Sin efectos fiscales
  } else if (regimenFiscal === "606") {
    usoCfdiSugerido = "G03";
  }

  // 6. CURP opcional para persona física
  let curp: string | undefined;
  if (tipoPersona === "FISICA") {
    const curpMatch = text.match(/\b([A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z0-9]\d)\b/i);
    if (curpMatch) {
      curp = curpMatch[1].toUpperCase();
    }
  }

  return {
    rfc,
    razonSocial: razonSocial || (tipoPersona === "MORAL" ? "EMPRESA SIN NOMBRE" : "CONTRIBUYENTE"),
    codigoPostal: codigoPostal || "00000",
    regimenFiscal,
    regimenFiscalDesc,
    regimenesVigentes: candidatos.map(({ code, desc }) => ({ code, desc })),
    regimenDetectado,
    usoCfdiSugerido,
    tipoPersona,
    curp,
  };
}

/**
 * Función principal que recibe el buffer de un archivo PDF y retorna los datos fiscales
 */
export async function parseCsfPdf(buffer: Buffer): Promise<CsfParsedData> {
  const text = await extractTextFromPdf(buffer);
  const data = parseCsfText(text);
  data.rawText = text.slice(0, 500); // Primeros 500 caracteres para diagnóstico si se necesita
  return data;
}
