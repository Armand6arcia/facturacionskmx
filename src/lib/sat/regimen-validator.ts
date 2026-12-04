export interface RegimenSatInfo {
  code: string;
  label: string;
  fisica: boolean;
  moral: boolean;
}

export const REGIMENES_FISCALES_SAT: RegimenSatInfo[] = [
  { code: "601", label: "General de Ley Personas Morales", fisica: false, moral: true },
  { code: "603", label: "Personas Morales con Fines no Lucrativos", fisica: false, moral: true },
  { code: "605", label: "Sueldos y Salarios e Ingresos Asimilados a Salarios", fisica: true, moral: false },
  { code: "606", label: "Arrendamiento", fisica: true, moral: false },
  { code: "607", label: "Régimen de Enajenación o Adquisición de Bienes", fisica: true, moral: false },
  { code: "608", label: "Demás ingresos", fisica: true, moral: false },
  { code: "610", label: "Residentes en el Extranjero sin Establecimiento Permanente en México", fisica: true, moral: true },
  { code: "611", label: "Ingresos por Dividendos (socios y accionistas)", fisica: true, moral: false },
  { code: "612", label: "Personas Físicas con Actividades Empresariales y Profesionales", fisica: true, moral: false },
  { code: "614", label: "Ingresos por intereses", fisica: true, moral: false },
  { code: "615", label: "Régimen de los ingresos por obtención de premios", fisica: true, moral: false },
  { code: "616", label: "Sin obligaciones fiscales", fisica: true, moral: false },
  { code: "620", label: "Sociedades Cooperativas de Producción que optan por diferir sus ingresos", fisica: false, moral: true },
  { code: "621", label: "Incorporación Fiscal", fisica: true, moral: false },
  { code: "622", label: "Actividades Agrícolas, Ganaderas, Silvícolas y Pesqueras", fisica: true, moral: true },
  { code: "623", label: "Opcional para Grupos de Sociedades", fisica: false, moral: true },
  { code: "624", label: "Coordinados", fisica: false, moral: true },
  { code: "625", label: "Régimen de las Actividades Empresariales con ingresos a través de Plataformas Tecnológicas", fisica: true, moral: false },
  { code: "626", label: "Régimen Simplificado de Confianza (RESICO)", fisica: true, moral: true },
];

export interface UsoCfdiSatInfo {
  code: string;
  label: string;
  regimenesPermitidos: string[];
}

const REGIMENES_ACTIVIDAD_EMPRESARIAL = [
  "601", "603", "606", "612", "620", "621", "622", "623", "624", "625", "626",
];

const REGIMENES_DEDUCCIONES_PERSONALES = [
  "605", "606", "607", "608", "611", "612", "614", "615", "621", "622", "625", "626",
];

const TODOS_LOS_REGIMENES = REGIMENES_FISCALES_SAT.map((r) => r.code);

export const USOS_CFDI_SAT: UsoCfdiSatInfo[] = [
  { code: "G01", label: "G01 - Adquisición de mercancías", regimenesPermitidos: REGIMENES_ACTIVIDAD_EMPRESARIAL },
  { code: "G02", label: "G02 - Devoluciones, descuentos o bonificaciones", regimenesPermitidos: REGIMENES_ACTIVIDAD_EMPRESARIAL },
  { code: "G03", label: "G03 - Gastos en general", regimenesPermitidos: REGIMENES_ACTIVIDAD_EMPRESARIAL },
  { code: "I01", label: "I01 - Construcciones", regimenesPermitidos: REGIMENES_ACTIVIDAD_EMPRESARIAL },
  { code: "I02", label: "I02 - Mobiliario y equipo de oficina por inversiones", regimenesPermitidos: REGIMENES_ACTIVIDAD_EMPRESARIAL },
  { code: "I03", label: "I03 - Equipo de transporte", regimenesPermitidos: REGIMENES_ACTIVIDAD_EMPRESARIAL },
  { code: "I04", label: "I04 - Equipo de cómputo y accesorios", regimenesPermitidos: REGIMENES_ACTIVIDAD_EMPRESARIAL },
  { code: "I05", label: "I05 - Dados, troqueles, moldes, matrices y herramental", regimenesPermitidos: REGIMENES_ACTIVIDAD_EMPRESARIAL },
  { code: "I06", label: "I06 - Comunicaciones telefónicas", regimenesPermitidos: REGIMENES_ACTIVIDAD_EMPRESARIAL },
  { code: "I07", label: "I07 - Comunicaciones satelitales", regimenesPermitidos: REGIMENES_ACTIVIDAD_EMPRESARIAL },
  { code: "I08", label: "I08 - Otra maquinaria y equipo", regimenesPermitidos: REGIMENES_ACTIVIDAD_EMPRESARIAL },
  { code: "D01", label: "D01 - Honorarios médicos, dentales y gastos hospitalarios", regimenesPermitidos: REGIMENES_DEDUCCIONES_PERSONALES },
  { code: "D04", label: "D04 - Donativos", regimenesPermitidos: REGIMENES_DEDUCCIONES_PERSONALES },
  { code: "S01", label: "S01 - Sin efectos fiscales", regimenesPermitidos: TODOS_LOS_REGIMENES },
  { code: "CP01", label: "CP01 - Pagos", regimenesPermitidos: TODOS_LOS_REGIMENES },
];

