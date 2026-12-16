import { useState } from "react";
import { useFrappeGetCall, useFrappePostCall } from "frappe-react-sdk";
import Modal from "../componentes/Modal";
import { ESTILOS } from "../lib/estilos";
import { mensajeDeError } from "../lib/errores";
import { TIPOS_SUELTOS, nombreDe } from "./opciones";

const BOTON_SECUNDARIO =
  "rounded-lg px-4 py-2 text-sm font-medium text-salvia-950/60 hover:bg-salvia-900/5 hover:text-salvia-950";
const BOTON_PRINCIPAL =
  "rounded-lg bg-salvia-900 px-5 py-2 text-sm font-semibold text-salvia-200 hover:bg-salvia hover:text-salvia-950 disabled:cursor-not-allowed disabled:opacity-40";

function Error({ texto }) {
  if (!texto) return null;
  return (
    <p className="mx-6 mb-2 whitespace-pre-line rounded-lg border-l-4 border-salvia-900 bg-salvia-100 px-3 py-2 text-sm text-salvia-950">
      {texto}
    </p>
  );
}

// Coordinadores del proyecto: uno o varios. Se añaden con el desplegable y se quitan con la ✕ de cada uno.
// Si alguno de los actuales ya no está activo, se conserva (con su nombre) para no perderlo al guardar.
// valor: [usuario]; opciones: [{name, full_name}] (prototipo.api.responsables.listar_responsables);
// actuales: [{usuario, nombre}] del proyecto guardado.
export function SelectorCoordinadores({ valor, opciones, actuales, onChange, clases }) {
  const nombres = Object.fromEntries([
    ...actuales.map((c) => [c.usuario, c.nombre]),
    ...opciones.map((u) => [u.name, u.full_name || u.name]),
  ]);
  const disponibles = opciones.filter((u) => !valor.includes(u.name));

  return (
    <div>
      <span className={clases.etiqueta}>Coordinadores</span>
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-salvia-900/15 bg-white px-2 py-2">
        {valor.map((usuario) => (
          <span
            key={usuario}
            className="inline-flex items-center gap-1 rounded-full bg-salvia-100 py-1 pl-3 pr-1 text-sm text-salvia-950 ring-1 ring-salvia-900/10"
          >
            {nombres[usuario] || usuario}
            <button
              type="button"
              aria-label={`Quitar a ${nombres[usuario] || usuario}`}
              title="Quitar"
              onClick={() => onChange(valor.filter((u) => u !== usuario))}
              className="grid h-5 w-5 place-items-center rounded-full text-salvia-950/50 hover:bg-salvia-900 hover:text-salvia-200"
            >
              ×
            </button>
          </span>
        ))}
        <select
          aria-label="Añadir coordinador"
          value=""
          onChange={(e) => e.target.value && onChange([...valor, e.target.value])}
          className="min-w-[12rem] flex-1 rounded-md border-0 bg-transparent py-1 text-sm text-salvia-950/70 focus:ring-2 focus:ring-salvia"
        >
          <option value="">{valor.length ? "+ Añadir otro coordinador" : "+ Añadir coordinador"}</option>
          {disponibles.map((u) => (
            <option key={u.name} value={u.name}>
              {u.full_name || u.name}
            </option>
          ))}
        </select>
      </div>
      <p className="mt-1 text-xs text-salvia-950/50">
        Todos cuentan como coordinadores del proyecto (filtros, dashboard, planificación, plan de facturación).
      </p>
    </div>
  );
}

