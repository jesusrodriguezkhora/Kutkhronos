import { useFrappeGetCall } from "frappe-react-sdk";
import { mensajeDeError } from "../lib/errores";
import BarraGrupos from "../componentes/grupos/BarraGrupos";
import Ayuda from "./Ayuda";
import FiltrosResumen, { filtroDeProyectos } from "./FiltrosResumen";
import { MESES, anchoOcupacion, colorOcupacion, horasCortas } from "./calculo";

// Resumen de la planificación de horas (prototipo.api.planificacion.resumen_horas): una fila por
// persona con lo planificado frente a lo disponible.
// - Mes: una columna por semana (las que tienen su lunes en el mes). Al pulsar una, se abre esa semana.
// - Año: una columna por mes. Al pulsar uno, se abre su resumen mensual.
// Lo disponible es la suma de la jornada de cada día laborable (sin festivos).

const CABECERA = "bg-salvia-900 text-xs font-semibold uppercase tracking-wider text-salvia-200";
const CELDA = "px-3 py-2";

// Nombre de cada concepto en el desglose del total
const NOMBRE_CONCEPTO = { Proyecto: "Proyectos" };

const porcentaje = (parte, total) => (total ? `${Math.round((parte / total) * 100)} %` : "—");

// Planificado / disponible, con una barra de ocupación debajo
function Valor({ planificado = 0, capacidad = 0, negrita = false, detalle }) {
  const excede = planificado > capacidad + 1e-9;
  const titulo = [
    `${horasCortas(planificado)} h planificadas de ${horasCortas(capacidad)} h disponibles (${porcentaje(planificado, capacidad)})`,
    detalle,
  ]
    .filter(Boolean)
    .join("\n");
  return (
    <div title={titulo} className="mx-auto w-full min-w-[4.5rem] max-w-[7rem]">
      <div className={`whitespace-nowrap text-center tabular-nums ${negrita ? "font-semibold" : ""} ${excede ? "text-red-700" : ""}`}>
        {planificado ? horasCortas(planificado) : <span className="text-salvia-950/30">0</span>}
        <span className="text-xs font-normal text-salvia-950/40"> / {horasCortas(capacidad)}</span>
      </div>
      <div className="mt-1 h-1 overflow-hidden rounded-full bg-salvia-900/10">
        <div
          className={`h-full rounded-full ${colorOcupacion(planificado, capacidad)}`}
          style={{ width: `${anchoOcupacion(planificado, capacidad)}%` }}
        />
      </div>
    </div>
  );
}

function desglose(total, conceptos) {
  if (!total) return undefined;
  return conceptos
    .filter((c) => total.conceptos[c])
    .map((c) => `${NOMBRE_CONCEPTO[c] ?? c}: ${horasCortas(total.conceptos[c])} h`)
    .join(" · ");
}

// Leyenda de los colores, en el «?» de la cabecera
function LeyendaResumen({ esMes, filtrado }) {
  return (
    <Ayuda etiqueta="Qué significan los números y colores">
      <span className="block font-semibold text-salvia-950">Horas planificadas / disponibles</span>
      {[
        ["bg-amber-400", "Menos del 50 %"],
        ["bg-salvia-400", "50-89 %"],
        ["bg-salvia-700", "90-100 %"],
        ["bg-red-500", "Por encima"],
      ].map(([color, texto]) => (
        <span key={texto} className="flex items-center gap-1.5">
          <span className={`inline-block h-1.5 w-4 rounded-full ${color}`} />
          {texto}
        </span>
      ))}
      <span className="block">Disponibles: la jornada de cada día laborable, sin festivos.</span>
      {filtrado && <span className="block">Con un filtro de proyectos, solo cuentan las horas de esos proyectos.</span>}
      <span className="block">{esMes ? "Pulsa una semana para abrirla." : "Pulsa un mes para verlo por semanas."}</span>
    </Ayuda>
  );
}

