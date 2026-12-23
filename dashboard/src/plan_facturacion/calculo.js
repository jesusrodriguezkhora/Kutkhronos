// Cálculos del Plan de facturación (antes «Histórico»). Los importes se escriben sin IVA; el IVA es el
// del proyecto. El servidor vuelve a comprobar las reglas al guardar (prototipo/doctype/facturacion_anual).
import { aNumero, aTexto } from "../facturas/calculo";
import { TIPO_SUBVENCION } from "../proyectos/opciones";

export const MESES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
export const NOMBRES_MES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

const redondear = (valor) => Math.round(valor * 100) / 100;
const aCentimos = (valor) => Math.round((Number(valor) || 0) * 100);

// Importe con IVA a partir del importe sin IVA y el porcentaje
export const conIva = (importe, iva) => redondear(importe * (1 + (aNumero(iva) ?? 0) / 100));

// Meses del año que ya han terminado (hoy: "AAAA-MM-DD", la fecha del servidor). En un año pasado, todos;
// en uno futuro, ninguno. El mes en curso no ha terminado.
export function mesesTerminados(anio, hoy) {
  const [anioHoy, mesHoy] = (hoy ?? "").split("-").map(Number);
  if (!anioHoy) return [];
  return MESES.filter((mes) => anio < anioHoy || (anio === anioHoy && mes < mesHoy));
}

// Fila de la tabla a partir de lo que devuelve la API. Cada mes: importe planificado como texto editable
// ("1500,5"), emitida y automatico (calculado por el autorrellenado; si no, lo ha puesto una persona y se
// respeta). La facturación real va aparte (reales: {mes: {importe, facturas}}, sale de las facturas y no
// se edita) y `terminados`, los meses ya terminados: el autorrellenado no los toca.
export function filaDeApi(f, { anio, hoy } = {}) {
  const meses = {};
  const reales = {};
  for (const mes of MESES) {
    const m = f.meses[mes] ?? f.meses[String(mes)];
    meses[mes] = { importe: m ? aTexto(m.importe) : "", emitida: !!m?.emitida, automatico: !!m?.automatico };
    const r = f.reales?.[mes] ?? f.reales?.[String(mes)];
    reales[mes] = { importe: Number(r?.importe) || 0, facturas: Number(r?.facturas) || 0 };
  }
  return { ...f, iva: aTexto(f.iva_porcentaje), meses, reales, terminados: mesesTerminados(anio, hoy) };
}

const terminado = (fila, mes) => (fila.terminados ?? []).includes(mes);

// --- Autorrellenado ---
//
// Un mes está «fijado» si tiene la factura emitida o un importe puesto a mano (también un 0: ese mes no se
// quiere facturar). Los automáticos y los vacíos son los que el autorrellenado puede rellenar.
export const esFijo = (m) => m.emitida || (!m.automatico && m.importe.trim() !== "");

// Reparte `restante` (en euros) a partes iguales entre `meses`, con dos decimales; el último absorbe la
// diferencia del redondeo, para que la suma sea exacta. Nunca da importes negativos: si no hay nada que
// repartir (o es negativo), los meses quedan vacíos.
export function repartirEntre(restante, meses) {
  const centimos = aCentimos(restante);
  if (!meses.length || centimos <= 0) return Object.fromEntries(meses.map((mes) => [mes, null]));
  let base = Math.round(centimos / meses.length);
  // Con muy poco que repartir, redondear hacia arriba podría dejar el último en negativo
  if (base * (meses.length - 1) > centimos) base = Math.floor(centimos / meses.length);
  return Object.fromEntries(
    meses.map((mes, i) => [mes, (i === meses.length - 1 ? centimos - base * (meses.length - 1) : base) / 100])
  );
}

// Aplica un reparto a los meses de una fila: los meses repartidos quedan como automáticos
function aplicarReparto(fila, reparto) {
  const meses = { ...fila.meses };
  for (const [mes, importe] of Object.entries(reparto)) {
    meses[mes] = { ...meses[mes], importe: importe ? aTexto(importe) : "", automatico: true };
  }
  return { ...fila, meses };
}

const sumaDe = (fila, meses) => meses.reduce((s, mes) => s + (aNumero(fila.meses[mes].importe) ?? 0), 0);

// Tras escribir a mano en `mesEditado`: lo que queda del importe del año (asignado − todos los demás meses)
// se reparte a partes iguales entre los meses POSTERIORES que no estén fijados ni hayan terminado. Los
// anteriores y los ya terminados (la planificación histórica) no se tocan. Solo se reparte lo planificado:
// la facturación real va aparte y no entra en la cuenta (no se cuenta dos veces).
export function autorrellenarDesde(fila, mesEditado) {
  const destino = MESES.filter((mes) => mes > mesEditado && !esFijo(fila.meses[mes]) && !terminado(fila, mes));
  if (!destino.length) return fila;
  const resto = MESES.filter((mes) => !destino.includes(mes));
  return aplicarReparto(fila, repartirEntre((Number(fila.asignado) || 0) - sumaDe(fila, resto), destino));
}

