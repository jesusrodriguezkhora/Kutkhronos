import { useState } from "react";
import { formatearFecha, formatearImporte, formatearNumero, formatearPorcentajeValor } from "../lib/formato";

const th = "pb-2 text-xs font-semibold uppercase tracking-wider text-salvia-950/60";

// Flecha del desplegable de costes directos
function Flecha({ abierta }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="currentColor"
      className={`h-4 w-4 transition-transform ${abierta ? "rotate-90" : ""}`}
      aria-hidden="true"
    >
      <path fillRule="evenodd" d="M7.21 14.77a.75.75 0 0 1 .02-1.06L11.17 10 7.23 6.29a.75.75 0 1 1 1.04-1.08l4.5 4.25a.75.75 0 0 1 0 1.08l-4.5 4.25a.75.75 0 0 1-1.06-.02Z" clipRule="evenodd" />
    </svg>
  );
}

// Modos de la tabla: horas de personal o importes. Las horas solo existen en el personal: los costes
// directos e indirectos se ven solo en Euros (sin inventar equivalencias entre horas y euros).
const MODOS = [
  ["horas", "Horas"],
  ["euros", "Euros"],
];

const vacio = <span className="text-salvia-950/30">—</span>;
const horasTexto = (h) => `${formatearNumero(h)} h`;

// Real − fee, con signo. En rojo si el real supera al fee.
// Sin fee estimate no hay con qué comparar: «—».
function Diferencia({ real, fee, formato, negrita = false, sinFee = false }) {
  const diferencia = Math.round((real - fee) * 100) / 100;
  if (sinFee || (!real && !fee)) return vacio;
  const signo = diferencia > 0 ? "+" : diferencia < 0 ? "−" : "";
  return (
    <span
      className={`${diferencia > 0 ? "text-red-700" : "text-salvia-950/70"} ${negrita ? "font-bold" : ""}`}
      title={diferencia > 0 ? "Por encima del fee" : diferencia < 0 ? "Por debajo del fee" : "Igual que el fee"}
    >
      {signo}
      {formato(Math.abs(diferencia))}
    </span>
  );
}

function Fila({ categoria, detalle, columnas }) {
  return (
    <tr>
      <td className="py-2 pr-3">
        <div className="font-medium text-salvia-950">{categoria}</div>
        {detalle && <div className="text-xs text-salvia-950/50">{detalle}</div>}
      </td>
      {columnas.map((c, i) => (
        <td key={i} className={`py-2 px-2 text-center tabular-nums ${c.className ?? ""}`}>
          {c.valor ?? vacio}
        </td>
      ))}
    </tr>
  );
}

