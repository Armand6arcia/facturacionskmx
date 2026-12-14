import { PDFDocument, StandardFonts, rgb, PDFFont, PDFPage } from "pdf-lib";
import QRCode from "qrcode";
import { parseCfdiXml, ParsedCfdiXml } from "../parsers/cfdi-xml-parser";
import { numeroALetras } from "../tax/number-to-words";

const FORMAS_PAGO: Record<string, string> = {
  "01": "01 - Efectivo",
  "02": "02 - Cheque nominativo",
  "03": "03 - Transferencia electrónica de fondos",
  "04": "04 - Tarjeta de crédito",
  "28": "28 - Tarjeta de débito",
  "31": "31 - Intermediario pagos",
  "99": "99 - Por definir",
};

const PERIODICIDADES: Record<string, string> = {
  "01": "01 - Diario",
  "02": "02 - Semanal",
  "03": "03 - Quincenal",
  "04": "04 - Mensual",
  "05": "05 - Bimestral",
};

function safeText(input: unknown): string {
  return String(input ?? "")
    .replace(/[\r\n\t]+/g, " ")
    // Standard Helvetica (WinAnsi) soporta Latin-1; reemplazamos otros caracteres
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, " ")
    .trim();
}

function money(val: number): string {
  return `$${Number(val || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function wrapText(text: string, maxChars: number): string[] {
  const clean = safeText(text);
  if (!clean) return [""];
  const lines: string[] = [];
  for (let i = 0; i < clean.length; i += maxChars) {
    lines.push(clean.slice(i, i + maxChars));
  }
  return lines;
}

export async function generateCfdiPdfFromXml(xmlContent: string): Promise<Buffer> {
  const cfdi: ParsedCfdiXml = parseCfdiXml(xmlContent);
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(`CFDI ${cfdi.serie}${cfdi.folio} - ${cfdi.timbre.uuid}`);
  pdfDoc.setProducer("Factura SKMX CFDI 4.0");

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const PAGE_W = 612;
  const PAGE_H = 792;
  const MARGIN = 36;
  const CONTENT_W = PAGE_W - MARGIN * 2;

  const NAVY = rgb(0.08, 0.2, 0.42);
  const SLATE = rgb(0.28, 0.33, 0.41);
  const DARK = rgb(0.06, 0.09, 0.16);
  const LIGHT_BG = rgb(0.95, 0.97, 0.99);
  const BORDER = rgb(0.82, 0.86, 0.9);
  const WHITE = rgb(1, 1, 1);

  const drawText = (
    page: PDFPage,
    text: string,
    x: number,
    y: number,
    size = 8.5,
    font: PDFFont = fontRegular,
    color = DARK
  ) => {
    page.drawText(safeText(text), { x, y, size, font, color });
  };

  // QR oficial del SAT
  const totalFixed = cfdi.total.toFixed(6);
  const selloEnd = (cfdi.timbre.selloCfd || "").slice(-8).padStart(8, "0");
  const qrUrl = `https://verificacfdi.facturaelectronica.sat.gob.mx/default.aspx?id=${cfdi.timbre.uuid}&re=${cfdi.emisor.rfc}&rr=${cfdi.receptor.rfc}&tt=${totalFixed}&fe=${selloEnd}`;
  const qrPngDataUrl = await QRCode.toDataURL(qrUrl, { margin: 1, width: 220 });
  const qrBytes = Buffer.from(qrPngDataUrl.split(",")[1], "base64");
  const qrImage = await pdfDoc.embedPng(qrBytes);

  // ==================== PÁGINA 1: RESUMEN FISCAL + TIMBRE SAT ====================
  const page1 = pdfDoc.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - MARGIN;

  // Banner superior
  page1.drawRectangle({
    x: MARGIN,
    y: y - 54,
    width: CONTENT_W,
    height: 54,
    color: NAVY,
  });
  drawText(
    page1,
    cfdi.emisor.nombre || "EMISOR CFDI 4.0",
    MARGIN + 12,
    y - 22,
    13,
    fontBold,
    WHITE
  );
  drawText(
    page1,
    `RFC: ${cfdi.emisor.rfc}  |  Régimen Fiscal: ${cfdi.emisor.regimenFiscal}  |  Lugar de Expedición: C.P. ${cfdi.lugarExpedicion}`,
    MARGIN + 12,
    y - 39,
    8,
    fontRegular,
    rgb(0.85, 0.91, 0.98)
  );
  drawText(
    page1,
    `CFDI ${cfdi.version}  |  Serie ${cfdi.serie} Folio ${cfdi.folio}`,
    PAGE_W - MARGIN - 165,
    y - 22,
    10,
    fontBold,
    WHITE
  );
  drawText(
    page1,
    `Tipo: ${cfdi.tipoDeComprobante}  |  Moneda: ${cfdi.moneda}`,
    PAGE_W - MARGIN - 165,
    y - 39,
    8,
    fontRegular,
    rgb(0.85, 0.91, 0.98)
  );

  y -= 66;

  // Caja Folio Fiscal & Fecha
  page1.drawRectangle({
    x: MARGIN,
    y: y - 42,
    width: CONTENT_W,
    height: 42,
    color: LIGHT_BG,
    borderColor: BORDER,
    borderWidth: 0.75,
  });
  drawText(page1, "FOLIO FISCAL (UUID):", MARGIN + 10, y - 15, 7.5, fontBold, SLATE);
  drawText(page1, cfdi.timbre.uuid, MARGIN + 105, y - 15, 8.5, fontBold, NAVY);
  drawText(page1, "Fecha Emisión:", MARGIN + 10, y - 30, 7.5, fontBold, SLATE);
  drawText(page1, cfdi.fecha, MARGIN + 78, y - 30, 8, fontRegular, DARK);
  drawText(page1, "Fecha Timbrado:", MARGIN + 225, y - 30, 7.5, fontBold, SLATE);
  drawText(page1, cfdi.timbre.fechaTimbrado, MARGIN + 298, y - 30, 8, fontRegular, DARK);
  drawText(page1, "No. Cert. SAT:", MARGIN + 415, y - 30, 7.5, fontBold, SLATE);
  drawText(page1, cfdi.timbre.noCertificadoSat, MARGIN + 474, y - 30, 7.5, fontRegular, DARK);

  y -= 52;

  // Datos Receptor + Pago
  const boxH = cfdi.informacionGlobal ? 70 : 54;
  page1.drawRectangle({
    x: MARGIN,
    y: y - boxH,
    width: CONTENT_W,
    height: boxH,
    borderColor: BORDER,
    borderWidth: 0.75,
  });
  drawText(page1, "RECEPTOR", MARGIN + 10, y - 14, 8, fontBold, NAVY);
  drawText(
    page1,
    `${cfdi.receptor.nombre}  (RFC: ${cfdi.receptor.rfc})`,
    MARGIN + 65,
    y - 14,
    8.5,
    fontBold,
    DARK
  );
  drawText(
    page1,
    `Uso CFDI: ${cfdi.receptor.usoCfdi}  |  Régimen: ${cfdi.receptor.regimenFiscalReceptor}  |  Domicilio Fiscal: C.P. ${cfdi.receptor.domicilioFiscalReceptor}`,
    MARGIN + 10,
    y - 29,
    8,
    fontRegular,
    SLATE
  );
  drawText(
    page1,
    `Forma de Pago: ${FORMAS_PAGO[cfdi.formaPago] || cfdi.formaPago}  |  Método de Pago: ${cfdi.metodoPago}  |  Exportación: ${cfdi.exportacion}`,
    MARGIN + 10,
    y - 43,
    8,
    fontRegular,
    SLATE
  );
  if (cfdi.informacionGlobal) {
    drawText(
      page1,
      `Información Global SAT:  Periodicidad ${PERIODICIDADES[cfdi.informacionGlobal.periodicidad] || cfdi.informacionGlobal.periodicidad}  |  Mes: ${cfdi.informacionGlobal.meses}  |  Año: ${cfdi.informacionGlobal.anio}`,
      MARGIN + 10,
      y - 59,
      8,
      fontBold,
      NAVY
    );
  }

  y -= boxH + 12;

  // Resumen de Totales
  page1.drawRectangle({
    x: MARGIN,
    y: y - 58,
    width: CONTENT_W,
    height: 58,
    color: LIGHT_BG,
    borderColor: BORDER,
    borderWidth: 0.75,
  });
  drawText(page1, "IMPORTE CON LETRA:", MARGIN + 10, y - 16, 7.5, fontBold, SLATE);
  drawText(
    page1,
    numeroALetras(cfdi.total),
    MARGIN + 10,
    y - 30,
    8.5,
    fontBold,
    DARK
  );
  drawText(
    page1,
    `Conceptos en el comprobante: ${cfdi.conceptos.length.toLocaleString("en-US")}`,
    MARGIN + 10,
    y - 46,
    8,
    fontRegular,
    SLATE
  );

  drawText(page1, "Subtotal:", PAGE_W - MARGIN - 165, y - 16, 8.5, fontBold, SLATE);
  drawText(page1, `${money(cfdi.subTotal)} ${cfdi.moneda}`, PAGE_W - MARGIN - 95, y - 16, 8.5, fontRegular, DARK);
  drawText(page1, "IVA (16%):", PAGE_W - MARGIN - 165, y - 31, 8.5, fontBold, SLATE);
  drawText(page1, `${money(cfdi.totalIva)} ${cfdi.moneda}`, PAGE_W - MARGIN - 95, y - 31, 8.5, fontRegular, DARK);
  drawText(page1, "TOTAL:", PAGE_W - MARGIN - 165, y - 47, 9.5, fontBold, NAVY);
  drawText(page1, `${money(cfdi.total)} ${cfdi.moneda}`, PAGE_W - MARGIN - 95, y - 47, 9.5, fontBold, NAVY);

  y -= 72;

  // QR SAT + Sellos Digitales en Página 1
  const qrSize = 96;
  page1.drawImage(qrImage, {
    x: MARGIN,
    y: y - qrSize,
    width: qrSize,
    height: qrSize,
  });

  const stampX = MARGIN + qrSize + 12;
  let stampY = y - 10;
  drawText(page1, "SELLO DIGITAL DEL CFDI:", stampX, stampY, 7, fontBold, NAVY);
  stampY -= 9;
  for (const line of wrapText(cfdi.timbre.selloCfd, 92).slice(0, 4)) {
    drawText(page1, line, stampX, stampY, 6, fontRegular, SLATE);
    stampY -= 7.5;
  }
  stampY -= 4;
  drawText(page1, "SELLO DIGITAL DEL SAT:", stampX, stampY, 7, fontBold, NAVY);
  stampY -= 9;
  for (const line of wrapText(cfdi.timbre.selloSat, 92).slice(0, 4)) {
    drawText(page1, line, stampX, stampY, 6, fontRegular, SLATE);
    stampY -= 7.5;
  }
  stampY -= 4;
  drawText(page1, "CADENA ORIGINAL DEL COMPLEMENTO DE CERTIFICACIÓN DIGITAL DEL SAT:", stampX, stampY, 6.5, fontBold, NAVY);
  stampY -= 8;
  for (const line of wrapText(cfdi.timbre.cadenaOriginal, 92).slice(0, 3)) {
    drawText(page1, line, stampX, stampY, 5.8, fontRegular, SLATE);
    stampY -= 7;
  }

  y = Math.min(y - qrSize - 16, stampY - 14);

  // ==================== TABLA DE CONCEPTOS (PAGINADA) ====================
  const drawTableHeader = (page: PDFPage, startY: number) => {
    page.drawRectangle({
      x: MARGIN,
      y: startY - 16,
      width: CONTENT_W,
      height: 16,
      color: NAVY,
    });
    drawText(page, "No. Identif. / Pedido", MARGIN + 6, startY - 11, 7, fontBold, WHITE);
    drawText(page, "Clave", MARGIN + 135, startY - 11, 7, fontBold, WHITE);
    drawText(page, "Cant.", MARGIN + 190, startY - 11, 7, fontBold, WHITE);
    drawText(page, "Unidad", MARGIN + 228, startY - 11, 7, fontBold, WHITE);
    drawText(page, "Descripción", MARGIN + 275, startY - 11, 7, fontBold, WHITE);
    drawText(page, "Subtotal", MARGIN + 395, startY - 11, 7, fontBold, WHITE);
    drawText(page, "IVA 16%", MARGIN + 455, startY - 11, 7, fontBold, WHITE);
    drawText(page, "Total", MARGIN + 505, startY - 11, 7, fontBold, WHITE);
    return startY - 24;
  };

  let currentPage = page1;
  if (y < 140) {
    currentPage = pdfDoc.addPage([PAGE_W, PAGE_H]);
    y = PAGE_H - MARGIN;
  }

  drawText(
    currentPage,
    `DETALLE DE CONCEPTOS (${cfdi.conceptos.length.toLocaleString("en-US")})`,
    MARGIN,
    y,
    8.5,
    fontBold,
    NAVY
  );
  y -= 8;
  y = drawTableHeader(currentPage, y);

  const ROW_H = 11.5;
  for (let i = 0; i < cfdi.conceptos.length; i++) {
    if (y < MARGIN + 24) {
      currentPage = pdfDoc.addPage([PAGE_W, PAGE_H]);
      y = PAGE_H - MARGIN;
      drawText(
        currentPage,
        `CFDI ${cfdi.serie}${cfdi.folio} (${cfdi.timbre.uuid}) — Anexo de Conceptos`,
        MARGIN,
        y,
        7.5,
        fontBold,
        SLATE
      );
      y -= 10;
      y = drawTableHeader(currentPage, y);
    }

    const c = cfdi.conceptos[i];
    if (i % 2 === 1) {
      currentPage.drawRectangle({
        x: MARGIN,
        y: y - 3,
        width: CONTENT_W,
        height: ROW_H,
        color: rgb(0.98, 0.985, 0.995),
      });
    }

    const totalLinea = Number((c.importe + c.ivaImporte).toFixed(2));
    drawText(currentPage, c.noIdentificacion || `#${i + 1}`, MARGIN + 6, y, 6.8, fontRegular, DARK);
    drawText(currentPage, c.claveProdServ, MARGIN + 135, y, 6.8, fontRegular, SLATE);
    drawText(currentPage, String(c.cantidad), MARGIN + 190, y, 6.8, fontRegular, DARK);
    drawText(currentPage, c.claveUnidad, MARGIN + 228, y, 6.8, fontRegular, SLATE);
    drawText(currentPage, c.descripcion.slice(0, 26), MARGIN + 275, y, 6.8, fontRegular, DARK);
    drawText(currentPage, money(c.importe), MARGIN + 395, y, 6.8, fontRegular, DARK);
    drawText(currentPage, money(c.ivaImporte), MARGIN + 455, y, 6.8, fontRegular, SLATE);
    drawText(currentPage, money(totalLinea), MARGIN + 505, y, 6.8, fontBold, DARK);

    y -= ROW_H;
  }

  const pdfBytes = await pdfDoc.save();
  return Buffer.from(pdfBytes);
}
