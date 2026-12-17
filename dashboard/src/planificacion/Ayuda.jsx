import { useId } from "react";

// Un «?» que muestra un texto de ayuda al pasar el ratón por encima o al enfocarlo con el teclado.
// `etiqueta`: lo que lee un lector de pantalla en el botón. `children`: el contenido de la ayuda.
export default function Ayuda({ etiqueta = "Ayuda", children }) {
  const id = useId();
  return (
    <span className="group relative inline-flex">
      <button
        type="button"
        aria-label={etiqueta}
        aria-describedby={id}
        className="grid h-7 w-7 place-items-center rounded-full border border-salvia-900/25 bg-white text-xs font-bold text-salvia-950/60 hover:border-salvia-900 hover:text-salvia-950"
      >
        ?
      </button>
      <span
        role="tooltip"
        id={id}
        className="invisible absolute right-0 top-full z-40 mt-2 w-72 space-y-1.5 rounded-xl border border-salvia-900/15 bg-white p-3 text-xs font-normal text-salvia-950/70 opacity-0 shadow-lg transition-opacity group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100"
      >
        {children}
      </span>
    </span>
  );
}