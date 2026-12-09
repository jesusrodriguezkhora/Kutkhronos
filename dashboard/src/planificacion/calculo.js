// Cálculos y utilidades de la tabla de planificación (sin React)

export const CONCEPTO_PROYECTO = "Proyecto";

export const CONCEPTO_VACACIONES = "Vacaciones";

// Longitud máxima del comentario de una celda (mismo que en planificacion_semana.py)
export const LONGITUD_MAXIMA_COMENTARIO = 500;

export const MESES = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];

// Formato de las horas: el común de la aplicación (lib/formato.js). 7.5 -> "7,50"; 0 o vacío -> ""
export { formatearHoras, formatearTotalHoras } from "../lib/formato";

// Horas en poco espacio, sin ceros a la derecha: 8.5 -> "8,5", 6 -> "6", 0 o vacío -> "0"
const horasSinCeros = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 2 });
export const horasCortas = (valor) => horasSinCeros.format(Number(valor) || 0);

// Inicial de cada día de la semana laboral (lunes a viernes)
export const INICIALES_DIAS = ["L", "M", "X", "J", "V"];

// "AAAA-MM-DD" de una fecha local (sin pasar por UTC, que podría cambiar el día)
export function aISO(fecha) {
  const mm = String(fecha.getMonth() + 1).padStart(2, "0");
  const dd = String(fecha.getDate()).padStart(2, "0");
  return `${fecha.getFullYear()}-${mm}-${dd}`;
}

// Primera semana que todavía se puede planificar. Una semana se cierra el martes a las 00:00
// (igual que es_pasada en el servidor), así que es la actual si hoy es lunes y, si no, la siguiente.
export function primeraSemanaEditable() {
  const hoy = new Date();
  const desfase = hoy.getDay() === 1 ? 0 : 7;
  const lunes = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - ((hoy.getDay() + 6) % 7) + desfase);
  return aISO(lunes);
}

// Celdas de la API -> estado del editor:
//   indice:  {proyecto: {empleado: horas}}           proyectos, por semana
//   semanal: {concepto: {empleado: horas}}           formación, comercial e interno, por semana
//   diario:  {concepto: {empleado: {fecha: horas}}}  vacaciones, por día
//   comentarios: {fila: {empleado: texto}}            fila = código del proyecto o concepto
export function indexarCeldas(celdas) {
  const indice = {};
  const semanal = {};
  const diario = {};
  const comentarios = {};
  for (const c of celdas) {
    const horas = Number(c.horas) || 0;
    if (c.concepto === CONCEPTO_PROYECTO) {
      indice[c.proyecto] = { ...indice[c.proyecto], [c.empleado]: horas };
    } else if (c.concepto === CONCEPTO_VACACIONES) {
      diario[c.concepto] = { ...diario[c.concepto] };
      diario[c.concepto][c.empleado] = { ...diario[c.concepto][c.empleado], [c.fecha]: horas };
    } else {
      semanal[c.concepto] = { ...semanal[c.concepto], [c.empleado]: horas };
    }
    if (c.comentario) {
      const fila = c.concepto === CONCEPTO_PROYECTO ? c.proyecto : c.concepto;
      comentarios[fila] = { ...comentarios[fila], [c.empleado]: c.comentario };
    }
  }
  return { indice, semanal, diario, comentarios };
}

// Horas de una persona en un concepto, sumando sus días
export function sumarDias(porDia = {}) {
  return Object.values(porDia).reduce((total, horas) => total + (horas || 0), 0);
}

// {concepto: {empleado: {fecha: horas}}} -> {concepto: {empleado: total de la semana}}, para la tabla
export function totalesDiarios(diario) {
  return Object.fromEntries(
    Object.entries(diario).map(([concepto, porEmpleado]) => [
      concepto,
      Object.fromEntries(Object.entries(porEmpleado).map(([empleado, dias]) => [empleado, sumarDias(dias)])),
    ])
  );
}

// Totales por fila, por persona y general
export function calcularTotales(indice, filas, empleados) {
  const porFila = {};
  const porEmpleado = Object.fromEntries(empleados.map((e) => [e.usuario, 0]));
  let general = 0;
  for (const fila of filas) {
    let total = 0;
    for (const e of empleados) {
      const horas = indice[fila]?.[e.usuario] || 0;
      total += horas;
      porEmpleado[e.usuario] += horas;
    }
    porFila[fila] = total;
    general += total;
  }
  return { porFila, porEmpleado, general };
}

// Por encima del máximo (con margen para los decimales)
export function superaMaximo(total, maximo) {
  return maximo != null && total > maximo + 1e-9;
}

// Múltiplo de media hora (0,5 · 1 · 1,5…)
export function esMediaHora(valor) {
  return Math.abs(valor * 2 - Math.round(valor * 2)) < 1e-9;
}

// Estado del editor -> celdas para la API (solo las que tienen horas)
export function aplanarCeldas(indice, semanal, diario, comentarios = {}) {
  const celdas = [];
  for (const [proyecto, porEmpleado] of Object.entries(indice)) {
    for (const [empleado, horas] of Object.entries(porEmpleado)) {
      if (horas) {
        celdas.push({
          concepto: CONCEPTO_PROYECTO, proyecto, empleado, fecha: null, horas,
          comentario: comentarios[proyecto]?.[empleado] || null,
        });
      }
    }
  }
  for (const [concepto, porEmpleado] of Object.entries(semanal)) {
    for (const [empleado, horas] of Object.entries(porEmpleado)) {
      if (horas) {
        celdas.push({
          concepto, proyecto: null, empleado, fecha: null, horas,
          comentario: comentarios[concepto]?.[empleado] || null,
        });
      }
    }
  }
  for (const [concepto, porEmpleado] of Object.entries(diario)) {
    for (const [empleado, dias] of Object.entries(porEmpleado)) {
      for (const [fecha, horas] of Object.entries(dias)) {
        if (horas) celdas.push({ concepto, proyecto: null, empleado, fecha, horas });
      }
    }
  }
  return celdas;
}
// "AAAA-MM-DD" más (o menos) unos días: para ir a la semana anterior o siguiente
export function sumarDiasISO(iso, dias) {
  const [a, m, d] = iso.split("-").map(Number);
  return aISO(new Date(a, m - 1, d + dias));
}

// "Semana del 14 al 18 de diciembre" o "Semana del 28 de diciembre al 1 de enero" (como en el servidor)
export function etiquetaSemana(lunes) {
  const viernes = sumarDiasISO(lunes, 4);
  const [, m1, d1] = lunes.split("-").map(Number);
  const [, m2, d2] = viernes.split("-").map(Number);
  if (m1 === m2) return `Semana del ${d1} al ${d2} de ${MESES[m2 - 1]}`;
  return `Semana del ${d1} de ${MESES[m1 - 1]} al ${d2} de ${MESES[m2 - 1]}`;
}

// Color de una barra de ocupación (planificado / disponible): ámbar si va floja, salvia si está bien,
// rojo si se pasa
export function colorOcupacion(planificado, capacidad) {
  if (!capacidad) return planificado ? "bg-red-500" : "bg-transparent";
  const ocupacion = planificado / capacidad;
  if (ocupacion > 1 + 1e-9) return "bg-red-500";
  if (ocupacion >= 0.9) return "bg-salvia-700";
  if (ocupacion >= 0.5) return "bg-salvia-400";
  return "bg-amber-400";
}

// Ancho (en %) de la barra de ocupación
export function anchoOcupacion(planificado, capacidad) {
  if (!capacidad) return planificado ? 100 : 0;
  return Math.min(100, (planificado / capacidad) * 100);
}
