import * as XLSX from "xlsx";
import { round2 } from "../tax/calculator";
import { ShopifyExcludedRow, ShopifyGlobalOrder, ShopifyGlobalParseResult } from "./shopify-global-parser";

function normalizeHeader(h: unknown): string {
  return String(h || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function parseTikTokMoney(val: unknown): number {
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  const cleaned = String(val ?? "")
    .replace(/mxn/gi, "")
    .replace(/[$,\s]/g, "")
    .trim();
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

/**
 * TikTok Shop exporta fechas en formato estadounidense MM/DD/YYYY HH:MM:SS AM/PM
 * (ej. "11/30/2026 11:58:18 PM"). Devuelve DD/MM/YYYY + mes/año para SAT.
 */
function parseTikTokDate(dateStr: unknown): {
  fechaDisplay: string;
  mes?: string;
  anio?: string;
} {
  const clean = String(dateStr ?? "").trim();
  if (!clean) return { fechaDisplay: "" };

  // MM/DD/YYYY ...
  const mdy = clean.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:\s+.*)?$/);
  if (mdy) {
    const mes = mdy[1].padStart(2, "0");
    const dia = mdy[2].padStart(2, "0");
    const anio = mdy[3];
    return {
      fechaDisplay: `${dia}/${mes}/${anio}`,
      mes,
      anio,
    };
  }

  // YYYY-MM-DD ...
  const ymd = clean.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:\s+.*)?$/);
  if (ymd) {
    const anio = ymd[1];
    const mes = ymd[2].padStart(2, "0");
    const dia = ymd[3].padStart(2, "0");
    return {
      fechaDisplay: `${dia}/${mes}/${anio}`,
      mes,
      anio,
    };
  }

  return { fechaDisplay: clean };
}

interface RawTikTokGroup {
  orderId: string;
  orderStatus: string;
  orderSubstatus: string;
  cancelReturnType: string;
  orderAmount: number;
  orderRefundAmount: number;
  fechaRaw: string;
  paymentMethod: string;
  skuRowCount: number;
}

/**
 * Parsea el archivo exportado de TikTok Shop (OrderSKUList en .xlsx, .xls o .csv)
 * para generar una Factura Global CFDI 4.0.
 *
 * Reglas:
 * - Omite la fila 2 si contiene descripciones de columnas ("Platform unique order ID.").
 * - Unifica todas las filas que comparten el mismo Order ID en una sola línea.
 * - Toma Order Amount una sola vez por Order ID (ya incluye total pagado por el pedido).
 * - Resta Order Refund Amount (para excluir pedidos con Return/Refund total aunque digan Completado).
 * - Excluye pedidos Cancelados y pedidos con importe neto <= 0.
 * - Desglosa IVA 16%: Subtotal = Total / 1.16, IVA = Total - Subtotal.
 */
