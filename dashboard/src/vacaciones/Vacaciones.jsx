import { useState } from "react";
import { useFrappeGetCall } from "frappe-react-sdk";
import TarjetaKPI from "../componentes/TarjetaKPI";
import { IconoAceptado, IconoPlanificacion, IconoDocumento } from "../componentes/Iconos";
import { BloqueDashboard } from "../dashboard/PlantillaDashboard";
import { mensajeDeError } from "../lib/errores";
import { formatearEntero } from "../lib/formato";
import Calendario, { Leyenda } from "./Calendario";
import BarraGrupos from "../componentes/grupos/BarraGrupos";
import FiltroPersonas from "./FiltroPersonas";
import FormularioVacaciones from "./FormularioVacaciones";
import AplicarCierre from "./AplicarCierre";
import BorrarVacaciones from "./BorrarVacaciones";
import GestionVentanas from "./GestionVentanas";
import ModalSolicitud from "./ModalSolicitud";
import { MisSolicitudes, SolicitudesPendientes } from "./Solicitudes";
import { MESES, aISO, desdeISO, textoDias } from "./fechas";
import { ANIO_TRANSICION, COLOR_TIPO, TIPO_CORTO } from "./ventanas";

// Planificación > Vacaciones (prototipo.api.vacaciones).
// - Todos ven las vacaciones de todo el equipo en un calendario continuo que se abre en hoy y se
//   arrastra a izquierda y derecha (va cargando más meses).
// - Empleados y coordinación ven arriba sus días y piden vacaciones con el botón «Pedir vacaciones» o
//   eligiendo en su fila el primer y el último día; quedan pendientes hasta que coordinación, CEO o
//   Administración las aceptan o las rechazan.
// - Coordinación, CEO y Administración revisan las solicitudes pendientes de los demás y pueden poner
//   vacaciones directamente a otra persona (botón «Poner vacaciones» o eligiendo días en su fila).
// - Ventanas: CEO y Administración las crean («Gestionar ventanas»); todos las ven en el calendario y
//   cada uno ve cuántos días lleva dentro y fuera de ellas (como mucho 5 fuera al año).
// - Grupos de personas (coordinación, CEO y Administración): debajo de «Calendario», junto a los botones
//   de semana; pulsar uno deja el calendario con sus personas (ver componentes/grupos).
// - Todo compacto para que quepa en pantallas pequeñas.

// Meses que se cargan al principio (desde el anterior al actual) y los que se añaden al llegar a un extremo
const MESES_INICIALES = 4;
const MESES_MAS = 3;
// Máximo de meses cargados a la vez (mismo valor que prototipo.api.vacaciones.MAXIMO_MESES_CALENDARIO)
const MAXIMO_MESES = 24;
// Personas elegidas en el filtro del calendario (se recuerdan en este navegador)
const CLAVE_FILTRO = "vacaciones.filtroPersonas";

function filtroGuardado() {
  try {
    const valor = JSON.parse(localStorage.getItem(CLAVE_FILTRO));
    return Array.isArray(valor) ? valor : [];
  } catch {
    return [];
  }
}

const BOTON_PRINCIPAL =
  "rounded-lg bg-salvia-900 px-4 py-1.5 text-sm font-semibold text-salvia-200 shadow-sm hover:bg-salvia hover:text-salvia-950";
const BOTON_BORRAR =
  "rounded-lg px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50";
const BOTON_SECUNDARIO =
  "rounded-lg border border-salvia-900/30 bg-white px-4 py-1.5 text-sm font-semibold text-salvia-950 hover:border-salvia-900 hover:bg-salvia";

// "De 9 · 2 aceptados · 2 pendientes · 4 para enero de 2027": de dónde sale lo que le queda (ya
// descontados los pendientes y los días del año siguiente que se pagan con los de este)
function detalleQuedan(saldo) {
  const partes = [
    `De ${formatearEntero(saldo.cupo)}`,
    `${formatearEntero(saldo.disfrutados)} aceptados`,
    `${formatearEntero(saldo.pendientes)} pendientes`,
  ];
  if (saldo.siguientes) partes.push(`${formatearEntero(saldo.siguientes)} para ${saldo.anio_siguiente}`);
  return partes.join(" · ");
}

