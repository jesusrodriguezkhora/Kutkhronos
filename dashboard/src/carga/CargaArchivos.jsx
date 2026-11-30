import { useRef, useState } from "react";
import { useFrappeFileUpload } from "frappe-react-sdk";
import { IconoCarga } from "../componentes/Iconos";
import { mensajeDeError } from "../lib/errores";

// Subida con comprobación de rol (solo CEO y Administración): ver prototipo/api/carga.py
const API_SUBIDA = "prototipo.api.carga.subir_archivo";

const formatearTamano = (bytes) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

// Página Carga: zona para arrastrar y soltar un archivo (o elegirlo con un clic) y subirlo.
// Los archivos se guardan como privados en la carpeta Home de Frappe.
export default function CargaArchivos() {
  const { upload, progress, loading, reset } = useFrappeFileUpload();
  const entrada = useRef(null);
  // Contador de dragenter/dragleave: al pasar sobre los elementos internos de la zona el navegador
  // lanza un dragleave por cada uno, y con un simple booleano el resaltado parpadearía
  const profundidad = useRef(0);
  const [arrastrando, setArrastrando] = useState(false);
  const [subido, setSubido] = useState(null);
  const [error, setError] = useState(null);

  const subir = async (archivos) => {
    if (loading || !archivos?.length) return;
    if (archivos.length > 1) {
      setError("Suelta un solo archivo cada vez.");
      return;
    }
    const archivo = archivos[0];
    reset();
    setError(null);
    setSubido(null);
    try {
      const doc = await upload(archivo, { isPrivate: true }, API_SUBIDA);
      setSubido({ nombre: doc?.file_name ?? archivo.name, tamano: archivo.size });
    } catch (err) {
      setError(mensajeDeError(err));
    }
  };

  const alEntrar = (e) => {
    e.preventDefault();
    profundidad.current += 1;
    setArrastrando(true);
  };
  const alSalir = (e) => {
    e.preventDefault();
    profundidad.current -= 1;
    if (profundidad.current <= 0) {
      profundidad.current = 0;
      setArrastrando(false);
    }
  };
  const alSoltar = (e) => {
    e.preventDefault();
    profundidad.current = 0;
    setArrastrando(false);
    subir(e.dataTransfer.files);
  };

  const elegir = () => !loading && entrada.current?.click();

  return (
    <section className="space-y-6">
      <h1 className="text-3xl font-bold tracking-tight">Carga</h1>

      <div
        role="button"
        tabIndex={0}
        aria-label="Subir un archivo: arrástralo aquí o pulsa para elegirlo"
        aria-disabled={loading}
        onClick={elegir}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), elegir())}
        onDragEnter={alEntrar}
        onDragOver={(e) => e.preventDefault()}
        onDragLeave={alSalir}
        onDrop={alSoltar}
        className={`flex min-h-[60vh] flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-16 text-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-salvia ${
          arrastrando
            ? "border-salvia-500 bg-salvia-100"
            : "border-salvia-900/20 bg-white hover:border-salvia-400 hover:bg-salvia-50"
        } ${loading ? "cursor-wait" : "cursor-pointer"}`}
      >
        <input
          ref={entrada}
          type="file"
          className="hidden"
          onChange={(e) => {
            subir(e.target.files);
            e.target.value = ""; // permite volver a elegir el mismo archivo
          }}
        />

        <span
          className={`grid h-14 w-14 place-items-center rounded-full transition-colors ${
            arrastrando ? "bg-salvia text-salvia-950" : "bg-salvia-100 text-salvia-700"
          }`}
        >
          <IconoCarga className="h-7 w-7" />
        </span>

        {loading ? (
          <div className="mt-5 w-full max-w-xs" role="status">
            <p className="text-sm font-semibold">Subiendo archivo… {progress}%</p>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-salvia-900/10">
              <div className="h-full rounded-full bg-salvia-600 transition-[width]" style={{ width: `${progress}%` }} />
            </div>
          </div>
        ) : (
          <>
            <p className="mt-5 text-base font-semibold">
              {arrastrando ? "Suelta el archivo para subirlo" : "Arrastra aquí un archivo"}
            </p>
            <p className="mt-1 text-sm text-salvia-950/60">
              o <span className="font-medium text-salvia-700 underline underline-offset-4">pulsa para elegirlo</span>
            </p>
          </>
        )}

        {subido && !loading && (
          <p role="status" className="mt-6 rounded-lg bg-salvia-100 px-4 py-2 text-sm text-salvia-900">
            Archivo subido: <span className="font-semibold">{subido.nombre}</span> ({formatearTamano(subido.tamano)})
          </p>
        )}
        {error && !loading && (
          <p role="alert" className="mt-6 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700 ring-1 ring-red-200">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
