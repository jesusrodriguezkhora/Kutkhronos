import { useState } from "react";
import { useFrappeGetCall } from "frappe-react-sdk";
import TarjetaKPI, { RejillaKPI } from "../componentes/TarjetaKPI";
import { IconoAceptado, IconoPlanificacion, IconoDocumento } from "../componentes/Iconos";
import { BloqueDashboard } from "../dashboard/PlantillaDashboard";
import { mensajeDeError } from "../lib/errores";
import { formatearEntero } from "../lib/formato";
import Calendario, { Leyenda } from "./Calendario";
import FormularioVacaciones from "./FormularioVacaciones";
import ModalSolicitud from "./ModalSolicitud";
import { MisSolicitudes, SolicitudesPendientes } from "./Solicitudes";
import { textoDias } from "./fechas";

// Planificación > Vacaciones (prototipo.api.vacaciones).
// - Todos ven las vacaciones de todo el equipo en un calendario continuo que se abre en hoy y se
//   arrastra a izquierda y derecha (va cargando más meses).
// - Empleados y coordinación ven arriba sus días y piden vacaciones con el botón «Pedir vacaciones» o
//   eligiendo en su fila el primer y el último día; quedan pendientes hasta que coordinación, CEO o
//   Administración las aceptan o las rechazan.
// - Coordinación, CEO y Administración revisan las solicitudes pendientes de los demás y pueden poner
//   vacaciones directamente a otra persona (botón «Poner vacaciones» o eligiendo días en su fila).

// Meses que se cargan al principio (desde el anterior al actual) y los que se añaden al llegar a un extremo
const MESES_INICIALES = 4;
const MESES_MAS = 3;
// Máximo de meses cargados a la vez (mismo valor que prototipo.api.vacaciones.MAXIMO_MESES_CALENDARIO)
const MAXIMO_MESES = 24;

const BOTON_PRINCIPAL =
  "rounded-lg bg-salvia-900 px-5 py-2 text-sm font-semibold text-salvia-200 shadow-sm hover:bg-salvia hover:text-salvia-950";
const BOTON_SECUNDARIO =
  "rounded-lg border border-salvia-900/30 bg-white px-5 py-2 text-sm font-semibold text-salvia-950 hover:border-salvia-900 hover:bg-salvia";