// Cabecera (periodo, filtros, grupos y leyenda) y tabla del resumen.
// seleccion: usuarios elegidos (vacío: todo el equipo); proyectos: códigos elegidos (vacío: todos);
// soloMios: «Mis proyectos» (true), «Todos» (false) o lo que toque según el rol (null)
export default function ResumenHoras({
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
  const { data, error, isLoading } = useFrappeGetCall(
    "prototipo.api.planificacion.resumen_horas",
    { anio, mes: mes ?? 0 },
    undefined,
    { keepPreviousData: true }
  );
  const info = data?.message;
  // «Mis proyectos» solo para quien no tiene la vista completa (CEO y Administración ven todo)
  const alcance = info ? !info.vista_completa && (soloMios ?? true) : false;
  const filtro = info ? filtroDeProyectos(proyectos, alcance, info.mis_proyectos) : null;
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
              proyectos={info.proyectos}
              elegidos={proyectos}
              onElegidos={onProyectos}
              vistaCompleta={info.vista_completa}
              misProyectos={info.mis_proyectos}
              soloMios={alcance}
              onSoloMios={onSoloMios}
            />
            <BarraGrupos personas={info.personas} seleccion={seleccion} yo={info.yo} onSeleccion={onSeleccion} />
            <span className="ml-auto">
              <LeyendaResumen esMes={Boolean(mes)} filtrado={Boolean(filtro)} />
            </span>
          </>
        )}
      </div>
      <TablaResumen
        info={info}
        error={error}
        isLoading={isLoading}
        seleccion={seleccion}
        filtro={filtro}
        onAbrirSemana={onAbrirSemana}
        onAbrirMes={onAbrirMes}
      />
    </div>
  );
}

