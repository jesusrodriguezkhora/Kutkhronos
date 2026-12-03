import { useState } from "react";
import { useFrappeGetCall, useFrappePostCall } from "frappe-react-sdk";
import TarjetaKPI, { RejillaKPI } from "../componentes/TarjetaKPI";
import { IconoAceptado, IconoPlanificacion, IconoDocumento } from "../componentes/Iconos";
import { BloqueDashboard } from "../dashboard/PlantillaDashboard";
import { mensajeDeError } from "../lib/errores";
import { formatearEntero } from "../lib/formato";
import Calendario, { Leyenda } from "./Calendario";
import ModalSolicitud from "./ModalSolicitud";
import { MisSolicitudes, SolicitudesPendientes } from "./Solicitudes";
import { MESES, capitalizar, diasLaborables, fechaTexto, periodoTexto, textoDias } from "./fechas";

// Planificación > Vacaciones (prototipo.api.vacaciones).
// - Todos ven las vacaciones de todos en un calendario mensual.
// - Quien está en la plantilla ve arriba sus días y pide vacaciones eligiendo en su fila el primer y el
//   último día; quedan pendientes hasta que CEO o Administración las aceptan o las rechazan.
// - CEO y Administración ven además las solicitudes pendientes para revisarlas.

function BotonMes({ onClick, etiqueta, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={etiqueta}
      title={etiqueta}
      className="grid h-9 w-9 place-items-center rounded-full text-lg font-semibold text-salvia-950 transition-colors hover:bg-salvia-900 hover:text-salvia-200"
    >
      {children}
    </button>
  );
}

// Días de la persona de la sesión. Los atrasados del año anterior solo salen en enero (después caducan).
function MiSaldo({ saldo }) {
  return (
    <RejillaKPI columnas={3}>
      <TarjetaKPI
        etiqueta={`Te quedan de ${saldo.anio}`}
        icono={IconoPlanificacion}
        valor={textoDias(saldo.restantes)}
        detalle={`De ${formatearEntero(saldo.cupo)} días · ${textoDias(saldo.disfrutados)} disfrutados o aceptados`}
      />
      {saldo.atrasados > 0 && (
        <TarjetaKPI
          etiqueta={`Atrasados de ${saldo.anio_atrasados}`}
          icono={IconoAceptado}
          valor={textoDias(saldo.atrasados)}
          detalle="Solo se pueden gastar hasta el 31 de enero"
        />
      )}
      <TarjetaKPI
        etiqueta="Pendientes de aceptar"
        icono={IconoDocumento}
        valor={textoDias(saldo.pendientes)}
        detalle={`Días de ${saldo.anio} pedidos que aún no se han revisado`}
      />
    </RejillaKPI>
  );
}

// Barra para confirmar la petición de vacaciones del periodo elegido en el calendario
function BarraSeleccion({ seleccion, festivos, onSolicitar, onCancelar, enviando }) {
  const completa = seleccion.fin !== null;
  const dias = completa ? diasLaborables(seleccion.inicio, seleccion.fin, festivos).length : 0;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm"
    >
      <p>
        {completa ? (
          <>
            <span className="font-semibold">{capitalizar(periodoTexto(seleccion.inicio, seleccion.fin))}</span>
            {" · "}
            {textoDias(dias)} laborables
          </>
        ) : (
          <>
            Desde el <span className="font-semibold">{fechaTexto(seleccion.inicio)}</span>.
            Ahora pulsa el último día (puedes cambiar de mes).
          </>
        )}
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={onCancelar}
          className="rounded-lg px-4 py-2 font-medium text-salvia-950/60 hover:bg-salvia-900/5 hover:text-salvia-950"
        >
          Cancelar
        </button>
        {completa && (
          <button
            type="button"
            disabled={enviando || dias === 0}
            onClick={onSolicitar}
            className="rounded-lg bg-salvia-900 px-5 py-2 font-semibold text-salvia-200 hover:bg-salvia hover:text-salvia-950 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {enviando ? "Enviando…" : "Pedir vacaciones"}
          </button>
        )}
      </div>
    </div>
  );
}