// «Redistribuir»: vuelve a repartir lo que queda entre los meses automáticos de la fila que no hayan
// terminado (p. ej., si ha cambiado el importe del año o se ha liberado un mes). Sin meses automáticos,
// entre los vacíos posteriores al último mes fijado.
export function redistribuir(fila) {
  const abierto = (mes) => !terminado(fila, mes);
  let destino = MESES.filter((mes) => fila.meses[mes].automatico && !fila.meses[mes].emitida && abierto(mes));
  if (!destino.length) {
    const ultimoFijo = Math.max(0, ...MESES.filter((mes) => esFijo(fila.meses[mes])));
    destino = MESES.filter((mes) => mes > ultimoFijo && !esFijo(fila.meses[mes]) && abierto(mes));
  }
  if (!destino.length) return fila;
  const resto = MESES.filter((mes) => !destino.includes(mes));
  return aplicarReparto(fila, repartirEntre((Number(fila.asignado) || 0) - sumaDe(fila, resto), destino));
}

// «Liberar» un mes puesto a mano: vuelve a ser automático y entra en el reparto (solo meses sin terminar)
export const puedeLiberar = (fila, mes) => !terminado(fila, mes);
export function liberar(fila, mes) {
  const liberada = { ...fila, meses: { ...fila.meses, [mes]: { ...fila.meses[mes], automatico: true } } };
  return redistribuir(liberada);
}

// ¿Tiene sentido ofrecer «Redistribuir»? Si hay meses automáticos o vacíos que rellenar y el total no
// coincide con el importe del año
export function puedeRedistribuir(fila) {
  const t = totalesFila(fila);
  if (Math.abs(t.pendiente) < 0.005 || t.asignado <= 0) return false;
  return redistribuir(fila) !== fila;
}

// Meses con algo que guardar, en el formato de la API. Un mes vacío no se envía; un 0 escrito a mano sí
// (es un mes en el que no se quiere facturar).
export function mesesParaGuardar(fila) {
  return MESES.map((mes) => {
    const m = fila.meses[mes];
    return {
      mes,
      importe: aNumero(m.importe) ?? 0,
      emitida: m.emitida ? 1 : 0,
      automatico: m.automatico && !m.emitida ? 1 : 0,
      vacio: m.importe.trim() === "",
    };
  })
    .filter((m) => m.importe || m.emitida || (!m.automatico && !m.vacio))
    .map(({ vacio, ...m }) => m);
}

const firmaMeses = (fila) => JSON.stringify(mesesParaGuardar(fila));
const ivaDe = (fila) => aNumero(fila.iva);

export const mesesCambiados = (fila, original) => firmaMeses(fila) !== firmaMeses(original);
export const ivaCambiado = (fila, original) => ivaDe(fila) !== ivaDe(original);
export const filaCambiada = (fila, original) => mesesCambiados(fila, original) || ivaCambiado(fila, original);

// Lo que se envía de una fila cambiada: los meses solo si han cambiado; el IVA solo si ha cambiado
export function paraGuardar(fila, original) {
  return {
    proyecto: fila.proyecto,
    modificado: fila.modificado,
    ...(mesesCambiados(fila, original) && { meses: mesesParaGuardar(fila) }),
    ...(ivaCambiado(fila, original) && { iva_porcentaje: ivaDe(fila) }),
  };
}

// --- Facturación real frente a lo planificado ---
//
// Desviación de un mes (real − planificado): en un mes terminado, toda; en uno sin terminar solo cuenta lo
// facturado de más (que todavía no se haya facturado lo previsto no es un incumplimiento).
export function desviacionMes(fila, mes) {
  const plan = aNumero(fila.meses[mes].importe) ?? 0;
  const real = fila.reales?.[mes]?.importe ?? 0;
  const diferencia = redondear(real - plan);
  return terminado(fila, mes) ? diferencia : Math.max(0, diferencia);
}

// Avisos de un mes: [{nivel: "aviso", texto}]. Ninguno por un mes sin terminar en el que aún no se ha
// facturado lo previsto.
export function avisosMes(fila, mes) {
  const plan = aNumero(fila.meses[mes].importe) ?? 0;
  const real = fila.reales?.[mes]?.importe ?? 0;
  const diferencia = redondear(real - plan);
  const avisos = [];
  if (Math.abs(diferencia) < 0.005) return avisos;
  if (plan > 0 && real > plan) avisos.push({ nivel: "aviso", texto: "Facturado más de lo planificado." });
  else if (plan <= 0 && real !== 0) avisos.push({ nivel: "aviso", texto: "Facturación en un mes sin nada planificado." });
  else if (terminado(fila, mes) && real === 0) avisos.push({ nivel: "aviso", texto: "Mes terminado sin facturar lo planificado." });
  else if (terminado(fila, mes)) avisos.push({ nivel: "aviso", texto: "Facturado menos de lo planificado." });
  return avisos;
}

