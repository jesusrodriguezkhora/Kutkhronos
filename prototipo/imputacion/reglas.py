"""Reglas de la imputación de horas: lo que comparten el controlador de Imputacion Semana y la API."""
from datetime import timedelta

import frappe
from frappe.utils import flt, getdate, today

from prototipo.planificacion.semanas import (
	CAMPOS_DIAS,
	dias_de_semana,
	festivos_de_semana,
	horas_maximas,
	horas_por_dia,
	indices_laborables,
)
from prototipo.prototipo.doctype.planificacion_semana.planificacion_semana import (
	CONCEPTO_PROYECTO,
	CONCEPTO_VACACIONES,
	CONCEPTOS_SEMANALES,
	ESTADOS_PLANIFICABLES,
)

# Filas fijas de la imputación (salen siempre). Las vacaciones no se imputan: se leen de la planificación.
CONCEPTOS_IMPUTABLES = CONCEPTOS_SEMANALES

# Estados de los proyectos a los que se pueden imputar horas sin tenerlos planificados: los aceptados y
# las propuestas (las horas de preparar una propuesta se imputan a su proyecto, aunque luego no salga)
ESTADO_PROPUESTA = "Propuesta"
ESTADOS_IMPUTABLES = (*ESTADOS_PLANIFICABLES, ESTADO_PROPUESTA)

def jornada_de(empleado):
	"""[lunes, …, viernes]: horas de trabajo de cada día según los datos laborales de la persona, que
	son el tope de lo que puede cargar cada día. None si no tiene horas semanales."""
	datos = frappe.db.get_value(
		"Datos Laborales", {"usuario": empleado}, ["horas_semanales", *CAMPOS_DIAS], as_dict=True
	)
	if not datos or not flt(datos.horas_semanales):
		return None
	return horas_por_dia(datos)


def conflicto_de(plan, horas_dia, semana):
	"""{planificado, maximo} si a la persona le han planificado más horas de las que caben en su jornada
	de la semana (un conflicto entre coordinadores que no se resolvió); None si no lo hay.
	plan: lo que devuelve planificado_de (proyectos, conceptos y vacaciones cuentan)."""
	if horas_dia is None:
		return None
	planificado = (
		sum(plan["proyectos"].values()) + sum(plan["conceptos"].values()) + sum(plan["vacaciones"].values())
	)
	maximo = horas_maximas(horas_dia, indices_laborables(semana))
	if planificado > maximo + 1e-9:
		return {"planificado": planificado, "maximo": maximo}
	return None


def cierre(semana):
	"""Una semana se cierra para imputar el martes a las 00:00 de la semana siguiente (lunes + 8 días)."""
	return getdate(semana) + timedelta(days=8)


def esta_cerrada(semana):
	return getdate(today()) >= cierre(semana)


def planificado_de(empleado, semana):
	"""Lo planificado para una persona en una semana:
	{"proyectos": {proyecto: horas}, "conceptos": {concepto: horas}, "vacaciones": {fecha: horas},
	 "comentarios": {proyecto o concepto: texto}}"""
	resultado = {"proyectos": {}, "conceptos": {}, "vacaciones": {}, "comentarios": {}}
	plan = frappe.db.get_value("Planificacion Semana", {"semana": getdate(semana)})
	if not plan:
		return resultado

	for a in frappe.get_all(
		"Asignacion Planificacion",
		filters={"parenttype": "Planificacion Semana", "parent": plan, "empleado": empleado},
		fields=["concepto", "proyecto", "fecha", "horas", "comentario"],
	):
		if a.concepto == CONCEPTO_PROYECTO:
			resultado["proyectos"][a.proyecto] = flt(a.horas)
		elif a.concepto == CONCEPTO_VACACIONES:
			resultado["vacaciones"][getdate(a.fecha)] = flt(a.horas)
		else:
			resultado["conceptos"][a.concepto] = flt(a.horas)
		if a.comentario and a.concepto != CONCEPTO_VACACIONES:
			fila = a.proyecto if a.concepto == CONCEPTO_PROYECTO else a.concepto
			resultado["comentarios"][fila] = a.comentario
	return resultado


def dias_editables(empleado, semana):
	"""Días en los que se puede imputar: ya han llegado, su semana no está cerrada y no son festivo ni
	tienen vacaciones."""
	if esta_cerrada(semana):
		return set()
	hoy = getdate(today())
	bloqueados = set(festivos_de_semana(semana)) | set(planificado_de(empleado, semana)["vacaciones"])
	return {d for d in dias_de_semana(semana) if d <= hoy and d not in bloqueados}


def es_imputable(proyecto):
	"""Proyecto aceptado o en propuesta que no es acuerdo marco (lo que ofrece "Añadir proyecto")."""
	datos = frappe.db.get_value("Proyecto", proyecto, ["tipo", "estado"], as_dict=True)
	return bool(datos) and datos.tipo != "Acuerdo marco" and datos.estado in ESTADOS_IMPUTABLES