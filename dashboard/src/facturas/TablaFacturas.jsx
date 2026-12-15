import { useEffect, useMemo, useState } from "react";
import { useFrappeGetCall, useFrappePostCall } from "frappe-react-sdk";
import AvisoPipeline from "../componentes/AvisoPipeline";
import ConfirmarEliminacion from "../componentes/ConfirmarEliminacion";
import CampoFecha from "../componentes/CampoFecha";
import { useDebounced } from "../hooks/useDebounced";
import { ESTILOS } from "../lib/estilos";
import { formatearFecha } from "../lib/formato";
import { mensajeDeError } from "../lib/errores";
import {
  ESTADOS_FACTURA,
  ESTADOS_FACTURACION_REAL,
  IVA_POR_DEFECTO,
  aNumero,
  aTexto,
  cambiada,
  coincide,
  filaDeFactura,
  filaNueva,
  formatearEuros,
  importes,
  numerosRepetidos,
  paraGuardar,
  problemaDe,
  sumarBases,
} from "./calculo";

// Mismo estilo que la tabla de Planificación: cabecera salvia-900 fija arriba al hacer scroll
const CELDA = "px-2 py-2 align-top";
const CABECERA =
  "sticky top-0 z-20 whitespace-nowrap bg-salvia-900 px-2 py-3 text-left text-xs font-semibold uppercase tracking-wider text-salvia-200";
const CAMPO = ESTILOS.claro.campo;
const LECTURA = "block px-1 py-2";

const LISTA_CLIENTES = "clientes-facturas";

const BOTON_SECUNDARIO =
  "rounded-lg border border-dashed border-salvia-900/30 px-3 py-1.5 text-sm font-medium text-salvia-950/70 hover:border-salvia-900 hover:bg-salvia hover:text-salvia-950";

// Desplegable de proyecto: proyectos aceptados del cliente de la fila. Si la factura ya tenía un proyecto
// que ya no sale en la lista (p. ej., dejó de estar aceptado), se mantiene como opción.
function SelectorProyecto({ fila, onElegir }) {
  const cliente = useDebounced(fila.cliente.trim(), 300);
  const { data } = useFrappeGetCall(
    "prototipo.api.facturas.proyectos_de_cliente",
    { cliente },
    cliente ? undefined : null,
    { revalidateOnFocus: false }
  );
  const proyectos = data?.message ?? [];
  const opciones =
    fila.proyecto && !proyectos.some((p) => p.name === fila.proyecto)
      ? [{ name: fila.proyecto, descripcion: fila.proyecto_descripcion }, ...proyectos]
      : proyectos;

  return (
    <select
      aria-label="Proyecto"
      className={CAMPO}
      value={fila.proyecto}
      disabled={!fila.cliente.trim()}
      onChange={(e) => onElegir(opciones.find((p) => p.name === e.target.value) ?? null)}
    >
      <option value="">{fila.cliente.trim() ? "Sin proyecto" : "Elige antes el cliente"}</option>
      {opciones.map((p) => (
        <option key={p.name} value={p.name}>
          {p.name}
          {p.descripcion ? ` · ${p.descripcion}` : ""}
        </option>
      ))}
    </select>
  );
}

function Proyecto({ fila }) {
  if (!fila.proyecto) return <span className={`${LECTURA} text-salvia-950/30`}>—</span>;
  return (
    <span className={LECTURA}>
      <span className="font-mono text-xs">{fila.proyecto}</span>
      {fila.proyecto_descripcion && (
        <span className="block text-xs text-salvia-950/50">{fila.proyecto_descripcion}</span>
      )}
    </span>
  );
}

