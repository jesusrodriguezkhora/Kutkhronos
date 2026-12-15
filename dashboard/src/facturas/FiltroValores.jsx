import { useEffect, useRef, useState } from "react";
import IconoBuscar from "../componentes/IconoBuscar";
import { normalizar } from "./calculo";

// Desplegable para filtrar por varios valores a la vez (p. ej., varios clientes), con buscador y
// cuántas filas tiene cada uno. Sin nada elegido, no filtra.
// opciones: [{valor, texto, cuenta}]. seleccion: valores elegidos. onChange(valores).
export default function FiltroValores({ etiqueta, todos, opciones, seleccion, onChange }) {
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState("");
  const contenedor = useRef(null);

  useEffect(() => {
    if (!abierto) return;
    const alPulsar = (e) => !contenedor.current?.contains(e.target) && setAbierto(false);
    document.addEventListener("mousedown", alPulsar);
    return () => document.removeEventListener("mousedown", alPulsar);
  }, [abierto]);

  const buscado = normalizar(texto.trim());
  const visibles = buscado ? opciones.filter((o) => normalizar(o.texto).includes(buscado)) : opciones;
  const alternar = (valor) =>
    onChange(seleccion.includes(valor) ? seleccion.filter((v) => v !== valor) : [...seleccion, valor]);
  const resumen =
    seleccion.length === 0
      ? todos
      : seleccion.length === 1
        ? opciones.find((o) => o.valor === seleccion[0])?.texto ?? seleccion[0]
        : `${seleccion.length} elegidos`;

  return (
    <div ref={contenedor} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={abierto}
        onClick={() => {
          setTexto("");
          setAbierto((a) => !a);
        }}
        className={`flex w-56 items-center gap-2 rounded-lg border bg-white px-3 py-1.5 text-sm hover:border-salvia-900 ${
          seleccion.length ? "border-salvia-900 bg-salvia-50 font-medium" : "border-salvia-900/20"
        }`}
      >
        <span className="shrink-0 text-salvia-950/50">{etiqueta}:</span>
        <span className="min-w-0 flex-1 truncate text-left">{resumen}</span>
        <span aria-hidden="true" className="shrink-0 text-xs">
          ▾
        </span>
      </button>

      {abierto && (
        <div className="absolute left-0 top-full z-40 mt-1 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-salvia-900/15 bg-white shadow-lg">
          <div className="relative border-b border-salvia-900/10 p-2">
            <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-salvia-950/40">
              <IconoBuscar />
            </span>
            <input
              type="text"
              autoFocus
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && setAbierto(false)}
              placeholder="Buscar…"
              aria-label={`Buscar ${etiqueta.toLowerCase()}`}
              className="w-full rounded-lg border border-salvia-900/15 py-1.5 pl-8 pr-2 text-sm focus:border-salvia-900 focus:outline-none"
            />
          </div>
          <ul role="listbox" aria-multiselectable="true" className="max-h-80 overflow-y-auto py-1 text-sm">
            {visibles.length === 0 && <li className="px-3 py-2 text-salvia-950/50">Nada coincide.</li>}
            {visibles.map((o) => {
              const marcado = seleccion.includes(o.valor);
              return (
                <li key={o.valor} role="option" aria-selected={marcado}>
                  <button
                    type="button"
                    onClick={() => alternar(o.valor)}
                    className={`flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-salvia-50 ${marcado ? "font-medium" : ""}`}
                  >
                    <span
                      aria-hidden="true"
                      className={`grid h-4 w-4 shrink-0 place-items-center rounded border text-[10px] font-bold ${
                        marcado ? "border-salvia-900 bg-salvia-900 text-white" : "border-salvia-900/30"
                      }`}
                    >
                      {marcado ? "✓" : ""}
                    </span>
                    <span className="min-w-0 flex-1 truncate" title={o.texto}>
                      {o.texto}
                    </span>
                    <span className="shrink-0 text-xs text-salvia-950/40">{o.cuenta}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {seleccion.length > 0 && (
            <div className="border-t border-salvia-900/10 p-2 text-right">
              <button type="button" onClick={() => onChange([])} className="rounded px-2 py-1 text-xs font-medium hover:bg-salvia-900/5">
                Quitar filtro
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
