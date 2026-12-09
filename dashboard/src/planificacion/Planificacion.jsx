import { useEffect, useState } from "react";
import { useFrappeGetCall } from "frappe-react-sdk";
import SelectorSemana from "./SelectorSemana";
import EditorSemana from "./EditorSemana";
import ResumenHoras, { SelectorPeriodo } from "./ResumenHoras";
import { primeraSemanaEditable } from "./calculo";
import { lunesActual } from "../imputacion/calculo";
import { usePerfil } from "../hooks/usePerfil";
import { formatearFecha } from "../lib/formato";
import { mensajeDeError } from "../lib/errores";

function Avisos({ semana }) {
  return (
    <div className="space-y-2 text-sm">
      {semana.festivos.length > 0 && (
        <p className="text-salvia-950/70">
          ★ {semana.festivos.map((f) => `${formatearFecha(f.fecha)} · ${f.descripcion}`).join(" — ")}. Esta
          semana tiene {semana.dias_laborables} días laborables.
        </p>
      )}
      {semana.sin_calendario.length > 0 && (
        <p className="rounded-lg border-l-4 border-red-300 bg-red-50 px-3 py-2 text-red-700">
          Todavía no hay calendario de festivos para {semana.sin_calendario.join(" y ")}: los máximos no
          descuentan festivos.
        </p>
      )}
    </div>
  );
}

// Vistas de la página: la semana (la tabla que se edita) y los resúmenes del mes y del año
const VISTAS = [
  ["semana", "Semana"],
  ["mes", "Mes"],
  ["anio", "Año"],
];

export default function Planificacion() {
  // Quien planifica (gestión) abre en la primera semana editable; quien solo consulta, en la actual
  const edita = Boolean(usePerfil()?.edita_planificacion);
  const semanaInicial = () => (edita ? primeraSemanaEditable() : lunesActual());
  const [lunes, setLunes] = useState(semanaInicial);
  const [anio, setAnio] = useState(() => Number(semanaInicial().slice(0, 4)));
  const [mes, setMes] = useState(() => Number(semanaInicial().slice(5, 7)));
  const [cambiosPendientes, setCambiosPendientes] = useState(false);
  const [vista, setVista] = useState("semana");

  const semanasMes = useFrappeGetCall(
    "prototipo.api.planificacion.semanas_del_mes",
    { anio, mes },
    vista === "semana" ? undefined : null
  );
  const semanas = semanasMes.data?.message?.semanas ?? [];

  // Mientras no haya semana elegida (null), no se pide nada. Sin recargar al volver a la pestaña:
  // si otra persona guarda mientras editas, al guardar se te avisa en vez de perder lo que llevas.
  const { data, error, isLoading, mutate } = useFrappeGetCall(
    "prototipo.api.planificacion.obtener_semana",
    { lunes },
    lunes && vista === "semana" ? undefined : null,
    { revalidateOnFocus: false, revalidateOnReconnect: false }
  );
  const info = data?.message;

  // Antes de salir de una semana con cambios sin guardar
  const puedeSalir = () =>
    !cambiosPendientes || window.confirm("Hay cambios sin guardar en esta semana. ¿Descartarlos?");

  const elegirSemana = (nuevo) => {
    if (nuevo !== lunes && puedeSalir()) setLunes(nuevo);
  };

  // Al cambiar de mes: la semana actual si es de ese mes; si no, la primera del mes (cuando lleguen)
  const cambiarMes = (nuevoAnio, nuevoMes) => {
    if (!puedeSalir()) return;
    const actual = semanaInicial();
    const prefijo = `${nuevoAnio}-${String(nuevoMes).padStart(2, "0")}`;
    setAnio(nuevoAnio);
    setMes(nuevoMes);
    setLunes(actual.startsWith(prefijo) ? actual : null);
  };

  const irASemanaActual = () => {
    if (!puedeSalir()) return;
    const actual = semanaInicial();
    setAnio(Number(actual.slice(0, 4)));
    setMes(Number(actual.slice(5, 7)));
    setLunes(actual);
  };

  useEffect(() => {
    if (!lunes && semanas.length) setLunes(semanas[0].lunes);
  }, [lunes, semanas]);

  // Al salir de la semana se pierde lo no guardado (el editor desaparece)
  const cambiarVista = (nueva) => {
    if (nueva === vista || !puedeSalir()) return;
    setCambiosPendientes(false);
    setVista(nueva);
  };

  // Desde el resumen del mes, abrir una semana; desde el del año, un mes
  const abrirSemana = (nuevo) => {
    setLunes(nuevo);
    setVista("semana");
  };
  const abrirMes = (nuevoMes) => {
    setMes(nuevoMes);
    setVista("mes");
  };
  const cambiarPeriodo = (nuevoAnio, nuevoMes) => {
    setAnio(nuevoAnio);
    if (nuevoMes) setMes(nuevoMes);
    // Al volver a la semana, la primera del periodo elegido
    setLunes(null);
  };

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="text-3xl font-bold tracking-tight">Planificación</h1>
          {cambiosPendientes && (
            <span
              role="status"
              className="rounded-full bg-red-50 px-3 py-1 text-sm font-medium text-red-700 ring-1 ring-red-200"
            >
              Hay cambios sin guardar
            </span>
          )}
        </div>
        <div role="tablist" aria-label="Vista" className="inline-flex rounded-full border border-salvia-900/15 bg-white p-1">
          {VISTAS.map(([clave, etiqueta]) => (
            <button
              key={clave}
              type="button"
              role="tab"
              aria-selected={vista === clave}
              onClick={() => cambiarVista(clave)}
              className={`rounded-full px-4 py-1.5 text-sm font-medium transition-colors ${
                vista === clave ? "bg-salvia-900 text-salvia-200" : "text-salvia-950/70 hover:bg-salvia"
              }`}
            >
              {etiqueta}
            </button>
          ))}
        </div>
      </div>

      {vista !== "semana" && (
        <>
          <SelectorPeriodo anio={anio} mes={vista === "mes" ? mes : null} onCambiar={cambiarPeriodo} />
          <ResumenHoras
            anio={anio}
            mes={vista === "mes" ? mes : null}
            onAbrirSemana={abrirSemana}
            onAbrirMes={abrirMes}
          />
        </>
      )}

      {vista === "semana" && (
        <>
          <SelectorSemana
            anio={anio}
            mes={mes}
            semanas={semanas}
            semanaActual={semanaInicial()}
            textoVolver={edita ? "Volver a la semana a planificar" : "Volver a la semana actual"}
            marcaActual={edita ? "a planificar" : "actual"}
            lunes={lunes}
            cargando={semanasMes.isLoading}
            onCambiarMes={cambiarMes}
            onCambiarSemana={elegirSemana}
            onIrASemanaActual={irASemanaActual}
          />

          {semanasMes.error && <p className="text-sm text-red-600">{mensajeDeError(semanasMes.error)}</p>}
          {lunes && isLoading && <p className="text-sm text-salvia-950/50">Cargando semana…</p>}
          {lunes && error && <p className="text-sm text-red-600">{mensajeDeError(error)}</p>}

          {lunes && info && (
            <>
              <Avisos semana={info.semana} />
              {/* key: el editor empieza de cero al cambiar de semana y después de guardar */}
              <EditorSemana
                key={`${lunes}|${info.modificado ?? ""}`}
                info={info}
                lunes={lunes}
                onGuardado={(nueva) => mutate({ message: nueva }, { revalidate: false })}
                onCambiosPendientes={setCambiosPendientes}
              />
            </>
          )}
        </>
      )}
    </section>
  );
}
