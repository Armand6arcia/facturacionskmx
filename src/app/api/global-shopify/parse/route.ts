import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureTablesExist } from "@/lib/db-init";
import { parseShopifyGlobalFile } from "@/lib/parsers/shopify-global-parser";
import { parseTikTokGlobalFile } from "@/lib/parsers/tiktok-global-parser";

export const dynamic = "force-dynamic";

function normalizeOrderKey(val: string): string {
  return val.trim().replace(/^#/, "").toUpperCase();
}

export async function POST(req: NextRequest) {
  try {
    await ensureTablesExist();

    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    const canal = String(formData.get("canal") || "shopify").toLowerCase();
    const empresaIdParam =
      (formData.get("empresaId") as string) ||
      req.cookies.get("sk_active_empresa_id")?.value;

    if (!file) {
      return NextResponse.json(
        { error: "No se proporcionó ningún archivo." },
        { status: 400 }
      );
    }

    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".csv") && !lower.endsWith(".xls") && !lower.endsWith(".xlsx")) {
      return NextResponse.json(
        { error: "El archivo debe ser CSV o Excel (.csv, .xls, .xlsx)." },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const parsed =
      canal === "tiktok"
        ? parseTikTokGlobalFile(buffer, file.name)
        : parseShopifyGlobalFile(buffer, file.name);

    // Buscar pedidos ya timbrados previamente en el sistema para evitar duplicar ingresos
    let empresa = null;
    if (empresaIdParam) {
      empresa = await prisma.empresa.findUnique({ where: { id: empresaIdParam } });
    }
    if (!empresa) {
      empresa = await prisma.empresa.findFirst({ where: { activa: true }, orderBy: { createdAt: "asc" } });
    }

    const stampedDocs = await prisma.documento.findMany({
      where: {
        estado: "TIMBRADO",
        ...(empresa ? { empresaId: empresa.id } : {}),
      },
      select: {
        docNumber: true,
        items: {
          select: { sku: true },
        },
      },
    });

    const stampedOrderKeys = new Set<string>();
    for (const d of stampedDocs) {
      if (d.docNumber) stampedOrderKeys.add(normalizeOrderKey(d.docNumber));
      for (const it of d.items) {
        if (it.sku && /^#?\d+/.test(it.sku.trim())) {
          stampedOrderKeys.add(normalizeOrderKey(it.sku));
        }
      }
    }

    const pedidosValidos: any[] = [];
    const pedidosExcluidos = [...parsed.pedidosExcluidos];

    for (const p of parsed.pedidosValidos) {
      const key = normalizeOrderKey(p.orderName);
      if (stampedOrderKeys.has(key)) {
        pedidosExcluidos.push({
          orderName: p.orderName,
          fecha: p.fecha,
          clienteNombre: p.clienteNombre,
          ventasTotales: p.ventasTotales,
          motivo: "Ya cuenta con factura timbrada en el sistema",
        });
      } else {
        pedidosValidos.push({ ...p, seleccionado: true });
      }
    }

    return NextResponse.json({
      success: true,
      fileName: parsed.fileName,
      pedidosValidos,
      pedidosExcluidos,
      periodoSugerido: parsed.periodoSugerido,
      resumen: {
        totalFilasLeidas: parsed.resumen.totalFilasLeidas,
        totalPedidosValidos: pedidosValidos.length,
        totalExcluidos: pedidosExcluidos.length,
        subtotal: Number(pedidosValidos.reduce((s, p) => s + p.base, 0).toFixed(2)),
        iva: Number(pedidosValidos.reduce((s, p) => s + p.iva, 0).toFixed(2)),
        total: Number(pedidosValidos.reduce((s, p) => s + p.total, 0).toFixed(2)),
      },
    });
  } catch (error: any) {
    console.error("Error en /api/global-shopify/parse:", error);
    return NextResponse.json(
      { error: error?.message || "No se pudo leer el archivo de Shopify." },
      { status: 422 }
    );
  }
}