// filtro: null o la función que dice qué proyectos cuentan (ver filtroDeProyectos)
function TablaResumen({ info, error, isLoading, seleccion, filtro, onAbrirSemana, onAbrirMes }) {

  if (error) return <p className="text-sm text-red-600">{mensajeDeError(error)}</p>;
  if (!info) return isLoading ? <p className="text-sm text-salvia-950/50">Cargando resumen…</p> : null;
  if (!info.personas.length) {
    return (
      <p className="rounded-xl border border-salvia-900/10 bg-white px-4 py-6 text-sm text-salvia-950/50">
        No hay nadie en la plantilla: hacen falta empleados o coordinadores activos con horas semanales.
      </p>
    );
  }

  const esMes = Boolean(info.mes);

  // Con un filtro de proyectos, lo planificado es solo lo de esos proyectos
  const celda = (usuario, clave) => {
    const valor = info.celdas[usuario]?.[clave] ?? {};
    if (!filtro) return valor;
    const horas = Object.entries(info.por_proyecto[usuario]?.[clave] ?? {});
    return { ...valor, planificado: horas.reduce((t, [proyecto, h]) => t + (filtro(proyecto) ? h : 0), 0) };
  };
  const totalDe = (usuario) => {
    if (!filtro) return info.totales[usuario];
    const total = info.columnas.reduce(
      (t, c) => {
        const v = celda(usuario, c.clave);
        return { planificado: t.planificado + (v.planificado || 0), capacidad: t.capacidad + (v.capacidad || 0) };
      },
      { planificado: 0, capacidad: 0 }
    );
    return { ...total, conceptos: { Proyecto: total.planificado } };
  };

  // Las personas elegidas y, con un filtro de proyectos, solo quien tiene horas en ellos
  const personas = info.personas.filter(
    (p) => (!seleccion.length || seleccion.includes(p.usuario)) && (!filtro || totalDe(p.usuario).planificado > 0)
  );
  if (!personas.length) {
    return (
      <p className="rounded-xl border border-salvia-900/10 bg-white px-4 py-6 text-sm text-salvia-950/50">
        Nadie tiene horas planificadas en este periodo con estos filtros.
      </p>
    );
  }

  // Totales del equipo por columna y en total
  const equipo = Object.fromEntries(
    info.columnas.map((c) => [
      c.clave,
      personas.reduce(
        (t, p) => ({
          planificado: t.planificado + (celda(p.usuario, c.clave).planificado || 0),
          capacidad: t.capacidad + (celda(p.usuario, c.clave).capacidad || 0),
        }),
        { planificado: 0, capacidad: 0 }
      ),
    ])
  );
  const totalEquipo = Object.values(equipo).reduce(
    (t, c) => ({ planificado: t.planificado + c.planificado, capacidad: t.capacidad + c.capacidad }),
    { planificado: 0, capacidad: 0 }
  );

  const abrir = (c) => (esMes ? onAbrirSemana(c.lunes) : onAbrirMes(c.mes));

  return (
    <div className="space-y-3">
      <div className={`max-h-[70vh] overflow-auto rounded-xl border border-salvia-900/10 ${isLoading ? "opacity-60" : ""}`}>
        <table className="min-w-full border-collapse text-sm">
          <thead>
            <tr>
              <th className={`${CELDA} ${CABECERA} sticky left-0 top-0 z-30 text-left`}>Persona</th>
              {info.columnas.map((c) => (
                <th key={c.clave} className={`${CELDA} ${CABECERA} sticky top-0 z-20 text-center`}>
                  <button
                    type="button"
                    onClick={() => abrir(c)}
                    title={esMes ? "Abrir esta semana" : "Ver el mes por semanas"}
                    className="rounded px-1.5 py-0.5 normal-case tracking-normal hover:bg-white/10 hover:text-white"
                  >
                    {esMes ? c.etiqueta : <span className="capitalize">{c.etiqueta.slice(0, 3)}</span>}
                  </button>
                </th>
              ))}
              <th className={`${CELDA} ${CABECERA} sticky right-0 top-0 z-30 border-l border-l-white/10 text-center`}>
                Total {esMes ? "del mes" : "del año"}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-salvia-900/10">
            {personas.map((p) => {
              const esYo = p.usuario === info.yo;
              const fondo = esYo ? "bg-amber-50" : "bg-white";
              const total = totalDe(p.usuario);
              return (
                <tr key={p.usuario}>
                  <th
                    scope="row"
                    className={`${CELDA} ${fondo} sticky left-0 z-10 min-w-[11rem] text-left font-normal ${
                      esYo ? "border-l-4 border-amber-400" : ""
                    }`}
                  >
                    <div className={`truncate ${esYo ? "font-semibold" : "font-medium"}`}>
                      {p.nombre}
                      {esYo && <span className="ml-1 text-xs text-amber-700">(tú)</span>}
                    </div>
                    <div className="text-xs text-salvia-950/50">
                      {p.en_plantilla ? `${horasCortas(p.horas_semanales)} h/semana` : "fuera de plantilla"}
                    </div>
                  </th>
                  {info.columnas.map((c) => (
                    <td key={c.clave} className={`${CELDA} ${fondo}`}>
                      <Valor {...celda(p.usuario, c.clave)} />
                    </td>
                  ))}
                  <td className={`${CELDA} ${esYo ? "bg-amber-100" : "bg-salvia-50"} sticky right-0 z-10 border-l border-salvia-900/10`}>
                    <Valor {...(total ?? {})} negrita detalle={desglose(total, info.conceptos)} />
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="border-t border-salvia-900/15">
            <tr>
              <th scope="row" className={`${CELDA} sticky left-0 z-10 bg-salvia-100 text-left font-semibold`}>
                {seleccion.length || filtro ? "Total" : "Todo el equipo"}
              </th>
              {info.columnas.map((c) => (
                <td key={c.clave} className={`${CELDA} bg-salvia-100`}>
                  <Valor {...equipo[c.clave]} negrita />
                </td>
              ))}
              <td className={`${CELDA} sticky right-0 z-10 border-l border-salvia-900/10 bg-salvia-100`}>
                <Valor {...totalEquipo} negrita />
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

// Selector del periodo del resumen: mes (‹ diciembre 2026 ›) o año (‹ 2026 ›)
export function SelectorPeriodo({ anio, mes, onCambiar }) {
  const mover = (delta) => {
    if (mes) {
      const fecha = new Date(anio, mes - 1 + delta, 1);
      onCambiar(fecha.getFullYear(), fecha.getMonth() + 1);
    } else {
      onCambiar(anio + delta, null);
    }
  };
  const boton =
    "grid h-9 w-9 place-items-center rounded-full text-lg font-semibold text-salvia-950 transition-colors hover:bg-salvia-900 hover:text-salvia-200";
  return (
    <div className="inline-flex items-center gap-1 rounded-full bg-salvia p-1 shadow-sm">
      <button type="button" className={boton} onClick={() => mover(-1)} aria-label={mes ? "Mes anterior" : "Año anterior"}>
        ‹
      </button>
      <span className="w-36 text-center text-sm font-bold capitalize text-salvia-950">
        {mes ? `${MESES[mes - 1]} ${anio}` : anio}
      </span>
      <button type="button" className={boton} onClick={() => mover(1)} aria-label={mes ? "Mes siguiente" : "Año siguiente"}>
        ›
      </button>
    </div>
  );
}
