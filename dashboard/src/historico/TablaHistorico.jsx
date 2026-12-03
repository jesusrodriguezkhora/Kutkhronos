import { useEffect, useMemo, useState } from "react";
import { useFrappePostCall } from "frappe-react-sdk";
import { mensajeDeError } from "../lib/errores";
import AvisoPipeline from "../componentes/AvisoPipeline";
import { aNumero, formatearEuros } from "../facturas/calculo";
import { formatearPorcentajeValor } from "../lib/formato";
import {
  MESES,
  NOMBRES_MES,
  coincide,
  conIva,
  filaCambiada,
  filaDeApi,
  paraGuardar,
  problemaDe,
  totalesFila,
  totalesTabla,
} from "./calculo";

// Mismo estilo que la tabla de Planificación: cabecera salvia-900 fija arriba y columna del proyecto
// fija a la izquierda al hacer scroll
const CELDA = "px-3 py-2 align-top";
const CABECERA = "bg-salvia-900 text-xs font-semibold uppercase tracking-wider text-salvia-200";
const FIJA_ARRIBA = "sticky top-0 z-20";
const FIJA_IZQUIERDA = "sticky left-0 z-10";
const ESQUINA = "sticky left-0 top-0 z-30";
const FONDO_FILA = "bg-white transition-colors group-hover:bg-salvia-50";
const PEQUENO = "text-xs tabular-nums text-salvia-950/50";

