import { useState } from "react";
import { useFrappeGetCall } from "frappe-react-sdk";
import TablaFacturas from "./TablaFacturas";
import IconoBuscar from "../componentes/IconoBuscar";
import { ESTILOS } from "../lib/estilos";
import { mensajeDeError } from "../lib/errores";

// Valor del desplegable de año para ver las facturas de todos los años juntas
const TODOS = "todos";

// Filtros y orden de la tabla: viven aquí para que no se pierdan al guardar ni al cambiar de año
const VISTA_INICIAL = { clientes: [], estados: [], proyecto: "", ajustar: false, orden: { clave: "fecha_emision", dir: "asc" } };

// Facturación > Facturas: tabla editable de las facturas emitidas en un año (o en todos)
export default function Facturas() {
  const [anio, setAnio] = useState(() => new Date().getFullYear());
  const [busqueda, setBusqueda] = useState("");
  const [vista, setVista] = useState(VISTA_INICIAL);
  const [cambiosPendientes, setCambiosPendientes] = useState(false);
  // Sube en cada guardado: la tabla se monta de nuevo con lo que devuelve el servidor
  const [version, setVersion] = useState(0);

  const { data: datosAnios, mutate: recargarAnios } = useFrappeGetCall("prototipo.api.facturas.anios_facturas");
  const anios = datosAnios?.message ?? [anio];

  // Sin recargar al volver a la pestaña: si otra persona guarda mientras editas, al guardar se te avisa
  const { data, error, isLoading, mutate } = useFrappeGetCall(
    "prototipo.api.facturas.obtener_facturas",
    { anio },
    undefined,
    { revalidateOnFocus: false, revalidateOnReconnect: false }
  );
  const info = data?.message;

  const cambiarAnio = (valor) => {
    if (cambiosPendientes && !window.confirm(`Hay cambios sin guardar en ${anio}. ¿Descartarlos?`)) return;
    setCambiosPendientes(false);
    setAnio(valor === TODOS ? TODOS : Number(valor));
  };

  // Al eliminar una factura: se vuelve a pedir la tabla (y los años, por si era la última del suyo)
  const alEliminar = async () => {
    await mutate();
    recargarAnios();
    setVersion((v) => v + 1);
  };

  const alGuardar = (nueva) => {
    mutate({ message: nueva }, { revalidate: false });
    setVersion((v) => v + 1);
  };

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-bold tracking-tight">Facturas</h1>
          <select
            aria-label="Año de las facturas"
            value={anio}
            onChange={(e) => cambiarAnio(e.target.value)}
            className="rounded-full border-0 bg-salvia-900 px-4 py-1.5 text-sm font-semibold text-salvia-200 focus:ring-2 focus:ring-salvia"
          >
            {anios.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
            <option value={TODOS}>Todos los años</option>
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
            aria-label="Buscar facturas"
            placeholder="Buscar por número, cliente, proyecto, concepto o comentario"
            className={`${ESTILOS.claro.campo} pl-9`}
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
          />
        </div>
      </div>

      {isLoading && <p className="text-sm text-salvia-950/50">Cargando facturas…</p>}
      {error && <p className="text-sm text-red-600">{mensajeDeError(error)}</p>}

      {info && info.anio === anio && (
        <TablaFacturas
          key={`${anio}|${version}`}
          info={info}
          busqueda={busqueda}
          vista={vista}
          onVista={setVista}
          onGuardado={alGuardar}
          onEliminado={alEliminar}
          onCambiosPendientes={setCambiosPendientes}
        />
      )}
    </section>
  );
}