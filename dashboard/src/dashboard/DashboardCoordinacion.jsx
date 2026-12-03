import { useMemo, useState } from "react";
import { useFrappeGetCall } from "frappe-react-sdk";
import AcordeonProyecto from "../componentes/AcordeonProyecto";
import EstadoVacio from "../componentes/EstadoVacio";
import { RejillaKPIs } from "../componentes/TarjetaKPI";
import { IconoAceptado, IconoBombilla, IconoCarpeta, IconoDocumento, IconoFacturacion } from "../componentes/Iconos";
import { mensajeDeError } from "../lib/errores";
import { SELECTOR_PILDORA } from "../lib/estilos";
import { formatearEntero, formatearImporte } from "../lib/formato";
import { ESTADOS } from "../proyectos/opciones";
import DetalleProyecto from "./DetalleProyecto";
import PlantillaDashboard, { BloqueDashboard } from "./PlantillaDashboard";

// KPIs del bloque superior, en orden. `clave` es la del diccionario `kpis` que devuelve
// prototipo.api.dashboard.obtener_dashboard_coordinacion: para un KPI nuevo, calcularlo allí y
// añadirlo aquí. El año en curso lo decide el servidor (`anio` en la respuesta).
const kpisDelAnio = (anio) => [
  {
    clave: "aceptados_en_anio",
    etiqueta: `Aceptados en ${anio}`,
    icono: IconoAceptado,
    detalle: `Proyectos cuya aceptación se produjo en ${anio}`,
    formato: formatearEntero,
  },
  {
    clave: "aceptados_del_anio",
    etiqueta: `Aceptados de ${anio}`,
    icono: IconoCarpeta,
    detalle: `Proyectos aceptados con importe en ${anio}, se aceptaran cuando se aceptaran`,
    formato: formatearEntero,
  },
  {
    clave: "facturacion_real_anio",
    etiqueta: `Facturación real ${anio}`,
    icono: IconoFacturacion,
    detalle: `Facturas emitidas en ${anio} de tus proyectos aceptados (sin IVA)`,
    formato: formatearImporte,
  },
  {
    clave: "en_propuesta",
    etiqueta: "En propuesta",
    icono: IconoDocumento,
    detalle: "Proyectos en estado Propuesta",
    formato: formatearEntero,
  },
  {
    clave: "en_oportunidad",
    etiqueta: "En oportunidad",
    icono: IconoBombilla,
    detalle: "Proyectos en estado Oportunidad",
    formato: formatearEntero,
  },
];

const TODOS = "";

// Filtros de «Mis proyectos». Solo filtran las tarjetas: los KPIs no cambian.
function FiltrosProyectos({ anios, anio, estado, onAnio, onEstado }) {
  return (
    <>
      <select aria-label="Año de los proyectos" value={anio} onChange={(e) => onAnio(e.target.value)} className={SELECTOR_PILDORA}>
        <option value={TODOS}>Todos los años</option>
        {anios.map((a) => (
          <option key={a} value={a}>
            {a}
          </option>
        ))}
      </select>
      <select aria-label="Estado de los proyectos" value={estado} onChange={(e) => onEstado(e.target.value)} className={SELECTOR_PILDORA}>
        <option value={TODOS}>Todos los estados</option>
        {ESTADOS.map((e) => (
          <option key={e} value={e}>
            {e}
          </option>
        ))}
      </select>
    </>
  );
}

export default function DashboardCoordinacion() {
  const { data, error, isLoading } = useFrappeGetCall("prototipo.api.dashboard.obtener_dashboard_coordinacion");
  const datos = data?.message;
  // Año en curso: el del servidor (mientras carga, un texto genérico en las etiquetas)
  const anioActual = datos?.anio ?? "el año";

  // Por defecto, todos los años y todos los estados
  const [anio, setAnio] = useState(TODOS);
  const [estado, setEstado] = useState(TODOS);

  const proyectos = useMemo(() => datos?.proyectos ?? [], [datos]);
  // Años del filtro: los de los proyectos del coordinador (los de su importe), de más reciente a más antiguo
  const anios = useMemo(
    () => [...new Set(proyectos.flatMap((p) => p.anios ?? []))].sort((a, b) => b - a),
    [proyectos]
  );
  const visibles = proyectos.filter(
    (p) => (anio === TODOS || (p.anios ?? []).includes(Number(anio))) && (estado === TODOS || p.estado === estado)
  );
  const hayFiltros = anio !== TODOS || estado !== TODOS;

  return (
    <PlantillaDashboard descripcion="Proyectos en los que figuras como responsable">
      {error && <p className="text-sm text-red-600">Error al cargar el dashboard: {mensajeDeError(error)}</p>}

      <RejillaKPIs
        declaracion={kpisDelAnio(anioActual)}
        kpis={datos?.kpis}
        noDisponibles={datos?.kpis_no_disponibles}
        cargando={isLoading}
      />

      <BloqueDashboard
        titulo="Mis proyectos"
        acciones={
          proyectos.length > 0 && (
            <FiltrosProyectos anios={anios} anio={anio} estado={estado} onAnio={setAnio} onEstado={setEstado} />
          )
        }
      >
        {isLoading ? (
          <p className="text-sm text-salvia-950/50">Cargando proyectos…</p>
        ) : error ? null : proyectos.length === 0 ? (
          <EstadoVacio
            icono={IconoCarpeta}
            titulo="No tienes proyectos asignados"
            texto="Cuando seas responsable de algún proyecto, aparecerá aquí."
          />
        ) : visibles.length === 0 ? (
          <EstadoVacio
            icono={IconoCarpeta}
            titulo="Ningún proyecto coincide con los filtros"
            texto="Prueba con otro año u otro estado."
          />
        ) : (
          <div className="space-y-3">
            {hayFiltros && (
              <p className="text-xs text-salvia-950/50">
                {visibles.length} de {proyectos.length} proyectos
              </p>
            )}
            {visibles.map((p) => (
              <AcordeonProyecto
                key={p.name}
                proyecto={p}
                importe={{ etiqueta: "Facturación real", valor: formatearImporte(p.facturacion_real) }}
              >
                <DetalleProyecto proyecto={p} />
              </AcordeonProyecto>
            ))}
          </div>
        )}
      </BloqueDashboard>
    </PlantillaDashboard>
  );
}
