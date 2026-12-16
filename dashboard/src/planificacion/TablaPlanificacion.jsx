import {
  CONCEPTO_VACACIONES,
  INICIALES_DIAS,
  anchoOcupacion,
  calcularTotales,
  colorOcupacion,
  formatearHoras,
  formatearTotalHoras,
  horasCortas,
  superaMaximo,
} from "./calculo";
import { ValorComparado } from "./Comparado";

// Tabla de la semana de las personas elegidas: una columna por persona y una fila por proyecto con
// horas (más los que se acaban de añadir), y debajo las filas fijas (comercial, interno, formación,
// vacaciones). Al pie, lo que lleva cada persona frente a su máximo.
//
// Con Intro se baja a la casilla de abajo (Mayús+Intro, a la de arriba), para rellenar una columna
// sin tener que coger el ratón.

const CELDA = "px-3 py-2";
const CABECERA = "bg-salvia-900 text-xs font-semibold uppercase tracking-wider text-salvia-200";
const FIJA_IZQUIERDA = "sticky left-0 z-10";
const FONDO_FILA = "bg-white transition-colors group-hover:bg-salvia-50";
const FONDO_CONCEPTO = "bg-salvia-50 transition-colors group-hover:bg-salvia-100";

// Jornada de cada día de la persona esa semana (L 8,5 · M 8,5 … V 6). Los festivos salen tachados.
function JornadaSemana({ empleado, dias }) {
  if (!empleado.horas_dia) return null;
  return (
    <div className="mt-1 flex justify-center gap-0.5 font-normal normal-case tracking-normal">
      {empleado.horas_dia.map((h, i) => {
        const festivo = dias?.[i]?.festivo;
        return (
          <span
            key={i}
            title={festivo ? `${dias[i].nombre}: festivo (${festivo})` : `${dias?.[i]?.nombre ?? INICIALES_DIAS[i]}: ${horasCortas(h)} h`}
            className={`w-7 rounded bg-white/10 py-0.5 text-[0.6rem] leading-tight ${festivo ? "line-through opacity-40" : ""}`}
          >
            <span className="block text-salvia-200/60">{INICIALES_DIAS[i]}</span>
            <span className="tabular-nums text-salvia-100">{horasCortas(h)}</span>
          </span>
        );
      })}
    </div>
  );
}

function CabeceraPersona({ empleado, dias, esYo }) {
  return (
    <th className={`${CELDA} ${esYo ? CABECERA.replace("bg-salvia-900", "bg-salvia-700") : CABECERA} min-w-[9.5rem] text-center align-bottom`}>
      <div className="normal-case leading-tight tracking-normal text-white">
        {empleado.nombre}
        {esYo && <span className="ml-1 text-[0.65rem] text-amber-200">(tú)</span>}
      </div>
      <div className="mt-0.5 text-[0.65rem] font-normal normal-case tracking-normal text-salvia-200/60">
        {empleado.en_plantilla ? `máx. ${formatearTotalHoras(empleado.maximo)} h esta semana` : "fuera de plantilla"}
      </div>
      <JornadaSemana empleado={empleado} dias={dias} />
    </th>
  );
}

// Lo que lleva una persona frente a su máximo, con barra
function PiePersona({ total, maximo }) {
  const excede = superaMaximo(total, maximo);
  let detalle = null;
  if (maximo != null) {
    const libres = maximo - total;
    detalle = excede ? `${horasCortas(-libres)} h de más` : libres > 1e-9 ? `quedan ${horasCortas(libres)} h` : "completa";
  }
  return (
    <div className="mx-auto max-w-[8rem]">
      <div className={`tabular-nums ${excede ? "text-red-700" : ""}`}>
        {formatearTotalHoras(total)}
        {maximo != null && <span className="font-normal text-salvia-950/40"> / {formatearTotalHoras(maximo)}</span>}
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-salvia-900/10">
        <div
          className={`h-full rounded-full ${colorOcupacion(total, maximo ?? total)}`}
          style={{ width: `${anchoOcupacion(total, maximo ?? total)}%` }}
        />
      </div>
      {detalle && <div className={`mt-0.5 text-[0.7rem] font-normal ${excede ? "text-red-700" : "text-salvia-950/50"}`}>{detalle}</div>}
    </div>
  );
}

// Total de una fila: las horas planificadas o, con la carga cerrada, cargadas / planificadas
function TotalFila({ fila, total, personas, cargado }) {
  if (!cargado || fila === CONCEPTO_VACACIONES) return formatearHoras(total);
  const totalCargado = personas.reduce((t, e) => t + (cargado[fila]?.[e.usuario] || 0), 0);
  return <ValorComparado cargado={totalCargado} planificado={total} negrita />;
}

