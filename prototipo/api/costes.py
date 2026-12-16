"""Recursos › Empleados › Coste hora: el coste por hora de cada posición en cada año. Solo CEO y
Administración (también en el DocType Coste Hora Posicion). Lo usan la carga de horas (coste congelado de
cada hora, del año de su fecha) y el fee estimate (año en curso)."""
import frappe
from frappe.utils import cint, flt, get_fullname, getdate, nowdate

from prototipo.prototipo.doctype.coste_hora_posicion.coste_hora_posicion import DOCTYPE, POSICIONES_CON_COSTE
from prototipo.roles import ROLES_CEO_ADMINISTRACION, exigir_rol


def empleados_por_posicion():
	"""{posición: nº de empleados activos con esa posición}."""
	activos = set(frappe.get_all("User", filters={"enabled": 1}, pluck="name"))
	cuenta = {}
	for d in frappe.get_all("Datos Laborales", fields=["usuario", "posicion"]):
		if d.usuario in activos and d.posicion:
			cuenta[d.posicion] = cuenta.get(d.posicion, 0) + 1
	return cuenta


@frappe.whitelist()
def obtener_costes(anio=None):
	"""Costes de un año (por defecto, el actual), una fila por posición, con los del año anterior para
	comparar o copiar. anios: los que tienen algún coste, más el actual y el siguiente."""
	exigir_rol(*ROLES_CEO_ADMINISTRACION)
	actual = getdate(nowdate()).year
	anio = cint(anio) or actual

	registros = frappe.get_all(
		DOCTYPE,
		filters={"anio": ["in", [anio, anio - 1]]},
		fields=["name", "posicion", "anio", "coste_hora", "modified", "modified_by"],
	)
	del_anio = {r.posicion: r for r in registros if cint(r.anio) == anio}
	anterior = {r.posicion: flt(r.coste_hora, 2) for r in registros if cint(r.anio) == anio - 1}
	empleados = empleados_por_posicion()

	filas = []
	for posicion in POSICIONES_CON_COSTE:
		r = del_anio.get(posicion)
		filas.append(
			{
				"posicion": posicion,
				"coste_hora": flt(r.coste_hora, 2) if r else None,
				"anterior": anterior.get(posicion),
				"empleados": empleados.get(posicion, 0),
				"modificado": str(r.modified) if r else None,
				"modificado_por": get_fullname(r.modified_by) if r else None,
			}
		)

	anios = set(cint(a) for a in frappe.get_all(DOCTYPE, pluck="anio", distinct=True))
	anios |= {actual, actual + 1, anio}
	return {
		"anio": anio,
		"anio_actual": actual,
		"anios": sorted(anios, reverse=True),
		"filas": filas,
		"faltan": [f["posicion"] for f in filas if not f["coste_hora"]],
	}


@frappe.whitelist(methods=["POST"])
def guardar_costes(anio, costes):
	"""Guarda los costes de un año: costes = {posición: coste/hora}. Solo cambia ese año (los demás no se
	tocan) y solo las posiciones que llegan. Un coste no se puede quitar, solo cambiar (las horas que se
	imputen de ese año lo necesitan). Las horas ya imputadas conservan su coste congelado."""
	exigir_rol(*ROLES_CEO_ADMINISTRACION)
	anio = cint(anio)
	costes = frappe.parse_json(costes) or {}
	for posicion, valor in costes.items():
		if posicion not in POSICIONES_CON_COSTE:
			frappe.throw(f"La posición {posicion} no tiene coste por hora.")
		nombre = frappe.db.get_value(DOCTYPE, {"posicion": posicion, "anio": anio})
		if valor in (None, ""):
			if nombre:
				frappe.throw(f"El coste de {posicion} en {anio} no se puede quitar: pon otro valor.")
			continue
		if nombre:
			doc = frappe.get_doc(DOCTYPE, nombre)
			if flt(doc.coste_hora, 2) == flt(valor, 2):
				continue
		else:
			doc = frappe.new_doc(DOCTYPE)
			doc.posicion = posicion
			doc.anio = anio
		doc.coste_hora = flt(valor, 2)
		doc.save(ignore_permissions=True)
	return obtener_costes(anio)
