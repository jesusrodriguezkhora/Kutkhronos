import { useEffect, useState } from "react";
import { useFrappeGetCall } from "frappe-react-sdk";
import { ESTILOS } from "../lib/estilos";
import { mensajeDeError } from "../lib/errores";
import { formatearCosteHora, formatearFecha, formatearImporte, formatearPorcentajeValor } from "../lib/formato";
import CampoImporte from "../componentes/CampoImporte";

const clases = ESTILOS.claro;

// Costes directos que se introducen en euros (no por horas)
const DIRECTOS = [
  { campo: "viajes", etiqueta: "Viajes" },
  { campo: "otros_costes_directos", etiqueta: "Otros costes directos" },
  { campo: "subcontratacion", etiqueta: "Subcontratación" },
];

const miles = new Intl.NumberFormat("es-ES", { useGrouping: "always" });
const numero = (valor) => Number(valor) || 0;

// Valores editables (como texto, para los inputs) a partir de la propuesta guardada o vacíos
function valoresIniciales(posiciones, propuesta) {
  const horas = Object.fromEntries(posiciones.map((p) => [p, ""]));
  for (const l of propuesta?.lineas ?? []) {
    if (l.categoria in horas) horas[l.categoria] = l.horas ? String(l.horas) : "";
  }
  const importe = (campo) => (propuesta?.[campo] ? String(Math.round(propuesta[campo])) : "");
  return {
    honorarios: importe("honorarios"),
    ...Object.fromEntries(DIRECTOS.map(({ campo }) => [campo, importe(campo)])),
    horas,
  };
}

// Mismo cálculo que el controlador de Propuesta (propuesta.py), para verlo en vivo al editar
function calcular(valores, posiciones, costeHora, porcentajeIndirectos) {
  const lineas = posiciones.map((categoria) => {
    const horas = numero(valores.horas[categoria]);
    const coste_hora = numero(costeHora[categoria]);
    return { categoria, horas, coste_hora, coste: horas * coste_hora, sinCoste: horas > 0 && !coste_hora };
  });

  const honorarios = numero(valores.honorarios);
  const personal = lineas.reduce((total, l) => total + l.coste, 0);
  const directos = numero(valores.viajes) + numero(valores.otros_costes_directos);
  const subcontratacion = numero(valores.subcontratacion);
  const indirectos = (honorarios * porcentajeIndirectos) / 100;
  const margenBruto = honorarios - personal - directos - subcontratacion;
  const margenNeto = margenBruto - indirectos;
  const pct = (valor) => (honorarios ? (valor / honorarios) * 100 : 0);

  return {
    lineas,
    honorarios,
    indirectos,
    costeTotal: personal + directos + subcontratacion + indirectos,
    margenBruto,
    margenBrutoPct: pct(margenBruto),
    margenNeto,
    margenNetoPct: pct(margenNeto),
  };
}

// "2026-10-19 12:18:33.123" -> "Última edición el 19/10/2026 a las 12:18 por Ana García"
function textoUltimaEdicion(propuesta, anio) {
  if (!propuesta) return `Todavía no hay fee estimate guardado para ${anio}.`;
  const [fecha, hora] = propuesta.modificado.split(" ");
  return `Última edición el ${formatearFecha(fecha)} a las ${hora.slice(0, 5)} por ${propuesta.modificado_por}.`;
}

// Número entero en una celda de la tabla (horas o euros)
function Entrada({ valor, onChange, etiqueta, sufijo }) {
  return (
    <div className="relative">
      <input
        type="text"
        inputMode="numeric"
        aria-label={etiqueta}
        className={`${clases.campo} py-1.5 text-right tabular-nums ${sufijo ? "pr-7" : ""}`}
        value={valor === "" ? "" : miles.format(Number(valor))}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
      />
      {sufijo && (
        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-sm text-salvia-950/40">
          {sufijo}
        </span>
      )}
    </div>
  );
}

function Fila({ categoria, detalle, horas, coste, avisar }) {
  return (
    <tr>
      <td className="py-2 pr-3">
        <div className="font-medium text-salvia-950">{categoria}</div>
        {detalle && (
          <div className={`text-xs ${avisar ? "text-red-600" : "text-salvia-950/50"}`}>{detalle}</div>
        )}
      </td>
      <td className="py-2 pr-3">{horas ?? <span className="block text-right text-salvia-950/30">—</span>}</td>
      <td className="py-2 text-right tabular-nums">{coste}</td>
    </tr>
  );
}

