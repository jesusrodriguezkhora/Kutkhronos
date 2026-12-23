const CAMPO_BASE =
  "w-full rounded-lg px-3 py-2 text-sm text-salvia-950 outline-none focus:ring-2 focus:ring-salvia disabled:cursor-not-allowed disabled:bg-salvia-900/5 disabled:text-salvia-950/50";

// Selector en forma de píldora oscura, junto a un título (año del Pipeline, filtros de los dashboards)
export const SELECTOR_PILDORA =
  "rounded-full border-0 bg-salvia-900 px-4 py-1.5 text-sm font-semibold text-salvia-200 focus:ring-2 focus:ring-salvia";

export const ESTILOS = {
  oscuro: {
    campo: `${CAMPO_BASE} border border-white/10 bg-white`,
    etiqueta: "mb-1 block text-xs font-semibold uppercase tracking-wider text-salvia-200",
  },
  claro: {
    campo: `${CAMPO_BASE} border border-salvia-900/15 bg-white focus:border-salvia-900`,
    etiqueta: "mb-1 block text-xs font-semibold uppercase tracking-wider text-salvia-950/60",
  },
};

// Botones de las ventanas y formularios (el pie de los modales): el principal (Guardar, Crear…),
// Cancelar y el de borrar
export const BOTON_PRINCIPAL =
  "rounded-lg bg-salvia-900 px-5 py-2 text-sm font-semibold text-salvia-200 hover:bg-salvia hover:text-salvia-950 disabled:cursor-not-allowed disabled:opacity-40";
export const BOTON_CANCELAR =
  "rounded-lg px-4 py-2 text-sm font-medium text-salvia-950/60 hover:bg-salvia-900/5 hover:text-salvia-950";
export const BOTON_PELIGRO =
  "rounded-lg bg-red-700 px-5 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-40";

// Tablas: cabecera oscura, primera columna fija al desplazarse en horizontal y fondo de las filas
// (las de proyecto en blanco; las fijas, como Comercial o Interno, en verde claro)
export const CABECERA = "bg-salvia-900 text-xs font-semibold uppercase tracking-wider text-salvia-200";
export const FIJA_IZQUIERDA = "sticky left-0 z-10";
export const FONDO_FILA = "bg-white transition-colors group-hover:bg-salvia-50";
export const FONDO_CONCEPTO = "bg-salvia-50 transition-colors group-hover:bg-salvia-100";