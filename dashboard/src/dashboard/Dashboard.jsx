import { useState } from "react";
import { usePerfil } from "../hooks/usePerfil";
import DashboardCEO from "./DashboardCEO";
import DashboardAdministracion from "./DashboardAdministracion";
import DashboardCoordinacion from "./DashboardCoordinacion";
import DashboardGeneral from "./DashboardGeneral";
import { SelectorDashboard } from "./PlantillaDashboard";
import { PERFIL_ADMINISTRACION, PERFIL_CEO, PERFIL_COORDINACION, PERFIL_GENERAL } from "./perfiles";

// Dashboard de cada perfil. Qué perfil tiene el usuario lo decide el backend (mi_perfil.dashboard).
const DASHBOARDS = {
  [PERFIL_CEO]: DashboardCEO,
  [PERFIL_ADMINISTRACION]: DashboardAdministracion,
  [PERFIL_COORDINACION]: DashboardCoordinacion,
  [PERFIL_GENERAL]: DashboardGeneral,
};

// Pestañas bajo el saludo para pasar del dashboard propio al del CEO
function Pestanas({ vista, onCambiar }) {
  const opcion = (valor, texto) => (
    <button
      type="button"
      role="tab"
      aria-selected={vista === valor}
      onClick={() => onCambiar(valor)}
      className={`rounded-full px-4 py-1.5 text-sm font-medium transition-colors ${
        vista === valor ? "bg-salvia-900 text-salvia-200" : "text-salvia-950/70 hover:bg-salvia"
      }`}
    >
      {texto}
    </button>
  );
  return (
    <div role="tablist" aria-label="Dashboard" className="inline-flex rounded-full border border-salvia-900/15 bg-white p-1">
      {opcion("propio", "Mi dashboard")}
      {opcion("ceo", "Dashboard CEO")}
    </div>
  );
}

// Página "Dashboard": empieza en el dashboard del usuario autenticado. Todos los perfiles pueden ver
// también el del CEO con las pestañas de arriba (el CEO no las ve: el suyo ya es ese).
export default function Dashboard() {
  const perfil = usePerfil();
  const [vista, setVista] = useState("propio");
  if (!perfil) return null;
  if (perfil.dashboard === PERFIL_CEO) return <DashboardCEO />;
  const DashboardDelPerfil = vista === "ceo" ? DashboardCEO : (DASHBOARDS[perfil.dashboard] ?? DashboardGeneral);
  return (
    <SelectorDashboard.Provider value={<Pestanas vista={vista} onCambiar={setVista} />}>
      <DashboardDelPerfil />
    </SelectorDashboard.Provider>
  );
}