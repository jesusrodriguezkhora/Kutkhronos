import { useFrappeGetCall, useFrappeGetDocList } from "frappe-react-sdk";
import {
  ESTADO_OPORTUNIDAD,
  ESTADO_RECHAZADO,
  ESTADOS_CON_FEE,
  TIPO_SUBVENCION,
  TIPOS_CON_FEE,
  TIPOS_SUELTOS,
} from "../opciones";
import { SelectorCoordinadores } from "../AccionesProyecto";
import { UNIDADES } from "../duracion";
import { repartir } from "../importes";
import { formatearFecha, formatearImporte } from "../../lib/formato";
import BuscadorCliente from "../../componentes/BuscadorCliente";
import CampoImporte from "../../componentes/CampoImporte";
import CampoFecha from "../../componentes/CampoFecha";
import AreaTexto from "../../componentes/AreaTexto";
import { conDuracion, conFin, conInicio, conUnidad, etiquetaCliente as textoCliente, importesAnuales } from "./datosProyecto";
import { CampoLectura, Selector, TituloSeccion } from "./piezas";
import { ESTILOS } from "../../lib/estilos";

const clases = ESTILOS.claro;

// Pestaña Datos en modo edición (proyecto nuevo, o tras pulsar «Editar»). Los datos y quién los guarda
// son de la ficha (FichaProyecto): aquí solo se pintan los campos y se cambian con setDatos.
// - estadosPosibles, motivoObligatorio, faltaMotivo, exigeFee y tipoBloqueado: reglas que calcula la ficha
// - onCambiarTipo: «Cambiar tipo» de un proyecto ya guardado
export default function FormularioProyecto({
  datos,
  setDatos,
  proyecto,
  acuerdoMarco,
  esNuevo,
  esBasado,
  esNuevoBasado,
  tipoBloqueado,
  estadosPosibles,
  motivoObligatorio,
  faltaMotivo,
  exigeFee,
  onCambiarTipo,
}) {
  const cambiar = (campo, valor) => setDatos((d) => ({ ...d, [campo]: valor }));
  const cambiarFin = (fin) => setDatos((d) => conFin(d, fin));
  const cambiarDuracion = (duracion) => setDatos((d) => conDuracion(d, duracion));
  const cambiarUnidad = (unidad) => setDatos((d) => conUnidad(d, unidad));
  const cambiarInicio = (inicio) => setDatos((d) => conInicio(d, inicio));

  // Al crear: un proyecto nuevo que pasa a necesitar fee vuelve a oportunidad si estaba aceptado. (En un
  // proyecto que ya existe, el tipo se cambia con «Cambiar tipo», que le da un código nuevo.)
  const cambiarTipo = (tipo) =>
    setDatos((d) => ({
      ...d,
      tipo,
      estado:
        esNuevo && TIPOS_CON_FEE.includes(tipo) && ESTADOS_CON_FEE.includes(d.estado) ? ESTADO_OPORTUNIDAD : d.estado,
    }));

  const esSubvencion = datos.tipo === TIPO_SUBVENCION;
  const esRechazado = datos.estado === ESTADO_RECHAZADO;
  const etiquetaCliente = textoCliente(datos.tipo);

  const anual = importesAnuales(datos);
  const cambiarAnual = (anio, valor) =>
    cambiar("importes_anuales", anual.filas.map((f) => (f.anio === anio ? { ...f, importe: valor } : f)));
  const repartirAnual = () => cambiar("importes_anuales", repartir(datos.importe, anual.anios));

  // Posibles coordinadores para el selector
  const { data: respuestaResponsables } = useFrappeGetCall("prototipo.api.responsables.listar_responsables");
  const responsables = respuestaResponsables?.message ?? [];

  // Subtipos de subvención (los mantiene un administrador desde el Desk). Solo se piden en una subvención.
  const { data: subtipos } = useFrappeGetDocList(
    "Subtipo Subvencion",
    { fields: ["name"], orderBy: { field: "name", order: "asc" }, limit: 100 },
    esSubvencion ? undefined : null
  );

  return (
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
    
          {anual.anios.length > 0 && (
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
}