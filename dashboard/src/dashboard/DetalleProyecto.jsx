import { IconoComentario, IconoFacturacion } from "../componentes/Iconos";

// Detalle de un proyecto en el dashboard de coordinación (cuerpo del desplegable de su tarjeta).
//
// Se compone de secciones independientes. Para añadir una, crear su componente (recibe `proyecto`,
// el proyecto tal como lo devuelve prototipo.api.dashboard.obtener_dashboard_coordinacion; si necesita
// más datos, puede pedirlos él mismo al backend) y añadirlo a SECCIONES en el orden en que debe verse.

// Texto libre de un campo de la ficha, o un aviso si está vacío
function Texto({ texto, vacio }) {
  const limpio = (texto ?? "").trim();
  if (!limpio) return <p className="text-sm text-salvia-950/50">{vacio}</p>;
  return <p className="whitespace-pre-line break-words text-sm text-salvia-950/80">{limpio}</p>;
}

// Campo "Facturación" de la ficha (cómo se factura el proyecto)
function SeccionFacturacion({ proyecto }) {
  return <Texto texto={proyecto.facturacion} vacio="No se ha indicado cómo se factura este proyecto." />;
}

// Campo "Comentarios" de la ficha
function SeccionComentarios({ proyecto }) {
  return <Texto texto={proyecto.comentarios} vacio="Este proyecto no tiene comentarios." />;
}

const SECCIONES = [
  { clave: "facturacion", titulo: "Facturación", icono: IconoFacturacion, Componente: SeccionFacturacion },
  { clave: "comentarios", titulo: "Comentarios", icono: IconoComentario, Componente: SeccionComentarios },
];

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
