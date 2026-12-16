import { useId, useState } from "react";
import { IconoChevronAbajo } from "./Iconos";

// Desplegable de un proyecto. La cabecera muestra, en este orden, el código, la descripción, el
// cliente, si se pasa `nota` ({ etiqueta, texto }), una línea de texto libre debajo, y si se pasa
// `importe` ({ etiqueta, valor } con el valor ya formateado), un importe a la derecha. El cuerpo (children) es libre: ahí van el detalle, los indicadores y las acciones de cada
// proyecto. Sin children muestra un texto por defecto.
export default function AcordeonProyecto({ proyecto, importe, nota, abiertoInicial = false, children }) {
  const [abierto, setAbierto] = useState(abiertoInicial);
  const idCuerpo = useId();

  return (
    <div className="overflow-hidden rounded-xl border border-salvia-900/10 bg-white shadow-sm">
      <h3>
        <button
          type="button"
          onClick={() => setAbierto((a) => !a)}
          aria-expanded={abierto}
          aria-controls={idCuerpo}
          className="flex w-full items-center gap-4 px-5 py-4 text-left transition-colors hover:bg-salvia-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-salvia"
        >
          <span className="shrink-0 self-start rounded-md bg-salvia-100 px-2 py-0.5 font-mono text-xs font-semibold text-salvia-800 sm:self-center">
            {proyecto.name}
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:gap-4">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-salvia-950">
                {proyecto.nombre || proyecto.descripcion || "Sin nombre"}
              </span>
              <span className="block truncate text-xs text-salvia-950/50">{proyecto.cliente || "Sin cliente"}</span>
              {nota?.texto && (
                <span className="mt-1 line-clamp-2 whitespace-pre-line break-words text-xs text-salvia-950/70" title={nota.texto}>
                  <span className="font-semibold text-salvia-950/50">{nota.etiqueta}: </span>
                  {nota.texto}
                </span>
              )}
            </span>
            {importe && (
              <span className="shrink-0 sm:text-right">
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-salvia-950/40">
                  {importe.etiqueta}
                </span>
                <span className="block text-sm font-semibold tabular-nums text-salvia-950">{importe.valor}</span>
              </span>
            )}
          </span>
          <IconoChevronAbajo
            className={`h-4 w-4 shrink-0 text-salvia-950/50 transition-transform ${abierto ? "rotate-180" : ""}`}
          />
        </button>
      </h3>

      {abierto && (
        <div id={idCuerpo} role="region" className="border-t border-salvia-900/10 bg-salvia-50/50 px-5 py-4">
          {children ?? (
            <p className="text-sm text-salvia-950/50">Todavía no hay información para este proyecto.</p>
          )}
        </div>
      )}
    </div>
  );
}