// Cambiar el tipo de un proyecto: le da el código de la serie del tipo nuevo (con el año de su código
// actual) y conserva todo lo que tiene enlazado. Antes se muestra el código nuevo previsto.
export function CambiarTipo({ proyecto, onCerrar, onCambiado }) {
  const [tipo, setTipo] = useState("");
  const [error, setError] = useState(null);
  const { data, error: errorPrevia, isLoading } = useFrappeGetCall(
    "prototipo.api.proyectos.previsualizar_cambio_tipo",
    { proyecto: proyecto.name, tipo },
    tipo ? undefined : null,
    { revalidateOnFocus: false }
  );
  const previa = tipo ? data?.message : null;
  const { call, loading } = useFrappePostCall("prototipo.api.proyectos.cambiar_tipo_proyecto");

  const confirmar = async () => {
    setError(null);
    try {
      await call({ proyecto: proyecto.name, tipo });
      onCambiado();
    } catch (err) {
      setError(mensajeDeError(err));
    }
  };

  return (
    <Modal titulo="Cambiar el tipo del proyecto" subtitulo={nombreDe(proyecto)} onCerrar={onCerrar} ancho="max-w-lg">
      <div className="space-y-4 p-6 text-sm text-salvia-950/80">
        <label className="block">
          <span className={ESTILOS.claro.etiqueta}>Nuevo tipo</span>
          <select className={ESTILOS.claro.campo} value={tipo} onChange={(e) => setTipo(e.target.value)} autoFocus>
            <option value="">Selecciona el tipo nuevo</option>
            {TIPOS_SUELTOS.filter((t) => t !== proyecto.tipo).map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>

        {tipo && isLoading && <p className="text-salvia-950/50">Calculando el código nuevo…</p>}
        {tipo && errorPrevia && <p className="text-red-700">{mensajeDeError(errorPrevia)}</p>}

        {previa && (
          <>
            <dl className="grid grid-cols-2 gap-3 rounded-lg bg-salvia-900/5 p-4">
              <div>
                <dt className="text-xs text-salvia-950/50">Tipo actual</dt>
                <dd className="font-medium text-salvia-950">{previa.tipo_actual}</dd>
              </div>
              <div>
                <dt className="text-xs text-salvia-950/50">Nuevo tipo</dt>
                <dd className="font-medium text-salvia-950">{previa.tipo_nuevo}</dd>
              </div>
              <div>
                <dt className="text-xs text-salvia-950/50">Código actual</dt>
                <dd className="font-mono font-semibold text-salvia-950 line-through decoration-red-700/60">
                  {previa.codigo_actual}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-salvia-950/50">Nuevo código previsto</dt>
                <dd className="font-mono font-semibold text-salvia-950">{previa.codigo_nuevo}</dd>
              </div>
            </dl>
            <p>
              Vas a cambiar el tipo de este proyecto de <strong>{previa.tipo_actual}</strong> a{" "}
              <strong>{previa.tipo_nuevo}</strong>. Esta modificación generará un nuevo código de proyecto y
              sustituirá el código anterior. ¿Deseas continuar?
            </p>
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 ring-1 ring-amber-200">
              <span className="font-semibold">El código {previa.codigo_actual} dejará de estar vigente.</span> Se
              conservan sus horas imputadas y planificadas, facturas, gastos, plan de facturación, fee estimate,
              coordinadores, comentarios e historial, que pasan al código nuevo. El código anterior queda anotado
              en el proyecto y se puede seguir buscando por él.
              {previa.iva_a_cero && " Al ser una subvención, su IVA pasa a ser 0 %."}
            </p>
          </>
        )}
      </div>

      <Error texto={error} />

      <div className="flex justify-end gap-3 border-t border-salvia-900/10 px-6 py-4">
        <button type="button" onClick={onCerrar} className={BOTON_SECUNDARIO}>
          Cancelar
        </button>
        <button type="button" onClick={confirmar} disabled={!previa || loading} className={BOTON_PRINCIPAL}>
          {loading ? "Cambiando…" : "Cambiar tipo y código"}
        </button>
      </div>
    </Modal>
  );
}

// Reabrir un proyecto cerrado por error (vuelve a Aceptado). Solo CEO y Administración; hay que escribir
// el código del proyecto para confirmar.
export function ReabrirProyecto({ proyecto, onCerrar, onReabierto }) {
  const [escrito, setEscrito] = useState("");
  const [error, setError] = useState(null);
  const { call, loading } = useFrappePostCall("prototipo.api.proyectos.reabrir_proyecto");
  const coincide = escrito.trim().toUpperCase() === proyecto.name.toUpperCase();

  const confirmar = async () => {
    if (!coincide || loading) return;
    setError(null);
    try {
      await call({ proyecto: proyecto.name, confirmacion: escrito });
      onReabierto();
    } catch (err) {
      setError(mensajeDeError(err));
    }
  };

  return (
    <Modal titulo="Reabrir proyecto" subtitulo={nombreDe(proyecto)} onCerrar={onCerrar} ancho="max-w-lg">
      <div className="space-y-3 p-6 text-sm text-salvia-950/70">
        <p>
          El proyecto <span className="font-mono font-semibold text-salvia-950">{proyecto.name}</span> volverá a
          estar <strong className="text-salvia-950">Aceptado</strong>: se podrá modificar e imputar y planificar
          horas otra vez. Úsalo solo para corregir un cierre por error.
        </p>
        <label className="block pt-2">
          <span className="mb-1.5 block text-salvia-950">
            Escribe <strong className="font-mono">{proyecto.name}</strong> para confirmar:
          </span>
          <input
            type="text"
            autoFocus
            autoComplete="off"
            spellCheck={false}
            className={`${ESTILOS.claro.campo} font-mono`}
            value={escrito}
            onChange={(e) => setEscrito(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && confirmar()}
          />
        </label>
      </div>

      <Error texto={error} />

      <div className="flex justify-end gap-3 border-t border-salvia-900/10 px-6 py-4">
        <button type="button" onClick={onCerrar} className={BOTON_SECUNDARIO}>
          Cancelar
        </button>
        <button type="button" onClick={confirmar} disabled={!coincide || loading} className={BOTON_PRINCIPAL}>
          {loading ? "Reabriendo…" : "Reabrir proyecto"}
        </button>
      </div>
    </Modal>
  );
}
