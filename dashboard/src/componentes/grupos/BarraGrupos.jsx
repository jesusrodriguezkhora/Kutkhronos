import { useState } from "react";
import { createPortal } from "react-dom";
import { useFrappeGetCall } from "frappe-react-sdk";
import ModalGrupo from "./ModalGrupo";
import { colorDe } from "./colores";

// Grupos de personas guardados (prototipo.api.grupos), en una línea de etiquetas de su color, y el
// botón «+ Crear grupo». Los comparten coordinación, CEO y Administración en todo el ERP.
// - Pulsar un grupo deja la página filtrada con sus personas; volver a pulsarlo quita el filtro.
// - El lápiz de cada grupo lo abre para cambiar nombre, color o personas, o borrarlo.
// - Al crear un grupo, salen ya marcadas las personas que se están viendo, y al guardarlo se aplica.
// `personas`: [{usuario, nombre}] de la página. `seleccion`: usuarios del filtro actual (vacío: todos).
// `onSeleccion(usuarios)`: cambia el filtro de la página.

const BOTON_CREAR =
  "inline-flex items-center gap-1 rounded-full border border-dashed border-salvia-900/30 bg-white px-3 py-1 text-sm font-medium text-salvia-950/70 hover:border-salvia-900 hover:bg-salvia hover:text-salvia-950";

const mismas = (a, b) => a.length === b.length && a.every((u) => b.includes(u));

export default function BarraGrupos({ personas, seleccion, yo, onSeleccion }) {
  // null: cerrada; {grupo: null}: crear; {grupo}: editar
  const [abierto, setAbierto] = useState(null);
  const { data, mutate } = useFrappeGetCall("prototipo.api.grupos.listar_grupos", undefined, undefined, {
    revalidateOnFocus: false,
  });
  const grupos = data?.message?.grupos ?? [];

  const enLaPagina = new Set(personas.map((p) => p.usuario));
  // Solo cuentan las personas que salen en la página (las desactivadas no se pueden filtrar)
  const miembrosDe = (g) => g.miembros.filter((u) => enLaPagina.has(u));
  const elegidas = seleccion.filter((u) => enLaPagina.has(u));
  const activo = (g) => elegidas.length > 0 && mismas(miembrosDe(g), elegidas);

  const pulsar = (g) => onSeleccion(activo(g) ? [] : miembrosDe(g));

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {grupos.map((g) => {
        const color = colorDe(g.color);
        const esActivo = activo(g);
        const titulo = `${g.nombre}: ${g.nombres.join(", ")}`;
        return (
          <span
            key={g.name}
            className={`inline-flex items-center rounded-full text-sm font-semibold ring-1 ring-inset transition-colors ${
              esActivo ? color.activa : color.etiqueta
            }`}
          >
            <button
              type="button"
              aria-pressed={esActivo}
              onClick={() => pulsar(g)}
              title={esActivo ? `${titulo}\nPulsa para ver a todas las personas` : titulo}
              className="inline-flex items-center gap-1.5 rounded-l-full py-1 pl-3 pr-1.5"
            >
              <span className={`h-2 w-2 rounded-full ${esActivo ? "bg-current" : color.punto}`} aria-hidden="true" />
              {g.nombre}
              <span className="text-xs font-medium opacity-70">{miembrosDe(g).length}</span>
            </button>
            <button
              type="button"
              onClick={() => setAbierto({ grupo: g })}
              aria-label={`Editar el grupo ${g.nombre}`}
              title="Editar el grupo"
              className="grid h-full place-items-center rounded-r-full py-1 pl-1 pr-2.5 opacity-50 hover:opacity-100"
            >
              {/* Icono "pencil" de Heroicons (MIT) */}
              <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5" aria-hidden="true">
                <path d="M2.695 14.763l-1.262 3.154a.5.5 0 00.65.65l3.155-1.262a4 4 0 001.343-.885L17.5 5.5a2.121 2.121 0 00-3-3L3.58 13.42a4 4 0 00-.885 1.343z" />
              </svg>
            </button>
          </span>
        );
      })}
      <button type="button" onClick={() => setAbierto({ grupo: null })} className={BOTON_CREAR}>
        <span aria-hidden="true">+</span> Crear grupo
      </button>

      {/* En un portal: la barra de la semana es fija y con desenfoque, y recortaría la ventana */}
      {abierto &&
        createPortal(
        <ModalGrupo
          grupo={abierto.grupo}
          inicial={elegidas}
          personas={personas}
          yo={yo}
          onCerrar={() => setAbierto(null)}
          onGuardado={(miembros) => {
            mutate();
            // El grupo nuevo (o el que se estaba usando) queda aplicado con sus personas
            if (!abierto.grupo || activo(abierto.grupo)) onSeleccion(miembros.filter((u) => enLaPagina.has(u)));
          }}
          onEliminado={() => {
            mutate();
            if (activo(abierto.grupo)) onSeleccion([]);
          }}
        />,
          document.body
        )}
    </div>
  );
}
