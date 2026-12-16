import frappe
from frappe.utils import flt


def coste_hora_medio():
	"""{posición: coste/hora medio} de los empleados activos, como se calculaba cuando se escribió este
	parche (el coste por hora individual de Datos Laborales ya no está en el DocType, pero la columna sigue
	en la base de datos)."""
	por_posicion = {}
	for posicion, coste in frappe.db.sql(
		"""select d.posicion, d.coste_hora from `tabDatos Laborales` d join `tabUser` u on u.name = d.usuario
		where u.enabled = 1 and d.coste_hora > 0
		and d.posicion in ('Coordinador', 'Consultor Senior', 'Consultor', 'Prácticas', 'Beca')"""
	):
		por_posicion.setdefault(posicion, []).append(flt(coste))
	return {p: sum(c) / len(c) for p, c in por_posicion.items()}


def execute():
	"""Horas cargadas antes de congelar el coste: se les pone la posición actual de la persona y el
	coste/hora medio de hoy de esa posición (no hay forma de saber los de entonces)."""
	medias = coste_hora_medio()
	posiciones = dict(frappe.get_all("Datos Laborales", fields=["usuario", "posicion"], as_list=True))

	for linea in frappe.db.sql(
		"""select l.name, i.empleado from `tabLinea Imputacion` l
		join `tabImputacion Semana` i on i.name = l.parent
		where l.parenttype = 'Imputacion Semana' and ifnull(l.posicion, '') = ''""",
		as_dict=True,
	):
		posicion = posiciones.get(linea.empleado)
		frappe.db.set_value(
			"Linea Imputacion",
			linea.name,
			{"posicion": posicion, "coste_hora": flt(medias.get(posicion), 2) if posicion else 0},
			update_modified=False,
		)