function FilaProyecto({ fila, personas, indice, total, totalEquipo, renderCelda, onQuitar, conTotal, cargado }) {
  const otras = totalEquipo - total;
  return (
    <tr className="group">
      <th scope="row" className={`${CELDA} ${FIJA_IZQUIERDA} ${FONDO_FILA} text-left font-normal`}>
        <div className="flex items-start justify-between gap-2">
          {/* Ancho máximo según la pantalla: los textos largos se cortan en vez de ensanchar la tabla */}
          <div className="min-w-0 max-w-[10rem] sm:max-w-[20rem] lg:max-w-[28rem]">
            <div className="truncate font-medium" title={fila.nombre || fila.descripcion || undefined}>
              {fila.nombre || fila.descripcion || "—"}
            </div>
            <div className="truncate text-xs text-salvia-950/50">
              {fila.estado === "Cerrado" && <span title="Proyecto cerrado: no se pueden planificar horas">🔒 </span>}
              {fila.cliente ? `${fila.cliente} · ` : ""}
              <span className="font-mono">{fila.name}</span>
            </div>
            {otras > 1e-9 && (
              <div className="text-[0.7rem] text-salvia-950/40" title="Horas de este proyecto de personas que no se ven en la tabla">
                + {horasCortas(otras)} h de otras personas
              </div>
            )}
          </div>
          {onQuitar && (
            <button
              type="button"
              onClick={onQuitar}
              aria-label={`Quitar ${fila.name}`}
              title="Quitar este proyecto a las personas de la tabla"
              className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-salvia-950/30 hover:bg-salvia hover:text-salvia-950"
            >
              ×
            </button>
          )}
        </div>
      </th>
      {personas.map((e) => (
        <td key={e.usuario} className={`${CELDA} ${FONDO_FILA} text-center tabular-nums`}>
          {renderCelda(fila.name, e, indice[fila.name]?.[e.usuario] || 0)}
        </td>
      ))}
      {conTotal && (
        <td className={`${CELDA} ${FONDO_FILA} pr-6 text-right font-medium tabular-nums`}>
          <TotalFila fila={fila.name} total={total} personas={personas} cargado={cargado} />
        </td>
      )}
    </tr>
  );
}

function FilaConcepto({ concepto, personas, indice, total, renderCelda, conTotal, cargado }) {
  return (
    <tr className="group">
      <th scope="row" className={`${CELDA} ${FIJA_IZQUIERDA} ${FONDO_CONCEPTO} text-left font-medium`}>
        {concepto}
      </th>
      {personas.map((e) => (
        <td key={e.usuario} className={`${CELDA} ${FONDO_CONCEPTO} text-center tabular-nums`}>
          {renderCelda(concepto, e, indice[concepto]?.[e.usuario] || 0)}
        </td>
      ))}
      {conTotal && (
        <td className={`${CELDA} ${FONDO_CONCEPTO} pr-6 text-right font-medium tabular-nums`}>
          <TotalFila fila={concepto} total={total} personas={personas} cargado={cargado} />
        </td>
      )}
    </tr>
  );
}

// Intro / Mayús+Intro: a la casilla de abajo / arriba de la misma persona
function moverConIntro(ev) {
  if (ev.key !== "Enter" || ev.target.tagName !== "INPUT") return;
  const columna = ev.target.dataset.columna;
  if (!columna) return;
  ev.preventDefault();
  const campos = [...ev.currentTarget.querySelectorAll(`input[data-columna="${CSS.escape(columna)}"]`)];
  const siguiente = campos[campos.indexOf(ev.target) + (ev.shiftKey ? -1 : 1)];
  siguiente?.focus();
}

