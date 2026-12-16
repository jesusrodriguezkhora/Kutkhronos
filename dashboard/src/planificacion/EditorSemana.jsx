import { useEffect, useState } from "react";
import { useFrappePostCall } from "frappe-react-sdk";
import TablaPlanificacion from "./TablaPlanificacion";
import PanelEquipo from "./PanelEquipo";
import BuscadorProyecto from "./BuscadorProyecto";
import { BarraSemana } from "./NavegadorSemana";
import CampoHoras from "./CampoHoras";
import PopupDias from "./PopupDias";
import PopupComentario from "./PopupComentario";
import BotonComentario, { HuecoComentario } from "./BotonComentario";
import { LeyendaComparado, SelectorAlcance, ValorComparado } from "./Comparado";
import {
  aplanarCeldas,
  calcularTotales,
  esMediaHora,
  formatearHoras,
  indexarCeldas,
  superaMaximo,
  sumarDiasISO,
  totalesDiarios,
  CONCEPTO_VACACIONES,
} from "./calculo";
import { formatearFecha } from "../lib/formato";
import { mensajeDeError } from "../lib/errores";

// "2026-10-21 10:37:00.123" -> "21/10/2026 a las 10:37"
function fechaYHora(valor) {
  const [fecha, hora] = valor.split(" ");
  return `${formatearFecha(fecha)} a las ${hora.slice(0, 5)}`;
}

// filas: proyectos con horas en la semana; indice: horas de proyectos; diario: vacaciones por día
function estadoInicial(info) {
  return { filas: info.filas, ...indexarCeldas(info.celdas) };
}

// Lo que se guardaría, en un orden estable: para saber si hay cambios. Las filas no cuentan: un
// proyecto recién añadido y todavía sin horas no es un cambio.
function resumen(estado) {
  return JSON.stringify(
    aplanarCeldas(estado.indice, estado.semanal, estado.diario, estado.comentarios)
      .map((c) => `${c.concepto}|${c.proyecto ?? ""}|${c.empleado}|${c.fecha ?? ""}|${c.horas}|${c.comentario ?? ""}`)
      .sort()
  );
}

// Lo cargado de la semana ({fila: {usuario: horas}}). Solo llega cuando la carga de la semana ya se ha
// cerrado (el martes de la semana siguiente); hasta entonces, null.
function indexarCargado(cargado) {
  if (!cargado) return null;
  const indice = {};
  for (const c of cargado.celdas) indice[c.fila] = { ...indice[c.fila], [c.empleado]: c.horas };
  return indice;
}

// Celda de vacaciones: muestra el total de la semana y abre el detalle por día
function BotonDias({ horas, editable, onAbrir, etiqueta }) {
  if (!horas && !editable) return "";
  return (
    <button
      type="button"
      onClick={onAbrir}
      aria-label={etiqueta}
      className="inline-flex w-16 items-center justify-center gap-1 rounded-lg border border-salvia-900/15 bg-white px-1 py-1 tabular-nums hover:border-salvia-900 hover:bg-salvia"
    >
      {horas ? formatearHoras(horas) : <span className="text-salvia-950/40">Días</span>}
      <span aria-hidden="true" className="text-xs text-salvia-950/50">
        ▾
      </span>
    </button>
  );
}

function Avisos({ semana }) {
  if (!semana.festivos.length && !semana.sin_calendario.length) return null;
  return (
    <div className="space-y-2 text-sm">
      {semana.festivos.length > 0 && (
        <p className="text-salvia-950/70">
          ★ {semana.festivos.map((f) => `${formatearFecha(f.fecha)} · ${f.descripcion}`).join(" — ")}. Esta semana
          tiene {semana.dias_laborables} días laborables.
        </p>
      )}
      {semana.sin_calendario.length > 0 && (
        <p className="rounded-lg border-l-4 border-red-300 bg-red-50 px-3 py-2 text-red-700">
          Todavía no hay calendario de festivos para {semana.sin_calendario.join(" y ")}: los máximos no descuentan
          festivos.
        </p>
      )}
    </div>
  );
}

