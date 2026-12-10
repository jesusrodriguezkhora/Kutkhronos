import { useState } from "react";
import { useFrappePostCall } from "frappe-react-sdk";
import Modal from "../componentes/Modal";
import AreaTexto from "../componentes/AreaTexto";
import { ESTILOS } from "../lib/estilos";
import { mensajeDeError } from "../lib/errores";
import { formatearEntero } from "../lib/formato";
import { periodoTexto, textoDias } from "./fechas";

// Mismo máximo que prototipo.vacaciones.LONGITUD_MAXIMA_MOTIVO
const LONGITUD_MAXIMA_MOTIVO = 500;

const BOTON_SECUNDARIO =
  "rounded-lg px-4 py-2 text-sm font-medium text-salvia-950/60 hover:bg-salvia-900/5 hover:text-salvia-950";
const BOTON_PRINCIPAL =
  "rounded-lg bg-salvia-900 px-5 py-2 text-sm font-semibold text-salvia-200 hover:bg-salvia hover:text-salvia-950 disabled:cursor-not-allowed disabled:opacity-40";
const BOTON_PELIGRO =
  "rounded-lg bg-red-700 px-5 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-40";

function Dato({ etiqueta, children }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wider text-salvia-950/50">{etiqueta}</dt>
      <dd className="mt-0.5 text-salvia-950">{children}</dd>
    </div>
  );
}

function textoSaldo(saldo) {
  if (!saldo) return "—";
  const atrasados = saldo.atrasados
    ? ` y ${textoDias(saldo.atrasados)} de ${saldo.anio_atrasados} (hasta el 31 de enero)`
    : "";
  const acumulados = saldo.acumulados ? ` y ${textoDias(saldo.acumulados)} acumulados (no caducan)` : "";
  const pendientes = saldo.pendientes ? ` · ${textoDias(saldo.pendientes)} de ${saldo.anio} pedidos sin aceptar` : "";
  return `${formatearEntero(saldo.restantes)} de ${formatearEntero(saldo.cupo)} días de ${saldo.anio}${atrasados}${acumulados}${pendientes}`;
}

// Ventana de una solicitud pendiente.
// - modo "aprobar" (coordinación, CEO y Administración, nunca las propias): aceptar o rechazar con un motivo obligatorio.
// - modo "anular" (quien la pidió): retirarla.
// `onHecho(avisos)`: tras la acción, con los avisos del servidor (semanas por encima del máximo, correo
// que no se ha podido enviar…).
export default function ModalSolicitud({ solicitud, modo, onCerrar, onHecho }) {
  const [rechazando, setRechazando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState(null);
  const aceptar = useFrappePostCall("prototipo.api.vacaciones.aceptar");
  const rechazar = useFrappePostCall("prototipo.api.vacaciones.rechazar");
  const anular = useFrappePostCall("prototipo.api.vacaciones.anular");
  const ocupado = aceptar.loading || rechazar.loading || anular.loading;

  const ejecutar = async (llamada, argumentos) => {
    if (ocupado) return;
    setError(null);
    try {
      const respuesta = await llamada.call({ solicitud: solicitud.name, ...argumentos });
      onHecho(respuesta?.message?.avisos ?? []);
      onCerrar();
    } catch (err) {
      setError(mensajeDeError(err));
    }
  };

  const motivoValido = motivo.trim().length > 0 && motivo.length <= LONGITUD_MAXIMA_MOTIVO;

  return (
    <Modal
      titulo={modo === "aprobar" ? `Vacaciones de ${solicitud.nombre}` : "Tu solicitud de vacaciones"}
      subtitulo="Pendiente de aceptar"
      onCerrar={onCerrar}
      ancho="max-w-lg"
    >
      <div className="space-y-4 overflow-y-auto p-6 text-sm">
        <dl className="grid gap-4 sm:grid-cols-2">
          <Dato etiqueta="Periodo">{periodoTexto(solicitud.fecha_inicio, solicitud.fecha_fin)}</Dato>
          <Dato etiqueta="Días laborables">{formatearEntero(solicitud.dias)}</Dato>
          {modo === "aprobar" && (
            <div className="sm:col-span-2">
              <Dato etiqueta="Le quedan">{textoSaldo(solicitud.saldo)}</Dato>
            </div>
          )}
        </dl>

        {modo === "aprobar" && !rechazando && (
          <p className="text-salvia-950/60">
            Al aceptarlas pasan a la planificación y {solicitud.nombre} recibe un correo. Si las rechazas, tendrás
            que indicar el motivo, que también se le envía por correo.
          </p>
        )}
        {modo === "anular" && (
          <p className="text-salvia-950/60">
            Mientras nadie la acepte, puedes retirarla. Los días vuelven a quedar libres para pedirlos de nuevo.
          </p>
        )}

        {rechazando && (
          <div className="space-y-1">
            <AreaTexto
              etiqueta="Motivo del rechazo"
              valor={motivo}
              onChange={setMotivo}
              clases={ESTILOS.claro}
              placeholder="Se enviará por correo a quien las pidió"
            />
            <p className={`text-right text-xs ${motivo.length > LONGITUD_MAXIMA_MOTIVO ? "text-red-700" : "text-salvia-950/50"}`}>
              {motivo.length} / {LONGITUD_MAXIMA_MOTIVO}
            </p>
          </div>
        )}

        {error && (
          <p className="whitespace-pre-line rounded-lg border-l-4 border-red-300 bg-red-50 px-3 py-2 text-red-700">
            {error}
          </p>
        )}
      </div>

      <div className="flex flex-wrap justify-end gap-3 border-t border-salvia-900/10 px-6 py-4">
        {modo === "anular" && (
          <>
            <button type="button" onClick={onCerrar} className={BOTON_SECUNDARIO}>
              Cerrar
            </button>
            <button type="button" disabled={ocupado} onClick={() => ejecutar(anular)} className={BOTON_PELIGRO}>
              {anular.loading ? "Anulando…" : "Anular solicitud"}
            </button>
          </>
        )}
        {modo === "aprobar" && !rechazando && (
          <>
            <button type="button" onClick={() => setRechazando(true)} className={BOTON_SECUNDARIO}>
              Rechazar…
            </button>
            <button type="button" disabled={ocupado} onClick={() => ejecutar(aceptar)} className={BOTON_PRINCIPAL}>
              {aceptar.loading ? "Aceptando…" : "Aceptar vacaciones"}
            </button>
          </>
        )}
        {modo === "aprobar" && rechazando && (
          <>
            <button type="button" onClick={() => setRechazando(false)} className={BOTON_SECUNDARIO}>
              Volver
            </button>
            <button
              type="button"
              disabled={ocupado || !motivoValido}
              onClick={() => ejecutar(rechazar, { motivo: motivo.trim() })}
              className={BOTON_PELIGRO}
            >
              {rechazar.loading ? "Rechazando…" : "Rechazar y enviar el motivo"}
            </button>
          </>
        )}
      </div>
    </Modal>
  );
}
