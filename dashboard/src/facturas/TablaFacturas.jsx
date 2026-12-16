import { useEffect, useMemo, useRef, useState } from "react";
import { useFrappeGetCall, useFrappePostCall } from "frappe-react-sdk";
import AvisoPipeline from "../componentes/AvisoPipeline";
import CampoFecha from "../componentes/CampoFecha";
import ConfirmarEliminacion from "../componentes/ConfirmarEliminacion";
import { useDebounced } from "../hooks/useDebounced";
import { ESTILOS } from "../lib/estilos";
import { formatearEntero, formatearFecha } from "../lib/formato";
import { mensajeDeError } from "../lib/errores";
import FiltroValores from "./FiltroValores";
import {
  ESTADOS_FACTURA,
  ESTADOS_FACTURACION_REAL,
  ESTADO_COBRADA,
  IVA_POR_DEFECTO,
  aNumero,
  aTexto,
  cambiada,
  coincide,
  compararTexto,
  filaDeFactura,
  filaNueva,
  formatearEuros,
  importes,
  numerosRepetidos,
  paraGuardar,
  problemaDe,
  sumarBases,
} from "./calculo";

// Tabla de facturas (Facturación > Facturas): columnas que se ensanchan arrastrando el borde de su
// cabecera (doble clic: ancho inicial), que se ordenan pulsando su título y que se pueden ocultar;
// filtros por cliente, estado y proyecto; resumen de lo filtrado. Las celdas editables lo son según el
// año de cada factura (ver prototipo.api.facturas.obtener_facturas).
//
// Anchos y columnas visibles se guardan en el navegador. Filtros y orden los guarda la página (`vista`),
// para que no se pierdan al guardar (la tabla se monta de nuevo con lo que devuelve el servidor).

const CLAVE_ANCHOS = "facturas.anchos";
const CLAVE_COLUMNAS = "facturas.columnasOcultas";
// Filas que se pintan de una vez (con miles de facturas de todos los años, la página iría lenta)
const FILAS_POR_TANDA = 200;
const ANCHO_ACCIONES = 44;
const ANCHO_MINIMO = 60;

// clave, título, ancho inicial (px), alineación, si se puede ocultar y si empieza oculta
const COLUMNAS = [
  { clave: "numero", titulo: "Número", ancho: 110 },
  { clave: "fecha_emision", titulo: "Fecha", ancho: 128 },
  { clave: "cliente", titulo: "Cliente", ancho: 220, ocultable: true },
  { clave: "proyecto", titulo: "Proyecto", ancho: 200, ocultable: true },
  { clave: "concepto", titulo: "Concepto", ancho: 340, ocultable: true },
  { clave: "base", titulo: "Base", ancho: 120, derecha: true },
  { clave: "iva_porcentaje", titulo: "IVA %", ancho: 76, derecha: true, ocultable: true },
  { clave: "iva", titulo: "IVA", ancho: 110, derecha: true, ocultable: true },
  { clave: "total", titulo: "Total", ancho: 120, derecha: true, ocultable: true },
  { clave: "estado", titulo: "Estado", ancho: 124, ocultable: true },
  { clave: "fecha_pago", titulo: "Fecha pago", ancho: 128, ocultable: true },
  { clave: "comentario", titulo: "FACe / comentario", ancho: 180, ocultable: true },
  { clave: "fecha_envio", titulo: "Fecha envío", ancho: 110, ocultable: true, oculta: true },
  { clave: "informe", titulo: "Informe", ancho: 160, ocultable: true, oculta: true },
];
const OCULTAS_INICIALES = COLUMNAS.filter((c) => c.oculta).map((c) => c.clave);

// Valor con el que se ordena cada columna
function valorOrden(fila, clave) {
  if (clave === "base") return aNumero(fila.base);
  if (clave === "iva") return importes(fila).iva;
  if (clave === "total") return importes(fila).total;
  if (clave === "iva_porcentaje") return aNumero(fila.iva_porcentaje);
  return fila[clave] ?? "";
}

function comparar(a, b, clave) {
  const va = valorOrden(a, clave);
  const vb = valorOrden(b, clave);
  if (typeof va === "number" || typeof vb === "number") return (va ?? -Infinity) - (vb ?? -Infinity);
  return compararTexto(String(va), String(vb));
}