// filas: proyectos que se ven; personas: las elegidas; indice: {fila: {usuario: horas}} de todo;
// totalesEquipo: {fila: horas de todo el equipo}; totalesPersona: {usuario: horas de la semana}.
// cargado: {fila: {usuario: horas}} cargadas, solo en semanas con la carga cerrada (si no, null). Con
// él, el pie compara lo cargado con lo planificado de cada persona en las filas de la tabla.
export default function TablaPlanificacion({
  filas,
  conceptos,
  personas,
  indice,
  totalesEquipo,
  totalesPersona,
  renderCelda,
  onQuitarFila,
  dias,
  yo,
  cargado = null,
}) {
  const claves = [...filas.map((f) => f.name), ...conceptos];
  const totales = calcularTotales(indice, claves, personas);

  // Con lo cargado: cargadas / planificadas de cada persona en las filas que se ven (sin vacaciones,
  // que no se cargan) y de todas juntas
  const comparables = claves.filter((c) => c !== CONCEPTO_VACACIONES);
  const comparado = cargado
    ? Object.fromEntries(
        personas.map((e) => [
          e.usuario,
          comparables.reduce(
            (t, f) => ({
              cargado: t.cargado + (cargado[f]?.[e.usuario] || 0),
              planificado: t.planificado + (indice[f]?.[e.usuario] || 0),
            }),
            { cargado: 0, planificado: 0 }
          ),
        ])
      )
    : null;
  const comparadoTotal =
    comparado &&
    Object.values(comparado).reduce(
      (t, c) => ({ cargado: t.cargado + c.cargado, planificado: t.planificado + c.planificado }),
      { cargado: 0, planificado: 0 }
    );
  const conTotal = personas.length > 1;
  const columnas = personas.length + (conTotal ? 2 : 1);

  return (
    <div className="overflow-x-auto rounded-xl border border-salvia-900/10" onKeyDown={moverConIntro}>
      <table className="min-w-full border-collapse text-sm">
        <thead>
          <tr>
            {/* w-full: la columna de proyectos se queda el espacio sobrante y las de personas, lo justo */}
            <th className={`${CELDA} ${CABECERA} ${FIJA_IZQUIERDA} w-full text-left align-bottom`}>Proyecto</th>
            {personas.map((e) => (
              <CabeceraPersona key={e.usuario} empleado={e} dias={dias} esYo={e.usuario === yo} />
            ))}
            {conTotal && <th className={`${CELDA} ${CABECERA} text-right align-bottom`}>Total</th>}
          </tr>
        </thead>

        <tbody className="divide-y divide-salvia-900/10">
          {filas.length === 0 && (
            <tr>
              <td colSpan={columnas} className="bg-white px-3 py-5 text-sm text-salvia-950/50">
                {personas.length === 1 ? `${personas[0].nombre} no tiene` : "Estas personas no tienen"} proyectos esta
                semana{onQuitarFila ? ". Usa «Añadir proyecto» para empezar." : "."}
              </td>
            </tr>
          )}
          {filas.map((f) => (
            <FilaProyecto
              key={f.name}
              fila={f}
              personas={personas}
              indice={indice}
              total={totales.porFila[f.name]}
              totalEquipo={totalesEquipo[f.name] ?? 0}
              renderCelda={renderCelda}
              onQuitar={onQuitarFila && f.estado !== "Cerrado" ? () => onQuitarFila(f.name) : undefined}
              conTotal={conTotal}
              cargado={cargado}
            />
          ))}
          {conceptos.length > 0 && (
            <tr>
              <th
                colSpan={columnas}
                scope="colgroup"
                className="bg-salvia-100 px-3 py-1 text-left text-[0.7rem] font-semibold uppercase tracking-wider text-salvia-950/60"
              >
                Otras horas
              </th>
            </tr>
          )}
          {conceptos.map((c) => (
            <FilaConcepto
              key={c}
              concepto={c}
              personas={personas}
              indice={indice}
              total={totales.porFila[c]}
              renderCelda={renderCelda}
              conTotal={conTotal}
              cargado={cargado}
            />
          ))}
        </tbody>

        <tfoot className="border-t border-salvia-900/15 font-semibold">
          <tr>
            <th scope="row" className={`${CELDA} ${FIJA_IZQUIERDA} bg-salvia-100 text-left`}>
              Total de la semana
              {comparado && (
                <div className="text-[0.7rem] font-normal text-salvia-950/60">Cargadas / planificadas, sin vacaciones</div>
              )}
            </th>
            {personas.map((e) => (
              <td key={e.usuario} className={`${CELDA} bg-salvia-100 text-center`}>
                {comparado ? (
                  <ValorComparado barra negrita {...comparado[e.usuario]} />
                ) : (
                  <PiePersona total={totalesPersona[e.usuario] || 0} maximo={e.maximo} />
                )}
              </td>
            ))}
            {conTotal && (
              <td className={`${CELDA} bg-salvia-100 pr-6 text-right tabular-nums`}>
                {comparadoTotal ? <ValorComparado barra negrita {...comparadoTotal} /> : formatearTotalHoras(totales.general)}
              </td>
            )}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}