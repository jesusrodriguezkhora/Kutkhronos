import { useEffect, useState } from "react";
import { useFrappeGetCall, useFrappePostCall } from "frappe-react-sdk";
import Modal from "../componentes/Modal";
import { mensajeDeError } from "../lib/errores";
import { formatearEntero, formatearFecha, formatearImporte, formatearPorcentajeValor } from "../lib/formato";

// Facturas de un proyecto en Proyectos > Estado (prototipo.api.estados: facturas_de, facturas_sin_proyecto,
// enlazar_facturas, desenlazar_factura): cuánto se ha facturado y cobrado frente al importe, lo
// rechazado (anuladas) y los abonos, y la lista. Quien edita facturas enlaza las que no tienen proyecto
// (p. ej., las importadas del Excel) y quita las que no son de este.

const SITUACIONES = {
  cobrada: { etiqueta: "Cobrada", plural: "Cobradas", estilo: "bg-salvia-700 text-white" },
  pendiente: { etiqueta: "Pendiente de cobro", plural: "Pendientes de cobro", estilo: "bg-amber-100 text-amber-900 ring-1 ring-inset ring-amber-300" },
  rechazada: { etiqueta: "Anulada / rechazada", plural: "Anuladas / rechazadas", estilo: "bg-red-50 text-red-700 ring-1 ring-inset ring-red-200" },
  abono: { etiqueta: "Abono", plural: "Abonos", estilo: "bg-violet-50 text-violet-800 ring-1 ring-inset ring-violet-200" },
};
const ORDEN = ["cobrada", "pendiente", "rechazada", "abono"];