export function parseTikTokGlobalFile(
  buffer: Buffer,
  fileName: string = "tiktokshop-export.xlsx"
): ShopifyGlobalParseResult {
  const isCsv = fileName.toLowerCase().endsWith(".csv");
  const workbook = isCsv
    ? XLSX.read(buffer.toString("utf-8").replace(/^\uFEFF/, ""), {
        type: "string",
        raw: true,
      })
    : XLSX.read(buffer, { type: "buffer", raw: false });

  const sheetName =
    workbook.SheetNames.find((n) => n.toLowerCase() === "orderskulist") ||
    workbook.SheetNames[0];

  if (!sheetName) {
    throw new Error("El archivo de TikTok Shop no contiene hojas de datos.");
  }

  const sheet = workbook.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json<any[]>(sheet, {
    header: 1,
    defval: "",
    raw: false,
  });

  if (!rows || rows.length < 2) {
    throw new Error("El archivo de TikTok Shop está vacío o no contiene pedidos.");
  }

  const headers = (rows[0] || []).map(normalizeHeader);
  const findCol = (candidates: string[]) =>
    headers.findIndex((h) => candidates.some((c) => h === c || h.startsWith(c)));

  const colOrderId = findCol(["order id", "id del pedido"]);
  const colOrderStatus = findCol(["order status", "estado del pedido"]);
  const colOrderSubstatus = findCol(["order substatus"]);
  const colCancelReturn = findCol(["cancelation/return type", "cancellation/return type"]);
  const colOrderAmount = findCol(["order amount"]);
  const colOrderRefund = findCol(["order refund amount"]);
  const colCreatedTime = findCol(["created time"]);
  const colPaidTime = findCol(["paid time"]);
  const colPaymentMethod = findCol(["payment method"]);

  if (colOrderId === -1 || colOrderAmount === -1) {
    throw new Error(
      "No se reconocieron las columnas de TikTok Shop ('Order ID' y 'Order Amount'). Verifica que sea el reporte de pedidos de TikTok Shop."
    );
  }

  const grouped = new Map<string, RawTikTokGroup>();
  let totalFilasLeidas = 0;

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!Array.isArray(row) || row.every((cell) => String(cell ?? "").trim() === "")) {
      continue;
    }

    const orderId = String(row[colOrderId] ?? "").trim();
    if (!orderId) continue;

    // Fila 2 en TikTok Shop suele traer descripciones ("Platform unique order ID.", etc.)
    const lowerId = orderId.toLowerCase();
    if (
      lowerId.includes("platform unique") ||
      lowerId.includes("order id") ||
      (colOrderStatus >= 0 && String(row[colOrderStatus] ?? "").toLowerCase().includes("current order status"))
    ) {
      continue;
    }

    totalFilasLeidas++;

    const orderStatus = colOrderStatus >= 0 ? String(row[colOrderStatus] ?? "").trim() : "";
    const orderSubstatus = colOrderSubstatus >= 0 ? String(row[colOrderSubstatus] ?? "").trim() : "";
    const cancelReturnType = colCancelReturn >= 0 ? String(row[colCancelReturn] ?? "").trim() : "";
    const orderAmount = parseTikTokMoney(row[colOrderAmount]);
    const orderRefundAmount = colOrderRefund >= 0 ? parseTikTokMoney(row[colOrderRefund]) : 0;
    const paidTime = colPaidTime >= 0 ? String(row[colPaidTime] ?? "").trim() : "";
    const createdTime = colCreatedTime >= 0 ? String(row[colCreatedTime] ?? "").trim() : "";
    const paymentMethod = colPaymentMethod >= 0 ? String(row[colPaymentMethod] ?? "").trim() : "";

    const existing = grouped.get(orderId);
    if (existing) {
      existing.skuRowCount += 1;
      if (orderAmount > existing.orderAmount) existing.orderAmount = orderAmount;
      if (orderRefundAmount > existing.orderRefundAmount) existing.orderRefundAmount = orderRefundAmount;
      if (!existing.orderStatus && orderStatus) existing.orderStatus = orderStatus;
      if (!existing.cancelReturnType && cancelReturnType) existing.cancelReturnType = cancelReturnType;
      if (!existing.fechaRaw && (paidTime || createdTime)) existing.fechaRaw = paidTime || createdTime;
      if (!existing.paymentMethod && paymentMethod) existing.paymentMethod = paymentMethod;
    } else {
      grouped.set(orderId, {
        orderId,
        orderStatus,
        orderSubstatus,
        cancelReturnType,
        orderAmount,
        orderRefundAmount,
        fechaRaw: paidTime || createdTime,
        paymentMethod,
        skuRowCount: 1,
      });
    }
  }

  const pedidosValidos: ShopifyGlobalOrder[] = [];
  const excluidos: ShopifyExcludedRow[] = [];
  const monthCounter = new Map<string, number>();
  const yearCounter = new Map<string, number>();

  for (const g of Array.from(grouped.values())) {
    const { fechaDisplay, mes, anio } = parseTikTokDate(g.fechaRaw);
    const statusNorm = normalizeHeader(g.orderStatus);
    const cancelReturnNorm = normalizeHeader(g.cancelReturnType);

    // 1. Excluir cancelados
    if (statusNorm.includes("cancelado") || statusNorm.includes("cancelled") || statusNorm.includes("canceled")) {
      excluidos.push({
        orderName: g.orderId,
        fecha: fechaDisplay,
        clienteNombre: g.orderStatus || "Cancelado",
        ventasTotales: round2(g.orderAmount),
        motivo: `Pedido cancelado (${g.orderStatus})`,
      });
      continue;
    }

    // 2. Descontar reembolso (si aplica Return/Refund aunque diga Completado)
    const netTotal = round2(g.orderAmount - g.orderRefundAmount);

    if (g.orderRefundAmount > 0 && netTotal <= 0) {
      excluidos.push({
        orderName: g.orderId,
        fecha: fechaDisplay,
        clienteNombre: g.cancelReturnType || g.orderStatus || "Reembolsado",
        ventasTotales: round2(g.orderAmount),
        motivo: `Devolución / Reembolso total (${g.cancelReturnType || "Return/Refund"})`,
      });
      continue;
    }

    // 3. Excluir $0.00
    if (netTotal <= 0) {
      excluidos.push({
        orderName: g.orderId,
        fecha: fechaDisplay,
        clienteNombre: g.orderStatus || "PÚBLICO EN GENERAL",
        ventasTotales: netTotal,
        motivo: "Importe $0.00 (el SAT no permite conceptos sin importe)",
      });
      continue;
    }

    if (mes) monthCounter.set(mes, (monthCounter.get(mes) || 0) + 1);
    if (anio) yearCounter.set(anio, (yearCounter.get(anio) || 0) + 1);

    const total = netTotal;
    const base = round2(total / 1.16);
    const iva = round2(total - base);

    pedidosValidos.push({
      orderName: g.orderId,
      orderId: g.orderId,
      fecha: fechaDisplay,
      isoMonth: mes,
      isoYear: anio,
      clienteNombre: g.paymentMethod ? `PÚBLICO EN GENERAL (${g.paymentMethod})` : "PÚBLICO EN GENERAL",
      clienteEmail: cancelReturnNorm.includes("return") ? "Reembolso parcial aplicado" : "",
      cantidad: g.skuRowCount,
      ventasTotales: total,
      ventasNetas: base,
      base,
      iva,
      total,
    });
  }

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