function Mensaje({ mensaje, onCerrar }) {
  const estilos = {
    ok: "border-salvia-600 bg-salvia-50 text-salvia-950",
    aviso: "border-amber-400 bg-amber-50 text-amber-900",
    error: "border-red-300 bg-red-50 text-red-700",
  };
  return (
    <div className={`flex items-start justify-between gap-3 rounded-lg border-l-4 px-3 py-2 text-sm ${estilos[mensaje.tipo]}`}>
      <div className="space-y-1 whitespace-pre-line">
        {mensaje.lineas.map((l) => (
          <p key={l}>{l}</p>
        ))}
      </div>
      <button type="button" onClick={onCerrar} aria-label="Cerrar aviso" className="text-lg leading-none opacity-60 hover:opacity-100">
        ×
      </button>
    </div>
  );
}

// Año y mes de hoy, para abrir el calendario en el mes actual
function mesDeHoy() {
  const hoy = new Date();
  return { anio: hoy.getFullYear(), mes: hoy.getMonth() + 1 };
}

export default function Vacaciones() {
  const [actual] = useState(mesDeHoy);
  const [anio, setAnio] = useState(actual.anio);
  const [mes, setMes] = useState(actual.mes);
  // Periodo que se está eligiendo en la fila propia: {inicio, fin} ("AAAA-MM-DD"; fin null hasta el 2.º clic)
  const [seleccion, setSeleccion] = useState(null);
  // Solicitud abierta en la ventana: {solicitud, modo: "aprobar" | "anular"}
  const [abierta, setAbierta] = useState(null);
  const [mensaje, setMensaje] = useState(null);

  const calendario = useFrappeGetCall("prototipo.api.vacaciones.obtener_calendario", { anio, mes });
  const solicitudes = useFrappeGetCall("prototipo.api.vacaciones.obtener_solicitudes");
  const solicitar = useFrappePostCall("prototipo.api.vacaciones.solicitar");
  const datos = calendario.data?.message;
  const info = solicitudes.data?.message;

  const recargar = () => {
    calendario.mutate();
    solicitudes.mutate();
  };

  const moverMes = (delta) => {
    const fecha = new Date(anio, mes - 1 + delta, 1);
    setAnio(fecha.getFullYear());
    setMes(fecha.getMonth() + 1);
  };
  const esMesActual = anio === actual.anio && mes === actual.mes;

  // Primer clic: inicio; segundo: fin (si es anterior, se intercambian); otro clic empieza de nuevo
  const elegirDia = (fecha) => {
    setMensaje(null);
    if (!seleccion || seleccion.fin !== null) {
      setSeleccion({ inicio: fecha, fin: null });
    } else {
      const [inicio, fin] = [seleccion.inicio, fecha].sort();
      setSeleccion({ inicio, fin });
    }
  };

  const enviarSolicitud = async () => {
    try {
      const respuesta = await solicitar.call({ fecha_inicio: seleccion.inicio, fecha_fin: seleccion.fin });
      const dias = respuesta?.message?.dias ?? 0;
      setMensaje({
        tipo: "ok",
        lineas: [
          `Has pedido vacaciones ${periodoTexto(seleccion.inicio, seleccion.fin)} (${textoDias(dias)} laborables). Te llegará un correo cuando se revisen.`,
        ],
      });
      setSeleccion(null);
      recargar();
    } catch (err) {
      setMensaje({ tipo: "error", lineas: [mensajeDeError(err)] });
    }
  };

  // Al pulsar una celda pendiente: quien aprueba la revisa; quien la pidió puede anularla
  const abrirSolicitud = (nombre) => {
    const pendiente = info?.pendientes?.find((s) => s.name === nombre);
    if (info?.aprueba && pendiente) return setAbierta({ solicitud: pendiente, modo: "aprobar" });
    const mia = info?.mias?.find((s) => s.name === nombre);
    if (mia) setAbierta({ solicitud: mia, modo: "anular" });
  };

  const alTerminar = (modo) => (avisos) => {
    const textos = {
      aprobar: "Solicitud revisada. Se ha avisado por correo a quien la pidió.",
      anular: "Solicitud anulada: los días vuelven a estar libres.",
    };
    // Los avisos (semanas por encima del máximo, correo que no se ha podido enviar) van debajo
    const correoFallido = avisos.some((a) => a.startsWith("No se ha podido enviar el correo"));
    const texto = correoFallido ? "Solicitud revisada." : textos[modo];
    setMensaje({ tipo: avisos.length ? "aviso" : "ok", lineas: [texto, ...avisos] });
    recargar();
  };

  const festivos = new Set(datos?.festivos ?? []);
  const anioInicio = datos?.anio_inicio ?? info?.anio_inicio;

  return (
    <section className="space-y-6">
      <h1 className="text-3xl font-bold tracking-tight">Vacaciones</h1>

      {solicitudes.error && <p className="text-sm text-red-600">{mensajeDeError(solicitudes.error)}</p>}
      {info?.saldo && <MiSaldo saldo={info.saldo} />}

      {info?.aprueba && (
        <BloqueDashboard
          titulo={`Solicitudes pendientes${info.pendientes.length ? ` (${info.pendientes.length})` : ""}`}
          subtitulo="Acepta o rechaza las vacaciones que ha pedido el equipo"
        >
          <SolicitudesPendientes
            solicitudes={info.pendientes}
            onRevisar={(s) => setAbierta({ solicitud: s, modo: "aprobar" })}
          />
        </BloqueDashboard>
      )}

      <BloqueDashboard
        titulo="Calendario"
        subtitulo={
          datos?.puede_solicitar
            ? `Para pedir vacaciones, pulsa en tu fila el primer y el último día${
                anioInicio ? ` (a partir del 1 de enero de ${anioInicio})` : ""
              }.`
            : "Las vacaciones de todo el equipo."
        }
        acciones={
          <>
            {!esMesActual && (
              <button
                type="button"
                onClick={() => {
                  setAnio(actual.anio);
                  setMes(actual.mes);
                }}
                className="rounded-full border border-salvia-900/30 px-4 py-2 text-sm font-medium text-salvia-950/70 hover:border-salvia-900 hover:bg-salvia hover:text-salvia-950"
              >
                ↺ Mes actual
              </button>
            )}
            <div className="inline-flex items-center gap-1 rounded-full bg-salvia p-1 shadow-sm">
              <BotonMes onClick={() => moverMes(-1)} etiqueta="Mes anterior">
                ‹
              </BotonMes>
              <span className="w-36 text-center text-sm font-bold capitalize text-salvia-950">
                {MESES[mes - 1]} {anio}
              </span>
              <BotonMes onClick={() => moverMes(1)} etiqueta="Mes siguiente">
                ›
              </BotonMes>
            </div>
          </>
        }
      >
        {mensaje && <Mensaje mensaje={mensaje} onCerrar={() => setMensaje(null)} />}
        {seleccion && (
          <BarraSeleccion
            seleccion={seleccion}
            festivos={festivos}
            enviando={solicitar.loading}
            onSolicitar={enviarSolicitud}
            onCancelar={() => setSeleccion(null)}
          />
        )}

        {calendario.error && <p className="text-sm text-red-600">{mensajeDeError(calendario.error)}</p>}
        {!datos && calendario.isLoading && <p className="text-sm text-salvia-950/50">Cargando calendario…</p>}
        {datos && (
          <>
            {datos.personas.length === 0 ? (
              <p className="text-sm text-salvia-950/50">
                No hay nadie en la plantilla (cuentas de empleado o coordinación con horas semanales).
              </p>
            ) : (
              <Calendario
                datos={datos}
                seleccion={seleccion}
                onElegirDia={elegirDia}
                onAbrirSolicitud={abrirSolicitud}
              />
            )}
            <Leyenda />
          </>
        )}
      </BloqueDashboard>

      {info?.en_plantilla && (
        <BloqueDashboard titulo="Mis solicitudes">
          <MisSolicitudes solicitudes={info.mias} onAnular={(s) => setAbierta({ solicitud: s, modo: "anular" })} />
        </BloqueDashboard>
      )}

      {abierta && (
        <ModalSolicitud
          solicitud={abierta.solicitud}
          modo={abierta.modo}
          onCerrar={() => setAbierta(null)}
          onHecho={alTerminar(abierta.modo)}
        />
      )}
    </section>
  );
}
