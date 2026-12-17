import { formatearPorcentajeValor } from "../lib/formato";
import { horasCortas } from "./calculo";
import Ayuda from "./Ayuda";

// Horas cargadas frente a planificadas (semanas con la carga cerrada). Lo usan la vista Semana y los
// resúmenes del mes y del año.

// Umbrales de desviación por encima de lo planificado (solo se avisa si se cargó de más)
const UMBRAL_AMBAR = 0.15;
const UMBRAL_ROJO = 0.3;

const COLOR_AVISO = {
  azul: "text-sky-600",
  ambar: "text-amber-500",
  rojo: "text-red-600",
};

// Triángulo de aviso (icono "exclamation-triangle" sólido de Heroicons, licencia MIT)
export function IconoAdvertencia({ className = "" }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={`h-4 w-4 ${className}`} aria-hidden="true">
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M9.401 3.003c1.155-2 4.043-2 5.197 0l7.355 12.748c1.154 2-.29 4.5-2.599 4.5H4.645c-2.309 0-3.752-2.5-2.598-4.5L9.4 3.003ZM12 8.25a.75.75 0 0 1 .75.75v3.75a.75.75 0 0 1-1.5 0V9a.75.75 0 0 1 .75-.75Zm0 8.25a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5Z"
      />
    </svg>
  );
}

// Aviso de una celda: azul si se cargó sin planificar; ámbar o rojo si se cargó por encima de los umbrales
export function avisoDe(cargado, planificado) {
  if (!planificado) return cargado > 0 ? "azul" : null;
  const desviacion = (cargado - planificado) / planificado;
  if (desviacion > UMBRAL_ROJO + 1e-9) return "rojo";
  if (desviacion > UMBRAL_AMBAR + 1e-9) return "ambar";
  return null;
}

// Texto al pasar el ratón: "+20 %", "−35 %" o "Sin planificar"
function textoDesviacion(cargado, planificado) {
  if (!planificado) return cargado > 0 ? "Sin planificar" : undefined;
  const porcentaje = ((cargado - planificado) / planificado) * 100;
  return `${porcentaje > 0 ? "+" : porcentaje < 0 ? "−" : ""}${formatearPorcentajeValor(Math.abs(porcentaje))}`;
}

/// Color y ancho de la barra de una celda: lo cargado sobre lo planificado
const COLOR_BARRA = { azul: "bg-sky-500", ambar: "bg-amber-400", rojo: "bg-red-500" };
function barraDe(cargado, planificado, aviso) {
  const ancho = planificado ? Math.min(cargado / planificado, 1) * 100 : cargado ? 100 : 0;
  const color = COLOR_BARRA[aviso] ?? (cargado < planificado * 0.85 ? "bg-salvia-400" : "bg-salvia-700");
  return { ancho, color };
}

// "6 / 8" (cargadas / planificadas) con el aviso a la derecha y, con `barra`, una barra debajo con lo
// cargado sobre lo planificado (como las de planificado sobre disponible). Vacío si no hay ninguna.
// El aviso va en posición absoluta: no ocupa espacio y el número sigue centrado bajo su cabecera.
export function ValorComparado({ cargado = 0, planificado = 0, negrita = false, barra = false }) {
  if (!cargado && !planificado) return <span className="inline-block w-20" />;
  const aviso = avisoDe(cargado, planificado);
  const desviacion = textoDesviacion(cargado, planificado);
  const { ancho, color } = barraDe(cargado, planificado, aviso);
  return (
    <span
      className="inline-block w-20 align-middle"
      title={`${horasCortas(cargado)} h cargadas de ${horasCortas(planificado)} h planificadas${desviacion ? ` (${desviacion})` : ""}`}
    >
      <span className={`relative block whitespace-nowrap text-center tabular-nums ${negrita ? "font-semibold" : ""}`}>
        {horasCortas(cargado)}
        <span className="font-normal opacity-50"> / {horasCortas(planificado)}</span>
        {aviso && (
          <span role="img" aria-label={`Desviación: ${desviacion}`} className="absolute left-full top-1/2 -translate-y-1/2">
            <IconoAdvertencia className={COLOR_AVISO[aviso]} />
          </span>
        )}
      </span>
      {barra && (
        <span className="mt-1 block h-1 overflow-hidden rounded-full bg-salvia-900/10">
          <span className={`block h-full rounded-full ${color}`} style={{ width: `${ancho}%` }} />
        </span>
      )}
    </span>
  );
}

// Leyenda de la comparación, en un «?». `children`: líneas de más (cada una, un <span className="block">)
export function LeyendaComparado({ children, conBarra = false }) {
  const muestra = (color, texto) => (
    <span className="flex items-center gap-1.5">
      <IconoAdvertencia className={color} />
      {texto}
    </span>
  );
  return (
    <Ayuda etiqueta="Qué significan los números y colores">
      <span className="block font-semibold text-salvia-950">Horas cargadas / planificadas</span>
      {muestra(COLOR_AVISO.ambar, "Más del 15 % por encima")}
      {muestra(COLOR_AVISO.rojo, "Más del 30 % por encima")}
      {muestra(COLOR_AVISO.azul, "Sin planificar")}
      {conBarra && <span className="block">La barra: lo cargado sobre lo planificado.</span>}
      <span className="block">Sin vacaciones (no se cargan).</span>
      {children}
    </Ayuda>
  );
}

// Selector "Mis proyectos / Todos" (lo cargado de los proyectos que se coordinan, o de todos)
export function SelectorAlcance({ soloMios, onCambiar }) {
  const opcion = (valor, texto) => (
    <button
      type="button"
      role="tab"
      aria-selected={soloMios === valor}
      onClick={() => onCambiar(valor)}
      className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
        soloMios === valor ? "bg-salvia-900 text-salvia-200" : "text-salvia-950/70 hover:bg-salvia"
      }`}
    >
      {texto}
    </button>
  );
  return (
    <div role="tablist" aria-label="Proyectos" className="inline-flex rounded-full border border-salvia-900/15 bg-white p-0.5">
      {opcion(true, "Mis proyectos")}
      {opcion(false, "Todos")}
    </div>
  );
}