function Situacion({ factura }) {
  const s = SITUACIONES[factura.situacion];
  return (
    <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${s.estilo}`}>
      {factura.rechazada_face ? "Rechazada en FACe" : s.etiqueta}
    </span>
  );
}

// Barra de lo facturado frente al importe: cobrado (oscuro) y pendiente de cobro (claro)
function BarraFacturado({ resumen }) {
  const { importe, cobrado, pendiente } = resumen;
  const tope = Math.max(importe || 0, cobrado + pendiente, 1);
  const ancho = (v) => `${Math.max(0, (v / tope) * 100)}%`;
  return (
    <div>
      <div className="flex h-3 overflow-hidden rounded-full bg-salvia-900/10" aria-hidden="true">
        <div className="bg-salvia-700" style={{ width: ancho(cobrado) }} />
        <div className="bg-amber-300" style={{ width: ancho(pendiente) }} />
      </div>
      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-salvia-950/70">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-salvia-700" /> Cobrado {formatearImporte(cobrado)}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-amber-300" /> Pendiente de cobro {formatearImporte(pendiente)}
        </span>
        {importe > 0 && (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-salvia-900/10" /> Por facturar{" "}
            {formatearImporte(Math.max(resumen.por_facturar, 0))}
            {resumen.por_facturar < 0 && ` (facturado ${formatearImporte(-resumen.por_facturar)} por encima del importe)`}
          </span>
        )}
      </div>
    </div>
  );
}

function EnlazarFacturas({ proyecto, cliente, onCerrar, onHecho }) {
  const [texto, setTexto] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [elegidas, setElegidas] = useState([]);
  const [error, setError] = useState(null);
  // La búsqueda se lanza al dejar de escribir
  useEffect(() => {
    const t = setTimeout(() => setBusqueda(texto.trim()), 300);
    return () => clearTimeout(t);
  }, [texto]);
  const lista = useFrappeGetCall("prototipo.api.estados.facturas_sin_proyecto", { proyecto, texto: busqueda });
  const enlazar = useFrappePostCall("prototipo.api.estados.enlazar_facturas");
  const facturas = lista.data?.message?.facturas ?? [];
  const alternar = (n) => setElegidas((e) => (e.includes(n) ? e.filter((x) => x !== n) : [...e, n]));

  const enviar = async () => {
    setError(null);
    try {
      await enlazar.call({ proyecto, facturas: JSON.stringify(elegidas) });
      onHecho();
      onCerrar();
    } catch (err) {
      setError(mensajeDeError(err));
    }
  };

  return (
    <Modal titulo="Enlazar facturas" subtitulo={`Facturas sin proyecto que pasan a ${proyecto}`} onCerrar={onCerrar} ancho="max-w-3xl">
      <div className="border-b border-salvia-900/10 px-5 py-3">
        <input
          type="search"
          autoFocus
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Busca por número, cliente o concepto (p. ej., el número de expediente)"
          className="w-full rounded-lg border border-salvia-900/20 px-3 py-2 text-sm focus:border-salvia-900 focus:outline-none focus:ring-1 focus:ring-salvia-900"
        />
        <p className="mt-1.5 text-xs text-salvia-950/50">
          {busqueda
            ? "Resultados de la búsqueda entre todas las facturas sin proyecto."
            : `Sugeridas: facturas sin proyecto de un cliente que se parece a «${cliente || "—"}». Si no está la que buscas, búscala.`}
        </p>
      </div>
      <div className="min-h-[14rem] overflow-y-auto p-5 text-sm">
        {lista.isLoading && <p className="text-salvia-950/50">Buscando…</p>}
        {lista.error && <p className="text-red-700">{mensajeDeError(lista.error)}</p>}
        {!lista.isLoading && !lista.error && facturas.length === 0 && (
          <p className="text-salvia-950/50">{busqueda ? "Ninguna factura sin proyecto coincide." : "No hay sugerencias: busca la factura."}</p>
        )}
        {facturas.length > 0 && (
          <ul className="divide-y divide-salvia-900/10 rounded-xl border border-salvia-900/10">
            {facturas.map((f) => {
              const marcada = elegidas.includes(f.name);
              return (
                <li key={f.name}>
                  <button
                    type="button"
                    aria-pressed={marcada}
                    onClick={() => alternar(f.name)}
                    className={`flex w-full items-start gap-3 px-3 py-2 text-left ${marcada ? "bg-salvia-100" : "hover:bg-salvia-50"}`}
                  >
                    <span
                      aria-hidden="true"
                      className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded border text-[10px] font-bold ${
                        marcada ? "border-salvia-900 bg-salvia-900 text-white" : "border-salvia-900/30 bg-white"
                      }`}
                    >
                      {marcada ? "✓" : ""}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-baseline gap-x-2">
                        <span className="font-semibold">{f.numero}</span>
                        <span className="text-salvia-950/60">{formatearFecha(f.fecha_emision)}</span>
                        <span className="font-medium">{f.cliente}</span>
                      </span>
                      <span className="block truncate text-xs text-salvia-950/50" title={f.concepto}>
                        {f.concepto}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block tabular-nums">{formatearImporte(f.base)}</span>
                      <Situacion factura={f} />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {lista.data?.message?.mas && (
          <p className="mt-2 text-xs text-salvia-950/50">Hay más: afina la búsqueda para verlas.</p>
        )}
        {error && <p className="mt-3 whitespace-pre-line rounded-lg border-l-4 border-red-300 bg-red-50 px-3 py-2 text-red-700">{error}</p>}
      </div>
      <div className="flex justify-end gap-3 border-t border-salvia-900/10 px-5 py-3">
        <button
          type="button"
          onClick={onCerrar}
          className="rounded-lg px-4 py-2 text-sm font-medium text-salvia-950/60 hover:bg-salvia-900/5 hover:text-salvia-950"
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={enviar}
          disabled={!elegidas.length || enlazar.loading}
          className="rounded-lg bg-salvia-900 px-5 py-2 text-sm font-semibold text-salvia-200 hover:bg-salvia hover:text-salvia-950 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {enlazar.loading ? "Enlazando…" : `Enlazar ${elegidas.length || ""}`.trim()}
        </button>
      </div>
    </Modal>
  );
}

