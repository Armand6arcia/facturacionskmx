import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureTablesExist } from "@/lib/db-init";
import { getPacClient } from "@/lib/pac/factory";
import { CfdiPayload } from "@/lib/pac/pac-interface";
import { getMexicoDateParts, resolveCfdiEmissionDate } from "@/lib/date/cfdi-date";
import { round2 } from "@/lib/tax/calculator";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  let tempDocId: string | null = null;

  try {
    await ensureTablesExist();

    const body = await req.json();
    const {
      pedidos,
      periodicidad = "04",
      meses,
      año,
      formaPago = "04",
      fechaEmision,
      empresaId: bodyEmpresaId,
      simularFalla = false,
    } = body;

    if (!Array.isArray(pedidos) || pedidos.length === 0) {
      return NextResponse.json(
        { error: "Debes seleccionar al menos un pedido válido para emitir la Factura Global." },
        { status: 400 }
      );
    }

    // 1. Resolver empresa activa
    const targetEmpresaId =
      bodyEmpresaId || req.cookies.get("sk_active_empresa_id")?.value;
    let empresa = null;
    if (targetEmpresaId) {
      empresa = await prisma.empresa.findUnique({ where: { id: targetEmpresaId } });
    }
    if (!empresa) {
      empresa = await prisma.empresa.findFirst({ where: { activa: true }, orderBy: { createdAt: "asc" } });
    }

    const emisorRfc = (empresa?.rfc || process.env.EMISOR_RFC || "SMX250408I48").trim().toUpperCase();
    const emisorNombre = (empresa?.razonSocial || empresa?.nombreCorto || process.env.EMISOR_NOMBRE || "STYLEKOREAN MX").trim();
    const emisorRegimen = (empresa?.regimenFiscal || process.env.EMISOR_REGIMEN || "601").trim();
    const emisorCp = (empresa?.codigoPostal || process.env.EMISOR_CP || "54090").trim();
    const serie = (empresa?.serie || process.env.EMISOR_SERIE || "F").trim();

    // 2. Validar fecha de emisión (hoy o hasta 72h atrás)
    const resolvedFecha = resolveCfdiEmissionDate(fechaEmision || new Date());
    if (resolvedFecha.error) {
      return NextResponse.json({ error: resolvedFecha.error }, { status: 400 });
    }

    const fechaParts = getMexicoDateParts(resolvedFecha.dateObj);
    const mesFinal = String(meses || fechaParts.month).padStart(2, "0");
    const anioFinal = Number(año || fechaParts.year);
    const periodicidadFinal = String(periodicidad || "04").padStart(2, "0");

    // 3. Normalizar partidas por cada ticket/pedido
    const conceptosNormalizados = pedidos
      .filter((p: any) => Number(p.total) > 0)
      .map((p: any) => {
        const total = round2(Number(p.total));
        const base = round2(total / 1.16);
        const iva = round2(total - base);
        const orderName = String(p.orderName || "").trim();

        return {
          orderName,
          base,
          iva,
          total,
        };
      });

    if (conceptosNormalizados.length === 0) {
      return NextResponse.json(
        { error: "Ninguno de los pedidos seleccionados tiene un importe mayor a $0.00." },
        { status: 400 }
      );
    }

    const subtotal = round2(conceptosNormalizados.reduce((acc, c) => acc + c.base, 0));
    const ivaTotal = round2(conceptosNormalizados.reduce((acc, c) => acc + c.iva, 0));
    const total = round2(conceptosNormalizados.reduce((acc, c) => acc + c.total, 0));

    const docNumber = `GLOBAL-${anioFinal}${mesFinal}-${Date.now().toString().slice(-6)}`;
    const fileHash = `shopify-global-${anioFinal}-${mesFinal}-${Date.now()}`;

    const isMassive = conceptosNormalizados.length > 400 || Boolean(body.asyncMode);

    // 4. Crear documento en base de datos (sin nested create de items para soportar miles de partidas)
    const doc = await prisma.documento.create({
      data: {
        empresaId: empresa?.id || null,
        docNumber,
        fileHash,
        formatoOrigen: body.canal === "tiktok" ? "TIKTOK_GLOBAL" : "SHOPIFY_GLOBAL",
        tipoFactura: "GLOBAL_NACIONAL",
        estado: isMassive ? "TIMBRANDO" : "BORRADOR",
        fechaEmision: resolvedFecha.dateObj,
        serie,
        rfcReceptor: "XAXX010101000",
        nombreReceptor: "PUBLICO EN GENERAL",
        regimenReceptor: "616",
        cpReceptor: emisorCp,
        usoCfdi: "S01",
        formaPago: String(formaPago || "04"),
        metodoPago: "PUE",
        infoGlobal: JSON.stringify({
          periodicidad: periodicidadFinal,
          meses: mesFinal,
          año: anioFinal,
          origen: body.canal === "tiktok" ? "TIKTOK_MENUDEO" : "SHOPIFY_MENUDEO",
          totalPedidos: conceptosNormalizados.length,
        }),
        subtotal,
        iva: ivaTotal,
        total,
        totalPiezas: conceptosNormalizados.length,
        pesoTotalKg: 0,
      },
    });
    tempDocId = doc.id;

    // Insertar partidas en bloques para evitar timeouts con 9,000+ pedidos
    const itemsData = conceptosNormalizados.map((c) => ({
      documentoId: doc.id,
      sku: c.orderName,
      descripcion: "Venta",
      cantidad: 1,
      precioUnitario: c.base,
      base: c.base,
      iva: c.iva,
      importe: c.total,
      claveProdServ: "01010101",
      claveUnidad: "ACT",
    }));

    const CHUNK_SIZE = 1000;
    for (let i = 0; i < itemsData.length; i += CHUNK_SIZE) {
      await prisma.documentoItem.createMany({
        data: itemsData.slice(i, i + CHUNK_SIZE),
      });
    }

    // 5. Timbrar con PAC de la empresa activa
    const pac = getPacClient(
      empresa
        ? {
            apiKey: empresa.apiKey,
            secretKey: empresa.secretKey,
            environment: empresa.ambiente,
          }
        : undefined
    );

    const payload: CfdiPayload = {
      serie,
      folio: doc.folio,
      docNumber,
      numOrder: docNumber,
      fecha: resolvedFecha.fecha,
      fechaFromApi: resolvedFecha.fechaFromApi,
      formaPago: String(formaPago || "04"),
      metodoPago: "PUE",
      moneda: "MXN",
      tipoDeComprobante: "I",
      exportacion: "01",
      lugarExpedicion: emisorCp,
      subtotal,
      total,
      totalIva: ivaTotal,
      emisor: {
        rfc: emisorRfc,
        nombre: emisorNombre,
        regimenFiscal: emisorRegimen,
      },
      receptor: {
        rfc: "XAXX010101000",
        nombre: "PUBLICO EN GENERAL",
        domicilioFiscalReceptor: emisorCp,
        regimenFiscalReceptor: "616",
        usoCfdi: "S01",
      },
      informacionGlobal: {
        periodicidad: periodicidadFinal,
        meses: mesFinal,
        año: anioFinal,
      },
      conceptos: conceptosNormalizados.map((c) => ({
        claveProdServ: "01010101",
        noIdentificacion: c.orderName,
        cantidad: 1,
        claveUnidad: "ACT",
        unidad: "Actividad",
        descripcion: "Venta",
        valorUnitario: c.base,
        importe: c.base,
        objetoImp: "02",
        iva: c.iva,
      })),
    };

    const runTimbrado = async () => {
      const result = await pac.timbrar(payload, { simularFalla });

      if (!result.success) {
        if (isMassive) {
          await prisma.documento.update({
            where: { id: doc.id },
            data: {
              estado: "ERROR",
              infoGlobal: JSON.stringify({
                periodicidad: periodicidadFinal,
                meses: mesFinal,
                año: anioFinal,
                origen: body.canal === "tiktok" ? "TIKTOK_MENUDEO" : "SHOPIFY_MENUDEO",
                totalPedidos: conceptosNormalizados.length,
                errorMessage: result.errorMessage || "Error al timbrar Factura Global con Factura.com.",
              }),
            },
          });
          await prisma.bitacoraEvento.create({
            data: {
              documentoId: doc.id,
              tipo: "ERROR_PAC",
              descripcion: result.errorMessage || "Error al timbrar Factura Global con Factura.com.",
            },
          });
          return null;
        }
        return { error: result.errorMessage || "Error al timbrar Factura Global con Factura.com.", errorCode: result.errorCode };
      }

      const timbre = await prisma.timbreFiscal.create({
        data: {
          documentoId: doc.id,
          uuid: result.uuid!,
          fechaTimbrado: new Date(result.fechaTimbrado!),
          noCertificadoSat: result.noCertificadoSat!,
          selloCfd: result.selloCfd!,
          selloSat: result.selloSat!,
          cadenaOriginal: result.cadenaOriginal!,
          xmlContent: result.xmlContent!,
          estado: "VIGENTE",
        },
      });

      await prisma.documento.update({
        where: { id: doc.id },
        data: { estado: "TIMBRADO" },
      });

      await prisma.bitacoraEvento.create({
        data: {
          documentoId: doc.id,
          tipo: "TIMBRADO",
          descripcion: `Factura Global (${mesFinal}/${anioFinal}, ${conceptosNormalizados.length} pedidos) timbrada con UUID: ${timbre.uuid}.`,
          detalles: JSON.stringify({
            uuid: timbre.uuid,
            total,
            mes: mesFinal,
            anio: anioFinal,
            pedidos: conceptosNormalizados.length,
          }),
        },
      });

      return { timbre };
    };

    if (isMassive) {
      tempDocId = null; // No eliminar borrador en catch si ya quedó en proceso
      void runTimbrado().catch(async (err) => {
        console.error("Error en timbrado global asíncrono:", err);
        try {
          await prisma.documento.update({
            where: { id: doc.id },
            data: {
              estado: "ERROR",
              infoGlobal: JSON.stringify({
                periodicidad: periodicidadFinal,
                meses: mesFinal,
                año: anioFinal,
                totalPedidos: conceptosNormalizados.length,
                errorMessage: err?.message || "Error inesperado al timbrar en segundo plano.",
              }),
            },
          });
        } catch {}
      });

      return NextResponse.json(
        {
          success: true,
          async: true,
          documentoId: doc.id,
          docNumber,
        },
        { status: 202 }
      );
    }

    const syncOutcome = await runTimbrado();

    if (syncOutcome && "error" in syncOutcome) {
      await prisma.documentoItem.deleteMany({ where: { documentoId: doc.id } });
      await prisma.documento.delete({ where: { id: doc.id } });
      tempDocId = null;

      return NextResponse.json(
        {
          error: syncOutcome.error,
          errorCode: syncOutcome.errorCode,
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      documentoId: doc.id,
      uuid: syncOutcome!.timbre.uuid,
      timbre: syncOutcome!.timbre,
    });
  } catch (error: any) {
    console.error("Error en /api/global-shopify/timbrar:", error);
    if (tempDocId) {
      try {
        await prisma.documentoItem.deleteMany({ where: { documentoId: tempDocId } });
        await prisma.documento.delete({ where: { id: tempDocId } });
      } catch {}
    }
    return NextResponse.json(
      { error: error?.message || "Error al timbrar la Factura Global." },
      { status: 500 }
    );
  }
}
