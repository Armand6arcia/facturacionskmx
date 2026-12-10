"use client";

import { useState, useRef, useEffect } from "react";
import {
  X,
  Building2,
  Check,
  AlertCircle,
  FileUp,
  FileText,
  Loader2,
  Sparkles,
  Edit2,
} from "lucide-react";
import {
  getRegimenesPermitidosParaRfc,
  isUsoCfdiCompatibleConRegimen,
  REGIMENES_FISCALES_SAT,
  USOS_CFDI_SAT,
  validarRegimenFiscalSat,
} from "@/lib/sat/regimen-validator";

interface NewClientModalProps {
  isOpen: boolean;
  onClose: () => void;
  onClientCreated: (client: any) => void;
  clientToEdit?: any | null;
  onClientUpdated?: (client: any) => void;
}

export function NewClientModal({
  isOpen,
  onClose,
  onClientCreated,
  clientToEdit,
  onClientUpdated,
}: NewClientModalProps) {
  const [rfc, setRfc] = useState("");
  const [razonSocial, setRazonSocial] = useState("");
  const [codigoPostal, setCodigoPostal] = useState("");
  const [regimenFiscal, setRegimenFiscal] = useState("601");
  const [usoCfdi, setUsoCfdi] = useState("G03");
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [parsingPdf, setParsingPdf] = useState(false);
  const [pdfSuccess, setPdfSuccess] = useState<string | null>(null);
  const [csfRegimenes, setCsfRegimenes] = useState<{ code: string; desc: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (clientToEdit) {
      setRfc(clientToEdit.rfc || "");
      setRazonSocial(clientToEdit.razonSocial || "");
      setCodigoPostal(clientToEdit.codigoPostal || "");
      setRegimenFiscal(clientToEdit.regimenFiscal || "601");
      setUsoCfdi(clientToEdit.usoCfdiDefault || "G03");
      setEmail(clientToEdit.email || "");
      setPdfSuccess(null);
      setCsfRegimenes([]);
      setError(null);
    } else {
      setRfc("");
      setRazonSocial("");
      setCodigoPostal("");
      setRegimenFiscal("601");
      setUsoCfdi("G03");
      setEmail("");
      setPdfSuccess(null);
      setCsfRegimenes([]);
      setError(null);
    }
  }, [isOpen, clientToEdit]);

  if (!isOpen) return null;

  const handleCsfUpload = async (file: File) => {
    if (!file) return;

    if (!file.name.toLowerCase().endsWith(".pdf") && file.type !== "application/pdf") {
      setError("El archivo debe ser un documento PDF del SAT.");
      return;
    }

    setParsingPdf(true);
    setError(null);
    setPdfSuccess(null);

    try {
      const formData = new FormData();
      formData.append("file", file);

      const res = await fetch("/api/clientes/parse-csf", {
        method: "POST",
        body: formData,
      });

      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "No se pudo leer la constancia fiscal");
      }

      const { data } = json;
      if (data) {
        if (data.rfc) setRfc(data.rfc);
        if (data.razonSocial) setRazonSocial(data.razonSocial);
        if (data.codigoPostal) setCodigoPostal(data.codigoPostal);
        if (data.regimenFiscal) setRegimenFiscal(data.regimenFiscal);
        if (data.usoCfdiSugerido) setUsoCfdi(data.usoCfdiSugerido);
        setCsfRegimenes(Array.isArray(data.regimenesVigentes) ? data.regimenesVigentes : []);

        if (data.regimenDetectado === false) {
          setError(
            "Se extrajo RFC, Razón Social y C.P., pero no se pudo identificar el Régimen Fiscal en el PDF. Selecciónalo manualmente antes de guardar."
          );
        }

        setPdfSuccess(
          `Constancia procesada: ${data.rfc} (${data.tipoPersona === "MORAL" ? "Persona Moral" : "Persona Física"}). ${
            data.regimenDetectado
              ? `Régimen detectado: ${data.regimenFiscal}${data.regimenFiscalDesc ? ` - ${data.regimenFiscalDesc}` : ""}.`
              : "Verifica el régimen fiscal."
          }`
        );
      }
    } catch (err: any) {
      setError(err.message || "Error al leer el archivo PDF.");
    } finally {
      setParsingPdf(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleCsfUpload(e.dataTransfer.files[0]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const check = validarRegimenFiscalSat({
      rfc: rfc.trim().toUpperCase(),
      regimenFiscal,
      usoCfdi,
    });
    if (!check.valid) {
      setError(check.error || "El régimen fiscal o Uso CFDI no es válido para este RFC.");
      return;
    }

    setLoading(true);

    try {
      if (clientToEdit) {
        // Modo Edición: PUT /api/clientes
        const res = await fetch("/api/clientes", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: clientToEdit.id,
            rfc: rfc.trim().toUpperCase(),
            razonSocial: razonSocial.trim().toUpperCase(),
            codigoPostal: codigoPostal.trim(),
            regimenFiscal,
            usoCfdiDefault: usoCfdi,
            email: email.trim() || null,
          }),
        });

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Error al actualizar cliente");
        }

        if (onClientUpdated) onClientUpdated(data.cliente);
        onClose();
      } else {
        // Modo Creación: POST /api/clientes
        const savedEmpresaId =
          document.cookie.match(/sk_active_empresa_id=([^;]+)/)?.[1] ||
          localStorage.getItem("sk_active_empresa_id");

        const res = await fetch("/api/clientes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            rfc: rfc.trim().toUpperCase(),
            razonSocial: razonSocial.trim().toUpperCase(),
            codigoPostal: codigoPostal.trim(),
            regimenFiscal,
            usoCfdiDefault: usoCfdi,
            email: email.trim() || null,
            empresaId: savedEmpresaId ? decodeURIComponent(savedEmpresaId) : undefined,
          }),
        });

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Error al registrar cliente");
        }

        onClientCreated(data.cliente);
        onClose();
      }
    } catch (err: any) {
      setError(err.message || "Error al procesar cliente");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="bg-white rounded-xl shadow-2xl max-w-xl w-full overflow-hidden border">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b bg-slate-50">
          <div className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-blue-600" />
            <h3 className="font-semibold text-slate-800">
              {clientToEdit ? "Editar Cliente Fiscal (CFDI 4.0)" : "Alta de Cliente Fiscal (CFDI 4.0)"}
            </h3>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1 rounded-md"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 space-y-4 max-h-[85vh] overflow-y-auto">
          {/* Constancia de Situacion Fiscal Dropzone */}
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDrop}
            className={`border-2 border-dashed rounded-xl p-4 text-center transition-colors ${
              parsingPdf
                ? "border-blue-400 bg-blue-50/50"
                : pdfSuccess
                ? "border-emerald-400 bg-emerald-50/40"
                : "border-slate-300 hover:border-blue-400 bg-slate-50/60"
            }`}
          >
            <input
              type="file"
              ref={fileInputRef}
              accept=".pdf,application/pdf"
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  handleCsfUpload(e.target.files[0]);
                }
              }}
            />

            {parsingPdf ? (
              <div className="flex flex-col items-center justify-center py-2 gap-2 text-blue-700">
                <Loader2 className="h-6 w-6 animate-spin" />
                <span className="text-sm font-semibold">
                  Extrayendo datos fiscales del PDF...
                </span>
                <span className="text-xs text-slate-500">
                  Limpiando razón social según normatividad CFDI 4.0 del SAT
                </span>
              </div>
            ) : pdfSuccess ? (
              <div className="flex items-center justify-between gap-3 text-left">
                <div className="flex items-start gap-2.5">
                  <div className="p-1.5 rounded-lg bg-emerald-100 text-emerald-700 mt-0.5">
                    <Check className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-emerald-800">{pdfSuccess}</p>
                    <p className="text-[11px] text-emerald-700">
                      Razón social, RFC, Código Postal y Régimen Fiscal autocompletados.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="text-xs font-semibold text-emerald-700 hover:text-emerald-900 underline whitespace-nowrap"
                >
                  Subir otro PDF
                </button>
              </div>
            ) : (
              <div
                onClick={() => fileInputRef.current?.click()}
                className="cursor-pointer flex flex-col items-center justify-center py-2 gap-1.5"
              >
                <div className="p-2 rounded-full bg-blue-100 text-blue-600 mb-1">
                  <FileUp className="h-5 w-5" />
                </div>
                <div className="flex items-center gap-1.5">
                  <Sparkles className="h-4 w-4 text-amber-500" />
                  <span className="text-sm font-bold text-slate-800">
                    Cargar Constancia de Situación Fiscal (PDF)
                  </span>
                </div>
                <p className="text-xs text-slate-500 max-w-sm">
                  Arrastra aquí el archivo oficial del SAT o haz clic para autollenar todos los campos sin errores de captura.
                </p>
              </div>
            )}
          </div>

          {error && (
            <div className="flex items-center gap-2 p-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Manual / Verified Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                RFC (12 o 13 caracteres) *
              </label>
              <input
                type="text"
                required
                maxLength={13}
                value={rfc}
                onChange={(e) => setRfc(e.target.value.toUpperCase())}
                placeholder="EKU9003173C9"
                className="w-full px-3 py-2 border rounded-lg text-sm focus:ring-2 focus:ring-blue-500 font-mono uppercase bg-white"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider">
                  Razón Social o Nombre Completo *
                </label>
                <span className="text-[11px] text-slate-500">
                  (Sin régimen societario como S.A. de C.V.)
                </span>
              </div>
              <input
                type="text"
                required
                value={razonSocial}
                onChange={(e) => setRazonSocial(e.target.value.toUpperCase())}
                placeholder="KOCARE BEAUTY"
                className="w-full px-3 py-2 border rounded-lg text-sm focus:ring-2 focus:ring-blue-500 uppercase bg-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                  Código Postal Fiscal *
                </label>
                <input
                  type="text"
                  required
                  maxLength={5}
                  value={codigoPostal}
                  onChange={(e) => setCodigoPostal(e.target.value)}
                  placeholder="06600"
                  className="w-full px-3 py-2 border rounded-lg text-sm focus:ring-2 focus:ring-blue-500 bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                  Régimen Fiscal *
                </label>
                <select
                  value={regimenFiscal}
                  onChange={(e) => {
                    const nextRegimen = e.target.value;
                    setRegimenFiscal(nextRegimen);
                    if (!isUsoCfdiCompatibleConRegimen(usoCfdi, nextRegimen)) {
                      setUsoCfdi(nextRegimen === "616" || nextRegimen === "605" ? "S01" : "G03");
                    }
                  }}
                  className="w-full px-3 py-2 border rounded-lg text-sm bg-white focus:ring-2 focus:ring-blue-500"
                >
                  {getRegimenesPermitidosParaRfc(rfc).map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.code} - {r.label}
                    </option>
                  ))}
                  {!getRegimenesPermitidosParaRfc(rfc).some((r) => r.code === regimenFiscal) && regimenFiscal && (
                    <option value={regimenFiscal} disabled>
                      {regimenFiscal} - {REGIMENES_FISCALES_SAT.find((r) => r.code === regimenFiscal)?.label || "Régimen no corresponde al RFC"}
                    </option>
                  )}
                </select>
                {csfRegimenes.length > 1 && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    <span className="text-[10px] text-slate-500 w-full">Regímenes vigentes en la constancia:</span>
                    {csfRegimenes.map((cr) => (
                      <button
                        key={cr.code}
                        type="button"
                        onClick={() => {
                          setRegimenFiscal(cr.code);
                          if (!isUsoCfdiCompatibleConRegimen(usoCfdi, cr.code)) {
                            setUsoCfdi(cr.code === "616" || cr.code === "605" ? "S01" : "G03");
                          }
                        }}
                        className={`text-[10px] px-2 py-0.5 rounded border font-semibold transition ${
                          regimenFiscal === cr.code
                            ? "bg-blue-600 text-white border-blue-600"
                            : "bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100"
                        }`}
                      >
                        {cr.code}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                Uso de CFDI por Defecto
              </label>
              <select
                value={usoCfdi}
                onChange={(e) => setUsoCfdi(e.target.value)}
                className="w-full px-3 py-2 border rounded-lg text-sm bg-white focus:ring-2 focus:ring-blue-500"
              >
                {USOS_CFDI_SAT.filter((u) =>
                  u.regimenesPermitidos.includes(regimenFiscal)
                ).map((u) => (
                  <option key={u.code} value={u.code}>
                    {u.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider">
                  Correo Electrónico (opcional)
                </label>
                <span className="text-[11px] text-slate-400">
                  Para envío de factura y actualización en Factura.com
                </span>
              </div>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="cliente@ejemplo.com"
                className="w-full px-3 py-2 border rounded-lg text-sm focus:ring-2 focus:ring-blue-500 bg-white"
              />
            </div>

            <div className="pt-4 flex items-center justify-end gap-3 border-t">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-sm text-slate-600 hover:text-slate-800 rounded-lg hover:bg-slate-100"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={loading || parsingPdf}
                className="flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-sm disabled:opacity-50"
              >
                {loading ? (
                  "Guardando..."
                ) : (
                  <>
                    <Check className="h-4 w-4" />
                    {clientToEdit ? "Actualizar Cliente" : "Guardar Cliente"}
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
