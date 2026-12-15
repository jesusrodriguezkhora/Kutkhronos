import { useMemo, useState } from "react";
import { useFrappeGetCall, useFrappePostCall } from "frappe-react-sdk";
import Modal from "../componentes/Modal";
import { mensajeDeError } from "../lib/errores";
import { capitalizar, periodoTexto, textoDias } from "./fechas";
import { Estado } from "./Solicitudes";

const ESTADOS = ["Pendiente", "Aceptada", "Rechazada"];

const SELECT =
  "rounded-lg border border-salvia-900/20 bg-white px-2.5 py-1.5 text-sm focus:border-salvia-900 focus:outline-none focus:ring-1 focus:ring-salvia-900";

// Borrar vacaciones de otras personas (coordinación, CEO y Administración, prototipo.api.vacaciones.borrar):
// solicitudes pendientes, aceptadas (pedidas o puestas) y rechazadas, y días puestos a mano en la
// planificación. Se filtra por año, persona y estado, se marcan (pulsando en la fila) y se borran de una
// vez, después de confirmar. Las aceptadas se quitan también de la planificación. No se avisa por correo.
export default function BorrarVacaciones({ anioInicial, anioInicio, onCerrar, onHecho }) {
  const [anio, setAnio] = useState(anioInicial);
  const [persona, setPersona] = useState("");
  const [estado, setEstado] = useState("");
  const [elegidas, setElegidas] = useState([]);
  const [confirmando, setConfirmando] = useState(false);
  const [error, setError] = useState(null);

  const lista = useFrappeGetCall("prototipo.api.vacaciones.listar_borrables", { anio });
  const borrar = useFrappePostCall("prototipo.api.vacaciones.borrar");
  const vacaciones = useMemo(() => lista.data?.message?.vacaciones ?? [], [lista.data]);

  const personas = useMemo(() => {
    const mapa = new Map(vacaciones.map((v) => [v.empleado, v.nombre]));
    return [...mapa].sort((a, b) => a[1].localeCompare(b[1], "es"));
  }, [vacaciones]);
  const visibles = vacaciones.filter((v) => (!persona || v.empleado === persona) && (!estado || v.estado === estado));
  const todasMarcadas = visibles.length > 0 && visibles.every((v) => elegidas.includes(v.clave));
  const marcadas = vacaciones.filter((v) => elegidas.includes(v.clave));
  const diasMarcados = marcadas.reduce((n, v) => n + (v.dias || 0), 0);

  const alternar = (clave) => {
    setConfirmando(false);
    setElegidas((e) => (e.includes(clave) ? e.filter((c) => c !== clave) : [...e, clave]));
  };
  const alternarTodas = () => {
    setConfirmando(false);
    const claves = visibles.map((v) => v.clave);
    setElegidas((e) => (todasMarcadas ? e.filter((c) => !claves.includes(c)) : [...new Set([...e, ...claves])]));
  };
  const cambiarAnio = (valor) => {
    setAnio(Number(valor));
    setElegidas([]);
    setConfirmando(false);
  };

  const enviar = async () => {
    setError(null);
    const elementos = marcadas.map((v) =>
      v.tipo === "solicitud"
        ? { solicitud: v.solicitud }
        : { empleado: v.empleado, fecha_inicio: v.fecha_inicio, fecha_fin: v.fecha_fin }
    );
    try {
      const r = (await borrar.call({ elementos: JSON.stringify(elementos) })).message;
      onHecho([`${r.borradas === 1 ? "Borrada 1 vacación" : `Borradas ${r.borradas} vacaciones`} (${textoDias(diasMarcados)}).`], "ok");
      onCerrar();
    } catch (err) {
      setConfirmando(false);
      setError(mensajeDeError(err));
    }
  };

  const anioActual = new Date().getFullYear();
  const anios = [];
  for (let a = Math.min(anioInicio ?? anioActual, anioActual) - 1; a <= anioActual + 1; a++) anios.push(a);

  return (
    <Modal
      titulo="Borrar vacaciones"
      subtitulo="Solicitudes de cualquier estado y vacaciones puestas en la planificación"
      onCerrar={onCerrar}
      ancho="max-w-3xl"
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-salvia-900/10 px-5 py-3">
        <select aria-label="Año" value={anio} onChange={(e) => cambiarAnio(e.target.value)} className={SELECT}>
          {anios.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
        <select aria-label="Persona" value={persona} onChange={(e) => setPersona(e.target.value)} className={SELECT}>
          <option value="">Todas las personas</option>
          {personas.map(([usuario, nombre]) => (
            <option key={usuario} value={usuario}>
              {nombre}
            </option>
          ))}
        </select>
        <select aria-label="Estado" value={estado} onChange={(e) => setEstado(e.target.value)} className={SELECT}>
          <option value="">Todos los estados</option>
          {ESTADOS.map((e) => (
            <option key={e} value={e}>
              {e === "Aceptada" ? "Aceptadas" : e === "Pendiente" ? "Pendientes" : "Rechazadas"}
            </option>
          ))}
        </select>
        {visibles.length > 0 && (
          <button
            type="button"
            onClick={alternarTodas}
            className="ml-auto rounded-lg px-2.5 py-1.5 text-sm font-medium text-salvia-950/70 hover:bg-salvia-900/5 hover:text-salvia-950"
          >
            {todasMarcadas ? "Desmarcar las de la lista" : `Marcar las ${visibles.length} de la lista`}
          </button>
        )}
      </div>

      <div className="min-h-[12rem] space-y-3 overflow-y-auto p-5 text-sm">
        {lista.isLoading && <p className="text-salvia-950/50">Cargando…</p>}
        {lista.error && <p className="text-red-700">{mensajeDeError(lista.error)}</p>}
        {!lista.isLoading && !lista.error && visibles.length === 0 && (
          <p className="text-salvia-950/50">No hay vacaciones que borrar con estos filtros.</p>
        )}
        {visibles.length > 0 && (
          <ul className="divide-y divide-salvia-900/10 rounded-xl border border-salvia-900/10">
            {visibles.map((v) => {
              const marcada = elegidas.includes(v.clave);
              return (
                <li key={v.clave}>
                  <button
                    type="button"
                    aria-pressed={marcada}
                    onClick={() => alternar(v.clave)}
                    className={`flex w-full items-center gap-3 px-3 py-2 text-left ${marcada ? "bg-red-50" : "hover:bg-salvia-50"}`}
                  >
                    <span
                      aria-hidden="true"
                      className={`grid h-4 w-4 shrink-0 place-items-center rounded border text-[10px] font-bold ${
                        marcada ? "border-red-600 bg-red-600 text-white" : "border-salvia-900/30 bg-white"
                      }`}
                    >
                      {marcada ? "✓" : ""}
                    </span>
                    <span className="w-44 shrink-0 truncate font-medium">{v.nombre}</span>
                    <span className="min-w-0 flex-1 truncate">
                      {capitalizar(periodoTexto(v.fecha_inicio, v.fecha_fin))}
                      <span className="text-salvia-950/50"> · {textoDias(v.dias || 0)}</span>
                    </span>
                    {v.tipo === "planificacion" && (
                      <span className="shrink-0 text-xs text-salvia-950/50">Puesta en la planificación</span>
                    )}
                    <span className="shrink-0">
                      <Estado estado={v.estado} />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {error && (
          <p className="whitespace-pre-line rounded-lg border-l-4 border-red-300 bg-red-50 px-3 py-2 text-red-700">{error}</p>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-salvia-900/10 px-5 py-3">
        {confirmando && (
          <p className="mr-auto text-sm text-red-700">
            Se borrarán {marcadas.length === 1 ? "1 vacación" : `${marcadas.length} vacaciones`} ({textoDias(diasMarcados)})
            y no se puede deshacer. No se avisa por correo.
          </p>
        )}
        <button
          type="button"
          onClick={confirmando ? () => setConfirmando(false) : onCerrar}
          className="rounded-lg px-4 py-2 text-sm font-medium text-salvia-950/60 hover:bg-salvia-900/5 hover:text-salvia-950"
        >
          {confirmando ? "No, volver" : "Cancelar"}
        </button>
        <button
          type="button"
          onClick={confirmando ? enviar : () => setConfirmando(true)}
          disabled={!marcadas.length || borrar.loading}
          className="rounded-lg bg-red-700 px-5 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {borrar.loading ? "Borrando…" : confirmando ? "Sí, borrar" : `Borrar ${marcadas.length || ""}`.trim()}
        </button>
      </div>
    </Modal>
  );
}
