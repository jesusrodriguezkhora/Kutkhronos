import { useEffect, useState } from "react";
import { useFrappeGetCall, useFrappePostCall } from "frappe-react-sdk";
import Modal from "../componentes/Modal";
import { mensajeDeError } from "../lib/errores";
import { capitalizar, periodoTexto, textoDias } from "./fechas";

// Poner las vacaciones de un cierre obligatorio a todo el equipo de una vez (CEO y Administración).
// Salen marcadas todas las personas a las que les falta algún día del cierre; se desmarca a quien sea
// una excepción (p. ej., una entrega inaplazable). No se tocan los días ya aceptados ni los pedidos.
export default function AplicarCierre({ ventana, onCerrar, onHecho }) {
  const estado = useFrappeGetCall("prototipo.api.vacaciones.estado_cierre", { ventana: ventana.name });
  const aplicar = useFrappePostCall("prototipo.api.vacaciones.aplicar_cierre");
  const [elegidas, setElegidas] = useState(null);
  const [error, setError] = useState(null);
  const info = estado.data?.message;

  // Al llegar los datos, marcadas todas las personas a las que les falta algún día
  useEffect(() => {
    if (info && elegidas === null) setElegidas(info.personas.filter((p) => p.a_poner.length).map((p) => p.usuario));
  }, [info, elegidas]);

  const alternar = (usuario) =>
    setElegidas((e) => (e.includes(usuario) ? e.filter((u) => u !== usuario) : [...e, usuario]));

  const enviar = async () => {
    setError(null);
    try {
      const r = (await aplicar.call({ ventana: ventana.name, empleados: JSON.stringify(elegidas) })).message;
      onHecho(
        [`Cierre «${ventana.nombre}» puesto a ${r.personas} ${r.personas === 1 ? "persona" : "personas"}. Se les ha avisado por correo.`, ...r.avisos],
        r.avisos.length ? "aviso" : "ok"
      );
      onCerrar();
    } catch (err) {
      setError(mensajeDeError(err));
    }
  };

  const conDias = info?.personas.filter((p) => p.a_poner.length) ?? [];

  return (
    <Modal
      titulo={`Aplicar cierre: ${ventana.nombre}`}
      subtitulo={capitalizar(periodoTexto(ventana.fecha_inicio, ventana.fecha_fin))}
      onCerrar={onCerrar}
      ancho="max-w-lg"
    >
      <div className="space-y-3 overflow-y-auto p-5 text-sm">
        {estado.isLoading && <p className="text-salvia-950/50">Cargando…</p>}
        {estado.error && <p className="text-red-700">{mensajeDeError(estado.error)}</p>}
        {info && (
          <>
            <p className="text-salvia-950/70">
              Se pondrán como vacaciones aceptadas los {textoDias(info.dias.length)} laborables del cierre a las personas
              marcadas, y cada una recibirá un correo. Desmarca a quien no deba cogerlo.
            </p>
            <ul className="divide-y divide-salvia-900/10 rounded-xl border border-salvia-900/10">
              {info.personas.map((p) => {
                const completo = !p.a_poner.length;
                return (
                  <li key={p.usuario}>
                    <label className={`flex items-center gap-3 px-3 py-2 ${completo ? "opacity-60" : "cursor-pointer hover:bg-salvia-50"}`}>
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-salvia-900"
                        disabled={completo}
                        checked={!completo && Boolean(elegidas?.includes(p.usuario))}
                        onChange={() => alternar(p.usuario)}
                      />
                      <span className="min-w-0 flex-1 truncate font-medium">{p.nombre}</span>
                      <span className="shrink-0 text-xs text-salvia-950/60">
                        {completo
                          ? "Ya lo tiene"
                          : `Se le ponen ${textoDias(p.a_poner.length)}${p.ya ? ` (ya tiene ${p.ya})` : ""}`}
                        {p.pendientes ? ` · ${p.pendientes} pedidos sin aceptar` : ""}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        {error && (
          <p className="whitespace-pre-line rounded-lg border-l-4 border-red-300 bg-red-50 px-3 py-2 text-red-700">{error}</p>
        )}
      </div>
      <div className="flex justify-end gap-3 border-t border-salvia-900/10 px-5 py-3">
        <button
          type="button"
          onClick={onCerrar}
          className="rounded-lg px-4 py-2 text-sm font-medium text-salvia-950/60 hover:bg-salvia-900/5 hover:text-salvia-950"
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={enviar}
          disabled={!elegidas?.length || aplicar.loading || !conDias.length}
          className="rounded-lg bg-salvia-900 px-5 py-2 text-sm font-semibold text-salvia-200 hover:bg-salvia hover:text-salvia-950 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {aplicar.loading ? "Aplicando…" : `Aplicar a ${elegidas?.length ?? 0}`}
        </button>
      </div>
    </Modal>
  );
}
