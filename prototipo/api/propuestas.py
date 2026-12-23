import frappe
from frappe.utils import cint, flt, get_fullname

from prototipo.prototipo.doctype.propuesta.propuesta import (
	IMPORTES,
	MARGEN_BRUTO_OBJETIVO,
	MARGEN_NETO_OBJETIVO,
	PORCENTAJE_INDIRECTOS,
	POSICIONES,
	anio_actual,
	coste_hora_del_anio,
	nombre_fee,
)
from prototipo.prototipo.doctype.proyecto.proyecto import importes_para_fee
from prototipo.roles import ROLES_GESTION, exigir_rol

# Campos que calcula el controlador al guardar
RESULTADOS = (
	"coste_personal",
	"gastos_indirectos",
	"coste_total",
	"margen_bruto",
	"margen_bruto_pct",
	"margen_neto",
	"margen_neto_pct",
)


def comprobar_proyecto(proyecto):
	if not proyecto or not frappe.db.exists("Proyecto", proyecto):
		frappe.throw("El proyecto no existe.")


def anios_fee(proyecto):
	"""Años en los que el proyecto tiene fee estimate: los de su importe (ver proyecto.importes_para_fee)
	y los que ya tengan un fee guardado (p. ej., si después se acortaron las fechas)."""
	guardados = frappe.get_all("Propuesta", filters={"proyecto": proyecto}, pluck="anio")
	return sorted(set(importes_para_fee(frappe.get_doc("Proyecto", proyecto))) | {cint(a) for a in guardados})


def anio_del_fee(proyecto, anio=None):
	"""El año pedido o, si no se pide, el año en curso si es del proyecto (si no, su primer año)."""
	if cint(anio):
		return cint(anio)
	anios = anios_fee(proyecto)
	return anio_actual() if anio_actual() in anios else anios[0]


def datos_fee(doc):
	"""Lo que la pestaña Fee Estimate necesita de un fee guardado."""
	return {
		**{campo: flt(doc.get(campo)) for campo in (*IMPORTES, *RESULTADOS)},
		"lineas": [
			{"categoria": l.categoria, "horas": l.horas, "coste_hora": l.coste_hora, "coste": l.coste}
			for l in doc.lineas
		],
		"modificado": doc.modified,
		"modificado_por": get_fullname(doc.modified_by),
	}


@frappe.whitelist()
def obtener_fees(proyecto):
	"""Fee estimates de un proyecto, uno por año, con los datos para calcularlos en vivo al editar.
	Solo para los roles de gestión.
	- anios: los años con fee (ver anios_fee); anio: el que se abre primero (ver anio_del_fee)
	- fees: {año: fee guardado, o None si ese año aún no tiene}
	- coste_hora: {año: {posición: coste/hora}} con el que se calcula el fee de cada año al guardarlo
	- anio_actual: los fees de los años anteriores son de solo lectura"""
	exigir_rol(*ROLES_GESTION)
	comprobar_proyecto(proyecto)
	anios = anios_fee(proyecto)
	guardados = {
		cint(f.anio): f.name for f in frappe.get_all("Propuesta", filters={"proyecto": proyecto}, fields=["name", "anio"])
	}
	return {
		"anios": anios,
		"anio": anio_del_fee(proyecto),
		"anio_actual": anio_actual(),
		"posiciones": POSICIONES,
		"porcentaje_indirectos": PORCENTAJE_INDIRECTOS,
		"margen_bruto_objetivo": MARGEN_BRUTO_OBJETIVO,
		"margen_neto_objetivo": MARGEN_NETO_OBJETIVO,
		"coste_hora": {a: coste_hora_del_anio(a) for a in anios},
		"fees": {a: datos_fee(frappe.get_doc("Propuesta", guardados[a])) if a in guardados else None for a in anios},
	}


def guardar_fee(proyecto, datos):
	"""Crea o actualiza el fee estimate de un proyecto en un año. Se guarda junto con los datos del
	proyecto desde la ficha: ver proyectos.guardar_ficha, que comprueba el rol.
	datos = {"anio", "honorarios", "viajes", "otros_costes_directos", "subcontratacion",
	"horas": {posición: horas}} (sin "anio", el año por defecto: ver anio_del_fee).
	Los costes y los márgenes los calcula el controlador de Propuesta."""
	comprobar_proyecto(proyecto)
	datos = datos or {}
	anio = anio_del_fee(proyecto, datos.get("anio"))

	if frappe.db.exists("Propuesta", nombre_fee(proyecto, anio)):
		doc = frappe.get_doc("Propuesta", nombre_fee(proyecto, anio))
	else:
		doc = frappe.new_doc("Propuesta")
		doc.proyecto = proyecto
		doc.anio = anio

	for campo in IMPORTES:
		doc.set(campo, flt(datos.get(campo)))

	horas = datos.get("horas") or {}
	doc.set("lineas", [{"categoria": p, "horas": cint(horas.get(p))} for p in POSICIONES])

	doc.save(ignore_permissions=True)