// Días de la persona de la sesión, en tarjetas bajas y a lo ancho para no ocupar mucha pantalla:
// lo que le queda, cuántos lleva dentro de las ventanas (mínimo: los del año menos los de libre
// elección) y cuántos fuera (como mucho, los de libre elección). Dentro y fuera cuentan también los
// pedidos pendientes. Lo que le queda descuenta lo aceptado, lo pedido sin aceptar y los días del año
// siguiente que se pagan con los de este. Los atrasados del año anterior solo salen en enero.
function MiSaldo({ saldo }) {
  const v = saldo.ventanas;
  // Prácticas y becas: sin límite fuera de ventana (maximo_fuera null), ni mínimo dentro
  const sinLimite = v.maximo_fuera == null;
  const minimo = sinLimite ? null : Math.max(saldo.cupo - v.maximo_fuera, 0);
  const faltan = Math.max(minimo - v.en_ventana, 0);
  const libres = sinLimite ? null : v.maximo_fuera - v.fuera;
  const cierre = v.cierre ? ` · Cierre: ${v.cierre_cogidos} de ${v.cierre} días` : "";
  return (
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
      <TarjetaKPI
        compacta
        etiqueta={`Te quedan de ${saldo.anio}`}
        icono={IconoPlanificacion}
        valor={textoDias(saldo.quedan)}
        detalle={detalleQuedan(saldo)}
      />
      {saldo.acumulados_quedan > 0 && (
        <TarjetaKPI
          compacta
          etiqueta="Acumulados"
          icono={IconoAceptado}
          valor={textoDias(saldo.acumulados_quedan)}
          detalle="De años anteriores: no caducan y se gastan primero"
        />
      )}
      {saldo.atrasados_quedan > 0 && (
        <TarjetaKPI
          compacta
          etiqueta={`Atrasados de ${saldo.anio_atrasados}`}
          icono={IconoAceptado}
          valor={textoDias(saldo.atrasados_quedan)}
          detalle="Solo se pueden gastar hasta el 31 de enero"
        />
      )}
      {v.activas ? (
        <>
          <TarjetaKPI
            compacta
            etiqueta="En ventana"
            icono={IconoAceptado}
            valor={sinLimite ? textoDias(v.en_ventana) : `${v.en_ventana} / ${minimo}`}
            detalle={`${
              sinLimite
                ? "En prácticas: intenta ajustarte a las ventanas"
                : faltan
                  ? `Te faltan ${textoDias(faltan)} dentro de ventana`
                  : "Ya tienes el mínimo dentro"
            }${cierre}`}
          />
          <TarjetaKPI
            compacta
            etiqueta="Fuera de ventana"
            icono={IconoDocumento}
            valor={sinLimite ? textoDias(v.fuera) : `${v.fuera} / ${v.maximo_fuera}`}
            detalle={
              sinLimite
                ? "En prácticas no hay límite de días fuera de ventana"
                : libres >= 0
                  ? `Te quedan ${textoDias(libres)} de libre elección`
                  : `Te pasas ${textoDias(-libres)}: coméntalo con tu coordinador/a`
            }
          />
        </>
      ) : (
        <TarjetaKPI
          compacta
          etiqueta="Ventanas"
          icono={IconoDocumento}
          valor="—"
          detalle={
            saldo.anio <= ANIO_TRANSICION
              ? `En ${saldo.anio} no se aplica la regla de ventanas`
              : `Todavía no hay ventanas de ${saldo.anio}`
          }
        />
      )}
    </div>
  );
}

// "6 abr", "10-23 ago" o "21 dic-10 ene" (con el año si no es el actual)
function rangoCorto(v) {
  const [a, b] = [desdeISO(v.fecha_inicio), desdeISO(v.fecha_fin)];
  const mes = (d) => MESES[d.getMonth()].slice(0, 3);
  const anio = b.getFullYear() !== new Date().getFullYear() ? ` ${b.getFullYear()}` : "";
  if (v.fecha_inicio === v.fecha_fin) return `${a.getDate()} ${mes(a)}${anio}`;
  if (a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear()) return `${a.getDate()}-${b.getDate()} ${mes(b)}${anio}`;
  return `${a.getDate()} ${mes(a)}-${b.getDate()} ${mes(b)}${anio}`;
}

