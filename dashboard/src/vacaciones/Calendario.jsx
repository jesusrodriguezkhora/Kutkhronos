import { useState } from "react";
import { formatearEntero } from "../lib/formato";
import { MESES, desdeISO } from "./fechas";

// Calendario de vacaciones de un mes: una fila por persona y una columna por día.
//
// Cabecera y filas siguen el estilo de las tablas de la app (cabecera salvia-900, nombre fijo a la
// izquierda para el scroll horizontal). Colores de los días:
//   - fin de semana: gris; festivo: ámbar (con su nombre al pasar el ratón)
//   - vacaciones aceptadas: verde fuerte; pedidas (pendientes de aceptar): verde claro con borde discontinuo
//   - selección en curso (al pedir vacaciones): ámbar
// La fila de la persona de la sesión va la primera y resaltada.

const NOMBRES_DIA = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

const COLORES = {
  aceptada: "bg-salvia-600",
  pendiente: "border border-dashed border-salvia-700 bg-salvia-200",
  seleccion: "bg-amber-300",
  finDeSemana: "bg-salvia-950/[0.07]",
  festivo: "bg-amber-100",
};

const CABECERA = "bg-salvia-900 text-xs font-semibold uppercase tracking-wider text-salvia-200";

function tituloDia(dia) {
  const d = desdeISO(dia.fecha);
  const texto = `${NOMBRES_DIA[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}`;
  return dia.festivo ? `${texto} · Festivo: ${dia.festivo}` : texto;
}

// Saldo de una persona bajo su nombre (solo lo ve quien aprueba)
function textoSaldo(saldo) {
  if (!saldo) return null;
  const atrasados = saldo.atrasados ? ` + ${formatearEntero(saldo.atrasados)} de ${saldo.anio_atrasados}` : "";
  return `Le quedan ${formatearEntero(saldo.restantes)}${atrasados} de ${saldo.anio}`;
}

// ¿Se puede elegir este día para pedir vacaciones? (laborable, no pasado, desde el primer año del
// cómputo y sin vacaciones ya)
function esElegible(dia, celda, hoy, primerDia) {
  return !dia.fin_de_semana && !dia.festivo && dia.fecha >= hoy && dia.fecha >= primerDia && !celda;
}

