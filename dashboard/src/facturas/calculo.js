// Reglas y cálculos de la tabla de facturas (el servidor las vuelve a comprobar al guardar:
// prototipo/prototipo/doctype/factura/factura.py)

export const ESTADOS_FACTURA = ["Enviada", "Cobrada", "Anulada", "Abono"];
export const ESTADO_COBRADA = "Cobrada";
// Facturación real: las vigentes (mismo valor que ESTADOS_FACTURACION_REAL del DocType Factura)
export const ESTADOS_FACTURACION_REAL = ["Enviada", ESTADO_COBRADA];
export const IVA_POR_DEFECTO = 21;

// Campos que se guardan de cada factura (iva y total los calcula el servidor)
const CAMPOS = [
  "numero",
  "fecha_emision",
  "cliente",
  "proyecto",
  "concepto",
  "base",
  "iva_porcentaje",
  "estado",
  "fecha_pago",
];

// Importes de facturas e histórico: el formato común de la aplicación (lib/formato.js)
export { formatearImporte as formatearEuros } from "../lib/formato";

// Texto escrito en un campo de importe o porcentaje -> número (null si no es un número).
// Admite "1234,56", "1.234,56" y "1234.56".
export function aNumero(texto) {
  if (texto === null || texto === undefined) return null;
  let limpio = String(texto).trim().replace(/\s|€|%/g, "");
  if (limpio === "") return null;
  if (limpio.includes(",")) limpio = limpio.replace(/\./g, "").replace(",", ".");
  const numero = Number(limpio);
  return Number.isFinite(numero) ? numero : null;
}

// Número -> texto para el campo ("1234,5")
export const aTexto = (numero) => (numero === null || numero === undefined ? "" : String(numero).replace(".", ","));

const redondear = (valor) => Math.round(valor * 100) / 100;

// IVA y total de una fila a partir de lo escrito (null si la base no es válida). Las importadas del
// Excel conservan el IVA y el total del Excel mientras no se cambien la base ni el % (como en el servidor).
export function importes(fila) {
  if (fila.importada && fila.base === fila.base_original && fila.iva_porcentaje === fila.porcentaje_original) {
    return { iva: fila.iva_guardado, total: fila.total_guardado };
  }
  const base = aNumero(fila.base);
  const porcentaje = aNumero(fila.iva_porcentaje) ?? 0;
  if (base === null) return { iva: null, total: null };
  const iva = redondear((base * porcentaje) / 100);
  return { iva, total: redondear(base + iva) };
}

// Suma de las bases (sin IVA) de unas filas; las que no tienen una base válida no suman
export const sumarBases = (filas) => redondear(filas.reduce((suma, f) => suma + (aNumero(f.base) ?? 0), 0));

let contador = 0;

// Fila de la tabla a partir de una factura guardada. "clave" identifica la fila en React (las nuevas
// todavía no tienen name).
export function filaDeFactura(f) {
  return {
    clave: f.name,
    name: f.name,
    modificado: f.modificado,
    numero: f.numero ?? "",
    fecha_emision: f.fecha_emision ?? "",
    cliente: f.cliente ?? "",
    proyecto: f.proyecto ?? "",
    proyecto_descripcion: f.proyecto_descripcion ?? "",
    concepto: f.concepto ?? "",
    base: aTexto(f.base),
    iva_porcentaje: aTexto(f.iva_porcentaje),
    estado: f.estado ?? ESTADOS_FACTURA[0],
    fecha_pago: f.fecha_pago ?? "",
    // Solo lectura en la tabla
    fecha_envio: f.fecha_envio ?? "",
    comentario: f.comentario ?? "",
    informe: f.informe ?? "",
    modificado_por: f.modificado_por ?? "",
    editable: Boolean(f.editable),
    importada: Boolean(f.importada),
    iva_guardado: f.iva,
    total_guardado: f.total,
    base_original: aTexto(f.base),
    porcentaje_original: aTexto(f.iva_porcentaje),
  };
}

export function filaNueva() {
  contador += 1;
  return {
    clave: `nueva-${contador}`,
    name: null,
    modificado: null,
    numero: "",
    fecha_emision: "",
    cliente: "",
    proyecto: "",
    proyecto_descripcion: "",
    concepto: "",
    base: "",
    iva_porcentaje: aTexto(IVA_POR_DEFECTO),
    estado: ESTADOS_FACTURA[0],
    fecha_pago: "",
    fecha_envio: "",
    comentario: "",
    informe: "",
    modificado_por: "",
    editable: true,
    importada: false,
  };
}

