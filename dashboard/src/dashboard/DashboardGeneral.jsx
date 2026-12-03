import { useFrappeGetCall } from "frappe-react-sdk";
import { RejillaKPIs } from "../componentes/TarjetaKPI";
import { IconoCarpeta } from "../componentes/Iconos";
import { mensajeDeError } from "../lib/errores";
import { formatearEntero } from "../lib/formato";
import PlantillaDashboard from "./PlantillaDashboard";

// KPIs del dashboard de los empleados, en orden. `clave` es la del diccionario `kpis` que devuelve
// prototipo.api.dashboard.obtener_dashboard_general: para un KPI nuevo, calcularlo allí y añadirlo aquí.
const KPIS = [
  {
    clave: "proyectos_trabajados",
    etiqueta: "Proyectos en los que has trabajado",
    icono: IconoCarpeta,
    detalle: "Proyectos distintos en los que has imputado horas, en todo tu histórico",
    formato: formatearEntero,
  },
];

// Dashboard de los usuarios que no son CEO, Administración ni Coordinación (empleados)
export default function DashboardGeneral() {
  const { data, error, isLoading } = useFrappeGetCall("prototipo.api.dashboard.obtener_dashboard_general");

  return (
    <PlantillaDashboard descripcion="Tu actividad en los proyectos">
      {error && <p className="text-sm text-red-600">Error al cargar el dashboard: {mensajeDeError(error)}</p>}
      <RejillaKPIs declaracion={KPIS} kpis={data?.message?.kpis} cargando={isLoading} />
    </PlantillaDashboard>
  );
}
