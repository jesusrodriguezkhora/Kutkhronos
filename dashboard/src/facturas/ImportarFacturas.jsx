import { useRef, useState } from "react";
import { useFrappePostCall } from "frappe-react-sdk";
import { Link } from "react-router-dom";
import { IconoCarga } from "../componentes/Iconos";
import { mensajeDeError } from "../lib/errores";
import { formatearEntero, formatearFecha, formatearImporte } from "../lib/formato";

// Facturación > Importar facturas (temporal, CEO y Administración): sube el Excel de facturación (una
// hoja por año, con el formato de FACTURACION 2025-2026) y guarda sus facturas.
// 1. Al elegir el archivo se previsualiza (prototipo.api.importar_facturas.previsualizar): facturas por
//    año y estado, cuántas son nuevas y cuántas ya existen, errores y avisos. No se guarda nada.
// 2. "Importar" guarda las correctas (crea las nuevas y actualiza las que ya existen, sin tocar su
//    proyecto). Las facturas llegan sin proyecto: se enlazan desde Proyectos > Estado.

const ORDEN_ESTADOS = ["Enviada", "Cobrada", "Anulada", "Abono"];

// Contenido del archivo en base64 (sin el prefijo data:...)
function leerBase64(archivo) {
  return new Promise((resolver, rechazar) => {
    const lector = new FileReader();
    lector.onload = () => resolver(String(lector.result).split(",", 2)[1] ?? "");
    lector.onerror = () => rechazar(new Error("No se ha podido leer el archivo."));
    lector.readAsDataURL(archivo);
  });
}

function Incidencias({ titulo, filas, campo, color }) {
  const [abierta, setAbierta] = useState(false);
  if (!filas.length) return null;
  const visibles = abierta ? filas : filas.slice(0, 8);
  return (
    <div className={`rounded-xl border p-4 ${color}`}>
      <h3 className="text-sm font-bold">
        {titulo} ({formatearEntero(filas.length)})
      </h3>
      <ul className="mt-2 space-y-1 text-sm">
        {visibles.map((f, i) => (
          <li key={i}>
            <span className="font-medium">
              Hoja {f.hoja}, fila {f.fila}
              {f.numero ? ` · ${f.numero}` : ""}:
            </span>{" "}
            {f[campo]}
          </li>
        ))}
      </ul>
      {filas.length > visibles.length && (
        <button type="button" onClick={() => setAbierta(true)} className="mt-2 text-sm font-medium underline">
          Ver las {formatearEntero(filas.length)}
        </button>
      )}
    </div>
  );
}

