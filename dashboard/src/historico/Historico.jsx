import { useState } from "react";
import { useFrappeGetCall } from "frappe-react-sdk";
import TablaHistorico from "./TablaHistorico";
import IconoBuscar from "../componentes/IconoBuscar";
import { ESTILOS } from "../lib/estilos";
import { mensajeDeError } from "../lib/errores";

// Facturación > Histórico: lo facturado cada mes en cada proyecto, frente a su importe del año
export default function Historico() {
  const [anio, setAnio] = useState(() => new Date().getFullYear());
  const [busqueda, setBusqueda] = useState("");
  const [cambiosPendientes, setCambiosPendientes] = useState(false);
  // Sube en cada guardado: la tabla se monta de nuevo con lo que devuelve el servidor
  const [version, setVersion] = useState(0);

  const { data: datosAnios } = useFrappeGetCall("prototipo.api.historico.anios_historico");
  const anios = datosAnios?.message ?? [anio];

  // Sin recargar al volver a la pestaña: si otra persona guarda mientras editas, al guardar se te avisa
  const { data, error, isLoading, mutate } = useFrappeGetCall(
    "prototipo.api.historico.obtener_historico",
    { anio },
    undefined,
    { revalidateOnFocus: false, revalidateOnReconnect: false }
  );
  const info = data?.message;

  const cambiarAnio = (valor) => {
    if (cambiosPendientes && !window.confirm(`Hay cambios sin guardar en ${anio}. ¿Descartarlos?`)) return;
    setCambiosPendientes(false);
    setAnio(Number(valor));
  };

  const alGuardar = (nuevo) => {
    mutate({ message: nuevo }, { revalidate: false });
    setVersion((v) => v + 1);
  };

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-bold tracking-tight">Histórico</h1>
          <select
            aria-label="Año del histórico"
            value={anio}
            onChange={(e) => cambiarAnio(e.target.value)}
            className="rounded-full border-0 bg-salvia-900 px-4 py-1.5 text-sm font-semibold text-salvia-200 focus:ring-2 focus:ring-salvia"
          >
            {anios.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
          {cambiosPendientes && (
            <span
              role="status"
              className="rounded-full bg-red-50 px-3 py-1 text-sm font-medium text-red-700 ring-1 ring-red-200"
            >
              Hay cambios sin guardar
            </span>
          )}
        </div>

        <div className="relative w-96">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-salvia-950/40">
            <IconoBuscar />
          </span>
          <input
            type="search"
            aria-label="Buscar proyectos"
            placeholder="Buscar por descripción, código o cliente"
            className={`${ESTILOS.claro.campo} pl-9`}
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
          />
        </div>
      </div>

      {isLoading && <p className="text-sm text-salvia-950/50">Cargando histórico…</p>}
      {error && <p className="text-sm text-red-600">{mensajeDeError(error)}</p>}

      {info && info.anio === anio && (
        <TablaHistorico
          key={`${anio}|${version}`}
          info={info}
          busqueda={busqueda}
          onGuardado={alGuardar}
          onCambiosPendientes={setCambiosPendientes}
        />
      )}
    </section>
  );
}