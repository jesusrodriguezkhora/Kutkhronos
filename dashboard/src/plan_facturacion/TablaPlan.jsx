import { useEffect, useMemo, useState } from "react";
import { useFrappePostCall } from "frappe-react-sdk";
import { mensajeDeError } from "../lib/errores";
import AvisoPipeline from "../componentes/AvisoPipeline";
import { aNumero, formatearEuros } from "../facturas/calculo";
import { formatearPorcentajeValor } from "../lib/formato";
import { ESTADO_ACEPTADO, ESTADO_CERRADO, TIPO_SUBVENCION } from "../proyectos/opciones";
import {
  MESES,
  NOMBRES_MES,
  autorrellenarDesde,
  avisosFila,
  avisosMes,
  desviacionMes,
  puedeLiberar,
  tieneAvisos,
  coincide,
  conIva,
  filaCambiada,
  filaDeApi,
  liberar,
  paraGuardar,
  problemaDe,
  puedeRedistribuir,
  redistribuir,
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

const NOMBRES_MES_LARGOS = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];
const conSigno = (v) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${formatearEuros(Math.abs(v))}`;
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

// Facturación real del mes (sale de las facturas: no se edita) y, si hay discrepancia con lo planificado,
// un ⚠ discreto cuyo detalle se ve al pasar el ratón o con el teclado.
function LineaReal({ fila, mes }) {
  const plan = aNumero(fila.meses[mes].importe) ?? 0;
  const { importe: real, facturas } = fila.reales[mes];
  const avisos = avisosMes(fila, mes);
  const terminado = fila.terminados.includes(mes);
  // Nada que contar: ni facturas ni un mes terminado con algo planificado
  if (!facturas && !(terminado && plan)) return null;
  const color = avisos.length ? "text-amber-800" : "text-salvia-800";
  const diferencia = desviacionMes(fila, mes);
  // El globo se abre hacia dentro de la tabla
  const lado = mes <= 6 ? "left-0" : "right-0";

  return (
    <div className="group/real relative mt-1">
      <div
        tabIndex={avisos.length ? 0 : undefined}
        className={`flex justify-between gap-2 rounded text-xs outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${color}`}
      >
        <span>{avisos.length ? "⚠ Facturado" : "Facturado"}</span>
        <span className="tabular-nums">{facturas ? formatearEuros(real) : "—"}</span>
      </div>
      {avisos.length > 0 && (
        <div
          role="tooltip"
          className={`pointer-events-none absolute top-full z-40 mt-1 hidden w-64 rounded-lg bg-salvia-950 px-3 py-2 text-left text-xs text-white shadow-lg group-hover/real:block group-focus-within/real:block ${lado}`}
        >
          <p className="mb-1 font-semibold first-letter:uppercase">
            {NOMBRES_MES_LARGOS[mes - 1]} {terminado ? "" : "(sin terminar)"}
          </p>
          <div className="flex justify-between gap-4">
            <span>Planificado</span>
            <span className="tabular-nums">{formatearEuros(plan)}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span>Facturado ({plural(facturas, "factura", "facturas")})</span>
            <span className="tabular-nums">{formatearEuros(real)}</span>
          </div>
          <div className="mt-1 flex justify-between gap-4 border-t border-white/20 pt-1">
            <span>Diferencia</span>
            <span className="tabular-nums">{conSigno(diferencia)}</span>
          </div>
          {avisos.map((a) => (
            <p key={a.texto} className="mt-1 text-amber-200">
              ⚠ {a.texto}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

// Celda de un mes: importe planificado sin IVA (editable), su importe con IVA, la facturación real y la
// casilla «Factura emitida».
// Los importes calculados por el autorrellenado se ven en cursiva y más claros; los puestos a mano, normales
// y con un botón ↺ para liberarlos (vuelven a entrar en el reparto automático).
// «Factura emitida» solo la marcan y desmarcan CEO y Administración (marcaEmitidas); coordinación la ve
// como el fondo de color de la celda.
function CeldaMes({ fila, mes, editable, marcaEmitidas, onCambiar, onLiberar }) {
  const { importe, emitida, automatico } = fila.meses[mes];
  const numero = aNumero(importe);
  const esAuto = automatico && !emitida && importe.trim() !== "";
  const esManual = !automatico && !emitida && importe.trim() !== "";
  const nombre = NOMBRES_MES[mes - 1].toLowerCase();
  const fondo = emitida ? "bg-salvia-100" : "";
  const tituloEmitida = emitida && !marcaEmitidas ? "Factura emitida (la marca Administración)" : undefined;

  if (!editable) {
    return (
      <td className={`${CELDA} ${fondo}`} title={tituloEmitida}>
        <div className={BLOQUE_MES}>
          {numero ? (
            <>
              <div
                className={`text-right tabular-nums ${esAuto ? "italic text-salvia-950/60" : ""}`}
                title={esAuto ? "Calculado por el autorrellenado" : undefined}
              >
                {formatearEuros(numero)}
              </div>
              <LineaConIva importe={conIva(numero, fila.iva)} />
              {emitida && marcaEmitidas && <div className="mt-1 text-xs font-medium text-salvia-800">✓ Factura emitida</div>}
            </>
          ) : null}
          <LineaReal fila={fila} mes={mes} />
        </div>
      </td>
    );
  }

  const alternarEmitida = (marcada) => {
    if (
      !marcada &&
      !window.confirm(
        `¿Desmarcar «Factura emitida» de ${fila.proyecto} en ${NOMBRES_MES_LARGOS[mes - 1]}? Su importe volverá a poder cambiarse.`
      )
    )
      return;
    onCambiar(fila.proyecto, mes, { emitida: marcada });
  };

  return (
    <td className={`${CELDA} ${fondo}`} title={tituloEmitida}>
      <div className={`${BLOQUE_MES} group/mes relative`}>
        <input
          inputMode="decimal"
          aria-label={`Importe sin IVA de ${fila.proyecto} en ${nombre}`}
          title={
            emitida
              ? marcaEmitidas
                ? "Factura emitida: desmarca la casilla para cambiar el importe"
                : "Factura emitida: el importe no se puede cambiar (solo Administración la desmarca)"
              : esAuto
                ? "Calculado por el autorrellenado (si lo cambias, pasa a ser un importe fijo)"
                : "Importe sin IVA"
          }
          placeholder=""
          disabled={emitida}
          value={importe}
          onChange={(e) => onCambiar(fila.proyecto, mes, { importe: e.target.value })}
          className={`w-full rounded-md border px-2 py-1 text-right text-sm tabular-nums outline-none placeholder:text-salvia-950/25 focus:border-salvia-900 focus:ring-2 focus:ring-salvia disabled:cursor-not-allowed disabled:bg-transparent disabled:text-salvia-950 ${
            esAuto ? "border-dashed border-salvia-900/20 bg-salvia-50/60 italic text-salvia-950/60" : "border-salvia-900/15 bg-white"
          }`}
        />
        {esManual && puedeLiberar(fila, mes) && (
          <button
            type="button"
            onClick={() => onLiberar(fila.proyecto, mes)}
            title="Liberar: este mes vuelve a repartirse automáticamente"
            aria-label={`Liberar el importe de ${nombre}`}
            className="absolute -right-2 -top-2 hidden h-5 w-5 place-items-center rounded-full bg-white text-xs text-salvia-950/60 shadow ring-1 ring-salvia-900/15 hover:bg-salvia hover:text-salvia-950 group-hover/mes:grid"
          >
            ↺
          </button>
        )}
        <LineaConIva importe={numero ? conIva(numero, fila.iva) : null} />
        <LineaReal fila={fila} mes={mes} />
        {marcaEmitidas && (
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
              onChange={(e) => alternarEmitida(e.target.checked)}
              className="h-4 w-4 accent-salvia-900 disabled:cursor-not-allowed"
            />
            Factura emitida
          </label>
        )}
      </div>
    </td>
  );
}

// Lo que queda por planificar (o lo planificado de más) respecto al importe asignado al año
function Diferencia({ pendiente, pendienteIva }) {
  if (pendiente === 0) return <span className="font-medium text-salvia-800">Completo</span>;
  const deMas = pendiente < 0;
  return (
    <>
      <div className={`text-xs ${deMas ? "font-semibold text-red-700" : "text-salvia-950/60"}`}>
        {deMas ? "⚠ Por encima del importe del año" : "Pendiente de planificar"}
      </div>
      <div className={`font-medium tabular-nums ${deMas ? "text-red-700" : ""}`}>{formatearEuros(Math.abs(pendiente))}</div>
      <div className={PEQUENO}>{formatearEuros(Math.abs(pendienteIva))} con IVA</div>
    </>
  );
}

// Facturación real del año: lo facturado (sin IVA), qué parte del importe del año es y la desviación frente
// a lo planificado (los meses sin terminar solo cuentan si ya se ha facturado de más)
function Facturado({ real, asignado, desviacion }) {
  const deMas = real > asignado + 0.005;
  return (
    <>
      <div className={`font-semibold tabular-nums ${deMas ? "text-red-700" : ""}`}>{formatearEuros(real)}</div>
      {deMas ? (
        <div className="text-xs font-semibold text-red-700">⚠ Por encima del importe del año</div>
      ) : (
        asignado > 0 && <div className={PEQUENO}>{formatearPorcentajeValor((real / asignado) * 100)} del importe</div>
      )}
      {Math.abs(desviacion) >= 0.005 && (
        <div
          className="text-xs tabular-nums text-amber-800"
          title="Facturado − planificado en los meses terminados (de los demás, solo lo facturado de más)"
        >
          {conSigno(desviacion)} frente al plan
        </div>
      )}
    </>
  );
}

// Lo que queda por facturar del importe del año
function PorFacturar({ porFacturar, asignado }) {
  if (!asignado) return <span className="text-salvia-950/30">—</span>;
  if (porFacturar <= 0)
    return <span className="font-medium text-salvia-800">{porFacturar < 0 ? "Nada (facturado de más)" : "Todo facturado"}</span>;
  return <div className="font-medium tabular-nums">{formatearEuros(porFacturar)}</div>;
}

function Fila({ fila, anio, editable, marcaEmitidas, onCambiarMes, onCambiarIva, onLiberar, onRedistribuir, onQuitar }) {
  const t = totalesFila(fila);
  const esSubvencion = fila.tipo === TIPO_SUBVENCION;
  // Para encontrar de un vistazo las filas que necesitan revisión
  const mesesAviso = MESES.filter((mes) => avisosMes(fila, mes).length > 0);
  const deFila = avisosFila(fila);
  return (
    <tr className="group">
      <th scope="row" className={`${CELDA} ${FIJA_IZQUIERDA} ${FONDO_FILA} min-w-[16rem] max-w-[18rem] text-left font-normal`}>
        <div className="font-medium" title={fila.descripcion || undefined}>
          {fila.nombre || fila.descripcion || "—"}
        </div>
        <div className="truncate text-xs text-salvia-950/50">
          {fila.cliente ? `${fila.cliente} · ` : ""}
          <span className="font-mono">{fila.proyecto}</span>
          {fila.estado === ESTADO_CERRADO ? " · 🔒 Cerrado" : fila.estado !== ESTADO_ACEPTADO && ` · ${fila.estado}`}
        </div>
        {fila.coordinadores?.length > 0 && (
          <div className="truncate text-xs text-salvia-950/40" title={fila.coordinadores.join(", ")}>
            {fila.coordinadores.join(", ")}
          </div>
        )}
        {fila.origen === "anadido" && (
          <div className="mt-1 flex items-center gap-2 text-xs">
            <span className="rounded-full bg-salvia-100 px-2 py-0.5 font-medium text-salvia-800 ring-1 ring-salvia-900/10">
              Añadido a tu vista
            </span>
            <button
              type="button"
              onClick={() => onQuitar(fila.proyecto)}
              className="text-salvia-950/50 underline-offset-2 hover:text-salvia-950 hover:underline"
              title="Quitar de tu vista (no borra nada)"
            >
              Quitar
            </button>
          </div>
        )}
        <div className="mt-1.5 flex items-center justify-between gap-2">
          <span className={PEQUENO}>
            Importe {anio}: {formatearEuros(t.asignado)}
          </span>
          <BotonIva
            iva={fila.iva}
            editable={editable && !esSubvencion}
            onCambiar={(v) => onCambiarIva(fila.proyecto, v)}
          />
        </div>
        {(mesesAviso.length > 0 || deFila.length > 0) && (
          <div
            className={`mt-1 text-xs font-medium ${deFila.length ? "text-red-700" : "text-amber-800"}`}
            title={[
              ...deFila.map((a) => a.texto),
              ...(mesesAviso.length
                ? [`Revisar: ${mesesAviso.map((m) => NOMBRES_MES_LARGOS[m - 1]).join(", ")}.`]
                : []),
            ].join("\n")}
          >
            ⚠ {[
              ...deFila.map((a) => a.texto.replace(/\.$/, "").toLowerCase()),
              ...(mesesAviso.length ? [plural(mesesAviso.length, "mes por revisar", "meses por revisar")] : []),
            ].join(" · ").replace(/^./, (c) => c.toUpperCase())}
          </div>
        )}
        {editable && puedeRedistribuir(fila) && (
          <button
            type="button"
            onClick={() => onRedistribuir(fila.proyecto)}
            className="mt-1 text-xs font-semibold text-salvia-800 underline-offset-2 hover:underline"
            title="Reparte lo que queda del importe del año entre los meses automáticos (los fijos no cambian)"
          >
            Redistribuir lo que queda
          </button>
        )}
      </th>
      {MESES.map((mes) => (
        <CeldaMes
          key={mes}
          fila={fila}
          mes={mes}
          editable={editable}
          marcaEmitidas={marcaEmitidas}
          onCambiar={onCambiarMes}
          onLiberar={onLiberar}
        />
      ))}
      <td className={`${CELDA} ${FONDO_FILA} border-l border-salvia-900/10 text-right`}>
        <div className="font-semibold tabular-nums">{formatearEuros(t.facturado)}</div>
        <div className={PEQUENO}>{formatearEuros(t.facturadoIva)} con IVA</div>
      </td>
      <td className={`${CELDA} ${FONDO_FILA} min-w-[10rem] text-right`}>
        <Facturado real={t.real} asignado={t.asignado} desviacion={t.desviacion} />
      </td>
      <td className={`${CELDA} ${FONDO_FILA} min-w-[8rem] text-right`}>
        <PorFacturar porFacturar={t.porFacturar} asignado={t.asignado} />
      </td>
      <td className={`${CELDA} ${FONDO_FILA} min-w-[10rem] text-right`}>
        <Diferencia pendiente={t.pendiente} pendienteIva={t.pendienteIva} />
      </td>
    </tr>
  );
}

// Tabla del plan de facturación de un año. info: respuesta de prototipo.api.historico.obtener_historico.
// Se monta de nuevo (key) al cambiar de año y después de guardar.
// autorrellenado: al escribir un importe, lo que queda del año se reparte entre los meses posteriores.
export default function TablaPlan({ info, busqueda, autorrellenado, onGuardado, onCambiosPendientes, onQuitar }) {
  const { anio, editable } = info;
  const marcaEmitidas = !!info.marca_emitidas;
  const deApi = (f) => filaDeApi(f, info);
  const originales = useMemo(
    () => Object.fromEntries(info.filas.map((f) => [f.proyecto, filaDeApi(f, info)])),
    [info]
  );
  const [filas, setFilas] = useState(() => info.filas.map(deApi));
  const [error, setError] = useState(null);
  const [soloAvisos, setSoloAvisos] = useState(false);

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

  const cambiarFila = (proyecto, cambio) =>
    setFilas((actuales) => actuales.map((f) => (f.proyecto === proyecto ? cambio(f) : f)));

  // Un importe escrito a mano queda fijo (deja de ser automático). Con el autorrellenado activado, lo que
  // queda del año se reparte entre los meses posteriores que no estén fijados.
  const cambiarMes = (proyecto, mes, cambios) =>
    cambiarFila(proyecto, (f) => {
      const escrito = "importe" in cambios;
      const nueva = {
        ...f,
        meses: { ...f.meses, [mes]: { ...f.meses[mes], ...cambios, ...(escrito && { automatico: false }) } },
      };
      return escrito && autorrellenado ? autorrellenarDesde(nueva, mes) : nueva;
    });
  const liberarMes = (proyecto, mes) => cambiarFila(proyecto, (f) => liberar(f, mes));
  const redistribuirFila = (proyecto) => cambiarFila(proyecto, redistribuir);
  const quitar = (proyecto) => {
    if (hayCambios && !window.confirm("Hay cambios sin guardar. Al quitar el proyecto de tu vista se descartan. ¿Seguir?"))
      return;
    onQuitar(proyecto);
  };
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
    setFilas(info.filas.map(deApi));
    setError(null);
  };

  const conAvisos = filas.filter(tieneAvisos);
  const visibles = filas.filter((f) => coincide(f, busqueda) && (!soloAvisos || tieneAvisos(f)));
  // Los totales son de las filas visibles: con una búsqueda, suman solo lo que se ve
  const totales = totalesTabla(visibles);
  // Editable: el año en curso hasta el 31 de enero del siguiente, y los años futuros
  let nota = "Solo lectura.";
  if (editable) {
    nota =
      anio > new Date().getFullYear()
        ? `${anio} es un año futuro: se puede editar.`
        : `El plan de ${anio} se puede editar hasta el 31 de enero de ${anio + 1}.`;
  }

  // Para el aviso del pipeline: lo facturado en todo el año (sin la búsqueda), con lo escrito sin guardar
  const facturadoAnio = totalesTabla(filas).anual.facturado;

  return (
    <div className="space-y-4">
      <AvisoPipeline
        anio={anio}
        previsto={info.previsto}
        facturado={facturadoAnio}
        que={`Planificado en el plan de facturación de ${anio}`}
        sinGuardar={hayCambios}
      />

      {conAvisos.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="text-amber-900">
            ⚠ {conAvisos.length === 1 ? "1 proyecto necesita revisión" : `${conAvisos.length} proyectos necesitan revisión`}{" "}
            <span className="text-salvia-950/50">(pasa el ratón por «⚠ Facturado» para ver el detalle de cada mes)</span>
          </span>
          <button
            type="button"
            aria-pressed={soloAvisos}
            onClick={() => setSoloAvisos((v) => !v)}
            className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset ${
              soloAvisos
                ? "bg-salvia-900 text-salvia-200 ring-salvia-900"
                : "bg-amber-50 text-amber-900 ring-amber-200 hover:brightness-95"
            }`}
          >
            {soloAvisos ? "Ver todos" : "Ver solo esos"}
          </button>
        </div>
      )}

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
              <th className={`${CELDA} ${CABECERA} ${FIJA_ARRIBA} py-3 text-right`} title="Planificado en el año">
                Planificado
              </th>
              <th className={`${CELDA} ${CABECERA} ${FIJA_ARRIBA} py-3 text-right`} title="Facturación real del año (facturas enviadas y cobradas, sin IVA)">
                Facturado
              </th>
              <th className={`${CELDA} ${CABECERA} ${FIJA_ARRIBA} py-3 text-right`} title="Importe del año − facturado">
                Por facturar
              </th>
              <th className={`${CELDA} ${CABECERA} ${FIJA_ARRIBA} py-3 text-right`} title="Importe del año − planificado">
                Por planificar
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-salvia-900/10">
            {visibles.map((f) => (
              <Fila
                key={f.proyecto}
                fila={f}
                anio={anio}
                editable={editable}
                marcaEmitidas={marcaEmitidas}
                onCambiarMes={cambiarMes}
                onCambiarIva={cambiarIva}
                onLiberar={liberarMes}
                onRedistribuir={redistribuirFila}
                onQuitar={quitar}
              />
            ))}
            {visibles.length === 0 && (
              <tr>
                <td colSpan={17} className="px-4 py-8 text-center text-salvia-950/50">
                  {filas.length
                    ? soloAvisos
                      ? "Ningún proyecto con avisos coincide con la búsqueda."
                      : "Ningún proyecto coincide con la búsqueda."
                    : info.ve_todo
                      ? `No hay proyectos aceptados con importe en ${anio} ni nada planificado.`
                      : `No tienes proyectos con importe en ${anio}. Usa «Añadir proyecto» para ayudar con el de otra persona.`}
                </td>
              </tr>
            )}
          </tbody>

          {visibles.length > 0 && (
            <tfoot className="border-t-2 border-salvia-900/15 font-semibold">
              <tr>
                <th scope="row" className={`${CELDA} ${FIJA_IZQUIERDA} bg-salvia-100 text-left`}>
                  Total planificado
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
                  <Facturado
                    real={totales.anual.real}
                    asignado={totales.anual.asignado}
                    desviacion={totales.anual.desviacion}
                  />
                </td>
                <td className={`${CELDA} bg-salvia-100 text-right`}>
                  <PorFacturar porFacturar={totales.anual.porFacturar} asignado={totales.anual.asignado} />
                </td>
                <td className={`${CELDA} bg-salvia-100 text-right`}>
                  <Diferencia pendiente={totales.anual.pendiente} pendienteIva={totales.anual.pendienteIva} />
                </td>
              </tr>
              <tr className="border-t border-salvia-900/10">
                <th scope="row" className={`${CELDA} ${FIJA_IZQUIERDA} bg-salvia-50 text-left`}>
                  Total facturado
                  <div className={`${PEQUENO} font-normal`}>Facturas enviadas y cobradas, sin IVA</div>
                </th>
                {MESES.map((mes) => (
                  <td key={mes} className={`${CELDA} bg-salvia-50`}>
                    <div className={`${BLOQUE_MES} text-right tabular-nums`}>
                      {totales.porMes[mes].real ? (
                        formatearEuros(totales.porMes[mes].real)
                      ) : (
                        <span className="font-normal text-salvia-950/30">—</span>
                      )}
                    </div>
                  </td>
                ))}
                <td colSpan={4} className={`${CELDA} border-l border-salvia-900/10 bg-salvia-50`} />
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      <p className={PEQUENO}>
        Cada mes: el importe planificado sin IVA y, debajo, el mismo importe con el IVA del proyecto y lo facturado de
        verdad (las facturas enviadas y cobradas del proyecto, por fecha de factura y sin IVA; sale de las facturas,
        no se escribe). «⚠» marca los meses que no cuadran con lo planificado: los meses sin terminar no se avisan
        por no haber facturado todavía.{" "}
        {marcaEmitidas
          ? "Marca «Factura emitida» cuando se haya emitido la factura de ese mes: la celda se pone en verde y su importe queda bloqueado hasta que la desmarques."
          : "Las celdas en verde tienen la factura marcada como emitida por Administración: su importe no se puede cambiar."}{" "}
        Con el autorrellenado activado, al escribir un importe lo que queda del año se reparte entre los meses
        siguientes que no hayan terminado: esos importes salen <span className="italic">en cursiva</span> y se
        recalculan solos; los que escribes tú quedan fijos (↺ los libera). Un 0 escrito a mano es un mes sin
        facturar. Ni el autorrellenado ni las facturas cambian lo ya planificado en los meses terminados.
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