// Días de la persona de la sesión. Los atrasados del año anterior solo salen en enero (después caducan).
function MiSaldo({ saldo }) {
  return (
    <RejillaKPI columnas={3}>
      <TarjetaKPI
        etiqueta={`Te quedan de ${saldo.anio}`}
        icono={IconoPlanificacion}
        valor={textoDias(saldo.restantes)}
        detalle={`De ${formatearEntero(saldo.cupo)} días · ${textoDias(saldo.disfrutados)} ya aceptados`}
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

// Meses cargados al abrir: desde el anterior al actual
function rangoInicial() {
  const hoy = new Date();
  const desde = new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1);
  return { anio: desde.getFullYear(), mes: desde.getMonth() + 1, meses: MESES_INICIALES };
}

export default function Vacaciones() {
  // Meses cargados: {anio, mes (el primero), meses}
  const [rango, setRango] = useState(rangoInicial);
  // Ventana de pedir o poner vacaciones: {asigna, empleado, inicio, fin} (sin fechas si se abre con un botón)
  const [formulario, setFormulario] = useState(null);
  // Solicitud abierta en la ventana: {solicitud, modo: "aprobar" | "anular"}
  const [abierta, setAbierta] = useState(null);
  const [mensaje, setMensaje] = useState(null);

  // keepPreviousData: al cargar más meses se sigue viendo el calendario (y no se pierde la posición)
  const calendario = useFrappeGetCall("prototipo.api.vacaciones.obtener_calendario", rango, undefined, {
    keepPreviousData: true,
  });
  const solicitudes = useFrappeGetCall("prototipo.api.vacaciones.obtener_solicitudes");
  const datos = calendario.data?.message;
  const info = solicitudes.data?.message;
  const asigna = Boolean(info?.aprueba);
  const puedePedir = Boolean(info?.puede_solicitar);

  const recargar = () => {
    calendario.mutate();
    solicitudes.mutate();
  };

  // Más meses al llegar a un extremo. Solo cuando ya ha llegado lo pedido antes, para no pedir varias veces.
  const cargado =
    datos && datos.anio === rango.anio && datos.mes === rango.mes && datos.meses.length === rango.meses;
  const cargarAntes = () => {
    if (!cargado || rango.meses + MESES_MAS > MAXIMO_MESES) return;
    const desde = new Date(rango.anio, rango.mes - 1 - MESES_MAS, 1);
    setRango({ anio: desde.getFullYear(), mes: desde.getMonth() + 1, meses: rango.meses + MESES_MAS });
  };
  const cargarDespues = () => {
    if (!cargado || rango.meses + MESES_MAS > MAXIMO_MESES) return;
    setRango({ ...rango, meses: rango.meses + MESES_MAS });
  };

  // Al elegir días en el calendario: en la fila propia se piden; en la de otra persona, se ponen
  const elegirPeriodo = (periodo) => setFormulario({ ...periodo, asigna: periodo.empleado !== datos?.yo });

  // Al pulsar una celda pendiente: quien aprueba la revisa; quien la pidió puede anularla
  const abrirSolicitud = (nombre) => {
    const pendiente = info?.pendientes?.find((s) => s.name === nombre);
    if (asigna && pendiente) return setAbierta({ solicitud: pendiente, modo: "aprobar" });
    const mia = info?.mias?.find((s) => s.name === nombre);
    if (mia) setAbierta({ solicitud: mia, modo: "anular" });
  };

  const mostrar = (lineas, tipo) => {
    setMensaje({ tipo, lineas });
    recargar();
  };

  const alRevisar = (modo) => (avisos) => {
    const textos = {
      aprobar: "Solicitud revisada. Se ha avisado por correo a quien la pidió.",
      anular: "Solicitud anulada: los días vuelven a estar libres.",
    };
    // Los avisos (semanas por encima del máximo, correo que no se ha podido enviar) van debajo
    const correoFallido = avisos.some((a) => a.startsWith("No se ha podido enviar el correo"));
    mostrar([correoFallido ? "Solicitud revisada." : textos[modo], ...avisos], avisos.length ? "aviso" : "ok");
  };

  const anioInicio = datos?.anio_inicio ?? info?.anio_inicio;
  const instrucciones = [
    puedePedir && "Para pedir vacaciones, pulsa el primer y el último día en tu fila (la primera) o usa «Pedir vacaciones».",
    asigna && "Para ponérselas a otra persona, pulsa los días en su fila o usa «Poner vacaciones».",
  ]
    .filter(Boolean)
    .join(" ") || "Las vacaciones de todo el equipo.";

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold tracking-tight">Vacaciones</h1>
        {(asigna || puedePedir) && (
          <div className="flex flex-wrap gap-2">
            {asigna && (
              <button
                type="button"
                onClick={() => setFormulario({ asigna: true })}
                className={puedePedir ? BOTON_SECUNDARIO : BOTON_PRINCIPAL}
              >
                Poner vacaciones
              </button>
            )}
            {puedePedir && (
              <button type="button" onClick={() => setFormulario({ asigna: false })} className={BOTON_PRINCIPAL}>
                Pedir vacaciones
              </button>
            )}
          </div>
        )}
      </div>

      {solicitudes.error && <p className="text-sm text-red-600">{mensajeDeError(solicitudes.error)}</p>}
      {mensaje && <Mensaje mensaje={mensaje} onCerrar={() => setMensaje(null)} />}
      {info?.saldo && <MiSaldo saldo={info.saldo} />}

      {asigna && (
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
        subtitulo={instrucciones}
      >
        {calendario.error && <p className="text-sm text-red-600">{mensajeDeError(calendario.error)}</p>}
        {!datos && calendario.isLoading && <p className="text-sm text-salvia-950/50">Cargando calendario…</p>}
        {datos && (
          <>
            {datos.personas.length === 0 ? (
              <p className="text-sm text-salvia-950/50">Todavía no hay cuentas activas de empleado ni de coordinación.</p>
            ) : (
              <Calendario
                datos={datos}
                cargando={!cargado}
                onElegirPeriodo={elegirPeriodo}
                onAbrirSolicitud={abrirSolicitud}
                onCargarAntes={cargarAntes}
                onCargarDespues={cargarDespues}
              />
            )}
            <Leyenda />
          </>
        )}
      </BloqueDashboard>

      {puedePedir && (
        <BloqueDashboard titulo="Mis solicitudes">
          <MisSolicitudes solicitudes={info.mias} onAnular={(s) => setAbierta({ solicitud: s, modo: "anular" })} />
        </BloqueDashboard>
      )}

      {formulario && datos && info && (
        <FormularioVacaciones
          asigna={formulario.asigna}
          inicial={formulario}
          personas={info.personas}
          yo={datos.yo}
          hoy={datos.hoy}
          anioInicio={anioInicio}
          festivos={new Set(datos.festivos)}
          onCerrar={() => setFormulario(null)}
          onHecho={mostrar}
        />
      )}

      {abierta && (
        <ModalSolicitud
          solicitud={abierta.solicitud}
          modo={abierta.modo}
          onCerrar={() => setAbierta(null)}
          onHecho={alRevisar(abierta.modo)}
        />
      )}
    </section>
  );
}
