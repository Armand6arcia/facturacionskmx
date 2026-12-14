"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Store,
  Upload,
  CheckCircle2,
  AlertCircle,
  Search,
  Sparkles,
  FileSpreadsheet,
  Filter,
  Send,
  ChevronDown,
  ChevronUp,
  RotateCcw,
} from "lucide-react";
import { getMexicoMinBackdateStr, getMexicoTodayStr } from "@/lib/date/cfdi-date";

interface ShopifyPedido {
  orderName: string;
  orderId?: string;
  fecha: string;
  clienteNombre: string;
  clienteEmail: string;
  cantidad: number;
  ventasTotales: number;
  ventasNetas: number;
  base: number;
  iva: number;
  total: number;
  seleccionado: boolean;
}

interface ShopifyExcluido {
  orderName: string;
  fecha: string;
  clienteNombre: string;
  ventasTotales: number;
  motivo: string;
}

const MESES_SAT = [
  { value: "01", label: "01 - Enero" },
  { value: "02", label: "02 - Febrero" },
  { value: "03", label: "03 - Marzo" },
  { value: "04", label: "04 - Abril" },
  { value: "05", label: "05 - Mayo" },
  { value: "06", label: "06 - Junio" },
  { value: "07", label: "07 - Julio" },
  { value: "08", label: "08 - Agosto" },
  { value: "09", label: "09 - Septiembre" },
  { value: "10", label: "10 - Octubre" },
  { value: "11", label: "11 - Noviembre" },
  { value: "12", label: "12 - Diciembre" },
];

