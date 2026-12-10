import { useState } from "react";
import { useFrappePostCall } from "frappe-react-sdk";
import Modal from "../Modal";
import IconoBuscar from "../IconoBuscar";
import { ESTILOS } from "../../lib/estilos";
import { mensajeDeError } from "../../lib/errores";
import { CLAVES_COLOR, colorDe } from "./colores";

const clases = ESTILOS.claro;

// Texto sin tildes y en minúsculas, para buscar sin importar cómo se escriba
const normalizar = (texto) =>
  (texto || "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

// Ventana para crear un grupo o cambiar uno (nombre, color y personas) y, si ya existe, borrarlo.
// - `grupo`: el que se edita ({name, nombre, color, miembros, nombres}) o null para crear uno.
// - `inicial`: personas ya marcadas al crear (las que se están viendo en la página).
// - `personas`: [{usuario, nombre}] que se pueden elegir. Si el grupo tiene a alguien que ya no está
//   en la lista (p. ej., una cuenta desactivada), sale al final para poder quitarlo.
// - `onGuardado(miembros)` tras guardar; `onEliminado()` tras borrar.
export default function ModalGrupo({ grupo, inicial = [], personas, yo, onCerrar, onGuardado, onEliminado }) {
  const [nombre, setNombre] = useState(grupo?.nombre ?? "");
  const [color, setColor] = useState(grupo?.color ?? CLAVES_COLOR[0]);
  const [miembros, setMiembros] = useState(grupo?.miembros ?? inicial);
  const [texto, setTexto] = useState("");
  const [borrando, setBorrando] = useState(false);
  const [error, setError] = useState(null);
  const guardar = useFrappePostCall("prototipo.api.grupos.guardar_grupo");
  const eliminar = useFrappePostCall("prototipo.api.grupos.eliminar_grupo");
  const ocupado = guardar.loading || eliminar.loading;

  // Las personas de la lista y, al final, las del grupo que ya no salen en ella
  const conocidas = new Set(personas.map((p) => p.usuario));
  const otras = (grupo?.miembros ?? [])
    .map((u, i) => ({ usuario: u, nombre: grupo.nombres?.[i] ?? u, otra: true }))
    .filter((p) => !conocidas.has(p.usuario));
  const todas = [...personas, ...otras];
  const buscado = normalizar(texto.trim());
  const visibles = buscado ? todas.filter((p) => normalizar(p.nombre).includes(buscado)) : todas;

  const alternar = (usuario) =>
    setMiembros((m) => (m.includes(usuario) ? m.filter((u) => u !== usuario) : [...m, usuario]));

  const completo = nombre.trim() && miembros.length > 0;

  const enviar = async (e) => {
    e.preventDefault();
    if (!completo || ocupado) return;
    setError(null);
    try {
      await guardar.call({ nombre: nombre.trim(), color, miembros: JSON.stringify(miembros), grupo: grupo?.name });
      onGuardado(miembros);
      onCerrar();
    } catch (err) {
      setError(mensajeDeError(err));
    }
  };

  const borrar = async () => {
    if (ocupado) return;
    setError(null);
    try {
      await eliminar.call({ grupo: grupo.name });
      onEliminado();
      onCerrar();
    } catch (err) {
      setError(mensajeDeError(err));
    }
  };

  return (
    <Modal
      titulo={grupo ? `Grupo «${grupo.nombre}»` : "Crear grupo"}
      subtitulo="Lo ven coordinación, CEO y Administración en Planificación de horas y en Vacaciones"
      onCerrar={onCerrar}
      ancho="max-w-lg"
    >
      <form onSubmit={enviar} className="flex min-h-0 flex-col">
        <div className="min-h-0 space-y-4 overflow-y-auto p-6 text-sm">
          <label className="block">
            <span className={clases.etiqueta}>Nombre</span>
            <input
              type="text"
              autoFocus
              maxLength={60}
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder="P. ej., Fondos"
              className={clases.campo}
            />
          </label>

          <div>
            <span className={clases.etiqueta}>Color</span>
            <div role="radiogroup" aria-label="Color" className="flex flex-wrap gap-2">
              {CLAVES_COLOR.map((clave) => {
                const c = colorDe(clave);
                const elegido = clave === color;
                return (
                  <button
                    key={clave}
                    type="button"
                    role="radio"
                    aria-checked={elegido}
                    aria-label={c.nombre}
                    title={c.nombre}
                    onClick={() => setColor(clave)}
                    className={`grid h-8 w-8 place-items-center rounded-full ${c.punto} text-sm font-bold text-white ring-offset-2 ${
                      elegido ? "ring-2 ring-salvia-900" : "hover:ring-2 hover:ring-salvia-900/30"
                    }`}
                  >
                    {elegido && "✓"}
                  </button>
                );
              })}
            </div>
            {nombre.trim() && (
              <p className="mt-2 text-xs text-salvia-950/50">
                Así se verá:{" "}
                <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${colorDe(color).etiqueta}`}>
                  <span className={`h-2 w-2 rounded-full ${colorDe(color).punto}`} aria-hidden="true" />
                  {nombre.trim()}
                </span>
              </p>
            )}
          </div>

          <div>
            <div className="mb-1 flex items-baseline justify-between gap-2">
              <span className={clases.etiqueta}>Personas ({miembros.length})</span>
              {miembros.length > 0 && (
                <button
                  type="button"
                  onClick={() => setMiembros([])}
                  className="text-xs font-medium text-salvia-950/60 hover:text-salvia-950 hover:underline"
                >
                  Quitar todas
                </button>
              )}
            </div>
            <div className="overflow-hidden rounded-lg border border-salvia-900/15">
              <div className="relative border-b border-salvia-900/10 p-2">
                <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-salvia-950/40">
                  <IconoBuscar />
                </span>
                <input
                  type="search"
                  value={texto}
                  onChange={(e) => setTexto(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape" && texto) {
                      e.stopPropagation();
                      setTexto("");
                    }
                  }}
                  placeholder="Buscar persona…"
                  aria-label="Buscar persona"
                  className="w-full rounded-lg border border-salvia-900/15 py-1.5 pl-8 pr-2 text-sm focus:border-salvia-900 focus:outline-none"
                />
              </div>
              <ul className="max-h-64 overflow-y-auto py-1">
                {visibles.length === 0 && <li className="px-3 py-2 text-salvia-950/50">Nadie con ese nombre.</li>}
                {visibles.map((p) => {
                  const marcada = miembros.includes(p.usuario);
                  return (
                    <li key={p.usuario}>
                      {/* Toda la fila añade o quita a la persona */}
                      <button
                        type="button"
                        aria-pressed={marcada}
                        onClick={() => alternar(p.usuario)}
                        className={`flex w-full items-center gap-2 px-3 py-1.5 text-left ${
                          marcada ? "bg-salvia-100 hover:bg-salvia-200/70" : "hover:bg-salvia-50"
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`grid h-4 w-4 shrink-0 place-items-center rounded border text-[0.65rem] leading-none ${
                            marcada ? "border-salvia-900 bg-salvia-900 text-white" : "border-salvia-900/30 bg-white"
                          }`}
                        >
                          {marcada && "✓"}
                        </span>
                        <span className={`truncate ${marcada ? "font-semibold" : ""}`}>{p.nombre}</span>
                        {p.usuario === yo && <span className="shrink-0 text-xs text-salvia-950/50">(tú)</span>}
                        {p.otra && <span className="shrink-0 text-xs text-salvia-950/50">(ya no está en la lista)</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>

          {error && (
            <p className="whitespace-pre-line rounded-lg border-l-4 border-red-300 bg-red-50 px-3 py-2 text-red-700">{error}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-salvia-900/10 px-6 py-4">
          <div>
            {grupo &&
              (borrando ? (
                <span className="flex items-center gap-2 text-sm">
                  <span className="text-red-700">¿Borrar el grupo?</span>
                  <button
                    type="button"
                    disabled={ocupado}
                    onClick={borrar}
                    className="rounded-lg bg-red-700 px-3 py-1.5 font-semibold text-white hover:bg-red-800 disabled:opacity-40"
                  >
                    {eliminar.loading ? "Borrando…" : "Sí, borrar"}
                  </button>
                  <button type="button" onClick={() => setBorrando(false)} className="font-medium text-salvia-950/60 hover:text-salvia-950">
                    No
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setBorrando(true)}
                  className="rounded-lg px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50"
                >
                  Borrar grupo
                </button>
              ))}
          </div>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={onCerrar}
              className="rounded-lg px-4 py-2 text-sm font-medium text-salvia-950/60 hover:bg-salvia-900/5 hover:text-salvia-950"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={!completo || ocupado}
              title={!nombre.trim() ? "Ponle un nombre" : !miembros.length ? "Elige al menos una persona" : undefined}
              className="rounded-lg bg-salvia-900 px-5 py-2 text-sm font-semibold text-salvia-200 hover:bg-salvia hover:text-salvia-950 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {guardar.loading ? "Guardando…" : grupo ? "Guardar cambios" : "Crear grupo"}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
