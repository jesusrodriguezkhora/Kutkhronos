import { useState } from "react";
import { useFrappeGetCall, useFrappePostCall } from "frappe-react-sdk";
import Modal from "../componentes/Modal";
import CampoFecha from "../componentes/CampoFecha";
import { ESTILOS } from "../lib/estilos";
import { mensajeDeError } from "../lib/errores";
import { capitalizar, periodoTexto } from "./fechas";
import { COLOR_TIPO, TIPOS, TIPO_CIERRE, TIPO_CORTO, TIPO_VENTANA } from "./ventanas";

const clases = ESTILOS.claro;

const VACIA = { ventana: null, nombre: "", tipo: TIPO_VENTANA, fecha_inicio: "", fecha_fin: "", nota: "" };

// Qué implica cada tipo, bajo el selector
const AYUDA_TIPO = {
  "Ventana recomendada": "Los días de vacaciones dentro cuentan como «en ventana».",
  "Cierre obligatorio": "Vacaciones para todo el equipo. Sus días cuentan como «en ventana».",
  "Día libre extra": "No se trabaja y no gasta vacaciones (como un festivo). P. ej., el Día Khora.",
};

const BOTON =
  "rounded-lg border border-salvia-900/20 px-3 py-1 text-xs font-medium text-salvia-950 hover:border-salvia-900 hover:bg-salvia";