function Previsualizacion({ datos }) {
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-salvia-900/10 bg-white px-4 py-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-salvia-950/60">Facturas correctas</p>
          <p className="text-2xl font-bold tabular-nums">{formatearEntero(datos.facturas)}</p>
        </div>
        <div className="rounded-xl border border-salvia-900/10 bg-white px-4 py-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-salvia-950/60">Nuevas</p>
          <p className="text-2xl font-bold tabular-nums">{formatearEntero(datos.nuevas)}</p>
        </div>
        <div className="rounded-xl border border-salvia-900/10 bg-white px-4 py-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-salvia-950/60">Ya existen (se actualizan)</p>
          <p className="text-2xl font-bold tabular-nums">{formatearEntero(datos.existentes)}</p>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-salvia-900/10 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-salvia-900/[0.03] text-left text-xs uppercase tracking-wider text-salvia-950/60">
            <tr>
              <th className="px-3 py-2">Año</th>
              <th className="px-3 py-2 text-right">Facturas</th>
              <th className="px-3 py-2 text-right">Base</th>
              {ORDEN_ESTADOS.map((e) => (
                <th key={e} className="px-3 py-2 text-right">
                  {e}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-salvia-900/10">
            {datos.por_anio.map((a) => (
              <tr key={a.anio}>
                <td className="px-3 py-2 font-semibold">{a.anio}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatearEntero(a.facturas)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatearImporte(a.base)}</td>
                {ORDEN_ESTADOS.map((e) => (
                  <td key={e} className="px-3 py-2 text-right tabular-nums text-salvia-950/70">
                    {a.por_estado[e] ?? "—"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-salvia-950/60">
        Hojas leídas:{" "}
        {datos.hojas
          .map((h) => (h.sin_cabecera ? `${h.hoja} (sin cabecera reconocible, no se lee)` : `${h.hoja} (${h.facturas})`))
          .join(" · ")}
      </p>

      {datos.ejemplos.length > 0 && (
        <details className="rounded-xl border border-salvia-900/10 bg-white p-4 text-sm">
          <summary className="cursor-pointer font-semibold">Comprueba cómo se leen las primeras facturas</summary>
          <ul className="mt-3 space-y-2">
            {datos.ejemplos.map((f) => (
              <li key={f.numero} className="rounded-lg bg-salvia-900/[0.03] px-3 py-2">
                <span className="font-semibold">{f.numero}</span> · {formatearFecha(f.fecha_emision)} · {f.cliente} ·
                base {formatearImporte(f.base)} + IVA {formatearImporte(f.iva)} = {formatearImporte(f.total)} ·{" "}
                {f.estado}
                {f.estado_excel && f.estado_excel !== f.estado ? ` (en el Excel: «${f.estado_excel}»)` : ""}
                {f.fecha_pago ? ` · pagada el ${formatearFecha(f.fecha_pago)}` : ""}
                {f.comentario ? ` · ${f.comentario}` : ""}
                <p className="mt-0.5 truncate text-xs text-salvia-950/50" title={f.concepto}>
                  {f.concepto}
                </p>
              </li>
            ))}
          </ul>
        </details>
      )}

      <Incidencias
        titulo="Filas con errores: no se importan"
        filas={datos.errores}
        campo="error"
        color="border-red-200 bg-red-50 text-red-800"
      />
      <Incidencias
        titulo="Avisos: se importan igual"
        filas={datos.avisos}
        campo="aviso"
        color="border-amber-200 bg-amber-50 text-amber-900"
      />
    </div>
  );
}

export default function ImportarFacturas() {
  const entrada = useRef(null);
  const previsualizar = useFrappePostCall("prototipo.api.importar_facturas.previsualizar");
  const importar = useFrappePostCall("prototipo.api.importar_facturas.importar");
  // {nombre, base64}
  const [archivo, setArchivo] = useState(null);
  const [datos, setDatos] = useState(null);
  const [hecho, setHecho] = useState(null);
  const [error, setError] = useState(null);
  const ocupado = previsualizar.loading || importar.loading;

  const elegir = async (lista) => {
    const elegido = lista?.[0];
    if (!elegido || ocupado) return;
    setError(null);
    setDatos(null);
    setHecho(null);
    try {
      const base64 = await leerBase64(elegido);
      setArchivo({ nombre: elegido.name, base64 });
      setDatos((await previsualizar.call({ archivo: base64 })).message);
    } catch (err) {
      setArchivo(null);
      setError(mensajeDeError(err));
    }
  };

  const guardar = async () => {
    setError(null);
    try {
      setHecho((await importar.call({ archivo: archivo.base64 })).message);
      setDatos(null);
    } catch (err) {
      setError(mensajeDeError(err));
    }
  };

  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Importar facturas</h1>
        <p className="mt-1 max-w-3xl text-sm text-salvia-950/60">
          Sube el Excel de facturación (una hoja por año, con las columnas Número de factura, Fecha de factura,
          Cliente, Concepto, Base Imponible, IVA - IGIC, Total, Estado, Fecha emisión, Fecha de pago, Estado en FACE o
          comentario e Informe). Primero verás qué se va a importar; no se guarda nada hasta que pulses «Importar».
          Si una factura ya existe (mismo número), se actualiza con los datos del Excel.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <input
          ref={entrada}
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="hidden"
          onChange={(e) => {
            elegir(e.target.files);
            e.target.value = "";
          }}
        />
        <button
          type="button"
          disabled={ocupado}
          onClick={() => entrada.current?.click()}
          className="inline-flex items-center gap-2 rounded-lg border border-salvia-900/30 bg-white px-4 py-2 text-sm font-semibold hover:border-salvia-900 hover:bg-salvia disabled:opacity-50"
        >
          <IconoCarga className="h-4 w-4" />
          {archivo ? "Elegir otro Excel" : "Elegir el Excel"}
        </button>
        {archivo && <span className="text-sm text-salvia-950/70">{archivo.nombre}</span>}
        {previsualizar.loading && <span className="text-sm text-salvia-950/50">Leyendo el Excel…</span>}
        {datos && datos.facturas > 0 && (
          <button
            type="button"
            onClick={guardar}
            disabled={ocupado}
            className="ml-auto rounded-lg bg-salvia-900 px-5 py-2 text-sm font-semibold text-salvia-200 hover:bg-salvia hover:text-salvia-950 disabled:opacity-50"
          >
            {importar.loading ? "Importando…" : `Importar ${formatearEntero(datos.facturas)} facturas`}
          </button>
        )}
      </div>

      {error && (
        <p role="alert" className="whitespace-pre-line rounded-lg border-l-4 border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}

      {hecho && (
        <div role="status" className="rounded-lg border-l-4 border-salvia-600 bg-salvia-50 px-4 py-3 text-sm">
          <p className="font-semibold">
            Importadas: {formatearEntero(hecho.creadas)} nuevas y {formatearEntero(hecho.actualizadas)} actualizadas.
            {hecho.errores ? ` ${formatearEntero(hecho.errores)} filas con errores no se han importado.` : ""}
          </p>
          <p className="mt-1 text-salvia-950/70">
            Las facturas importadas no tienen proyecto: enlázalas desde{" "}
            <Link to="/proyectos/estado" className="font-medium underline">
              Proyectos &gt; Estado
            </Link>
            . Ya las puedes ver en{" "}
            <Link to="/facturacion/facturas" className="font-medium underline">
              Facturación &gt; Facturas
            </Link>
            .
          </p>
        </div>
      )}

      {datos && <Previsualizacion datos={datos} />}
    </section>
  );
}
