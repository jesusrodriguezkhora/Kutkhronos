import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { formatearEntero } from "../lib/formato";
import { MESES, capitalizar, desdeISO } from "./fechas";
import { COLOR_TIPO, TIPO_CIERRE, TIPO_VENTANA, mapaVentanas } from "./ventanas";

// Calendario de vacaciones en una franja continua de días: una fila por persona y una columna por día,
// con la fila de los meses arriba y la de disponibilidad (cuántos trabajan cada día) abajo.
//
// - Se abre con hoy a la vista (y la semana anterior) y se desplaza arrastrando con el ratón, con la
//   rueda o con los botones de semana; al acercarse a un extremo pide más meses (onCargarAntes /
//   onCargarDespues).
// - Estilo de las tablas de la app (cabecera salvia-900, nombre fijo a la izquierda). Colores:
//   fin de semana gris; festivo ámbar (con su nombre al pasar el ratón); vacaciones aceptadas verde
//   fuerte; pedidas (pendientes) verde claro con borde discontinuo; periodo que se está eligiendo ámbar.
// - Ventanas de vacaciones (ver ventanas.js): una barra de color en la cabecera de sus días y sus días
//   con fondo azul claro (ventana) o rosa (cierre obligatorio). Los días libres extra salen como festivo.
// - La fila de la persona de la sesión va la primera y resaltada.
// - Elegir días: pulsar el primero y el último en una fila (para un solo día, el mismo dos veces o
//   «solo este día» en el aviso) (la propia, para pedirlas; quien aprueba,
//   en la de cualquier otra persona, para ponérselas). Al pulsar el último se llama a
//   onElegirPeriodo({empleado, nombre, inicio, fin}).

const NOMBRES_DIA = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

const COLORES = {
  aceptada: "bg-salvia-600",
  pendiente: "border border-dashed border-salvia-700 bg-salvia-200",
  seleccion: "bg-amber-300",
  finDeSemana: "bg-salvia-950/[0.07]",
  festivo: "bg-amber-100",
};

const CABECERA = "bg-salvia-900 text-xs font-semibold uppercase tracking-wider text-salvia-200";

// Distancia (px) a un extremo a partir de la cual se piden más meses
const MARGEN_CARGA = 400;
// Días visibles antes de hoy al abrir
const DIAS_ANTES_DE_HOY = 7;

const noLaborable = (dia) => dia.fin_de_semana || dia.festivo;
const esLunes = (dia) => desdeISO(dia.fecha).getDay() === 1;

function tituloDia(dia, ventana) {
  const d = desdeISO(dia.fecha);
  let texto = `${NOMBRES_DIA[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}`;
  if (dia.festivo) texto += ` · Festivo: ${dia.festivo}`;
  if (ventana) texto += ` · ${ventana.tipo === TIPO_CIERRE ? "Cierre" : "Ventana"}: ${ventana.nombre}`;
  return texto;
}

// Saldo de una persona bajo su nombre (solo lo ve quien aprueba)
function textoSaldo(saldo) {
  if (!saldo) return null;
  const atrasados = saldo.atrasados ? ` + ${formatearEntero(saldo.atrasados)} de ${saldo.anio_atrasados}` : "";
  const acumulados = saldo.acumulados ? ` + ${formatearEntero(saldo.acumulados)} acum.` : "";
  const v = saldo.ventanas;
  const fuera = v?.activas ? ` · ${v.fuera}${v.maximo_fuera == null ? "" : `/${v.maximo_fuera}`} fuera` : "";
  return `Le quedan ${formatearEntero(saldo.restantes)} de ${saldo.anio}${atrasados}${acumulados}${fuera}`;
}

// Separador entre semanas y entre meses
function borde(dia) {
  if (dia.dia === 1) return "border-l-2 border-l-salvia-900/25";
  return esLunes(dia) ? "border-l border-l-salvia-900/10" : "";
}

const BOTON =
  "rounded-full border border-salvia-900/20 bg-white px-3 py-1 text-sm font-medium text-salvia-950/80 hover:border-salvia-900 hover:bg-salvia hover:text-salvia-950";

// Columna de los nombres: estrecha en pantallas pequeñas. El nombre del mes se queda fijo justo a su derecha.
const ANCHO_NOMBRES = "w-[8.5rem] min-w-[8.5rem] max-w-[8.5rem] sm:w-[13rem] sm:min-w-[13rem] sm:max-w-[13rem]";
const IZQUIERDA_MES = "left-[9rem] sm:left-[13.5rem]";