// IVA del proyecto: un botón "21 %" que se convierte en campo al pulsarlo
function BotonIva({ iva, editable, onCambiar }) {
  const [abierto, setAbierto] = useState(false);
  if (!editable) return <span className={PEQUENO}>IVA {formatearPorcentajeValor(aNumero(iva) ?? 0)}</span>;
  if (abierto) {
    return (
      <span className="inline-flex items-center gap-1">
        <input
          autoFocus
          inputMode="decimal"
          aria-label="IVA del proyecto (%)"
          value={iva}
          onChange={(e) => onCambiar(e.target.value)}
          onBlur={() => setAbierto(false)}
          onKeyDown={(e) => (e.key === "Enter" || e.key === "Escape") && setAbierto(false)}
          className="w-14 rounded-md border border-salvia-900/30 px-1.5 py-0.5 text-right text-xs tabular-nums outline-none focus:ring-2 focus:ring-salvia"
        />
        <span className="text-xs text-salvia-950/50">%</span>
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={() => setAbierto(true)}
      title="Cambiar el IVA del proyecto (vale para todos sus años)"
      className="shrink-0 whitespace-nowrap rounded-md border border-salvia-900/20 px-1.5 py-0.5 text-xs font-medium tabular-nums text-salvia-950/70 hover:border-salvia-900 hover:bg-salvia hover:text-salvia-950"
    >
      IVA {formatearPorcentajeValor(aNumero(iva) ?? 0)}
    </button>
  );
}

// Bloque de ancho fijo y centrado en cada columna de mes, para que cabecera, celdas y totales queden
// alineados: el importe a la derecha y, debajo, su importe con IVA
const BLOQUE_MES = "mx-auto w-36";

// Importe con IVA, con su etiqueta, debajo del importe sin IVA
function LineaConIva({ importe }) {
  return (
    <div className="mt-1 flex justify-between gap-2 text-xs text-salvia-950/50">
      <span>con IVA</span>
      <span className="tabular-nums">{importe === null ? "—" : formatearEuros(importe)}</span>
    </div>
  );
}

// Celda de un mes: importe sin IVA (editable), su importe con IVA y la casilla "Factura emitida"
function CeldaMes({ fila, mes, editable, onCambiar }) {
  const { importe, emitida } = fila.meses[mes];
  const numero = aNumero(importe);
  const nombre = NOMBRES_MES[mes - 1].toLowerCase();
  const fondo = emitida ? "bg-salvia-100" : "";

  if (!editable) {
    return (
      <td className={`${CELDA} ${fondo}`}>
        {numero ? (
          <div className={BLOQUE_MES}>
            <div className="text-right tabular-nums">{formatearEuros(numero)}</div>
            <LineaConIva importe={conIva(numero, fila.iva)} />
            {emitida && <div className="mt-1 text-xs font-medium text-salvia-800">✓ Factura emitida</div>}
          </div>
        ) : null}
      </td>
    );
  }

  return (
    <td className={`${CELDA} ${fondo}`}>
      <div className={BLOQUE_MES}>
        <input
          inputMode="decimal"
          aria-label={`Importe sin IVA de ${fila.proyecto} en ${nombre}`}
          title={emitida ? "Factura emitida: desmarca la casilla para cambiar el importe" : "Importe sin IVA"}
          placeholder=""
          disabled={emitida}
          value={importe}
          onChange={(e) => onCambiar(fila.proyecto, mes, { importe: e.target.value })}
          className="w-full rounded-md border border-salvia-900/15 bg-white px-2 py-1 text-right text-sm tabular-nums outline-none placeholder:text-salvia-950/25 focus:border-salvia-900 focus:ring-2 focus:ring-salvia disabled:cursor-not-allowed disabled:bg-transparent disabled:text-salvia-950"
        />
        <LineaConIva importe={numero ? conIva(numero, fila.iva) : null} />
        <label
          className={`mt-1 flex items-center gap-1.5 text-xs ${
            numero || emitida ? "cursor-pointer text-salvia-950/70" : "cursor-not-allowed text-salvia-950/30"
          }`}
          title={numero || emitida ? undefined : "Pon un importe para poder marcarla"}
        >
          <input
            type="checkbox"
            checked={emitida}
            disabled={!numero && !emitida}
            onChange={(e) => onCambiar(fila.proyecto, mes, { emitida: e.target.checked })}
            className="h-4 w-4 accent-salvia-900 disabled:cursor-not-allowed"
          />
          Factura emitida
        </label>
      </div>
    </td>
  );
}

// Lo que queda por facturar (o lo facturado de más) respecto al importe asignado al año
function Diferencia({ pendiente, pendienteIva }) {
  if (pendiente === 0) return <span className="font-medium text-salvia-800">Completo</span>;
  const deMas = pendiente < 0;
  return (
    <>
      <div className={`text-xs ${deMas ? "font-semibold text-red-700" : "text-salvia-950/60"}`}>
        {deMas ? "Facturado de más" : "Pendiente de facturar"}
      </div>
      <div className={`font-medium tabular-nums ${deMas ? "text-red-700" : ""}`}>{formatearEuros(Math.abs(pendiente))}</div>
      <div className={PEQUENO}>{formatearEuros(Math.abs(pendienteIva))} con IVA</div>
    </>
  );
}

function Fila({ fila, anio, editable, onCambiarMes, onCambiarIva }) {
  const t = totalesFila(fila);
  return (
    <tr className="group">
      <th scope="row" className={`${CELDA} ${FIJA_IZQUIERDA} ${FONDO_FILA} min-w-[16rem] max-w-[18rem] text-left font-normal`}>
        <div className="font-medium">{fila.descripcion || "—"}</div>
        <div className="truncate text-xs text-salvia-950/50" title={fila.descripcion || undefined}>
          {fila.cliente ? `${fila.cliente} · ` : ""}
          <span className="font-mono">{fila.proyecto}</span>
          {fila.estado !== "Aceptado" && ` · ${fila.estado}`}
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-2">
          <span className={PEQUENO}>
            Asignado {anio}: {formatearEuros(t.asignado)}
          </span>
          <BotonIva iva={fila.iva} editable={editable} onCambiar={(v) => onCambiarIva(fila.proyecto, v)} />
        </div>
      </th>
      {MESES.map((mes) => (
        <CeldaMes key={mes} fila={fila} mes={mes} editable={editable} onCambiar={onCambiarMes} />
      ))}
      <td className={`${CELDA} ${FONDO_FILA} border-l border-salvia-900/10 text-right`}>
        <div className="font-semibold tabular-nums">{formatearEuros(t.facturado)}</div>
        <div className={PEQUENO}>{formatearEuros(t.facturadoIva)} con IVA</div>
      </td>
      <td className={`${CELDA} ${FONDO_FILA} min-w-[10rem] text-right`}>
        <Diferencia pendiente={t.pendiente} pendienteIva={t.pendienteIva} />
      </td>
    </tr>
  );
}

// Tabla del histórico de un año. info: respuesta de prototipo.api.historico.obtener_historico.
// Se monta de nuevo (key) al cambiar de año y después de guardar.
export default function TablaHistorico({ info, busqueda, onGuardado, onCambiosPendientes }) {
  const { anio, editable } = info;
  const originales = useMemo(() => Object.fromEntries(info.filas.map((f) => [f.proyecto, filaDeApi(f)])), [info]);
  const [filas, setFilas] = useState(() => info.filas.map(filaDeApi));
  const [error, setError] = useState(null);

  const { call: llamarGuardar, loading: guardando } = useFrappePostCall("prototipo.api.historico.guardar_historico");

  const cambiadas = filas.filter((f) => filaCambiada(f, originales[f.proyecto]));
  const hayCambios = cambiadas.length > 0;

  useEffect(() => {
    onCambiosPendientes(hayCambios);
  }, [hayCambios, onCambiosPendientes]);

  // Aviso del navegador al cerrar o recargar la pestaña con cambios sin guardar
  useEffect(() => {
    if (!hayCambios) return;
    const alSalir = (e) => e.preventDefault();
    window.addEventListener("beforeunload", alSalir);
    return () => window.removeEventListener("beforeunload", alSalir);
  }, [hayCambios]);

  const cambiarMes = (proyecto, mes, cambios) =>
    setFilas((actuales) =>
      actuales.map((f) => (f.proyecto === proyecto ? { ...f, meses: { ...f.meses, [mes]: { ...f.meses[mes], ...cambios } } } : f))
    );
  const cambiarIva = (proyecto, iva) =>
    setFilas((actuales) => actuales.map((f) => (f.proyecto === proyecto ? { ...f, iva } : f)));

  const motivoNoGuardar = cambiadas.map(problemaDe).find(Boolean) ?? null;

  const guardar = async () => {
    setError(null);
    try {
      const respuesta = await llamarGuardar({
        anio,
        filas: cambiadas.map((f) => paraGuardar(f, originales[f.proyecto])),
      });
      onGuardado(respuesta.message);
    } catch (err) {
      setError(mensajeDeError(err));
    }
  };

  const descartar = () => {
    setFilas(info.filas.map(filaDeApi));
    setError(null);
  };

  const visibles = filas.filter((f) => coincide(f, busqueda));
  // Los totales son de las filas visibles: con una búsqueda, suman solo lo que se ve
  const totales = totalesTabla(visibles);
  // Editable: el año en curso hasta el 31 de enero del siguiente, y los años futuros
  let nota = "Solo lectura.";
  if (editable) {
    nota =
      anio > new Date().getFullYear()
        ? `${anio} es un año futuro: se puede editar.`
        : `El histórico de ${anio} se puede editar hasta el 31 de enero de ${anio + 1}.`;
  }

  // Para el aviso del pipeline: lo facturado en todo el año (sin la búsqueda), con lo escrito sin guardar
  const facturadoAnio = totalesTabla(filas).anual.facturado;

  return (
    <div className="space-y-4">
      <AvisoPipeline
        anio={anio}
        previsto={info.previsto}
        facturado={facturadoAnio}
        que={`Facturado en el histórico de ${anio}`}
        sinGuardar={hayCambios}
      />

      <div className="max-h-[70vh] overflow-auto rounded-xl border border-salvia-900/10 bg-white">
        <table className="min-w-full border-collapse text-sm">
          <thead>
            <tr>
              <th className={`${CELDA} ${CABECERA} ${ESQUINA} py-3 text-left`}>Proyecto</th>
              {MESES.map((mes) => (
                <th key={mes} className={`${CELDA} ${CABECERA} ${FIJA_ARRIBA} py-3`}>
                  <div className={`${BLOQUE_MES} text-right`}>{NOMBRES_MES[mes - 1]}</div>
                </th>
              ))}
              <th className={`${CELDA} ${CABECERA} ${FIJA_ARRIBA} py-3 text-right`}>Total</th>
              <th className={`${CELDA} ${CABECERA} ${FIJA_ARRIBA} py-3 text-right`}>Diferencia</th>
            </tr>
          </thead>

          <tbody className="divide-y divide-salvia-900/10">
            {visibles.map((f) => (
              <Fila
                key={f.proyecto}
                fila={f}
                anio={anio}
                editable={editable}
                onCambiarMes={cambiarMes}
                onCambiarIva={cambiarIva}
              />
            ))}
            {visibles.length === 0 && (
              <tr>
                <td colSpan={15} className="px-4 py-8 text-center text-salvia-950/50">
                  {filas.length
                    ? "Ningún proyecto coincide con la búsqueda."
                    : `No hay proyectos aceptados con importe en ${anio} ni nada facturado.`}
                </td>
              </tr>
            )}
          </tbody>

          {visibles.length > 0 && (
            <tfoot className="border-t-2 border-salvia-900/15 font-semibold">
              <tr>
                <th scope="row" className={`${CELDA} ${FIJA_IZQUIERDA} bg-salvia-100 text-left`}>
                  Total facturado
                </th>
                {MESES.map((mes) => (
                  <td key={mes} className={`${CELDA} bg-salvia-100`}>
                    <div className={BLOQUE_MES}>
                      {totales.porMes[mes].sin ? (
                        <>
                          <div className="text-right tabular-nums">{formatearEuros(totales.porMes[mes].sin)}</div>
                          <div className="font-normal">
                            <LineaConIva importe={totales.porMes[mes].con} />
                          </div>
                        </>
                      ) : (
                        <div className="text-right font-normal text-salvia-950/30">—</div>
                      )}
                    </div>
                  </td>
                ))}
                <td className={`${CELDA} border-l border-salvia-900/10 bg-salvia-100 text-right`}>
                  <div className="tabular-nums">{formatearEuros(totales.anual.facturado)}</div>
                  <div className={`${PEQUENO} font-normal`}>{formatearEuros(totales.anual.facturadoIva)} con IVA</div>
                </td>
                <td className={`${CELDA} bg-salvia-100 text-right`}>
                  <Diferencia pendiente={totales.anual.pendiente} pendienteIva={totales.anual.pendienteIva} />
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      <p className={PEQUENO}>
        Cada mes: el importe facturado sin IVA y, debajo, el mismo importe con el IVA del proyecto. Marca «Factura
        emitida» cuando se haya emitido la factura de ese mes: la celda se pone en verde y su importe queda bloqueado
        hasta que la desmarques.
      </p>

      {hayCambios && motivoNoGuardar && <p className="text-sm text-red-700">{motivoNoGuardar}</p>}
      {error && (
        <p className="whitespace-pre-line rounded-lg border-l-4 border-salvia-900 bg-salvia-100 px-3 py-2 text-sm text-salvia-950">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-salvia-900/10 pt-4">
        <p className="text-xs text-salvia-950/50">{nota}</p>

        {editable && (
          <div className="flex shrink-0 gap-3">
            {hayCambios && (
              <button
                type="button"
                onClick={descartar}
                className="rounded-lg px-4 py-2 text-sm font-medium text-salvia-950/60 hover:bg-salvia-900/5 hover:text-salvia-950"
              >
                Descartar
              </button>
            )}
            <button
              type="button"
              onClick={guardar}
              disabled={!hayCambios || guardando || !!motivoNoGuardar}
              title={motivoNoGuardar ?? undefined}
              className="rounded-lg bg-salvia-900 px-5 py-2 text-sm font-semibold text-salvia-200 hover:bg-salvia hover:text-salvia-950 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {guardando ? "Guardando…" : "Guardar"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}