export default function Calendario({ datos, seleccion, onElegirDia, onAbrirSolicitud }) {
  const { dias, personas, celdas, yo, hoy, puede_solicitar: puedeSolicitar, aprueba, anio_inicio } = datos;
  const primerDia = `${anio_inicio}-01-01`;
  // Día bajo el ratón mientras se elige el último día, para ver el periodo antes de pulsar
  const [encima, setEncima] = useState(null);

  // Periodo que se ve marcado en la fila propia: el elegido o, mientras falta el final, hasta el ratón
  const finVisible = seleccion?.fin ?? (seleccion && encima ? encima : seleccion?.inicio);
  const [desde, hasta] =
    seleccion && finVisible
      ? [seleccion.inicio, finVisible].sort()
      : [null, null];
  const enSeleccion = (fecha) => desde !== null && fecha >= desde && fecha <= hasta;

  return (
    <div className="overflow-x-auto rounded-xl border border-salvia-900/10 bg-white shadow-sm">
      <table className="w-full border-collapse text-sm" onMouseLeave={() => setEncima(null)}>
        <thead>
          <tr>
            <th
              scope="col"
              className={`${CABECERA} sticky left-0 z-20 min-w-[11rem] px-4 py-2 text-left`}
            >
              Persona
            </th>
            {dias.map((dia) => {
              const esHoy = dia.fecha === hoy;
              return (
                <th
                  key={dia.fecha}
                  scope="col"
                  title={tituloDia(dia)}
                  className={`${CABECERA} min-w-[2.25rem] px-0.5 py-1.5 text-center ${
                    dia.festivo ? "text-amber-200" : dia.fin_de_semana ? "text-salvia-200/50" : ""
                  }`}
                >
                  <div className="text-[0.65rem] font-medium">{dia.inicial}</div>
                  <div
                    className={`mx-auto grid h-6 w-6 place-items-center rounded-full text-xs tabular-nums ${
                      esHoy ? "bg-salvia-200 font-bold text-salvia-950" : ""
                    }`}
                  >
                    {dia.dia}
                  </div>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-salvia-900/10">
          {personas.map((p) => {
            const soyYo = p.usuario === yo;
            const elijo = soyYo && puedeSolicitar;
            const fondoFila = soyYo ? "bg-amber-50" : "bg-white";
            const saldo = aprueba ? textoSaldo(p.saldo) : null;
            return (
              <tr key={p.usuario} className={fondoFila}>
                <th
                  scope="row"
                  className={`sticky left-0 z-10 px-4 py-2 text-left font-normal ${fondoFila} ${
                    soyYo ? "border-l-4 border-amber-400" : ""
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className={`truncate ${soyYo ? "font-semibold" : "font-medium"}`}>{p.nombre}</span>
                    {soyYo && (
                      <span className="rounded-full bg-amber-200 px-2 py-0.5 text-[0.65rem] font-semibold uppercase text-amber-900">
                        Tú
                      </span>
                    )}
                  </div>
                  {saldo && <div className="text-xs text-salvia-950/50">{saldo}</div>}
                  {!p.en_plantilla && <div className="text-xs text-salvia-950/50">fuera de plantilla</div>}
                </th>
                {dias.map((dia) => {
                  const celda = celdas[p.usuario]?.[dia.fecha];
                  const elegible = elijo && esElegible(dia, celda, hoy, primerDia);
                  const marcada = elijo && elegible && enSeleccion(dia.fecha);
                  // Las solicitudes pendientes se abren: quien aprueba, para decidir; quien la pidió, para anularla
                  const abre = celda?.estado === "pendiente" && (aprueba || soyYo);

                  const fondo = dia.festivo ? COLORES.festivo : dia.fin_de_semana ? COLORES.finDeSemana : "";
                  const marca = marcada
                    ? COLORES.seleccion
                    : celda?.estado === "aceptada"
                      ? COLORES.aceptada
                      : celda?.estado === "pendiente"
                        ? COLORES.pendiente
                        : "";
                  const estadoTexto =
                    celda?.estado === "aceptada"
                      ? " · Vacaciones"
                      : celda?.estado === "pendiente"
                        ? " · Vacaciones pedidas, pendientes de aceptar"
                        : "";
                  const titulo = `${p.nombre} · ${tituloDia(dia)}${estadoTexto}`;

                  const contenido = <span className={`block h-7 w-full rounded ${marca}`} />;
                  return (
                    <td key={dia.fecha} className={`px-0.5 py-1 ${fondo}`} title={titulo}>
                      {elegible || abre ? (
                        <button
                          type="button"
                          aria-label={titulo}
                          onClick={() => (abre ? onAbrirSolicitud(celda.solicitud) : onElegirDia(dia.fecha))}
                          onMouseEnter={() => setEncima(dia.fecha)}
                          className={`block w-full rounded ${
                            abre ? "cursor-pointer hover:opacity-80" : "hover:bg-amber-200/60"
                          } focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400`}
                        >
                          {contenido}
                        </button>
                      ) : (
                        contenido
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// Leyenda de los colores del calendario
export function Leyenda() {
  const elementos = [
    [COLORES.aceptada, "Vacaciones aceptadas"],
    [COLORES.pendiente, "Pedidas, pendientes de aceptar"],
    [COLORES.festivo, "Festivo"],
    [COLORES.finDeSemana, "Fin de semana"],
  ];
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-salvia-950/70">
      {elementos.map(([color, texto]) => (
        <li key={texto} className="flex items-center gap-1.5">
          <span className={`inline-block h-3.5 w-5 rounded ${color}`} />
          {texto}
        </li>
      ))}
    </ul>
  );
}
