// Colores que se pueden elegir para un grupo de personas. Las claves son las opciones del campo
// «color» de Grupo Personas (prototipo...grupo_personas.COLORES). Tailwind necesita las clases enteras.
// - punto: el círculo de color (y la muestra al elegirlo)
// - etiqueta: el grupo sin elegir; activa: el grupo elegido (filtrando)
export const COLORES_GRUPO = {
  salvia: {
    nombre: "Salvia",
    punto: "bg-salvia-500",
    etiqueta: "bg-salvia-50 text-salvia-900 ring-salvia-300 hover:bg-salvia-100",
    activa: "bg-salvia-700 text-white ring-salvia-700",
  },
  azul: {
    nombre: "Azul",
    punto: "bg-sky-500",
    etiqueta: "bg-sky-50 text-sky-900 ring-sky-200 hover:bg-sky-100",
    activa: "bg-sky-600 text-white ring-sky-600",
  },
  violeta: {
    nombre: "Violeta",
    punto: "bg-violet-500",
    etiqueta: "bg-violet-50 text-violet-900 ring-violet-200 hover:bg-violet-100",
    activa: "bg-violet-600 text-white ring-violet-600",
  },
  rosa: {
    nombre: "Rosa",
    punto: "bg-rose-500",
    etiqueta: "bg-rose-50 text-rose-900 ring-rose-200 hover:bg-rose-100",
    activa: "bg-rose-600 text-white ring-rose-600",
  },
  naranja: {
    nombre: "Naranja",
    punto: "bg-orange-500",
    etiqueta: "bg-orange-50 text-orange-900 ring-orange-200 hover:bg-orange-100",
    activa: "bg-orange-600 text-white ring-orange-600",
  },
  ambar: {
    nombre: "Ámbar",
    punto: "bg-amber-400",
    etiqueta: "bg-amber-50 text-amber-900 ring-amber-200 hover:bg-amber-100",
    activa: "bg-amber-500 text-amber-950 ring-amber-500",
  },
  turquesa: {
    nombre: "Turquesa",
    punto: "bg-teal-500",
    etiqueta: "bg-teal-50 text-teal-900 ring-teal-200 hover:bg-teal-100",
    activa: "bg-teal-600 text-white ring-teal-600",
  },
  gris: {
    nombre: "Gris",
    punto: "bg-slate-500",
    etiqueta: "bg-slate-50 text-slate-900 ring-slate-200 hover:bg-slate-100",
    activa: "bg-slate-600 text-white ring-slate-600",
  },
};

export const CLAVES_COLOR = Object.keys(COLORES_GRUPO);

export const colorDe = (clave) => COLORES_GRUPO[clave] ?? COLORES_GRUPO.salvia;
