import { createContext, useContext } from "react";
import { usePerfil } from "../hooks/usePerfil";

// Selector «Mi dashboard | Dashboard CEO» (lo pone Dashboard.jsx): la plantilla lo enseña bajo el saludo
export const SelectorDashboard = createContext(null);

// Estructura común de todos los dashboards: el saludo (el título «Dashboard» ya está en la barra
// superior), una descripción opcional del dashboard y el contenido de cada perfil debajo.
// Para añadir un bloque a un dashboard, usar <BloqueDashboard> dentro.
export default function PlantillaDashboard({ descripcion, children }) {
  const perfil = usePerfil();
  const nombre = perfil?.nombre?.split(" ")[0];
  const selector = useContext(SelectorDashboard);

  return (
    <section className="space-y-6 md:space-y-8">
      {(nombre || descripcion) && (
        <header>
          {nombre && <h1 className="text-3xl font-bold tracking-tight md:text-4xl">Hola, {nombre}</h1>}
          {descripcion && <p className="mt-1.5 text-sm text-salvia-950/60 md:text-base">{descripcion}</p>}
        </header>
      )}
      {selector}
      {children}
    </section>
  );
}

// Bloque con título de un dashboard (KPIs, proyectos…). `acciones`: controles a la derecha del título
// (filtros…), que pasan debajo en pantallas estrechas.
export function BloqueDashboard({ titulo, subtitulo, acciones, children }) {
  return (
    <section className="space-y-4">
      {(titulo || subtitulo || acciones) && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            {titulo && <h2 className="text-lg font-bold">{titulo}</h2>}
            {subtitulo && <p className="mt-0.5 text-xs text-salvia-950/50">{subtitulo}</p>}
          </div>
          {acciones && <div className="flex flex-wrap items-center gap-2">{acciones}</div>}
        </div>
      )}
      {children}
    </section>
  );
}
