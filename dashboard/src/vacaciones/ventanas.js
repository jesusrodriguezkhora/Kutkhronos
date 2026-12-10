// Ventanas de vacaciones (DocType Ventana Vacaciones, ver prototipo.vacaciones). Sin React.
import { aISO, desdeISO, diasLaborables } from "./fechas";

export const TIPO_VENTANA = "Ventana recomendada";
export const TIPO_CIERRE = "Cierre obligatorio";
export const TIPO_DIA_LIBRE = "Día libre extra";
export const TIPOS = [TIPO_VENTANA, TIPO_CIERRE, TIPO_DIA_LIBRE];

// Los días de vacaciones dentro de estos tipos cuentan como «en ventana». Los días libres extra no
// gastan vacaciones: el servidor los trata como festivos.
export const TIPOS_EN_VENTANA = [TIPO_VENTANA, TIPO_CIERRE];

// Colores de cada tipo: la marca (barra de la cabecera del calendario, punto de la lista) y el fondo
// de sus días en el calendario
export const COLOR_TIPO = {
  [TIPO_VENTANA]: { marca: "bg-sky-400", fondo: "bg-sky-50", etiqueta: "bg-sky-50 text-sky-800 ring-sky-200" },
  [TIPO_CIERRE]: { marca: "bg-rose-500", fondo: "bg-rose-50", etiqueta: "bg-rose-50 text-rose-800 ring-rose-200" },
  [TIPO_DIA_LIBRE]: { marca: "bg-amber-400", fondo: "bg-amber-100", etiqueta: "bg-amber-50 text-amber-900 ring-amber-200" },
};

// Nombre corto de cada tipo, para las etiquetas
export const TIPO_CORTO = {
  [TIPO_VENTANA]: "Ventana",
  [TIPO_CIERRE]: "Cierre obligatorio",
  [TIPO_DIA_LIBRE]: "Día libre",
};

// {fecha: ventana} de los días que caen en una ventana o en el cierre (si se solapan, manda el cierre)
export function mapaVentanas(ventanas) {
  const mapa = {};
  for (const v of ventanas.filter((v) => TIPOS_EN_VENTANA.includes(v.tipo))) {
    for (let d = desdeISO(v.fecha_inicio); aISO(d) <= v.fecha_fin; d.setDate(d.getDate() + 1)) {
      const iso = aISO(d);
      if (mapa[iso]?.tipo !== TIPO_CIERRE) mapa[iso] = v;
    }
  }
  return mapa;
}

// Años (números) que tienen alguna ventana o cierre: solo en ellos cuenta lo de «fuera de ventana»
export function aniosConVentanas(ventanas) {
  const anios = new Set();
  for (const v of ventanas.filter((v) => TIPOS_EN_VENTANA.includes(v.tipo))) {
    for (let a = Number(v.fecha_inicio.slice(0, 4)); a <= Number(v.fecha_fin.slice(0, 4)); a++) anios.add(a);
  }
  return anios;
}

// Días laborables de un periodo que quedan fuera de las ventanas, en los años que tienen ventanas
// Año de transición: sin regla de ventanas (mismo valor que prototipo.vacaciones.ANIO_TRANSICION)
export const ANIO_TRANSICION = 2026;

export function diasFueraDeVentana(inicio, fin, festivos, ventanas) {
  const mapa = mapaVentanas(ventanas);
  const anios = aniosConVentanas(ventanas);
  return diasLaborables(inicio, fin, festivos).filter((d) => {
    const anio = Number(d.slice(0, 4));
    return anio > ANIO_TRANSICION && anios.has(anio) && !mapa[d];
  });
}