// Fila de costes directos (solo en Euros) con su desplegable de registros
function FilaDirectos({ directos, mostrarProyecto, sinFee }) {
  const [abierta, setAbierta] = useState(false);
  const n = directos.gastos.length;
  return (
    <>
      <tr>
        <td className="py-2 pr-3">
          <button
            type="button"
            onClick={() => setAbierta((a) => !a)}
            aria-expanded={abierta}
            className="inline-flex items-center gap-1.5 font-medium text-salvia-950 hover:text-salvia-700"
          >
            <Flecha abierta={abierta} />
            Total costes directos
          </button>
          <div className="pl-5 text-xs text-salvia-950/50">
            {n === 0 ? "Sin costes registrados" : `${n} ${n === 1 ? "coste registrado" : "costes registrados"}`}
          </div>
        </td>
        <td className="py-2 px-2 text-center tabular-nums text-salvia-950/50">{formatearImporte(directos.coste_previsto)}</td>
        <td className="py-2 px-2 text-center tabular-nums">{formatearImporte(directos.coste)}</td>
        <td className="py-2 px-2 text-center tabular-nums">
          <Diferencia real={directos.coste} fee={directos.coste_previsto} formato={formatearImporte} sinFee={sinFee} />
        </td>
      </tr>

      {abierta && (
        <tr>
          <td colSpan={4} className="pb-3">
            {n === 0 ? (
              <p className="rounded-lg bg-salvia-900/[0.03] px-3 py-2 text-xs text-salvia-950/50">
                Todavía no se ha registrado ningún coste directo en este proyecto.
              </p>
            ) : (
              <table className="w-full rounded-lg bg-salvia-900/[0.03] text-xs">
                <thead>
                  <tr className="text-left text-salvia-950/50">
                    <th className="px-3 pb-1 pt-2 font-semibold">Fecha</th>
                    <th className="px-3 pb-1 pt-2 font-semibold">Tipo</th>
                    <th className="px-3 pb-1 pt-2 font-semibold">Concepto</th>
                    <th className="px-3 pb-1 pt-2 text-right font-semibold">Coste</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-salvia-900/5">
                  {directos.gastos.map((g) => (
                    <tr key={g.name}>
                      <td className="whitespace-nowrap px-3 py-1.5 tabular-nums">{formatearFecha(g.fecha)}</td>
                      <td className="whitespace-nowrap px-3 py-1.5">{g.tipo}</td>
                      <td className="px-3 py-1.5">
                        {g.concepto}
                        {/* En un acuerdo marco, de qué contrato basado es cada coste */}
                        {mostrarProyecto && <span className="ml-1.5 font-mono text-salvia-950/40">{g.proyecto}</span>}
                      </td>
                      <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">{formatearImporte(g.coste)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

// Tabla de costes de un proyecto frente a su fee estimate, en dos modos que se alternan sin recargar:
// - Horas: personal por posición: horas del fee, planificadas hasta hoy, cargadas y diferencia con el fee.
// - Euros: personal por posición (horas cargadas × coste/hora congelado al cargarlas: el de su posición y
//   el año de cada hora), costes directos (desplegables), indirectos y total, frente al fee.
// `gastos` es la parte "gastos" de prototipo.api.estados.obtener_estado (los nombres internos se conservan).
export default function TablaGastos({ gastos: g }) {
  const [modo, setModo] = useState("euros");
  // Las posiciones del fee siempre (la API las devuelve primero); las demás solo si tienen algo
  const filas = g.personal.filas.filter(
    (f, i) => i < 5 || f.horas || f.horas_previstas || f.horas_planificadas || f.coste || f.coste_previsto
  );
  const enHoras = modo === "horas";
  const sinFee = !g.total.previsto;
  const columnas = enHoras
    ? [
        ["Fee", "Horas previstas en el fee estimate"],
        ["Planificadas", "Horas planificadas hasta hoy"],
        ["Cargadas", "Horas reales cargadas en la carga de horas"],
        ["Diferencia", "Cargadas − fee: en rojo, por encima del fee"],
      ]
    : [
        ["Fee", "Coste previsto en el fee estimate"],
        ["Coste", "Coste real"],
        ["Diferencia", "Coste real − fee: en rojo, por encima del fee"],
      ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Ver en" className="inline-flex rounded-full border border-salvia-900/15 bg-white p-1">
          {MODOS.map(([clave, etiqueta]) => (
            <button
              key={clave}
              type="button"
              role="tab"
              aria-selected={modo === clave}
              onClick={() => setModo(clave)}
              className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                modo === clave ? "bg-salvia-900 text-salvia-200" : "text-salvia-950/70 hover:bg-salvia"
              }`}
            >
              {etiqueta}
            </button>
          ))}
        </div>
        {enHoras && (
          <p className="text-xs text-salvia-950/50">
            Solo personal: los costes directos e indirectos no tienen horas (están en Euros).
          </p>
        )}
      </div>

      {g.acuerdo_marco && (
        <p className="rounded-lg border-l-4 border-salvia-900 bg-salvia-100 px-3 py-2 text-sm text-salvia-950">
          {g.basados.length
            ? `Suma de ${g.basados.length} ${g.basados.length === 1 ? "contrato basado aceptado" : "contratos basados aceptados"}.`
            : "Este acuerdo marco todavía no tiene contratos basados aceptados."}
        </p>
      )}

      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-salvia-900/10 text-left">
            <th className={th}>Categoría</th>
            {columnas.map(([etiqueta, titulo]) => (
              <th key={etiqueta} className={`${th} w-28 px-2 text-center`} title={titulo}>
                {etiqueta}
              </th>
            ))}
          </tr>
        </thead>

        <tbody className="divide-y divide-salvia-900/5">
          {filas.map((f) => (
            <Fila
              key={f.posicion}
              categoria={f.posicion}
              columnas={
                enHoras
                  ? [
                      { valor: f.horas_previstas ? horasTexto(f.horas_previstas) : undefined, className: "text-salvia-950/50" },
                      { valor: f.horas_planificadas ? horasTexto(f.horas_planificadas) : undefined, className: "text-salvia-950/60" },
                      { valor: f.horas ? horasTexto(f.horas) : undefined },
                      { valor: <Diferencia real={f.horas} fee={f.horas_previstas} formato={horasTexto} sinFee={sinFee} /> },
                    ]
                  : [
                      { valor: formatearImporte(f.coste_previsto), className: "text-salvia-950/50" },
                      { valor: formatearImporte(f.coste) },
                      { valor: <Diferencia real={f.coste} fee={f.coste_previsto} formato={formatearImporte} sinFee={sinFee} /> },
                    ]
              }
            />
          ))}

          {!enHoras && (
            <>
              {/* Subtotal del personal y, separados, los demás costes */}
              <tr className="border-t-2 border-salvia-900/15">
                <td className="py-2 pr-3 font-semibold text-salvia-950">Total coste/hora</td>
                <td className="py-2 px-2 text-center font-semibold tabular-nums text-salvia-950/50">
                  {formatearImporte(g.personal.coste_previsto)}
                </td>
                <td className="py-2 px-2 text-center font-semibold tabular-nums">{formatearImporte(g.personal.coste)}</td>
                <td className="py-2 px-2 text-center tabular-nums">
                  <Diferencia
                    real={g.personal.coste}
                    fee={g.personal.coste_previsto}
                    formato={formatearImporte}
                    negrita
                    sinFee={sinFee}
                  />
                </td>
              </tr>
              <tr aria-hidden="true">
                <td colSpan={4} className="h-4" />
              </tr>
              <Fila
                categoria="Total costes indirectos"
                detalle={`${formatearPorcentajeValor(g.indirectos.porcentaje)} de los honorarios del fee`}
                columnas={[
                  { valor: formatearImporte(g.indirectos.coste), className: "text-salvia-950/50" },
                  { valor: formatearImporte(g.indirectos.coste) },
                  { valor: <Diferencia real={g.indirectos.coste} fee={g.indirectos.coste} formato={formatearImporte} sinFee={sinFee} /> },
                ]}
              />
              <FilaDirectos directos={g.directos} mostrarProyecto={g.acuerdo_marco} sinFee={sinFee} />
            </>
          )}
        </tbody>

        <tfoot>
          {enHoras ? (
            <tr className="border-t-2 border-salvia-900/15">
              <td className="pt-3 font-bold text-salvia-950">Total horas</td>
              <td className="pt-3 px-2 text-center font-bold tabular-nums text-salvia-950/50">
                {g.personal.horas_previstas ? horasTexto(g.personal.horas_previstas) : "—"}
              </td>
              <td className="pt-3 px-2 text-center font-bold tabular-nums text-salvia-950/60">
                {g.personal.horas_planificadas ? horasTexto(g.personal.horas_planificadas) : "—"}
              </td>
              <td className="pt-3 px-2 text-center font-bold tabular-nums text-salvia-950">
                {g.personal.horas ? horasTexto(g.personal.horas) : "—"}
              </td>
              <td className="pt-3 px-2 text-center tabular-nums">
                <Diferencia real={g.personal.horas} fee={g.personal.horas_previstas} formato={horasTexto} negrita sinFee={sinFee} />
              </td>
            </tr>
          ) : (
            <tr className="border-t-2 border-salvia-900/15">
              <td className="pt-3 font-bold text-salvia-950">Coste total</td>
              <td className="pt-3 px-2 text-center font-bold tabular-nums text-salvia-950/50">
                {g.total.previsto ? formatearImporte(g.total.previsto) : "—"}
              </td>
              <td className="pt-3 px-2 text-center font-bold tabular-nums text-salvia-950">
                {formatearImporte(g.total.real)}
              </td>
              <td className="pt-3 px-2 text-center tabular-nums">
                {g.total.previsto ? (
                  <Diferencia real={g.total.real} fee={g.total.previsto} formato={formatearImporte} negrita />
                ) : (
                  "—"
                )}
              </td>
            </tr>
          )}
        </tfoot>
      </table>

      {g.acuerdo_marco && g.sin_fee.length > 0 && (
        <p className="text-xs text-salvia-950/60">Sin fee estimate (su fee no cuenta): {g.sin_fee.join(", ")}.</p>
      )}
    </div>
  );
}
