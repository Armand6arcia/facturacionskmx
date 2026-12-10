import * as XLSX from "xlsx";
import { round2 } from "../tax/calculator";

export interface ShopifyGlobalOrder {
  orderName: string; // ej. "#1004"
  orderId?: string;
  fecha: string; // DD/MM/YYYY
  isoMonth?: string; // "01".."12"
  isoYear?: string; // "2026"
  clienteNombre: string;
  clienteEmail: string;
  cantidad: number;
  ventasTotales: number; // Total cobrado con IVA
  ventasNetas: number; // Referencia Shopify
  base: number; // Base desglosada (Total / 1.16)
  iva: number; // IVA desglosado (Total - Base)
  total: number; // Igual a ventasTotales redondeado a 2 decimales
}

export interface ShopifyExcludedRow {
  orderName: string;
  fecha: string;
  clienteNombre: string;
  ventasTotales: number;
  motivo: string;
}

export interface ShopifyGlobalParseResult {
  fileName: string;
  pedidosValidos: ShopifyGlobalOrder[];
  pedidosExcluidos: ShopifyExcludedRow[];
  periodoSugerido: {
    mes: string;
    anio: string;
  };
  resumen: {
    totalFilasLeidas: number;
    totalPedidosValidos: number;
    totalExcluidos: number;
    subtotal: number;
    iva: number;
    total: number;
  };
}

