import { createContext, useContext, useEffect } from "react";

// Última miga de pan de la barra superior, para las páginas que tienen subpáginas (p. ej., el estado de
// un proyecto dentro de Proyectos › Estado). La pone la propia subpágina con useMiga(texto).
export const MigaContext = createContext(() => {});

// Máximo de caracteres de la última miga: más largo se corta con «…» (el texto entero sale al pasar el ratón)
export const MAXIMO_MIGA = 40;

export function useMiga(texto) {
  const ponerMiga = useContext(MigaContext);
  useEffect(() => {
    ponerMiga(texto || null);
    return () => ponerMiga(null);
  }, [texto, ponerMiga]);
}