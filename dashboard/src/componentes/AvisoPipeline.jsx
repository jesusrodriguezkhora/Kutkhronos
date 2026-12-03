import { formatearImporte } from "../lib/formato";

const redondear = (valor) => Math.round(valor * 100) / 100;

function Cifra({ etiqueta, valor, destacada }) {
  return (
    <div>
      <div className="text-xs opacity-70">{etiqueta}</div>
      <div className={`tabular-nums ${destacada ? "text-base font-bold" : "font-semibold"}`}>{formatearImporte(valor)}</div>
    </div>
  );
}

// Compara la suma de la facturación de un año con el importe previsto de ingresos de ese año en el
// pipeline (lo aceptado, como en el panel de CEO y Administración). Si no coinciden, aviso en ámbar
// con la diferencia. Importes sin IVA.
// - que: qué se ha sumado («Facturado en el histórico», «Facturas enviadas y cobradas»…)
// - sinGuardar: la suma incluye cambios de la tabla que aún no se han guardado
export default function AvisoPipeline({ anio, previsto, facturado, que, sinGuardar }) {
  if (previsto === undefined || previsto === null) return null;
  const diferencia = redondear(facturado - previsto);
  const cuadra = diferencia === 0;
  const nota = sinGuardar ? " Incluye los cambios sin guardar." : "";

  if (cuadra) {
    return (
      <p role="status" className="rounded-lg border-l-4 border-salvia-600 bg-salvia-50 px-4 py-3 text-sm text-salvia-950">
        <span className="font-semibold">La facturación de {anio} cuadra con el pipeline:</span>{" "}
        {formatearImporte(facturado)} facturados y {formatearImporte(previsto)} previstos.{nota}
      </p>
    );
  }

  return (
    <div role="alert" className="rounded-lg border-l-4 border-amber-400 bg-amber-50 px-4 py-3 text-sm text-amber-900">
      <p className="font-semibold">
        La facturación de {anio} no coincide con los ingresos previstos en el pipeline
      </p>
      <div className="mt-2 flex flex-wrap gap-x-8 gap-y-2">
        <Cifra etiqueta={`Previsto en el pipeline (aceptados, ${anio})`} valor={previsto} />
        <Cifra etiqueta={que} valor={facturado} />
        <Cifra
          etiqueta={diferencia < 0 ? "Falta por facturar" : "Facturado de más"}
          valor={Math.abs(diferencia)}
          destacada
        />
      </div>
      <p className="mt-2 text-xs text-amber-900/70">Importes sin IVA.{nota}</p>
    </div>
  );
}
