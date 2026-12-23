"""Gastos de los proyectos: lo que comparten la carga de horas, Gasto Directo y la API de gastos."""
import frappe

from prototipo.prototipo.doctype.coste_hora_posicion.coste_hora_posicion import (
	coste_hora,
)


def posicion_de(empleado):
	return frappe.db.get_value("Datos Laborales", empleado, "posicion") or None


def coste_actual(empleado, anio):
	"""(posición actual, coste/hora de esa posición en ese año) de una persona. Sin posición, o en una
	posición sin coste (Director), el coste es 0: sus horas cuentan, pero no suman gasto. Si su posición
	no tiene coste configurado para ese año, error (ver coste_hora_posicion.coste_hora)."""
	posicion = posicion_de(empleado)
	return posicion, coste_hora(posicion, anio)