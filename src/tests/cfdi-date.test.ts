import { describe, it, expect } from "vitest";
import {
  getMexicoDateParts,
  getMexicoMinBackdateStr,
  getMexicoTodayStr,
  resolveCfdiEmissionDate,
} from "../lib/date/cfdi-date";

describe("cfdi-date (Zona horaria México y regla de 72 horas SAT)", () => {
  it("calcula la fecha de hoy en México correctamente incluso después de las 18:00 (cuando UTC ya es mañana)", () => {
    // 2026-12-02 22:30:00 CDMX = 2026-12-03 04:30:00 UTC
    const now = new Date("2026-12-03T04:30:00.000Z");
    expect(getMexicoTodayStr(now)).toBe("2026-12-02");
    expect(getMexicoDateParts(now).dateTimeStr).toBe("2026-12-02T22:30:00");
  });

  it("no envía FechaFromAPI cuando la fecha elegida es hoy", () => {
    const now = new Date("2026-12-02T22:45:00.000Z"); // 16:45 CDMX
    const res = resolveCfdiEmissionDate("2026-12-02", now);

    expect(res.error).toBeUndefined();
    expect(res.isBackdated).toBe(false);
    expect(res.fechaFromApi).toBeUndefined();
    expect(res.dateStr).toBe("2026-12-02");
  });

  it("permite fecha retroactiva del 30/11/2026 el día 02/12/2026 asignando hora segura 23:55:00", () => {
    const now = new Date("2026-12-02T22:45:00.000Z"); // 2026-12-02 16:45 CDMX
    const res = resolveCfdiEmissionDate("2026-11-30", now);

    expect(res.error).toBeUndefined();
    expect(res.isBackdated).toBe(true);
    expect(res.fechaFromApi).toBe("2026-11-30T23:55:00");
    expect(getMexicoDateParts(res.dateObj).dateStr).toBe("2026-11-30");
    expect(getMexicoDateParts(res.dateObj).timeStr).toBe("23:55:00");
  });

  it("permite fecha retroactiva de hace 3 días si a las 23:55 aún no superan las 72 horas", () => {
    // 2026-12-03 10:00 CDMX -> 2026-11-30 23:55 CDMX fue hace 58h 05m (< 72h)
    const now = new Date("2026-12-03T16:00:00.000Z");
    expect(getMexicoMinBackdateStr(now)).toBe("2026-11-30");

    const res = resolveCfdiEmissionDate("2026-11-30", now);
    expect(res.error).toBeUndefined();
    expect(res.fechaFromApi).toBe("2026-11-30T23:55:00");
  });

  it("rechaza fechas con más de 72 horas de antigüedad", () => {
    const now = new Date("2026-12-02T22:45:00.000Z"); // 2026-12-02 16:45 CDMX
    const res = resolveCfdiEmissionDate("2026-11-28", now);

    expect(res.error).toContain("72 horas");
  });

  it("rechaza fechas futuras", () => {
    const now = new Date("2026-12-02T22:45:00.000Z"); // 2026-12-02 16:45 CDMX
    const res = resolveCfdiEmissionDate("2026-12-03", now);

    expect(res.error).toContain("fecha futura");
  });

  it("ajusta minDate correctamente en el límite de las 23:56 del tercer día", () => {
    // 2026-12-03 23:56 CDMX = 2026-12-04 05:56 UTC
    // 2026-11-30 23:55 CDMX ya tendría 72h 01m -> debe avanzar minDate a 2026-12-01
    const now = new Date("2026-12-04T05:56:00.000Z");
    expect(getMexicoMinBackdateStr(now)).toBe("2026-12-01");
  });
});