function normalizeHeader(h: unknown): string {
  return String(h || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function parseNumber(val: unknown): number {
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  const cleaned = String(val ?? "")
    .replace(/[$,\s]/g, "")
    .trim();
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function extractMonthYear(dateStr: string): { mes?: string; anio?: string } {
  const clean = String(dateStr || "").trim();
  // DD/MM/YYYY o DD-MM-YYYY
  const dmy = clean.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    return {
      mes: dmy[2].padStart(2, "0"),
      anio: dmy[3],
    };
  }
  // YYYY-MM-DD
  const ymd = clean.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (ymd) {
    return {
      mes: ymd[2].padStart(2, "0"),
      anio: ymd[1],
    };
  }
  return {};
}

/**
 * Parsea el archivo exportado de Shopify (CSV o Excel) para generar una Factura Global CFDI 4.0.
 */
export function parseShopifyGlobalFile(
  buffer: Buffer,
  fileName: string = "shopify-export.csv"
): ShopifyGlobalParseResult {
  const isCsv = fileName.toLowerCase().endsWith(".csv");
  const workbook = isCsv
    ? XLSX.read(buffer.toString("utf-8").replace(/^\uFEFF/, ""), {
        type: "string",
        raw: true,
      })
    : XLSX.read(buffer, { type: "buffer", raw: false });

  const sheetName = workbook.SheetNames[0];
  if (!sheetName) {
    throw new Error("El archivo no contiene hojas de datos.");
  }

  const sheet = workbook.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json<any[]>(sheet, {
    header: 1,
    defval: "",
    raw: false,
  });

  if (!rows || rows.length < 2) {
    throw new Error("El archivo está vacío o no contiene registros de pedidos.");
  }

  const headers = (rows[0] || []).map(normalizeHeader);

  const findCol = (candidates: string[]) =>
    headers.findIndex((h) => candidates.some((c) => h === c || h.startsWith(c)));

  const colOrderName = findCol(["nombre del pedido", "order name", "name", "pedido"]);
  const colOrderId = findCol(["id del pedido", "order id"]);
  const colDay = findCol(["dia", "day", "fecha", "date"]);
  const colClient = findCol(["nombre del cliente", "customer name", "cliente"]);
  const colEmail = findCol(["correo electronico del cliente", "customer email", "email", "correo"]);
  const colQty = findCol(["cantidad pedida", "quantity ordered", "cantidad"]);
  const colTotalSales = findCol(["ventas totales", "total sales", "total"]);
  const colNetSales = findCol(["ventas netas", "net sales"]);
  const colOrders = findCol(["pedidos", "orders"]);

  if (colOrderName === -1 || colTotalSales === -1) {
    throw new Error(
      "No se reconocieron las columnas de Shopify ('Nombre del pedido' y 'Ventas totales'). Verifica que sea el reporte de ventas de Shopify."
    );
  }

  const groupedValid = new Map<string, ShopifyGlobalOrder>();
  const excluidos: ShopifyExcludedRow[] = [];
  const monthCounter = new Map<string, number>();
  const yearCounter = new Map<string, number>();

  let totalFilasLeidas = 0;

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!Array.isArray(row) || row.every((cell) => String(cell ?? "").trim() === "")) {
      continue;
    }

    totalFilasLeidas++;

    const orderName = String(row[colOrderName] ?? "").trim();
    const orderId = colOrderId >= 0 ? String(row[colOrderId] ?? "").trim() : undefined;
    const fecha = colDay >= 0 ? String(row[colDay] ?? "").trim() : "";
    const clienteNombre = colClient >= 0 ? String(row[colClient] ?? "").trim() : "";
    const clienteEmail = colEmail >= 0 ? String(row[colEmail] ?? "").trim() : "";
    const cantidad = colQty >= 0 ? parseNumber(row[colQty]) : 1;
    const ventasTotales = parseNumber(row[colTotalSales]);
    const ventasNetas = colNetSales >= 0 ? parseNumber(row[colNetSales]) : 0;
    const pedidosCount = colOrders >= 0 ? parseNumber(row[colOrders]) : 1;

    // 1. Filas vacías de días sin ventas
    if (!orderName) {
      continue;
    }

    // 2. Filas comparativas del periodo anterior sin venta actual
    if (pedidosCount <= 0 && ventasTotales <= 0) {
      excluidos.push({
        orderName,
        fecha,
        clienteNombre,
        ventasTotales,
        motivo: "Comparativa de periodo anterior / sin venta en el mes",
      });
      continue;
    }

    // 3. Pedidos en $0.00 (no facturables ante el SAT)
    if (ventasTotales <= 0) {
      excluidos.push({
        orderName,
        fecha,
        clienteNombre,
        ventasTotales,
        motivo: "Importe $0.00 (el SAT no permite conceptos sin importe)",
      });
      continue;
    }

    const { mes, anio } = extractMonthYear(fecha);
    if (mes) monthCounter.set(mes, (monthCounter.get(mes) || 0) + 1);
    if (anio) yearCounter.set(anio, (yearCounter.get(anio) || 0) + 1);

    const existing = groupedValid.get(orderName);
    if (existing) {
      const nuevoTotal = round2(existing.total + ventasTotales);
      const nuevaBase = round2(nuevoTotal / 1.16);
      const nuevoIva = round2(nuevoTotal - nuevaBase);
      existing.cantidad += cantidad;
      existing.ventasTotales = nuevoTotal;
      existing.ventasNetas = round2(existing.ventasNetas + ventasNetas);
      existing.total = nuevoTotal;
      existing.base = nuevaBase;
      existing.iva = nuevoIva;
    } else {
      const total = round2(ventasTotales);
      const base = round2(total / 1.16);
      const iva = round2(total - base);

      groupedValid.set(orderName, {
        orderName,
        orderId,
        fecha,
        isoMonth: mes,
        isoYear: anio,
        clienteNombre: clienteNombre || "PÚBLICO EN GENERAL",
        clienteEmail,
        cantidad: cantidad > 0 ? cantidad : 1,
        ventasTotales: total,
        ventasNetas: round2(ventasNetas),
        base,
        iva,
        total,
      });
    }
  }

  const pedidosValidos = Array.from(groupedValid.values());

  // Determinar mes y año predominante del archivo
  const pickTop = (map: Map<string, number>, fallback: string) => {
    let best = fallback;
    let bestCount = -1;
    for (const [k, v] of Array.from(map.entries())) {
      if (v > bestCount) {
        best = k;
        bestCount = v;
      }
    }
    return best;
  };

  const now = new Date();
  const mesSugerido = pickTop(monthCounter, String(now.getMonth() + 1).padStart(2, "0"));
  const anioSugerido = pickTop(yearCounter, String(now.getFullYear()));

  const subtotal = round2(pedidosValidos.reduce((acc, p) => acc + p.base, 0));
  const iva = round2(pedidosValidos.reduce((acc, p) => acc + p.iva, 0));
  const total = round2(pedidosValidos.reduce((acc, p) => acc + p.total, 0));

  return {
    fileName,
    pedidosValidos,
    pedidosExcluidos: excluidos,
    periodoSugerido: {
      mes: mesSugerido,
      anio: anioSugerido,
    },
    resumen: {
      totalFilasLeidas,
      totalPedidosValidos: pedidosValidos.length,
      totalExcluidos: excluidos.length,
      subtotal,
      iva,
      total,
    },
  };
}
