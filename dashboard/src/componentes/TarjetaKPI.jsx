// Tarjeta de un indicador (KPI): etiqueta, valor destacado y una línea de detalle opcional.
// `icono`: componente de icono (ver componentes/Iconos.jsx). `cargando`: muestra un hueco en el valor.
export default function TarjetaKPI({ etiqueta, valor, detalle, icono: Icono, cargando = false }) {
  return (
    <div className="rounded-xl border border-salvia-900/10 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-semibold uppercase tracking-wider text-salvia-950/60">{etiqueta}</p>
        {Icono && (
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-salvia-100 text-salvia-700">
            <Icono className="h-5 w-5" />
          </span>
        )}
      </div>
      {cargando ? (
        <div className="mt-2 h-9 w-20 animate-pulse rounded-md bg-salvia-900/10" />
      ) : (
        <p className="mt-1 text-3xl font-bold tracking-tight tabular-nums">{valor}</p>
      )}
      {detalle && <p className="mt-1 text-xs text-salvia-950/50">{detalle}</p>}
    </div>
  );
}

// Columnas de la rejilla en pantallas grandes (Tailwind necesita las clases escritas enteras)
const COLUMNAS_XL = { 3: "xl:grid-cols-3", 4: "xl:grid-cols-4", 5: "lg:grid-cols-3 xl:grid-cols-5" };

// Rejilla de tarjetas de KPI: se adapta al ancho (1 columna en móvil, hasta `columnas` en pantallas
// grandes; por defecto 4)
export function RejillaKPI({ columnas = 4, children }) {
  return <div className={`grid gap-4 sm:grid-cols-2 ${COLUMNAS_XL[columnas] ?? COLUMNAS_XL[4]}`}>{children}</div>;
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
