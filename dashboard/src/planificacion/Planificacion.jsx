import { useCallback, useState } from "react";
import { useFrappeGetCall } from "frappe-react-sdk";
import BarraGrupos from "../componentes/grupos/BarraGrupos";
import EditorSemana from "./EditorSemana";
import ResumenHoras, { SelectorPeriodo } from "./ResumenHoras";
import ComparativaHoras, { SelectorComparacion } from "./ComparativaHoras";
import { BarraSemana, NavegadorSemana } from "./NavegadorSemana";
import { primeraSemanaEditable } from "./calculo";
import { mensajeDeError } from "../lib/errores";

// Vistas de la página: la semana (donde se planifica) y los resúmenes del mes y del año
const VISTAS = [
  ["semana", "Semana"],
  ["mes", "Mes"],
  ["anio", "Año"],
];

// Personas elegidas (se recuerdan en este navegador, como el filtro de vacaciones)
const CLAVE_SELECCION = "planificacion.personas";

function seleccionGuardada() {
  try {
    const valor = JSON.parse(localStorage.getItem(CLAVE_SELECCION));
    return Array.isArray(valor) ? valor : [];
  } catch {
    return [];
  }
}

export default function Planificacion() {
  const objetivo = primeraSemanaEditable();
  const [lunes, setLunes] = useState(objetivo);
  const [anio, setAnio] = useState(() => Number(objetivo.slice(0, 4)));
  const [mes, setMes] = useState(() => Number(objetivo.slice(5, 7)));
  const [cambiosPendientes, setCambiosPendientes] = useState(false);
  const [vista, setVista] = useState("semana");
  // Mes y Año: planificado frente a disponible, o cargado frente a planificado (la semana, solo lo primero)
  const [comparacion, setComparacion] = useState("disponible");
  // Filtros de Mes y Año (los mismos en las dos comparaciones): proyectos elegidos (vacío: todos) y
  // «Mis proyectos / Todos» (null: lo que toque según el rol)
  const [proyectos, setProyectos] = useState([]);
  const [soloMios, setSoloMios] = useState(null);
  const [seleccion, setSeleccionEstado] = useState(seleccionGuardada);

  const setSeleccion = useCallback((usuarios) => {
    setSeleccionEstado(usuarios);
    try {
      localStorage.setItem(CLAVE_SELECCION, JSON.stringify(usuarios));
    } catch {
      // Sin almacenamiento local, la selección dura lo que la página
    }
  }, []);

  // Sin recargar al volver a la pestaña: si otra persona guarda mientras editas, al guardar se te
  // avisa en vez de perder lo que llevas.
  const { data, error, isLoading, mutate } = useFrappeGetCall(
    "prototipo.api.planificacion.obtener_semana",
    { lunes },
    vista === "semana" ? undefined : null,
    { revalidateOnFocus: false, revalidateOnReconnect: false }
  );
  const info = data?.message;

  // Antes de salir de una semana con cambios sin guardar
  const puedeSalir = () =>
    !cambiosPendientes || window.confirm("Hay cambios sin guardar en esta semana. ¿Descartarlos?");

  const elegirSemana = (nuevo) => {
    if (nuevo === lunes || !puedeSalir()) return;
    setCambiosPendientes(false);
    setLunes(nuevo);
  };

  // Al salir de la semana se pierde lo no guardado (el editor desaparece)
  const cambiarVista = (nueva) => {
    if (nueva === vista || !puedeSalir()) return;
    setCambiosPendientes(false);
    if (vista === "semana") {
      // El resumen se abre en el periodo de la semana que se estaba viendo
      setAnio(Number(lunes.slice(0, 4)));
      setMes(Number(lunes.slice(5, 7)));
    }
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
  };

  // La semana y, a su lado, los grupos de personas (pulsar uno filtra la tabla por sus personas)
  const navegador = (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <NavegadorSemana lunes={lunes} objetivo={objetivo} onCambiar={elegirSemana} />
      {info && (
        <BarraGrupos personas={info.empleados} seleccion={seleccion} yo={info.yo} onSeleccion={setSeleccion} />
      )}
    </div>
  );
  // Mes y Año: el resumen de lo planificado frente a lo disponible, o lo cargado frente a lo planificado
  const Resumen = comparacion === "cargado" ? ComparativaHoras : ResumenHoras;
  // Mientras llega la semana (o al cambiar a otra) se ve la anterior; el editor solo con la suya
  const infoDeLaSemana = info && info.semana.lunes === lunes ? info : null;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold tracking-tight">Planificación</h1>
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
        <Resumen
          anio={anio}
          mes={vista === "mes" ? mes : null}
          selectorPeriodo={
            <>
              <SelectorPeriodo anio={anio} mes={vista === "mes" ? mes : null} onCambiar={cambiarPeriodo} />
              <SelectorComparacion valor={comparacion} onCambiar={setComparacion} />
            </>
          }
          seleccion={seleccion}
          onSeleccion={setSeleccion}
          proyectos={proyectos}
          onProyectos={setProyectos}
          soloMios={soloMios}
          onSoloMios={setSoloMios}
          onAbrirSemana={abrirSemana}
          onAbrirMes={abrirMes}
        />
      )}

      {vista === "semana" && (
        <>
          {!infoDeLaSemana && (
            <>
              <BarraSemana navegador={navegador} />
              {isLoading && <p className="text-sm text-salvia-950/50">Cargando semana…</p>}
              {error && <p className="text-sm text-red-600">{mensajeDeError(error)}</p>}
            </>
          )}
          {infoDeLaSemana && (
            // key: el editor empieza de cero al cambiar de semana y después de guardar
            <EditorSemana
              key={`${lunes}|${infoDeLaSemana.modificado ?? ""}`}
              info={infoDeLaSemana}
              lunes={lunes}
              navegador={navegador}
              seleccion={seleccion}
              onSeleccion={setSeleccion}
              onGuardado={(nueva) => mutate({ message: nueva }, { revalidate: false })}
              onCambiosPendientes={setCambiosPendientes}
            />
          )}
        </>
      )}
    </section>
  );
}