export default function FacturaGlobalShopifyPage() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [canal, setCanal] = useState<"shopify" | "tiktok">("shopify");
  const [empresaActiva, setEmpresaActiva] = useState<any>(null);
  const [parsing, setParsing] = useState(false);
  const [timbrando, setTimbrando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pacError, setPacError] = useState<string | null>(null);

  const [fileName, setFileName] = useState<string | null>(null);
  const [pedidos, setPedidos] = useState<ShopifyPedido[]>([]);
  const [excluidos, setExcluidos] = useState<ShopifyExcluido[]>([]);
  const [showExcluidos, setShowExcluidos] = useState(false);

  const [search, setSearch] = useState("");
  const [excludeInput, setExcludeInput] = useState("");

  // Configuración SAT InformacionGlobal
  const [periodicidad, setPeriodicidad] = useState("04");
  const [meses, setMeses] = useState(() =>
    String(new Date().getMonth() + 1).padStart(2, "0")
  );
  const [año, setAño] = useState(() => String(new Date().getFullYear()));
  const [formaPago, setFormaPago] = useState("04");

  const maxFechaEmision = getMexicoTodayStr();
  const minFechaEmision = getMexicoMinBackdateStr();
  const [fechaEmision, setFechaEmision] = useState(() => getMexicoTodayStr());

  const loadActiveEmpresa = async () => {
    try {
      const res = await fetch("/api/empresas");
      if (!res.ok) return;
      const data = await res.json();
      const list = data.empresas || [];
      const cookieId = document.cookie
        .split("; ")
        .find((r) => r.startsWith("sk_active_empresa_id="))
        ?.split("=")[1];
      const active =
        list.find((e: any) => e.id === cookieId) ||
        list.find((e: any) => e.activa) ||
        list[0];
      if (active) setEmpresaActiva(active);
    } catch {}
  };

  useEffect(() => {
    loadActiveEmpresa();
    const onEmpresaChanged = () => loadActiveEmpresa();
    window.addEventListener("empresaChanged", onEmpresaChanged);
    return () => window.removeEventListener("empresaChanged", onEmpresaChanged);
  }, []);

  const handleFileUpload = async (file: File) => {
    setError(null);
    setPacError(null);
    setParsing(true);

    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("canal", canal);
      if (empresaActiva?.id) {
        formData.append("empresaId", empresaActiva.id);
      }

      const res = await fetch("/api/global-shopify/parse", {
        method: "POST",
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data.error ||
            `No se pudo leer el archivo de ${canal === "tiktok" ? "TikTok Shop" : "Shopify"}.`
        );
      }

      setFileName(data.fileName);
      setPedidos(data.pedidosValidos || []);
      setExcluidos(data.pedidosExcluidos || []);
      if (data.periodoSugerido?.mes) setMeses(data.periodoSugerido.mes);
      if (data.periodoSugerido?.anio) setAño(data.periodoSugerido.anio);
    } catch (err: any) {
      setError(err.message || "Error al procesar el archivo.");
    } finally {
      setParsing(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const togglePedido = (orderName: string) => {
    setPedidos((prev) =>
      prev.map((p) =>
        p.orderName === orderName ? { ...p, seleccionado: !p.seleccionado } : p
      )
    );
  };

  const toggleAll = (checked: boolean) => {
    setPedidos((prev) => prev.map((p) => ({ ...p, seleccionado: checked })));
  };

  const handleExcluirLista = () => {
    const tokens = excludeInput
      .split(/[\s,;]+/)
      .map((t) => t.trim().replace(/^#/, "").toUpperCase())
      .filter(Boolean);
    if (tokens.length === 0) return;

    const tokenSet = new Set(tokens);
    setPedidos((prev) =>
      prev.map((p) => {
        const key = p.orderName.trim().replace(/^#/, "").toUpperCase();
        return tokenSet.has(key) ? { ...p, seleccionado: false } : p;
      })
    );
    setExcludeInput("");
  };

  const pedidosFiltrados = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return pedidos;
    return pedidos.filter(
      (p) =>
        p.orderName.toLowerCase().includes(q) ||
        p.clienteNombre.toLowerCase().includes(q) ||
        p.clienteEmail.toLowerCase().includes(q)
    );
  }, [pedidos, search]);

  const pedidosSeleccionados = useMemo(
    () => pedidos.filter((p) => p.seleccionado),
    [pedidos]
  );

  const totales = useMemo(() => {
    const subtotal = pedidosSeleccionados.reduce((s, p) => s + p.base, 0);
    const iva = pedidosSeleccionados.reduce((s, p) => s + p.iva, 0);
    const total = pedidosSeleccionados.reduce((s, p) => s + p.total, 0);
    return {
      subtotal: Number(subtotal.toFixed(2)),
      iva: Number(iva.toFixed(2)),
      total: Number(total.toFixed(2)),
    };
  }, [pedidosSeleccionados]);

  const [timbrandoMsg, setTimbrandoMsg] = useState<string>("Timbrando Factura Global...");

  const handleTimbrar = async () => {
    if (pedidosSeleccionados.length === 0) return;
    setTimbrando(true);
    setTimbrandoMsg(
      pedidosSeleccionados.length > 400
        ? `Enviando ${pedidosSeleccionados.length.toLocaleString("es-MX")} pedidos al PAC en segundo plano...`
        : "Timbrando Factura Global..."
    );
    setPacError(null);

    try {
      const res = await fetch("/api/global-shopify/timbrar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          canal,
          pedidos: pedidosSeleccionados.map((p) => ({
            orderName: p.orderName,
            total: p.total,
          })),
          periodicidad,
          meses,
          año: Number(año),
          formaPago,
          fechaEmision,
          empresaId: empresaActiva?.id,
        }),
      });

      const rawText = await res.text();
      let data: any = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        throw new Error(
          `El servidor respondió HTTP ${res.status} (respuesta no-JSON). Si eran miles de pedidos, revisa Historial CFDI antes de reintentar.`
        );
      }

      if (!res.ok) {
        throw new Error(data?.error || `Error HTTP ${res.status} al timbrar la Factura Global.`);
      }

      if (data?.async && data?.documentoId) {
        setTimbrandoMsg(
          `Timbrando ${pedidosSeleccionados.length.toLocaleString("es-MX")} pedidos con el SAT (sin timeout)...`
        );
        for (let attempt = 0; attempt < 120; attempt++) {
          await new Promise((r) => setTimeout(r, 3000));
          const pollRes = await fetch(`/api/documentos/${data.documentoId}`, {
            cache: "no-store",
          });
          if (!pollRes.ok) continue;
          const pollJson = await pollRes.json();
          const doc = pollJson?.documento;
          if (!doc) continue;

          if (doc.estado === "TIMBRADO") {
            router.push(`/factura/${data.documentoId}`);
            return;
          }
          if (doc.estado === "ERROR") {
            let errMsg = "Error al timbrar Factura Global con el PAC.";
            try {
              const info = doc.infoGlobal ? JSON.parse(doc.infoGlobal) : null;
              if (info?.errorMessage) errMsg = info.errorMessage;
            } catch {}
            throw new Error(errMsg);
          }
        }
        throw new Error(
          "El timbrado sigue procesándose en el servidor. Revisa en Historial CFDI en unos momentos."
        );
      }

      router.push(`/factura/${data.documentoId}`);
    } catch (err: any) {
      setPacError(err.message || "No se pudo timbrar la Factura Global.");
    } finally {
      setTimbrando(false);
    }
  };

  const resetCarga = () => {
    setFileName(null);
    setPedidos([]);
    setExcluidos([]);
    setError(null);
    setPacError(null);
    setSearch("");
  };

  const handleSelectCanal = (nextCanal: "shopify" | "tiktok") => {
    if (nextCanal === canal) return;
    setCanal(nextCanal);
    setFormaPago(nextCanal === "tiktok" ? "31" : "04");
    resetCarga();
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white rounded-2xl border p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-blue-50 text-blue-700 border border-blue-200">
            <Store className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
              Factura Global CFDI 4.0 ({canal === "tiktok" ? "Menudeo TikTok Shop" : "Menudeo Shopify"})
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {canal === "tiktok"
                ? "Sube el reporte de pedidos de TikTok Shop (OrderSKUList) para unificar por Order ID y facturar al público en general (XAXX010101000)."
                : "Sube el reporte de ventas de Shopify para facturar al público en general (XAXX010101000) conforme al SAT (01010101 / ACT)."}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200">
            <button
              type="button"
              onClick={() => handleSelectCanal("shopify")}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                canal === "shopify"
                  ? "bg-white text-blue-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Shopify
            </button>
            <button
              type="button"
              onClick={() => handleSelectCanal("tiktok")}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                canal === "tiktok"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              TikTok Shop
            </button>
          </div>

          {fileName && (
            <button
              type="button"
              onClick={resetCarga}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Cargar otro archivo
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Zona de carga si aún no hay archivo */}
      {!fileName ? (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (e.dataTransfer.files?.[0]) handleFileUpload(e.dataTransfer.files[0]);
          }}
          onClick={() => fileInputRef.current?.click()}
          className="bg-white rounded-2xl border-2 border-dashed border-slate-300 hover:border-blue-500 hover:bg-blue-50/20 transition p-12 text-center cursor-pointer shadow-sm space-y-3"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.xls,.xlsx"
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.[0]) handleFileUpload(e.target.files[0]);
            }}
          />
          <div className="mx-auto w-12 h-12 rounded-2xl bg-blue-100 text-blue-700 flex items-center justify-center">
            {parsing ? (
              <div className="w-6 h-6 border-2 border-blue-700 border-t-transparent rounded-full animate-spin" />
            ) : (
              <FileSpreadsheet className="h-6 w-6" />
            )}
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-bold text-slate-800">
              {parsing
                ? `Procesando ventas de ${canal === "tiktok" ? "TikTok Shop" : "Shopify"}...`
                : `Arrastra aquí tu archivo de ventas de ${canal === "tiktok" ? "TikTok Shop" : "Shopify"} (.csv, .xls, .xlsx)`}
            </h2>
            <p className="text-xs text-slate-500 max-w-lg mx-auto">
              {canal === "tiktok"
                ? "El sistema unificará las filas por Order ID sin duplicar Order Amount, excluirá pedidos Cancelados, devoluciones (Return/Refund), importes en $0.00 y pedidos ya facturados."
                : "El sistema limpiará automáticamente días sin venta, filas comparativas de meses anteriores, pedidos en $0.00 y pedidos que ya tengan factura en el sistema."}
            </p>
          </div>
          <div>
            <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-bold shadow-sm">
              <Upload className="h-3.5 w-3.5" />
              Seleccionar archivo de {canal === "tiktok" ? "TikTok Shop" : "Shopify"}
            </span>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Columna Izquierda: Tabla de pedidos */}
          <div className="lg:col-span-8 space-y-4">
            {/* Resumen KPIs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-white p-4 rounded-xl border shadow-xs">
                <div className="text-[11px] font-semibold text-slate-500 uppercase">Pedidos incluidos</div>
                <div className="text-xl font-extrabold text-blue-700 mt-0.5">
                  {pedidosSeleccionados.length}{" "}
                  <span className="text-xs font-medium text-slate-400">/ {pedidos.length}</span>
                </div>
              </div>
              <div className="bg-white p-4 rounded-xl border shadow-xs">
                <div className="text-[11px] font-semibold text-slate-500 uppercase">Excluidos auto.</div>
                <div className="text-xl font-extrabold text-amber-600 mt-0.5">{excluidos.length}</div>
              </div>
              <div className="bg-white p-4 rounded-xl border shadow-xs">
                <div className="text-[11px] font-semibold text-slate-500 uppercase">Subtotal (Base)</div>
                <div className="text-lg font-extrabold text-slate-800 font-mono mt-0.5">
                  ${totales.subtotal.toLocaleString("es-MX", { minimumFractionDigits: 2 })}
                </div>
              </div>
              <div className="bg-white p-4 rounded-xl border shadow-xs">
                <div className="text-[11px] font-semibold text-slate-500 uppercase">Total Global</div>
                <div className="text-lg font-extrabold text-emerald-700 font-mono mt-0.5">
                  ${totales.total.toLocaleString("es-MX", { minimumFractionDigits: 2 })}
                </div>
              </div>
            </div>

            {/* Filtro rápido para excluir pedidos que sí pidieron factura */}
            <div className="bg-white rounded-2xl border p-4 shadow-sm space-y-3">
              <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Buscar por pedido (#1004), cliente o correo..."
                    className="w-full pl-9 pr-3 py-2 border rounded-lg text-xs bg-white focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={excludeInput}
                    onChange={(e) => setExcludeInput(e.target.value)}
                    placeholder="Excluir pedidos: #1006, #1016"
                    className="w-52 px-3 py-2 border rounded-lg text-xs bg-white font-mono"
                  />
                  <button
                    type="button"
                    onClick={handleExcluirLista}
                    className="inline-flex items-center gap-1 px-3 py-2 bg-amber-100 hover:bg-amber-200 text-amber-900 rounded-lg text-xs font-bold transition"
                  >
                    <Filter className="h-3.5 w-3.5" />
                    Desmarcar
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto max-h-[520px] border rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-100 text-slate-700 sticky top-0 z-10 border-b">
                    <tr>
                      <th className="py-2.5 px-3 w-8">
                        <input
                          type="checkbox"
                          checked={pedidos.length > 0 && pedidosSeleccionados.length === pedidos.length}
                          onChange={(e) => toggleAll(e.target.checked)}
                        />
                      </th>
                      <th className="py-2.5 px-3 font-semibold">Pedido (NoIdent.)</th>
                      <th className="py-2.5 px-3 font-semibold">Fecha</th>
                      <th className="py-2.5 px-3 font-semibold">Cliente</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Base</th>
                      <th className="py-2.5 px-3 font-semibold text-right">IVA 16%</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {pedidosFiltrados.map((p) => (
                      <tr
                        key={p.orderName}
                        onClick={() => togglePedido(p.orderName)}
                        className={`cursor-pointer transition ${
                          p.seleccionado ? "hover:bg-blue-50/40" : "bg-slate-50 opacity-45"
                        }`}
                      >
                        <td className="py-2 px-3" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={p.seleccionado}
                            onChange={() => togglePedido(p.orderName)}
                          />
                        </td>
                        <td className="py-2 px-3 font-mono font-bold text-slate-800">
                          {p.orderName}
                        </td>
                        <td className="py-2 px-3 text-slate-600">{p.fecha}</td>
                        <td className="py-2 px-3">
                          <div className="font-medium text-slate-800">{p.clienteNombre}</div>
                          {p.clienteEmail && (
                            <div className="text-[11px] text-slate-400">{p.clienteEmail}</div>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-slate-700">
                          ${p.base.toFixed(2)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-slate-700">
                          ${p.iva.toFixed(2)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-slate-900">
                          ${p.total.toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Pedidos excluidos automáticamente */}
            {excluidos.length > 0 && (
              <div className="bg-white rounded-2xl border shadow-sm overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowExcluidos((v) => !v)}
                  className="w-full px-5 py-3.5 bg-amber-50/70 flex items-center justify-between text-xs font-bold text-amber-900"
                >
                  <span>
                    Pedidos excluidos automáticamente ({excluidos.length}) — $0.00, comparativas o ya facturados
                  </span>
                  {showExcluidos ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </button>
                {showExcluidos && (
                  <div className="p-4 max-h-60 overflow-y-auto divide-y text-xs">
                    {excluidos.map((ex, idx) => (
                      <div key={`${ex.orderName}-${idx}`} className="py-2 flex items-center justify-between gap-2">
                        <div>
                          <span className="font-mono font-bold text-slate-800">{ex.orderName}</span>
                          <span className="text-slate-500 ml-2">{ex.clienteNombre}</span>
                          <span className="text-slate-400 ml-2">({ex.fecha})</span>
                        </div>
                        <span className="text-[11px] px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-medium">
                          {ex.motivo}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Columna Derecha: Configuración SAT y Timbrado */}
          <div className="lg:col-span-4 space-y-4">
            <div className="bg-white rounded-2xl border p-5 shadow-sm space-y-4 text-xs">
              <div className="pb-2 border-b flex items-center justify-between">
                <h2 className="font-bold text-slate-800 uppercase tracking-wider">
                  Datos Fiscales SAT (CFDI Global)
                </h2>
                <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 font-bold text-[11px]">
                  4.0
                </span>
              </div>

              {empresaActiva && (
                <div className="p-3 rounded-xl bg-slate-50 border space-y-1">
                  <div className="text-[11px] text-slate-400 uppercase font-semibold">Empresa Emisora</div>
                  <div className="font-bold text-slate-800">{empresaActiva.nombreCorto}</div>
                  <div className="font-mono text-[11px] text-slate-600">
                    RFC: {empresaActiva.rfc} • Serie: {empresaActiva.serie} • C.P. {empresaActiva.codigoPostal}
                  </div>
                </div>
              )}

              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1 text-emerald-950">
                <div className="font-bold flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  Receptor Genérico SAT
                </div>
                <div className="font-mono text-[11px]">
                  XAXX010101000 • PUBLICO EN GENERAL
                </div>
                <div className="text-[11px] text-emerald-800">
                  Régimen 616 • Uso S01 • Clave SAT 01010101 (ACT)
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Periodicidad</label>
                  <select
                    value={periodicidad}
                    onChange={(e) => setPeriodicidad(e.target.value)}
                    className="w-full px-3 py-2 border rounded-lg bg-white font-semibold"
                  >
                    <option value="01">01 - Diario</option>
                    <option value="02">02 - Semanal</option>
                    <option value="03">03 - Quincenal</option>
                    <option value="04">04 - Mensual</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Mes del periodo</label>
                  <select
                    value={meses}
                    onChange={(e) => setMeses(e.target.value)}
                    className="w-full px-3 py-2 border rounded-lg bg-white font-semibold"
                  >
                    {MESES_SAT.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Año</label>
                  <input
                    type="number"
                    value={año}
                    onChange={(e) => setAño(e.target.value)}
                    className="w-full px-3 py-2 border rounded-lg bg-white font-semibold"
                  />
                </div>

                <div className="col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">
                    Forma de Pago (Mayor monto en el mes)
                  </label>
                  <select
                    value={formaPago}
                    onChange={(e) => setFormaPago(e.target.value)}
                    className="w-full px-3 py-2 border rounded-lg bg-white font-semibold"
                  >
                    <option value="04">04 - Tarjeta de crédito</option>
                    <option value="28">28 - Tarjeta de débito</option>
                    <option value="31">31 - Intermediario pagos</option>
                    <option value="03">03 - Transferencia electrónica de fondos</option>
                    <option value="01">01 - Efectivo</option>
                    <option value="99">99 - Por definir</option>
                  </select>
                </div>

                <div className="col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">
                    Fecha de Emisión del CFDI
                  </label>
                  <input
                    type="date"
                    value={fechaEmision}
                    min={minFechaEmision}
                    max={maxFechaEmision}
                    onChange={(e) => setFechaEmision(e.target.value)}
                    className="w-full px-3 py-2 border rounded-lg bg-white font-medium"
                  />
                </div>
              </div>
            </div>

            {/* Tarjeta oscura de Timbrado */}
            <div className="bg-slate-900 text-white rounded-2xl p-5 shadow-md space-y-4">
              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between text-slate-300">
                  <span>Tickets incluidos:</span>
                  <span className="font-mono font-bold text-white">{pedidosSeleccionados.length}</span>
                </div>
                <div className="flex justify-between text-slate-300">
                  <span>Subtotal:</span>
                  <span className="font-mono font-semibold text-white">
                    ${totales.subtotal.toLocaleString("es-MX", { minimumFractionDigits: 2 })}
                  </span>
                </div>
                <div className="flex justify-between text-slate-300">
                  <span>IVA (16%):</span>
                  <span className="font-mono font-semibold text-white">
                    ${totales.iva.toLocaleString("es-MX", { minimumFractionDigits: 2 })}
                  </span>
                </div>
                <div className="pt-2 border-t border-slate-700 flex justify-between text-sm font-extrabold">
                  <span>TOTAL GLOBAL:</span>
                  <span className="font-mono text-emerald-400">
                    ${totales.total.toLocaleString("es-MX", { minimumFractionDigits: 2 })} MXN
                  </span>
                </div>
              </div>

              {pacError && (
                <div className="p-3 bg-red-950/80 border border-red-800 rounded-xl text-xs text-red-200 space-y-1">
                  <div className="font-bold flex items-center gap-1.5 text-red-300">
                    <AlertCircle className="h-4 w-4 text-red-400 shrink-0" />
                    Error del PAC:
                  </div>
                  <p>{pacError}</p>
                </div>
              )}

              <button
                type="button"
                disabled={pedidosSeleccionados.length === 0 || timbrando}
                onClick={handleTimbrar}
                className={`w-full py-3.5 px-4 rounded-xl font-bold text-sm transition flex items-center justify-center gap-2 ${
                  pedidosSeleccionados.length > 0 && !timbrando
                    ? "bg-blue-600 hover:bg-blue-500 text-white shadow-lg cursor-pointer"
                    : "bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700"
                }`}
              >
                {timbrando ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    {timbrandoMsg}
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4 text-amber-300" />
                    <Send className="h-4 w-4" />
                    Timbrar Factura Global CFDI 4.0
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
