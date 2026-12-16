import { useEffect, useState } from "react";
import { useFrappeGetCall, useFrappePostCall } from "frappe-react-sdk";
import { aNumero, aTexto } from "../facturas/calculo";
import { formatearCosteHora } from "../lib/formato";
import { mensajeDeError } from "../lib/errores";
import { SELECTOR_PILDORA } from "../lib/estilos";

// Recursos › Empleados › Coste hora: coste por hora de cada posición en cada año (solo CEO y Administración).
// Cada hora imputada guarda (congela) el coste de la posición de la persona en el año de su fecha: cambiar un
// coste aquí no cambia las horas que ya están cargadas.
const textos = (filas) => Object.fromEntries(filas.map((f) => [f.posicion, aTexto(f.coste_hora)]));

export default function CosteHora() {
  const [anio, setAnio] = useState(() => new Date().getFullYear());
  const { data, error, isLoading, mutate } = useFrappeGetCall(
    "prototipo.api.costes.obtener_costes",
    { anio },
    undefined,
    { revalidateOnFocus: false }
  );
  const info = data?.message;
  const [valores, setValores] = useState({});
  const [errorGuardar, setErrorGuardar] = useState(null);
  const [guardado, setGuardado] = useState(false);
  const { call, loading } = useFrappePostCall("prototipo.api.costes.guardar_costes");

  useEffect(() => {
    if (info && info.anio === anio) setValores(textos(info.filas));
  }, [info, anio]);

  if (isLoading && !info) return <p className="text-sm text-salvia-950/50">Cargando costes…</p>;
  if (error) return <p className="text-sm text-red-600">{mensajeDeError(error)}</p>;
  if (!info) return null;

  const originales = textos(info.filas);
  const cambiados = Object.keys(valores).filter((p) => (aNumero(valores[p]) ?? null) !== (aNumero(originales[p]) ?? null));
  const invalido = info.filas.find((f) => {
    const n = aNumero(valores[f.posicion] ?? "");
    return (valores[f.posicion] ?? "").trim() !== "" && !(n > 0);
  });
  const quitaUno = info.filas.find((f) => f.coste_hora && (valores[f.posicion] ?? "").trim() === "");
  const hayAnterior = info.filas.some((f) => f.anterior);
  const faltan = info.filas.filter((f) => !(aNumero(valores[f.posicion] ?? "") > 0)).map((f) => f.posicion);

  const copiarAnterior = () =>
    setValores((v) => ({
      ...v,
      ...Object.fromEntries(info.filas.filter((f) => f.anterior && !(aNumero(v[f.posicion] ?? "") > 0)).map((f) => [f.posicion, aTexto(f.anterior)])),
    }));

  const guardar = async () => {
    setErrorGuardar(null);
    setGuardado(false);
    try {
      const respuesta = await call({
        anio,
        costes: Object.fromEntries(cambiados.map((p) => [p, aNumero(valores[p])])),
      });
      await mutate(respuesta, { revalidate: false });
      setGuardado(true);
    } catch (err) {
      setErrorGuardar(mensajeDeError(err));
    }
  };

  const cambiarAnio = (valor) => {
    if (cambiados.length && !window.confirm("Hay cambios sin guardar. ¿Descartarlos?")) return;
    setGuardado(false);
    setErrorGuardar(null);
    setAnio(Number(valor));
  };

  return (
    <section className="max-w-3xl space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-bold tracking-tight">Coste hora</h1>
        <select aria-label="Año" value={anio} onChange={(e) => cambiarAnio(e.target.value)} className={SELECTOR_PILDORA}>
          {info.anios.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
      </div>
      <p className="text-sm text-salvia-950/60">
        Coste por hora de cada posición en {anio}. Las horas que se imputen con fecha de {anio} usan este coste
        según la posición de la persona, y lo conservan aunque después cambie. Modificar un año no toca los demás.
        Director no tiene coste por hora (sus horas cuentan, pero no suman gasto).
      </p>

      {faltan.length > 0 && (
        <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 ring-1 ring-amber-200">
          <span className="font-semibold">Falta el coste de {faltan.join(", ")} en {anio}.</span> Sin él, nadie con esa
          posición podrá imputar horas de {anio}, ni se podrá calcular un fee estimate
          {anio === info.anio_actual ? "" : ` (cuando llegue ${anio})`}.
        </p>
      )}

      <div className="overflow-hidden rounded-xl border border-salvia-900/10 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-salvia-900 text-xs font-semibold uppercase tracking-wider text-salvia-200">
            <tr>
              <th className="px-4 py-3 text-left">Posición</th>
              <th className="px-4 py-3 text-right">Empleados activos</th>
              <th className="px-4 py-3 text-right">Coste hora {anio - 1}</th>
              <th className="px-4 py-3 text-right">Coste hora {anio}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-salvia-900/10">
            {info.filas.map((f) => (
              <tr key={f.posicion}>
                <td className="px-4 py-2 font-medium">{f.posicion}</td>
                <td className="px-4 py-2 text-right tabular-nums text-salvia-950/60">{f.empleados}</td>
                <td className="px-4 py-2 text-right tabular-nums text-salvia-950/60">
                  {f.anterior ? formatearCosteHora(f.anterior) : "—"}
                </td>
                <td className="px-4 py-2">
                  <div className="ml-auto flex w-36 items-center gap-1">
                    <input
                      inputMode="decimal"
                      aria-label={`Coste hora de ${f.posicion} en ${anio}`}
                      value={valores[f.posicion] ?? ""}
                      onChange={(e) => setValores((v) => ({ ...v, [f.posicion]: e.target.value }))}
                      placeholder={f.anterior ? aTexto(f.anterior) : ""}
                      className="w-full rounded-md border border-salvia-900/15 px-2 py-1 text-right tabular-nums outline-none placeholder:text-salvia-950/25 focus:border-salvia-900 focus:ring-2 focus:ring-salvia"
                    />
                    <span className="text-xs text-salvia-950/50">€/h</span>
                  </div>
                  {f.modificado_por && (
                    <div className="mt-0.5 text-right text-xs text-salvia-950/40">por {f.modificado_por}</div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {invalido && <p className="text-sm text-red-700">El coste de {invalido.posicion} tiene que ser un número mayor que cero.</p>}
      {quitaUno && <p className="text-sm text-red-700">El coste de {quitaUno.posicion} no se puede dejar vacío: pon otro valor.</p>}
      {errorGuardar && <p className="whitespace-pre-line text-sm text-red-700">{errorGuardar}</p>}
      {guardado && !cambiados.length && <p className="text-sm text-salvia-800">Costes de {anio} guardados.</p>}

      <div className="flex flex-wrap items-center justify-end gap-3">
        {hayAnterior && faltan.length > 0 && (
          <button
            type="button"
            onClick={copiarAnterior}
            className="mr-auto rounded-lg border border-dashed border-salvia-900/30 px-3 py-1.5 text-sm font-medium text-salvia-950/70 hover:border-salvia-900 hover:bg-salvia hover:text-salvia-950"
          >
            Copiar los de {anio - 1} en los que faltan
          </button>
        )}
        {cambiados.length > 0 && (
          <button
            type="button"
            onClick={() => setValores(originales)}
            className="rounded-lg px-4 py-2 text-sm font-medium text-salvia-950/60 hover:bg-salvia-900/5 hover:text-salvia-950"
          >
            Descartar
          </button>
        )}
        <button
          type="button"
          onClick={guardar}
          disabled={!cambiados.length || loading || !!invalido || !!quitaUno}
          className="rounded-lg bg-salvia-900 px-5 py-2 text-sm font-semibold text-salvia-200 hover:bg-salvia hover:text-salvia-950 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {loading ? "Guardando…" : `Guardar ${anio}`}
        </button>
      </div>
    </section>
  );
}
