export const MEXICO_TIME_ZONE = "America/Mexico_City";
export const MEXICO_UTC_OFFSET = "-06:00";
export const SAT_MAX_BACKDATE_HOURS = 72;
export const BACKDATE_SAFE_TIME = "23:55:00";

export interface MexicoDateParts {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
  second: string;
  dateStr: string; // YYYY-MM-DD
  timeStr: string; // HH:mm:ss
  dateTimeStr: string; // YYYY-MM-DDTHH:mm:ss
}

/**
 * Obtiene fecha y hora exactas en la zona horaria del Centro de México (America/Mexico_City).
 */
export function getMexicoDateParts(date: Date = new Date()): MexicoDateParts {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: MEXICO_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });

  const parts = formatter.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || "00";

  const year = get("year");
  const month = get("month");
  const day = get("day");
  const rawHour = get("hour");
  const hour = rawHour === "24" ? "00" : rawHour;
  const minute = get("minute");
  const second = get("second");

  const dateStr = `${year}-${month}-${day}`;
  const timeStr = `${hour}:${minute}:${second}`;

  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    dateStr,
    timeStr,
    dateTimeStr: `${dateStr}T${timeStr}`,
  };
}

/**
 * Devuelve la fecha de hoy en México en formato YYYY-MM-DD.
 */
export function getMexicoTodayStr(now: Date = new Date()): string {
  return getMexicoDateParts(now).dateStr;
}

/**
 * Convierte una fecha calendario de México (YYYY-MM-DD) y una hora local (HH:mm:ss)
 * a un objeto Date UTC exacto.
 */
export function parseMexicoDateStringToUtc(
  dateStr: string,
  timeStr: string = BACKDATE_SAFE_TIME
): Date {
  return new Date(`${dateStr}T${timeStr}${MEXICO_UTC_OFFSET}`);
}

/**
 * Calcula la fecha mínima seleccionable (YYYY-MM-DD en México) que garantiza
 * estar dentro del margen de 72 horas exactas permitido por el SAT y Factura.com
 * usando la hora segura 23:55:00.
 */
export function getMexicoMinBackdateStr(now: Date = new Date()): string {
  const limitInstant = new Date(now.getTime() - SAT_MAX_BACKDATE_HOURS * 60 * 60 * 1000);
  const candidateStr = getMexicoDateParts(limitInstant).dateStr;
  const candidateSafeUtc = parseMexicoDateStringToUtc(candidateStr, BACKDATE_SAFE_TIME);

  const diffMs = now.getTime() - candidateSafeUtc.getTime();
  // Dejamos 5 minutos de margen de seguridad para no rozar las 72h00m exactas durante el timbrado
  const maxAllowedMs = (SAT_MAX_BACKDATE_HOURS * 60 - 5) * 60 * 1000;

  if (diffMs <= maxAllowedMs) {
    return candidateStr;
  }

  const nextDayUtc = new Date(candidateSafeUtc.getTime() + 24 * 60 * 60 * 1000);
  return getMexicoDateParts(nextDayUtc).dateStr;
}

export interface ResolvedCfdiDate {
  isBackdated: boolean;
  dateStr: string;
  fecha: string; // YYYY-MM-DDTHH:mm:ss (hora de México)
  fechaFromApi?: string; // Solo se llena cuando es una fecha anterior a hoy
  dateObj: Date;
  error?: string;
}

/**
 * Valida y resuelve la fecha de emisión para timbrado CFDI 4.0 con Factura.com:
 * - Si es hoy (en México): no envía FechaFromAPI (Factura.com usa su hora exacta actual).
 * - Si es una fecha pasada dentro de las 72 horas: envía FechaFromAPI con hora 23:55:00.
 * - Si es fecha futura o excede 72 horas: devuelve error descriptivo.
 */
export function resolveCfdiEmissionDate(
  fechaEmision: Date | string,
  now: Date = new Date()
): ResolvedCfdiDate {
  const todayParts = getMexicoDateParts(now);
  const todayStr = todayParts.dateStr;

  let selectedDateStr: string;
  if (typeof fechaEmision === "string" && /^\d{4}-\d{2}-\d{2}$/.test(fechaEmision.trim())) {
    selectedDateStr = fechaEmision.trim();
  } else {
    const parsed = fechaEmision instanceof Date ? fechaEmision : new Date(fechaEmision);
    if (Number.isNaN(parsed.getTime())) {
      return {
        isBackdated: false,
        dateStr: todayStr,
        fecha: todayParts.dateTimeStr,
        dateObj: now,
        error: "La fecha de emisión proporcionada no es válida.",
      };
    }
    selectedDateStr = getMexicoDateParts(parsed).dateStr;
  }

  if (selectedDateStr > todayStr) {
    return {
      isBackdated: false,
      dateStr: selectedDateStr,
      fecha: `${selectedDateStr}T00:00:00`,
      dateObj: now,
      error:
        "No se pueden emitir facturas con fecha futura. El SAT solo permite timbrar con la fecha de hoy o hasta 72 horas hacia atrás.",
    };
  }

  if (selectedDateStr === todayStr) {
    return {
      isBackdated: false,
      dateStr: todayStr,
      fecha: todayParts.dateTimeStr,
      fechaFromApi: undefined,
      dateObj: now,
    };
  }

  const targetDateObj = parseMexicoDateStringToUtc(selectedDateStr, BACKDATE_SAFE_TIME);
  const diffHours = (now.getTime() - targetDateObj.getTime()) / (1000 * 60 * 60);

  if (diffHours > SAT_MAX_BACKDATE_HOURS) {
    return {
      isBackdated: true,
      dateStr: selectedDateStr,
      fecha: `${selectedDateStr}T${BACKDATE_SAFE_TIME}`,
      dateObj: targetDateObj,
      error: `La fecha seleccionada (${selectedDateStr}) excede el límite de 72 horas hacia atrás permitido por el SAT y Factura.com.`,
    };
  }

  const fechaFromApi = `${selectedDateStr}T${BACKDATE_SAFE_TIME}`;
  return {
    isBackdated: true,
    dateStr: selectedDateStr,
    fecha: fechaFromApi,
    fechaFromApi,
    dateObj: targetDateObj,
  };
}
