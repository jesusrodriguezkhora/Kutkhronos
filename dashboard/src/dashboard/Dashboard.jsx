import { useState } from "react";
import { usePerfil } from "../hooks/usePerfil";
import Pestanas from "../componentes/Pestanas";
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

// Página "Dashboard": empieza en el dashboard del usuario autenticado. Todos los perfiles pueden ver
// también el del CEO con las pestañas de arriba (el CEO no las ve: el suyo ya es ese).
export default function Dashboard() {
  const perfil = usePerfil();
  const [vista, setVista] = useState("propio");
  if (!perfil) return null;
  if (perfil.dashboard === PERFIL_CEO) return <DashboardCEO />;
  const DashboardDelPerfil = vista === "ceo" ? DashboardCEO : (DASHBOARDS[perfil.dashboard] ?? DashboardGeneral);
  return (
    <SelectorDashboard.Provider
      value={
        <Pestanas
          tamano="grande"
          etiqueta="Dashboard"
          valor={vista}
          onCambiar={setVista}
          opciones={[
            ["propio", "Mi dashboard"],
            ["ceo", "Dashboard CEO"],
          ]}
        />
      }
    >
      <DashboardDelPerfil />
    </SelectorDashboard.Provider>
  );
}