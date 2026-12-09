"""Festivos de Madrid capital para la planificación.

Se descargan del calendario laboral del Ayuntamiento de Madrid (datos abiertos), que incluye los
festivos nacionales, los de la Comunidad de Madrid y los locales de Madrid capital, y se guardan en un
Holiday List de ERPNext por año ("Festivos Madrid 2026"). La planificación solo lee esas listas.

Conjunto de datos: https://datos.madrid.es/dataset/300082-0-calendario_laboral
"""
import csv
import io
from datetime import date, datetime, timedelta

import frappe
import requests
from frappe.utils import getdate, strip_html

from prototipo.prototipo.doctype.ventana_vacaciones.ventana_vacaciones import TIPO_DIA_LIBRE

URL_CALENDARIO = (
	"https://datos.madrid.es/dataset/300082-0-calendario_laboral/resource/"
	"300082-1-calendario_laboral-csv/download/300082-1-calendario_laboral-csv.csv"
)
PREFIJO_LISTA = "Festivos Madrid"


def nombre_lista(anio):
	return f"{PREFIJO_LISTA} {anio}"


def leer_csv(contenido):
	"""Devuelve (fecha, descripción) de cada festivo del CSV del Ayuntamiento.

	Columnas: Dia (dd/mm/aaaa) ; Dia_semana ; laborable / festivo / domingo festivo ;
	Tipo de Festivo ; Festividad. Solo interesan las filas "festivo": un "domingo festivo"
	no afecta a la planificación, que va de lunes a viernes.
	"""
	filas = csv.reader(io.StringIO(contenido.decode("utf-8-sig")), delimiter=";")
	next(filas, None)  # cabecera
	for fila in filas:
		if len(fila) < 5:
			continue
		dia, _, tipo_dia, tipo_festivo, festividad = (c.strip() for c in fila[:5])
		if tipo_dia.lower() != "festivo":
			continue
		fecha = datetime.strptime(dia, "%d/%m/%Y").date()
		descripcion = f"{festividad} ({tipo_festivo})" if tipo_festivo else festividad
		yield fecha, descripcion


def guardar_lista(anio, festivos):
	"""Crea o actualiza el Holiday List del año. Los festivos que se hayan añadido a mano y no estén
	en el calendario del Ayuntamiento (p. ej., un día de cierre de la empresa) se conservan."""
	nombre = nombre_lista(anio)
	if frappe.db.exists("Holiday List", nombre):
		doc = frappe.get_doc("Holiday List", nombre)
	else:
		doc = frappe.new_doc("Holiday List")
		doc.holiday_list_name = nombre
		doc.from_date = date(anio, 1, 1)
		doc.to_date = date(anio, 12, 31)

	existentes = {getdate(h.holiday_date): h for h in doc.holidays}
	nuevos = 0
	for fecha, descripcion in sorted(festivos.items()):
		if fecha in existentes:
			existentes[fecha].description = descripcion
		else:
			doc.append("holidays", {"holiday_date": fecha, "description": descripcion})
			nuevos += 1

	doc.save(ignore_permissions=True)
	return f"{len(festivos)} festivos del Ayuntamiento ({nuevos} nuevos)"


def importar_festivos(anios=None):
	"""Descarga el calendario y actualiza las listas de los años indicados (por defecto, el actual y el
	siguiente). Uso manual:
	    bench --site <site> execute prototipo.planificacion.festivos.importar_festivos
	    bench --site <site> execute prototipo.planificacion.festivos.importar_festivos --kwargs "{'anios': [2025]}"
	"""
	respuesta = requests.get(URL_CALENDARIO, timeout=30)
	respuesta.raise_for_status()

	por_anio = {}
	for fecha, descripcion in leer_csv(respuesta.content):
		por_anio.setdefault(fecha.year, {})[fecha] = descripcion

	if not anios:
		actual = getdate().year
		anios = [actual, actual + 1]

	resumen = {}
	for anio in (int(a) for a in anios):
		if por_anio.get(anio):
			resumen[anio] = guardar_lista(anio, por_anio[anio])
		else:
			# El Ayuntamiento publica el año siguiente hacia final de año: se reintentará la semana próxima
			resumen[anio] = "todavía no está en el calendario del Ayuntamiento"
	return resumen


def importar_festivos_programado():
	"""Tarea semanal (hooks.py): si falla (p. ej., la web no responde), lo deja en el Error Log."""
	try:
		importar_festivos()
	except Exception:  # noqa: BLE001
		frappe.log_error(title="Importar festivos de Madrid")


def dias_libres_extra(inicio, fin):
	"""{fecha: descripción} de los días de lunes a viernes de las ventanas «Día libre extra» (p. ej., el
	día de la empresa) entre dos fechas: no se trabajan y no gastan vacaciones."""
	inicio, fin = getdate(inicio), getdate(fin)
	resultado = {}
	for v in frappe.get_all(
		"Ventana Vacaciones",
		filters={"tipo": TIPO_DIA_LIBRE, "fecha_inicio": ["<=", fin], "fecha_fin": [">=", inicio]},
		fields=["nombre", "fecha_inicio", "fecha_fin"],
	):
		dia = max(getdate(v.fecha_inicio), inicio)
		while dia <= min(getdate(v.fecha_fin), fin):
			if dia.weekday() < 5:
				resultado.setdefault(dia, f"{v.nombre} (día libre)")
			dia += timedelta(days=1)
	return resultado


def festivos_detalle(inicio, fin):
	"""[{fecha, descripcion}] de los festivos entre dos fechas, ambas incluidas, según las listas
	"Festivos Madrid AAAA", más los días libres extra de la empresa (ver dias_libres_extra)."""
	filas = frappe.get_all(
		"Holiday",
		filters={
			"parenttype": "Holiday List",
			"parent": ["like", f"{PREFIJO_LISTA} %"],
			"holiday_date": ["between", [inicio, fin]],
		},
		fields=["holiday_date", "description"],
		order_by="holiday_date asc",
	)
	festivos = {getdate(f.holiday_date): strip_html(f.description or "").strip() for f in filas}
	for fecha, descripcion in dias_libres_extra(inicio, fin).items():
		festivos.setdefault(fecha, descripcion)
	return [{"fecha": f, "descripcion": festivos[f]} for f in sorted(festivos)]


def festivos_entre(inicio, fin):
	"""Fechas festivas entre dos fechas, ambas incluidas."""
	return {f["fecha"] for f in festivos_detalle(inicio, fin)}