const BOTON_SECUNDARIO =
  "rounded-lg border border-salvia-900/30 bg-white px-3 py-1.5 text-sm font-medium text-salvia-950/80 hover:border-salvia-900 hover:bg-salvia hover:text-salvia-950 disabled:cursor-not-allowed disabled:opacity-40";
const BOTON_PRINCIPAL =
  "rounded-lg bg-salvia-900 px-5 py-1.5 text-sm font-semibold text-salvia-200 shadow-sm hover:bg-salvia hover:text-salvia-950 disabled:cursor-not-allowed disabled:opacity-40";

const lista = (nombres) =>
  nombres.length > 1 ? `${nombres.slice(0, -1).join(", ")} y ${nombres[nombres.length - 1]}` : nombres[0];

// Semana con su edición: la barra fija (semana y Guardar), el equipo a la izquierda (también filtro)
// y la tabla de las personas elegidas. Se monta de nuevo (key) al cambiar de semana o tras guardar.
export default function EditorSemana({
  info,
  lunes,
  navegador,
  comparacion,
  seleccion,
  onSeleccion,
  onGuardado,
  onCambiosPendientes,
}) {
  const conceptos = info.conceptos;
  const editable = info.semana.editable && info.puede_editar;

  const [estado, setEstado] = useState(() => estadoInicial(info));
  // Proyectos añadidos con el buscador: se ven aunque todavía no tengan horas
  const [anadidas, setAnadidas] = useState([]);
  // Proyecto recién añadido ({fila}): su primera casilla recibe el foco
  const [enfocar, setEnfocar] = useState(null);
  const [error, setError] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [popup, setPopup] = useState(null); // { concepto, empleado } del detalle por día abierto
  const [popupComentario, setPopupComentario] = useState(null); // { fila, empleado } del comentario abierto
  // «Cargado vs planificado» en una semana con la carga cerrada: cada celda muestra cargadas / planificadas
  const cargado = comparacion === "cargado" ? indexarCargado(info.cargado) : null;
  // Al comparar, CEO y Administración empiezan viendo todos los proyectos; el resto, los suyos
  const [soloMios, setSoloMios] = useState(!info.vista_completa);
  const { call: llamarGuardar, loading: guardando } = useFrappePostCall("prototipo.api.planificacion.guardar_semana");
  const { call: llamarCopiar, loading: copiando } = useFrappePostCall(
    "prototipo.api.planificacion.copiar_semana_anterior"
  );

  const hayCambios = resumen(estado) !== resumen(estadoInicial(info));

  useEffect(() => {
    onCambiosPendientes(hayCambios);
  }, [hayCambios, onCambiosPendientes]);

  useEffect(() => {
    if (enfocar) document.querySelector(`input[data-fila="${CSS.escape(enfocar.fila)}"]`)?.focus();
  }, [enfocar]);

  // Avisar si se cierra o recarga la pestaña con cambios sin guardar
  useEffect(() => {
    if (!hayCambios) return;
    const alSalir = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", alSalir);
    return () => window.removeEventListener("beforeunload", alSalir);
  }, [hayCambios]);

  const personas = info.empleados.filter((e) => seleccion.includes(e.usuario));

  // --- Cambios en la tabla ---

  const cambiarCelda = (fila, empleado, horas) =>
    setEstado((e) => ({ ...e, indice: { ...e.indice, [fila]: { ...e.indice[fila], [empleado]: horas } } }));

  const cambiarSemanal = (concepto, empleado, horas) =>
    setEstado((e) => ({ ...e, semanal: { ...e.semanal, [concepto]: { ...e.semanal[concepto], [empleado]: horas } } }));

  const aplicarDias = (concepto, empleado, dias) => {
    setEstado((e) => ({ ...e, diario: { ...e.diario, [concepto]: { ...e.diario[concepto], [empleado]: dias } } }));
    setPopup(null);
  };

  const aplicarComentario = (fila, empleado, texto) => {
    setEstado((e) => ({
      ...e,
      comentarios: { ...e.comentarios, [fila]: { ...e.comentarios[fila], [empleado]: texto || undefined } },
    }));
    setPopupComentario(null);
  };

  // Horas de una celda de proyecto o de concepto semanal
  const horasDe = (fila, empleado) => (estado.indice[fila] ?? estado.semanal[fila])?.[empleado] || 0;

  const anadirProyecto = (proyecto) => {
    setEstado((e) => (e.filas.some((f) => f.name === proyecto.name) ? e : { ...e, filas: [...e.filas, proyecto] }));
    setAnadidas((a) => [...a, proyecto.name]);
    setEnfocar({ fila: proyecto.name });
  };

  // Quitar un proyecto a las personas de la tabla (las demás conservan sus horas)
  const quitarProyecto = (fila) => {
    const conHoras = personas.filter((p) => horasDe(fila, p.usuario) || estado.comentarios[fila]?.[p.usuario]);
    if (conHoras.length && !window.confirm(`Se borrarán las horas de ${lista(conHoras.map((p) => p.nombre))} en ${fila}. ¿Continuar?`)) {
      return;
    }
    const sinElegidas = (porEmpleado = {}) =>
      Object.fromEntries(Object.entries(porEmpleado).filter(([usuario]) => !seleccion.includes(usuario)));
    setEstado((e) => ({
      ...e,
      indice: { ...e.indice, [fila]: sinElegidas(e.indice[fila]) },
      comentarios: { ...e.comentarios, [fila]: sinElegidas(e.comentarios[fila]) },
    }));
    setAnadidas((a) => a.filter((f) => f !== fila));
  };

  // Vacaciones: solo Administración. El resto de filas, cualquier rol de gestión. Las semanas cerradas no se
  // editan, ni las filas de proyectos cerrados (se ven, pero sus horas ya no cambian).
  const cerrados = new Set(estado.filas.filter((f) => f.estado === "Cerrado").map((f) => f.name));
  const puedeEditar = (fila) =>
    editable && !cerrados.has(fila) && (fila !== CONCEPTO_VACACIONES || info.puede_editar_vacaciones);

  const renderCelda = (fila, empleado, horas) => {
    if (fila === CONCEPTO_VACACIONES) {
      // Mismo hueco que el bocadillo de las demás celdas, para que la columna quede alineada
      return (
        <div className="inline-flex items-center gap-1">
          <BotonDias
            horas={horas}
            editable={puedeEditar(fila)}
            onAbrir={() => setPopup({ concepto: fila, empleado })}
            etiqueta={`${fila} de ${empleado.nombre}: detalle por día`}
          />
          <HuecoComentario />
        </div>
      );
    }

    const editableCelda = puedeEditar(fila);
    const comentario = estado.comentarios[fila]?.[empleado.usuario];
    // Semana con la carga cerrada: cargadas / planificadas (y el comentario, si lo hubo)
    if (cargado) {
      return (
        <div className="inline-flex items-center gap-5">
          <ValorComparado cargado={cargado[fila]?.[empleado.usuario] || 0} planificado={horas} />
          {comentario ? (
            <BotonComentario
              tieneComentario
              onClick={() => setPopupComentario({ fila, empleado })}
              etiqueta={`Comentario de ${empleado.nombre} en ${fila}`}
            />
          ) : (
            <HuecoComentario />
          )}
        </div>
      );
    }
    // Editable: con horas (o con un comentario que haya que borrar). Solo lectura: si hay comentario.
    const conBocadillo = editableCelda ? horas > 0 || !!comentario : !!comentario;
    const cambiar = conceptos.includes(fila) ? cambiarSemanal : cambiarCelda;

    return (
      <div className="inline-flex items-center gap-1">
        {editableCelda ? (
          <CampoHoras
            valor={horas}
            onChange={(h) => cambiar(fila, empleado.usuario, h)}
            etiqueta={`Horas de ${empleado.nombre} en ${fila}`}
            data-columna={empleado.usuario}
            data-fila={fila}
          />
        ) : (
          <span className="inline-block w-16">{formatearHoras(horas)}</span>
        )}
        {conBocadillo ? (
          <BotonComentario
            tieneComentario={!!comentario}
            onClick={() => setPopupComentario({ fila, empleado })}
            etiqueta={`Comentario de ${empleado.nombre} en ${fila}`}
          />
        ) : (
          <HuecoComentario />
        )}
      </div>
    );
  };

  // --- Totales y lo que impide guardar (el servidor lo vuelve a comprobar) ---

  const indiceTabla = { ...estado.indice, ...estado.semanal, ...totalesDiarios(estado.diario) };
  const claves = [...estado.filas.map((f) => f.name), ...conceptos];
  const totales = calcularTotales(indiceTabla, claves, info.empleados);
  const excedidos = info.empleados.filter((e) => superaMaximo(totales.porEmpleado[e.usuario], e.maximo));
  const horasInvalidas = [...Object.values(estado.indice), ...Object.values(estado.semanal)].some((porEmpleado) =>
    Object.values(porEmpleado).some((h) => h < 0 || !esMediaHora(h))
  );
  const comentariosSinHoras = Object.entries(estado.comentarios).some(([fila, porEmpleado]) =>
    Object.entries(porEmpleado).some(([empleado, texto]) => texto && !horasDe(fila, empleado))
  );

  // Proyectos que se ven: los que tienen horas (o comentario) de alguna persona elegida y los añadidos.
  // Con la carga cerrada, también los que tienen horas cargadas sin planificar y, con «Mis proyectos»,
  // solo los que coordina.
  const sinPlanificar = cargado ? info.cargado.filas.filter((f) => !estado.filas.some((g) => g.name === f.name)) : [];
  const visibles = [...estado.filas, ...sinPlanificar].filter(
    (f) =>
      (anadidas.includes(f.name) ||
        personas.some(
          (p) => estado.indice[f.name]?.[p.usuario] || estado.comentarios[f.name]?.[p.usuario] || cargado?.[f.name]?.[p.usuario]
        )) &&
      !(cargado && soloMios && !info.mis_proyectos.includes(f.name))
  );

  // --- Acciones ---

  const copiarSemanaAnterior = async () => {
    const hayHorasDeProyectos = Object.values(estado.indice).some((porEmpleado) => Object.values(porEmpleado).some(Boolean));
    if (
      hayHorasDeProyectos &&
      !window.confirm("Se sustituirán las horas de proyectos de esta semana (de todo el equipo) por las de la semana anterior. ¿Continuar?")
    ) {
      return;
    }
    setError(null);
    setAviso(null);
    try {
      const copia = (await llamarCopiar({ lunes })).message;
      setEstado((e) => {
        // Se sustituyen las horas y los comentarios de proyectos. Vacaciones, formación, comercial e interno se mantienen.
        const indice = {};
        for (const c of copia.celdas) {
          indice[c.proyecto] = { ...indice[c.proyecto], [c.empleado]: c.horas };
        }
        const nuevas = copia.filas.filter((f) => !e.filas.some((g) => g.name === f.name));
        // Los comentarios de proyectos se van con sus horas; los de comercial, interno y formación se quedan
        const comentarios = Object.fromEntries(Object.entries(e.comentarios).filter(([fila]) => conceptos.includes(fila)));
        return { ...e, filas: [...e.filas, ...nuevas], indice, comentarios };
      });
      if (copia.proyectos_omitidos.length) {
        setAviso(`No se han copiado ${copia.proyectos_omitidos.join(", ")}: ya no están aceptados.`);
      }
    } catch (err) {
      setError(mensajeDeError(err));
    }
  };

  const guardar = async () => {
    setError(null);
    setAviso(null);
    try {
      const respuesta = await llamarGuardar({
        lunes,
        // Solo los proyectos con horas de alguien: los añadidos y sin horas no se guardan
        filas: estado.filas
          .map((f) => f.name)
          .filter((fila) => Object.values(estado.indice[fila] ?? {}).some(Boolean)),
        celdas: aplanarCeldas(estado.indice, estado.semanal, estado.diario, estado.comentarios),
        modificado: info.modificado,
      });
      onGuardado(respuesta.message);
    } catch (err) {
      setError(mensajeDeError(err));
    }
  };

  const descartar = () => {
    setEstado(estadoInicial(info));
    setAnadidas([]);
    setError(null);
    setAviso(null);
  };

  // Superar el máximo no impide guardar (puede haber un conflicto entre coordinadores): solo se avisa
  let motivoNoGuardar;
  if (horasInvalidas) motivoNoGuardar = "Hay horas que no son medias horas";
  else if (comentariosSinHoras) motivoNoGuardar = "Hay celdas con comentario y sin horas: borra antes el comentario";

  const yoEnPlantilla = info.empleados.some((e) => e.usuario === info.yo);

  return (
    <>
      <BarraSemana navegador={navegador}>
        {hayCambios && (
          <span role="status" className="rounded-full bg-red-50 px-3 py-1 text-xs font-medium text-red-700 ring-1 ring-red-200">
            Cambios sin guardar
          </span>
        )}
        {!editable && (
          <span className="rounded-full bg-salvia-900/10 px-3 py-1 text-xs font-medium text-salvia-950/70">
            Semana cerrada · solo lectura{cargado ? " · cargadas / planificadas" : ""}
          </span>
        )}
        {editable && info.hay_semana_anterior && (
          <button type="button" onClick={copiarSemanaAnterior} disabled={copiando} className={BOTON_SECUNDARIO}>
            {copiando ? "Copiando…" : "Copiar semana anterior"}
          </button>
        )}
        {personas.length > 0 && (
          <button
            type="button"
            onClick={() => onSeleccion([])}
            title="Quitar a todas las personas de la tabla (no borra horas)"
            className={BOTON_SECUNDARIO}
          >
            Quitar selección ({personas.length})
          </button>
        )}
        {editable && hayCambios && (
          <button type="button" onClick={descartar} className={BOTON_SECUNDARIO}>
            Descartar
          </button>
        )}
        {editable && (
          <button
            type="button"
            onClick={guardar}
            disabled={!hayCambios || guardando || !!motivoNoGuardar}
            title={motivoNoGuardar}
            className={BOTON_PRINCIPAL}
          >
            {guardando ? "Guardando…" : "Guardar"}
          </button>
        )}
      </BarraSemana>

      <Avisos semana={info.semana} />

      {excedidos.length > 0 && (
        <p className="rounded-lg border-l-4 border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700">
          Por encima de su máximo:{" "}
          {excedidos.map((e, i) => (
            <span key={e.usuario}>
              {i > 0 && ", "}
              <button type="button" onClick={() => onSeleccion([e.usuario])} className="font-semibold underline hover:no-underline">
                {e.nombre}
              </button>
            </span>
          ))}
          .{" "}
          {editable
            ? "Se puede guardar, pero es un conflicto de planificación: resolvedlo antes de que se cierre la semana. Si no, la persona verá todas sus horas planificadas, aunque solo podrá cargar su jornada."
            : "La semana se cerró con este conflicto sin resolver."}
        </p>
      )}
      {aviso && <p className="text-sm text-salvia-950/70">{aviso}</p>}
      {error && (
        <p className="whitespace-pre-line rounded-lg border-l-4 border-salvia-900 bg-salvia-100 px-3 py-2 text-sm text-salvia-950">
          {error}
        </p>
      )}

      {info.empleados.length === 0 ? (
        <p className="rounded-xl border border-salvia-900/10 bg-white px-4 py-6 text-sm text-salvia-950/50">
          No hay nadie en la plantilla: hacen falta empleados o coordinadores activos con horas semanales.
        </p>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
          <PanelEquipo
            empleados={info.empleados}
            totales={totales.porEmpleado}
            seleccion={seleccion}
            yo={info.yo}
            onChange={onSeleccion}
          />

          <div className="min-w-0 space-y-3">
            {personas.length === 0 ? (
              <div className="rounded-xl border border-dashed border-salvia-900/20 bg-white px-6 py-10 text-center">
                <p className="font-semibold">¿A quién quieres planificar?</p>
                <p className="mx-auto mt-1 max-w-md text-sm text-salvia-950/60">
                  Elige en el equipo: cada persona que pulses se añade a la tabla, así puedes planificar a varias
                  a la vez. Si la vuelves a pulsar, se quita.
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  {yoEnPlantilla && (
                    <button type="button" onClick={() => onSeleccion([info.yo])} className={BOTON_SECUNDARIO}>
                      Mi semana
                    </button>
                  )}
                  <button type="button" onClick={() => onSeleccion(info.empleados.map((e) => e.usuario))} className={BOTON_SECUNDARIO}>
                    Todo el equipo
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm text-salvia-950/60">
                    {visibles.length === 1 ? "1 proyecto" : `${visibles.length} proyectos`} ·{" "}
                    {personas.length === 1 ? personas[0].nombre : `${personas.length} personas`}
                    {editable && <span className="hidden text-salvia-950/40 md:inline"> · Intro baja a la casilla de abajo</span>}
                  </p>
                  {editable && <BuscadorProyecto excluir={visibles.map((f) => f.name)} onElegir={anadirProyecto} />}
                  {cargado && <SelectorAlcance soloMios={soloMios} onCambiar={setSoloMios} />}
                </div>
                <TablaPlanificacion
                  filas={visibles}
                  conceptos={cargado && soloMios ? [] : conceptos}
                  personas={personas}
                  indice={indiceTabla}
                  totalesEquipo={totales.porFila}
                  totalesPersona={totales.porEmpleado}
                  renderCelda={renderCelda}
                  onQuitarFila={editable ? quitarProyecto : undefined}
                  dias={info.semana.dias}
                  yo={info.yo}
                  cargado={cargado}
                />
                {cargado && (
                  <LeyendaComparado conBarra>
                    {soloMios && <span>· Solo los proyectos que coordinas.</span>}
                  </LeyendaComparado>
                )}
              </>
            )}

            {comparacion === "cargado" && !info.cargado && (
              <p className="rounded-lg bg-salvia-900/5 px-3 py-2 text-sm text-salvia-950/70">
                Las horas cargadas de esta semana se verán cuando se cierre su carga, el{" "}
                {formatearFecha(sumarDiasISO(lunes, 8))}. Mientras, la tabla muestra lo planificado.
              </p>
            )}
            <p className="text-xs text-salvia-950/50">
              {info.modificado
                ? `Última edición el ${fechaYHora(info.modificado)} por ${info.modificado_por}.`
                : info.semana.editable
                  ? "Esta semana todavía no se ha planificado."
                  : "Esta semana no se planificó."}
            </p>
          </div>
        </div>
      )}

      {popup && (
        <PopupDias
          concepto={popup.concepto}
          empleado={popup.empleado}
          dias={info.semana.dias}
          valores={estado.diario[popup.concepto]?.[popup.empleado.usuario] ?? {}}
          editable={puedeEditar(popup.concepto)}
          onAplicar={(dias) => aplicarDias(popup.concepto, popup.empleado.usuario, dias)}
          onCerrar={() => setPopup(null)}
        />
      )}
      {popupComentario && (
        <PopupComentario
          titulo={popupComentario.fila}
          subtitulo={popupComentario.empleado.nombre}
          valor={estado.comentarios[popupComentario.fila]?.[popupComentario.empleado.usuario]}
          editable={puedeEditar(popupComentario.fila)}
          onAplicar={(texto) => aplicarComentario(popupComentario.fila, popupComentario.empleado.usuario, texto)}
          onCerrar={() => setPopupComentario(null)}
        />
      )}
    </>
  );
}
