import { useEffect, useRef, useState } from "react";
import IconoBuscar from "../componentes/IconoBuscar";
import { SelectorAlcance } from "./Comparado";

// Filtros de las vistas Mes y Año (las dos comparaciones): un botón «Filtros» que abre un panel con
// - Personas: ver solo las elegidas.
// - Proyectos: «Mis proyectos / Todos» (solo para quien no tiene la vista completa) y proyectos concretos.
// Con un filtro de proyectos, solo cuentan las horas de esos proyectos (no Comercial, Interno, etc.).

// Qué proyectos cuentan con los filtros puestos: null si cuentan todas las horas; si no, una función
// que dice si un código de proyecto pasa el filtro.
export function filtroDeProyectos(elegidos, soloMios, misProyectos) {
  if (!elegidos.length && !soloMios) return null;
  return (proyecto) => (!elegidos.length || elegidos.includes(proyecto)) && (!soloMios || misProyectos.includes(proyecto));
}

// Lista con buscador y casillas. items: [{clave, texto, detalle}]
function ListaMarcable({ items, elegidos, onChange, buscar, vacio }) {
  const [texto, setTexto] = useState("");
  const busqueda = texto.trim().toLowerCase();
  const visibles = busqueda
    ? items.filter((i) => `${i.texto} ${i.detalle ?? ""}`.toLowerCase().includes(busqueda))
    : items;
  const alternar = (clave) => onChange(elegidos.includes(clave) ? elegidos.filter((c) => c !== clave) : [...elegidos, clave]);

  return (
    <div className="overflow-hidden rounded-lg border border-salvia-900/15">
      <div className="relative border-b border-salvia-900/10 p-1.5">
        <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-salvia-950/40">
          <IconoBuscar />
        </span>
        <input
          type="text"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder={buscar}
          aria-label={buscar}
          className="w-full rounded-md border border-salvia-900/15 py-1 pl-7 pr-2 text-sm focus:border-salvia-900 focus:outline-none"
        />
      </div>
      <ul role="listbox" aria-multiselectable="true" className="max-h-44 overflow-y-auto py-1 text-sm">
        {visibles.length === 0 && <li className="px-3 py-2 text-salvia-950/50">{vacio}</li>}
        {visibles.map((i) => {
          const marcado = elegidos.includes(i.clave);
          return (
            <li key={i.clave} role="option" aria-selected={marcado}>
              <label className="flex cursor-pointer items-center gap-2 px-3 py-1.5 hover:bg-salvia-50">
                <input
                  type="checkbox"
                  checked={marcado}
                  onChange={() => alternar(i.clave)}
                  className="h-4 w-4 shrink-0 accent-salvia-900"
                />
                <span className="min-w-0 flex-1 truncate">{i.texto}</span>
                {i.detalle && <span className="shrink-0 font-mono text-xs text-salvia-950/50">{i.detalle}</span>}
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const TITULO = "mb-2 text-[0.7rem] font-semibold uppercase tracking-wider text-salvia-950/50";

// personas: [{usuario, nombre}]; proyectos: [{name, nombre, descripcion}] con horas en el periodo.
// seleccion: usuarios elegidos; elegidos: códigos de proyecto elegidos; soloMios: «Mis proyectos» puesto.
export default function FiltrosResumen({
  personas,
  yo,
  seleccion,
  onSeleccion,
  proyectos,
  elegidos,
  onElegidos,
  vistaCompleta,
  misProyectos,
  soloMios,
  onSoloMios,
}) {
  const [abierto, setAbierto] = useState(false);
  const contenedor = useRef(null);

  // Cerrar al pulsar fuera, salvo en una ventana abierta desde la página (p. ej., crear un grupo)
  useEffect(() => {
    if (!abierto) return;
    const alPulsar = (e) => {
      if (!contenedor.current?.contains(e.target) && !e.target.closest?.('[aria-modal="true"]')) setAbierto(false);
    };
    document.addEventListener("mousedown", alPulsar);
    return () => document.removeEventListener("mousedown", alPulsar);
  }, [abierto]);

  const activos = (seleccion.length ? 1 : 0) + (elegidos.length ? 1 : 0) + (soloMios ? 1 : 0);
  // Los proyectos de la lista: los del periodo (con «Mis proyectos», solo esos) y los ya elegidos
  const enLista = proyectos.filter((p) => !soloMios || misProyectos.includes(p.name));
  const itemsProyectos = [
    ...enLista,
    ...elegidos.filter((c) => !enLista.some((p) => p.name === c)).map((c) => ({ name: c })),
  ].map((p) => ({ clave: p.name, texto: p.nombre || p.descripcion || p.name, detalle: p.name }));
  const itemsPersonas = personas.map((p) => ({ clave: p.usuario, texto: p.usuario === yo ? `${p.nombre} (tú)` : p.nombre }));

  const quitarTodo = () => {
    onSeleccion([]);
    onElegidos([]);
    if (!vistaCompleta) onSoloMios(false);
  };

  return (
    <div ref={contenedor} className="relative">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={abierto}
        onClick={() => setAbierto((a) => !a)}
        className={`inline-flex items-center gap-1.5 rounded-full border bg-white px-3 py-1.5 text-sm font-medium text-salvia-950/80 hover:border-salvia-900 hover:bg-salvia hover:text-salvia-950 ${
          activos ? "border-salvia-900" : "border-salvia-900/20"
        }`}
      >
        {/* Icono "funnel" de Heroicons (MIT) */}
        <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4 opacity-70" aria-hidden="true">
          <path d="M2.628 1.601C5.028 1.206 7.49 1 10 1s4.973.206 7.372.601a.75.75 0 0 1 .628.74v2.288a2.25 2.25 0 0 1-.659 1.59l-4.682 4.683a2.25 2.25 0 0 0-.659 1.59v3.037c0 .684-.31 1.33-.844 1.757l-1.937 1.55A.75.75 0 0 1 8 18.25v-5.757a2.25 2.25 0 0 0-.659-1.591L2.659 6.22A2.25 2.25 0 0 1 2 4.629V2.34a.75.75 0 0 1 .628-.74Z" />
        </svg>
        Filtros
        {activos > 0 && <span className="rounded-full bg-salvia-900 px-1.5 text-xs font-semibold text-salvia-200">{activos}</span>}
        <span aria-hidden="true" className="text-xs">
          ▾
        </span>
      </button>

      {abierto && (
        <div
          role="dialog"
          aria-label="Filtros"
          onKeyDown={(e) => e.key === "Escape" && setAbierto(false)}
          className="absolute left-0 top-full z-40 mt-2 w-[24rem] max-w-[calc(100vw-2rem)] space-y-4 rounded-xl border border-salvia-900/15 bg-white p-4 shadow-lg"
        >
          <div>
            <p className={TITULO}>Personas</p>
            <ListaMarcable
              items={itemsPersonas}
              elegidos={seleccion}
              onChange={onSeleccion}
              buscar="Buscar persona…"
              vacio="Nadie con ese nombre."
            />
          </div>
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className={TITULO.replace("mb-2 ", "")}>Proyectos</p>
              {!vistaCompleta && <SelectorAlcance soloMios={soloMios} onCambiar={onSoloMios} />}
            </div>
            <ListaMarcable
              items={itemsProyectos}
              elegidos={elegidos}
              onChange={onElegidos}
              buscar="Buscar proyecto o código…"
              vacio={proyectos.length ? "Ningún proyecto con ese texto." : "No hay proyectos con horas en este periodo."}
            />
          </div>
          <div className="flex justify-between border-t border-salvia-900/10 pt-3 text-xs">
            <button
              type="button"
              onClick={quitarTodo}
              disabled={!activos}
              className="font-medium text-salvia-950/60 hover:text-salvia-950 disabled:opacity-40"
            >
              Quitar filtros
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