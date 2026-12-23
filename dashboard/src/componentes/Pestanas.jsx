// Selector en forma de píldora: una fila de botones redondeados dentro de un borde, con el elegido en
// oscuro. Es el que se usa para cambiar de vista, de periodo o de modo en todas las páginas.
// - opciones: [[valor, texto], …] (el valor puede ser texto, número o booleano)
// - etiqueta: nombre del grupo para lectores de pantalla (aria-label)
// - tamano: "pequeno" (junto a tablas y filtros), "normal" o "grande" (junto al título de la página)
// - marcadas: valores que llevan un punto («•»), por ejemplo los años con cambios sin guardar
const TAMANOS = {
  pequeno: { grupo: "p-0.5", boton: "px-3 py-1 text-xs" },
  normal: { grupo: "p-1", boton: "px-3 py-1 text-sm" },
  grande: { grupo: "p-1", boton: "px-4 py-1.5 text-sm" },
};

export default function Pestanas({ opciones, valor, onCambiar, etiqueta, tamano = "normal", marcadas = [] }) {
  const t = TAMANOS[tamano];
  return (
    <div
      role="tablist"
      aria-label={etiqueta}
      className={`inline-flex flex-wrap rounded-full border border-salvia-900/15 bg-white ${t.grupo}`}
    >
      {opciones.map(([clave, texto]) => (
        <button
          key={String(clave)}
          type="button"
          role="tab"
          aria-selected={valor === clave}
          onClick={() => onCambiar(clave)}
          className={`rounded-full font-medium transition-colors ${t.boton} ${
            valor === clave ? "bg-salvia-900 text-salvia-200" : "text-salvia-950/70 hover:bg-salvia"
          }`}
        >
          {texto}
          {marcadas.includes(clave) && (
            <span aria-label=" (con cambios sin guardar)" title="Con cambios sin guardar">
              {" "}•
            </span>
          )}
        </button>
      ))}
    </div>
  );
}