import { formatearEntero, formatearFecha } from "../lib/formato";
import { capitalizar, periodoTexto, textoDias } from "./fechas";

const ESTILO_ESTADO = {
  Pendiente: "bg-salvia-100 text-salvia-800 ring-1 ring-inset ring-salvia-300",
  Aceptada: "bg-salvia-700 text-white",
  Rechazada: "bg-red-50 text-red-700 ring-1 ring-inset ring-red-200",
};

export function Estado({ estado }) {
  return (
    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${ESTILO_ESTADO[estado] ?? ""}`}>{estado}</span>
  );
}

const BOTON =
  "rounded-lg border border-salvia-900/20 px-3 py-1.5 text-sm font-medium text-salvia-950 hover:border-salvia-900 hover:bg-salvia";

// Solicitudes pendientes de los demás, para quien aprueba (coordinación, CEO y Administración)
export function SolicitudesPendientes({ solicitudes, onRevisar }) {
  if (!solicitudes.length) {
    return <p className="text-sm text-salvia-950/50">No hay solicitudes pendientes de revisar.</p>;
  }
  return (
    <ul className="divide-y divide-salvia-900/10 overflow-hidden rounded-xl border border-salvia-900/10 bg-white shadow-sm">
      {solicitudes.map((s) => (
        <li key={s.name} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <p className="font-semibold">{s.nombre}</p>
            <p className="text-sm text-salvia-950/70">
              {periodoTexto(s.fecha_inicio, s.fecha_fin)} · {textoDias(s.dias)} laborables
            </p>
            {s.saldo && (
              <p className="text-xs text-salvia-950/50">
                Le quedan {formatearEntero(s.saldo.restantes)} días de {s.saldo.anio}
                {s.saldo.atrasados ? ` y ${formatearEntero(s.saldo.atrasados)} de ${s.saldo.anio_atrasados}` : ""}
                {s.saldo.acumulados ? ` y ${formatearEntero(s.saldo.acumulados)} acumulados` : ""}
                {s.saldo.ventanas?.activas &&
                  (s.saldo.ventanas.maximo_fuera == null
                    ? ` · ${s.saldo.ventanas.fuera} fuera de ventana (prácticas: sin límite)`
                    : ` · ${s.saldo.ventanas.fuera} de ${s.saldo.ventanas.maximo_fuera} fuera de ventana (con las pendientes)`)}
              </p>
            )}
            {s.fuera_ventana > 0 && (
              <p className="text-xs font-medium text-amber-800">
                {s.fuera_ventana === s.dias ? "Toda fuera de ventana" : `${textoDias(s.fuera_ventana)} fuera de ventana`}
              </p>
            )}
          </div>
          <button type="button" onClick={() => onRevisar(s)} className={BOTON}>
            Revisar
          </button>
        </li>
      ))}
    </ul>
  );
}

// Solicitudes de la persona de la sesión, con su estado (y el motivo si se rechazaron)
export function MisSolicitudes({ solicitudes, onAnular }) {
  if (!solicitudes.length) {
    return <p className="text-sm text-salvia-950/50">Todavía no has pedido vacaciones.</p>;
  }
  return (
    <ul className="divide-y divide-salvia-900/10 overflow-hidden rounded-xl border border-salvia-900/10 bg-white shadow-sm">
      {solicitudes.map((s) => (
        <li key={s.name} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{capitalizar(periodoTexto(s.fecha_inicio, s.fecha_fin))}</span>
              <Estado estado={s.estado} />
            </div>
            <p className="text-xs text-salvia-950/50">
              {textoDias(s.dias)} laborables
              {s.revisado_por && s.fecha_revision
                ? ` · ${s.estado === "Aceptada" ? "Aceptada" : "Rechazada"} por ${s.revisado_por} el ${formatearFecha(s.fecha_revision.slice(0, 10))}`
                : ` · Pedida el ${formatearFecha(s.creation.slice(0, 10))}`}
            </p>
            {s.estado === "Rechazada" && s.motivo_rechazo && (
              <p className="whitespace-pre-line rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
                <span className="font-semibold">Motivo: </span>
                {s.motivo_rechazo}
              </p>
            )}
          </div>
          {s.estado === "Pendiente" && (
            <button type="button" onClick={() => onAnular(s)} className={BOTON}>
              Anular
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
