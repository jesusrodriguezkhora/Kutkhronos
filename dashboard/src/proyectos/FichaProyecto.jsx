import { useEffect, useState } from "react";
import { useFrappeCreateDoc, useFrappePostCall } from "frappe-react-sdk";
import {
  ESTADOS,
  ESTADOS_CON_FEE,
  TIPOS_CON_FEE,
  ESTADO_ACEPTADO,
  ESTADO_CERRADO,
  ESTADO_RECHAZADO,
  nombreDe,
} from "./opciones";
import { usePerfil } from "../hooks/usePerfil";
import { CambiarTipo, ReabrirProyecto } from "./AccionesProyecto";
import { BOTON_CANCELAR, BOTON_PRINCIPAL } from "../lib/estilos";
import { mensajeDeError } from "../lib/errores";
import { formatearImporte } from "../lib/formato";
import Propuesta from "./Propuesta";
import DetalleProyecto from "./ficha/DetalleProyecto";
import FormularioProyecto from "./ficha/FormularioProyecto";
import { camposQueFaltan, valoresIniciales, valoresParaGuardar } from "./ficha/datosProyecto";
import { PestanasFicha } from "./ficha/piezas";
// Lo que cuenta la pestaña Fee Estimate mientras no se toque
const FEE_SIN_CAMBIOS = { hayCambios: false, datos: null, bloqueo: null };

