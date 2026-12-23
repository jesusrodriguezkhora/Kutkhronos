// Piezas pequeñas de la ficha del proyecto: pestañas, datos del modo detalle y campos del modo edición
import { ESTILOS } from "../../lib/estilos";

const clases = ESTILOS.claro;

// Pestañas bajo la cabecera. El fee solo existe para proyectos ya guardados.
const PESTANAS = [
  { clave: "datos", etiqueta: "Datos" },
  { clave: "propuesta", etiqueta: "Fee Estimate" },
];

export function PestanasFicha({ activa, onCambiar, propuestaDisponible }) {
  return (
    <div role="tablist" className="grid grid-cols-2 border-b border-salvia-900/10">
      {PESTANAS.map(({ clave, etiqueta }) => {
        const deshabilitada = clave === "propuesta" && !propuestaDisponible;
        const activo = activa === clave;
        return (
          <button
            key={clave}
            type="button"
            role="tab"
            aria-selected={activo}
            disabled={deshabilitada}
            title={deshabilitada ? "Guarda el proyecto para preparar su fee" : undefined}
            onClick={() => onCambiar(clave)}
            className={`-mb-px border-b-2 py-3 text-sm font-semibold uppercase tracking-wider transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
              activo
                ? "border-salvia-900 text-salvia-950"
                : "border-transparent text-salvia-950/50 hover:text-salvia-950"
            }`}
          >
            {etiqueta}
          </button>
        );
      })}
    </div>
  );
}

// --- Modo detalle ---

export function Dato({ etiqueta, children, ancho }) {
  return (
    <div className={ancho ? "sm:col-span-2" : ""}>
      <dt className={clases.etiqueta}>{etiqueta}</dt>
      <dd className="whitespace-pre-line text-sm text-salvia-950">{children || "—"}</dd>
    </div>
  );
}

export function TituloSeccion({ children }) {
  return <h3 className="border-t border-salvia-900/10 pt-4 text-sm font-bold sm:col-span-2">{children}</h3>;
}

// --- Modo edición ---

export function Selector({ etiqueta, valor, opciones, onChange, vacio }) {
  return (
    <label className="block">
      <span className={clases.etiqueta}>{etiqueta}</span>
      <select className={clases.campo} value={valor} onChange={(e) => onChange(e.target.value)}>
        {vacio && <option value="">{vacio}</option>}
        {opciones.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </label>
  );
}

// Campo que no se puede modificar en edición (heredado, fijo o "Set Only Once")
export function CampoLectura({ etiqueta, valor }) {
  return (
    <div>
      <span className={clases.etiqueta}>{etiqueta}</span>
      <div className="w-full cursor-not-allowed rounded-lg border border-salvia-900/10 bg-salvia-900/5 px-3 py-2 text-sm text-salvia-950/60">
        {valor || "—"}
      </div>
    </div>
  );
}