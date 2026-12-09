import { useEffect, useRef, useState } from "react";
import IconoBuscar from "../componentes/IconoBuscar";

// Filtro del calendario para quien aprueba (coordinación, CEO y Administración): elegir varias personas
// (p. ej. Juan, Sonia y Laura) y ver solo sus filas. Sin nadie elegido se ven todas.
// `personas`: [{usuario, nombre}]. `seleccion`: usuarios elegidos. `onChange(usuarios)`.
//
// El botón tiene siempre el mismo ancho y la lista se abre siempre en el mismo sitio: al marcar o
// desmarcar personas no se mueve nada (antes el botón crecía con los nombres y aparecía «Ver todas» a
// su lado, y todo saltaba de un lado a otro).

function resumen(elegidas) {
  if (!elegidas.length) return "Todas las personas";
  if (elegidas.length === 1) return elegidas[0].nombre;
  return `${elegidas.length} personas`;
}

export default function FiltroPersonas({ personas, seleccion, yo, onChange }) {
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState("");
  const contenedor = useRef(null);

  // Cerrar al hacer clic fuera
  useEffect(() => {
    if (!abierto) return;
    const alPulsar = (e) => {
      if (!contenedor.current?.contains(e.target)) setAbierto(false);
    };
    document.addEventListener("mousedown", alPulsar);
    return () => document.removeEventListener("mousedown", alPulsar);
  }, [abierto]);

  const elegidas = personas.filter((p) => seleccion.includes(p.usuario));
  const busqueda = texto.trim().toLowerCase();
  const visibles = busqueda ? personas.filter((p) => p.nombre.toLowerCase().includes(busqueda)) : personas;

  const alternar = (usuario) =>
    onChange(seleccion.includes(usuario) ? seleccion.filter((u) => u !== usuario) : [...seleccion, usuario]);

  return (
    <div ref={contenedor} className="relative w-56">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={abierto}
        onClick={() => {
          setTexto("");
          setAbierto((a) => !a);
        }}
        className={`flex w-full items-center gap-2 rounded-full border bg-white px-3 py-1.5 text-sm font-medium text-salvia-950/80 hover:border-salvia-900 hover:bg-salvia hover:text-salvia-950 ${
          elegidas.length ? "border-salvia-900 bg-salvia-50" : "border-salvia-900/20"
        }`}
      >
        <span className="shrink-0 text-salvia-950/50">Ver:</span>
        <span className="min-w-0 flex-1 truncate text-left">{resumen(elegidas)}</span>
        <span aria-hidden="true" className="shrink-0 text-xs">
          ▾
        </span>
      </button>

      {abierto && (
        <div className="absolute right-0 top-full z-40 mt-1 w-72 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-salvia-900/15 bg-white shadow-lg">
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
              placeholder="Buscar persona…"
              aria-label="Buscar persona"
              className="w-full rounded-lg border border-salvia-900/15 py-1.5 pl-8 pr-2 text-sm focus:border-salvia-900 focus:outline-none"
            />
          </div>
          <ul role="listbox" aria-multiselectable="true" className="max-h-72 overflow-y-auto py-1 text-sm">
            {visibles.length === 0 && <li className="px-3 py-2 text-salvia-950/50">Nadie con ese nombre.</li>}
            {visibles.map((p) => {
              const marcada = seleccion.includes(p.usuario);
              return (
                <li key={p.usuario} role="option" aria-selected={marcada}>
                  <label className="flex cursor-pointer items-center gap-2 px-3 py-1.5 hover:bg-salvia-50">
                    <input
                      type="checkbox"
                      checked={marcada}
                      onChange={() => alternar(p.usuario)}
                      className="h-4 w-4 shrink-0 accent-salvia-900"
                    />
                    <span className="truncate">{p.nombre}</span>
                    {p.usuario === yo && <span className="shrink-0 text-xs text-salvia-950/50">(tú)</span>}
                  </label>
                </li>
              );
            })}
          </ul>
          <div className="flex justify-between border-t border-salvia-900/10 px-3 py-2 text-xs">
            <button
              type="button"
              onClick={() => onChange([])}
              disabled={!elegidas.length}
              className="font-medium text-salvia-950/60 hover:text-salvia-950 disabled:opacity-40"
            >
              Ver todas
            </button>
            <button type="button" onClick={() => setAbierto(false)} className="font-semibold text-salvia-950 hover:underline">
              Hecho
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
