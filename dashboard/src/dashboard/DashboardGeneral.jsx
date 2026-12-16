import { useFrappeGetCall } from "frappe-react-sdk";
import { RejillaKPIs } from "../componentes/TarjetaKPI";
import EstadoVacio from "../componentes/EstadoVacio";
import { IconoCarpeta, IconoDocumento, IconoPlanificacion, IconoReloj } from "../componentes/Iconos";
import { mensajeDeError } from "../lib/errores";
import { formatearEntero, formatearFecha, formatearNumero, formatearTotalHoras } from "../lib/formato";
import PlantillaDashboard, { BloqueDashboard } from "./PlantillaDashboard";

// KPIs del dashboard de los empleados, en orden. `clave` es la del diccionario `kpis` que devuelve
// prototipo.api.dashboard.obtener_dashboard_general: para un KPI nuevo, calcularlo allí y añadirlo aquí.
const KPIS = [
  {
    clave: "horas_semana",
    etiqueta: "Tus horas planificadas esta semana",
    icono: IconoReloj,
    detalle: "Lo que te han asignado en Planificación de horas",
    formato: (h) => `${formatearTotalHoras(h)} h`,
  },
  {
    clave: "proyectos_trabajados",
    etiqueta: "Proyectos en los que has participado",
    icono: IconoCarpeta,
    detalle: "Proyectos distintos en los que has imputado horas, en todo tu histórico",
    formato: formatearEntero,
  },
  {
    clave: "propuestas",
    etiqueta: "Propuestas en las que has trabajado",
    icono: IconoDocumento,
    detalle: "Proyectos en los que imputaste horas mientras estaban en Propuesta, salieran o no",
    formato: formatearEntero,
  },
  {
    clave: "vacaciones_restantes",
    etiqueta: "Días de vacaciones que te quedan",
    icono: IconoPlanificacion,
    detalle: "Días laborables de vacaciones que aún puedes pedir",
    formato: formatearEntero,
  },
];

// Detalle del KPI de vacaciones: de qué año son y, en enero, cuántos son atrasados del año anterior
function detalleVacaciones(saldo) {
  if (!saldo) return undefined;
  const partes = [
    saldo.atrasados
      ? `${formatearEntero(saldo.restantes)} de ${saldo.anio} y ${formatearEntero(saldo.atrasados)} de ${saldo.anio_atrasados} (hasta el 31 de enero)`
      : `De los ${formatearEntero(saldo.cupo)} días de ${saldo.anio}`,
  ];
  if (saldo.pendientes) partes.push(`${formatearEntero(saldo.pendientes)} pedidos sin aceptar`);
  return partes.join(" · ");
}

// Detalle del KPI de horas: su máximo de la semana y su jornada de cada día
const DIAS = ["L", "M", "X", "J", "V"];
function detalleSemana(semana) {
  if (!semana) return undefined;
  const jornada = semana.horas_dia.map((h, i) => `${DIAS[i]} ${formatearNumero(h).replace(/,00$/, "")}`).join(" · ");
  return `De ${formatearTotalHoras(semana.maximo)} h posibles · ${jornada}`;
}

// Proyectos en los que ha participado: la descripción (su nombre) y sus fechas
function ListaProyectos({ proyectos }) {
  if (!proyectos.length) {
    return (
      <EstadoVacio
        icono={IconoCarpeta}
        titulo="Aún no has participado en ningún proyecto"
        texto="Cuando imputes horas a un proyecto, aparecerá aquí."
      />
    );
  }
  return (
    <div className="overflow-hidden rounded-xl border border-salvia-900/10 bg-white shadow-sm">
      {/* Escritorio: tabla */}
      <table className="hidden w-full text-sm sm:table">
        <thead className="bg-salvia-900 text-xs font-semibold uppercase tracking-wider text-salvia-200">
          <tr>
            <th scope="col" className="px-4 py-3 text-left">
              Proyecto
            </th>
            <th scope="col" className="w-36 px-4 py-3 text-left">
              Fecha de inicio
            </th>
            <th scope="col" className="w-36 px-4 py-3 text-left">
              Fecha de fin
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-salvia-900/10">
          {proyectos.map((p) => (
            <tr key={p.name} className="hover:bg-salvia-50">
              <td className="px-4 py-3 font-medium">{p.nombre || p.descripcion || "Sin nombre"}</td>
              <td className="px-4 py-3 tabular-nums text-salvia-950/70">{formatearFecha(p.fecha_inicio)}</td>
              <td className="px-4 py-3 tabular-nums text-salvia-950/70">{formatearFecha(p.fecha_fin)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {/* Móvil: una ficha por proyecto */}
      <ul className="divide-y divide-salvia-900/10 sm:hidden">
        {proyectos.map((p) => (
          <li key={p.name} className="px-4 py-3">
            <p className="font-medium">{p.nombre || p.descripcion || "Sin nombre"}</p>
            <p className="mt-0.5 text-xs tabular-nums text-salvia-950/60">
              Inicio: {formatearFecha(p.fecha_inicio)} · Fin: {formatearFecha(p.fecha_fin)}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Dashboard de los usuarios que no son CEO, Administración ni Coordinación (empleados)
export default function DashboardGeneral() {
  const { data, error, isLoading } = useFrappeGetCall("prototipo.api.dashboard.obtener_dashboard_general");
  const datos = data?.message;

  return (
    <PlantillaDashboard descripcion="Tu actividad en los proyectos">
      {error && <p className="text-sm text-red-600">Error al cargar el dashboard: {mensajeDeError(error)}</p>}
      <RejillaKPIs
        declaracion={KPIS}
        kpis={datos?.kpis}
        cargando={isLoading}
        detalles={{
          vacaciones_restantes: detalleVacaciones(datos?.vacaciones),
          horas_semana: detalleSemana(datos?.semana),
        }}
        noDisponibles={{
          ...(datos && !datos.vacaciones
            ? { vacaciones_restantes: "No tienes horas semanales en tus datos laborales; habla con Administración" }
            : {}),
          ...(datos && !datos.semana
            ? { horas_semana: "No tienes horas semanales en tus datos laborales; habla con Administración" }
            : {}),
        }}
      />

      <BloqueDashboard titulo="Proyectos en los que has participado">
        {isLoading ? (
          <p className="text-sm text-salvia-950/50">Cargando proyectos…</p>
        ) : error ? null : (
          <ListaProyectos proyectos={datos?.proyectos ?? []} />
        )}
      </BloqueDashboard>
    </PlantillaDashboard>
  );
}