// ¿La fila tiene cambios respecto a la factura guardada? Las nuevas, siempre.
export function cambiada(fila, original) {
  if (!original) return true;
  return CAMPOS.some((c) => String(fila[c] ?? "") !== String(original[c] ?? ""));
}

// Lo que se envía al servidor de una fila
export function paraGuardar(fila) {
  return {
    name: fila.name,
    modificado: fila.modificado,
    numero: fila.numero,
    fecha_emision: fila.fecha_emision,
    cliente: fila.cliente,
    proyecto: fila.proyecto,
    concepto: fila.concepto,
    base: aNumero(fila.base),
    iva_porcentaje: aNumero(fila.iva_porcentaje),
    estado: fila.estado,
    fecha_pago: fila.fecha_pago,
  };
}

// Primer problema que impide guardar una fila (null si está bien). anio: el de la tabla (null con todos
// los años: entonces la fecha de emisión tiene que seguir en su año).
export function problemaDe(fila, anio, original) {
  const quien = fila.numero.trim() ? `La factura ${fila.numero.trim()}` : "Una factura sin número";
  const faltan = [
    !fila.numero.trim() && "número",
    !fila.fecha_emision && "fecha de emisión",
    !fila.cliente.trim() && "cliente",
    !fila.concepto.trim() && "concepto",
    !fila.base.trim() && "base",
    !fila.estado && "estado",
  ].filter(Boolean);
  if (faltan.length) return `${quien}: falta ${faltan.join(", ")}.`;

  // Negativa en los abonos y las rectificativas
  const base = aNumero(fila.base);
  if (base === null) return `${quien}: la base no es un importe válido.`;
  if (base === 0 && !fila.importada) return `${quien}: la base no puede ser cero.`;
  const porcentaje = aNumero(fila.iva_porcentaje);
  if (porcentaje === null || porcentaje < 0 || porcentaje > 100) return `${quien}: el IVA tiene que estar entre 0 y 100 %.`;
  const anioFila = anio ?? original?.fecha_emision?.slice(0, 4);
  if (anioFila && !fila.fecha_emision.startsWith(`${anioFila}-`))
    return `${quien}: la fecha de emisión tiene que ser de ${anioFila}.`;
  // Las importadas pueden estar cobradas sin fecha de pago (en el Excel no siempre se apuntaba)
  if (fila.estado === ESTADO_COBRADA && !fila.fecha_pago && !fila.importada)
    return `${quien}: está cobrada, indica la fecha de pago.`;
  if (fila.fecha_pago && fila.fecha_pago < fila.fecha_emision)
    return `${quien}: la fecha de pago no puede ser anterior a la de emisión.`;
  return null;
}

// Números repetidos dentro de la tabla (sin distinguir mayúsculas ni espacios)
export function numerosRepetidos(filas) {
  const vistos = new Map();
  for (const f of filas) {
    const clave = f.numero.trim().toLowerCase();
    if (clave) vistos.set(clave, (vistos.get(clave) ?? 0) + 1);
  }
  return filas.filter((f) => vistos.get(f.numero.trim().toLowerCase()) > 1).map((f) => f.numero.trim());
}

// Texto sin tildes y en minúsculas, para buscar sin importar cómo se escriba
const normalizar = (texto) =>
  (texto || "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

// ¿La fila coincide con la búsqueda? (número, cliente, proyecto o concepto). Las nuevas siempre se ven,
// para que no desaparezcan mientras se rellenan.
export function coincide(fila, busqueda) {
  const buscado = normalizar(busqueda.trim());
  if (!buscado || !fila.name) return true;
  return [fila.numero, fila.cliente, fila.proyecto, fila.proyecto_descripcion, fila.concepto, fila.comentario].some(
    (campo) => normalizar(campo).includes(buscado)
  );
}

export { normalizar };

// Comparación "natural" de números de factura: "2.2026" antes que "10.2026", y R5 junto a las R
const COMPARAR_TEXTO = new Intl.Collator("es", { numeric: true, sensitivity: "base" });
export const compararTexto = (a, b) => COMPARAR_TEXTO.compare(a ?? "", b ?? "");