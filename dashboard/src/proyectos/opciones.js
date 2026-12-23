// Estados, tipos y reglas de los proyectos. No se definen aquí: los define el servidor
// (prototipo/reglas_proyecto.py) y llegan con el perfil (prototipo.api.sesion.mi_perfil).
// Inicio.jsx los fija con fijarReglas antes de pintar ninguna página; desde ahí, el resto del SPA los
// importa como constantes normales (un import de JavaScript ve siempre el valor actual de un `export let`).
// Solo se pueden usar dentro de funciones y componentes, nunca al cargar un módulo (aún estarían vacíos).

// Todas las opciones: para filtrar y para mostrar
export let ESTADOS = [];
export let TIPOS = [];
// Opciones al crear un proyecto suelto: un contrato basado solo nace de un acuerdo marco
export let TIPOS_SUELTOS = [];

export let ESTADO_OPORTUNIDAD = "";
export let ESTADO_PROPUESTA = "";
export let ESTADO_ACEPTADO = "";
export let ESTADO_RECHAZADO = "";
// Proyecto cerrado: ya no admite cambios ni horas, pero sigue en históricos e indicadores
export let ESTADO_CERRADO = "";

export let TIPO_ACUERDO_MARCO = "";
// Las subvenciones van siempre sin IVA
export let TIPO_SUBVENCION = "";
export let TIPO_CONTRATO_BASADO = "";

// Estados de un proyecto ganado (aceptado, siga abierto o ya cerrado). Son los que suman en la fila de
// total del Pipeline.
export let ESTADOS_GANADOS = [];
// Para pasar a estos estados, los proyectos de estos tipos necesitan un fee estimate relleno
export let ESTADOS_CON_FEE = [];
export let TIPOS_CON_FEE = [];
// Estados en los que un acuerdo marco admite contratos basados nuevos
export let ESTADOS_ACUERDO_ADMITE_BASADOS = [];

// Guarda las reglas que manda el servidor (perfil.reglas_proyecto). Lo llama Inicio.jsx.
export function fijarReglas(r) {
  ESTADOS = r.estados;
  TIPOS = r.tipos;
  TIPOS_SUELTOS = r.tipos_sueltos;
  ESTADO_OPORTUNIDAD = r.estado_oportunidad;
  ESTADO_PROPUESTA = r.estado_propuesta;
  ESTADO_ACEPTADO = r.estado_aceptado;
  ESTADO_RECHAZADO = r.estado_rechazado;
  ESTADO_CERRADO = r.estado_cerrado;
  TIPO_ACUERDO_MARCO = r.tipo_acuerdo_marco;
  TIPO_SUBVENCION = r.tipo_subvencion;
  TIPO_CONTRATO_BASADO = r.tipo_contrato_basado;
  ESTADOS_GANADOS = r.estados_ganados;
  ESTADOS_CON_FEE = r.estados_con_fee;
  TIPOS_CON_FEE = r.tipos_con_fee;
  ESTADOS_ACUERDO_ADMITE_BASADOS = r.estados_acuerdo_admite_basados;
}

// Nombre con el que se muestra un proyecto (los anteriores al campo Nombre usan la descripción)
export const nombreDe = (p) => p?.nombre || p?.descripcion || "";

// Coordinadores de un proyecto, en texto ("Ana López, Juan Pérez")
export const textoCoordinadores = (p) =>
  (p?.coordinadores ?? []).map((c) => (typeof c === "string" ? c : c.nombre || c.usuario)).join(", ") ||
  p?.responsable_nombre ||
  "";