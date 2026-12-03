import { IconoComentario } from "../componentes/Iconos";

// Detalle de un proyecto en el dashboard de coordinación (cuerpo del desplegable de su tarjeta).
//
// Se compone de secciones independientes. Para añadir una, crear su componente (recibe `proyecto`,
// el proyecto tal como lo devuelve prototipo.api.dashboard.obtener_dashboard_coordinacion; si necesita
// más datos, puede pedirlos él mismo al backend) y añadirlo a SECCIONES en el orden en que debe verse.

// Comentarios del proyecto (campo "Comentarios" de su ficha)
function SeccionComentarios({ proyecto }) {
  const texto = (proyecto.comentarios ?? "").trim();
  if (!texto) {
    return <p className="text-sm text-salvia-950/50">Este proyecto no tiene comentarios.</p>;
  }
  return <p className="whitespace-pre-line break-words text-sm text-salvia-950/80">{texto}</p>;
}

const SECCIONES = [{ clave: "comentarios", titulo: "Comentarios", icono: IconoComentario, Componente: SeccionComentarios }];

export default function DetalleProyecto({ proyecto }) {
  return (
    <div className="space-y-5">
      {SECCIONES.map(({ clave, titulo, icono: Icono, Componente }) => (
        <section key={clave} aria-label={titulo}>
          <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-salvia-950/60">
            {Icono && <Icono className="h-4 w-4" />}
            {titulo}
          </h4>
          <Componente proyecto={proyecto} />
        </section>
      ))}
    </div>
  );
}
