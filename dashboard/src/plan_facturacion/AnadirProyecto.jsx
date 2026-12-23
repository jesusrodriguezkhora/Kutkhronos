import { useState } from "react";
import { useFrappeGetCall, useFrappePostCall } from "frappe-react-sdk";
import Modal from "../componentes/Modal";
import IconoBuscar from "../componentes/IconoBuscar";
import { ESTILOS } from "../lib/estilos";
import { mensajeDeError } from "../lib/errores";
import { ESTADO_CERRADO } from "../proyectos/opciones";

// Buscador para añadir a tu vista del plan de facturación el proyecto de otra persona (por código, nombre o
// cliente). Solo hace que se vea: no crea ni duplica nada, ni cambia sus coordinadores.
export default function AnadirProyecto({ onCerrar, onAnadido }) {
  const [texto, setTexto] = useState("");
  const [error, setError] = useState(null);
  const { data, isLoading } = useFrappeGetCall(
    "prototipo.api.historico.buscar_proyectos_plan",
    { texto },
    undefined,
    { revalidateOnFocus: false, keepPreviousData: true }
  );
  const proyectos = data?.message ?? [];
  const { call, loading } = useFrappePostCall("prototipo.api.historico.anadir_proyecto_plan");

  const anadir = async (proyecto) => {
    setError(null);
    try {
      await call({ proyecto });
      onAnadido();
    } catch (err) {
      setError(mensajeDeError(err));
    }
  };

  return (
    <Modal titulo="Añadir proyecto a tu vista" subtitulo="Plan de facturación" onCerrar={onCerrar} ancho="max-w-xl">
      <div className="space-y-3 p-6">
        <div className="relative">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-salvia-950/40">
            <IconoBuscar />
          </span>
          <input
            type="search"
            autoFocus
            aria-label="Buscar proyecto"
            placeholder="Código, nombre o cliente"
            className={`${ESTILOS.claro.campo} pl-9`}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
          />
        </div>

        <ul className="max-h-80 divide-y divide-salvia-900/10 overflow-y-auto rounded-lg border border-salvia-900/10">
          {proyectos.map((p) => (
            <li key={p.name} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
              <div className="min-w-0">
                <div className="truncate font-medium text-salvia-950">{p.nombre || "—"}</div>
                <div className="truncate text-xs text-salvia-950/50">
                  <span className="font-mono">{p.name}</span>
                  {p.cliente && ` · ${p.cliente}`}
                  {p.estado === ESTADO_CERRADO && " · 🔒 Cerrado"}
                </div>
              </div>
              {p.en_vista ? (
                <span className="shrink-0 text-xs text-salvia-950/40">Ya en tu vista</span>
              ) : (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => anadir(p.name)}
                  className="shrink-0 rounded-md bg-salvia-900 px-3 py-1 text-xs font-semibold text-salvia-200 hover:bg-salvia hover:text-salvia-950 disabled:opacity-40"
                >
                  Añadir
                </button>
              )}
            </li>
          ))}
          {!isLoading && proyectos.length === 0 && (
            <li className="px-3 py-6 text-center text-sm text-salvia-950/50">Ningún proyecto coincide.</li>
          )}
        </ul>

        <p className="text-xs text-salvia-950/50">
          Solo salen proyectos aceptados o cerrados (no acuerdos marco: se planifican sus contratos basados). Añadir
          un proyecto no cambia sus coordinadores ni su plan: solo lo ves y puedes trabajar en él.
        </p>
        {error && <p className="text-sm text-red-700">{error}</p>}
      </div>
    </Modal>
  );
}
