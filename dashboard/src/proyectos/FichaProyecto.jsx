import { useEffect, useState } from "react";
import { useFrappeCreateDoc, useFrappeGetCall, useFrappeGetDocList, useFrappePostCall } from "frappe-react-sdk";
import {
  TIPOS_SUELTOS,
  ESTADOS,
  ESTADOS_CON_FEE,
  TIPOS_CON_FEE,
  ESTADO_ACEPTADO,
  ESTADO_CERRADO,
  ESTADO_OPORTUNIDAD,
  ESTADO_RECHAZADO,
  TIPO_ACUERDO_MARCO,
  TIPO_CONTRATO_BASADO,
  TIPO_SUBVENCION,
  nombreDe,
  textoCoordinadores,
} from "./opciones";
import { usePerfil } from "../hooks/usePerfil";
import { CambiarTipo, ReabrirProyecto, SelectorCoordinadores } from "./AccionesProyecto";
import { UNIDADES, duracionDesdeFechas, finDesdeDuracion, textoDuracion } from "./duracion";
import { aniosDelProyecto, alinear, repartir, sumar } from "./importes";
import { ESTILOS } from "../lib/estilos";
import { mensajeDeError } from "../lib/errores";
import { formatearImporte, formatearFecha } from "../lib/formato";
import BuscadorCliente from "../componentes/BuscadorCliente";
import CampoImporte from "../componentes/CampoImporte";
import CampoFecha from "../componentes/CampoFecha";
import AreaTexto from "../componentes/AreaTexto";
import Propuesta from "./Propuesta";

const clases = ESTILOS.claro;
// Lo que cuenta la pestaña Fee Estimate mientras no se toque
const FEE_SIN_CAMBIOS = { hayCambios: false, datos: null, bloqueo: null };

// Valores del formulario a partir de un proyecto existente o de un acuerdo marco (nuevo contrato basado)
function valoresIniciales(proyecto, acuerdoMarco) {
  const esNuevoBasado = !proyecto && !!acuerdoMarco;
  return {
    nombre: nombreDe(proyecto),
    tipo: proyecto?.tipo ?? (esNuevoBasado ? TIPO_CONTRATO_BASADO : ""),
    cliente: proyecto?.cliente ?? acuerdoMarco?.cliente ?? "",
    importe: proyecto?.importe ?? "",
    importes_anuales: (proyecto?.importes_anuales ?? []).map((f) => ({ anio: f.anio, importe: f.importe })),
    estado: proyecto?.estado ?? ESTADO_OPORTUNIDAD,
    descripcion: proyecto?.descripcion ?? "",
    comentarios: proyecto?.comentarios ?? "",
    fecha_inicio: proyecto?.fecha_inicio ?? "",
    fecha_fin: proyecto?.fecha_fin ?? "",
    duracion: proyecto?.duracion ?? "",
    unidad_duracion: proyecto?.unidad_duracion || "Meses",
    coordinadores: (proyecto?.coordinadores ?? []).map((c) => c.usuario),
    facturacion: proyecto?.facturacion ?? "",
    canarias: !!proyecto?.canarias,
    motivo_rechazo: proyecto?.motivo_rechazo ?? "",
    subtipo: proyecto?.subtipo ?? "",
    lider_proyecto: proyecto?.lider_proyecto ?? "",
    miembros_consorcio: proyecto?.miembros_consorcio ?? "",
  };
}

// Pestañas bajo la cabecera. La propuesta solo existe para proyectos ya guardados.
const PESTANAS = [
  { clave: "datos", etiqueta: "Datos" },
  { clave: "propuesta", etiqueta: "Fee Estimate" },
];

