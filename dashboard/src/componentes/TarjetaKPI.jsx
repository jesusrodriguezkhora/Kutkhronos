// Tarjeta de un indicador (KPI): etiqueta, valor destacado y una línea de detalle opcional.
// `icono`: componente de icono (ver componentes/Iconos.jsx). `cargando`: muestra un hueco en el valor.
// `compacta`: versión baja y a lo ancho (icono, etiqueta y detalle a la izquierda; valor a la derecha).
export default function TarjetaKPI({ etiqueta, valor, detalle, icono: Icono, cargando = false, compacta = false }) {
  if (compacta) {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-salvia-900/10 bg-white px-3 py-2 shadow-sm">
        {Icono && (
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-salvia-100 text-salvia-700">
            <Icono className="h-4 w-4" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-semibold uppercase tracking-wider text-salvia-950/60">{etiqueta}</p>
          {detalle && <p className="truncate text-xs text-salvia-950/50" title={detalle}>{detalle}</p>}
        </div>
        {cargando ? (
          <div className="h-6 w-14 shrink-0 animate-pulse rounded-md bg-salvia-900/10" />
        ) : (
          <p className="shrink-0 text-lg font-bold tracking-tight tabular-nums">{valor}</p>
        )}
      </div>
    );
  }
  return (
    <div className="rounded-xl border border-salvia-900/10 bg-white px-4 py-3 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[0.7rem] font-semibold uppercase leading-tight tracking-wider text-salvia-950/60">{etiqueta}</p>
        {Icono && (
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-salvia-100 text-salvia-700">
            <Icono className="h-4 w-4" />
          </span>
        )}
      </div>
      {cargando ? (
        <div className="mt-1 h-7 w-16 animate-pulse rounded-md bg-salvia-900/10" />
      ) : (
        <p className="mt-0.5 text-2xl font-bold tracking-tight tabular-nums">{valor}</p>
      )}
      {detalle && <p className="mt-0.5 line-clamp-2 text-xs text-salvia-950/50" title={detalle}>{detalle}</p>}
    </div>
  );
}

// Columnas de la rejilla en pantallas grandes (Tailwind necesita las clases escritas enteras)
const COLUMNAS_XL = { 3: "xl:grid-cols-3", 4: "xl:grid-cols-4", 5: "lg:grid-cols-3 xl:grid-cols-5" };

// Rejilla de tarjetas de KPI: se adapta al ancho (1 columna en móvil, hasta `columnas` en pantallas
// grandes; por defecto 4)
export function RejillaKPI({ columnas = 4, children }) {
  return <div className={`grid gap-3 sm:grid-cols-2 ${COLUMNAS_XL[columnas] ?? COLUMNAS_XL[4]}`}>{children}</div>;
}

// Rejilla de KPIs a partir de su declaración: [{ clave, etiqueta, icono, detalle, formato }].
// `kpis` es el diccionario {clave: valor} del backend; `noDisponibles` ({clave: motivo}), los que el
// backend no puede calcular: se ven con "—" y el motivo. `detalles` ({clave: texto}) sustituye el
// detalle declarado cuando depende de los datos. Para añadir un KPI a un dashboard basta con
// calcularlo en el backend y añadirlo a su lista.
export function RejillaKPIs({ declaracion, kpis, noDisponibles = {}, detalles = {}, cargando, columnas }) {
  return (
    <RejillaKPI columnas={columnas ?? Math.min(Math.max(declaracion.length, 3), 5)}>
      {declaracion.map((k) => {
        const motivo = noDisponibles[k.clave];
        const valor = kpis?.[k.clave];
        return (
          <TarjetaKPI
            key={k.clave}
            etiqueta={k.etiqueta}
            icono={k.icono}
            detalle={
              motivo ? `No disponible: ${motivo.charAt(0).toLowerCase()}${motivo.slice(1)}.` : (detalles[k.clave] ?? k.detalle)
            }
            cargando={cargando}
            valor={motivo || valor === null || valor === undefined ? "—" : k.formato(valor)}
          />
        );
      })}
    </RejillaKPI>
  );
}
