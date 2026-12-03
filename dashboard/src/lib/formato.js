// Formato de los valores numéricos de toda la aplicación (formato español: "1.234,56").
//
// Importes, horas y sumas se muestran siempre con al menos MIN_DECIMALES decimales y,
// si el valor tiene más, se conservan hasta MAX_DECIMALES: no se pierde precisión al mostrarlo.
// El tope solo evita enseñar los restos de la aritmética de coma flotante (0,1 + 0,2 =
// 0,30000000000000004 se ve "0,30"). Los porcentajes, con dos decimales truncados (ver más abajo).
// Los recuentos (nº de proyectos, de elementos…) van como enteros.
export const MIN_DECIMALES = 2;
export const MAX_DECIMALES = 6;

const VACIO = "—";

const esVacio = (valor) => valor === null || valor === undefined || valor === "" || Number.isNaN(Number(valor));

const numeros = new Intl.NumberFormat("es-ES", {
  minimumFractionDigits: MIN_DECIMALES,
  maximumFractionDigits: MAX_DECIMALES,
  useGrouping: "always", // también en 4 cifras: "1.234,00" (es-ES no agrupa 4 cifras por defecto)
});

const euros = new Intl.NumberFormat("es-ES", {
  style: "currency",
  currency: "EUR",
  minimumFractionDigits: MIN_DECIMALES,
  maximumFractionDigits: MAX_DECIMALES,
  useGrouping: "always",
});

const enteros = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0, useGrouping: "always" });

// Número con decimales: 1234.5 -> "1.234,50". Sin valor: "—".
export function formatearNumero(valor) {
  if (esVacio(valor)) return VACIO;
  return numeros.format(Number(valor));
}

// Importe en euros: 1234.5 -> "1.234,50 €"
export function formatearImporte(valor) {
  if (esVacio(valor)) return VACIO;
  return euros.format(Number(valor));
}

// Recuentos (proyectos, elementos…): 1234 -> "1.234"
export function formatearEntero(valor) {
  if (esVacio(valor)) return VACIO;
  return enteros.format(Number(valor));
}

// Horas: 7.5 -> "7,50". 0 o vacío -> "" (las celdas sin horas se dejan en blanco)
export function formatearHoras(valor) {
  return valor ? numeros.format(Number(valor)) : "";
}

// Los porcentajes llevan siempre dos decimales, truncados (no redondeados): 90,324224 -> "90,32 %"
const DECIMALES_PORCENTAJE = 2;
const porcentajes = new Intl.NumberFormat("es-ES", {
  minimumFractionDigits: DECIMALES_PORCENTAJE,
  maximumFractionDigits: DECIMALES_PORCENTAJE,
  useGrouping: "always",
});

function truncar(valor, decimales) {
  const factor = 10 ** decimales;
  // toFixed(6) quita los restos de coma flotante antes de truncar (0,29 × 100 = 28,999999999999996)
  return Math.trunc(Number((valor * factor).toFixed(6))) / factor;
}

// Porcentaje ya calculado: 12.3456 -> "12,34 %"
export function formatearPorcentajeValor(valor) {
  if (esVacio(valor)) return VACIO;
  return `${porcentajes.format(truncar(Number(valor), DECIMALES_PORCENTAJE))} %`;
}

// Porcentaje de una parte sobre un total: (1, 3) -> "33,33 %"
export function formatearPorcentaje(parte, total) {
  if (!total) return VACIO;
  return formatearPorcentajeValor((parte / total) * 100);
}

const eurosCompactos = new Intl.NumberFormat("es-ES", {
  style: "currency",
  currency: "EUR",
  notation: "compact",
  maximumFractionDigits: 1,
});

// Solo para las marcas de los ejes de los gráficos ("16 mil €", "1,2 M€"), nunca para un valor:
// los valores se muestran con formatearImporte
export function formatearImporteCompacto(valor) {
  if (esVacio(valor)) return VACIO;
  return eurosCompactos.format(valor);
}

// Frappe envía las fechas como "AAAA-MM-DD"; las mostramos como "DD/MM/AAAA"
export function formatearFecha(valor) {
  if (!valor) return VACIO;
  const [anio, mes, dia] = valor.split("-");
  return `${dia}/${mes}/${anio}`;
}

export function formatearCosteHora(valor) {
  if (esVacio(valor)) return VACIO;
  return `${formatearImporte(valor)}/h`;
}

// Total de horas, que se muestra aunque sea cero: 0 -> "0,00"
export function formatearTotalHoras(valor) {
  return formatearNumero(valor || 0);
}
