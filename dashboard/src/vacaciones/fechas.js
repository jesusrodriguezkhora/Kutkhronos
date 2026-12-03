// Fechas del calendario de vacaciones (sin React). Las fechas van como texto "AAAA-MM-DD", como las
// envía Frappe: así se comparan directamente (orden alfabético = orden de fechas).
import { MESES, aISO } from "../planificacion/calculo";

export { MESES, aISO };

// "AAAA-MM-DD" -> Date local (sin pasar por UTC, que podría cambiar el día)
export function desdeISO(texto) {
  const [anio, mes, dia] = texto.split("-").map(Number);
  return new Date(anio, mes - 1, dia);
}

// Días laborables (lunes a viernes, sin festivos) entre dos fechas, ambas incluidas
export function diasLaborables(inicio, fin, festivos) {
  const dias = [];
  for (let d = desdeISO(inicio); aISO(d) <= fin; d.setDate(d.getDate() + 1)) {
    const iso = aISO(d);
    if (d.getDay() !== 0 && d.getDay() !== 6 && !festivos.has(iso)) dias.push(iso);
  }
  return dias;
}

// "3 de febrero de 2027"
export function fechaTexto(iso, conAnio = true) {
  const d = desdeISO(iso);
  const texto = `${d.getDate()} de ${MESES[d.getMonth()]}`;
  return conAnio ? `${texto} de ${d.getFullYear()}` : texto;
}

// "el 3 de febrero de 2027", "del 3 al 7 de febrero de 2027", "del 28 de enero al 2 de febrero de 2027"
// (mismo texto que prototipo.vacaciones.periodo_texto)
export function periodoTexto(inicio, fin) {
  if (inicio === fin) return `el ${fechaTexto(inicio)}`;
  if (inicio.slice(0, 4) !== fin.slice(0, 4)) return `del ${fechaTexto(inicio)} al ${fechaTexto(fin)}`;
  if (inicio.slice(0, 7) !== fin.slice(0, 7)) return `del ${fechaTexto(inicio, false)} al ${fechaTexto(fin)}`;
  return `del ${desdeISO(inicio).getDate()} al ${fechaTexto(fin)}`;
}

// "1 día" / "5 días"
export const textoDias = (n) => `${n} ${n === 1 ? "día" : "días"}`;

export const capitalizar = (texto) => texto.charAt(0).toUpperCase() + texto.slice(1);