function Pestanas({ activa, onCambiar, propuestaDisponible }) {
  return (
    <div role="tablist" className="grid grid-cols-2 border-b border-salvia-900/10">
      {PESTANAS.map(({ clave, etiqueta }) => {
        const deshabilitada = clave === "propuesta" && !propuestaDisponible;
        const activo = activa === clave;
        return (
          <button
            key={clave}
            type="button"
            role="tab"
            aria-selected={activo}
            disabled={deshabilitada}
            title={deshabilitada ? "Guarda el proyecto para preparar su fee" : undefined}
            onClick={() => onCambiar(clave)}
            className={`-mb-px border-b-2 py-3 text-sm font-semibold uppercase tracking-wider transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
              activo
                ? "border-salvia-900 text-salvia-950"
                : "border-transparent text-salvia-950/50 hover:text-salvia-950"
            }`}
          >
            {etiqueta}
          </button>
        );
      })}
    </div>
  );
}

// --- Piezas del modo detalle ---

function Dato({ etiqueta, children, ancho }) {
  return (
    <div className={ancho ? "sm:col-span-2" : ""}>
      <dt className={clases.etiqueta}>{etiqueta}</dt>
      <dd className="whitespace-pre-line text-sm text-salvia-950">{children || "—"}</dd>
    </div>
  );
}

function TituloSeccion({ children }) {
  return (
    <h3 className="border-t border-salvia-900/10 pt-4 text-sm font-bold sm:col-span-2">{children}</h3>
  );
}

// --- Piezas del modo edición ---