function useGuardado(clave, inicial) {
  const [valor, setValor] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(clave)) ?? inicial;
    } catch {
      return inicial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(clave, JSON.stringify(valor));
    } catch {
      // Sin almacenamiento local, dura lo que la página
    }
  }, [clave, valor]);
  return [valor, setValor];
}

// Cierra un desplegable al hacer clic fuera
function useClicFuera(abierto, cerrar) {
  const ref = useRef(null);
  useEffect(() => {
    if (!abierto) return;
    const alPulsar = (e) => !ref.current?.contains(e.target) && cerrar();
    document.addEventListener("mousedown", alPulsar);
    return () => document.removeEventListener("mousedown", alPulsar);
  }, [abierto, cerrar]);
  return ref;
}

const CAMPO = ESTILOS.claro.campo;
const CELDA = "overflow-hidden border-b border-salvia-900/5 px-2 py-1.5 align-top";
const CABECERA =
  "group/cab sticky top-0 z-20 select-none bg-salvia-900 p-0 text-left text-xs font-semibold uppercase tracking-wider text-salvia-200";

const ESTILO_ESTADO = {
  Enviada: "bg-amber-50 text-amber-900 ring-amber-200",
  Cobrada: "bg-salvia-100 text-salvia-900 ring-salvia-300",
  Anulada: "bg-red-50 text-red-700 ring-red-200",
  Abono: "bg-violet-50 text-violet-800 ring-violet-200",
};

// Texto de solo lectura: en una línea con «…» (el completo, al pasar el ratón) o entero si se ajusta
function Texto({ valor, ajustar, className = "" }) {
  if (!valor) return <span className="block py-1 text-salvia-950/30">—</span>;
  return (
    <span
      title={ajustar ? undefined : valor}
      className={`block py-1 ${ajustar ? "whitespace-pre-line break-words" : "truncate"} ${className}`}
    >
      {valor}
    </span>
  );
}

// Desplegable de proyecto: proyectos aceptados del cliente de la fila (en las importadas, todos los
// aceptados: su cliente está escrito como en el Excel). Si la factura ya tenía un proyecto que ya no sale
// en la lista (p. ej., dejó de estar aceptado), se mantiene como opción.
function SelectorProyecto({ fila, onElegir }) {
  const cliente = useDebounced(fila.cliente.trim(), 300);
  const pide = fila.importada || Boolean(cliente);
  const { data } = useFrappeGetCall(
    "prototipo.api.facturas.proyectos_de_cliente",
    fila.importada ? { todos: 1 } : { cliente },
    pide ? undefined : null,
    { revalidateOnFocus: false }
  );
  const proyectos = data?.message ?? [];
  const opciones =
    fila.proyecto && !proyectos.some((p) => p.name === fila.proyecto)
      ? [{ name: fila.proyecto, nombre: fila.proyecto_descripcion }, ...proyectos]
      : proyectos;

  return (
    <select
      aria-label="Proyecto"
      className={CAMPO}
      value={fila.proyecto}
      disabled={!pide}
      title={fila.proyecto_descripcion || undefined}
      onChange={(e) => onElegir(opciones.find((p) => p.name === e.target.value) ?? null)}
    >
      <option value="">{pide ? "Sin proyecto" : "Elige antes el cliente"}</option>
      {opciones.map((p) => (
        <option key={p.name} value={p.name}>
          {p.name}
          {p.nombre || p.descripcion ? ` · ${p.nombre || p.descripcion}` : ""}
        </option>
      ))}
    </select>
  );
}

