// Cálculos del Histórico de facturación. Los importes se escriben sin IVA; el IVA es el del proyecto.
// El servidor vuelve a comprobar las reglas al guardar (prototipo/doctype/facturacion_anual).
import { aNumero, aTexto } from "../facturas/calculo";

export const MESES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
export const NOMBRES_MES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

const redondear = (valor) => Math.round(valor * 100) / 100;

// Importe con IVA a partir del importe sin IVA y el porcentaje
export const conIva = (importe, iva) => redondear(importe * (1 + (aNumero(iva) ?? 0) / 100));

// Fila de la tabla a partir de lo que devuelve la API. Los importes, como texto editable ("1500,5").
export function filaDeApi(f) {
  const meses = {};
  for (const mes of MESES) {
    const m = f.meses[mes] ?? f.meses[String(mes)];
    meses[mes] = { importe: m ? aTexto(m.importe) : "", emitida: !!m?.emitida };
  }
  return { ...f, iva: aTexto(f.iva_porcentaje), meses };
}

// Meses con algo que guardar, en el formato de la API
export function mesesParaGuardar(fila) {
  return MESES.map((mes) => ({
    mes,
    importe: aNumero(fila.meses[mes].importe) ?? 0,
    emitida: fila.meses[mes].emitida ? 1 : 0,
  })).filter((m) => m.importe || m.emitida);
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

// Totales de una fila: facturado en el año y diferencia con lo asignado (sin y con IVA)
export function totalesFila(fila) {
  const facturado = redondear(MESES.reduce((suma, mes) => suma + (aNumero(fila.meses[mes].importe) ?? 0), 0));
  const asignado = Number(fila.asignado) || 0;
  return {
    facturado,
    facturadoIva: conIva(facturado, fila.iva),
    asignado,
    asignadoIva: conIva(asignado, fila.iva),
    // Positiva: queda por facturar. Negativa: se ha facturado de más.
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
        return { sin: redondear(t.sin + importe), con: redondear(t.con + conIva(importe, f.iva)) };
      },
      { sin: 0, con: 0 }
    );
  }
  const anual = filas.map(totalesFila).reduce(
    (t, f) => ({
      facturado: redondear(t.facturado + f.facturado),
      facturadoIva: redondear(t.facturadoIva + f.facturadoIva),
      pendiente: redondear(t.pendiente + f.pendiente),
      pendienteIva: redondear(t.pendienteIva + f.pendienteIva),
    }),
    { facturado: 0, facturadoIva: 0, pendiente: 0, pendienteIva: 0 }
  );
  return { porMes, anual };
}

// Primer problema que impide guardar una fila (null si está bien)
export function problemaDe(fila) {
  const iva = aNumero(fila.iva);
  if (iva === null || iva < 0 || iva > 100) return `${fila.proyecto}: el IVA tiene que estar entre 0 y 100 %.`;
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
  return !buscado || [fila.proyecto, fila.descripcion, fila.cliente].some((c) => normalizar(c).includes(buscado));
}