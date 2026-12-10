import { describe, it, expect, vi, beforeEach } from "vitest";
import { parseShopifyGlobalFile } from "../lib/parsers/shopify-global-parser";
import { FacturaComPacClient } from "../lib/pac/factura-com";
import { CfdiPayload } from "../lib/pac/pac-interface";

const SAMPLE_SHOPIFY_CSV = `Nombre del pedido,ID del pedido,Día,Nombre del cliente,Correo electrónico del cliente,Cantidad pedida,Ventas totales,Ventas netas,Pedidos,Day (previous_period),Quantity ordered (previous_period),Total sales (previous_period),Net sales (previous_period),Orders (previous_period)
,,01/11/2026,,,0,0,0,0,02/10/2026,0,0,0,0
#1004,7.05688E+12,12/11/2026,Lissete Cuevas,jazivecue@gmail.com,3,803,692.24,1,13/10/2026,0,0,0,0
#1005,7.05947E+12,13/11/2026,Jiunnery Ximena Sanchez Alarcon,jiuxime22@gmail.com,3,740.1,638.02,1,14/10/2026,0,0,0,0
#1007,7.07182E+12,19/11/2026,Joana Ramirez,jr3607431@gmail.com,1,429,266.38,1,20/10/2026,0,0,0,0
#1001,7.01858E+12,22/11/2026,Reyna Renteria,rjra1811@gmail.com,0,0,0,0,23/10/2026,12,120,0,1
#1023,7.08818E+12,26/11/2026,Minsoo Kim,mmsk@siliconii.net,3,0,0,1,27/10/2026,0,0,0,0
#1049,7.10252E+12,30/11/2026,Montserrat Bueno Gutierrez,mbdenkonce@gmail.com,5,759,654.31,1,31/10/2026,0,0,0,0
`;

describe("shopify-global-parser (Menudeo Shopify -> Factura Global)", () => {
  it("limpia días vacíos, comparativas anteriores (#1001) y pedidos en $0.00 (#1023)", () => {
    const res = parseShopifyGlobalFile(Buffer.from(SAMPLE_SHOPIFY_CSV, "utf-8"), "noviembre.csv");

    expect(res.periodoSugerido).toEqual({ mes: "11", anio: "2026" });
    expect(res.pedidosValidos.map((p) => p.orderName)).toEqual([
      "#1004",
      "#1005",
      "#1007",
      "#1049",
    ]);
    expect(res.pedidosExcluidos.map((e) => e.orderName)).toEqual(["#1001", "#1023"]);
  });

  it("desglosa Base e IVA 16% al centavo a partir de Ventas totales", () => {
    const res = parseShopifyGlobalFile(Buffer.from(SAMPLE_SHOPIFY_CSV, "utf-8"), "noviembre.csv");

    const p1004 = res.pedidosValidos.find((p) => p.orderName === "#1004")!;
    expect(p1004.total).toBe(803);
    expect(p1004.base).toBe(692.24);
    expect(p1004.iva).toBe(110.76);
    expect(Number((p1004.base + p1004.iva).toFixed(2))).toBe(803);

    const p1007 = res.pedidosValidos.find((p) => p.orderName === "#1007")!;
    expect(p1007.total).toBe(429);
    expect(Number((p1007.base + p1007.iva).toFixed(2))).toBe(429);

    expect(res.resumen.total).toBe(2731.1);
    expect(Number((res.resumen.subtotal + res.resumen.iva).toFixed(2))).toBe(2731.1);
  });
});

describe("FacturaComPacClient para Factura Global Shopify (01010101 / ACT)", () => {
  beforeEach(() => {
    process.env.FACTURA_COM_API_KEY = "test_api_key";
    process.env.FACTURA_COM_SECRET_KEY = "test_secret_key";
    process.env.FACTURA_COM_ENVIRONMENT = "sandbox";
  });

  it("envía ClaveProdServ 01010101, ClaveUnidad ACT, Unidad Actividad y NoIdentificacion por ticket", async () => {
    let capturedBody: any = null;
    global.fetch = vi.fn().mockImplementation(async (url: string, init?: any) => {
      if (url.includes("/v4/cfdi40/create")) {
        capturedBody = JSON.parse(init.body);
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              response: "success",
              data: { UUID: "mock-global-shopify-uuid", Folio: "800", Serie: "F" },
            }),
        };
      }
      return { ok: true, status: 200, text: async () => JSON.stringify({ data: [] }) };
    }) as any;

    const payload: CfdiPayload = {
      serie: "F",
      folio: 800,
      docNumber: "GLOBAL-202611-123456",
      numOrder: "GLOBAL-202611-123456",
      fecha: "2026-12-10T11:30:00",
      formaPago: "31",
      metodoPago: "PUE",
      moneda: "MXN",
      tipoDeComprobante: "I",
      exportacion: "01",
      lugarExpedicion: "54090",
      subtotal: 692.24,
      total: 803,
      totalIva: 110.76,
      emisor: {
        rfc: "SMX250408I48",
        nombre: "STYLEKOREAN MX",
        regimenFiscal: "601",
      },
      receptor: {
        rfc: "XAXX010101000",
        nombre: "PUBLICO EN GENERAL",
        domicilioFiscalReceptor: "54090",
        regimenFiscalReceptor: "616",
        usoCfdi: "S01",
      },
      informacionGlobal: {
        periodicidad: "04",
        meses: "11",
        año: 2026,
      },
      conceptos: [
        {
          claveProdServ: "01010101",
          noIdentificacion: "#1004",
          cantidad: 1,
          claveUnidad: "ACT",
          unidad: "Actividad",
          descripcion: "Venta",
          valorUnitario: 692.24,
          importe: 692.24,
          objetoImp: "02",
          iva: 110.76,
        },
      ],
    };

    const client = new FacturaComPacClient();
    const res = await client.timbrar(payload);

    expect(res.success).toBe(true);
    expect(capturedBody.FormaPago).toBe("31");
    expect(capturedBody.InformacionGlobal).toEqual({
      Periodicidad: "04",
      Meses: "11",
      Año: 2026,
      Anio: 2026,
    });
    expect(capturedBody.Conceptos[0]).toMatchObject({
      ClaveProdServ: "01010101",
      ClaveUnidad: "ACT",
      Unidad: "Actividad",
      Descripcion: "Venta",
      NoIdentificacion: "#1004",
      ValorUnitario: 692.24,
      Importe: 692.24,
    });
    expect(capturedBody.Conceptos[0].Impuestos.Traslados[0].Importe).toBe(110.76);
  });
});
