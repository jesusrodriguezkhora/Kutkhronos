import frappe
from frappe.utils import flt, getdate, today

from prototipo.planificacion.semanas import CAMPOS_DIAS, horas_por_dia, jornada_del_dia, reparto_por_defecto


def execute():
	"""Datos Laborales pasa a tener la jornada de cada día (lunes a viernes). A quien ya tiene horas
	semanales se le pone el reparto por defecto (40 h: 8,5 h de lunes a jueves y 6 h el viernes; otras
	horas: lo mismo cada día), y sus vacaciones ya planificadas de hoy en adelante pasan a valer la
	jornada de su día (antes valían horas semanales / 5)."""
	for d in frappe.get_all("Datos Laborales", fields=["name", "horas_semanales", *CAMPOS_DIAS]):
		if not flt(d.horas_semanales) or any(flt(d.get(c)) for c in CAMPOS_DIAS):
			continue
		frappe.db.set_value(
			"Datos Laborales",
			d.name,
			dict(zip(CAMPOS_DIAS, reparto_por_defecto(d.horas_semanales))),
			update_modified=False,
		)

	jornadas = {
		d.usuario: horas_por_dia(d)
		for d in frappe.get_all("Datos Laborales", fields=["usuario", "horas_semanales", *CAMPOS_DIAS])
		if flt(d.horas_semanales)
	}
	for a in frappe.get_all(
		"Asignacion Planificacion",
		filters={"parenttype": "Planificacion Semana", "concepto": "Vacaciones", "fecha": [">=", getdate(today())]},
		fields=["name", "empleado", "fecha", "horas"],
	):
		if a.empleado not in jornadas:
			continue
		horas = jornada_del_dia(jornadas[a.empleado], a.fecha)
		if horas and abs(horas - flt(a.horas)) > 1e-9:
			frappe.db.set_value("Asignacion Planificacion", a.name, "horas", horas, update_modified=False)
