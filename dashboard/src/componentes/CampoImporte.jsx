import { useState } from "react";

// Con separador de miles y hasta dos decimales: 105371.24 → "105.371,24"
const conMiles = new Intl.NumberFormat("es-ES", { useGrouping: "always", maximumFractionDigits: 2 });
// Mientras se escribe, sin separador de miles: 105371.24 → "105371,24"
const sinMiles = new Intl.NumberFormat("es-ES", { useGrouping: false, maximumFractionDigits: 2 });

const esVacio = (v) => v === "" || v === null || v === undefined;

// Texto escrito → número en texto ("105.371,24" o "105371,24" → "105371.24"; "" si está vacío).
// La coma es el decimal. Sin coma, el punto es de miles ("1.000", "1.000.000") salvo que sea uno solo
// y no lleve tres cifras detrás ("1.5" → 1,5). null si no es un importe válido (p. ej., tres decimales).
function leerImporte(texto) {
  let t = (texto || "").replace(/[\s€]/g, "");
  if (!t) return "";
  if (t.includes(",")) {
    t = t.replace(/\./g, "").replace(",", ".");
  } else if ((t.match(/\./g) || []).length > 1 || /\.\d{3}$/.test(t)) {
    t = t.replace(/\./g, "");
  }
  if (!/^\d*(\.\d{0,2})?$/.test(t)) return null;
  if (t === "." || t === "") return "";
  return String(Number(t));
}

export default function CampoImporte({ etiqueta, valor, onChange, clases, disabled }) {
  // Mientras el campo tiene el foco se muestra lo que se escribe tal cual (para poder teclear la coma
  // y los decimales); al salir, el importe con formato.
  const [texto, setTexto] = useState(null);
  const mostrado = texto ?? (esVacio(valor) ? "" : conMiles.format(Number(valor)));

  const escribir = (nuevo) => {
    const importe = leerImporte(nuevo);
    if (importe === null) return; // carácter no válido o más de dos decimales: se ignora
    setTexto(nuevo);
    onChange(importe);
  };

  return (
    <label className="block">
      <span className={clases.etiqueta}>{etiqueta}</span>
      <div className="relative">
        <input
          type="text"
          inputMode="decimal"
          disabled={disabled}
          className={`${clases.campo} pr-8 text-right tabular-nums`}
          value={mostrado}
          onFocus={() => setTexto(esVacio(valor) ? "" : sinMiles.format(Number(valor)))}
          onBlur={() => setTexto(null)}
          onChange={(e) => escribir(e.target.value)}
        />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-salvia-950/40">
          €
        </span>
      </div>
    </label>
  );
}