function Margen({ titulo, importe, pct, objetivo, hayHonorarios }) {
  const cumple = pct >= objetivo;
  const estilo = !hayHonorarios
    ? "border-salvia-900/10 bg-salvia-900/[0.03]"
    : cumple
      ? "border-salvia-300 bg-salvia-100"
      : "border-red-200 bg-red-50";
  const colorTexto = !hayHonorarios ? "text-salvia-950/50" : cumple ? "text-salvia-800" : "text-red-700";

  return (
    <div className={`rounded-xl border px-4 py-3 ${estilo}`}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-xs font-semibold uppercase tracking-wider text-salvia-950/60">{titulo}</span>
        <span className="text-lg font-semibold tabular-nums text-salvia-950">
          {formatearImporte(importe)}
          <span className="ml-1 text-sm font-normal text-salvia-950/60">/ {formatearPorcentajeValor(pct)}</span>
        </span>
      </div>
      <p className={`mt-1 text-xs ${colorTexto}`}>
        {!hayHonorarios
          ? `Objetivo: ${objetivo} %`
          : cumple
            ? `✓ Por encima del objetivo (${objetivo} %)`
            : `✗ Por debajo del objetivo (${objetivo} %)`}
      </p>
    </div>
  );
}

// Lo que se manda al servidor al guardar (los números de los campos)
function datosParaGuardar(valores, posiciones) {
  return {
    honorarios: numero(valores.honorarios),
    ...Object.fromEntries(DIRECTOS.map(({ campo }) => [campo, numero(valores[campo])])),
    horas: Object.fromEntries(posiciones.map((p) => [p, numero(valores.horas[p])])),
  };
}

// Suma de los cálculos de todos los años (vista Total): horas y costes se suman; los márgenes en % se
// recalculan sobre los honorarios totales
function sumarAnios(resultados, posiciones) {
  const suma = (f) => resultados.reduce((t, r) => t + f(r), 0);
  const honorarios = suma((r) => r.honorarios);
  const margenBruto = suma((r) => r.margenBruto);
  const margenNeto = suma((r) => r.margenNeto);
  const pct = (valor) => (honorarios ? (valor / honorarios) * 100 : 0);
  return {
    lineas: posiciones.map((categoria) => ({
      categoria,
      horas: suma((r) => r.lineas.find((l) => l.categoria === categoria).horas),
      coste: suma((r) => r.lineas.find((l) => l.categoria === categoria).coste),
      sinCoste: false,
    })),
    directos: Object.fromEntries(DIRECTOS.map(({ campo }) => [campo, suma((r) => r.directos[campo])])),
    honorarios,
    indirectos: suma((r) => r.indirectos),
    costeTotal: suma((r) => r.costeTotal),
    margenBruto,
    margenBrutoPct: pct(margenBruto),
    margenNeto,
    margenNetoPct: pct(margenNeto),
  };
}

const TOTAL = "total";

// Selector de la pestaña: un botón por año y «Total»
function SelectorAnio({ anios, valor, onCambiar, cambiados }) {
  const opcion = (clave, texto, marcado) => (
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
      {marcado && (
        <span aria-label=" (con cambios sin guardar)" title="Con cambios sin guardar">
          {" "}•
        </span>
      )}
    </button>
  );
  return (
    <div role="tablist" aria-label="Año del fee estimate" className="inline-flex flex-wrap rounded-full border border-salvia-900/15 bg-white p-1">
      {anios.map((a) => opcion(a, String(a), cambiados.includes(a)))}
      {anios.length > 1 && opcion(TOTAL, "Total", false)}
    </div>
  );
}

