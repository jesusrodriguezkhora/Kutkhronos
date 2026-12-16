import { useMemo, useState } from "react";
import { useFrappeGetCall } from "frappe-react-sdk";
import FilaEmpleado from "./FilaEmpleado";
import AltaEmpleado from "./AltaEmpleado";
import EditarEmpleado from "./EditarEmpleado";
import ConfirmarEliminacion from "../componentes/ConfirmarEliminacion";
import IconoBuscar from "../componentes/IconoBuscar";
import { ANCHO_MINIMO, ANCHO_MINIMO_LABORAL, GRID, GRID_LABORAL } from "./tabla";
import { ESTILOS } from "../lib/estilos";
import { normalizar } from "../lib/texto";
import { mensajeDeError } from "../lib/errores";
import CosteHora from "./CosteHora";

// Pestañas de Recursos › Empleados. Coste hora: el coste por hora de cada posición y año (solo CEO y
// Administración, como toda la página).
const PESTANAS = [
  { clave: "empleados", etiqueta: "Empleados" },
  { clave: "coste", etiqueta: "Coste hora" },
];

export default function Empleados() {
  const [pestana, setPestana] = useState("empleados");
  return (
    <section>
      <div role="tablist" className="mb-6 flex gap-6 border-b border-salvia-900/10">
        {PESTANAS.map(({ clave, etiqueta }) => (
          <button
            key={clave}
            type="button"
            role="tab"
            aria-selected={pestana === clave}
            onClick={() => setPestana(clave)}
            className={`-mb-px border-b-2 pb-2 text-sm font-semibold uppercase tracking-wider transition-colors ${
              pestana === clave
                ? "border-salvia-900 text-salvia-950"
                : "border-transparent text-salvia-950/50 hover:text-salvia-950"
            }`}
          >
            {etiqueta}
          </button>
        ))}
      </div>
      {pestana === "empleados" ? <ListaEmpleados /> : <CosteHora />}
    </section>
  );
}

function ListaEmpleados() {
  const { data, error, isLoading, mutate } = useFrappeGetCall(
    "prototipo.api.empleados.listar_empleados"
  );
  const [busqueda, setBusqueda] = useState("");
  const [altaAbierta, setAltaAbierta] = useState(false);
  const [aEditar, setAEditar] = useState(null);
  const [aEliminar, setAEliminar] = useState(null);

  // Ya cargado por Inicio, así que sale de la caché sin otra petición
  const { data: perfil } = useFrappeGetCall("prototipo.api.sesion.mi_perfil");
  const roles = perfil?.message?.roles_asignables ?? [];
  const veLaborales = Boolean(perfil?.message?.ve_datos_laborales);

  // Si la petición falló, no mostramos datos anteriores
  const empleados = useMemo(() => (error ? [] : data?.message ?? []), [data, error]);

  const filtrados = useMemo(() => {
    const texto = normalizar(busqueda.trim());
    if (!texto) return empleados;
    return empleados.filter((e) =>
      normalizar(`${e.full_name} ${e.email} ${e.mobile_no ?? ""} ${e.rol} ${e.posicion ?? ""}`).includes(texto)
    );
  }, [empleados, busqueda]);

  return (
    <section>
      <div className="mb-6 flex items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Empleados</h1>
          {!isLoading && !error && (
            <p className="mt-1 text-sm text-salvia-950/50">
              {empleados.length} {empleados.length === 1 ? "cuenta" : "cuentas"}
            </p>
          )}
        </div>

        <div className="flex items-center gap-3">
          <div className="relative w-72">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-salvia-950/40">
              <IconoBuscar />
            </span>
            <input
              type="search"
              aria-label="Buscar empleados"
              placeholder="Buscar por nombre, correo, teléfono o rol"
              className={`${ESTILOS.claro.campo} pl-9`}
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
            />
          </div>
          <button
            onClick={() => setAltaAbierta(true)}
            className="rounded-full bg-salvia px-5 py-2.5 text-sm font-semibold text-salvia-950 hover:bg-salvia-900 hover:text-salvia-200"
          >
            Nuevo empleado
          </button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <div
          className={`${
            veLaborales ? ANCHO_MINIMO_LABORAL : ANCHO_MINIMO
          } overflow-hidden rounded-xl border border-salvia-900/10`}
        >
          <div
            className={`${veLaborales ? GRID_LABORAL : GRID} bg-salvia-900 px-4 py-3 text-xs font-semibold uppercase tracking-wider text-salvia-200`}
          >
            <span>Nombre</span>
            <span>Correo</span>
            <span>Teléfono</span>
            <span>Rol</span>
            {veLaborales && (
              <>
                <span>Posición</span>
              </>
            )}
            <span>Estado</span>
            <span>Alta</span>
            <span />
          </div>

          {isLoading && (
            <p className="px-4 py-6 text-sm text-salvia-950/50">Cargando empleados…</p>
          )}
          {error && (
            <p className="px-4 py-6 text-sm text-red-600">
              Error al cargar empleados: {mensajeDeError(error)}
            </p>
          )}
          {!isLoading && !error && filtrados.length === 0 && (
            <p className="px-4 py-6 text-sm text-salvia-950/50">
              {busqueda ? "Ningún empleado coincide con la búsqueda." : "Todavía no hay empleados."}
            </p>
          )}

          <div className="divide-y divide-salvia-900/10 bg-white">
            {filtrados.map((e) => (
              <FilaEmpleado
                key={e.name}
                empleado={e}
                veLaborales={veLaborales}
                onEditar={setAEditar}
                onEliminar={setAEliminar}
              />
            ))}
          </div>
        </div>
      </div>

      {altaAbierta && (
        <AltaEmpleado
          roles={roles}
          veLaborales={veLaborales}
          onCerrar={() => setAltaAbierta(false)}
          onCreado={() => mutate()}
        />
      )}

      {aEditar && (
        <EditarEmpleado
          empleado={aEditar}
          roles={roles}
          veLaborales={veLaborales}
          onCerrar={() => setAEditar(null)}
          onGuardado={() => mutate()}
        />
      )}

      {aEliminar && (
        <ConfirmarEliminacion
          titulo="Eliminar cuenta"
          metodo="prototipo.api.empleados.eliminar_empleado"
          argumentos={{ usuario: aEliminar.name }}
          onCerrar={() => setAEliminar(null)}
          onEliminado={() => mutate()}
        >
          Se borrará de la base de datos la cuenta de{" "}
          <strong className="text-salvia-950">{aEliminar.full_name}</strong> ({aEliminar.email}).
        </ConfirmarEliminacion>
      )}
    </section>
  );
}