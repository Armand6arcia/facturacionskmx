import { describe, it, expect } from "vitest";
import {
  getRegimenLabel,
  getRegimenesPermitidosParaRfc,
  validarRegimenFiscalSat,
} from "../lib/sat/regimen-validator";

describe("regimen-validator (Reglas oficiales SAT CFDI 4.0)", () => {
  it("acepta Persona Moral (RFC 12) con régimen 601 o 626 y uso G03", () => {
    expect(
      validarRegimenFiscalSat({ rfc: "SMX250408I48", regimenFiscal: "601", usoCfdi: "G03" }).valid
    ).toBe(true);
    expect(
      validarRegimenFiscalSat({ rfc: "SMX250408I48", regimenFiscal: "626", usoCfdi: "G01" }).valid
    ).toBe(true);
  });

  it("rechaza Persona Moral (RFC 12) con régimen exclusivo de Persona Física (ej. 612 o 605)", () => {
    const res = validarRegimenFiscalSat({
      rfc: "SMX250408I48",
      regimenFiscal: "612",
      usoCfdi: "G03",
    });
    expect(res.valid).toBe(false);
    expect(res.error).toContain("exclusivo de Persona Física");
  });

  it("rechaza Persona Física (RFC 13) con régimen exclusivo de Persona Moral (ej. 601)", () => {
    const res = validarRegimenFiscalSat({
      rfc: "ROAA770326FR9",
      regimenFiscal: "601",
      usoCfdi: "G03",
    });
    expect(res.valid).toBe(false);
    expect(res.error).toContain("exclusivo de Persona Moral");
  });

  it("rechaza Uso CFDI G03 para régimen 605 (Sueldos y Salarios) o 616 (Sin obligaciones)", () => {
    const res605 = validarRegimenFiscalSat({
      rfc: "ROAA770326FR9",
      regimenFiscal: "605",
      usoCfdi: "G03",
    });
    expect(res605.valid).toBe(false);
    expect(res605.error).toContain("matriz del SAT");

    const res616 = validarRegimenFiscalSat({
      rfc: "ROAA770326FR9",
      regimenFiscal: "616",
      usoCfdi: "G01",
    });
    expect(res616.valid).toBe(false);
  });

  it("acepta S01 para régimen 605 y 616", () => {
    expect(
      validarRegimenFiscalSat({ rfc: "ROAA770326FR9", regimenFiscal: "605", usoCfdi: "S01" }).valid
    ).toBe(true);
    expect(
      validarRegimenFiscalSat({ rfc: "ROAA770326FR9", regimenFiscal: "616", usoCfdi: "S01" }).valid
    ).toBe(true);
  });

  it("filtra regímenes permitidos según tipo de RFC", () => {
    const morales = getRegimenesPermitidosParaRfc("SMX250408I48").map((r) => r.code);
    expect(morales).toContain("601");
    expect(morales).toContain("626");
    expect(morales).not.toContain("612");

    const fisicas = getRegimenesPermitidosParaRfc("ROAA770326FR9").map((r) => r.code);
    expect(fisicas).toContain("612");
    expect(fisicas).toContain("626");
    expect(fisicas).not.toContain("601");
  });

  it("formatea etiquetas legibles de regímenes SAT", () => {
    expect(getRegimenLabel("626")).toContain("RESICO");
  });
});
