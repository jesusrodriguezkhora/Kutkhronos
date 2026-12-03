import { useState } from "react";
import { useFrappeGetCall } from "frappe-react-sdk";
import AcordeonProyecto from "../componentes/AcordeonProyecto";
import EstadoVacio from "../componentes/EstadoVacio";
import { RejillaKPIs } from "../componentes/TarjetaKPI";
import { IconoAceptado, IconoBombilla, IconoDocumento, IconoFacturacion, IconoCarpeta } from "../componentes/Iconos";
import { mensajeDeError } from "../lib/errores";
import { SELECTOR_PILDORA } from "../lib/estilos";
import { formatearEntero, formatearImporte } from "../lib/formato";
import { ESTADOS } from "../proyectos/opciones";
import DetalleProyecto from "./DetalleProyecto";
import PlantillaDashboard, { BloqueDashboard } from "./PlantillaDashboard";

// Valor de los selectores para "todos" (y clave de los KPIs de todos los años en el backend)
const TODOS = "todos";

// KPIs del bloque superior, en orden, para el año elegido (`periodo`: "en 2027" o "en total").
// `clave` es la de cada KPI en prototipo.api.dashboard.kpis_coordinacion: para un KPI nuevo, calcularlo
// allí y añadirlo aquí.
const kpisDe = (periodo) => [
  {
    clave: "aceptados",
    etiqueta: `Aceptados ${periodo}`,
    icono: IconoAceptado,
    detalle: "Proyectos aceptados con importe en el periodo",
    formato: formatearEntero,
  },
  {
    clave: "facturacion_prevista",
    etiqueta: `Facturación prevista ${periodo}`,
    icono: IconoCarpeta,
    detalle: "Importe de los proyectos aceptados en el periodo (con IVA)",
    formato: formatearImporte,
  },
  {
    clave: "facturacion_real",
    etiqueta: `Facturación real ${periodo}`,
    icono: IconoFacturacion,
    detalle: "Facturas emitidas en el periodo de tus proyectos aceptados (sin IVA)",
    formato: formatearImporte,
  },
  {
    clave: "en_propuesta",
    etiqueta: `En propuesta ${periodo}`,
    icono: IconoDocumento,
    detalle: "Proyectos en estado Propuesta con importe en el periodo",
    formato: formatearEntero,
  },
  {
    clave: "en_oportunidad",
    etiqueta: `En oportunidad ${periodo}`,
    icono: IconoBombilla,
    detalle: "Proyectos en estado Oportunidad con importe en el periodo",
    formato: formatearEntero,
  },
];

// Selector en forma de píldora, como el año del Pipeline y del dashboard del CEO
function Selector({ etiqueta, valor, onChange, todos, opciones }) {
  return (
    <select aria-label={etiqueta} value={valor} onChange={(e) => onChange(e.target.value)} className={SELECTOR_PILDORA}>
      <option value={TODOS}>{todos}</option>
      {opciones.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
    </select>
  );
}

// Suma de un {año: importe}
const total = (porAnio) => Object.values(porAnio ?? {}).reduce((t, v) => t + v, 0);

export default function DashboardCoordinacion() {
  const { data, error, isLoading } = useFrappeGetCall("prototipo.api.dashboard.obtener_dashboard_coordinacion");
  const datos = data?.message;

  // Año: al entrar, el año en curso (el del servidor), como en el dashboard del CEO. El año cambia los
  // KPIs y las tarjetas; el estado, solo las tarjetas.
  const [anioElegido, setAnio] = useState(null);
  const [estado, setEstado] = useState(TODOS);
  const anio = anioElegido ?? (datos ? String(datos.anio) : TODOS);
  const esTodos = anio === TODOS;

  const proyectos = datos?.proyectos ?? [];
  const visibles = proyectos.filter(
    (p) => (esTodos || (p.anios ?? []).includes(Number(anio))) && (estado === TODOS || p.estado === estado)
  );

  const periodo = !datos ? "" : esTodos ? "en total" : `en ${anio}`;
  const facturacionReal = (p) => (esTodos ? total(p.facturacion_real) : p.facturacion_real?.[anio] ?? 0);

  return (
    <PlantillaDashboard descripcion="Proyectos en los que figuras como responsable">
      {error && <p className="text-sm text-red-600">Error al cargar el dashboard: {mensajeDeError(error)}</p>}

      <RejillaKPIs declaracion={kpisDe(periodo)} kpis={datos?.kpis?.[anio]} cargando={isLoading} />

      <BloqueDashboard
        titulo="Mis proyectos"
        acciones={
          datos && (
            <>
              <Selector
                etiqueta="Año"
                valor={anio}
                onChange={setAnio}
                todos="Todos los años"
                opciones={datos.anios ?? []}
              />
              <Selector etiqueta="Estado" valor={estado} onChange={setEstado} todos="Todos los estados" opciones={ESTADOS} />
            </>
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
            <p className="text-xs text-salvia-950/50">
              {visibles.length} de {proyectos.length} proyectos
            </p>
            {visibles.map((p) => (
              <AcordeonProyecto
                key={p.name}
                proyecto={p}
                nota={{ etiqueta: "Facturación", texto: (p.facturacion ?? "").trim() }}
                importe={{
                  etiqueta: esTodos ? "Facturación real" : `Facturación real ${anio}`,
                  valor: formatearImporte(facturacionReal(p)),
                }}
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