export function getRegimenLabel(code?: string | null): string {
  const clean = (code || "").trim();
  if (!clean) return "Sin definir";
  const found = REGIMENES_FISCALES_SAT.find((r) => r.code === clean);
  return found ? `${found.code} - ${found.label}` : clean;
}

export function getTipoPersonaPorRfc(rfc?: string | null): "MORAL" | "FISICA" | "GENERICO" | "INVALIDO" {
  const clean = (rfc || "").trim().toUpperCase();
  if (clean === "XAXX010101000" || clean === "XEXX010101000") {
    return "GENERICO";
  }
  if (clean.length === 12) return "MORAL";
  if (clean.length === 13) return "FISICA";
  return "INVALIDO";
}

export function getRegimenesPermitidosParaRfc(rfc?: string | null): RegimenSatInfo[] {
  const tipo = getTipoPersonaPorRfc(rfc);
  if (tipo === "MORAL") return REGIMENES_FISCALES_SAT.filter((r) => r.moral);
  if (tipo === "FISICA") return REGIMENES_FISCALES_SAT.filter((r) => r.fisica);
  return REGIMENES_FISCALES_SAT;
}

export function isUsoCfdiCompatibleConRegimen(usoCfdi?: string | null, regimenFiscal?: string | null): boolean {
  const cleanUso = (usoCfdi || "").trim().toUpperCase();
  const cleanRegimen = (regimenFiscal || "").trim();
  if (!cleanUso || !cleanRegimen) return true;
  const usoInfo = USOS_CFDI_SAT.find((u) => u.code === cleanUso);
  if (!usoInfo) return true; // Uso no listado explícitamente, dejar que PAC valide
  return usoInfo.regimenesPermitidos.includes(cleanRegimen);
}

export interface RegimenValidationResult {
  valid: boolean;
  error?: string;
  field?: "regimenFiscal" | "usoCfdi" | "rfc";
}

/**
 * Valida la coherencia fiscal oficial del SAT CFDI 4.0:
 * 1. El régimen fiscal debe existir en el catálogo SAT.
 * 2. El régimen debe corresponder al tipo de persona del RFC (12 = Moral, 13 = Física).
 * 3. El Uso de CFDI debe ser compatible con el Régimen Fiscal según la matriz c_UsoCFDI.
 */
export function validarRegimenFiscalSat(params: {
  rfc?: string | null;
  regimenFiscal?: string | null;
  usoCfdi?: string | null;
}): RegimenValidationResult {
  const cleanRfc = (params.rfc || "").trim().toUpperCase();
  const cleanRegimen = (params.regimenFiscal || "").trim();
  const cleanUso = (params.usoCfdi || "").trim().toUpperCase();

  if (!cleanRfc) {
    return { valid: false, field: "rfc", error: "El RFC del receptor es obligatorio." };
  }

  if (!cleanRegimen) {
    return { valid: false, field: "regimenFiscal", error: "El Régimen Fiscal del receptor es obligatorio." };
  }

  const regimenInfo = REGIMENES_FISCALES_SAT.find((r) => r.code === cleanRegimen);
  if (!regimenInfo) {
    return {
      valid: false,
      field: "regimenFiscal",
      error: `El régimen fiscal "${cleanRegimen}" no es una clave válida del catálogo SAT.`,
    };
  }

  const tipoPersona = getTipoPersonaPorRfc(cleanRfc);

  if (tipoPersona === "GENERICO") {
    if (cleanRegimen !== "616") {
      return {
        valid: false,
        field: "regimenFiscal",
        error: `Para RFC genérico (${cleanRfc}), el SAT exige el régimen "616 - Sin obligaciones fiscales".`,
      };
    }
    if (cleanUso && cleanUso !== "S01") {
      return {
        valid: false,
        field: "usoCfdi",
        error: `Para RFC genérico (${cleanRfc}), el SAT exige el Uso de CFDI "S01 - Sin efectos fiscales".`,
      };
    }
    return { valid: true };
  }

  if (tipoPersona === "MORAL" && !regimenInfo.moral) {
    return {
      valid: false,
      field: "regimenFiscal",
      error: `El régimen "${regimenInfo.code} - ${regimenInfo.label}" es exclusivo de Persona Física y no corresponde al RFC moral "${cleanRfc}" (12 caracteres). Corrige el régimen del cliente.`,
    };
  }

  if (tipoPersona === "FISICA" && !regimenInfo.fisica) {
    return {
      valid: false,
      field: "regimenFiscal",
      error: `El régimen "${regimenInfo.code} - ${regimenInfo.label}" es exclusivo de Persona Moral y no corresponde al RFC físico "${cleanRfc}" (13 caracteres). Corrige el régimen del cliente.`,
    };
  }

  if (cleanUso && !isUsoCfdiCompatibleConRegimen(cleanUso, cleanRegimen)) {
    return {
      valid: false,
      field: "usoCfdi",
      error: `El Uso de CFDI "${cleanUso}" no es válido para el régimen "${regimenInfo.code} - ${regimenInfo.label}" según la matriz del SAT. Cambia el Uso de CFDI (ej. a S01 si es 605/616) o corrige el régimen fiscal del cliente.`,
    };
  }

  return { valid: true };
}