// Arrastrar con el ratón para desplazar la franja. Un arrastre no cuenta como clic en el día donde acaba.
function useArrastrar(ref) {
  const estado = useRef(null);
  const recienArrastrado = useRef(false);

  const onPointerDown = (e) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    estado.current = { x: e.clientX, scroll: ref.current.scrollLeft, movido: false };
  };
  useEffect(() => {
    const mover = (e) => {
      const s = estado.current;
      if (!s) return;
      const dx = e.clientX - s.x;
      if (Math.abs(dx) > 5) s.movido = true;
      if (s.movido) ref.current.scrollLeft = s.scroll - dx;
    };
    const soltar = () => {
      if (estado.current?.movido) recienArrastrado.current = true;
      estado.current = null;
    };
    window.addEventListener("pointermove", mover);
    window.addEventListener("pointerup", soltar);
    return () => {
      window.removeEventListener("pointermove", mover);
      window.removeEventListener("pointerup", soltar);
    };
  }, [ref]);
  const onClickCapture = (e) => {
    if (recienArrastrado.current) {
      recienArrastrado.current = false;
      e.stopPropagation();
      e.preventDefault();
    }
  };
  return { onPointerDown, onClickCapture };
}

export default function Calendario({
  datos,
  ventanas = [],
  cargando,
  onElegirPeriodo,
  onAbrirSolicitud,
  onCargarAntes,
  onCargarDespues,
  extra,
}) {
  const { dias, meses, personas, celdas, yo, hoy, puede_solicitar: puedeSolicitar, aprueba } = datos;
  const enVentana = mapaVentanas(ventanas);
  // Primer día elegido ({empleado, nombre, fecha}) y día bajo el ratón, para ver el periodo antes de pulsar
  const [inicio, setInicio] = useState(null);
  const [encima, setEncima] = useState(null);
  const contenedor = useRef(null);
  const arrastre = useArrastrar(contenedor);

  // --- Desplazamiento ---

  const columnaDe = (fecha) => contenedor.current?.querySelector(`th[data-fecha="${fecha}"]`);
  const anchoNombres = () => contenedor.current?.querySelector("th[data-nombres]")?.offsetWidth ?? 0;
  const anchoDia = () => contenedor.current?.querySelector("th[data-fecha]")?.offsetWidth ?? 32;

  const irAHoy = (suave = true) => {
    const col = columnaDe(hoy);
    if (!col) return;
    contenedor.current.scrollTo({
      left: col.offsetLeft - anchoNombres() - DIAS_ANTES_DE_HOY * anchoDia(),
      behavior: suave ? "smooth" : "auto",
    });
  };
  const moverSemanas = (n) => contenedor.current?.scrollBy({ left: n * 7 * anchoDia(), behavior: "smooth" });

  // Al abrir, con hoy a la vista
  const colocado = useRef(false);
  useLayoutEffect(() => {
    if (colocado.current) return;
    colocado.current = true;
    irAHoy(false);
  });

  // Si se añaden días por la izquierda, se mantiene a la vista lo que se estaba viendo
  const anterior = useRef({ primero: dias[0]?.fecha, ancho: 0 });
  useLayoutEffect(() => {
    const el = contenedor.current;
    if (anterior.current.primero && dias[0]?.fecha < anterior.current.primero) {
      el.scrollLeft += el.scrollWidth - anterior.current.ancho;
    }
    anterior.current = { primero: dias[0]?.fecha, ancho: el.scrollWidth };
  }, [dias]);

  const alDesplazar = () => {
    const el = contenedor.current;
    if (cargando) return;
    if (el.scrollLeft < MARGEN_CARGA) onCargarAntes();
    else if (el.scrollLeft + el.clientWidth > el.scrollWidth - MARGEN_CARGA) onCargarDespues();
  };

  // --- Elegir días ---

  // En la fila propia se piden (si tiene vacaciones); quien aprueba elige en la de cualquier otra persona
  const puedeElegirEn = (p) => p.activa && (p.usuario === yo ? puedeSolicitar : aprueba);
  // Quien pide, desde hoy; quien pone vacaciones a otro, también días pasados
  const elegible = (p, dia, celda) => !noLaborable(dia) && !celda && (p.usuario !== yo || dia.fecha >= hoy);

  const [desde, hasta] = inicio ? [inicio.fecha, encima ?? inicio.fecha].sort() : [null, null];

  // p: {usuario, nombre} o el propio `inicio` ({empleado, nombre}) para elegir solo el primer día
  const pulsar = (p, fecha) => {
    const usuario = p.usuario ?? p.empleado;
    if (!inicio || inicio.empleado !== usuario) {
      setInicio({ empleado: usuario, nombre: p.nombre, fecha });
      return;
    }
    const [a, b] = [inicio.fecha, fecha].sort();
    setInicio(null);
    setEncima(null);
    onElegirPeriodo({ empleado: usuario, nombre: p.nombre, inicio: a, fin: b });
  };

  // Disponibilidad: personas activas sin vacaciones aceptadas ese día (las pedidas aún cuentan como disponibles)
  const activas = personas.filter((p) => p.activa);
  const disponibles = (fecha) => activas.filter((p) => celdas[p.usuario]?.[fecha]?.estado !== "aceptada").length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={BOTON} onClick={() => moverSemanas(-1)} aria-label="Semana anterior">
          ‹<span className="hidden sm:inline"> Semana anterior</span>
        </button>
        <button type="button" className={BOTON} onClick={() => irAHoy()}>
          Hoy
        </button>
        <button type="button" className={BOTON} onClick={() => moverSemanas(1)} aria-label="Semana siguiente">
          <span className="hidden sm:inline">Semana siguiente </span>›
        </button>
        {/* Lo que pone la página a continuación (los grupos de personas) */}
        {extra && (
          <>
            <span className="mx-2 hidden h-6 w-px bg-salvia-900/15 sm:block" aria-hidden="true" />
            {extra}
          </>
        )}
        {cargando && <span className="text-xs text-salvia-950/50">Cargando…</span>}
      </div>

      {inicio && (
        <p role="status" className="rounded-lg border-l-4 border-amber-400 bg-amber-50 px-3 py-2 text-sm">
          {inicio.empleado === yo ? "Desde el" : `${inicio.nombre}: desde el`}{" "}
          <strong>
            {desdeISO(inicio.fecha).getDate()} de {MESES[desdeISO(inicio.fecha).getMonth()]}
          </strong>
          . Ahora pulsa el último día en la misma fila, o{" "}
          <button type="button" className="font-semibold underline" onClick={() => pulsar(inicio, inicio.fecha)}>
            {inicio.empleado === yo ? "pide solo este día" : "ponle solo este día"}
          </button>
          .{" "}
          <button type="button" className="font-semibold underline" onClick={() => setInicio(null)}>
            Cancelar
          </button>
        </p>
      )}

      <div
        ref={contenedor}
        onScroll={alDesplazar}
        onPointerDown={arrastre.onPointerDown}
        onClickCapture={arrastre.onClickCapture}
        className="cursor-grab select-none overflow-x-auto rounded-xl border border-salvia-900/10 bg-white shadow-sm active:cursor-grabbing"
      >
        <table className="border-collapse text-sm" onMouseLeave={() => setEncima(null)}>
          <thead>
            <tr>
              <th
                data-nombres
                scope="col"
                rowSpan={2}
                className={`${CABECERA} sticky left-0 z-20 ${ANCHO_NOMBRES} px-3 py-2 text-left align-bottom sm:px-4`}
              >
                Persona
              </th>
              {meses.map((m) => (
                <th
                  key={`${m.anio}-${m.mes}`}
                  scope="colgroup"
                  colSpan={m.dias}
                  className={`${CABECERA} border-l-2 border-l-white/20 px-2 pt-2 text-left normal-case tracking-normal`}
                >
                  {/* Fijo junto a los nombres mientras se ve algún día del mes */}
                  <span className={`sticky ${IZQUIERDA_MES} inline-block text-sm font-bold`}>
                    {capitalizar(MESES[m.mes - 1])} {m.anio}
                  </span>
                </th>
              ))}
            </tr>
            <tr>
              {dias.map((dia) => (
                <th
                  key={dia.fecha}
                  data-fecha={dia.fecha}
                  scope="col"
                  title={tituloDia(dia, enVentana[dia.fecha])}
                  className={`${CABECERA} min-w-[1.75rem] px-0.5 pb-1 pt-0 text-center sm:min-w-[2rem] ${borde(dia)} ${
                    dia.festivo ? "text-amber-200" : dia.fin_de_semana ? "text-salvia-200/50" : ""
                  }`}
                >
                  {/* Barra de la ventana o el cierre (vacía fuera de ellas, para que todas las cabeceras midan lo mismo) */}
                  <div className={`mb-1 h-1 ${enVentana[dia.fecha] ? COLOR_TIPO[enVentana[dia.fecha].tipo].marca : ""}`} />
                  <div className="text-[0.65rem] font-medium">{dia.inicial}</div>
                  <div
                    className={`mx-auto grid h-6 w-6 place-items-center rounded-full text-xs tabular-nums ${
                      dia.fecha === hoy ? "bg-salvia-200 font-bold text-salvia-950" : ""
                    }`}
                  >
                    {dia.dia}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-salvia-900/10">
            {personas.map((p) => {
              const soyYo = p.usuario === yo;
              const fondoFila = soyYo ? "bg-amber-50" : "bg-white";
              const saldo = aprueba ? textoSaldo(p.saldo) : null;
              const eligeAqui = puedeElegirEn(p);
              const filaEnCurso = inicio?.empleado === p.usuario;
              return (
                <tr key={p.usuario} className={fondoFila}>
                  <th
                    scope="row"
                    className={`sticky left-0 z-10 ${ANCHO_NOMBRES} px-3 py-1 text-left font-normal sm:px-4 ${fondoFila} ${
                      soyYo ? "border-l-4 border-amber-400" : ""
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span className={`truncate ${soyYo ? "font-semibold" : "font-medium"}`}>{p.nombre}</span>
                      {soyYo && (
                        <span className="rounded-full bg-amber-200 px-2 py-0.5 text-[0.65rem] font-semibold uppercase text-amber-900">
                          Tú
                        </span>
                      )}
                    </div>
                    {saldo && <div className="truncate text-xs text-salvia-950/50">{saldo}</div>}
                    {!p.activa && <div className="text-xs text-salvia-950/50">cuenta desactivada</div>}
                  </th>
                  {dias.map((dia) => {
                    const celda = celdas[p.usuario]?.[dia.fecha];
                    const sePuedeElegir = eligeAqui && elegible(p, dia, celda);
                    const marcada = filaEnCurso && sePuedeElegir && dia.fecha >= desde && dia.fecha <= hasta;
                    // Las pendientes se abren: las propias, para anularlas; las de otros, para revisarlas quien aprueba
                    const abre = celda?.estado === "pendiente" && (soyYo || aprueba);

                    const fondo = dia.festivo ? COLORES.festivo : dia.fin_de_semana ? COLORES.finDeSemana : "";
                    const marca = marcada
                      ? COLORES.seleccion
                      : celda?.estado === "aceptada"
                        ? COLORES.aceptada
                        : celda?.estado === "pendiente"
                          ? COLORES.pendiente
                          : "";
                    const estadoTexto =
                      celda?.estado === "aceptada"
                        ? " · Vacaciones"
                        : celda?.estado === "pendiente"
                          ? " · Vacaciones pedidas, pendientes de aceptar"
                          : "";
                    const ventana = enVentana[dia.fecha];
                    const titulo = `${p.nombre} · ${tituloDia(dia, ventana)}${estadoTexto}`;
                    const fondoDia = fondo || (ventana ? COLOR_TIPO[ventana.tipo].fondo : "");

                    const contenido = <span className={`block h-6 w-full rounded ${marca}`} />;
                    return (
                      <td key={dia.fecha} className={`px-0.5 py-0.5 ${fondoDia} ${borde(dia)}`} title={titulo}>
                        {sePuedeElegir || abre ? (
                          <button
                            type="button"
                            aria-label={titulo}
                            onClick={() => (abre ? onAbrirSolicitud(celda.solicitud) : pulsar(p, dia.fecha))}
                            onMouseEnter={() => setEncima(dia.fecha)}
                            className={`block w-full rounded ${
                              abre ? "cursor-pointer hover:opacity-80" : "cursor-pointer hover:bg-amber-200/60"
                            } focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400`}
                          >
                            {contenido}
                          </button>
                        ) : (
                          contenido
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-salvia-900/15 bg-salvia-50">
              <th
                scope="row"
                className="sticky left-0 z-10 bg-salvia-50 px-3 py-1.5 text-left text-xs font-semibold uppercase tracking-wider text-salvia-950/60 sm:px-4"
              >
                Disponibles
              </th>
              {dias.map((dia) => {
                if (noLaborable(dia)) {
                  return (
                    <td key={dia.fecha} className={`${dia.festivo ? COLORES.festivo : COLORES.finDeSemana} ${borde(dia)}`} />
                  );
                }
                const n = disponibles(dia.fecha);
                const color =
                  n < activas.length / 2 ? "text-red-700" : n < activas.length ? "text-amber-800" : "text-salvia-950/50";
                return (
                  <td
                    key={dia.fecha}
                    title={`${n} de ${activas.length} personas trabajan este día`}
                    className={`px-0.5 py-1.5 text-center text-xs font-semibold tabular-nums ${color} ${borde(dia)}`}
                  >
                    {n}
                  </td>
                );
              })}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

// Leyenda de los colores del calendario
export function Leyenda() {
  const elementos = [
    [COLORES.aceptada, "Aceptadas"],
    [COLORES.pendiente, "Pendientes de aceptar"],
    [COLORES.festivo, "Festivo o día libre"],
    [COLORES.finDeSemana, "Fin de semana"],
    [`${COLOR_TIPO[TIPO_VENTANA].fondo} border-t-4 border-t-sky-400`, "Ventana"],
    [`${COLOR_TIPO[TIPO_CIERRE].fondo} border-t-4 border-t-rose-500`, "Cierre obligatorio"],
  ];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-salvia-950/70">
      {elementos.map(([color, texto]) => (
        <li key={texto} className="flex items-center gap-1.5">
          <span className={`inline-block h-3.5 w-5 rounded ${color}`} />
          {texto}
        </li>
      ))}
      <li>
        <span className="font-semibold text-salvia-950">Disponibles:</span> personas que trabajan ese día
      </li>
    </ul>
  );
}