// Avisos de la fila entera: lo planificado o lo facturado superan el importe del año (nivel "error")
export function avisosFila(fila) {
  const t = totalesFila(fila);
  const avisos = [];
  if (t.pendiente < -0.005)
    avisos.push({ nivel: "error", texto: "La planificación supera el importe del año." });
  if (t.real > t.asignado + 0.005)
    avisos.push({ nivel: "error", texto: "La facturación real supera el importe del año." });
  return avisos;
}

// Meses con avisos de una fila
export const mesesConAvisos = (fila) => MESES.filter((mes) => avisosMes(fila, mes).length > 0);
export const tieneAvisos = (fila) => mesesConAvisos(fila).length > 0 || avisosFila(fila).length > 0;

// Totales de una fila: planificado en el año y diferencia con lo asignado (sin y con IVA), y la facturación
// real: lo facturado, lo que queda por facturar del importe del año y la desviación frente al plan
export function totalesFila(fila) {
  const facturado = redondear(MESES.reduce((suma, mes) => suma + (aNumero(fila.meses[mes].importe) ?? 0), 0));
  const asignado = Number(fila.asignado) || 0;
  const real = redondear(MESES.reduce((suma, mes) => suma + (fila.reales?.[mes]?.importe ?? 0), 0));
  return {
    real,
    porFacturar: redondear(asignado - real),
    desviacion: redondear(MESES.reduce((suma, mes) => suma + desviacionMes(fila, mes), 0)),
    facturado,
    facturadoIva: conIva(facturado, fila.iva),
    asignado,
    asignadoIva: conIva(asignado, fila.iva),
    // Positiva: queda por planificar. Negativa: se ha planificado de más.
    pendiente: redondear(asignado - facturado),
    pendienteIva: redondear(conIva(asignado, fila.iva) - conIva(facturado, fila.iva)),
  };
}

// Totales por mes y del año, de todas las filas (sin y con IVA)
export function totalesTabla(filas) {
  const porMes = {};
  for (const mes of MESES) {
    porMes[mes] = filas.reduce(
      (t, f) => {
        const importe = aNumero(f.meses[mes].importe) ?? 0;
        return {
          sin: redondear(t.sin + importe),
          con: redondear(t.con + conIva(importe, f.iva)),
          real: redondear(t.real + (f.reales?.[mes]?.importe ?? 0)),
        };
      },
      { sin: 0, con: 0, real: 0 }
    );
  }
  const anual = filas.map(totalesFila).reduce(
    (t, f) => ({
      facturado: redondear(t.facturado + f.facturado),
      facturadoIva: redondear(t.facturadoIva + f.facturadoIva),
      pendiente: redondear(t.pendiente + f.pendiente),
      pendienteIva: redondear(t.pendienteIva + f.pendienteIva),
      asignado: redondear(t.asignado + f.asignado),
      real: redondear(t.real + f.real),
      porFacturar: redondear(t.porFacturar + f.porFacturar),
      desviacion: redondear(t.desviacion + f.desviacion),
    }),
    { facturado: 0, facturadoIva: 0, pendiente: 0, pendienteIva: 0, asignado: 0, real: 0, porFacturar: 0, desviacion: 0 }
  );
  return { porMes, anual };
}

// Primer problema que impide guardar una fila (null si está bien)
export function problemaDe(fila) {
  const iva = aNumero(fila.iva);
  if (iva === null || iva < 0 || iva > 100) return `${fila.proyecto}: el IVA tiene que estar entre 0 y 100 %.`;
  if (fila.tipo === TIPO_SUBVENCION && iva !== 0) return `${fila.proyecto}: las subvenciones van sin IVA (0 %).`;
  for (const mes of MESES) {
    const { importe, emitida } = fila.meses[mes];
    const numero = aNumero(importe);
    if (importe.trim() !== "" && numero === null)
      return `${fila.proyecto}, ${NOMBRES_MES[mes - 1].toLowerCase()}: el importe no es un número.`;
    if (emitida && !numero)
      return `${fila.proyecto}, ${NOMBRES_MES[mes - 1].toLowerCase()}: solo se marca como emitida con importe.`;
  }
  return null;
}

// Texto sin tildes y en minúsculas, para buscar sin importar cómo se escriba
const normalizar = (texto) =>
  (texto || "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export function coincide(fila, busqueda) {
  const buscado = normalizar(busqueda.trim());
  return (
    !buscado ||
    [fila.proyecto, fila.nombre, fila.descripcion, fila.cliente, ...(fila.coordinadores ?? [])].some((c) =>
      normalizar(c).includes(buscado)
    )
  );
}