// Modos según las props:
//   - detalle de un proyecto: con proyecto (empieza en modo detalle; botón Editar),
//     o directamente en edición con editarAlAbrir (botón Editar de la tabla)
//   - nuevo proyecto:         sin proyecto ni acuerdoMarco (empieza en edición)
//   - nuevo contrato basado:  con acuerdoMarco (empieza en edición)
// Un solo «Guardar» para toda la ficha: «Editar» desbloquea a la vez Datos y Fee Estimate, y al guardar se
// guardan los dos juntos, todo o nada (prototipo.api.proyectos.guardar_ficha). Solo se puede guardar si
// algo ha cambiado. Al guardar se llama a onGuardado(código, pestaña): la lista se recarga y la ficha
// sigue abierta con lo guardado (un proyecto nuevo se abre ya creado, para preparar su fee).
export default function FichaProyecto({
  proyecto,
  acuerdoMarco,
  editarAlAbrir = false,
  pestanaInicial = "datos",
  onCerrar,
  onGuardado,
}) {
  const esNuevo = !proyecto;
  const esNuevoBasado = esNuevo && !!acuerdoMarco;
  const esBasado = esNuevoBasado || !!proyecto?.acuerdo_marco;
  // Un acuerdo marco con contratos basados no puede dejar de serlo (mismo criterio que proyecto.py)
  const numBasados = proyecto?.contratos_basados?.length ?? 0;
  const tipoBloqueado = esBasado || numBasados > 0;
  // Un proyecto cerrado solo se consulta: no se edita (ni su fee). CEO y Administración lo pueden reabrir.
  const cerrado = proyecto?.estado === ESTADO_CERRADO;
  const perfil = usePerfil();
  const puedeReabrir = (perfil?.roles ?? []).some((r) => r === "CEO" || r === "Administracion");
  const [cambiandoTipo, setCambiandoTipo] = useState(false);
  const [reabriendo, setReabriendo] = useState(false);

  const [editando, setEditando] = useState(esNuevo || (editarAlAbrir && proyecto?.estado !== ESTADO_CERRADO));
  const [datos, setDatos] = useState(() => valoresIniciales(proyecto, acuerdoMarco));
  const [error, setError] = useState(null);
  const [pestana, setPestana] = useState(pestanaInicial);
  // Lo que cuenta la pestaña Fee Estimate ({hayCambios, datos, bloqueo}). Al descartar, se monta de nuevo.
  const [fee, setFee] = useState(FEE_SIN_CAMBIOS);
  const [reinicioFee, setReinicioFee] = useState(0);

  const { createDoc, loading: creando } = useFrappeCreateDoc();
  const { call: llamarGuardarFicha, loading: actualizando } = useFrappePostCall("prototipo.api.proyectos.guardar_ficha");
  const guardando = creando || actualizando;

  // El motivo de rechazo solo existe en Rechazado. Es obligatorio al pasar a Rechazado (o si ya tenía
  // uno); los que ya estaban rechazados sin motivo se pueden seguir editando (mismo criterio que el servidor).
  const esRechazado = datos.estado === ESTADO_RECHAZADO;
  const motivoObligatorio =
    esRechazado && (esNuevo || proyecto.estado !== ESTADO_RECHAZADO || !!proyecto.motivo_rechazo);
  const faltaMotivo = motivoObligatorio && !datos.motivo_rechazo.trim();

  // Un proyecto nuevo que necesita fee no puede nacer aceptado (su fee aún no existe)
  const exigeFee = TIPOS_CON_FEE.includes(datos.tipo);
  // Cerrado: solo desde Aceptado (un proyecto nuevo nunca nace cerrado)
  const estadosPosibles = ESTADOS.filter(
    (e) =>
      !(esNuevo && exigeFee && ESTADOS_CON_FEE.includes(e)) &&
      (e !== ESTADO_CERRADO || proyecto?.estado === ESTADO_ACEPTADO)
  );
  const vaACerrar = !esNuevo && datos.estado === ESTADO_CERRADO && proyecto.estado !== ESTADO_CERRADO;

  // Aceptado (el guardado o el elegido en Datos): los honorarios del fee de cada año son su importe (el
  // servidor los iguala al guardar y cada vez que cambie el importe); horas y costes se siguen editando
  const honorariosFijos = !esNuevo && exigeFee && ESTADOS_CON_FEE.includes(datos.estado);
  const avisoFee = cerrado
    ? "Proyecto cerrado: el fee estimate se puede consultar, pero no modificar."
    : honorariosFijos
      ? proyecto.estado === datos.estado
        ? "Proyecto aceptado: los honorarios de cada año son su importe y cambian con él. "
        : "Al guardar, el proyecto pasa a aceptado: los honorarios de cada año pasarán a ser su importe."
      : null;

  const hayCambios =
    JSON.stringify(datos) !== JSON.stringify(valoresIniciales(proyecto, acuerdoMarco));

  // Cambios de la ficha entera (los datos solo cuentan en edición)
  const datosCambiados = editando && hayCambios;
  const hayCambiosFicha = datosCambiados || fee.hayCambios;

  const cerrar = () => {
    if (hayCambiosFicha && !window.confirm("Hay cambios sin guardar. ¿Descartarlos?")) {
      return;
    }
    onCerrar();
  };

  const empezarEdicion = () => {
    if (cerrado) return;
    setDatos(valoresIniciales(proyecto));
    setError(null);
    setEditando(true);
  };

  // Cancelar descarta los cambios de las dos pestañas
  const cancelarEdicion = () => {
    // Si se abrió para editar, cancelar cierra la ficha en vez de pasar al detalle
    if (esNuevo || editarAlAbrir) return cerrar();
    setDatos(valoresIniciales(proyecto));
    setFee(FEE_SIN_CAMBIOS);
    setReinicioFee((n) => n + 1);
    setError(null);
    setEditando(false);
  };

  // Cerrar con Escape
  useEffect(() => {
    // Con una ventana encima (cambiar tipo, reabrir), Escape cierra solo esa
    const alPulsar = (e) => e.key === "Escape" && !cambiandoTipo && !reabriendo && cerrar();
    document.addEventListener("keydown", alPulsar);
    return () => document.removeEventListener("keydown", alPulsar);
  });

  const guardar = async (e) => {
    e.preventDefault();
    setError(null);
    if (
      datosCambiados &&
      vaACerrar &&
      !window.confirm(
        `Vas a cerrar el proyecto ${proyecto.name}.\n\nUn proyecto cerrado ya no admite cambios, ni horas imputadas ni ` +
          "planificadas, ni gastos (sí facturas y su plan de facturación). Seguirá en los históricos e indicadores. " +
          "Solo CEO o Administración pueden reabrirlo.\n\n¿Cerrar el proyecto?"
      )
    ) {
      return;
    }

    const valores = valoresParaGuardar(datos, { esNuevo, esBasado });

    try {
      if (esNuevo) {
        const creado = await createDoc("Proyecto", {
          ...valores,
          tipo: datos.tipo,
          ...(esNuevoBasado && { acuerdo_marco: acuerdoMarco.name }),
        });
        onGuardado(creado.name, "datos");
      } else {
        // Datos y fee juntos: si falla uno, no se guarda ninguno
        await llamarGuardarFicha({
          proyecto: proyecto.name,
          datos: datosCambiados ? valores : null,
          fee: fee.hayCambios ? fee.datos : null,
        });
        onGuardado(proyecto.name, pestana);
      }
    } catch (err) {
      setError(mensajeDeError(err));
    }
  };

  // --- Cabecera ---
  let titulo = "Nuevo proyecto";
  if (esNuevoBasado) titulo = `Nuevo contrato basado de ${acuerdoMarco.name}`;
  else if (!esNuevo) titulo = proyecto.name;

  const subtitulo = esNuevo
    ? null
    : [nombreDe(proyecto), editando ? "Editando" : proyecto.tipo].filter(Boolean).join(" · ");
  // Campos obligatorios para guardar (mismo criterio que el servidor: Proyecto.validar_obligatorios)
  const faltan = camposQueFaltan(datos);
  // Solo con algo cambiado; los obligatorios de los datos, si se guardan los datos
  const datosValidos = faltan.length === 0 && !faltaMotivo;
  const puedeGuardar = !guardando && hayCambiosFicha && (!datosCambiados || datosValidos) && !fee.bloqueo;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-salvia-900/60 p-4"
      onMouseDown={(e) => e.target === e.currentTarget && cerrar()}
    >
      <form
        onSubmit={guardar}
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between bg-salvia-900 px-6 py-4">
          <div>
            <h2 className="font-mono text-lg font-bold text-salvia-200">{titulo}</h2>
            {subtitulo && <p className="text-xs text-white/60">{subtitulo}</p>}
          </div>
          <button
            type="button"
            onClick={cerrar}
            aria-label="Cerrar"
            className="grid h-8 w-8 place-items-center rounded-lg text-white/60 hover:bg-salvia hover:text-salvia-950"
          >
            ×
          </button>
        </div>

         <PestanasFicha activa={pestana} onCambiar={setPestana} propuestaDisponible={!esNuevo} />

        {/* Pestaña Datos: lo que ya había (detalle o edición del proyecto) */}
        {pestana === "datos" && (
          <>
            {esNuevoBasado && (
              <div className="flex items-center justify-between border-b border-salvia-900/10 bg-salvia/40 px-6 py-3 text-sm">
                <span className="text-salvia-950/70">Saldo disponible del acuerdo</span>
                <span className="font-semibold tabular-nums text-salvia-950">
                  {formatearImporte(acuerdoMarco.importe_disponible)}
                </span>
              </div>
            )}

            {editando ? (
              <FormularioProyecto
                datos={datos}
                setDatos={setDatos}
                proyecto={proyecto}
                acuerdoMarco={acuerdoMarco}
                esNuevo={esNuevo}
                esBasado={esBasado}
                esNuevoBasado={esNuevoBasado}
                tipoBloqueado={tipoBloqueado}
                estadosPosibles={estadosPosibles}
                motivoObligatorio={motivoObligatorio}
                faltaMotivo={faltaMotivo}
                exigeFee={exigeFee}
                onCambiarTipo={() =>
                  hayCambios ? setError("Guarda o cancela los cambios antes de cambiar el tipo.") : setCambiandoTipo(true)
                }
              />
            ) : (
              <DetalleProyecto
                proyecto={proyecto}
                cerrado={cerrado}
                puedeReabrir={puedeReabrir}
                onReabrir={() => setReabriendo(true)}
              />
            )}
          </>
        )}

        {/* Pestaña Propuesta: se mantiene montada (oculta) para no perder lo que se esté editando
            al cambiar de pestaña */}
        {!esNuevo && (
          <div className={pestana === "propuesta" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
            <Propuesta
              key={reinicioFee}
              proyecto={proyecto.name}
              soloLectura={cerrado || !editando}
              honorariosFijos={honorariosFijos}
              aviso={avisoFee}
              onCambio={setFee}
            />
          </div>
        )}

        {/* Un solo pie para las dos pestañas: Editar, o Cancelar y Guardar (datos y fee juntos) */}
        {error && (
          <p className="mx-6 my-2 whitespace-pre-line rounded-lg border-l-4 border-salvia-900 bg-salvia-100 px-3 py-2 text-sm text-salvia-950">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-3 border-t border-salvia-900/10 px-6 py-4">
          {editando && (faltan.length > 0 || fee.bloqueo) && (
            <p className="mr-auto self-center text-xs text-salvia-950/60">
              {faltan.length > 0 ? `Falta: ${faltan.join(", ")}` : fee.bloqueo}
            </p>
          )}
          {editando ? (
            <>
              <button
                key="cancelar"
                type="button"
                onClick={cancelarEdicion}
                className={BOTON_CANCELAR}
              >
                Cancelar
              </button>
              <button
                key="guardar"
                type="submit"
                disabled={!puedeGuardar}
                className={BOTON_PRINCIPAL}
              >
                {guardando ? "Guardando…" : vaACerrar ? "Cerrar proyecto" : "Guardar"}
              </button>
            </>
          ) : cerrado ? (
            <p className="self-center text-xs text-salvia-950/60">Proyecto cerrado: solo lectura.</p>
          ) : (
            <button
              key="editar"
              type="button"
              onClick={empezarEdicion}
              className={BOTON_PRINCIPAL}
            >
              Editar
            </button>
          )}
        </div>
      </form>

      {cambiandoTipo && (
        <CambiarTipo
          proyecto={proyecto}
          onCerrar={() => setCambiandoTipo(false)}
          onCambiado={() => {
            setCambiandoTipo(false);
            onGuardado();
          }}
        />
      )}
      {reabriendo && (
        <ReabrirProyecto
          proyecto={proyecto}
          onCerrar={() => setReabriendo(false)}
          onReabierto={() => {
            setReabriendo(false);
            onGuardado();
          }}
        />
      )}
    </div>
  );
}