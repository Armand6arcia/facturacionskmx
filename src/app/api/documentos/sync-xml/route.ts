import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureTablesExist } from "@/lib/db-init";
import { FacturaComPacClient } from "@/lib/pac/factura-com";
import { parseCfdiXml } from "@/lib/parsers/cfdi-xml-parser";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    await ensureTablesExist();

    let xmlContent = "";
    let uuidOrUid = "";
    let targetEmpresaId = req.cookies.get("sk_active_empresa_id")?.value || "";

    const contentType = req.headers.get("content-type") || "";
    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const file = formData.get("file") as File | null;
      uuidOrUid = String(formData.get("uuidOrUid") || "").trim();
      const empForm = String(formData.get("empresaId") || "").trim();
      if (empForm) targetEmpresaId = empForm;

      if (file) {
        xmlContent = await file.text();
      }
    } else {
      const body = await req.json();
      xmlContent = String(body.xmlContent || "").trim();
      uuidOrUid = String(body.uuidOrUid || "").trim();
      if (body.empresaId) targetEmpresaId = String(body.empresaId).trim();
    }

    let empresa = null;
    if (targetEmpresaId) {
      empresa = await prisma.empresa.findUnique({ where: { id: targetEmpresaId } });
    }
    if (!empresa) {
      empresa = await prisma.empresa.findFirst({ where: { activa: true }, orderBy: { createdAt: "asc" } });
    }

    if (!xmlContent) {
      if (!uuidOrUid) {
        return NextResponse.json(
          { error: "Proporciona el UUID/UID de Factura.com o sube el archivo .xml." },
          { status: 400 }
        );
      }

      const apiKey = empresa?.apiKey || process.env.FACTURA_COM_API_KEY;
      const secretKey = empresa?.secretKey || process.env.FACTURA_COM_SECRET_KEY;
      const environment = empresa?.ambiente || process.env.FACTURA_COM_ENVIRONMENT;

      if (!apiKey || !secretKey) {
        return NextResponse.json(
          { error: "La empresa activa no tiene API Keys de Factura.com configuradas." },
          { status: 400 }
        );
      }

      const pac = new FacturaComPacClient({ apiKey, secretKey, environment });
      xmlContent = await pac.obtenerXml(uuidOrUid);
    }

    const parsed = parseCfdiXml(xmlContent);

    // Verificar si ya existe en el sistema por UUID
    const existingTimbre = await prisma.timbreFiscal.findUnique({
      where: { uuid: parsed.timbre.uuid },
      select: { documentoId: true },
    });

    if (existingTimbre) {
      return NextResponse.json({
        success: true,
        alreadyExists: true,
        documentoId: existingTimbre.documentoId,
        uuid: parsed.timbre.uuid,
        message: "Este CFDI ya estaba sincronizado en el sistema.",
      });
    }

    // Buscar empresa coincidente por RFC emisor del XML si aplica
    if (parsed.emisor.rfc && (!empresa || empresa.rfc.toUpperCase() !== parsed.emisor.rfc.toUpperCase())) {
      const matchedEmpresa = await prisma.empresa.findFirst({
        where: { rfc: parsed.emisor.rfc.toUpperCase() },
      });
      if (matchedEmpresa) empresa = matchedEmpresa;
    }

    const isGlobal = Boolean(parsed.informacionGlobal);
    const tipoFactura = isGlobal
      ? parsed.receptor.rfc === "XEXX010101000"
        ? "GLOBAL_EXTRANJERO"
        : "GLOBAL_NACIONAL"
      : "CLIENTE";

    const docNumber = isGlobal
      ? `GLOBAL-${parsed.informacionGlobal!.anio}${parsed.informacionGlobal!.meses}-SYNC-${parsed.folio}`
      : `SYNC-${parsed.serie}-${parsed.folio}-${parsed.timbre.uuid.slice(0, 6).toUpperCase()}`;

    const parsedDate = new Date(parsed.fecha || parsed.timbre.fechaTimbrado);
    const fechaEmision = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;

    const doc = await prisma.documento.create({
      data: {
        empresaId: empresa?.id || null,
        docNumber,
        fileHash: `xml-sync-${parsed.timbre.uuid}`,
        formatoOrigen: isGlobal ? "XML_SYNC_GLOBAL" : "XML_SYNC",
        tipoFactura,
        estado: "TIMBRADO",
        fechaEmision,
        serie: parsed.serie || "F",
        folio: Number.parseInt(parsed.folio, 10) || 1,
        rfcReceptor: parsed.receptor.rfc || "XAXX010101000",
        nombreReceptor: parsed.receptor.nombre || "PUBLICO EN GENERAL",
        regimenReceptor: parsed.receptor.regimenFiscalReceptor || "616",
        cpReceptor: parsed.receptor.domicilioFiscalReceptor || parsed.lugarExpedicion || "54090",
        usoCfdi: parsed.receptor.usoCfdi || "S01",
        formaPago: parsed.formaPago || "31",
        metodoPago: parsed.metodoPago || "PUE",
        infoGlobal: parsed.informacionGlobal
          ? JSON.stringify({
              periodicidad: parsed.informacionGlobal.periodicidad,
              meses: parsed.informacionGlobal.meses,
              año: Number(parsed.informacionGlobal.anio),
              origen: "XML_SYNC",
              totalPedidos: parsed.conceptos.length,
            })
          : null,
        subtotal: parsed.subTotal,
        iva: parsed.totalIva,
        total: parsed.total,
        totalPiezas: parsed.conceptos.length,
        pesoTotalKg: 0,
      },
    });

    if (parsed.conceptos.length > 0) {
      const itemsData = parsed.conceptos.map((c, idx) => ({
        documentoId: doc.id,
        sku: c.noIdentificacion || `CONCEPTO-${idx + 1}`,
        descripcion: c.descripcion || "Venta",
        cantidad: c.cantidad || 1,
        precioUnitario: c.valorUnitario || c.importe,
        base: c.importe,
        iva: c.ivaImporte,
        importe: Number((c.importe + c.ivaImporte).toFixed(2)),
        claveProdServ: c.claveProdServ || "01010101",
        claveUnidad: c.claveUnidad || "ACT",
      }));

      const CHUNK_SIZE = 1000;
      for (let i = 0; i < itemsData.length; i += CHUNK_SIZE) {
        await prisma.documentoItem.createMany({
          data: itemsData.slice(i, i + CHUNK_SIZE),
        });
      }
    }

    const timbradoDate = new Date(parsed.timbre.fechaTimbrado);
    await prisma.timbreFiscal.create({
      data: {
        documentoId: doc.id,
        uuid: parsed.timbre.uuid,
        fechaTimbrado: Number.isNaN(timbradoDate.getTime()) ? new Date() : timbradoDate,
        noCertificadoSat: parsed.timbre.noCertificadoSat || "00001000000504465028",
        selloCfd: parsed.timbre.selloCfd,
        selloSat: parsed.timbre.selloSat,
        cadenaOriginal: parsed.timbre.cadenaOriginal,
        xmlContent,
        estado: "VIGENTE",
      },
    });

    await prisma.bitacoraEvento.create({
      data: {
        documentoId: doc.id,
        tipo: "TIMBRADO",
        descripcion: `CFDI sincronizado desde XML (UUID: ${parsed.timbre.uuid}, ${parsed.conceptos.length} conceptos).`,
        detalles: JSON.stringify({
          uuid: parsed.timbre.uuid,
          total: parsed.total,
          conceptos: parsed.conceptos.length,
          origen: "XML_SYNC",
        }),
      },
    });

    return NextResponse.json({
      success: true,
      alreadyExists: false,
      documentoId: doc.id,
      uuid: parsed.timbre.uuid,
      total: parsed.total,
      conceptos: parsed.conceptos.length,
    });
  } catch (error: any) {
    console.error("Error en /api/documentos/sync-xml:", error);
    return NextResponse.json(
      { error: error?.message || "No se pudo sincronizar el XML." },
      { status: 500 }
    );
  }
}
