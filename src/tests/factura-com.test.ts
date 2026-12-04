import { describe, it, expect, vi, beforeEach } from "vitest";
import { FacturaComPacClient, normalizarNombreCfdi40 } from "../lib/pac/factura-com";
import { CfdiPayload } from "../lib/pac/pac-interface";

describe("FacturaComPacClient", () => {
  const mockPayload: CfdiPayload = {
    serie: "A",
    folio: 101,
    fecha: "2026-11-10T12:00:00",
    formaPago: "03",
    metodoPago: "PUE",
    moneda: "MXN",
    tipoDeComprobante: "I",
    exportacion: "01",
    lugarExpedicion: "06600",
    subtotal: 1000,
    total: 1160,
    totalIva: 160,
    emisor: {
      rfc: "SKM220101XYZ",
      nombre: "STYLE KOREAN MEXICO S.A. DE C.V.",
      regimenFiscal: "601",
    },
    receptor: {
      rfc: "EKU9003173C9",
      nombre: "ESCUELA KEMPER URGATE",
      domicilioFiscalReceptor: "06600",
      regimenFiscalReceptor: "601",
      usoCfdi: "G03",
    },
    conceptos: [
      {
        claveProdServ: "53131600",
        noIdentificacion: "SKU001",
        cantidad: 2,
        claveUnidad: "H87",
        unidad: "Pieza",
        descripcion: "Sérum Facial Hidratante",
        valorUnitario: 500,
        importe: 1000,
        objetoImp: "02",
        iva: 160,
      },
    ],
  };

  it("informa error controlado si no hay credenciales configuradas", async () => {
    delete process.env.FACTURA_COM_API_KEY;
    delete process.env.FACTURA_COM_SECRET_KEY;
    delete process.env.FACTURACOM_API_KEY;
    delete process.env.FACTURACOM_SECRET_KEY;

    const client = new FacturaComPacClient();
    const result = await client.timbrar(mockPayload);

    expect(result.success).toBe(false);
    expect(result.errorCode).toBe("MISSING_CREDENTIALS");
    expect(result.errorMessage).toContain("Faltan las credenciales");
  });

  it("acepta credenciales específicas por empresa en el constructor", async () => {
    const customClient = new FacturaComPacClient({
      apiKey: "custom-api-key-empresa-2",
      secretKey: "custom-secret-key-empresa-2",
      environment: "sandbox",
    });

    const spy = vi.spyOn(customClient as any, "request").mockResolvedValue({
      status: 200,
      ok: true,
      isJson: true,
      json: {
        response: "success",
        data: {
          uuid: "TEST-UUID-CUSTOM-EMPRESA",
          cfdi_version: "4.0",
        },
      },
      text: "",
    });

    const result = await customClient.timbrar(mockPayload);
    expect(result.success).toBe(true);
    expect(result.uuid).toBe("TEST-UUID-CUSTOM-EMPRESA");
    spy.mockRestore();
  });

  it("procesa respuesta exitosa de Factura.com correctamente", async () => {
    process.env.FACTURA_COM_API_KEY = "test_api_key";
    process.env.FACTURA_COM_SECRET_KEY = "test_secret_key";
    process.env.FACTURA_COM_ENVIRONMENT = "sandbox";

    const jsonCreateResp = {
      response: "success",
      message: "Factura creada exitosamente.",
      data: {
        UID: "mock-uid-1234",
        uuid: "3D5A1234-ABCD-4321-9876-FEDCBA987654",
        folio: "101",
        serie: "A",
        fecha: "2026-11-10 12:05:00",
        total: 1160,
        sello: "SELLO_TEST_CFD",
        selloSAT: "SELLO_TEST_SAT",
        noCertificadoSAT: "00001000000504465028",
        cadenaOriginal: "||4.0|3D5A1234-ABCD...||",
      },
    };

    const xmlBase64 = Buffer.from("<xml>TEST_XML_CONTENT</xml>").toString("base64");

    // Mock global fetch
    const mockFetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes("/clients")) {
        const payload = {
          status: "success",
          data: [{ UID: "mock-client-uid-789", RFC: "EKU9003173C9" }],
        };
        return Promise.resolve({
          ok: true,
          status: 200,
          text: () => Promise.resolve(JSON.stringify(payload)),
          json: () => Promise.resolve(payload),
        });
      }
      if (url.includes("/series")) {
        const payload = {
          status: "success",
          data: [{ SerieID: 12, SerieName: "A", SerieType: "factura" }],
        };
        return Promise.resolve({
          ok: true,
          status: 200,
          text: () => Promise.resolve(JSON.stringify(payload)),
          json: () => Promise.resolve(payload),
        });
      }
      if (url.includes("/cfdi40/create")) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: () => Promise.resolve(JSON.stringify(jsonCreateResp)),
          json: () => Promise.resolve(jsonCreateResp),
        });
      }
      if (url.includes("/xml")) {
        const payload = {
          response: "success",
          file: xmlBase64,
        };
        return Promise.resolve({
          ok: true,
          status: 200,
          text: () => Promise.resolve(JSON.stringify(payload)),
          json: () => Promise.resolve(payload),
        });
      }
      return Promise.reject(new Error(`URL no manejada: ${url}`));
    });

    global.fetch = mockFetch;

    const client = new FacturaComPacClient();
    const result = await client.timbrar(mockPayload);

    expect(result.success).toBe(true);
    expect(result.uuid).toBe("3D5A1234-ABCD-4321-9876-FEDCBA987654");
    expect(result.noCertificadoSat).toBe("00001000000504465028");
    expect(result.selloCfd).toBe("SELLO_TEST_CFD");
    expect(result.xmlContent).toContain("TEST_XML_CONTENT");
  });

  it("asigna Unidad: 'Servicio' para conceptos de envío y 'Pieza' para productos", async () => {
    process.env.FACTURA_COM_API_KEY = "test_api_key";
    process.env.FACTURA_COM_SECRET_KEY = "test_secret_key";
    process.env.FACTURA_COM_ENVIRONMENT = "sandbox";

    let capturedBody: any = null;
    const mockFetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes("/v1/clients")) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: () => Promise.resolve(JSON.stringify({ response: "success", data: [] })),
          json: () => Promise.resolve({ response: "success", data: [] }),
        });
      }
      if (url.includes("/v1/series")) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: () => Promise.resolve(JSON.stringify({ response: "success", data: [] })),
          json: () => Promise.resolve({ response: "success", data: [] }),
        });
      }
      if (url.includes("/cfdi40/create")) {
        capturedBody = JSON.parse(init?.body as string);
        return Promise.resolve({
          ok: true,
          status: 200,
          text: () =>
            Promise.resolve(
              JSON.stringify({
                response: "success",
                data: {
                  UID: "envio-uid-123",
                  uuid: "E48-UUID-1234-ABCD",
                  folio: "102",
                  serie: "F",
                  fecha: "2026-11-10 12:05:00",
                },
              })
            ),
          json: () => Promise.resolve({ response: "success" }),
        });
      }
      if (url.includes("/xml")) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: () => Promise.resolve("<cfdi:Comprobante />"),
          json: () => Promise.resolve({ file: "" }),
        });
      }
      return Promise.reject(new Error(`URL: ${url}`));
    });

    global.fetch = mockFetch;

    const payloadConEnvio: CfdiPayload = {
      ...mockPayload,
      conceptos: [
        {
          claveProdServ: "53131613",
          noIdentificacion: "SKU123",
          cantidad: 1,
          claveUnidad: "H87",
          unidad: "Pieza",
          descripcion: "Crema Facial",
          valorUnitario: 300,
          importe: 300,
          objetoImp: "02",
          iva: 48,
        },
        {
          claveProdServ: "78101800",
          noIdentificacion: "880SG00000385",
          cantidad: 1,
          claveUnidad: "E48",
          descripcion: "Servicio de envio",
          valorUnitario: 150,
          importe: 150,
          objetoImp: "02",
          iva: 24,
        },
      ],
    };

    const client = new FacturaComPacClient();
    const result = await client.timbrar(payloadConEnvio);

    expect(result.success).toBe(true);
    expect(capturedBody).not.toBeNull();
    expect(capturedBody.Conceptos).toHaveLength(2);

    // Producto
    expect(capturedBody.Conceptos[0].ClaveUnidad).toBe("H87");
    expect(capturedBody.Conceptos[0].Unidad).toBe("Pieza");

    // Envío
    expect(capturedBody.Conceptos[1].ClaveProdServ).toBe("78101800");
    expect(capturedBody.Conceptos[1].ClaveUnidad).toBe("E48");
    expect(capturedBody.Conceptos[1].Unidad).toBe("Servicio");
  });

  it("incluye nodo InformacionGlobal obligatorio y datos SAT para Factura al Público en General (XAXX010101000)", async () => {
    process.env.FACTURA_COM_API_KEY = "test_api_key";
    process.env.FACTURA_COM_SECRET_KEY = "test_secret_key";
    process.env.FACTURA_COM_SANDBOX = "true";

    let capturedBody: any = null;
    const mockFetch = vi.fn().mockImplementation(async (url: string, init?: any) => {
      if (url.includes("/v4/cfdi40/create")) {
        capturedBody = JSON.parse(init.body);
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              response: "success",
              data: {
                UUID: "CFDI-GLOBAL-UUID-1234-5678",
                FechaTimbrado: "2026-11-13T12:00:00",
              },
            }),
        };
      }
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ response: "success", data: [] }),
      };
    });

    global.fetch = mockFetch;

    const payloadGlobal: CfdiPayload = {
      ...mockPayload,
      receptor: {
        rfc: "XAXX010101000",
        nombre: "PUBLICO EN GENERAL",
        domicilioFiscalReceptor: "54090",
        regimenFiscalReceptor: "616",
        usoCfdi: "S01",
      },
      informacionGlobal: {
        periodicidad: "01",
        meses: "11",
        año: 2026,
      },
    };

    const client = new FacturaComPacClient();
    const result = await client.timbrar(payloadGlobal);

    expect(result.success).toBe(true);
    expect(capturedBody).not.toBeNull();
    expect(capturedBody.InformacionGlobal).toBeDefined();
    expect(capturedBody.InformacionGlobal.Periodicidad).toBe("01");
    expect(capturedBody.InformacionGlobal.Meses).toBe("11");
    expect(capturedBody.InformacionGlobal.Año).toBe(2026);

    // Receptor validado para Público en General
    expect(capturedBody.Receptor.Rfc).toBe("XAXX010101000");
    expect(capturedBody.Receptor.Nombre).toBe("PUBLICO EN GENERAL");
    expect(capturedBody.Receptor.RegimenFiscalReceptor).toBe("616");
    expect(capturedBody.Receptor.UsoCFDI).toBe("S01");
    expect(capturedBody.Receptor.DomicilioFiscalReceptor).toBe("06600");
  });

  it("resuelve y envía el UID del cliente de Factura.com para Público en General", async () => {
    process.env.FACTURA_COM_API_KEY = "test_api_key";
    process.env.FACTURA_COM_SECRET_KEY = "test_secret_key";
    process.env.FACTURA_COM_SANDBOX = "true";

    let capturedBody: any = null;
    const mockFetch = vi.fn().mockImplementation(async (url: string, init?: any) => {
      if (url.includes("/v1/clients/rfc/XAXX010101000") || url.includes("/v1/clients/XAXX010101000")) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              response: "success",
              data: {
                UID: "pg-client-uid-12345",
                rfc: "XAXX010101000",
                razons: "PUBLICO EN GENERAL",
              },
            }),
        };
      }
      if (url.includes("/v4/cfdi40/create")) {
        capturedBody = JSON.parse(init.body);
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              response: "success",
              data: {
                UUID: "CFDI-GLOBAL-UUID-1234-5678",
                FechaTimbrado: "2026-11-13T12:00:00",
              },
            }),
        };
      }
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ response: "success", data: [] }),
      };
    });

    global.fetch = mockFetch;

    const payloadGlobal: CfdiPayload = {
      ...mockPayload,
      receptor: {
        rfc: "XAXX010101000",
        nombre: "PUBLICO EN GENERAL",
        domicilioFiscalReceptor: "54090",
        regimenFiscalReceptor: "616",
        usoCfdi: "S01",
      },
      informacionGlobal: {
        periodicidad: "01",
        meses: "11",
        año: 2026,
      },
    };

    const client = new FacturaComPacClient();
    const result = await client.timbrar(payloadGlobal);

    expect(result.success).toBe(true);
    expect(capturedBody).not.toBeNull();
    expect(capturedBody.Receptor.UID).toBe("pg-client-uid-12345");
    expect(capturedBody.Receptor.Rfc).toBe("XAXX010101000");
    expect(capturedBody.Receptor.Nombre).toBe("PUBLICO EN GENERAL");
  });

  it("emite CFDI 4.0 para Público General Extranjero (XEXX010101000) con exportacion 01 y sin nodo InformacionGlobal", async () => {
    process.env.FACTURA_COM_API_KEY = "test_api_key";
    process.env.FACTURA_COM_SECRET_KEY = "test_secret_key";
    process.env.FACTURA_COM_SANDBOX = "true";

    let capturedBody: any = null;
    const mockFetch = vi.fn().mockImplementation(async (url: string, init?: any) => {
      if (url.includes("/v1/clients/rfc/XEXX010101000") || url.includes("/v1/clients/XEXX010101000")) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              response: "success",
              data: {
                UID: "uid-extranjero-12345",
                rfc: "XEXX010101000",
                razons: "Venta al público en general extranjero",
              },
            }),
        };
      }
      if (url.includes("/v4/cfdi40/create")) {
        capturedBody = JSON.parse(init.body);
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              response: "success",
              data: {
                UUID: "mock-extranjero-uuid-12345",
                Folio: "772",
                Serie: "F",
              },
            }),
        };
      }
      return { ok: true, status: 200, text: async () => JSON.stringify({ data: [] }) };
    });

    global.fetch = mockFetch as any;

    const payloadExtranjero: CfdiPayload = {
      serie: "F",
      folio: 772,
      docNumber: "IN00493046",
      numOrder: "IN00493046",
      fecha: "2026-11-12T10:22:28",
      formaPago: "03",
      metodoPago: "PUE",
      moneda: "MXN",
      tipoDeComprobante: "I",
      exportacion: "01",
      lugarExpedicion: "54090",
      subtotal: 2133.92,
      total: 2475.35,
      totalIva: 341.43,
      emisor: {
        rfc: "SMX250408I48",
        nombre: "STYLEKOREAN MX",
        regimenFiscal: "601",
      },
      receptor: {
        rfc: "XEXX010101000",
        nombre: "Venta al público en general extranjero",
        domicilioFiscalReceptor: "54090",
        regimenFiscalReceptor: "616",
        usoCfdi: "S01",
      },
      conceptos: [
        {
          claveProdServ: "78101800",
          claveUnidad: "E48",
          unidad: "Servicio de envío",
          descripcion: "Servicio de envío",
          cantidad: 1,
          valorUnitario: 2133.92,
          importe: 2133.92,
          iva: 341.43,
        },
      ],
    };

    const client = new FacturaComPacClient();
    const result = await client.timbrar(payloadExtranjero);

    expect(result.success).toBe(true);
    expect(capturedBody).not.toBeNull();
    expect(capturedBody.Exportacion).toBe("01");
    expect(capturedBody.LugarExpedicion).toBe("54090");
    expect(capturedBody.InformacionGlobal).toBeUndefined();
    expect(capturedBody.Receptor.Rfc).toBe("XEXX010101000");
    expect(capturedBody.Receptor.Nombre).toBe("Venta al público en general extranjero");
    expect(capturedBody.Receptor.DomicilioFiscalReceptor).toBe("54090");
    expect(capturedBody.Receptor.RegimenFiscalReceptor).toBe("616");
    expect(capturedBody.Receptor.UsoCFDI).toBe("S01");
  });

  describe("sincronizarCliente y protección de email", () => {
    beforeEach(() => {
      process.env.FACTURA_COM_API_KEY = "test_api_key";
      process.env.FACTURA_COM_SECRET_KEY = "test_secret_key";
      process.env.FACTURA_COM_ENVIRONMENT = "sandbox";
    });

    it("NO incluye email en payload de actualizacion si el cliente no tiene email (protege datos en Factura.com)", async () => {
      let capturedUpdateBody: any = null;
      vi.spyOn(global, "fetch").mockImplementation(async (url: any, opts: any) => {
        const urlStr = String(url);
        if (urlStr.includes("/v1/clients/EKU9003173C9")) {
          return new Response(JSON.stringify({ status: "success", data: { UID: "client-uid-999" } }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (urlStr.includes("/v1/clients/client-uid-999/update")) {
          capturedUpdateBody = JSON.parse(opts.body);
          return new Response(JSON.stringify({ status: "success", message: "Cliente actualizado" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response("Not found", { status: 404 });
      });

      const client = new FacturaComPacClient();
      const res = await client.sincronizarCliente({
        rfc: "EKU9003173C9",
        razonSocial: "ESCUELA KEMPER URGATE",
        codigoPostal: "06600",
        regimenFiscal: "601",
      });

      expect(res.success).toBe(true);
      expect(res.action).toBe("updated");
      expect(capturedUpdateBody).not.toBeNull();
      expect(capturedUpdateBody.email).toBeUndefined(); // Email no debe sobreescribirse
      expect(capturedUpdateBody.rfc).toBe("EKU9003173C9");
      expect(capturedUpdateBody.codpos).toBe("06600");
    });

    it("SI incluye email en actualizacion cuando se especifica manualmente", async () => {
      let capturedUpdateBody: any = null;
      vi.spyOn(global, "fetch").mockImplementation(async (url: any, opts: any) => {
        const urlStr = String(url);
        if (urlStr.includes("/v1/clients/EKU9003173C9")) {
          return new Response(JSON.stringify({ status: "success", data: { UID: "client-uid-999" } }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (urlStr.includes("/v1/clients/client-uid-999/update")) {
          capturedUpdateBody = JSON.parse(opts.body);
          return new Response(JSON.stringify({ status: "success", message: "Cliente actualizado" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response("Not found", { status: 404 });
      });

      const client = new FacturaComPacClient();
      const res = await client.sincronizarCliente({
        rfc: "EKU9003173C9",
        razonSocial: "ESCUELA KEMPER URGATE",
        codigoPostal: "06600",
        regimenFiscal: "601",
        email: "contabilidad@kemper.edu.mx",
      });

      expect(res.success).toBe(true);
      expect(res.action).toBe("updated");
      expect(capturedUpdateBody.email).toBe("contabilidad@kemper.edu.mx");
    });
  });

  describe("normalizarNombreCfdi40", () => {
    it("elimina acentos de vocales pero preserva la letra Ñ", () => {
      expect(normalizarNombreCfdi40("JOSÉ MARÍA LÓPEZ HERNÁNDEZ", "LOHJ800101XYZ")).toBe(
        "JOSE MARIA LOPEZ HERNANDEZ"
      );
      expect(normalizarNombreCfdi40("ÁNGEL MUÑOZ PEÑA", "MUPA900202ABC")).toBe(
        "ANGEL MUÑOZ PEÑA"
      );
    });

    it("elimina régimen societario para Personas Morales (RFC 12 caracteres)", () => {
      expect(normalizarNombreCfdi40("STYLE KOREAN MÉXICO S.A. DE C.V.", "SKM220101ABC")).toBe(
        "STYLE KOREAN MEXICO"
      );
    });
  });

  describe("emisión retroactiva con FechaFromAPI", () => {
    beforeEach(() => {
      process.env.FACTURA_COM_API_KEY = "test_api_key";
      process.env.FACTURA_COM_SECRET_KEY = "test_secret_key";
      process.env.FACTURA_COM_ENVIRONMENT = "sandbox";
    });

    it("envía FechaFromAPI cuando el payload incluye fechaFromApi (hasta 72h atrás)", async () => {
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
                data: { UUID: "mock-backdate-uuid", Folio: "102", Serie: "A" },
              }),
          };
        }
        return { ok: true, status: 200, text: async () => JSON.stringify({ data: [] }) };
      }) as any;

      const client = new FacturaComPacClient();
      const result = await client.timbrar({
        ...mockPayload,
        fecha: "2026-11-30T23:55:00",
        fechaFromApi: "2026-11-30T23:55:00",
      });

      expect(result.success).toBe(true);
      expect(capturedBody).not.toBeNull();
      expect(capturedBody.FechaFromAPI).toBe("2026-11-30T23:55:00");
    });

    it("NO envía FechaFromAPI cuando se emite con fecha actual (sin fechaFromApi)", async () => {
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
                data: { UUID: "mock-today-uuid", Folio: "103", Serie: "A" },
              }),
          };
        }
        return { ok: true, status: 200, text: async () => JSON.stringify({ data: [] }) };
      }) as any;

      const client = new FacturaComPacClient();
      const result = await client.timbrar(mockPayload);

      expect(result.success).toBe(true);
      expect(capturedBody).not.toBeNull();
      expect(capturedBody.FechaFromAPI).toBeUndefined();
    });
  });

  describe("validación de régimen fiscal con Factura.com", () => {
    beforeEach(() => {
      process.env.FACTURA_COM_API_KEY = "test_api_key";
      process.env.FACTURA_COM_SECRET_KEY = "test_secret_key";
      process.env.FACTURA_COM_ENVIRONMENT = "sandbox";
    });

    it("envía RegimenFiscalR en el nodo Receptor al timbrar y lee RegimenId desde v1/clients", async () => {
      let capturedBody: any = null;
      global.fetch = vi.fn().mockImplementation(async (url: string, init?: any) => {
        if (url.includes("/v1/clients/rfc/EKU9003173C9")) {
          return {
            ok: true,
            status: 200,
            text: async () =>
              JSON.stringify({
                status: "success",
                data: {
                  UID: "uid-kemper-601",
                  RFC: "EKU9003173C9",
                  RegimenId: "601",
                  CodigoPostal: "06600",
                  UsoCFDI: "G03",
                  Contacto: { Email: "fiscal@kemper.mx" },
                },
              }),
          };
        }
        if (url.includes("/v4/cfdi40/create")) {
          capturedBody = JSON.parse(init.body);
          return {
            ok: true,
            status: 200,
            text: async () =>
              JSON.stringify({
                response: "success",
                data: { UUID: "mock-regimen-uuid", Folio: "104", Serie: "A" },
              }),
          };
        }
        return { ok: true, status: 200, text: async () => JSON.stringify({ data: [] }) };
      }) as any;

      const client = new FacturaComPacClient();
      const detalle = await client.obtenerClienteDetallePorRfc("EKU9003173C9");
      expect(detalle?.regimenFiscal).toBe("601");
      expect(detalle?.codigoPostal).toBe("06600");
      expect(detalle?.email).toBe("fiscal@kemper.mx");

      const result = await client.timbrar(mockPayload);
      expect(result.success).toBe(true);
      expect(capturedBody.Receptor.RegimenFiscalR).toBe("601");
    });

    it("devuelve error claro INVALID_REGIMEN_FISCAL cuando el SAT rechaza por régimen incorrecto", async () => {
      global.fetch = vi.fn().mockImplementation(async (url: string) => {
        if (url.includes("/v4/cfdi40/create")) {
          return {
            ok: false,
            status: 400,
            text: async () =>
              JSON.stringify({
                response: "error",
                message: "CFDI40158 - El campo RegimenFiscalReceptor no corresponde con el tipo de persona o padrón del SAT.",
              }),
          };
        }
        return { ok: true, status: 200, text: async () => JSON.stringify({ data: [] }) };
      }) as any;

      const client = new FacturaComPacClient();
      const result = await client.timbrar(mockPayload);

      expect(result.success).toBe(false);
      expect(result.errorCode).toBe("INVALID_REGIMEN_FISCAL");
      expect(result.errorMessage).toContain("régimen fiscal del cliente");
    });
  });
});

