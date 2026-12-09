import { useState } from "react";
import IconoBuscar from "../componentes/IconoBuscar";
import { anchoOcupacion, colorOcupacion, horasCortas, superaMaximo } from "./calculo";

// Texto sin tildes y en minúsculas, para buscar sin importar cómo se escriba
const normalizar = (texto) =>
  (texto || "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

// Estado de la semana de una persona, para el texto de la derecha
function estadoDe(total, maximo) {
  if (maximo == null) return { texto: `${horasCortas(total)} h`, clase: "text-salvia-950/50" };
  if (superaMaximo(total, maximo)) return { texto: `+${horasCortas(total - maximo)} h`, clase: "font-semibold text-red-700" };
  const libres = maximo - total;
  if (libres < 1e-9) return { texto: "Completa", clase: "font-semibold text-salvia-700" };
  return { texto: `${horasCortas(libres)} h libres`, clase: "text-salvia-950/60" };
}

// Equipo de la semana: cada persona con lo que lleva planificado frente a su máximo. Es también el
// filtro de la tabla: la casilla añade o quita a la persona; el nombre la deja sola en la tabla.
export default function PanelEquipo({ empleados, totales, seleccion, yo, onChange }) {
  const [texto, setTexto] = useState("");
  const [soloLibres, setSoloLibres] = useState(false);

  const buscado = normalizar(texto.trim());
  const visibles = empleados.filter((e) => {
    if (buscado && !normalizar(e.nombre).includes(buscado)) return false;
    if (soloLibres) return e.maximo != null && totales[e.usuario] < e.maximo - 1e-9;
    return true;
  });

  const alternar = (usuario) =>
    onChange(seleccion.includes(usuario) ? seleccion.filter((u) => u !== usuario) : [...seleccion, usuario]);

  const planificado = empleados.reduce((t, e) => t + (totales[e.usuario] || 0), 0);
  const capacidad = empleados.reduce((t, e) => t + (e.maximo || 0), 0);

  return (
    <aside aria-label="Equipo" className="flex flex-col overflow-hidden rounded-xl border border-salvia-900/10 bg-white">
      <div className="space-y-2 border-b border-salvia-900/10 p-3">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-sm font-bold">Equipo</h2>
          <span className="text-xs tabular-nums text-salvia-950/60" title="Planificadas / disponibles de todo el equipo">
            {horasCortas(planificado)} / {horasCortas(capacidad)} h
          </span>
        </div>
        <div className="relative">
          <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-salvia-950/40">
            <IconoBuscar />
          </span>
          <input
            type="search"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setTexto("")}
            placeholder="Buscar persona…"
            aria-label="Buscar persona"
            className="w-full rounded-lg border border-salvia-900/15 py-1.5 pl-8 pr-2 text-sm focus:border-salvia-900 focus:outline-none"
          />
        </div>
        <div className="flex items-center justify-between gap-2 text-xs">
          <label className="flex cursor-pointer items-center gap-1.5 text-salvia-950/70">
            <input
              type="checkbox"
              checked={soloLibres}
              onChange={(e) => setSoloLibres(e.target.checked)}
              className="h-3.5 w-3.5 accent-salvia-900"
            />
            Solo con horas libres
          </label>
          <span className="flex gap-2">
            <button
              type="button"
              onClick={() => onChange(empleados.map((e) => e.usuario))}
              className="font-medium text-salvia-950/60 hover:text-salvia-950 hover:underline"
            >
              Todas
            </button>
            <button
              type="button"
              onClick={() => onChange([])}
              disabled={!seleccion.length}
              className="font-medium text-salvia-950/60 hover:text-salvia-950 hover:underline disabled:opacity-40 disabled:no-underline"
            >
              Ninguna
            </button>
          </span>
        </div>
      </div>

      <ul className="max-h-64 overflow-y-auto py-1 lg:max-h-[calc(100vh-16rem)]">
        {visibles.length === 0 && <li className="px-3 py-2 text-sm text-salvia-950/50">Nadie coincide.</li>}
        {visibles.map((e) => {
          const marcada = seleccion.includes(e.usuario);
          const total = totales[e.usuario] || 0;
          const estado = estadoDe(total, e.maximo);
          return (
            <li key={e.usuario} className={`flex items-center gap-2 px-3 py-1.5 ${marcada ? "bg-salvia-100" : "hover:bg-salvia-50"}`}>
              <input
                type="checkbox"
                checked={marcada}
                onChange={() => alternar(e.usuario)}
                aria-label={`Mostrar a ${e.nombre} en la tabla`}
                className="h-4 w-4 shrink-0 accent-salvia-900"
              />
              <button
                type="button"
                onClick={() => onChange([e.usuario])}
                title={`Ver solo a ${e.nombre}`}
                className="min-w-0 flex-1 text-left"
              >
                <span className="flex items-baseline justify-between gap-2 text-sm">
                  <span className={`truncate ${marcada ? "font-semibold" : ""}`}>
                    {e.nombre}
                    {e.usuario === yo && <span className="ml-1 text-xs font-normal text-salvia-950/50">(tú)</span>}
                  </span>
                  <span className={`shrink-0 text-xs tabular-nums ${estado.clase}`}>{estado.texto}</span>
                </span>
                <span
                  className="mt-1 block h-1 overflow-hidden rounded-full bg-salvia-900/10"
                  title={e.maximo != null ? `${horasCortas(total)} de ${horasCortas(e.maximo)} h` : undefined}
                >
                  <span
                    className={`block h-full rounded-full ${colorOcupacion(total, e.maximo ?? total)}`}
                    style={{ width: `${anchoOcupacion(total, e.maximo ?? total)}%` }}
                  />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