export default function FacturasProyecto({ proyecto, cliente, facturas, enlaza, onCambiado }) {
  const { lista, resumen } = facturas;
  const [filtro, setFiltro] = useState(null);
  const [enlazando, setEnlazando] = useState(false);
  const [error, setError] = useState(null);
  const desenlazar = useFrappePostCall("prototipo.api.estados.desenlazar_factura");
  const visibles = filtro ? lista.filter((f) => f.situacion === filtro) : lista;
  const variosProyectos = new Set(lista.map((f) => f.proyecto)).size > 1;

  const quitar = async (f) => {
    if (!window.confirm(`¿Quitar la factura ${f.numero} de este proyecto? Volverá a quedar sin proyecto.`)) return;
    setError(null);
    try {
      await desenlazar.call({ factura: f.name });
      onCambiado();
    } catch (err) {
      setError(mensajeDeError(err));
    }
  };

  return (
    <section className="rounded-xl border border-salvia-900/10 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold">Facturas</h2>
          <p className="mt-0.5 text-xs text-salvia-950/50">
            Importes sin IVA. Facturado = enviadas + cobradas
            {resumen.importe > 0 && ` · ${formatearPorcentajeValor(resumen.facturado_pct)} del importe del proyecto`}
          </p>
        </div>
        {enlaza && (
          <button
            type="button"
            onClick={() => setEnlazando(true)}
            className="rounded-lg border border-salvia-900/30 bg-white px-3 py-1.5 text-sm font-semibold hover:border-salvia-900 hover:bg-salvia"
          >
            Enlazar facturas
          </button>
        )}
      </div>

      <div className="mt-4">
        <BarraFacturado resumen={resumen} />
      </div>

      {resumen.rechazadas_face > 0 && (
        <p className="mt-3 rounded-lg border-l-4 border-amber-400 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {resumen.rechazadas_face === 1 ? "Hay 1 factura enviada" : `Hay ${resumen.rechazadas_face} facturas enviadas`} que
          según su comentario se ha rechazado en FACe: si no vale, márcala como anulada en Facturación &gt; Facturas.
        </p>
      )}

      {lista.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Filtrar facturas">
          <button
            type="button"
            aria-pressed={!filtro}
            onClick={() => setFiltro(null)}
            className={`rounded-full px-3 py-1 text-xs font-semibold ${!filtro ? "bg-salvia-900 text-salvia-200" : "bg-salvia-900/5 hover:bg-salvia-900/10"}`}
          >
            Todas ({formatearEntero(lista.length)})
          </button>
          {ORDEN.filter((s) => resumen.cuantas[s]).map((s) => {
            const importe = { cobrada: resumen.cobrado, pendiente: resumen.pendiente, rechazada: resumen.rechazado, abono: resumen.abonos }[s];
            return (
              <button
                key={s}
                type="button"
                aria-pressed={filtro === s}
                onClick={() => setFiltro(filtro === s ? null : s)}
                className={`rounded-full px-3 py-1 text-xs font-semibold ${filtro === s ? "bg-salvia-900 text-salvia-200" : "bg-salvia-900/5 hover:bg-salvia-900/10"}`}
              >
                {SITUACIONES[s].plural} ({resumen.cuantas[s]}) · {formatearImporte(importe)}
              </button>
            );
          })}
        </div>
      )}

      {error && <p className="mt-3 text-sm text-red-700">{error}</p>}

      {lista.length === 0 ? (
        <p className="mt-4 rounded-lg bg-salvia-900/[0.03] px-3 py-3 text-sm text-salvia-950/60">
          Este proyecto todavía no tiene facturas.
          {enlaza && " Si ya están en Facturación (p. ej., importadas del Excel), pulsa «Enlazar facturas»."}
        </p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wider text-salvia-950/50">
              <tr className="border-b border-salvia-900/10">
                <th className="py-2 pr-3">Número</th>
                <th className="py-2 pr-3">Fecha</th>
                {variosProyectos && <th className="py-2 pr-3">Proyecto</th>}
                <th className="py-2 pr-3">Concepto</th>
                <th className="py-2 pr-3 text-right">Base</th>
                <th className="py-2 pr-3 text-right">Total</th>
                <th className="py-2 pr-3">Situación</th>
                <th className="py-2 pr-3">Cobro</th>
                {enlaza && <th className="py-2" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-salvia-900/10">
              {visibles.map((f) => (
                <tr key={f.name} className="align-top">
                  <td className="whitespace-nowrap py-2 pr-3 font-medium">{f.numero}</td>
                  <td className="whitespace-nowrap py-2 pr-3 text-salvia-950/70">{formatearFecha(f.fecha_emision)}</td>
                  {variosProyectos && <td className="whitespace-nowrap py-2 pr-3 font-mono text-xs">{f.proyecto}</td>}
                  <td className="max-w-md py-2 pr-3">
                    <p className="truncate" title={f.concepto}>
                      {f.concepto}
                    </p>
                    {f.comentario && <p className="truncate text-xs text-salvia-950/50" title={f.comentario}>{f.comentario}</p>}
                  </td>
                  <td className="whitespace-nowrap py-2 pr-3 text-right tabular-nums">{formatearImporte(f.base)}</td>
                  <td className="whitespace-nowrap py-2 pr-3 text-right tabular-nums text-salvia-950/70">{formatearImporte(f.total)}</td>
                  <td className="py-2 pr-3">
                    <Situacion factura={f} />
                  </td>
                  <td className="whitespace-nowrap py-2 pr-3 text-salvia-950/70">{f.fecha_pago ? formatearFecha(f.fecha_pago) : "—"}</td>
                  {enlaza && (
                    <td className="py-2 text-right">
                      <button
                        type="button"
                        onClick={() => quitar(f)}
                        disabled={desenlazar.loading}
                        title="Quitar la factura de este proyecto"
                        className="rounded px-2 py-0.5 text-xs text-salvia-950/50 hover:bg-red-50 hover:text-red-700"
                      >
                        Quitar
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {enlazando && (
        <EnlazarFacturas proyecto={proyecto} cliente={cliente} onCerrar={() => setEnlazando(false)} onHecho={onCambiado} />
      )}
    </section>
  );
}
