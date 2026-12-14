import * as cheerio from "cheerio";

export interface ParsedCfdiConcepto {
  claveProdServ: string;
  noIdentificacion: string;
  cantidad: number;
  claveUnidad: string;
  unidad: string;
  descripcion: string;
  valorUnitario: number;
  importe: number;
  ivaImporte: number;
}

export interface ParsedCfdiXml {
  version: string;
  serie: string;
  folio: string;
  fecha: string;
  formaPago: string;
  metodoPago: string;
  moneda: string;
  tipoDeComprobante: string;
  exportacion: string;
  lugarExpedicion: string;
  noCertificado: string;
  subTotal: number;
  total: number;
  totalIva: number;
  emisor: {
    rfc: string;
    nombre: string;
    regimenFiscal: string;
  };
  receptor: {
    rfc: string;
    nombre: string;
    domicilioFiscalReceptor: string;
    regimenFiscalReceptor: string;
    usoCfdi: string;
  };
  informacionGlobal: {
    periodicidad: string;
    meses: string;
    anio: string;
  } | null;
  conceptos: ParsedCfdiConcepto[];
  timbre: {
    uuid: string;
    fechaTimbrado: string;
    rfcProvCertif: string;
    noCertificadoSat: string;
    selloCfd: string;
    selloSat: string;
    cadenaOriginal: string;
  };
}

function attr($el: cheerio.Cheerio<any>, name: string): string {
  return (
    $el.attr(name) ??
    $el.attr(name.toLowerCase()) ??
    ""
  ).trim();
}

export function parseCfdiXml(xmlContent: string): ParsedCfdiXml {
  const $ = cheerio.load(xmlContent, { xmlMode: true });

  const $comp = $("cfdi\\:Comprobante, Comprobante").first();
  if (!$comp.length) {
    throw new Error("El archivo XML no contiene un nodo cfdi:Comprobante válido.");
  }

  const $emisor = $("cfdi\\:Emisor, Emisor").first();
  const $receptor = $("cfdi\\:Receptor, Receptor").first();
  const $infoGlobal = $("cfdi\\:InformacionGlobal, InformacionGlobal").first();
  const $tfd = $("tfd\\:TimbreFiscalDigital, TimbreFiscalDigital").first();

  const uuid = attr($tfd, "UUID");
  if (!uuid) {
    throw new Error("El XML no contiene TimbreFiscalDigital (UUID). Verifica que sea un CFDI timbrado.");
  }

  const conceptos: ParsedCfdiConcepto[] = [];
  $("cfdi\\:Conceptos > cfdi\\:Concepto, Conceptos > Concepto").each((_, el) => {
    const $c = $(el);
    let ivaImporte = 0;
    $c.find("cfdi\\:Traslado, Traslado").each((__, tr) => {
      const $tr = $(tr);
      if (attr($tr, "Impuesto") === "002") {
        ivaImporte += Number(attr($tr, "Importe") || 0);
      }
    });

    conceptos.push({
      claveProdServ: attr($c, "ClaveProdServ") || "01010101",
      noIdentificacion: attr($c, "NoIdentificacion"),
      cantidad: Number(attr($c, "Cantidad") || 1),
      claveUnidad: attr($c, "ClaveUnidad") || "ACT",
      unidad: attr($c, "Unidad"),
      descripcion: attr($c, "Descripcion") || "Venta",
      valorUnitario: Number(attr($c, "ValorUnitario") || 0),
      importe: Number(attr($c, "Importe") || 0),
      ivaImporte: Number(ivaImporte.toFixed(2)),
    });
  });

  const $impuestosComp = $comp.children("cfdi\\:Impuestos, Impuestos").first();
  const totalIvaAttr = attr($impuestosComp, "TotalImpuestosTrasladados");
  const subTotal = Number(attr($comp, "SubTotal") || 0);
  const total = Number(attr($comp, "Total") || 0);
  const totalIva = totalIvaAttr
    ? Number(totalIvaAttr)
    : Number((total - subTotal).toFixed(2));

  const fechaTimbrado = attr($tfd, "FechaTimbrado") || attr($comp, "Fecha");
  const rfcProvCertif = attr($tfd, "RfcProvCertif") || "SAT970701NN3";
  const noCertificadoSat = attr($tfd, "NoCertificadoSAT");
  const selloCfd = attr($tfd, "SelloCFD") || attr($comp, "Sello");
  const selloSat = attr($tfd, "SelloSAT");
  const versionTfd = attr($tfd, "Version") || "1.1";

  const cadenaOriginal = `||${versionTfd}|${uuid}|${fechaTimbrado}|${rfcProvCertif}|${selloCfd}|${noCertificadoSat}||`;

  return {
    version: attr($comp, "Version") || "4.0",
    serie: attr($comp, "Serie") || "F",
    folio: attr($comp, "Folio") || "1",
    fecha: attr($comp, "Fecha"),
    formaPago: attr($comp, "FormaPago") || "03",
    metodoPago: attr($comp, "MetodoPago") || "PUE",
    moneda: attr($comp, "Moneda") || "MXN",
    tipoDeComprobante: attr($comp, "TipoDeComprobante") || "I",
    exportacion: attr($comp, "Exportacion") || "01",
    lugarExpedicion: attr($comp, "LugarExpedicion"),
    noCertificado: attr($comp, "NoCertificado"),
    subTotal,
    total,
    totalIva,
    emisor: {
      rfc: attr($emisor, "Rfc"),
      nombre: attr($emisor, "Nombre"),
      regimenFiscal: attr($emisor, "RegimenFiscal"),
    },
    receptor: {
      rfc: attr($receptor, "Rfc"),
      nombre: attr($receptor, "Nombre"),
      domicilioFiscalReceptor: attr($receptor, "DomicilioFiscalReceptor"),
      regimenFiscalReceptor: attr($receptor, "RegimenFiscalReceptor"),
      usoCfdi: attr($receptor, "UsoCFDI"),
    },
    informacionGlobal: $infoGlobal.length
      ? {
          periodicidad: attr($infoGlobal, "Periodicidad"),
          meses: attr($infoGlobal, "Meses"),
          anio: attr($infoGlobal, "Año") || attr($infoGlobal, "Anio"),
        }
      : null,
    conceptos,
    timbre: {
      uuid,
      fechaTimbrado,
      rfcProvCertif,
      noCertificadoSat,
      selloCfd,
      selloSat,
      cadenaOriginal,
    },
  };
}
