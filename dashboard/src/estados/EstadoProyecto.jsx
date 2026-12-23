import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useFrappeGetCall } from "frappe-react-sdk";
import TablaGastos from "./TablaGastos";
import FacturasProyecto from "./FacturasProyecto";
import TarjetaKPI from "../componentes/TarjetaKPI";
import { IconoAceptado, IconoDocumento, IconoFacturacion, IconoReloj } from "../componentes/Iconos";
import { GraficoCoste, GraficoHoras } from "./GraficosMensuales";
import { useMiga } from "../layout/Migas";
import { mensajeDeError } from "../lib/errores";
import { formatearFecha, formatearImporte, formatearNumero, formatearPorcentajeValor } from "../lib/formato";
import { ESTADO_CERRADO } from "../proyectos/opciones";

const pct = formatearPorcentajeValor;

// Valor del selector de periodo para el proyecto entero
const TOTAL = "total";

// Selector de periodo de los costes y márgenes: un botón por año y «Total» (el proyecto entero)
function SelectorPeriodo({ anios, valor, onCambiar }) {
  const opcion = (clave, texto) => (
    <button
      key={clave}
      type="button"
      role="tab"
      aria-selected={valor === clave}
      onClick={() => onCambiar(clave)}
      className={`rounded-full px-3 py-1 text-sm font-medium transition-colors ${
        valor === clave ? "bg-salvia-900 text-salvia-200" : "text-salvia-950/70 hover:bg-salvia"
      }`}
    >
      {texto}
    </button>
  );
  return (
    <div role="tablist" aria-label="Periodo de costes y márgenes" className="inline-flex flex-wrap rounded-full border border-salvia-900/15 bg-white p-1">
      {anios.map((a) => opcion(a, String(a)))}
      {opcion(TOTAL, "Total")}
    </div>
  );
}

