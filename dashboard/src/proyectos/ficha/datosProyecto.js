// Datos del formulario de la ficha del proyecto, sin React: valores iniciales, cálculo de fechas e
// importes por año, campos obligatorios y lo que se envía al guardar.
import { ESTADO_OPORTUNIDAD, ESTADO_RECHAZADO, TIPO_CONTRATO_BASADO, TIPO_SUBVENCION, nombreDe } from "../opciones";
import { duracionDesdeFechas, finDesdeDuracion } from "../duracion";
import { aniosDelProyecto, alinear, repartir, sumar } from "../importes";

// Valores del formulario a partir de un proyecto existente o de un acuerdo marco (nuevo contrato basado)
export function valoresIniciales(proyecto, acuerdoMarco) {
  const esNuevoBasado = !proyecto && !!acuerdoMarco;
  return {
    nombre: nombreDe(proyecto),
    tipo: proyecto?.tipo ?? (esNuevoBasado ? TIPO_CONTRATO_BASADO : ""),
    cliente: proyecto?.cliente ?? acuerdoMarco?.cliente ?? "",
    importe: proyecto?.importe ?? "",
    importes_anuales: (proyecto?.importes_anuales ?? []).map((f) => ({ anio: f.anio, importe: f.importe })),
    estado: proyecto?.estado ?? ESTADO_OPORTUNIDAD,
    descripcion: proyecto?.descripcion ?? "",
    comentarios: proyecto?.comentarios ?? "",
    fecha_inicio: proyecto?.fecha_inicio ?? "",
    fecha_fin: proyecto?.fecha_fin ?? "",
    duracion: proyecto?.duracion ?? "",
    unidad_duracion: proyecto?.unidad_duracion || "Meses",
    coordinadores: (proyecto?.coordinadores ?? []).map((c) => c.usuario),
    facturacion: proyecto?.facturacion ?? "",
    canarias: !!proyecto?.canarias,
    motivo_rechazo: proyecto?.motivo_rechazo ?? "",
    subtipo: proyecto?.subtipo ?? "",
    lider_proyecto: proyecto?.lider_proyecto ?? "",
    miembros_consorcio: proyecto?.miembros_consorcio ?? "",
  };
}

// Las subvenciones tienen donante en vez de cliente
export const etiquetaCliente = (tipo) => (tipo === TIPO_SUBVENCION ? "Donante" : "Cliente");

// Fecha de fin y duración: al cambiar una, se recalcula la otra (el servidor lo repite al guardar).
// Cada función recibe los datos y devuelve los datos nuevos.
export const conFin = (d, fin) => ({
  ...d,
  fecha_fin: fin,
  duracion: duracionDesdeFechas(d.fecha_inicio, fin, d.unidad_duracion),
});

export const conDuracion = (d, duracion) => ({
  ...d,
  duracion,
  fecha_fin: finDesdeDuracion(d.fecha_inicio, duracion, d.unidad_duracion) || d.fecha_fin,
});

// Misma fecha de fin, expresada en la otra unidad (sin fin, el número se reinterpreta y mueve el fin)
export const conUnidad = (d, unidad) =>
  d.fecha_inicio && d.fecha_fin
    ? { ...d, unidad_duracion: unidad, duracion: duracionDesdeFechas(d.fecha_inicio, d.fecha_fin, unidad) }
    : { ...d, unidad_duracion: unidad, fecha_fin: finDesdeDuracion(d.fecha_inicio, d.duracion, unidad) || d.fecha_fin };

// Al cambiar el inicio: con fecha de fin, se recalcula la duración; sin ella, el fin a partir de la duración
export const conInicio = (d, inicio) =>
  d.fecha_fin
    ? { ...d, fecha_inicio: inicio, duracion: duracionDesdeFechas(inicio, d.fecha_fin, d.unidad_duracion) }
    : { ...d, fecha_inicio: inicio, fecha_fin: finDesdeDuracion(inicio, d.duracion, d.unidad_duracion) };

// Importe por año: una fila por año natural. Sin filas guardadas (o sin tocar), el reparto por defecto
// sigue al importe; con filas, se conservan. Si la suma no cuadra con el importe total se avisa (de más o
// de menos), pero se puede guardar igualmente.
export function importesAnuales(datos) {
  const anios = aniosDelProyecto(datos.fecha_inicio, datos.fecha_fin);
  const filas = datos.importes_anuales.length ? alinear(datos.importes_anuales, anios) : repartir(datos.importe, anios);
  const suma = sumar(filas);
  const diferencia = suma - (Number(datos.importe) || 0);
  return { anios, filas, suma, diferencia, noCuadra: anios.length > 0 && Math.abs(diferencia) > 0.005 };
}

// Campos obligatorios que faltan (mismo criterio que el servidor: Proyecto.validar_obligatorios).
// El importe puede ser 0, pero no puede quedar vacío.
export const camposQueFaltan = (datos) =>
  [
    !datos.nombre.trim() && "nombre",
    !datos.tipo && "tipo",
    !datos.cliente && etiquetaCliente(datos.tipo).toLowerCase(),
    !datos.estado && "estado",
    (datos.importe === "" || datos.importe == null) && "importe",
  ].filter(Boolean);

// Lo que se envía al servidor. El cliente y el tipo de un contrato basado los fija el servidor (herencia
// del acuerdo); el tipo de un proyecto que ya existe solo cambia con «Cambiar tipo».
export function valoresParaGuardar(datos, { esNuevo, esBasado }) {
  const valores = {
    nombre: datos.nombre.trim(),
    importe: datos.importe === "" ? 0 : Number(datos.importe),
    estado: datos.estado,
    descripcion: datos.descripcion.trim() || null,
    comentarios: datos.comentarios.trim() || null,
    fecha_inicio: datos.fecha_inicio || null,
    fecha_fin: datos.fecha_fin || null,
    duracion: datos.duracion === "" || datos.duracion == null ? null : Number(datos.duracion),
    unidad_duracion: datos.unidad_duracion,
    importes_anuales: importesAnuales(datos).filas.map((f) => ({ anio: f.anio, importe: Number(f.importe) || 0 })),
    coordinadores: datos.coordinadores.map((usuario) => ({ usuario })),
    facturacion: datos.facturacion.trim() || null,
    canarias: datos.canarias ? 1 : 0,
    motivo_rechazo: datos.estado === ESTADO_RECHAZADO ? datos.motivo_rechazo.trim() || null : null,
  };
  if (!esBasado) {
    valores.cliente = datos.cliente || null;
    if (esNuevo) valores.tipo = datos.tipo;
  }
  if (datos.tipo === TIPO_SUBVENCION) {
    valores.subtipo = datos.subtipo || null;
    valores.lider_proyecto = datos.lider_proyecto || null;
    valores.miembros_consorcio = datos.miembros_consorcio || null;
  }
  return valores;
}