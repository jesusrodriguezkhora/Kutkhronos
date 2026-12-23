import { ESTADO_RECHAZADO, TIPO_ACUERDO_MARCO, TIPO_SUBVENCION, nombreDe, textoCoordinadores } from "../opciones";
import { textoDuracion } from "../duracion";
import { sumar } from "../importes";
import { formatearFecha, formatearImporte } from "../../lib/formato";
import { Dato, TituloSeccion } from "./piezas";
import { ESTILOS } from "../../lib/estilos";

const clases = ESTILOS.claro;

// Pestaña Datos de un proyecto guardado, en modo detalle (sin pulsar «Editar»). En un proyecto cerrado,
// un aviso y, para CEO y Administración (puedeReabrir), el botón «Reabrir».
export default function DetalleProyecto({ proyecto, cerrado, puedeReabrir, onReabrir }) {
  return (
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
                onClick={onReabrir}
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
}