// Ventanas que aún no han terminado, en una línea de etiquetas (la nota, al pasar el ratón).
// CEO y Administración tienen además el botón para gestionarlas.
function ListaVentanas({ ventanas, gestiona, onGestionar }) {
  const hoy = aISO(new Date());
  const proximas = ventanas.filter((v) => v.fecha_fin >= hoy);
  if (!proximas.length && !gestiona) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <span className="mr-1 font-semibold uppercase tracking-wider text-salvia-950/60">Ventanas</span>
      {proximas.length === 0 && <span className="text-salvia-950/50">Todavía no hay ninguna.</span>}
      {proximas.map((v) => (
        <span
          key={v.name}
          title={[`${v.tipo}: ${v.nombre}`, v.nota].filter(Boolean).join("\n")}
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 ring-1 ring-inset ${COLOR_TIPO[v.tipo].etiqueta}`}
        >
          <span className={`h-2 w-2 rounded-full ${COLOR_TIPO[v.tipo].marca}`} aria-hidden="true" />
          <span className="font-semibold">{v.nombre}</span>
          <span className="opacity-70">{rangoCorto(v)}</span>
          <span className="sr-only">({TIPO_CORTO[v.tipo]})</span>
        </span>
      ))}
      {gestiona && (
        <button
          type="button"
          onClick={onGestionar}
          className="ml-1 rounded-full border border-dashed border-salvia-900/30 px-2.5 py-0.5 font-medium text-salvia-950/70 hover:border-salvia-900 hover:bg-salvia hover:text-salvia-950"
        >
          Gestionar ventanas
        </button>
      )}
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
  const [gestionVentanas, setGestionVentanas] = useState(false);
  const [borrando, setBorrando] = useState(false);
  // Cierre obligatorio que se va a poner a todo el equipo (se abre desde la gestión de ventanas)
  const [cierre, setCierre] = useState(null);
  // Filtro de personas del calendario (solo quien aprueba). Vacío: todas.
  const [filtro, setFiltroEstado] = useState(filtroGuardado);
  const setFiltro = (usuarios) => {
    setFiltroEstado(usuarios);
    try {
      localStorage.setItem(CLAVE_FILTRO, JSON.stringify(usuarios));
    } catch {
      // Sin almacenamiento local, el filtro dura lo que la página
    }
  };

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

  // Con el filtro solo salen las filas elegidas (y la disponibilidad se cuenta sobre ellas). Se ignoran
  // los usuarios guardados que ya no salen en el calendario.
  const elegidas = asigna && datos ? filtro.filter((u) => datos.personas.some((p) => p.usuario === u)) : [];
  const datosVisibles =
    datos && elegidas.length ? { ...datos, personas: datos.personas.filter((p) => elegidas.includes(p.usuario)) } : datos;

  const anioInicio = datos?.anio_inicio ?? info?.anio_inicio;
  const ventanas = info?.ventanas ?? [];
  // Saldo de una persona, para avisar en el formulario: el propio o, para quien aprueba, el del calendario
  const saldoDe = (usuario) =>
    usuario === datos?.yo ? info?.saldo : datos?.personas.find((p) => p.usuario === usuario)?.saldo;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Vacaciones</h1>
        {(asigna || puedePedir) && (
          <div className="flex flex-wrap items-center gap-2">
            {asigna && (
              <button type="button" onClick={() => setBorrando(true)} className={BOTON_BORRAR}>
                Borrar vacaciones
              </button>
            )}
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

      {asigna && info.pendientes.length > 0 && (
        <BloqueDashboard
          titulo={`Solicitudes pendientes (${info.pendientes.length})`}
          subtitulo="Acepta o rechaza las vacaciones que ha pedido el equipo"
        >
          <SolicitudesPendientes
            solicitudes={info.pendientes}
            onRevisar={(s) => setAbierta({ solicitud: s, modo: "aprobar" })}
          />
        </BloqueDashboard>
      )}

      <section aria-label="Calendario" className="space-y-3 pt-2">
        {/* Título y ventanas en la misma línea; el filtro de personas, a la derecha */}
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <h2 className="text-lg font-bold">Calendario</h2>
          <ListaVentanas
            ventanas={ventanas}
            gestiona={Boolean(info?.gestiona_ventanas)}
            onGestionar={() => setGestionVentanas(true)}
          />
          {asigna && datos?.personas.length > 0 && (
            <div className="ml-auto">
              <FiltroPersonas personas={datos.personas} seleccion={elegidas} yo={datos.yo} onChange={setFiltro} />
            </div>
          )}
        </div>
        {calendario.error && <p className="text-sm text-red-600">{mensajeDeError(calendario.error)}</p>}
        {!datos && calendario.isLoading && <p className="text-sm text-salvia-950/50">Cargando calendario…</p>}
        {datos && (
          <>
            {datos.personas.length === 0 ? (
              <p className="text-sm text-salvia-950/50">Todavía no hay cuentas activas de empleado ni de coordinación.</p>
            ) : (
              <Calendario
                datos={datosVisibles}
                ventanas={ventanas}
                cargando={!cargado}
                onElegirPeriodo={elegirPeriodo}
                onAbrirSolicitud={abrirSolicitud}
                onCargarAntes={cargarAntes}
                onCargarDespues={cargarDespues}
                extra={
                  asigna && (
                    <BarraGrupos
                      personas={datos.personas.filter((p) => p.activa)}
                      seleccion={elegidas}
                      yo={datos.yo}
                      onSeleccion={setFiltro}
                    />
                  )
                }
              />
            )}
            <Leyenda />
          </>
        )}
      </section>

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
          ventanas={ventanas}
          maximoFuera={info.maximo_fuera_ventana}
          saldoDe={saldoDe}
          onCerrar={() => setFormulario(null)}
          onHecho={mostrar}
        />
      )}

      {gestionVentanas && (
        <GestionVentanas
          anioInicial={info?.saldo?.anio ?? Math.max(new Date().getFullYear(), anioInicio ?? 0)}
          onCerrar={() => setGestionVentanas(false)}
          onCambiado={recargar}
          onAplicarCierre={(v) => {
            setGestionVentanas(false);
            setCierre(v);
          }}
        />
      )}

      {borrando && (
        <BorrarVacaciones
          anioInicial={info?.saldo?.anio ?? Math.max(new Date().getFullYear(), anioInicio ?? 0)}
          anioInicio={anioInicio}
          onCerrar={() => setBorrando(false)}
          onHecho={mostrar}
        />
      )}

      {cierre && <AplicarCierre ventana={cierre} onCerrar={() => setCierre(null)} onHecho={mostrar} />}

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