function Selector({ etiqueta, valor, opciones, onChange, vacio }) {
  return (
    <label className="block">
      <span className={clases.etiqueta}>{etiqueta}</span>
      <select className={clases.campo} value={valor} onChange={(e) => onChange(e.target.value)}>
        {vacio && <option value="">{vacio}</option>}
        {opciones.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </label>
  );
}

// Campo que no se puede modificar en edición (heredado, fijo o "Set Only Once")
function CampoLectura({ etiqueta, valor }) {
  return (
    <div>
      <span className={clases.etiqueta}>{etiqueta}</span>
      <div className="w-full cursor-not-allowed rounded-lg border border-salvia-900/10 bg-salvia-900/5 px-3 py-2 text-sm text-salvia-950/60">
        {valor || "—"}
      </div>
    </div>
  );
}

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

  // Posibles coordinadores para el selector. Solo se piden al editar (null = no lanzar la petición)
  const { data: respuestaResponsables } = useFrappeGetCall(
    "prototipo.api.responsables.listar_responsables",
    undefined,
    editando ? undefined : null
  );
  const responsables = respuestaResponsables?.message ?? [];

  const esSubvencion = datos.tipo === TIPO_SUBVENCION;

  // Subtipos de subvención (los mantiene un administrador desde el Desk). Solo se piden al editar una subvención.
  const { data: subtipos } = useFrappeGetDocList(
    "Subtipo Subvencion",
    { fields: ["name"], orderBy: { field: "name", order: "asc" }, limit: 100 },
    editando && esSubvencion ? undefined : null
  );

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

  const cambiar = (campo, valor) => setDatos((d) => ({ ...d, [campo]: valor }));

  // Fecha de fin y duración: al cambiar una, se recalcula la otra (el servidor lo repite al guardar).
  const cambiarFin = (fin) =>
    setDatos((d) => ({ ...d, fecha_fin: fin, duracion: duracionDesdeFechas(d.fecha_inicio, fin, d.unidad_duracion) }));

  const cambiarDuracion = (duracion) =>
    setDatos((d) => ({
      ...d,
      duracion,
      fecha_fin: finDesdeDuracion(d.fecha_inicio, duracion, d.unidad_duracion) || d.fecha_fin,
    }));

  // Misma fecha de fin, expresada en la otra unidad (sin fin, el número se reinterpreta y mueve el fin)
  const cambiarUnidad = (unidad) =>
    setDatos((d) =>
      d.fecha_inicio && d.fecha_fin
        ? { ...d, unidad_duracion: unidad, duracion: duracionDesdeFechas(d.fecha_inicio, d.fecha_fin, unidad) }
        : { ...d, unidad_duracion: unidad, fecha_fin: finDesdeDuracion(d.fecha_inicio, d.duracion, unidad) || d.fecha_fin }
    );

  // Al cambiar el inicio: con fecha de fin, se recalcula la duración; sin ella, el fin a partir de la duración
  const cambiarInicio = (inicio) =>
    setDatos((d) =>
      d.fecha_fin
        ? { ...d, fecha_inicio: inicio, duracion: duracionDesdeFechas(inicio, d.fecha_fin, d.unidad_duracion) }
        : { ...d, fecha_inicio: inicio, fecha_fin: finDesdeDuracion(inicio, d.duracion, d.unidad_duracion) }
    );
  // Importe por año: una fila por año natural. Sin filas guardadas (o sin tocar), el reparto por
  // defecto sigue al importe; con filas, se conservan. Si la suma no cuadra con el importe total se
  // avisa (de más o de menos), pero se puede guardar igualmente.
  const anios = aniosDelProyecto(datos.fecha_inicio, datos.fecha_fin);
  const filasAnuales = datos.importes_anuales.length
    ? alinear(datos.importes_anuales, anios)
    : repartir(datos.importe, anios);
  const sumaAnual = sumar(filasAnuales);
  const diferenciaAnual = sumaAnual - (Number(datos.importe) || 0);
  const anualNoCuadra = anios.length > 0 && Math.abs(diferenciaAnual) > 0.005;

  const cambiarAnual = (anio, valor) =>
    cambiar("importes_anuales", filasAnuales.map((f) => (f.anio === anio ? { ...f, importe: valor } : f)));
  const repartirAnual = () => cambiar("importes_anuales", repartir(datos.importe, anios));

  // Al crear: un proyecto nuevo que pasa a necesitar fee vuelve a oportunidad si estaba aceptado. (En un
  // proyecto que ya existe, el tipo se cambia con «Cambiar tipo», que le da un código nuevo.)
  const cambiarTipo = (tipo) =>
    setDatos((d) => ({
      ...d,
      tipo,
      estado:
        esNuevo && TIPOS_CON_FEE.includes(tipo) && ESTADOS_CON_FEE.includes(d.estado) ? ESTADO_OPORTUNIDAD : d.estado,
    }));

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

    const valores = {
      nombre: datos.nombre.trim(),
      importe: datos.importe === "" ? 0 : Number(datos.importe),
      estado: datos.estado,
      descripcion: datos.descripcion.trim() || null,
      comentarios: datos.comentarios.trim() || null,
      fecha_inicio: datos.fecha_inicio || null,
      fecha_fin: datos.fecha_fin || null,
      duracion: datos.duracion === "" || datos.duracion == null ? null : Number(datos.duracion),
      unidad_duracion: datos.unidad_duracion,
      importes_anuales: filasAnuales.map((f) => ({ anio: f.anio, importe: Number(f.importe) || 0 })),
      coordinadores: datos.coordinadores.map((usuario) => ({ usuario })),
      facturacion: datos.facturacion.trim() || null,
      canarias: datos.canarias ? 1 : 0,
      motivo_rechazo: esRechazado ? datos.motivo_rechazo.trim() || null : null,
    };
    // El cliente y el tipo de un contrato basado los fija el servidor (herencia del acuerdo). El tipo de un
    // proyecto que ya existe solo cambia con «Cambiar tipo».
    if (!esBasado) {
      valores.cliente = datos.cliente || null;
      if (esNuevo) valores.tipo = datos.tipo;
    }
    if (esSubvencion) {
      valores.subtipo = datos.subtipo || null;
      valores.lider_proyecto = datos.lider_proyecto || null;
      valores.miembros_consorcio = datos.miembros_consorcio || null;
    }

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
  const etiquetaCliente = esSubvencion ? "Donante" : "Cliente";
  // Campos obligatorios para guardar (mismo criterio que el servidor: Proyecto.validar_obligatorios).
  // El importe puede ser 0, pero no puede quedar vacío.
  const faltan = [
    !datos.nombre.trim() && "nombre",
    !datos.tipo && "tipo",
    !datos.cliente && etiquetaCliente.toLowerCase(),
    !datos.estado && "estado",
    (datos.importe === "" || datos.importe == null) && "importe",
  ].filter(Boolean);
  // Solo con algo cambiado; los obligatorios de los datos, si se guardan los datos
  const datosValidos = faltan.length === 0 && !faltaMotivo;
  const puedeGuardar = !guardando && hayCambiosFicha && (!datosCambiados || datosValidos) && !fee.bloqueo;

  // --- Cuerpo en modo detalle ---
  const vistaDetalle = !esNuevo && (
    <dl className="grid gap-5 overflow-y-auto p-6 sm:grid-cols-2">
      {cerrado && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-salvia-900/5 px-4 py-3 text-sm text-salvia-950/80 ring-1 ring-salvia-900/15 sm:col-span-2"
        >
          <span>
            <span className="mr-1">🔒</span>
            <span className="font-semibold text-salvia-950">Proyecto cerrado.</span> Se puede consultar, pero no
            modificar, ni imputar ni planificar horas. Las facturas y su plan de facturación siguen abiertos.
          </span>
          {puedeReabrir && (
            <button
              type="button"
              onClick={() => setReabriendo(true)}
              className="rounded-md bg-white px-3 py-1 text-xs font-semibold text-salvia-950 ring-1 ring-salvia-900/20 hover:bg-salvia"
            >
              Reabrir
            </button>
          )}
        </div>
      )}
      <div className="sm:col-span-2">
        <dt className={clases.etiqueta}>Nombre</dt>
        <dd className="text-lg font-semibold leading-snug text-salvia-950">{nombreDe(proyecto) || "—"}</dd>
      </div>
      <Dato etiqueta="Tipo">{proyecto.tipo}</Dato>
      <Dato etiqueta={proyecto.tipo === TIPO_SUBVENCION ? "Donante" : "Cliente"}>
        {proyecto.cliente}
      </Dato>
      <Dato etiqueta="Estado">{proyecto.estado}</Dato>
      <Dato etiqueta="Importe total (sin IVA)">{formatearImporte(proyecto.importe)}</Dato>
      <Dato etiqueta="Fecha de alta">{formatearFecha(proyecto.fecha_alta)}</Dato>
      <Dato etiqueta="Fecha de inicio">{formatearFecha(proyecto.fecha_inicio)}</Dato>
      <Dato etiqueta="Fecha de fin">{formatearFecha(proyecto.fecha_fin)}</Dato>
      <Dato etiqueta="Duración">{textoDuracion(proyecto.duracion, proyecto.unidad_duracion)}</Dato>
      <Dato etiqueta={(proyecto.coordinadores ?? []).length > 1 ? "Coordinadores" : "Coordinador"}>
        {textoCoordinadores(proyecto)}
      </Dato>
      <Dato etiqueta="Canarias">{proyecto.canarias ? "Sí (factura sin IVA)" : "No"}</Dato>
      {proyecto.tipo === TIPO_SUBVENCION && <Dato etiqueta="IVA">0 % (las subvenciones van sin IVA)</Dato>}
      {proyecto.codigos_anteriores && (
        <Dato etiqueta="Códigos anteriores (ya no vigentes)">
          <span className="font-mono">{proyecto.codigos_anteriores}</span>
        </Dato>
      )}
      <Dato etiqueta="Facturación" ancho>{proyecto.facturacion}</Dato>

      {proyecto.importes_anuales?.length > 0 && (
        <Dato etiqueta="Importe por año (sin IVA)" ancho>
          {proyecto.importes_anuales
            .map((f, i) => `Año ${i + 1} (${f.anio}): ${formatearImporte(f.importe)}`)
            .join("\n")}
          {(() => {
            const diferencia = sumar(proyecto.importes_anuales) - (Number(proyecto.importe) || 0);
            if (Math.abs(diferencia) <= 0.005) return null;
            return (
              <span className="mt-1 block text-xs font-semibold text-amber-800">
                La suma por año tiene {formatearImporte(Math.abs(diferencia))} {diferencia > 0 ? "más" : "menos"} que
                el importe total.
              </span>
            );
          })()}
        </Dato>
      )}

      {proyecto.tipo === TIPO_ACUERDO_MARCO && (
        <>
          <Dato etiqueta="Importe consumido (sin IVA)">{formatearImporte(proyecto.importe_consumido)}</Dato>
          <Dato etiqueta="Importe disponible (sin IVA)">{formatearImporte(proyecto.importe_disponible)}</Dato>
        </>
      )}

      {proyecto.acuerdo_marco && (
        <Dato etiqueta="Acuerdo marco">
          <span className="font-mono font-semibold">{proyecto.acuerdo_marco}</span>
        </Dato>
      )}

      {proyecto.tipo === TIPO_SUBVENCION && (
        <>
          <TituloSeccion>Datos de la subvención</TituloSeccion>
          <Dato etiqueta="Subtipo">{proyecto.subtipo}</Dato>
          <Dato etiqueta="Líder del proyecto" ancho>
            {proyecto.lider_proyecto}
          </Dato>
          <Dato etiqueta="Miembros del consorcio" ancho>
            {proyecto.miembros_consorcio}
          </Dato>
        </>
      )}

      {proyecto.estado === ESTADO_RECHAZADO && (
        <>
          <TituloSeccion>Motivo de rechazo</TituloSeccion>
          <Dato etiqueta="" ancho>
            {proyecto.motivo_rechazo}
          </Dato>
        </>
      )}

      <TituloSeccion>Descripción</TituloSeccion>
      <Dato etiqueta="" ancho>
        {proyecto.descripcion}
      </Dato>

      <TituloSeccion>Comentarios</TituloSeccion>
      <Dato etiqueta="" ancho>
        {proyecto.comentarios}
      </Dato>
    </dl>
  );

  // --- Cuerpo en modo edición ---
  const vistaEdicion = (
    <div className="grid gap-5 overflow-y-auto p-6 sm:grid-cols-2">
      {/* Nombre: el campo principal, con el que se identifica el proyecto en toda la aplicación */}
      <label className="block sm:col-span-2">
        <span className={clases.etiqueta}>Nombre *</span>
        <input
          type="text"
          autoFocus={esNuevo}
          className={`${clases.campo} text-base font-semibold`}
          placeholder="Nombre identificativo del proyecto"
          value={datos.nombre}
          onChange={(e) => cambiar("nombre", e.target.value)}
        />
      </label>

      {/* Tipo: se elige al crear. Después se cambia con «Cambiar tipo» (le da un código nuevo), salvo en
          los contratos basados y en los acuerdos marco que ya tienen contratos basados */}
      {esNuevo && !esBasado ? (
        <Selector
          etiqueta="Tipo *"
          valor={datos.tipo}
          opciones={TIPOS_SUELTOS}
          onChange={cambiarTipo}
          vacio="Selecciona un tipo"
        />
      ) : (
        <div>
          <CampoLectura etiqueta="Tipo" valor={datos.tipo} />
          {!tipoBloqueado && (
            <button
              type="button"
              onClick={() => (hayCambios ? setError("Guarda o cancela los cambios antes de cambiar el tipo.") : setCambiandoTipo(true))}
              className="mt-1 text-xs font-semibold text-salvia-800 underline-offset-2 hover:underline"
            >
              Cambiar tipo (genera un código nuevo)
            </button>
          )}
        </div>
      )}

      {/* Cliente: heredado en los contratos basados */}
      {esBasado ? (
        <CampoLectura etiqueta="Cliente" valor={datos.cliente} />
      ) : (
        <BuscadorCliente
          valor={datos.cliente}
          onChange={(v) => cambiar("cliente", v)}
          clases={clases}
          etiqueta={etiquetaCliente}
          obligatorio
          placeholder={`Selecciona un ${etiquetaCliente.toLowerCase()}`}
        />
      )}

      <Selector
        etiqueta="Estado *"
        valor={datos.estado}
        opciones={estadosPosibles}
        onChange={(v) => cambiar("estado", v)}
      />

      {esRechazado && (
        <div className="sm:col-span-2">
          <AreaTexto
            etiqueta={motivoObligatorio ? "Motivo de rechazo *" : "Motivo de rechazo"}
            valor={datos.motivo_rechazo}
            onChange={(v) => cambiar("motivo_rechazo", v)}
            clases={clases}
            filas={3}
            placeholder="Por qué se ha rechazado el proyecto"
          />
          {faltaMotivo && (
            <p className="mt-1 text-xs text-red-700">Indica el motivo de rechazo para poder guardar.</p>
          )}
        </div>
      )}

      <CampoImporte
        etiqueta="Importe total (sin IVA) *"
        valor={datos.importe}
        onChange={(v) => cambiar("importe", v)}
        clases={clases}
      />

      <CampoLectura
        etiqueta="Fecha de alta"
        valor={esNuevo ? "Se asignará al guardar" : formatearFecha(proyecto.fecha_alta)}
      />

      <label className="block">
        <span className={clases.etiqueta}>Fecha de inicio</span>
        <CampoFecha
          etiqueta="Fecha de inicio"
          className={clases.campo}
          valor={datos.fecha_inicio}
          max={datos.fecha_fin || undefined}
          onChange={cambiarInicio}
        />
      </label>

      <div className="space-y-3 rounded-lg border border-salvia-900/10 p-4 sm:col-span-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className={clases.etiqueta}>Duración</span>
          <span className="text-xs text-salvia-950/50">Cambia la fecha de fin o la duración: la otra se calcula sola.</span>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <label className="block">
            <span className={clases.etiqueta}>Fecha de fin</span>
            <CampoFecha
              etiqueta="Fecha de fin"
              className={clases.campo}
              valor={datos.fecha_fin}
              min={datos.fecha_inicio || undefined}
              onChange={cambiarFin}
            />
          </label>

          <label className="block">
            <span className={clases.etiqueta}>Número</span>
            <input
              type="number"
              min="0"
              step="any"
              inputMode="decimal"
              className={clases.campo}
              value={datos.duracion}
              onChange={(e) => cambiarDuracion(e.target.value)}
            />
          </label>

          <label className="block">
            <span className={clases.etiqueta}>Unidad</span>
            <select
              className={clases.campo}
              value={datos.unidad_duracion}
              onChange={(e) => cambiarUnidad(e.target.value)}
            >
              {UNIDADES.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </label>
        </div>

        {!datos.fecha_inicio && Number(datos.duracion) > 0 && (
          <p className="text-xs text-salvia-950/60">Indica la fecha de inicio para calcular la fecha de fin.</p>
        )}
      </div>

      {anios.length > 0 && (
        <div className="space-y-3 rounded-lg border border-salvia-900/10 p-4 sm:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={clases.etiqueta}>Importe por año (sin IVA)</span>
            <span className={`text-xs tabular-nums ${anualNoCuadra ? "font-semibold text-amber-800" : "text-salvia-950/50"}`}>
              Suma {formatearImporte(sumaAnual)} de {formatearImporte(Number(datos.importe) || 0)}
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            {filasAnuales.map((f, i) => (
              <div key={f.anio}>
                <div className="mb-1 text-sm font-medium text-salvia-950">
                  Año {i + 1} <span className="text-xs font-normal text-salvia-950/50">· {f.anio}</span>
                </div>
                <CampoImporte etiqueta="" valor={f.importe} onChange={(v) => cambiarAnual(f.anio, v)} clases={clases} />
              </div>
            ))}
          </div>

          {anualNoCuadra && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 ring-1 ring-amber-200"
            >
              <span>
                <span className="font-semibold">Aviso:</span> la suma por año tiene{" "}
                {formatearImporte(Math.abs(diferenciaAnual))} {diferenciaAnual > 0 ? "más" : "menos"} que el importe
                total. Puedes guardarlo así o repartirlo de nuevo.
              </span>
              <button
                type="button"
                onClick={repartirAnual}
                className="rounded-md bg-white px-3 py-1 font-semibold text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100"
              >
                Repartir a partes iguales
              </button>
            </div>
          )}
        </div>
      )}

      <div className="sm:col-span-2">
        <SelectorCoordinadores
          valor={datos.coordinadores}
          opciones={responsables}
          actuales={proyecto?.coordinadores ?? []}
          onChange={(v) => cambiar("coordinadores", v)}
          clases={clases}
        />
      </div>

      <label className="flex items-center gap-2 pb-2 text-sm text-salvia-950 sm:col-span-2">
        <input
          type="checkbox"
          className="h-4 w-4 accent-salvia-900"
          checked={datos.canarias}
          onChange={(e) => cambiar("canarias", e.target.checked)}
        />
        Canarias
        <span className="text-salvia-950/50">
          (factura sin IVA){esSubvencion && " · Las subvenciones van siempre sin IVA (0 %)."}
        </span>
      </label>

      <div className="sm:col-span-2">
        <AreaTexto
          etiqueta="Facturación"
          valor={datos.facturacion}
          onChange={(v) => cambiar("facturacion", v)}
          clases={clases}
          filas={2}
          placeholder="Cómo se factura (p. ej., mensual; no se factura, reconocimiento mensual lineal)"
        />
      </div>

      {esSubvencion && (
        <>
          <TituloSeccion>Datos de la subvención</TituloSeccion>
          <Selector
            etiqueta="Subtipo"
            valor={datos.subtipo}
            opciones={(subtipos ?? []).map((s) => s.name)}
            onChange={(v) => cambiar("subtipo", v)}
            vacio="Sin subtipo"
          />
          <label className="block sm:col-span-2">
            <span className={clases.etiqueta}>Líder del proyecto</span>
            <input
              type="text"
              className={clases.campo}
              placeholder="Entidad que lidera la ejecución (p. ej., un ayuntamiento)"
              value={datos.lider_proyecto}
              onChange={(e) => cambiar("lider_proyecto", e.target.value)}
            />
          </label>
          <div className="sm:col-span-2">
            <AreaTexto
              etiqueta="Miembros del consorcio"
              valor={datos.miembros_consorcio}
              onChange={(v) => cambiar("miembros_consorcio", v)}
              clases={clases}
              filas={2}
              placeholder="Resto de entidades participantes (informativo)"
            />
          </div>
        </>
      )}

      <div className="sm:col-span-2">
        <AreaTexto
          etiqueta="Descripción"
          valor={datos.descripcion}
          onChange={(v) => cambiar("descripcion", v)}
          clases={clases}
          placeholder="Opcional: descripción detallada del proyecto"
        />
      </div>

      <div className="sm:col-span-2">
        <AreaTexto
          etiqueta="Comentarios"
          valor={datos.comentarios}
          onChange={(v) => cambiar("comentarios", v)}
          clases={clases}
          filas={2}
          placeholder="Opcional"
        />
      </div>

      <p className="text-xs text-salvia-950/50 sm:col-span-2">
        {"Los campos marcados con * son obligatorios. "}
        {esNuevo && "El código se generará automáticamente al guardar. "}
        {exigeFee &&
          (esNuevo
            ? "Para pasarlo a aceptado, guárdalo primero y prepara su fee estimate. "
            : "Para pasar a aceptado hace falta un fee estimate con horas o costes en al menos un año y un importe mayor que 0. ")}
        {esBasado && (
          <>
            Contrato basado del acuerdo marco{" "}
            <span className="font-mono font-semibold text-salvia-950">
              {acuerdoMarco?.name ?? proyecto?.acuerdo_marco}
            </span>
            : tipo y cliente se heredan del acuerdo.{" "}
          </>
        )}
        {esNuevoBasado &&
          "Solo restan del saldo los contratos basados aceptados."}
      </p>
    </div>
  );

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

         <Pestanas activa={pestana} onCambiar={setPestana} propuestaDisponible={!esNuevo} />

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

            {editando ? vistaEdicion : vistaDetalle}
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
                className="rounded-lg px-4 py-2 text-sm font-medium text-salvia-950/60 hover:bg-salvia-900/5 hover:text-salvia-950"
              >
                Cancelar
              </button>
              <button
                key="guardar"
                type="submit"
                disabled={!puedeGuardar}
                className="rounded-lg bg-salvia-900 px-5 py-2 text-sm font-semibold text-salvia-200 hover:bg-salvia hover:text-salvia-950 disabled:cursor-not-allowed disabled:opacity-40"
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
              className="rounded-lg bg-salvia-900 px-5 py-2 text-sm font-semibold text-salvia-200 hover:bg-salvia hover:text-salvia-950"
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