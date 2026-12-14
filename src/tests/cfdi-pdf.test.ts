import { describe, it, expect } from "vitest";
import { parseCfdiXml } from "../lib/parsers/cfdi-xml-parser";
import { generateCfdiPdfFromXml } from "../lib/pdf/cfdi-pdf-generator";

function buildMockGlobalXml(conceptCount: number): string {
  const conceptos = Array.from({ length: conceptCount }, (_, i) => {
    const num = i + 1;
    return `<cfdi:Concepto ClaveProdServ="01010101" NoIdentificacion="58749816890330${String(num).padStart(4, "0")}" Cantidad="1" ClaveUnidad="ACT" Unidad="Actividad" Descripcion="Venta" ValorUnitario="100.00" Importe="100.00" ObjetoImp="02"><cfdi:Impuestos><cfdi:Traslados><cfdi:Traslado Base="100.00" Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.160000" Importe="16.00"/></cfdi:Traslados></cfdi:Impuestos></cfdi:Concepto>`;
  }).join("");

  const sub = (conceptCount * 100).toFixed(2);
  const iva = (conceptCount * 16).toFixed(2);
  const tot = (conceptCount * 116).toFixed(2);

  return `<?xml version="1.0" encoding="utf-8"?>
<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" xmlns:tfd="http://www.sat.gob.mx/TimbreFiscalDigital" Version="4.0" Serie="F" Folio="900" Fecha="2026-12-14T14:00:00" FormaPago="31" SubTotal="${sub}" Moneda="MXN" Total="${tot}" TipoDeComprobante="I" Exportacion="01" MetodoPago="PUE" LugarExpedicion="54090" NoCertificado="00001000000722399245">
  <cfdi:InformacionGlobal Periodicidad="04" Meses="11" Año="2026"/>
  <cfdi:Emisor Rfc="SMX250408I48" Nombre="STYLE KOREAN MEXICO SA DE CV" RegimenFiscal="601"/>
  <cfdi:Receptor Rfc="XAXX010101000" Nombre="PUBLICO EN GENERAL" DomicilioFiscalReceptor="54090" RegimenFiscalReceptor="616" UsoCFDI="S01"/>
  <cfdi:Conceptos>${conceptos}</cfdi:Conceptos>
  <cfdi:Impuestos TotalImpuestosTrasladados="${iva}"/>
  <cfdi:Complemento>
    <tfd:TimbreFiscalDigital Version="1.1" UUID="11111111-2222-3333-4444-555555555555" FechaTimbrado="2026-12-14T14:00:05" RfcProvCertif="SAT970701NN3" SelloCFD="SELLO_CFD_PRUEBA_12345678" NoCertificadoSAT="00001000000504465028" SelloSAT="SELLO_SAT_PRUEBA_12345678"/>
  </cfdi:Complemento>
</cfdi:Comprobante>`;
}

describe("cfdi-xml-parser & cfdi-pdf-generator (XML -> PDF sin timeout)", () => {
  it("parsea XML CFDI 4.0 con InformacionGlobal y TimbreFiscalDigital", () => {
    const xml = buildMockGlobalXml(3);
    const parsed = parseCfdiXml(xml);

    expect(parsed.timbre.uuid).toBe("11111111-2222-3333-4444-555555555555");
    expect(parsed.informacionGlobal).toEqual({
      periodicidad: "04",
      meses: "11",
      anio: "2026",
    });
    expect(parsed.conceptos).toHaveLength(3);
    expect(parsed.subTotal).toBe(300);
    expect(parsed.totalIva).toBe(48);
    expect(parsed.total).toBe(348);
  });

  it("genera un PDF binario válido desde XML masivo (1,200 conceptos) rápidamente", async () => {
    const xml = buildMockGlobalXml(1200);
    const pdfBuffer = await generateCfdiPdfFromXml(xml);

    expect(Buffer.isBuffer(pdfBuffer)).toBe(true);
    expect(pdfBuffer.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(pdfBuffer.length).toBeGreaterThan(10000);
  });
});
