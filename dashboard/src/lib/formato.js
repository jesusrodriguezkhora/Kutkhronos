// Formato de los valores numéricos de toda la aplicación (formato español: "1.234,56").
//
// Importes, horas, sumas y porcentajes se muestran siempre con DECIMALES decimales, truncados (no
// redondeados): 1234,5 -> "1.234,50"; 90,324224 -> "90,32". Solo cambia lo que se ve: los cálculos
// se hacen con el valor completo. Los recuentos (nº de proyectos, de elementos…) van como enteros.
export const DECIMALES = 2;

const VACIO = "—";

const esVacio = (valor) => valor === null || valor === undefined || valor === "" || Number.isNaN(Number(valor));

// Trunca a DECIMALES. toFixed(6) quita antes los restos de coma flotante, para no perder un céntimo
// que sí está (0,29 × 100 = 28,999999999999996 debe quedar 29, no 28)
function truncar(valor) {
  const factor = 10 ** DECIMALES;
  return Math.trunc(Number((Number(valor) * factor).toFixed(6))) / factor || 0; // || 0: sin "-0,00"
}

const numeros = new Intl.NumberFormat("es-ES", {
  minimumFractionDigits: DECIMALES,
  maximumFractionDigits: DECIMALES,
  useGrouping: "always", // también en 4 cifras: "1.234,00" (es-ES no agrupa 4 cifras por defecto)
});

const euros = new Intl.NumberFormat("es-ES", {
  style: "currency",
  currency: "EUR",
  minimumFractionDigits: DECIMALES,
  maximumFractionDigits: DECIMALES,
  useGrouping: "always",
});

const enteros = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0, useGrouping: "always" });

// Número con decimales: 1234.567 -> "1.234,56". Sin valor: "—".
export function formatearNumero(valor) {
  if (esVacio(valor)) return VACIO;
  return numeros.format(truncar(valor));
}

// Importe en euros: 1234.567 -> "1.234,56 €"
export function formatearImporte(valor) {
  if (esVacio(valor)) return VACIO;
  return euros.format(truncar(valor));
}

// Recuentos (proyectos, elementos…): 1234 -> "1.234"
export function formatearEntero(valor) {
  if (esVacio(valor)) return VACIO;
  return enteros.format(Number(valor));
}

// Horas: 7.5 -> "7,50". 0 o vacío -> "" (las celdas sin horas se dejan en blanco)
export function formatearHoras(valor) {
  return valor ? formatearNumero(valor) : "";
}

// Porcentaje ya calculado: 90.324224 -> "90,32 %"
export function formatearPorcentajeValor(valor) {
  if (esVacio(valor)) return VACIO;
  return `${formatearNumero(valor)} %`;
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
