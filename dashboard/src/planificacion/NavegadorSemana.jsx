import { etiquetaSemana, sumarDiasISO } from "./calculo";

const FLECHA =
  "grid h-9 w-9 shrink-0 place-items-center rounded-full text-lg font-semibold text-salvia-950 transition-colors hover:bg-salvia-900 hover:text-salvia-200";

// ‹ Semana del 14 al 18 de diciembre ›, con una marca en la semana a planificar y, si se está en otra,
// un botón para volver a ella.
export function NavegadorSemana({ lunes, objetivo, onCambiar }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="inline-flex items-center gap-1 rounded-full bg-salvia p-1 shadow-sm">
        <button type="button" className={FLECHA} onClick={() => onCambiar(sumarDiasISO(lunes, -7))} aria-label="Semana anterior" title="Semana anterior">
          ‹
        </button>
        <span className="min-w-[15rem] px-1 text-center text-sm font-bold text-salvia-950">
          {etiquetaSemana(lunes)}
        </span>
        <button type="button" className={FLECHA} onClick={() => onCambiar(sumarDiasISO(lunes, 7))} aria-label="Semana siguiente" title="Semana siguiente">
          ›
        </button>
      </div>
      {lunes === objetivo ? (
        <span className="rounded-full bg-salvia-900/10 px-2.5 py-1 text-xs font-semibold text-salvia-950/70">
          A planificar
        </span>
      ) : (
        <button
          type="button"
          onClick={() => onCambiar(objetivo)}
          className="rounded-full border border-salvia-900/30 px-3 py-1.5 text-xs font-medium text-salvia-950/70 hover:border-salvia-900 hover:bg-salvia hover:text-salvia-950"
        >
          ↺ Ir a la semana a planificar
        </button>
      )}
    </div>
  );
}

// Barra fija bajo la cabecera de la página: la semana a la izquierda y las acciones (guardar…) a la
// derecha, siempre a la vista aunque se baje por la tabla.
export function BarraSemana({ navegador, children }) {
  return (
    <div className="sticky top-14 z-20 -mx-4 flex flex-wrap items-center justify-between gap-3 border-b border-salvia-900/10 bg-salvia-50/95 px-4 py-2.5 backdrop-blur md:-mx-8 md:px-8">
      {navegador}
      {children && <div className="flex flex-wrap items-center justify-end gap-2">{children}</div>}
    </div>
  );
}
