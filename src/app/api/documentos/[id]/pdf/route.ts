import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { FacturaComPacClient } from "@/lib/pac/factura-com";
import { generateCfdiPdfFromXml } from "@/lib/pdf/cfdi-pdf-generator";

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const doc = await prisma.documento.findUnique({
      where: { id: params.id },
      include: { timbre: true, empresa: true },
    });

    if (!doc || !doc.timbre) {
      return NextResponse.json(
        { error: "El documento no cuenta con CFDI timbrado." },
        { status: 404 }
      );
    }

    const sourceParam = req.nextUrl.searchParams.get("source");
    const isTikTokGlobal =
      doc.formatoOrigen === "TIKTOK_GLOBAL" ||
      doc.formatoOrigen === "XML_SYNC_GLOBAL" ||
      (typeof doc.infoGlobal === "string" && doc.infoGlobal.includes("TIKTOK_MENUDEO"));
    const preferLocal = sourceParam === "local" || isTikTokGlobal;

    if (preferLocal && doc.timbre.xmlContent) {
      const pdfBuffer = await generateCfdiPdfFromXml(doc.timbre.xmlContent);
      const filename = `Factura_${doc.serie || "F"}_${doc.folio || "1"}_${doc.timbre.uuid}.pdf`;
      return new NextResponse(new Uint8Array(pdfBuffer), {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${filename}"`,
        },
      });
    }

    const apiKey = doc.empresa?.apiKey || process.env.FACTURA_COM_API_KEY || process.env.FACTURACOM_API_KEY;
    const secretKey = doc.empresa?.secretKey || process.env.FACTURA_COM_SECRET_KEY || process.env.FACTURACOM_SECRET_KEY;
    const environment = doc.empresa?.ambiente || process.env.FACTURA_COM_ENVIRONMENT;
    const hasFacturaKeys = Boolean(apiKey && secretKey);

    if (hasFacturaKeys && doc.timbre.uuid && sourceParam !== "local") {
      try {
        const client = new FacturaComPacClient({ apiKey, secretKey, environment });
        const pdfData = await client.obtenerPdf(doc.timbre.uuid);

        if (pdfData.startsWith("http")) {
          return NextResponse.redirect(pdfData);
        }

        const buffer = Buffer.from(pdfData, "base64");
        const filename = `Factura_${doc.serie || "F"}_${doc.folio || "1"}_${doc.timbre.uuid}.pdf`;

        return new NextResponse(buffer, {
          status: 200,
          headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition": `attachment; filename="${filename}"`,
          },
        });
      } catch (pacErr: any) {
        console.warn("Factura.com PDF direct fetch fallback:", pacErr.message);
        if (isTikTokGlobal && doc.timbre.xmlContent) {
          const pdfBuffer = await generateCfdiPdfFromXml(doc.timbre.xmlContent);
          const filename = `Factura_${doc.serie || "F"}_${doc.folio || "1"}_${doc.timbre.uuid}.pdf`;
          return new NextResponse(new Uint8Array(pdfBuffer), {
            status: 200,
            headers: {
              "Content-Type": "application/pdf",
              "Content-Disposition": `attachment; filename="${filename}"`,
            },
          });
        }
      }
    }

    // Si es demo o no se pudo descargar directo de la API externa, redirigir a la vista web pública
    const forwardedHost = req.headers.get("x-forwarded-host") || req.headers.get("host");
    const forwardedProto = req.headers.get("x-forwarded-proto") || "https";
    const publicTarget = forwardedHost
      ? `${forwardedProto}://${forwardedHost}/factura/${doc.id}`
      : new URL(`/factura/${doc.id}`, req.url).toString();

    return NextResponse.redirect(publicTarget);
  } catch (error: any) {
    console.error("Error al obtener PDF:", error);
    return NextResponse.json(
      { error: error?.message || "Error al obtener PDF" },
      { status: 500 }
    );
  }
}