function Fila({ fila, anio, editaTodo, editaEstado, eliminable, onCambiar, onQuitar, onEliminar }) {
  const { iva, total } = importes(fila);
  const cambiar = (campo) => (valor) => onCambiar(fila.clave, { [campo]: valor });
  const texto = (campo) => (e) => onCambiar(fila.clave, { [campo]: e.target.value });

  // Al cambiar el cliente, el proyecto elegido deja de valer
  const cambiarCliente = (e) => onCambiar(fila.clave, { cliente: e.target.value, proyecto: "", proyecto_descripcion: "" });

  // Al elegir proyecto: IVA 0 % si es de Canarias; si no, el de por defecto (se puede cambiar a mano)
  const elegirProyecto = (p) =>
    onCambiar(fila.clave, {
      proyecto: p?.name ?? "",
      proyecto_descripcion: p?.descripcion ?? "",
      ...(p && p.canarias !== undefined && { iva_porcentaje: aTexto(p.canarias ? 0 : IVA_POR_DEFECTO) }),
    });

  return (
    <tr className={`group ${fila.name ? "" : "bg-salvia-50"}`}>
      <td className={`${CELDA} min-w-[8rem]`}>
        {editaTodo ? (
          <input aria-label="Número" className={CAMPO} value={fila.numero} onChange={texto("numero")} />
        ) : (
          <span className={`${LECTURA} font-medium`}>{fila.numero}</span>
        )}
      </td>
      <td className={`${CELDA} min-w-[10rem]`}>
        {editaTodo ? (
          <CampoFecha
            etiqueta="Fecha de emisión"
            className={CAMPO}
            valor={fila.fecha_emision}
            min={`${anio}-01-01`}
            max={`${anio}-12-31`}
            onChange={cambiar("fecha_emision")}
          />
        ) : (
          <span className={`${LECTURA} tabular-nums`}>{formatearFecha(fila.fecha_emision)}</span>
        )}
      </td>
      <td className={`${CELDA} min-w-[12rem]`}>
        {editaTodo ? (
          <input
            aria-label="Cliente"
            list={LISTA_CLIENTES}
            className={CAMPO}
            value={fila.cliente}
            onChange={cambiarCliente}
          />
        ) : (
          <span className={LECTURA}>{fila.cliente}</span>
        )}
      </td>
      <td className={`${CELDA} min-w-[16rem]`}>
        {editaTodo ? <SelectorProyecto fila={fila} onElegir={elegirProyecto} /> : <Proyecto fila={fila} />}
      </td>
      <td className={`${CELDA} min-w-[18rem]`}>
        {editaTodo ? (
          <input aria-label="Concepto" className={CAMPO} value={fila.concepto} onChange={texto("concepto")} />
        ) : (
          <span className={`${LECTURA} whitespace-pre-line`}>{fila.concepto}</span>
        )}
      </td>
      <td className={`${CELDA} min-w-[8rem]`}>
        {editaTodo ? (
          <input
            aria-label="Base"
            inputMode="decimal"
            className={`${CAMPO} text-right tabular-nums`}
            value={fila.base}
            onChange={texto("base")}
          />
        ) : (
          <span className={`${LECTURA} text-right tabular-nums`}>{formatearEuros(aNumero(fila.base))}</span>
        )}
      </td>
      <td className={`${CELDA} min-w-[5rem]`}>
        {editaTodo ? (
          <input
            aria-label="IVA (%)"
            inputMode="decimal"
            className={`${CAMPO} text-right tabular-nums`}
            value={fila.iva_porcentaje}
            onChange={texto("iva_porcentaje")}
          />
        ) : (
          <span className={`${LECTURA} text-right tabular-nums`}>{fila.iva_porcentaje} %</span>
        )}
      </td>
      <td className={`${CELDA} whitespace-nowrap text-right tabular-nums text-salvia-950/70`}>
        <span className={LECTURA}>{formatearEuros(iva)}</span>
      </td>
      <td className={`${CELDA} whitespace-nowrap text-right font-medium tabular-nums`}>
        <span className={LECTURA}>{formatearEuros(total)}</span>
      </td>
      <td className={`${CELDA} min-w-[9rem]`}>
        {editaEstado ? (
          <select aria-label="Estado" className={CAMPO} value={fila.estado} onChange={texto("estado")}>
            {ESTADOS_FACTURA.map((e) => (
              <option key={e}>{e}</option>
            ))}
          </select>
        ) : (
          <span className={LECTURA}>{fila.estado}</span>
        )}
      </td>
      <td className={`${CELDA} min-w-[10rem]`}>
        {editaEstado ? (
          <CampoFecha
            etiqueta="Fecha de pago"
            className={CAMPO}
            valor={fila.fecha_pago}
            min={fila.fecha_emision || undefined}
            onChange={cambiar("fecha_pago")}
          />
        ) : (
          <span className={`${LECTURA} tabular-nums`}>{fila.fecha_pago ? formatearFecha(fila.fecha_pago) : "—"}</span>
        )}
      </td>
      <td className={`${CELDA} w-10`}>
        {/* Las filas nuevas se quitan sin más; las guardadas se eliminan después de confirmar */}
        {fila.name && eliminable && (
          <button
            type="button"
            onClick={() => onEliminar(fila)}
            aria-label={`Eliminar la factura ${fila.numero}`}
            title="Eliminar esta factura"
            className="grid h-9 w-9 place-items-center rounded-lg text-salvia-950/30 opacity-0 hover:bg-red-50 hover:text-red-700 focus:opacity-100 group-hover:opacity-100"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} className="h-4 w-4" aria-hidden="true">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0"
              />
            </svg>
          </button>
        )}
        {!fila.name && (
          <button
            type="button"
            onClick={() => onQuitar(fila.clave)}
            aria-label="Quitar esta factura nueva"
            title="Quitar esta factura nueva"
            className="grid h-9 w-9 place-items-center rounded-lg text-salvia-950/40 hover:bg-red-50 hover:text-red-700"
          >
            ✕
          </button>
        )}
      </td>
    </tr>
  );
}

