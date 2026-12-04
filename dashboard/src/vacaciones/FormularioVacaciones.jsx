import { useState } from "react";
import { useFrappePostCall } from "frappe-react-sdk";
import Modal from "../componentes/Modal";
import CampoFecha from "../componentes/CampoFecha";
import { ESTILOS } from "../lib/estilos";
import { mensajeDeError } from "../lib/errores";
import { capitalizar, diasLaborables, periodoTexto, textoDias } from "./fechas";

const clases = ESTILOS.claro;

// Ventana para pedir las vacaciones propias (quedan pendientes) o, quien aprueba (coordinación, CEO y
// Administración), para ponérselas directamente a otra persona (quedan aceptadas).
// `inicial`: {empleado, inicio, fin} si viene del calendario. `personas`: a quién se le pueden poner
// (todos menos uno mismo). `onHecho(lineas, tipo)`: mensaje que se muestra después en la página.
export default function FormularioVacaciones({ asigna, inicial, personas, yo, hoy, anioInicio, festivos, onCerrar, onHecho }) {
  const [empleado, setEmpleado] = useState(inicial?.empleado ?? (asigna ? "" : yo));
  const [inicio, setInicio] = useState(inicial?.inicio ?? "");
  const [fin, setFin] = useState(inicial?.fin ?? "");
  const [error, setError] = useState(null);
  const pedir = useFrappePostCall("prototipo.api.vacaciones.solicitar");
  const asignar = useFrappePostCall("prototipo.api.vacaciones.asignar");
  const enviando = pedir.loading || asignar.loading;

  // Quien pide, desde hoy; quien pone vacaciones a otra persona, también días pasados
  const minimo = asigna ? undefined : hoy;
  // Los días de antes de anioInicio se pueden poner (para probar), pero no gastan saldo
  const noCuentan = inicio && inicio < `${anioInicio}-01-01`;
  const completo = empleado && inicio && fin && fin >= inicio;
  const dias = completo ? diasLaborables(inicio, fin, festivos).length : 0;
  const nombre = personas.find((p) => p.usuario === empleado)?.nombre;

  // Al elegir el primer día, el último pasa a ser el mismo si aún no hay uno válido: así se puede pedir
  // un solo día sin tocar «Hasta»
  const cambiarInicio = (fecha) => {
    setInicio(fecha);
    if (fecha && (!fin || fin < fecha)) setFin(fecha);
  };

  const enviar = async (e) => {
    e.preventDefault();
    if (!completo || enviando) return;
    setError(null);
    try {
      if (asigna) {
        const r = await asignar.call({ empleado, fecha_inicio: inicio, fecha_fin: fin });
        const avisos = r?.message?.avisos ?? [];
        onHecho([`Vacaciones puestas a ${nombre} ${periodoTexto(inicio, fin)}. Se le ha avisado por correo.`, ...avisos], avisos.length ? "aviso" : "ok");
      } else {
        const r = await pedir.call({ fecha_inicio: inicio, fecha_fin: fin });
        onHecho(
          [
            `Has pedido vacaciones ${periodoTexto(inicio, fin)} (${textoDias(r?.message?.dias ?? dias)} laborables). Te llegará un correo cuando las revisen.`,
          ],
          "ok"
        );
      }
      onCerrar();
    } catch (err) {
      setError(mensajeDeError(err));
    }
  };

  return (
    <Modal
      titulo={asigna ? "Poner vacaciones" : "Pedir vacaciones"}
      subtitulo={
        asigna
          ? "Quedan aceptadas directamente y la persona recibe un correo"
          : "Quedan pendientes hasta que coordinación, CEO o Administración las acepten"
      }
      onCerrar={onCerrar}
      ancho="max-w-lg"
    >
      <form onSubmit={enviar} className="flex min-h-0 flex-col">
        <div className="space-y-4 overflow-y-auto p-6 text-sm">
          {asigna && (
            <label className="block">
              <span className={clases.etiqueta}>Persona</span>
              <select className={clases.campo} value={empleado} onChange={(e) => setEmpleado(e.target.value)}>
                <option value="">Elige a quién…</option>
                {personas.map((p) => (
                  <option key={p.usuario} value={p.usuario}>
                    {p.nombre}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <span className={clases.etiqueta}>Desde</span>
              <CampoFecha etiqueta="Desde" valor={inicio} min={minimo} onChange={cambiarInicio} className={clases.campo} />
            </div>
            <div>
              <span className={clases.etiqueta}>Hasta</span>
              <CampoFecha etiqueta="Hasta" valor={fin} min={inicio || minimo} onChange={setFin} className={clases.campo} />
            </div>
          </div>

          <p className="rounded-lg bg-salvia-900/5 px-3 py-2">
            {completo ? (
              <>
                <span className="font-semibold">{capitalizar(periodoTexto(inicio, fin))}</span> ·{" "}
                {dias ? `${textoDias(dias)} laborables` : "ningún día laborable"}
              </>
            ) : (
              <span className="text-salvia-950/60">
                Elige el primer y el último día (para un solo día, el mismo en los dos). Solo cuentan los laborables:
                los fines de semana y los festivos no gastan días.
              </span>
            )}
          </p>

          {noCuentan && (
            <p className="rounded-lg border-l-4 border-amber-400 bg-amber-50 px-3 py-2 text-amber-900">
              Los días de antes de {anioInicio} son de prueba: salen en el calendario pero no gastan días de vacaciones.
            </p>
          )}

          {error && (
            <p className="whitespace-pre-line rounded-lg border-l-4 border-red-300 bg-red-50 px-3 py-2 text-red-700">
              {error}
            </p>
          )}
        </div>

        <div className="flex justify-end gap-3 border-t border-salvia-900/10 px-6 py-4">
          <button
            type="button"
            onClick={onCerrar}
            className="rounded-lg px-4 py-2 text-sm font-medium text-salvia-950/60 hover:bg-salvia-900/5 hover:text-salvia-950"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={!completo || !dias || enviando}
            className="rounded-lg bg-salvia-900 px-5 py-2 text-sm font-semibold text-salvia-200 hover:bg-salvia hover:text-salvia-950 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {enviando ? "Enviando…" : asigna ? "Poner vacaciones" : "Pedir vacaciones"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