// Ventanas de vacaciones de un año: las crean, cambian y borran CEO y Administración. Todo el equipo
// las ve en Vacaciones. `onCambiado`: para recargar la página después de guardar o borrar.
// `onAplicarCierre(ventana)`: abrir la ventana para poner un cierre obligatorio a todo el equipo.
export default function GestionVentanas({ anioInicial, onCerrar, onCambiado, onAplicarCierre }) {
  const [anio, setAnio] = useState(anioInicial);
  const [form, setForm] = useState(null); // ventana que se está creando o editando
  const [error, setError] = useState(null);
  const lista = useFrappeGetCall("prototipo.api.vacaciones.listar_ventanas", { anio });
  const guardar = useFrappePostCall("prototipo.api.vacaciones.guardar_ventana");
  const eliminar = useFrappePostCall("prototipo.api.vacaciones.eliminar_ventana");
  const ventanas = lista.data?.message ?? [];

  const cambiar = (campo, valor) => setForm((f) => ({ ...f, [campo]: valor }));
  const completo = form && form.nombre.trim() && form.fecha_inicio && form.fecha_fin && form.fecha_fin >= form.fecha_inicio;

  const recargar = () => {
    lista.mutate();
    onCambiado();
  };

  const enviar = async (e) => {
    e.preventDefault();
    if (!completo) return;
    setError(null);
    try {
      await guardar.call({
        ventana: form.ventana || undefined,
        nombre: form.nombre,
        tipo: form.tipo,
        fecha_inicio: form.fecha_inicio,
        fecha_fin: form.fecha_fin,
        nota: form.nota,
      });
      setForm(null);
      recargar();
    } catch (err) {
      setError(mensajeDeError(err));
    }
  };

  const borrar = async (v) => {
    if (!window.confirm(`¿Borrar «${v.nombre}»?`)) return;
    setError(null);
    try {
      await eliminar.call({ ventana: v.name });
      if (form?.ventana === v.name) setForm(null);
      recargar();
    } catch (err) {
      setError(mensajeDeError(err));
    }
  };

  // Al elegir el primer día, el último pasa a ser el mismo si aún no hay uno válido (p. ej., un solo día libre)
  const cambiarInicio = (fecha) =>
    setForm((f) => ({ ...f, fecha_inicio: fecha, fecha_fin: f.fecha_fin && f.fecha_fin >= fecha ? f.fecha_fin : fecha }));

  return (
    <Modal titulo="Ventanas de vacaciones" subtitulo="Las ve todo el equipo en el calendario" onCerrar={onCerrar} ancho="max-w-2xl">
      <div className="space-y-4 overflow-y-auto p-5 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1 rounded-full bg-salvia p-1">
            <button type="button" onClick={() => setAnio(anio - 1)} aria-label="Año anterior" className="grid h-7 w-7 place-items-center rounded-full font-semibold hover:bg-salvia-900 hover:text-salvia-200">
              ‹
            </button>
            <span className="w-14 text-center font-bold">{anio}</span>
            <button type="button" onClick={() => setAnio(anio + 1)} aria-label="Año siguiente" className="grid h-7 w-7 place-items-center rounded-full font-semibold hover:bg-salvia-900 hover:text-salvia-200">
              ›
            </button>
          </div>
          {!form && (
            <button
              type="button"
              onClick={() => setForm({ ...VACIA })}
              className="rounded-lg bg-salvia-900 px-4 py-1.5 text-sm font-semibold text-salvia-200 hover:bg-salvia hover:text-salvia-950"
            >
              Añadir ventana
            </button>
          )}
        </div>

        {lista.isLoading && <p className="text-salvia-950/50">Cargando…</p>}
        {!lista.isLoading && !ventanas.length && (
          <p className="rounded-lg bg-salvia-900/5 px-3 py-2 text-salvia-950/60">
            {anio} no tiene ventanas. Sin ventanas, ese año no se avisa de los días fuera de ventana.
          </p>
        )}
        {ventanas.length > 0 && (
          <ul className="divide-y divide-salvia-900/10 rounded-xl border border-salvia-900/10">
            {ventanas.map((v) => (
              <li key={v.name} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full px-2 py-0.5 text-[0.65rem] font-semibold ring-1 ring-inset ${COLOR_TIPO[v.tipo].etiqueta}`}>
                      {TIPO_CORTO[v.tipo]}
                    </span>
                    <span className="font-semibold">{v.nombre}</span>
                  </div>
                  <p className="text-xs text-salvia-950/60">
                    {capitalizar(periodoTexto(v.fecha_inicio, v.fecha_fin))}
                    {v.nota ? ` · ${v.nota}` : ""}
                  </p>
                </div>
                <div className="flex gap-2">
                  {v.tipo === TIPO_CIERRE && (
                    <button
                      type="button"
                      className="rounded-lg bg-salvia-900 px-3 py-1 text-xs font-semibold text-salvia-200 hover:bg-salvia hover:text-salvia-950"
                      onClick={() => onAplicarCierre(v)}
                    >
                      Aplicar a todos
                    </button>
                  )}
                  <button type="button" className={BOTON} onClick={() => setForm({ ...VACIA, ...v, ventana: v.name, nota: v.nota ?? "" })}>
                    Editar
                  </button>
                  <button type="button" className={BOTON} onClick={() => borrar(v)}>
                    Borrar
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {form && (
          <form onSubmit={enviar} className="space-y-3 rounded-xl border border-salvia-900/15 bg-salvia-50 p-4">
            <h3 className="font-bold">{form.ventana ? "Cambiar ventana" : "Nueva ventana"}</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className={clases.etiqueta}>Nombre</span>
                <input
                  className={clases.campo}
                  value={form.nombre}
                  maxLength={80}
                  placeholder="Semana Santa, Cierre Khora…"
                  onChange={(e) => cambiar("nombre", e.target.value)}
                />
              </label>
              <label className="block">
                <span className={clases.etiqueta}>Tipo</span>
                <select className={clases.campo} value={form.tipo} onChange={(e) => cambiar("tipo", e.target.value)}>
                  {TIPOS.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
              <div>
                <span className={clases.etiqueta}>Desde</span>
                <CampoFecha etiqueta="Desde" valor={form.fecha_inicio} onChange={cambiarInicio} className={clases.campo} />
              </div>
              <div>
                <span className={clases.etiqueta}>Hasta</span>
                <CampoFecha
                  etiqueta="Hasta"
                  valor={form.fecha_fin}
                  min={form.fecha_inicio || undefined}
                  onChange={(f) => cambiar("fecha_fin", f)}
                  className={clases.campo}
                />
              </div>
              <label className="block sm:col-span-2">
                <span className={clases.etiqueta}>Nota (opcional)</span>
                <input
                  className={clases.campo}
                  value={form.nota}
                  placeholder="P. ej., jornada intensiva de 8:00 a 15:00"
                  onChange={(e) => cambiar("nota", e.target.value)}
                />
              </label>
            </div>
            <p className="text-xs text-salvia-950/60">{AYUDA_TIPO[form.tipo]}</p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setForm(null)}
                className="rounded-lg px-3 py-1.5 font-medium text-salvia-950/60 hover:bg-salvia-900/5 hover:text-salvia-950"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={!completo || guardar.loading}
                className="rounded-lg bg-salvia-900 px-4 py-1.5 font-semibold text-salvia-200 hover:bg-salvia hover:text-salvia-950 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {guardar.loading ? "Guardando…" : "Guardar"}
              </button>
            </div>
          </form>
        )}

        {error && (
          <p className="whitespace-pre-line rounded-lg border-l-4 border-red-300 bg-red-50 px-3 py-2 text-red-700">{error}</p>
        )}
      </div>
    </Modal>
  );
}