// Tabla editable de las facturas de un año. info: respuesta de prototipo.api.facturas.obtener_facturas.
// Se monta de nuevo (key) al cambiar de año y después de guardar.
export default function TablaFacturas({ info, busqueda, onGuardado, onEliminado, onCambiosPendientes }) {
  const { anio, edita_todo: editaTodo, edita_estado: editaEstado, elimina } = info;
  // Factura guardada que se va a eliminar (pide confirmación)
  const [aEliminar, setAEliminar] = useState(null);
  const originales = useMemo(
    () => Object.fromEntries(info.facturas.map((f) => [f.name, filaDeFactura(f)])),
    [info]
  );
  const [filas, setFilas] = useState(() => info.facturas.map(filaDeFactura));
  const [error, setError] = useState(null);

  const { data: datosClientes } = useFrappeGetCall("prototipo.api.clientes.listar_clientes", undefined, editaTodo ? undefined : null, {
    revalidateOnFocus: false,
  });
  const clientes = datosClientes?.message ?? [];

  const { call: llamarGuardar, loading: guardando } = useFrappePostCall("prototipo.api.facturas.guardar_facturas");

  // Solo se envían las nuevas y las modificadas
  const aGuardar = filas.filter((f) => cambiada(f, originales[f.name]));
  const hayCambios = aGuardar.length > 0;

  useEffect(() => {
    onCambiosPendientes(hayCambios);
  }, [hayCambios, onCambiosPendientes]);

  // Aviso del navegador al cerrar o recargar la pestaña con cambios sin guardar
  useEffect(() => {
    if (!hayCambios) return;
    const alSalir = (e) => e.preventDefault();
    window.addEventListener("beforeunload", alSalir);
    return () => window.removeEventListener("beforeunload", alSalir);
  }, [hayCambios]);

  const cambiarFila = (clave, cambios) =>
    setFilas((actuales) => actuales.map((f) => (f.clave === clave ? { ...f, ...cambios } : f)));
  const quitarFila = (clave) => setFilas((actuales) => actuales.filter((f) => f.clave !== clave));
  const anadirFila = () => setFilas((actuales) => [...actuales, filaNueva()]);

  // Lo que impide guardar (el servidor lo vuelve a comprobar)
  const repetidos = numerosRepetidos(filas);
  let motivoNoGuardar = null;
  if (repetidos.length) motivoNoGuardar = `Número de factura repetido: ${[...new Set(repetidos)].join(", ")}.`;
  else motivoNoGuardar = aGuardar.map((f) => problemaDe(f, anio)).find(Boolean) ?? null;

  const guardar = async () => {
    setError(null);
    try {
      const respuesta = await llamarGuardar({ anio, facturas: aGuardar.map(paraGuardar) });
      onGuardado(respuesta.message);
    } catch (err) {
      setError(mensajeDeError(err));
    }
  };

  const descartar = () => {
    setFilas(info.facturas.map(filaDeFactura));
    setError(null);
  };

  const visibles = filas.filter((f) => coincide(f, busqueda));
  const editable = editaTodo || editaEstado;
  // Para el aviso del pipeline: facturación real del año (base de las enviadas y cobradas), sin la
  // búsqueda y con lo escrito sin guardar
  const facturadoAnio = sumarBases(filas.filter((f) => ESTADOS_FACTURACION_REAL.includes(f.estado)));

  return (
    <div className="space-y-4">
      <AvisoPipeline
        anio={anio}
        previsto={info.previsto}
        facturado={facturadoAnio}
        que="Facturas enviadas y cobradas"
        sinGuardar={hayCambios}
      />

      <datalist id={LISTA_CLIENTES}>
        {clientes.map((c) => (
          <option key={c.name} value={c.name} />
        ))}
      </datalist>

      <div className="max-h-[70vh] overflow-auto rounded-xl border border-salvia-900/10 bg-white">
        <table className="min-w-full border-collapse text-sm">
          <thead>
            <tr>
              <th className={CABECERA}>Número</th>
              <th className={CABECERA}>Fecha emisión</th>
              <th className={CABECERA}>Cliente</th>
              <th className={CABECERA}>Proyecto</th>
              <th className={CABECERA}>Concepto</th>
              <th className={`${CABECERA} text-right`}>Base</th>
              <th className={`${CABECERA} text-right`}>IVA %</th>
              <th className={`${CABECERA} text-right`}>IVA</th>
              <th className={`${CABECERA} text-right`}>Total</th>
              <th className={CABECERA}>Estado</th>
              <th className={CABECERA}>Fecha pago</th>
              <th className={CABECERA}>
                <span className="sr-only">Quitar</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-salvia-900/5">
            {visibles.map((f) => (
              <Fila
                key={f.clave}
                fila={f}
                anio={anio}
                editaTodo={editaTodo}
                editaEstado={editaEstado}
                eliminable={elimina}
                onCambiar={cambiarFila}
                onQuitar={quitarFila}
                onEliminar={(factura) =>
                  hayCambios
                    ? setError("Guarda o descarta los cambios de la tabla antes de eliminar una factura.")
                    : setAEliminar(factura)
                }
              />
            ))}
            {visibles.length === 0 && (
              <tr>
                <td colSpan={12} className="px-4 py-8 text-center text-salvia-950/50">
                  {filas.length ? "Ninguna factura coincide con la búsqueda." : `No hay facturas emitidas en ${anio}.`}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {editaTodo && (
        <button type="button" onClick={anadirFila} className={BOTON_SECUNDARIO}>
          + Añadir factura
        </button>
      )}

      {hayCambios && motivoNoGuardar && <p className="text-sm text-red-700">{motivoNoGuardar}</p>}
      {error && (
        <p className="whitespace-pre-line rounded-lg border-l-4 border-salvia-900 bg-salvia-100 px-3 py-2 text-sm text-salvia-950">
          {error}
        </p>
      )}

      {aEliminar && (
        <ConfirmarEliminacion
          titulo="Eliminar factura"
          metodo="prototipo.api.facturas.eliminar_factura"
          argumentos={{ factura: aEliminar.name }}
          textoConfirmacion={aEliminar.numero}
          onCerrar={() => setAEliminar(null)}
          onEliminado={onEliminado}
        >
          Se borrará de la base de datos la factura <strong className="text-salvia-950">{aEliminar.numero}</strong>
          {aEliminar.cliente && <> de {aEliminar.cliente}</>} ({formatearEuros(aNumero(aEliminar.base))} de base)
          {aEliminar.proyecto && <>, enlazada al proyecto {aEliminar.proyecto}</>}. Si solo no es válida, puedes
          marcarla como anulada en vez de eliminarla.
        </ConfirmarEliminacion>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-salvia-900/10 pt-4">
        <p className="text-xs text-salvia-950/50">
          {!editable && "Solo lectura."}
          {editable && !editaTodo && `${anio} ya está cerrado: solo se pueden cambiar el estado y la fecha de pago.`}
          {editaTodo && `Las facturas de ${anio} se pueden editar hasta el 31 de enero de ${anio + 1}.`}
        </p>

        {editable && (
          <div className="flex shrink-0 gap-3">
            {hayCambios && (
              <button
                type="button"
                onClick={descartar}
                className="rounded-lg px-4 py-2 text-sm font-medium text-salvia-950/60 hover:bg-salvia-900/5 hover:text-salvia-950"
              >
                Descartar
              </button>
            )}
            <button
              type="button"
              onClick={guardar}
              disabled={!hayCambios || guardando || !!motivoNoGuardar}
              title={motivoNoGuardar ?? undefined}
              className="rounded-lg bg-salvia-900 px-5 py-2 text-sm font-semibold text-salvia-200 hover:bg-salvia hover:text-salvia-950 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {guardando ? "Guardando…" : "Guardar"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}