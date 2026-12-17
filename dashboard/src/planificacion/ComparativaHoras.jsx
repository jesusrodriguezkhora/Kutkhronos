import { useState } from "react";
import { useFrappeGetCall } from "frappe-react-sdk";
import { mensajeDeError } from "../lib/errores";
import BarraGrupos from "../componentes/grupos/BarraGrupos";
import { LeyendaComparado, ValorComparado } from "./Comparado";
import FiltrosResumen, { filtroDeProyectos } from "./FiltrosResumen";

// Horas cargadas frente a planificadas de un mes (columnas: sus semanas) o de un año (columnas: sus
// meses), de prototipo.api.planificacion.comparativa_horas. Dos formas de verlo:
// - Por empleado: una fila por persona con todo lo que cargó.
// - Por proyecto: una fila por proyecto (y Comercial, Interno, Formación) y, debajo, sus personas con
//   lo que cargó cada una en ese proyecto.
// Solo cuentan las semanas con la carga cerrada (el martes de la semana siguiente). Sin vacaciones.

const CABECERA = "bg-salvia-900 text-xs font-semibold uppercase tracking-wider text-salvia-200";
const CELDA = "px-3 py-2";

const VACIO = { cargado: 0, planificado: 0 };

// Pestañas pequeñas (mismo estilo que el selector de vista de la página)
function Pestanas({ opciones, valor, onCambiar, etiqueta }) {
  return (
    <div role="tablist" aria-label={etiqueta} className="inline-flex rounded-full border border-salvia-900/15 bg-white p-0.5">
      {opciones.map(([clave, texto]) => (
        <button
          key={clave}
          type="button"
          role="tab"
          aria-selected={valor === clave}
          onClick={() => onCambiar(clave)}
          className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
            valor === clave ? "bg-salvia-900 text-salvia-200" : "text-salvia-950/70 hover:bg-salvia"
          }`}
        >
          {texto}
        </button>
      ))}
    </div>
  );
}

// Selector de lo que se compara en Mes y Año (lo usa Planificacion.jsx)
export function SelectorComparacion({ valor, onCambiar }) {
  return (
    <Pestanas
      etiqueta="Qué se compara"
      valor={valor}
      onCambiar={onCambiar}
      opciones={[
        ["disponible", "Planificado vs disponible"],
        ["cargado", "Cargado vs planificado"],
      ]}
    />
  );
}

// Suma {cargado, planificado} en un acumulador
function sumar(acumulado = VACIO, d) {
  return { cargado: acumulado.cargado + (d.cargado || 0), planificado: acumulado.planificado + (d.planificado || 0) };
}

// Totales de los datos visibles, por persona, por fila (y persona dentro de la fila) y por columna
function agrupar(datos) {
  const persona = {}; // {usuario: {clave: {cargado, planificado}, total}}
  const fila = {}; // {fila: {clave, total, personas: {usuario: {clave, total}}}}
  const columna = {}; // {clave: {cargado, planificado}}
  let total = VACIO;
  for (const d of datos) {
    const p = (persona[d.empleado] ??= { total: VACIO });
    p[d.clave] = sumar(p[d.clave], d);
    p.total = sumar(p.total, d);

    const f = (fila[d.fila] ??= { total: VACIO, personas: {} });
    f[d.clave] = sumar(f[d.clave], d);
    f.total = sumar(f.total, d);
    const fp = (f.personas[d.empleado] ??= { total: VACIO });
    fp[d.clave] = sumar(fp[d.clave], d);
    fp.total = sumar(fp.total, d);

    columna[d.clave] = sumar(columna[d.clave], d);
    total = sumar(total, d);
  }
  return { persona, fila, columna, total };
}

// Celda de una columna: cargadas / planificadas, o "pendiente" si su carga aún no se ha cerrado
function Celda({ valor, columna, negrita = false, className = "" }) {
  const abierta = columna.mes ? columna.cerradas === 0 : !columna.cerrada;
  return (
    <td className={`${CELDA} text-center ${className}`}>
      {abierta ? (
        <span className="text-xs text-salvia-950/30">pendiente</span>
      ) : (
        <ValorComparado barra cargado={valor?.cargado} planificado={valor?.planificado} negrita={negrita} />
      )}
    </td>
  );
}

// Flecha para desplegar las personas de un proyecto
function Flecha({ abierta }) {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" className={`h-4 w-4 shrink-0 transition-transform ${abierta ? "rotate-90" : ""}`} aria-hidden="true">
      <path fillRule="evenodd" d="M7.21 14.77a.75.75 0 0 1 .02-1.06L11.17 10 7.23 6.29a.75.75 0 1 1 1.04-1.08l4.5 4.25a.75.75 0 0 1 0 1.08l-4.5 4.25a.75.75 0 0 1-1.06-.02Z" clipRule="evenodd" />
    </svg>
  );
}

// Cabecera de la tabla: la primera columna, una por semana o mes (se pueden abrir) y el total
function Cabecera({ info, primera, onAbrir }) {
  const esMes = Boolean(info.mes);
  return (
    <thead>
      <tr>
        <th className={`${CELDA} ${CABECERA} sticky left-0 top-0 z-30 text-left`}>{primera}</th>
        {info.columnas.map((c) => (
          <th key={c.clave} className={`${CELDA} ${CABECERA} sticky top-0 z-20 text-center`}>
            <button
              type="button"
              onClick={() => onAbrir(c)}
              title={esMes ? "Abrir esta semana" : "Ver el mes por semanas"}
              className="rounded px-1.5 py-0.5 normal-case tracking-normal hover:bg-white/10 hover:text-white"
            >
              {esMes ? c.etiqueta : <span className="capitalize">{c.etiqueta.slice(0, 3)}</span>}
            </button>
            {!esMes && c.cerradas > 0 && c.cerradas < c.semanas && (
              <div className="text-[0.6rem] font-normal normal-case tracking-normal text-salvia-200/60" title="Semanas con la carga cerrada">
                {c.cerradas} de {c.semanas} sem.
              </div>
            )}
          </th>
        ))}
        <th className={`${CELDA} ${CABECERA} sticky right-0 top-0 z-30 border-l border-l-white/10 text-center`}>
          Total {esMes ? "del mes" : "del año"}
        </th>
      </tr>
    </thead>
  );
}

function TablaPorEmpleado({ info, personas, grupos, onAbrir }) {
  return (
    <table className="min-w-full border-collapse text-sm">
      <Cabecera info={info} primera="Persona" onAbrir={onAbrir} />
      <tbody className="divide-y divide-salvia-900/10">
        {personas.map((p) => {
          const esYo = p.usuario === info.yo;
          const fondo = esYo ? "bg-amber-50" : "bg-white";
          const datos = grupos.persona[p.usuario] ?? {};
          return (
            <tr key={p.usuario}>
              <th
                scope="row"
                className={`${CELDA} ${fondo} sticky left-0 z-10 min-w-[11rem] text-left font-normal ${esYo ? "border-l-4 border-amber-400" : ""}`}
              >
                <div className={`truncate ${esYo ? "font-semibold" : "font-medium"}`}>
                  {p.nombre}
                  {esYo && <span className="ml-1 text-xs text-amber-700">(tú)</span>}
                </div>
                {!p.en_plantilla && <div className="text-xs text-salvia-950/50">fuera de plantilla</div>}
              </th>
              {info.columnas.map((c) => (
                <Celda key={c.clave} valor={datos[c.clave]} columna={c} className={fondo} />
              ))}
              <td className={`${CELDA} ${esYo ? "bg-amber-100" : "bg-salvia-50"} sticky right-0 z-10 border-l border-salvia-900/10 text-center`}>
                <ValorComparado barra {...datos.total} negrita />
              </td>
            </tr>
          );
        })}
      </tbody>
      <Pie info={info} grupos={grupos} texto="Total" />
    </table>
  );
}

function TablaPorProyecto({ info, filas, personasPorUsuario, grupos, onAbrir }) {
  // Proyectos desplegados (con sus personas debajo). Empiezan todos desplegados.
  const [plegados, setPlegados] = useState([]);
  const alternar = (fila) => setPlegados((p) => (p.includes(fila) ? p.filter((f) => f !== fila) : [...p, fila]));

  return (
    <table className="min-w-full border-collapse text-sm">
      <Cabecera info={info} primera="Proyecto · persona" onAbrir={onAbrir} />
      <tbody className="divide-y divide-salvia-900/10">
        {filas.map((f) => {
          const datos = grupos.fila[f.clave];
          const abierta = !plegados.includes(f.clave);
          const fondo = f.concepto ? "bg-salvia-50" : "bg-white";
          const usuarios = Object.keys(datos.personas).sort((a, b) =>
            (personasPorUsuario[a]?.nombre ?? a).localeCompare(personasPorUsuario[b]?.nombre ?? b)
          );
          return [
            <tr key={f.clave}>
              <th scope="row" className={`${CELDA} ${fondo} sticky left-0 z-10 min-w-[16rem] max-w-[24rem] text-left font-normal`}>
                <button
                  type="button"
                  onClick={() => alternar(f.clave)}
                  aria-expanded={abierta}
                  className="flex w-full items-start gap-1.5 text-left"
                >
                  <span className="mt-0.5 text-salvia-950/50">
                    <Flecha abierta={abierta} />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{f.titulo}</span>
                    {f.subtitulo && <span className="block truncate text-xs text-salvia-950/50">{f.subtitulo}</span>}
                  </span>
                </button>
              </th>
              {info.columnas.map((c) => (
                <Celda key={c.clave} valor={datos[c.clave]} columna={c} negrita className={fondo} />
              ))}
              <td className={`${CELDA} bg-salvia-50 sticky right-0 z-10 border-l border-salvia-900/10 text-center`}>
                <ValorComparado barra {...datos.total} negrita />
              </td>
            </tr>,
            ...(abierta
              ? usuarios.map((u) => {
                  const dp = datos.personas[u];
                  return (
                    <tr key={`${f.clave}|${u}`} className="text-salvia-950/80">
                      <th scope="row" className={`${CELDA} sticky left-0 z-10 bg-white pl-10 text-left font-normal`}>
                        <span className="truncate">
                          {personasPorUsuario[u]?.nombre ?? u}
                          {u === info.yo && <span className="ml-1 text-xs text-amber-700">(tú)</span>}
                        </span>
                      </th>
                      {info.columnas.map((c) => (
                        <Celda key={c.clave} valor={dp[c.clave]} columna={c} className="bg-white" />
                      ))}
                      <td className={`${CELDA} sticky right-0 z-10 border-l border-salvia-900/10 bg-white text-center`}>
                        <ValorComparado {...dp.total} />
                      </td>
                    </tr>
                  );
                })
              : []),
          ];
        })}
      </tbody>
      <Pie info={info} grupos={grupos} texto="Total" />
    </table>
  );
}

function Pie({ info, grupos, texto }) {
  return (
    <tfoot className="border-t border-salvia-900/15">
      <tr>
        <th scope="row" className={`${CELDA} sticky left-0 z-10 bg-salvia-100 text-left font-semibold`}>
          {texto}
        </th>
        {info.columnas.map((c) => (
          <Celda key={c.clave} valor={grupos.columna[c.clave]} columna={c} negrita className="bg-salvia-100" />
        ))}
        <td className={`${CELDA} sticky right-0 z-10 border-l border-salvia-900/10 bg-salvia-100 text-center`}>
          <ValorComparado barra {...grupos.total} negrita />
        </td>
      </tr>
    </tfoot>
  );
}

// Cabecera (periodo, filtros, grupos, agrupación y leyenda) y tabla de la comparación.
// seleccion: usuarios elegidos (vacío: todo el equipo); proyectos: códigos elegidos (vacío: todos);
// soloMios: «Mis proyectos» (true), «Todos» (false) o lo que toque según el rol (null)
export default function ComparativaHoras({
  anio,
  mes,
  seleccion = [],
  onSeleccion,
  proyectos = [],
  onProyectos,
  soloMios = null,
  onSoloMios,
  selectorPeriodo,
  onAbrirSemana,
  onAbrirMes,
}) {
  const [agrupacion, setAgrupacion] = useState("persona");
  const { data, error, isLoading } = useFrappeGetCall(
    "prototipo.api.planificacion.comparativa_horas",
    { anio, mes: mes ?? 0 },
    undefined,
    { keepPreviousData: true }
  );
  const info = data?.message;
  // «Mis proyectos» solo para quien no tiene la vista completa (CEO y Administración ven todo)
  const alcance = info ? !info.vista_completa && (soloMios ?? true) : false;
  const filtro = info ? filtroDeProyectos(proyectos, alcance, info.mis_proyectos) : null;

  let contenido = null;
  if (error) contenido = <p className="text-sm text-red-600">{mensajeDeError(error)}</p>;
  else if (!info) contenido = isLoading ? <p className="text-sm text-salvia-950/50">Cargando…</p> : null;
  else {
    const elegidas = new Set(seleccion);
    // Con un filtro de proyectos, solo esos proyectos (ni Comercial, ni Interno, ni Formación)
    const filaVisible = (fila) => !filtro || filtro(fila);
    const datos = info.datos.filter((d) => (!elegidas.size || elegidas.has(d.empleado)) && filaVisible(d.fila));
    const grupos = agrupar(datos);
    const personasPorUsuario = Object.fromEntries(info.personas.map((p) => [p.usuario, p]));
    const abrir = (c) => (info.mes ? onAbrirSemana(c.lunes) : onAbrirMes(c.mes));

    // Solo las personas y filas con algo planificado o cargado en el periodo
    const personas = info.personas.filter((p) => grupos.persona[p.usuario]);
    const filas = [
      ...info.filas
        .filter((f) => grupos.fila[f.name])
        .map((f) => ({ clave: f.name, titulo: f.nombre || f.descripcion || f.name, subtitulo: [f.cliente, f.name].filter(Boolean).join(" · ") })),
      ...info.conceptos.filter((c) => grupos.fila[c]).map((c) => ({ clave: c, titulo: c, concepto: true })),
    ];

    const algunaCerrada = info.columnas.some((c) => (info.mes ? c.cerrada : c.cerradas > 0));
    contenido = !algunaCerrada ? (
      <p className="rounded-xl border border-salvia-900/10 bg-white px-4 py-6 text-sm text-salvia-950/50">
        Ninguna semana de este periodo tiene todavía la carga cerrada (se cierra el martes de la semana siguiente).
      </p>
    ) : !personas.length ? (
      <p className="rounded-xl border border-salvia-900/10 bg-white px-4 py-6 text-sm text-salvia-950/50">
        No hay horas planificadas ni cargadas en las semanas cerradas de este periodo
        {seleccion.length || filtro ? " con estos filtros" : ""}.
      </p>
    ) : (
      <div className={`max-h-[70vh] overflow-auto rounded-xl border border-salvia-900/10 ${isLoading ? "opacity-60" : ""}`}>
        {agrupacion === "persona" ? (
          <TablaPorEmpleado info={info} personas={personas} grupos={grupos} onAbrir={abrir} />
        ) : (
          <TablaPorProyecto info={info} filas={filas} personasPorUsuario={personasPorUsuario} grupos={grupos} onAbrir={abrir} />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        {selectorPeriodo}
        {info && (
          <>
            <FiltrosResumen
              personas={info.personas}
              yo={info.yo}
              seleccion={seleccion}
              onSeleccion={onSeleccion}
              proyectos={info.filas}
              elegidos={proyectos}
              onElegidos={onProyectos}
              vistaCompleta={info.vista_completa}
              misProyectos={info.mis_proyectos}
              soloMios={alcance}
              onSoloMios={onSoloMios}
            />
            <BarraGrupos personas={info.personas} seleccion={seleccion} yo={info.yo} onSeleccion={onSeleccion} />
          </>
        )}
        <div className="ml-auto flex items-center gap-3">
          <Pestanas
            etiqueta="Agrupar"
            valor={agrupacion}
            onCambiar={setAgrupacion}
            opciones={[
              ["persona", "Por empleado"],
              ["proyecto", "Por proyecto"],
            ]}
          />
          <LeyendaComparado conBarra>
            <span className="block">Solo semanas con la carga cerrada; las demás salen como «pendiente».</span>
            {filtro && <span className="block">Con un filtro de proyectos, solo cuentan las horas de esos proyectos.</span>}
          </LeyendaComparado>
        </div>
      </div>
      {contenido}
    </div>
  );
}