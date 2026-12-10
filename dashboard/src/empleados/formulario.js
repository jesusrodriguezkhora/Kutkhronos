import { ESTILOS } from "../lib/estilos";

// Constantes y utilidades compartidas por los formularios de alta y edición de empleados

export const clases = ESTILOS.claro;

// Sin caracteres que se confunden al leerlos o dictarlos (I, l, 1, O, 0)
const CARACTERES = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%&*?";

export function generarContrasena(longitud = 14) {
  const aleatorios = crypto.getRandomValues(new Uint32Array(longitud));
  return Array.from(aleatorios, (n) => CARACTERES[n % CARACTERES.length]).join("");
}

// Opciones del campo Posición (DocType Datos Laborales)
export const POSICIONES = ["Beca", "Prácticas", "Consultor", "Consultor Senior", "Coordinador", "Director"];

// Igual que calcular_coste_hora en datos_laborales.py, para mostrarlo mientras se escribe
export const SEMANAS_ANIO = 52;

export function calcularCosteHora(salarioAnual, horasSemanales) {
  const horasAnio = Number(horasSemanales) * SEMANAS_ANIO;
  if (!(Number(salarioAnual) > 0) || !(horasAnio > 0)) return null;
  return Number(salarioAnual) / horasAnio;
}

// Días de vacaciones al año si no se indican otros (mismo valor que prototipo.vacaciones.CUPO_ANUAL)
export const DIAS_VACACIONES_POR_DEFECTO = 23;

// --- Jornada de cada día (mismas reglas que prototipo.planificacion.semanas) ---

export const DIAS_JORNADA = [
  { campo: "horas_lunes", nombre: "Lunes", corto: "L" },
  { campo: "horas_martes", nombre: "Martes", corto: "M" },
  { campo: "horas_miercoles", nombre: "Miércoles", corto: "X" },
  { campo: "horas_jueves", nombre: "Jueves", corto: "J" },
  { campo: "horas_viernes", nombre: "Viernes", corto: "V" },
];

// Horas semanales más habituales, como atajo en el formulario
export const HORAS_HABITUALES = [40, 25];

const redondear = (n) => Math.round(n * 100) / 100;

// Reparto que se propone para unas horas semanales: con 40 h, 8,5 h de lunes a jueves y 6 h el
// viernes; con otras, lo mismo cada día (25 h -> 5 h). Lo que no cuadre al redondear va al viernes.
export function repartoPorDefecto(horasSemanales) {
  const h = Number(horasSemanales);
  if (!(h > 0)) return ["", "", "", "", ""];
  if (Math.abs(h - 40) < 1e-9) return ["8.5", "8.5", "8.5", "8.5", "6"];
  const cadaDia = redondear(h / 5);
  return [...Array(4).fill(String(cadaDia)), String(redondear(h - cadaDia * 4))];
}

export const sumarJornada = (horasDia) => horasDia.reduce((total, h) => total + (Number(h) || 0), 0);

// Valores de los datos laborales para el formulario ("" en vez de null en los campos vacíos).
// horas_dia: [lunes…viernes] como texto; si la cuenta no tiene ninguno, el reparto por defecto.
export function laboralesIniciales(empleado) {
  const horasSemanales = empleado?.horas_semanales ? String(empleado.horas_semanales) : "";
  const guardadas = DIAS_JORNADA.map((d) => (empleado?.[d.campo] ? String(empleado[d.campo]) : ""));
  return {
    posicion: empleado?.posicion ?? "",
    salario_anual: empleado?.salario_anual ? String(empleado.salario_anual) : "",
    horas_semanales: horasSemanales,
    horas_dia: guardadas.some(Boolean) ? guardadas : repartoPorDefecto(horasSemanales),
    dias_vacaciones: String(empleado?.dias_vacaciones ?? DIAS_VACACIONES_POR_DEFECTO),
    dias_acumulados: String(empleado?.dias_acumulados ?? 0),
    vacaciones_2026: String(empleado?.vacaciones_2026 ?? 0),
  };
}

// ¿La jornada de cada día es válida? (ningún día negativo ni de más de 24 h y, entre todos, no más que
// las horas semanales). Devuelve el motivo o null.
export function errorJornada(datos) {
  if (!Number(datos.horas_semanales)) return null;
  if (datos.horas_dia.some((h) => Number(h) < 0 || Number(h) > 24)) return "Cada día debe tener entre 0 y 24 horas.";
  if (sumarJornada(datos.horas_dia) > Number(datos.horas_semanales) + 1e-9) {
    return "Entre todos los días no pueden superar las horas semanales.";
  }
  return null;
}

// Datos laborales tal y como se envían a la API (crear_empleado y modificar_empleado)
export function laboralesParaEnviar(datos) {
  return {
    posicion: datos.posicion,
    salario_anual: datos.salario_anual,
    horas_semanales: datos.horas_semanales,
    dias_vacaciones: datos.dias_vacaciones,
    dias_acumulados: datos.dias_acumulados,
    vacaciones_2026: datos.vacaciones_2026,
    horas_dia: Number(datos.horas_semanales) ? JSON.stringify(datos.horas_dia.map((h) => Number(h) || 0)) : null,
  };
}
