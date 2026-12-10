import { useState } from "react";
import {
  DIAS_JORNADA,
  HORAS_HABITUALES,
  POSICIONES,
  SEMANAS_ANIO,
  calcularCosteHora,
  clases,
  errorJornada,
  repartoPorDefecto,
  sumarJornada,
} from "./formulario";
import { formatearCosteHora, formatearNumero } from "../lib/formato";

// Campos compartidos por los formularios de alta y edición de empleados

export function Campo({ etiqueta, obligatorio, ...props }) {
  return (
    <label className="block">
      <span className={clases.etiqueta}>
        {etiqueta}
        {obligatorio && <span className="text-salvia-950"> *</span>}
      </span>
      <input className={clases.campo} {...props} />
    </label>
  );
}

// `roles`: los que el usuario puede asignar (mi_perfil.roles_asignables)
export function SelectorRol({ roles, valor, onCambiar }) {
  return (
    <div>
      <span className={clases.etiqueta}>
        Rol<span className="text-salvia-950"> *</span>
      </span>
      <div role="radiogroup" aria-label="Rol" className="flex gap-2">
        {roles.map((rol) => (
          <button
            key={rol}
            type="button"
            role="radio"
            aria-checked={valor === rol}
            onClick={() => onCambiar(rol)}
            className={`flex-1 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
              valor === rol
                ? "border-salvia-900 bg-salvia-900 text-salvia-200"
                : "border-salvia-900/15 hover:bg-salvia-900/5"
            }`}
          >
            {rol}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Copiable({ etiqueta, valor }) {
  const [copiado, setCopiado] = useState(false);

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(valor);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      window.alert("No se ha podido copiar. Selecciona el texto y cópialo manualmente.");
    }
  };

  return (
    <div>
      <span className={clases.etiqueta}>{etiqueta}</span>
      <div className="flex gap-2">
        <code className="flex-1 break-all rounded-lg bg-salvia-900/5 px-3 py-2 font-mono text-sm">
          {valor}
        </code>
        <button
          type="button"
          onClick={copiar}
          className="w-24 rounded-lg border border-salvia-900/15 text-sm font-medium hover:bg-salvia"
        >
          {copiado ? "Copiado ✓" : "Copiar"}
        </button>
      </div>
    </div>
  );
}

// Posición, salario y horas, con el coste por hora calculado al momento.
// Solo se muestra a los roles que ven los datos laborales (mi_perfil.ve_datos_laborales).
export function CamposLaborales({ datos, onCambiar }) {
  const coste = calcularCosteHora(datos.salario_anual, datos.horas_semanales);
  const horasAnio = Number(datos.horas_semanales) * SEMANAS_ANIO;

  return (
    <>
      <div className="border-t border-salvia-900/10 pt-4 sm:col-span-2">
        <h3 className="text-sm font-bold">Datos laborales</h3>
        <p className="mt-1 text-xs text-salvia-950/50">
          Opcionales (los días de vacaciones son 23 si no se cambian). Solo los ven CEO y Administración.
        </p>
      </div>

      <label className="block">
        <span className={clases.etiqueta}>Posición</span>
        <select
          className={clases.campo}
          value={datos.posicion}
          onChange={(e) => onCambiar("posicion", e.target.value)}
        >
          <option value="">—</option>
          {POSICIONES.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      </label>
      <div />

      <Campo
        etiqueta="Salario bruto anual (€)"
        type="number"
        min="0"
        step="any"
        inputMode="decimal"
        value={datos.salario_anual}
        onChange={(e) => onCambiar("salario_anual", e.target.value)}
      />
      <HorasSemanales datos={datos} onCambiar={onCambiar} />
      <JornadaDiaria datos={datos} onCambiar={onCambiar} />

      <Campo
        etiqueta="Días de vacaciones al año"
        type="number"
        min="0"
        max="366"
        step="1"
        inputMode="numeric"
        value={datos.dias_vacaciones}
        onChange={(e) => onCambiar("dias_vacaciones", e.target.value)}
      />
      <p className="self-end pb-2 text-xs text-salvia-950/50">
        Días laborables. Lo habitual son 23; lo que sobre de un año se puede gastar hasta el 31 de enero del siguiente.
      </p>

      <Campo
        etiqueta="Días de vacaciones acumulados"
        type="number"
        min="0"
        max="366"
        step="1"
        inputMode="numeric"
        value={datos.dias_acumulados}
        onChange={(e) => onCambiar("dias_acumulados", e.target.value)}
      />
      <p className="self-end pb-2 text-xs text-salvia-950/50">
        Días de años anteriores que aún tiene. Se suman a su saldo, no caducan y se gastan antes que los del año.
      </p>

      <Campo
        etiqueta="Vacaciones que le quedan de 2026"
        type="number"
        min="0"
        max="366"
        step="1"
        inputMode="numeric"
        value={datos.vacaciones_2026}
        onChange={(e) => onCambiar("vacaciones_2026", e.target.value)}
      />
      <p className="self-end pb-2 text-xs text-salvia-950/50">
        Temporal: días que le quedaban de 2026 al empezar con Khronos (ya con lo arrastrado de 2025). Lo que no gaste
        pasa a acumulados en 2027.
      </p>

      <div className="rounded-lg bg-salvia-900/5 px-3 py-2 text-sm sm:col-span-2">
        <span className="font-semibold">Coste por hora: </span>
        {coste === null ? (
          <span className="text-salvia-950/50">indica el salario y las horas semanales</span>
        ) : (
          <>
            {formatearCosteHora(coste)}
            <span className="text-salvia-950/50">
              {" "}
              ({formatearNumero(horasAnio)} horas al año: {SEMANAS_ANIO} semanas ×{" "}
              {formatearNumero(datos.horas_semanales)} h)
            </span>
          </>
        )}
      </div>
    </>
  );
}

// Horas semanales: atajos con las más habituales (40 y 25) o cualquier otra cifra. Al cambiarlas se
// propone de nuevo la jornada de cada día (ver repartoPorDefecto), que luego se puede retocar.
function HorasSemanales({ datos, onCambiar }) {
  const cambiar = (valor) => {
    onCambiar("horas_semanales", valor);
    onCambiar("horas_dia", repartoPorDefecto(valor));
  };
  return (
    <div>
      <span className={clases.etiqueta}>Horas semanales</span>
      <div className="flex gap-2">
        {HORAS_HABITUALES.map((h) => {
          const elegida = Number(datos.horas_semanales) === h;
          return (
            <button
              key={h}
              type="button"
              onClick={() => cambiar(String(h))}
              aria-pressed={elegida}
              className={`shrink-0 rounded-lg border px-3 text-sm font-medium transition-colors ${
                elegida ? "border-salvia-900 bg-salvia-900 text-salvia-200" : "border-salvia-900/15 hover:bg-salvia-900/5"
              }`}
            >
              {h} h
            </button>
          );
        })}
        <input
          className={clases.campo}
          type="number"
          min="0"
          max="168"
          step="any"
          inputMode="decimal"
          placeholder="Otra"
          aria-label="Horas semanales"
          value={datos.horas_semanales}
          onChange={(e) => cambiar(e.target.value)}
        />
      </div>
    </div>
  );
}

// Horas de cada día, de lunes a viernes. Se rellenan solas al elegir las horas semanales y se pueden
// cambiar, pero entre todas nunca más que las semanales.
function JornadaDiaria({ datos, onCambiar }) {
  const semanales = Number(datos.horas_semanales) || 0;
  const total = sumarJornada(datos.horas_dia);
  const error = errorJornada(datos);
  const cambiarDia = (i, valor) => onCambiar("horas_dia", datos.horas_dia.map((h, j) => (j === i ? valor : h)));

  return (
    <div className="sm:col-span-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className={clases.etiqueta}>Jornada de cada día</span>
        {semanales > 0 && (
          <span className={`text-xs tabular-nums ${error ? "font-semibold text-red-700" : "text-salvia-950/50"}`}>
            Suma {formatearNumero(total)} de {formatearNumero(semanales)} h
            {!error && total < semanales - 1e-9 && ` · quedan ${formatearNumero(semanales - total)} h sin repartir`}
          </span>
        )}
      </div>
      <div className="grid grid-cols-5 gap-2">
        {DIAS_JORNADA.map((d, i) => (
          <label key={d.campo} className="block">
            <span className="mb-1 block text-center text-xs text-salvia-950/60">{d.nombre}</span>
            <input
              className={`${clases.campo} text-center tabular-nums`}
              type="number"
              min="0"
              max="24"
              step="0.5"
              inputMode="decimal"
              disabled={!semanales}
              aria-label={`Horas del ${d.nombre.toLowerCase()}`}
              value={datos.horas_dia[i]}
              onChange={(e) => cambiarDia(i, e.target.value)}
            />
          </label>
        ))}
      </div>
      <p className={`mt-1 text-xs ${error ? "text-red-700" : "text-salvia-950/50"}`}>
        {error ??
          (semanales
            ? "Se reparten solas al elegir las horas semanales; puedes cambiarlas. Es lo que se planifica cada día y lo que vale un día de vacaciones."
            : "Elige primero las horas semanales.")}
      </p>
    </div>
  );
}
