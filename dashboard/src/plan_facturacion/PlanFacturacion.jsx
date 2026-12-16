import { useState } from "react";
import { useFrappeGetCall, useFrappePostCall } from "frappe-react-sdk";
import TablaPlan from "./TablaPlan";
import AnadirProyecto from "./AnadirProyecto";
import IconoBuscar from "../componentes/IconoBuscar";
import { ESTILOS } from "../lib/estilos";
import { mensajeDeError } from "../lib/errores";

// Preferencia del autorrellenado, por navegador. Activado si no se ha tocado.
const CLAVE_AUTORRELLENADO = "plan_facturacion.autorrellenado";
const leerAutorrellenado = () => localStorage.getItem(CLAVE_AUTORRELLENADO) !== "0";

// Facturación > Plan de facturación (antes «Histórico»): lo que se prevé facturar cada mes en cada proyecto,
// frente a su importe del año. CEO y Administración ven todos los proyectos; coordinación, los suyos y los
// que añada a su vista.
export default function PlanFacturacion() {
  const [anio, setAnio] = useState(() => new Date().getFullYear());
  const [busqueda, setBusqueda] = useState("");
  const [cambiosPendientes, setCambiosPendientes] = useState(false);
  const [autorrellenado, setAutorrellenado] = useState(leerAutorrellenado);
  const [anadiendo, setAnadiendo] = useState(false);
  const [errorVista, setErrorVista] = useState(null);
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
  const { call: quitarDeVista } = useFrappePostCall("prototipo.api.historico.quitar_proyecto_plan");

  const cambiarAnio = (valor) => {
    if (cambiosPendientes && !window.confirm(`Hay cambios sin guardar en ${anio}. ¿Descartarlos?`)) return;
    setCambiosPendientes(false);
    setAnio(Number(valor));
  };

  const alternarAutorrellenado = (activo) => {
    localStorage.setItem(CLAVE_AUTORRELLENADO, activo ? "1" : "0");
    setAutorrellenado(activo);
  };

  const recargar = async () => {
    await mutate();
    setCambiosPendientes(false);
    setVersion((v) => v + 1);
  };

  const alGuardar = (nuevo) => {
    mutate({ message: nuevo }, { revalidate: false });
    setVersion((v) => v + 1);
  };

  const quitar = async (proyecto) => {
    setErrorVista(null);
    try {
      await quitarDeVista({ proyecto });
      await recargar();
    } catch (err) {
      setErrorVista(mensajeDeError(err));
    }
  };

  const abrirAnadir = () => {
    if (cambiosPendientes && !window.confirm("Hay cambios sin guardar: al añadir un proyecto se recarga la tabla y se descartan. ¿Seguir?"))
      return;
    setAnadiendo(true);
  };

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-bold tracking-tight">Plan de facturación</h1>
          <select
            aria-label="Año del plan de facturación"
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

        <div className="flex flex-wrap items-center gap-3">
          <label
            className="flex cursor-pointer items-center gap-2 rounded-full bg-white px-3 py-1.5 text-sm text-salvia-950 ring-1 ring-salvia-900/15"
            title="Al escribir un importe, lo que queda del año se reparte a partes iguales entre los meses siguientes que no hayas fijado"
          >
            <input
              type="checkbox"
              className="h-4 w-4 accent-salvia-900"
              checked={autorrellenado}
              onChange={(e) => alternarAutorrellenado(e.target.checked)}
            />
            Autorrellenado
          </label>
          {info && !info.ve_todo && (
            <button
              type="button"
              onClick={abrirAnadir}
              className="rounded-lg border border-dashed border-salvia-900/30 px-3 py-1.5 text-sm font-medium text-salvia-950/70 hover:border-salvia-900 hover:bg-salvia hover:text-salvia-950"
            >
              + Añadir proyecto
            </button>
          )}
          <div className="relative w-80">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-salvia-950/40">
              <IconoBuscar />
            </span>
            <input
              type="search"
              aria-label="Buscar proyectos"
              placeholder="Buscar por nombre, código o cliente"
              className={`${ESTILOS.claro.campo} pl-9`}
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
            />
          </div>
        </div>
      </div>

      {info && !info.ve_todo && (
        <p className="text-sm text-salvia-950/60">
          Ves los proyectos que coordinas y los que has añadido a tu vista. Añadir o quitar un proyecto de tu vista
          no cambia nada del proyecto.
        </p>
      )}

      {isLoading && <p className="text-sm text-salvia-950/50">Cargando plan de facturación…</p>}
      {error && <p className="text-sm text-red-600">{mensajeDeError(error)}</p>}
      {errorVista && <p className="text-sm text-red-600">{errorVista}</p>}

      {info && info.anio === anio && (
        <TablaPlan
          key={`${anio}|${version}`}
          info={info}
          busqueda={busqueda}
          autorrellenado={autorrellenado}
          onGuardado={alGuardar}
          onCambiosPendientes={setCambiosPendientes}
          onQuitar={quitar}
        />
      )}

      {anadiendo && (
        <AnadirProyecto
          onCerrar={() => setAnadiendo(false)}
          onAnadido={async () => {
            setAnadiendo(false);
            await recargar();
          }}
        />
      )}
    </section>
  );
}
