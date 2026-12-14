import { describe, it, expect } from "vitest";
import * as XLSX from "xlsx";
import { parseTikTokGlobalFile } from "../lib/parsers/tiktok-global-parser";

function buildTikTokWorkbookBuffer(rows: any[][]): Buffer {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, "OrderSKUList");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

describe("tiktok-global-parser (TikTok Shop OrderSKUList -> Factura Global)", () => {
  it("unifica filas por Order ID sin duplicar Order Amount, omite fila 2 de descripciones y desglosa IVA 16%", () => {
    const buffer = buildTikTokWorkbookBuffer([
      [
        "Order ID",
        "Order Status",
        "Order Substatus",
        "Cancelation/Return Type",
        "SKU Subtotal After Discount",
        "Order Amount",
        "Order Refund Amount",
        "Paid Time",
        "Payment Method",
      ],
      [
        "Platform unique order ID.",
        "Current order status.",
        "Current order substatus.",
        "Indicates whether the order was canceled or returned.",
        "Subtotal after discount.",
        "Order total amount paid by the buyer.",
        "Order total refund amount of all returned SKUs.",
        "Order payment time.",
        "Payment method.",
      ],
      // Pedido de 3 SKUs: Order Amount = MXN 891.01 repetido 3 veces (NO debe multiplicarse x3)
      [
        "587498168903304201",
        "Completado",
        "Completado",
        "",
        "MXN 268.83",
        "MXN 891.01",
        "",
        "11/30/2026 11:58:18 PM",
        "Tarjeta de crédito/débito",
      ],
      [
        "587498168903304201",
        "Completado",
        "Completado",
        "",
        "MXN 221.54",
        "MXN 891.01",
        "",
        "11/30/2026 11:58:18 PM",
        "Tarjeta de crédito/débito",
      ],
      [
        "587498168903304201",
        "Completado",
        "Completado",
        "",
        "MXN 400.64",
        "MXN 891.01",
        "",
        "11/30/2026 11:58:18 PM",
        "Tarjeta de crédito/débito",
      ],
      // Pedido con IVA exacto estilo ejemplo del usuario (MXN 530 -> 456.90 + 73.10)
      [
        "587498168903304999",
        "Enviado",
        "En tránsito",
        "",
        "MXN 530.00",
        "MXN 530.00",
        "",
        "11/15/2026 10:05:00 AM",
        "Mercado Pago",
      ],
    ]);

    const res = parseTikTokGlobalFile(buffer, "tiktok-nov.xlsx");

    expect(res.periodoSugerido).toEqual({ mes: "11", anio: "2026" });
    expect(res.pedidosValidos).toHaveLength(2);

    const p1 = res.pedidosValidos.find((p) => p.orderName === "587498168903304201")!;
    expect(p1.total).toBe(891.01);
    expect(p1.cantidad).toBe(3);
    expect(p1.fecha).toBe("30/11/2026");
    expect(p1.base).toBe(768.11);
    expect(p1.iva).toBe(122.9);

    const p2 = res.pedidosValidos.find((p) => p.orderName === "587498168903304999")!;
    expect(p2.total).toBe(530);
    expect(p2.base).toBe(456.9);
    expect(p2.iva).toBe(73.1);
  });

  it("excluye pedidos Cancelados, pedidos Completados con Return/Refund total y pedidos en $0.00", () => {
    const buffer = buildTikTokWorkbookBuffer([
      [
        "Order ID",
        "Order Status",
        "Cancelation/Return Type",
        "Order Amount",
        "Order Refund Amount",
        "Created Time",
        "Paid Time",
      ],
      [
        "Platform unique order ID.",
        "Current order status.",
        "",
        "Order total amount paid by the buyer.",
        "Order total refund amount of all returned SKUs.",
        "",
        "",
      ],
      ["587490000000000001", "Cancelado", "Cancel", "MXN 450.00", "MXN 450.00", "11/10/2026 09:00:00 AM", ""],
      ["587497368967087637", "Completado", "Return/Refund", "MXN 344.00", "MXN 344.00", "11/12/2026 10:00:00 AM", "11/12/2026 10:01:00 AM"],
      ["587496123108591091", "Completado", "", "MXN 0.00", "", "11/14/2026 12:00:00 PM", "11/14/2026 12:01:00 PM"],
      ["587499999999999999", "Completado", "", "MXN 1,160.00", "", "11/20/2026 01:00:00 PM", "11/20/2026 01:01:00 PM"],
      // Reembolso parcial en 2 de 3 SKUs: NO se excluye, se descuenta la suma de reembolsos (244.53 + 921.57 = 1166.10)
      ["587193273656313604", "Enviado", "", "MXN 1,874.04", "", "11/25/2026 01:00:00 PM", "11/25/2026 01:01:00 PM"],
      ["587193273656313604", "Enviado", "", "MXN 1,874.04", "MXN 244.53", "11/25/2026 01:00:00 PM", "11/25/2026 01:01:00 PM"],
      ["587193273656313604", "Enviado", "", "MXN 1,874.04", "MXN 921.57", "11/25/2026 01:00:00 PM", "11/25/2026 01:01:00 PM"],
    ]);

    const res = parseTikTokGlobalFile(buffer, "tiktok-filtros.xlsx");

    expect(res.pedidosValidos.map((p) => p.orderName)).toEqual([
      "587499999999999999",
      "587193273656313604",
    ]);
    expect(res.pedidosExcluidos.map((e) => e.orderName)).toEqual([
      "587490000000000001",
      "587497368967087637",
      "587496123108591091",
    ]);
    const partial = res.pedidosValidos.find((p) => p.orderName === "587193273656313604")!;
    expect(partial.total).toBe(707.94);
    expect(res.resumen.total).toBe(1867.94);
    expect(res.resumen.subtotal).toBe(1610.29);
    expect(res.resumen.iva).toBe(257.65);
  });
});
