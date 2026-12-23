"""Fee estimate de los proyectos (uno por año, DocType Propuesta): cuándo está relleno, de qué años es y
cuándo sus honorarios son el importe del proyecto."""
import frappe
from frappe.utils import cint, flt, getdate, nowdate

from prototipo.reglas_proyecto import ESTADOS_CON_FEE, TIPOS_CON_FEE

def con_fee_relleno(proyectos, anio=None):
	"""De esos proyectos, los que tienen algún fee estimate relleno (de `anio`, o de cualquier año sin
	él): con horas o costes directos guardados. Los honorarios no cuentan: al aceptar los pone el importe
	de cada año."""
	if not proyectos:
		return set()
	return set(
		frappe.db.sql_list(
			f"""select distinct p.proyecto from `tabPropuesta` p
			where p.proyecto in %(proyectos)s {"and p.anio = %(anio)s" if anio else ""} and (
				p.viajes > 0 or p.otros_costes_directos > 0 or p.subcontratacion > 0
				or exists (
					select 1 from `tabLinea Propuesta` l
					where l.parenttype = 'Propuesta' and l.parent = p.name and l.horas > 0
				)
			)""",
			{"proyectos": tuple(proyectos), "anio": cint(anio)},
		)
	)


def tiene_fee_relleno(proyecto):
	"""¿Tiene el proyecto algún fee estimate relleno, de cualquier año? (ver con_fee_relleno)"""
	return proyecto in con_fee_relleno([proyecto])


def importes_para_fee(proyecto):
	"""{año: importe} de los años que tienen fee estimate: los de su importe por año (de la fecha de
	inicio a la de fin) o, sin fechas, solo el año de alta con todo el importe. `proyecto`: el documento."""
	if proyecto.importes_anuales:
		return {cint(f.anio): flt(f.importe, 2) for f in proyecto.importes_anuales}
	return {getdate(proyecto.fecha_alta or proyecto.creation or nowdate()).year: flt(proyecto.importe, 2)}


def honorarios_fijos(tipo, estado):
	"""En un proyecto aceptado, los honorarios del fee de cada año son el importe de ese año: no se
	cambian a mano (las horas y los costes, sí)."""
	return tipo in TIPOS_CON_FEE and estado in ESTADOS_CON_FEE