function Celda({ columna, fila, anio, editaTodo, editaEstado, ajustar, onCambiar }) {
  const cambiar = (campo) => (valor) => onCambiar(fila.clave, { [campo]: valor });
  const texto = (campo) => (e) => onCambiar(fila.clave, { [campo]: e.target.value });
  const anioFila = anio ?? (fila.fecha_emision ? Number(fila.fecha_emision.slice(0, 4)) : null);

  switch (columna.clave) {
    case "numero":
      return editaTodo ? (
        <input aria-label="Número" className={CAMPO} value={fila.numero} onChange={texto("numero")} />
      ) : (
        <Texto valor={fila.numero} ajustar={ajustar} className="font-medium" />
      );
    case "fecha_emision":
      return editaTodo ? (
        <CampoFecha
          etiqueta="Fecha de emisión"
          className={CAMPO}
          valor={fila.fecha_emision}
          min={anioFila ? `${anioFila}-01-01` : undefined}
          max={anioFila ? `${anioFila}-12-31` : undefined}
          onChange={cambiar("fecha_emision")}
        />
      ) : (
        <span className="block py-1 tabular-nums">{formatearFecha(fila.fecha_emision)}</span>
      );
    case "cliente":
      return editaTodo ? (
        <input
          aria-label="Cliente"
          list="clientes-facturas"
          className={CAMPO}
          value={fila.cliente}
          title={fila.cliente}
          // Al cambiar el cliente, el proyecto elegido deja de valer
          onChange={(e) => onCambiar(fila.clave, { cliente: e.target.value, proyecto: "", proyecto_descripcion: "" })}
        />
      ) : (
        <Texto valor={fila.cliente} ajustar={ajustar} />
      );
    case "proyecto":
      // El proyecto se cambia aunque el año esté cerrado (para enlazar las facturas antiguas)
      if (editaTodo || (editaEstado && fila.name)) {
        return (
          <SelectorProyecto
            fila={fila}
            onElegir={(p) =>
              onCambiar(fila.clave, {
                proyecto: p?.name ?? "",
                proyecto_descripcion: p?.nombre || p?.descripcion || "",
                // En una factura que aún se edita entera: IVA 0 % si el proyecto es de Canarias
                ...(editaTodo &&
                  !fila.importada &&
                  p &&
                  p.canarias !== undefined && { iva_porcentaje: aTexto(p.canarias ? 0 : IVA_POR_DEFECTO) }),
              })
            }
          />
        );
      }
      return (
        <Texto
          valor={fila.proyecto ? `${fila.proyecto}${fila.proyecto_descripcion ? ` · ${fila.proyecto_descripcion}` : ""}` : ""}
          ajustar={ajustar}
        />
      );
    case "concepto":
      return editaTodo ? (
        <input aria-label="Concepto" className={CAMPO} value={fila.concepto} title={fila.concepto} onChange={texto("concepto")} />
      ) : (
        <Texto valor={fila.concepto} ajustar={ajustar} />
      );
    case "base":
      return editaTodo ? (
        <input
          aria-label="Base"
          inputMode="decimal"
          className={`${CAMPO} text-right tabular-nums`}
          value={fila.base}
          onChange={texto("base")}
        />
      ) : (
        <span className={`block py-1 text-right tabular-nums ${aNumero(fila.base) < 0 ? "text-red-700" : ""}`}>
          {formatearEuros(aNumero(fila.base))}
        </span>
      );
    case "iva_porcentaje":
      return editaTodo ? (
        <input
          aria-label="IVA (%)"
          inputMode="decimal"
          className={`${CAMPO} text-right tabular-nums`}
          value={fila.iva_porcentaje}
          onChange={texto("iva_porcentaje")}
        />
      ) : (
        <span className="block py-1 text-right tabular-nums">{fila.iva_porcentaje} %</span>
      );
    case "iva":
      return <span className="block py-1 text-right tabular-nums text-salvia-950/70">{formatearEuros(importes(fila).iva)}</span>;
    case "total":
      return <span className="block py-1 text-right font-medium tabular-nums">{formatearEuros(importes(fila).total)}</span>;
    case "estado":
      return editaEstado ? (
        <select aria-label="Estado" className={CAMPO} value={fila.estado} onChange={texto("estado")}>
          {ESTADOS_FACTURA.map((e) => (
            <option key={e}>{e}</option>
          ))}
        </select>
      ) : (
        <span className="block py-1">
          <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ${ESTILO_ESTADO[fila.estado] ?? ""}`}>
            {fila.estado}
          </span>
        </span>
      );
    case "fecha_pago":
      return editaEstado ? (
        <CampoFecha
          etiqueta="Fecha de pago"
          className={CAMPO}
          valor={fila.fecha_pago}
          min={fila.fecha_emision || undefined}
          onChange={cambiar("fecha_pago")}
        />
      ) : (
        <span className="block py-1 tabular-nums">{fila.fecha_pago ? formatearFecha(fila.fecha_pago) : "—"}</span>
      );
    case "fecha_envio":
      return <span className="block py-1 tabular-nums">{fila.fecha_envio ? formatearFecha(fila.fecha_envio) : "—"}</span>;
    default:
      return <Texto valor={fila[columna.clave]} ajustar={ajustar} />;
  }
}

// Menú para elegir las columnas visibles y volver a los anchos iniciales
function MenuColumnas({ ocultas, onCambiar, onRestablecer }) {
  const [abierto, setAbierto] = useState(false);
  const contenedor = useClicFuera(abierto, () => setAbierto(false));
  return (
    <div ref={contenedor} className="relative">
      <button
        type="button"
        aria-expanded={abierto}
        onClick={() => setAbierto((a) => !a)}
        className="rounded-lg border border-salvia-900/20 bg-white px-3 py-1.5 text-sm hover:border-salvia-900"
      >
        Columnas ▾
      </button>
      {abierto && (
        <div className="absolute right-0 top-full z-40 mt-1 w-64 rounded-xl border border-salvia-900/15 bg-white py-1 text-sm shadow-lg">
          {COLUMNAS.filter((c) => c.ocultable).map((c) => (
            <label key={c.clave} className="flex cursor-pointer items-center gap-2 px-3 py-1.5 hover:bg-salvia-50">
              <input
                type="checkbox"
                className="h-4 w-4 accent-salvia-900"
                checked={!ocultas.includes(c.clave)}
                onChange={() =>
                  onCambiar(ocultas.includes(c.clave) ? ocultas.filter((o) => o !== c.clave) : [...ocultas, c.clave])
                }
              />
              {c.titulo}
            </label>
          ))}
          <div className="mt-1 border-t border-salvia-900/10 px-3 pb-1 pt-2">
            <button type="button" onClick={onRestablecer} className="text-xs font-medium text-salvia-950/70 hover:text-salvia-950">
              Restablecer anchos y columnas
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Cifra({ etiqueta, valor, className = "" }) {
  return (
    <div className="min-w-0">
      <div className="truncate text-[0.7rem] font-semibold uppercase tracking-wider text-salvia-950/50">{etiqueta}</div>
      <div className={`truncate text-sm font-semibold tabular-nums ${className}`}>{valor}</div>
    </div>
  );
}

const IconoPapelera = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} className="h-4 w-4" aria-hidden="true">
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0"
    />
  </svg>
);

const redondear = (v) => Math.round(v * 100) / 100;

// info: respuesta de prototipo.api.facturas.obtener_facturas. vista / onVista: filtros y orden.
export default function TablaFacturas({ info, busqueda, vista, onVista, onGuardado, onEliminado, onCambiosPendientes }) {
  const { edita_estado: editaEstado, elimina } = info;
  const anio = info.anio === "todos" ? null : info.anio;
  const editaAnio = info.edita_todo;
  const originales = useMemo(
    () => Object.fromEntries(info.facturas.map((f) => [f.name, filaDeFactura(f)])),
    [info]
  );
  const [filas, setFilas] = useState(() => info.facturas.map(filaDeFactura));
  const [error, setError] = useState(null);
  const [aEliminar, setAEliminar] = useState(null);
  const [limite, setLimite] = useState(FILAS_POR_TANDA);

  const anchosIniciales = useMemo(() => Object.fromEntries(COLUMNAS.map((c) => [c.clave, c.ancho])), []);
  const [anchos, setAnchos] = useGuardado(CLAVE_ANCHOS, anchosIniciales);
  const [ocultas, setOcultas] = useGuardado(CLAVE_COLUMNAS, OCULTAS_INICIALES);
  const columnas = COLUMNAS.filter((c) => !ocultas.includes(c.clave));
  const anchoDe = (c) => anchos[c.clave] ?? c.ancho;

  const { data: datosClientes } = useFrappeGetCall("prototipo.api.clientes.listar_clientes", undefined, editaAnio ? undefined : null, {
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
  else motivoNoGuardar = aGuardar.map((f) => problemaDe(f, anio, originales[f.name])).find(Boolean) ?? null;

  const guardar = async () => {
    setError(null);
    try {
      const respuesta = await llamarGuardar({ anio: info.anio, facturas: aGuardar.map(paraGuardar) });
      onGuardado(respuesta.message);
    } catch (err) {
      setError(mensajeDeError(err));
    }
  };

  const descartar = () => {
    setFilas(info.facturas.map(filaDeFactura));
    setError(null);
  };

  // --- Filtros y orden ---
  const opcionesCliente = useMemo(() => {
    const cuenta = new Map();
    for (const f of filas) if (f.name && f.cliente) cuenta.set(f.cliente, (cuenta.get(f.cliente) ?? 0) + 1);
    return [...cuenta]
      .sort((a, b) => compararTexto(a[0], b[0]))
      .map(([valor, n]) => ({ valor, texto: valor, cuenta: n }));
  }, [filas]);
  const porEstado = useMemo(() => {
    const cuenta = {};
    for (const f of filas) if (f.name) cuenta[f.estado] = (cuenta[f.estado] ?? 0) + 1;
    return cuenta;
  }, [filas]);

  const pasaFiltros = (f) =>
    coincide(f, busqueda) &&
    (!vista.clientes.length || vista.clientes.includes(f.cliente)) &&
    (!vista.estados.length || vista.estados.includes(f.estado)) &&
    (!vista.proyecto || (vista.proyecto === "con" ? Boolean(f.proyecto) : !f.proyecto));
  const { clave: claveOrden, dir } = vista.orden;
  const guardadas = filas
    .filter((f) => f.name && pasaFiltros(f))
    .sort((a, b) => comparar(a, b, claveOrden) * (dir === "asc" ? 1 : -1));
  // Las nuevas, siempre al final y siempre visibles (para que no desaparezcan mientras se rellenan)
  const nuevas = filas.filter((f) => !f.name);
  const pintadas = [...guardadas.slice(0, limite), ...nuevas];
  const hayFiltros = Boolean(vista.clientes.length || vista.estados.length || vista.proyecto || busqueda.trim());

  const ordenarPor = (clave) =>
    onVista({ ...vista, orden: { clave, dir: claveOrden === clave && dir === "asc" ? "desc" : "asc" } });

  // --- Ensanchar columnas arrastrando el borde de la cabecera ---
  const empezarAEnsanchar = (e, columna) => {
    e.preventDefault();
    e.stopPropagation();
    const inicio = e.clientX;
    const anchoInicial = anchoDe(columna);
    const mover = (ev) =>
      setAnchos((a) => ({ ...a, [columna.clave]: Math.max(ANCHO_MINIMO, Math.round(anchoInicial + ev.clientX - inicio)) }));
    const soltar = () => {
      window.removeEventListener("pointermove", mover);
      window.removeEventListener("pointerup", soltar);
      document.body.style.cursor = "";
    };
    window.addEventListener("pointermove", mover);
    window.addEventListener("pointerup", soltar);
    document.body.style.cursor = "col-resize";
  };

  // --- Resumen de lo filtrado ---
  const sumaTotales = redondear(guardadas.reduce((s, f) => s + (importes(f).total ?? 0), 0));
  const facturado = sumarBases(guardadas.filter((f) => ESTADOS_FACTURACION_REAL.includes(f.estado)));
  const cobrado = sumarBases(guardadas.filter((f) => f.estado === ESTADO_COBRADA));
  // Para el aviso del pipeline: facturación real del año, sin filtros y con lo escrito sin guardar
  const facturadoAnio = sumarBases(filas.filter((f) => ESTADOS_FACTURACION_REAL.includes(f.estado)));

  const editable = editaAnio || editaEstado;
  const anchoTabla = columnas.reduce((s, c) => s + anchoDe(c), 0) + ANCHO_ACCIONES;

  return (
    <div className="space-y-4">
      {anio && (
        <AvisoPipeline
          anio={anio}
          previsto={info.previsto}
          facturado={facturadoAnio}
          que="Facturas enviadas y cobradas"
          sinGuardar={hayCambios}
        />
      )}

      <datalist id="clientes-facturas">
        {clientes.map((c) => (
          <option key={c.name} value={c.name} />
        ))}
      </datalist>

      {/* Filtros */}
      <div className="flex flex-wrap items-center gap-2">
        <FiltroValores
          etiqueta="Cliente"
          todos="Todos"
          opciones={opcionesCliente}
          seleccion={vista.clientes}
          onChange={(elegidos) => onVista({ ...vista, clientes: elegidos })}
        />
        <select
          aria-label="Proyecto"
          value={vista.proyecto}
          onChange={(e) => onVista({ ...vista, proyecto: e.target.value })}
          className={`rounded-lg border bg-white px-3 py-1.5 text-sm hover:border-salvia-900 ${
            vista.proyecto ? "border-salvia-900 bg-salvia-50 font-medium" : "border-salvia-900/20"
          }`}
        >
          <option value="">Con y sin proyecto</option>
          <option value="con">Con proyecto</option>
          <option value="sin">Sin proyecto</option>
        </select>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por estado">
          {ESTADOS_FACTURA.filter((e) => porEstado[e]).map((e) => {
            const activo = vista.estados.includes(e);
            return (
              <button
                key={e}
                type="button"
                aria-pressed={activo}
                onClick={() =>
                  onVista({ ...vista, estados: activo ? vista.estados.filter((x) => x !== e) : [...vista.estados, e] })
                }
                className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset ${
                  activo ? "bg-salvia-900 text-salvia-200 ring-salvia-900" : `${ESTILO_ESTADO[e]} hover:brightness-95`
                }`}
              >
                {e} · {formatearEntero(porEstado[e])}
              </button>
            );
          })}
        </div>
        {(vista.clientes.length > 0 || vista.estados.length > 0 || vista.proyecto) && (
          <button
            type="button"
            onClick={() => onVista({ ...vista, clientes: [], estados: [], proyecto: "" })}
            className="rounded-lg px-2 py-1.5 text-sm font-medium text-salvia-950/60 hover:bg-salvia-900/5 hover:text-salvia-950"
          >
            Quitar filtros
          </button>
        )}
        <div className="ml-auto flex items-center gap-3">
          <label className="flex cursor-pointer items-center gap-2 text-sm text-salvia-950/70">
            <input
              type="checkbox"
              className="h-4 w-4 accent-salvia-900"
              checked={vista.ajustar}
              onChange={(e) => onVista({ ...vista, ajustar: e.target.checked })}
            />
            Ver textos completos
          </label>
          <MenuColumnas
            ocultas={ocultas}
            onCambiar={setOcultas}
            onRestablecer={() => {
              setAnchos(anchosIniciales);
              setOcultas(OCULTAS_INICIALES);
            }}
          />
        </div>
      </div>

      {/* Resumen de lo que se ve (con los filtros) */}
      <div className="grid grid-cols-2 gap-4 rounded-xl border border-salvia-900/10 bg-white px-4 py-3 sm:grid-cols-3 lg:grid-cols-6">
        <Cifra etiqueta={hayFiltros ? "Facturas filtradas" : "Facturas"} valor={formatearEntero(guardadas.length)} />
        <Cifra etiqueta="Base" valor={formatearEuros(sumarBases(guardadas))} />
        <Cifra etiqueta="Total con IVA" valor={formatearEuros(sumaTotales)} />
        <Cifra etiqueta="Facturado (enviadas + cobradas)" valor={formatearEuros(facturado)} />
        <Cifra etiqueta="Cobrado" valor={formatearEuros(cobrado)} className="text-salvia-800" />
        <Cifra etiqueta="Pendiente de cobro" valor={formatearEuros(redondear(facturado - cobrado))} className="text-amber-800" />
      </div>

      <div className="max-h-[70vh] overflow-auto rounded-xl border border-salvia-900/10 bg-white">
        <table className="border-separate border-spacing-0 text-sm" style={{ tableLayout: "fixed", width: anchoTabla }}>
          <colgroup>
            {columnas.map((c) => (
              <col key={c.clave} style={{ width: anchoDe(c) }} />
            ))}
            <col style={{ width: ANCHO_ACCIONES }} />
          </colgroup>
          <thead>
            <tr>
              {columnas.map((c, i) => {
                const activa = claveOrden === c.clave;
                return (
                  <th
                    key={c.clave}
                    scope="col"
                    aria-sort={activa ? (dir === "asc" ? "ascending" : "descending") : "none"}
                    className={`${CABECERA} ${i === 0 ? "left-0 z-30" : ""}`}
                  >
                    <div className="relative flex items-stretch">
                      <button
                        type="button"
                        onClick={() => ordenarPor(c.clave)}
                        title={`Ordenar por ${c.titulo.toLowerCase()}`}
                        className={`flex min-w-0 flex-1 items-center gap-1 px-2 py-3 uppercase hover:text-white ${c.derecha ? "justify-end" : ""}`}
                      >
                        <span className="truncate">{c.titulo}</span>
                        <span aria-hidden="true" className={activa ? "text-white" : "opacity-0 group-hover/cab:opacity-40"}>
                          {activa && dir === "desc" ? "▼" : "▲"}
                        </span>
                      </button>
                      {/* Borde para ensanchar: arrastrar; doble clic, ancho inicial */}
                      <span
                        role="separator"
                        aria-orientation="vertical"
                        aria-label={`Ancho de la columna ${c.titulo}`}
                        title="Arrastra para cambiar el ancho (doble clic: ancho inicial)"
                        onPointerDown={(e) => empezarAEnsanchar(e, c)}
                        onDoubleClick={() => setAnchos((a) => ({ ...a, [c.clave]: c.ancho }))}
                        className="absolute -right-1 top-0 z-10 h-full w-2 cursor-col-resize after:absolute after:bottom-2 after:left-1/2 after:top-2 after:w-px after:bg-salvia-200/30 hover:after:w-0.5 hover:after:bg-salvia-200"
                      />
                    </div>
                  </th>
                );
              })}
              <th className={CABECERA}>
                <span className="sr-only">Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {pintadas.map((f) => {
              const editaTodoFila = f.name ? editaEstado && f.editable : editaAnio;
              return (
                <tr key={f.clave} className={`group ${f.name ? "hover:bg-salvia-50/60" : "bg-salvia-50"}`}>
                  {columnas.map((c, i) => (
                    <td
                      key={c.clave}
                      className={`${CELDA} ${i === 0 ? `sticky left-0 z-10 ${f.name ? "bg-white group-hover:bg-salvia-50" : "bg-salvia-50"}` : ""}`}
                    >
                      <Celda
                        columna={c}
                        fila={f}
                        anio={anio}
                        editaTodo={editaTodoFila}
                        editaEstado={editaEstado}
                        ajustar={vista.ajustar}
                        onCambiar={cambiarFila}
                      />
                    </td>
                  ))}
                  <td className={CELDA}>
                    {f.name && elimina && (
                      <button
                        type="button"
                        onClick={() =>
                          hayCambios
                            ? setError("Guarda o descarta los cambios de la tabla antes de eliminar una factura.")
                            : setAEliminar(f)
                        }
                        aria-label={`Eliminar la factura ${f.numero}`}
                        title="Eliminar esta factura"
                        className="grid h-8 w-8 place-items-center rounded-lg text-salvia-950/30 opacity-0 hover:bg-red-50 hover:text-red-700 focus:opacity-100 group-hover:opacity-100"
                      >
                        <IconoPapelera />
                      </button>
                    )}
                    {!f.name && (
                      <button
                        type="button"
                        onClick={() => quitarFila(f.clave)}
                        aria-label="Quitar esta factura nueva"
                        title="Quitar esta factura nueva"
                        className="grid h-8 w-8 place-items-center rounded-lg text-salvia-950/40 hover:bg-red-50 hover:text-red-700"
                      >
                        ✕
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
            {pintadas.length === 0 && (
              <tr>
                <td colSpan={columnas.length + 1} className="px-4 py-8 text-center text-salvia-950/50">
                  {filas.length
                    ? "Ninguna factura coincide con los filtros."
                    : anio
                      ? `No hay facturas emitidas en ${anio}.`
                      : "Todavía no hay facturas."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {guardadas.length > limite && (
        <div className="flex flex-wrap items-center gap-3 text-sm text-salvia-950/60">
          Se ven {formatearEntero(limite)} de {formatearEntero(guardadas.length)} facturas.
          <button
            type="button"
            onClick={() => setLimite((l) => l + FILAS_POR_TANDA)}
            className="rounded-lg border border-salvia-900/20 px-3 py-1 font-medium text-salvia-950 hover:border-salvia-900 hover:bg-salvia"
          >
            Ver {formatearEntero(Math.min(FILAS_POR_TANDA, guardadas.length - limite))} más
          </button>
          <button type="button" onClick={() => setLimite(guardadas.length)} className="font-medium underline">
            Ver todas
          </button>
        </div>
      )}

      {editaAnio && (
        <button
          type="button"
          onClick={anadirFila}
          className="rounded-lg border border-dashed border-salvia-900/30 px-3 py-1.5 text-sm font-medium text-salvia-950/70 hover:border-salvia-900 hover:bg-salvia hover:text-salvia-950"
        >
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
          {editable && !anio && "Todos los años: de las facturas de años cerrados solo se cambian el estado, la fecha de pago y el proyecto."}
          {editable && anio && !editaAnio && `${anio} ya está cerrado: solo se pueden cambiar el estado, la fecha de pago y el proyecto.`}
          {editaAnio && `Las facturas de ${anio} se pueden editar hasta el 31 de enero de ${anio + 1}.`}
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
              {guardando ? "Guardando…" : `Guardar${hayCambios ? ` (${aGuardar.length})` : ""}`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
