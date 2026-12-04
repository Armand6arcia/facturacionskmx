import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureTablesExist } from "@/lib/db-init";
import { FacturaComPacClient, normalizarNombreCfdi40 } from "@/lib/pac/factura-com";
import { validarRegimenFiscalSat } from "@/lib/sat/regimen-validator";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    await ensureTablesExist();

    const { searchParams } = new URL(req.url);
    const query = searchParams.get("q") || "";
    const empresaId = searchParams.get("empresaId") || req.cookies.get("sk_active_empresa_id")?.value;

    const where: any = {};
    if (empresaId && empresaId !== "ALL") {
      where.empresaId = empresaId;
    }
    if (query) {
      where.OR = [
        { razonSocial: { contains: query } },
        { rfc: { contains: query } },
      ];
    }

    const clientes = await prisma.cliente.findMany({
      where,
      orderBy: { razonSocial: "asc" },
      include: {
        empresa: {
          select: { id: true, nombreCorto: true, rfc: true, color: true },
        },
      },
    });

    return NextResponse.json({ clientes });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Error al buscar clientes" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    await ensureTablesExist();

    const body = await req.json();
    const {
      rfc,
      razonSocial,
      codigoPostal,
      regimenFiscal,
      usoCfdiDefault,
      email,
      pais,
      esExtranjero,
      empresaId: bodyEmpresaId,
    } = body;

    if (!rfc || !razonSocial || !codigoPostal || !regimenFiscal) {
      return NextResponse.json({ error: "Todos los campos fiscales son requeridos." }, { status: 400 });
    }

    const targetEmpresaId = bodyEmpresaId || req.cookies.get("sk_active_empresa_id")?.value;
    let empresa = null;
    if (targetEmpresaId) {
      empresa = await prisma.empresa.findUnique({ where: { id: targetEmpresaId } });
    }
    if (!empresa) {
      empresa = await prisma.empresa.findFirst({ where: { activa: true }, orderBy: { createdAt: "asc" } });
    }

    const cleanRfc = rfc.trim().toUpperCase();
    const cleanRazonSocial = normalizarNombreCfdi40(razonSocial, cleanRfc);
    const cleanUso = (usoCfdiDefault && usoCfdiDefault.trim().toUpperCase()) || "G03";
    const cleanEmail = email && typeof email === "string" ? email.trim() : null;

    const regimenCheck = validarRegimenFiscalSat({
      rfc: cleanRfc,
      regimenFiscal: regimenFiscal.trim(),
      usoCfdi: cleanUso,
    });
    if (!regimenCheck.valid) {
      return NextResponse.json({ error: regimenCheck.error }, { status: 400 });
    }

    // Buscar si ya existe para esta empresa o en general
    const clienteExistente = await prisma.cliente.findFirst({
      where: {
        rfc: cleanRfc,
        ...(empresa ? { empresaId: empresa.id } : {}),
      },
    });

    let nuevoCliente;
    if (clienteExistente) {
      nuevoCliente = await prisma.cliente.update({
        where: { id: clienteExistente.id },
        data: {
          razonSocial: cleanRazonSocial,
          codigoPostal: codigoPostal.trim(),
          regimenFiscal: regimenFiscal.trim(),
          usoCfdiDefault: cleanUso,
          email: cleanEmail !== null ? cleanEmail : clienteExistente.email,
          pais: pais || "MEX",
          esExtranjero: Boolean(esExtranjero),
          empresaId: empresa ? empresa.id : clienteExistente.empresaId,
        },
      });
    } else {
      try {
        nuevoCliente = await prisma.cliente.create({
          data: {
            rfc: cleanRfc,
            razonSocial: cleanRazonSocial,
            codigoPostal: codigoPostal.trim(),
            regimenFiscal: regimenFiscal.trim(),
            usoCfdiDefault: cleanUso,
            email: cleanEmail,
            pais: pais || "MEX",
            esExtranjero: Boolean(esExtranjero),
            empresaId: empresa?.id || null,
          },
        });
      } catch (createErr: any) {
        const anyExist = await prisma.cliente.findFirst({ where: { rfc: cleanRfc } });
        if (anyExist) {
          nuevoCliente = await prisma.cliente.update({
            where: { id: anyExist.id },
            data: {
              razonSocial: cleanRazonSocial,
              codigoPostal: codigoPostal.trim(),
              regimenFiscal: regimenFiscal.trim(),
              usoCfdiDefault: cleanUso,
              email: cleanEmail !== null ? cleanEmail : anyExist.email,
              empresaId: empresa ? empresa.id : anyExist.empresaId,
            },
          });
        } else {
          throw createErr;
        }
      }
    }

    // Sincronizar automáticamente en tiempo real con la cuenta de Factura.com de la empresa
    let syncResult: any = { success: false, action: "skipped" };
    try {
      const pac = new FacturaComPacClient({
        apiKey: empresa?.apiKey,
        secretKey: empresa?.secretKey,
        environment: empresa?.ambiente,
      });
      syncResult = await pac.sincronizarCliente({
        rfc: cleanRfc,
        razonSocial: cleanRazonSocial,
        codigoPostal: codigoPostal.trim(),
        regimenFiscal: regimenFiscal.trim(),
        usoCfdi: cleanUso,
        email: cleanEmail || undefined,
        pais: pais || "MEX",
      });
    } catch (e: any) {
      console.warn("[Clientes] No se pudo sincronizar automáticamente con Factura.com:", e?.message);
    }

    return NextResponse.json({
      success: true,
      cliente: nuevoCliente,
      syncedFacturaCom: syncResult.success,
      facturaComAction: syncResult.action,
      facturaComError: syncResult.error,
    });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Error al registrar cliente" }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    await ensureTablesExist();

    const body = await req.json();
    const { id, rfc, razonSocial, codigoPostal, regimenFiscal, usoCfdiDefault, email, pais, esExtranjero } = body;

    if (!id || typeof id !== "string") {
      return NextResponse.json(
        { error: "El ID del cliente es obligatorio para actualizar." },
        { status: 400 }
      );
    }

    const clienteExistente = await prisma.cliente.findUnique({
      where: { id },
      include: { empresa: true },
    });

    if (!clienteExistente) {
      return NextResponse.json(
        { error: "El cliente a editar no fue encontrado." },
        { status: 404 }
      );
    }

    const cleanRfc = rfc ? rfc.trim().toUpperCase() : clienteExistente.rfc;
    const cleanRazonSocial = normalizarNombreCfdi40(
      razonSocial ? razonSocial.trim() : clienteExistente.razonSocial,
      cleanRfc
    );
    const cleanCp = codigoPostal ? codigoPostal.trim() : clienteExistente.codigoPostal;
    const cleanRegimen = regimenFiscal ? regimenFiscal.trim() : clienteExistente.regimenFiscal;
    const cleanUsoCfdi = usoCfdiDefault ? usoCfdiDefault.trim().toUpperCase() : (clienteExistente.usoCfdiDefault || "G03");
    const cleanEmail =
      email !== undefined
        ? (email && typeof email === "string" && email.trim().length > 0 ? email.trim() : null)
        : clienteExistente.email;

    const regimenCheck = validarRegimenFiscalSat({
      rfc: cleanRfc,
      regimenFiscal: cleanRegimen,
      usoCfdi: cleanUsoCfdi,
    });
    if (!regimenCheck.valid) {
      return NextResponse.json({ error: regimenCheck.error }, { status: 400 });
    }

    // Si cambió el RFC, validar que no colisione con otro cliente existente de la misma empresa
    if (cleanRfc !== clienteExistente.rfc) {
      const duplicado = await prisma.cliente.findFirst({
        where: {
          rfc: cleanRfc,
          empresaId: clienteExistente.empresaId,
        },
      });
      if (duplicado && duplicado.id !== id) {
        return NextResponse.json(
          { error: `Ya existe otro cliente registrado con el RFC "${cleanRfc}".` },
          { status: 409 }
        );
      }
    }

    const clienteActualizado = await prisma.cliente.update({
      where: { id },
      data: {
        rfc: cleanRfc,
        razonSocial: cleanRazonSocial,
        codigoPostal: cleanCp,
        regimenFiscal: cleanRegimen,
        usoCfdiDefault: cleanUsoCfdi,
        email: cleanEmail,
        pais: pais || clienteExistente.pais || "MEX",
        esExtranjero: esExtranjero !== undefined ? Boolean(esExtranjero) : clienteExistente.esExtranjero,
      },
      include: { empresa: true },
    });

    // Actualizar automáticamente cualquier borrador pendiente asociado a este cliente
    await prisma.documento.updateMany({
      where: {
        clienteId: id,
        estado: "BORRADOR",
      },
      data: {
        rfcReceptor: cleanRfc,
        nombreReceptor: cleanRazonSocial,
        cpReceptor: cleanCp,
        regimenReceptor: cleanRegimen,
        usoCfdi: cleanUsoCfdi,
      },
    });

    // Sincronizar automáticamente en tiempo real con la cuenta de Factura.com de la empresa
    let syncResult: any = { success: false, action: "skipped" };
    try {
      const empresa = clienteExistente.empresa;
      const pac = new FacturaComPacClient({
        apiKey: empresa?.apiKey,
        secretKey: empresa?.secretKey,
        environment: empresa?.ambiente,
      });
      syncResult = await pac.sincronizarCliente({
        rfc: cleanRfc,
        razonSocial: cleanRazonSocial,
        codigoPostal: cleanCp,
        regimenFiscal: cleanRegimen,
        usoCfdi: cleanUsoCfdi,
        email: cleanEmail || undefined,
        pais: pais || clienteExistente.pais || "MEX",
      });
    } catch (e: any) {
      console.warn("[Clientes] No se pudo sincronizar actualización con Factura.com:", e?.message);
    }

    return NextResponse.json({
      success: true,
      cliente: clienteActualizado,
      syncedFacturaCom: syncResult.success,
      facturaComAction: syncResult.action,
      facturaComError: syncResult.error,
    });
  } catch (error: any) {
    console.error("Error al actualizar cliente:", error);
    return NextResponse.json(
      { error: error?.message || "Error al actualizar cliente." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    await ensureTablesExist();

    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json(
        { error: "Se requiere el ID del cliente a eliminar." },
        { status: 400 }
      );
    }

    const cliente = await prisma.cliente.findUnique({
      where: { id },
    });

    if (!cliente) {
      return NextResponse.json(
        { error: "El cliente a eliminar no fue encontrado." },
        { status: 404 }
      );
    }

    // Desvincular de documentos existentes para proteger integridad referencial
    await prisma.documento.updateMany({
      where: { clienteId: id },
      data: { clienteId: null },
    });

    await prisma.cliente.delete({
      where: { id },
    });

    return NextResponse.json({
      success: true,
      message: `Cliente "${cliente.razonSocial}" eliminado correctamente.`,
    });
  } catch (error: any) {
    console.error("Error al eliminar cliente:", error);
    return NextResponse.json(
      { error: error?.message || "Error al eliminar cliente." },
      { status: 500 }
    );
  }
}