const conSigno = (v, texto) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${texto}`;

function Tarjeta({ titulo, subtitulo, className = "", children }) {
  return (
    <section className={`rounded-xl border border-salvia-900/10 bg-white p-5 ${className}`}>
      <h2 className="text-sm font-bold">{titulo}</h2>
      {subtitulo && <p className="mt-0.5 text-xs text-salvia-950/50">{subtitulo}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

// Margen bruto y neto: real (con los costes reales) frente al del fee y al objetivo
function Margenes({ margenes }) {
  if (!margenes.real) {
    return (
      <p className="rounded-lg bg-salvia-900/[0.03] px-3 py-3 text-sm text-salvia-950/60">
        Sin fee estimate en este periodo: no hay honorarios con los que calcular los márgenes.
      </p>
    );
  }

  const filas = [
    { etiqueta: "Margen bruto", clave: "bruto" },
    { etiqueta: "Margen neto", clave: "neto" },
  ];

  return (
    <div className="space-y-4">
      {filas.map(({ etiqueta, clave }) => {
        const real = margenes.real[clave];
        const realPct = margenes.real[`${clave}_pct`];
        const previsto = margenes.previsto[clave];
        const previstoPct = margenes.previsto[`${clave}_pct`];
        const objetivo = margenes.objetivo[`${clave}_pct`];
        const cumple = realPct != null && realPct >= objetivo;
        const diferencia = real - previsto;

        return (
          <div key={clave} className="rounded-lg border border-salvia-900/10 p-4">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-xs font-semibold uppercase tracking-wider text-salvia-950/60">{etiqueta}</span>
              <span className={`text-xs font-semibold ${cumple ? "text-salvia-800" : "text-red-700"}`}>
                {cumple ? "✓" : "✗"} Objetivo {objetivo} %
              </span>
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className={`text-2xl font-semibold tabular-nums ${cumple ? "text-salvia-950" : "text-red-700"}`}>
                {pct(realPct)}
              </span>
              <span className="tabular-nums text-salvia-950/60">{formatearImporte(real)}</span>
            </div>
            <dl className="mt-2 grid grid-cols-2 gap-2 text-xs">
              <div>
                <dt className="text-salvia-950/50">Fee</dt>
                <dd className="tabular-nums text-salvia-950">
                  {pct(previstoPct)} · {formatearImporte(previsto)}
                </dd>
              </div>
              <div>
                <dt className="text-salvia-950/50">Diferencia</dt>
                <dd className={`tabular-nums ${diferencia < 0 ? "text-red-700" : "text-salvia-950"}`}>
                  {conSigno(diferencia, formatearImporte(Math.abs(diferencia)))}
                  {realPct != null && previstoPct != null &&
                    ` · ${conSigno(realPct - previstoPct, `${formatearNumero(Math.abs(realPct - previstoPct))} p.p.`)}`}
                </dd>
              </div>
            </dl>
          </div>
        );
      })}
    </div>
  );
}

// Lo esencial de un vistazo: importe, facturado, cobrado y margen bruto real, del proyecto entero
// (margenes_total llega cuando los costes y márgenes de abajo son de un año)
function Indicadores({ estado }) {
  const r = estado.facturas.resumen;
  const margenes = estado.margenes_total ?? estado.margenes;
  const real = margenes.real;
  const objetivo = margenes.objetivo.bruto_pct;
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <TarjetaKPI
        etiqueta="Importe del proyecto"
        icono={IconoDocumento}
        valor={formatearImporte(r.importe)}
        detalle="Sin IVA"
      />
      <TarjetaKPI
        etiqueta="Facturado"
        icono={IconoFacturacion}
        valor={formatearImporte(r.facturado)}
        detalle={
          r.importe
            ? `${pct(r.facturado_pct)} del importe · ${
                r.por_facturar >= 0 ? `quedan ${formatearImporte(r.por_facturar)}` : "por encima del importe"
              }`
            : "El proyecto no tiene importe"
        }
      />
      <TarjetaKPI
        etiqueta="Cobrado"
        icono={IconoAceptado}
        valor={formatearImporte(r.cobrado)}
        detalle={`Pendiente de cobro: ${formatearImporte(r.pendiente)}${r.pendiente ? ` (${formatearImporte(r.pendiente_total)} con IVA)` : ""}`}
      />
      <TarjetaKPI
        etiqueta="Margen bruto real"
        icono={IconoReloj}
        valor={real ? pct(real.bruto_pct) : "—"}
        detalle={real ? `${formatearImporte(real.bruto)} · objetivo ${objetivo} %` : "Sin fee estimate"}
      />
    </div>
  );
}

// Estado de un proyecto (/estados/<código>): cabecera, indicadores, facturas, costes, márgenes y
// evolución mensual. Los costes y los márgenes son del año elegido arriba de ellos o del proyecto entero
// (Total); lo demás, siempre del proyecto entero.
export default function EstadoProyecto() {
  const { codigo } = useParams();
  // Año de los costes y márgenes, o TOTAL. null: aún sin elegir (la primera carga es la del total)
  const [anio, setAnio] = useState(null);
  const { data, error, isLoading, mutate } = useFrappeGetCall(
    "prototipo.api.estados.obtener_estado",
    { proyecto: codigo, ...(anio && anio !== TOTAL ? { anio } : {}) },
    undefined,
    // Al cambiar de año se siguen viendo los datos anteriores mientras llegan los nuevos
    { keepPreviousData: true }
  );
  const estado = data?.message;
  const p = estado?.proyecto;

  // Al abrir: el año en curso, si el proyecto tiene algo ese año; si no, el total
  useEffect(() => {
    if (estado && anio === null) {
      const actual = new Date().getFullYear();
      setAnio(estado.gastos.anios.includes(actual) ? actual : TOTAL);
    }
  }, [estado, anio]);
  const periodo = anio ?? TOTAL;
  // Barra superior: Proyectos › Estado › <nombre del proyecto>
  useMiga(p ? p.nombre || p.descripcion || p.name : codigo);

  return (
    <section className="space-y-6">
      <Link to="/proyectos/estado" className="text-sm font-medium text-salvia-950/60 hover:text-salvia-950">
        ← Volver al buscador
      </Link>

      {isLoading && !estado && <p className="text-sm text-salvia-950/50">Cargando estado…</p>}
      {error && <p className="text-sm text-red-600">{mensajeDeError(error)}</p>}

      {estado && (
        <>
          {/* Cabecera */}
          <div>
            <p className="font-mono text-sm text-salvia-950/60">{p.name}</p>
            <h1 className="text-3xl font-bold tracking-tight">{p.nombre || p.descripcion || p.name}</h1>
            <p className="mt-1 text-lg text-salvia-950/80">{p.cliente || "—"}</p>
            <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-salvia-950/60">
              <span>{p.tipo}</span>
              {p.estado === ESTADO_CERRADO && (
                <span
                  className="rounded-full bg-salvia-900 px-2.5 py-0.5 text-xs font-medium text-salvia-200"
                  title="Proyecto cerrado: se consulta en solo lectura (las facturas se pueden seguir enlazando)"
                >
                  🔒 Cerrado
                </span>
              )}
              {p.coordinadores?.length > 0 && (
                <span>
                  {p.coordinadores.length > 1 ? "Coordinadores" : "Coordinador"}: {p.coordinadores.join(", ")}
                </span>
              )}
              {(p.fecha_inicio || p.fecha_fin) && (
                <span>
                  {formatearFecha(p.fecha_inicio)} → {formatearFecha(p.fecha_fin)}
                </span>
              )}
            </p>
          </div>

          <Indicadores estado={estado} />

          <FacturasProyecto
            proyecto={p.name}
            cliente={p.cliente}
            facturas={estado.facturas}
            enlaza={estado.enlaza_facturas}
            onCambiado={() => mutate()}
          />

          {/* Costes y márgenes, del año elegido o del proyecto entero */}
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-lg font-bold">Costes y márgenes</h2>
            <SelectorPeriodo anios={estado.gastos.anios} valor={periodo} onCambiar={setAnio} />
          </div>
          <div className={`grid gap-6 lg:grid-cols-5 ${isLoading ? "opacity-60" : ""}`}>
            <Tarjeta
              titulo={periodo === TOTAL ? "Costes" : `Costes ${periodo}`}
              subtitulo="Personal: horas de la carga de horas × el coste/hora de su posición en el año de cada hora (congelado al cargarlas)."
              className="lg:col-span-3"
            >
              <TablaGastos gastos={estado.gastos} />
            </Tarjeta>
            <Tarjeta
              titulo={periodo === TOTAL ? "Márgenes" : `Márgenes ${periodo}`}
              subtitulo={
                estado.margenes.real
                  ? `Sobre los honorarios del fee (sin IVA): ${formatearImporte(estado.margenes.ingresos)}`
                  : undefined
              }
              className="lg:col-span-2"
            >
              <Margenes margenes={estado.margenes} />
            </Tarjeta>
          </div>

          {/* Evolución mensual */}
          <div className="grid gap-6 lg:grid-cols-2">
            <GraficoHoras mensual={estado.mensual} />
            <GraficoCoste mensual={estado.mensual} />
          </div>
        </>
      )}
    </section>
  );
}