// Todas las opciones: para filtrar y para mostrar
export const TIPOS = ["Licitación", "Contrato menor", "Contrato privado", "Acuerdo marco", "Subvención", "Contrato basado"];
export const ESTADOS = ["Oportunidad", "Propuesta", "Aceptado", "Rechazado", "Cerrado"];

// Opciones al crear un proyecto suelto: un contrato basado solo nace de un acuerdo marco
export const TIPOS_SUELTOS = ["Licitación", "Contrato menor", "Contrato privado", "Acuerdo marco", "Subvención"];

// Proyecto cerrado: ya no admite cambios ni horas, pero sigue en históricos e indicadores. Solo se
// cierra un proyecto aceptado y solo CEO y Administración lo reabren (mismo criterio que proyecto.py).
export const ESTADO_CERRADO = "Cerrado";
export const ESTADO_ACEPTADO = "Aceptado";
// Estados de un proyecto ganado (aceptado, siga abierto o ya cerrado)
export const ESTADOS_GANADOS = [ESTADO_ACEPTADO, ESTADO_CERRADO];

// Las subvenciones van siempre sin IVA
export const TIPO_SUBVENCION = "Subvención";

// Estados en los que un acuerdo marco admite contratos basados nuevos (mismos que en proyecto.py)
export const ESTADOS_ACUERDO_CON_BASADOS = ["Aceptado"];

// Para pasar a estos estados, los proyectos de estos tipos necesitan un fee estimate guardado (mismo que proyecto.py)
export const ESTADOS_CON_FEE = ["Aceptado"];
export const TIPOS_CON_FEE = ["Licitación", "Contrato menor", "Contrato privado", "Contrato basado", "Subvención"];

// Estados que suman en la fila de total del Pipeline
export const ESTADOS_SUMAN_TOTAL = ["Aceptado", "Cerrado"];

// Nombre con el que se muestra un proyecto (los anteriores al campo Nombre usan la descripción)
export const nombreDe = (p) => p?.nombre || p?.descripcion || "";

// Coordinadores de un proyecto, en texto ("Ana López, Juan Pérez")
export const textoCoordinadores = (p) =>
  (p?.coordinadores ?? []).map((c) => (typeof c === "string" ? c : c.nombre || c.usuario)).join(", ") ||
  p?.responsable_nombre ||
  "";