// Pestaña Fee Estimate de la ficha del proyecto: un fee por año (los años de su importe), con un
// selector de año y «Total» (la suma de todos los años, solo para consultar). No tiene su propio
// «Guardar»: la ficha guarda a la vez los datos del proyecto y los fees de los años cambiados
// (prototipo.api.proyectos.guardar_ficha). Para descartar, la ficha la monta de nuevo (key).
// Los cálculos de aquí son solo para verlos en vivo: al guardar, los rehace el servidor.
// Se editan los fees del año en curso y los futuros; los de años pasados y Total son de solo lectura.
// soloLectura: todo en solo lectura (sin pulsar «Editar», o con el proyecto cerrado).
// honorariosFijos: proyecto aceptado, los honorarios de cada año son su importe (no se editan).
// aviso: texto arriba de la pestaña (proyecto aceptado o cerrado).
// En solo lectura se ven los valores como texto, igual que en la pestaña Datos (sin cajas).
// onCambio({hayCambios, datos, bloqueo}): datos = {año: fee} de los años cambiados y, si no se puede
// guardar, por qué.
export default function Propuesta({ proyecto, soloLectura = false, honorariosFijos = false, aviso = null, onCambio }) {
  // Cada vez que se abre, los fees se piden al servidor, sin usar la caché: tras guardar, la ficha se
  // monta de nuevo y la copia en caché aún tendría los de antes. (La clave propia de cada apertura lo consigue.)
  const [apertura] = useState(() => `${Date.now()}-${Math.random()}`);
  const { data, error: errorCarga, isLoading } = useFrappeGetCall(
    "prototipo.api.propuestas.obtener_fees",
    { proyecto },
    `obtener_fees|${proyecto}|${apertura}`
  );

  const info = data?.message;
  // {año: valores del formulario}
  const [valores, setValores] = useState(null);
  const [vista, setVista] = useState(null);

  // Rellenar el formulario cuando llegan los fees
  useEffect(() => {
    if (info && valores === null) {
      setValores(Object.fromEntries(info.anios.map((a) => [a, valoresIniciales(info.posiciones, info.fees[a])])));
      setVista(info.anio);
    }
  }, [info, valores]);

  const listo = !!info && !!valores;

  // Por año: si ha cambiado y su cálculo. Sin cambios se ven los costes/hora congelados del fee
  // guardado; al editar, los del año (que son los que usará el servidor al guardar)
  const porAnio = !listo
    ? []
    : info.anios.map((anio) => {
        const guardado = info.fees[anio];
        const cambiado = JSON.stringify(valores[anio]) !== JSON.stringify(valoresIniciales(info.posiciones, guardado));
        const costeHora =
          guardado && !cambiado
            ? Object.fromEntries(guardado.lineas.map((l) => [l.categoria, l.coste_hora]))
            : info.coste_hora[anio];
        const r = calcular(valores[anio], info.posiciones, costeHora, info.porcentaje_indirectos);
        r.directos = Object.fromEntries(DIRECTOS.map(({ campo }) => [campo, numero(valores[anio][campo])]));
        return { anio, cambiado, r, faltanCostes: r.lineas.some((l) => l.sinCoste) };
      });
  const cambiados = porAnio.filter((a) => a.cambiado);

  // Contar a la ficha qué hay que guardar
  const datos = cambiados.length
    ? Object.fromEntries(cambiados.map((a) => [a.anio, datosParaGuardar(valores[a.anio], info.posiciones)]))
    : null;
  const firma = JSON.stringify(datos);
  const sinCoste = cambiados.filter((a) => a.faltanCostes).map((a) => a.anio);
  const bloqueo = sinCoste.length ? `Fee estimate ${sinCoste.join(", ")}: hay horas en posiciones sin coste/hora.` : null;
  useEffect(() => {
    onCambio?.({ hayCambios: firma !== "null", datos: firma === "null" ? null : JSON.parse(firma), bloqueo });
  }, [firma, bloqueo, onCambio]);

  if (isLoading || (info && !valores)) {
    return <p className="p-6 text-sm text-salvia-950/50">Cargando fee estimate…</p>;
  }
  if (errorCarga || !info) {
    return <p className="p-6 text-sm text-red-600">{mensajeDeError(errorCarga)}</p>;
  }

  const { posiciones } = info;
  const esTotal = vista === TOTAL;
  // En Total no se edita (es la suma de los años), ni en los años ya pasados
  const anioPasado = !esTotal && vista < info.anio_actual;
  const lectura = soloLectura || esTotal || anioPasado;
  const r = esTotal ? sumarAnios(porAnio.map((a) => a.r), posiciones) : porAnio.find((a) => a.anio === vista).r;
  const actuales = esTotal ? null : valores[vista];
  const cambiar = (campo, valor) => setValores((v) => ({ ...v, [vista]: { ...v[vista], [campo]: valor } }));
  const cambiarHoras = (categoria, valor) =>
    setValores((v) => ({ ...v, [vista]: { ...v[vista], horas: { ...v[vista].horas, [categoria]: valor } } }));

  const th = "pb-2 text-xs font-semibold uppercase tracking-wider text-salvia-950/60";

  return (
    // Sin <fieldset disabled>: el selector de año tiene que poder usarse también en solo lectura (y en
    // solo lectura no hay campos que desactivar: los valores se ven como texto)
    <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-6">
      {aviso && (
        <p className="rounded-lg bg-salvia-900/5 px-3 py-2 text-xs text-salvia-950/70 ring-1 ring-salvia-900/10">
          {aviso}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <SelectorAnio anios={info.anios} valor={vista} onCambiar={setVista} cambiados={cambiados.map((a) => a.anio)} />
        {esTotal && <p className="text-xs text-salvia-950/50">Suma de todos los años (solo para consultar).</p>}
        {anioPasado && <p className="text-xs text-salvia-950/50">Año ya pasado: solo para consultar.</p>}
      </div>

      {lectura || honorariosFijos ? (
        <div>
          <span className={clases.etiqueta}>Honorarios (sin IVA)</span>
          <p className="text-sm text-salvia-950">{r.honorarios ? formatearImporte(r.honorarios) : "—"}</p>
        </div>
      ) : (
        <CampoImporte
          etiqueta={`Honorarios ${vista} (sin IVA)`}
          valor={actuales.honorarios}
          onChange={(v) => cambiar("honorarios", v)}
          clases={clases}
        />
      )}

      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-salvia-900/10 text-left">
            <th className={th}>Categoría</th>
            <th className={`${th} w-28 pr-3 text-right`}>Horas</th>
            <th className={`${th} w-36 text-right`}>Coste</th>
          </tr>
        </thead>

        <tbody className="divide-y divide-salvia-900/5">
          {r.lineas.map((l) => (
            <Fila
              key={l.categoria}
              categoria={l.categoria}
              avisar={l.sinCoste}
              horas={
                lectura ? (
                  l.horas ? <span className="block text-right tabular-nums">{miles.format(l.horas)}</span> : null
                ) : (
                  <Entrada
                    etiqueta={`Horas de ${l.categoria}`}
                    valor={actuales.horas[l.categoria]}
                    onChange={(v) => cambiarHoras(l.categoria, v)}
                  />
                )
              }
              coste={l.sinCoste ? "—" : formatearImporte(l.coste)}
            />
          ))}

          {DIRECTOS.map(({ campo, etiqueta }) => (
            <Fila
              key={campo}
              categoria={etiqueta}
              coste={
                lectura ? (
                  formatearImporte(r.directos[campo])
                ) : (
                  <Entrada etiqueta={etiqueta} valor={actuales[campo]} onChange={(v) => cambiar(campo, v)} sufijo="€" />
                )
              }
            />
          ))}

          <Fila
            categoria="Gastos indirectos"
            detalle={`${info.porcentaje_indirectos} % de los honorarios`}
            coste={formatearImporte(r.indirectos)}
          />
        </tbody>

        <tfoot>
          <tr className="border-t-2 border-salvia-900/15">
            <td className="pt-3 font-bold text-salvia-950">Coste total</td>
            <td />
            <td className="pt-3 text-right font-bold tabular-nums text-salvia-950">
              {formatearImporte(r.costeTotal)}
            </td>
          </tr>
        </tfoot>
      </table>

      <div className="grid gap-3 sm:grid-cols-2">
        <Margen
          titulo="Margen bruto"
          importe={r.margenBruto}
          pct={r.margenBrutoPct}
          objetivo={info.margen_bruto_objetivo}
          hayHonorarios={r.honorarios > 0}
        />
        <Margen
          titulo="Margen neto"
          importe={r.margenNeto}
          pct={r.margenNetoPct}
          objetivo={info.margen_neto_objetivo}
          hayHonorarios={r.honorarios > 0}
        />
      </div>

      {!esTotal && <p className="text-xs text-salvia-950/50">{textoUltimaEdicion(info.fees[vista], vista)}</p>}
    </div>
  );
}