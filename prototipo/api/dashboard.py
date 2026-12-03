"""Datos de los dashboards de la SPA que no son el del CEO (ese es prototipo.api.panel).

Cada endpoint devuelve solo datos del usuario de la sesión: no hay forma de pedir los de otra persona.
`kpis` es un diccionario {clave: valor}: para añadir un KPI basta con calcularlo aquí y declararlo en la
lista KPIS del dashboard correspondiente de la SPA (dashboard/src/dashboard/)."""
import frappe
from frappe.utils import cint, flt, getdate, nowdate

from prototipo.api.panel import repartir_por_anio
from prototipo.prototipo.doctype.factura.factura import ESTADOS_FACTURACION_REAL
from prototipo.prototipo.doctype.planificacion_semana.planificacion_semana import CONCEPTO_PROYECTO
from prototipo.roles import ROL_COORDINADOR, ROL_EMPLEADO, exigir_rol

ESTADO_ACEPTADO = "Aceptado"
ESTADO_PROPUESTA = "Propuesta"
ESTADO_OPORTUNIDAD = "Oportunidad"
TIPO_ACUERDO_MARCO = "Acuerdo marco"

# Campos de cada proyecto que recibe el dashboard de coordinación (tarjetas y su detalle)
CAMPOS_PROYECTO = [
	"name",
	"descripcion",
	"estado",
	"tipo",
	"cliente",
	"acuerdo_marco",
	"comentarios",
	"importe",
	"fecha_alta",
]

# KPIs que el modelo de datos no permite calcular, con el motivo (la SPA lo muestra en su tarjeta).
# Proyecto no guarda la fecha en que se aceptó (ni el historial de cambios de su estado), así que no se
# puede saber cuántos proyectos se aceptaron en un año: no se aproxima con otra fecha para no dar por
# buena una cifra que no lo es.
KPIS_NO_DISPONIBLES = {
	"aceptados_en_anio": "Los proyectos no registran su fecha de aceptación",
}


def facturacion_real_por_anio(proyectos):
	"""{proyecto: {año: base}} de las facturas reales (ESTADOS_FACTURACION_REAL) de unos proyectos,
	según su fecha de emisión. Una sola consulta para las tarjetas y el KPI del año."""
	resultado = {}
	if not proyectos:
		return resultado
	for proyecto, anio, base in frappe.db.sql(
		"""select proyecto, year(fecha_emision), sum(base)
		from `tabFactura`
		where proyecto in %(proyectos)s and estado in %(estados)s and fecha_emision is not null
		group by proyecto, year(fecha_emision)""",
		{"proyectos": tuple(proyectos), "estados": ESTADOS_FACTURACION_REAL},
	):
		resultado.setdefault(proyecto, {})[cint(anio)] = flt(base)
	return resultado


@frappe.whitelist()
def obtener_dashboard_coordinacion():
	"""Dashboard de coordinación: los proyectos de los que el usuario de la sesión es responsable, con
	sus KPIs.

	KPIs (el año en curso es el de la fecha del servidor):
	- aceptados_en_anio: no disponible (ver KPIS_NO_DISPONIBLES).
	- aceptados_del_anio: proyectos aceptados con importe asignado al año en curso, se aceptaran cuando
	  se aceptaran (mismo criterio que el panel del CEO: su tabla Importe por año o, sin ella, el año de
	  alta).
	- facturacion_real_anio: base de las facturas reales emitidas este año de sus proyectos aceptados.
	- en_propuesta / en_oportunidad: proyectos en ese estado ahora mismo.

	Cada proyecto lleva `anios` (los de su importe, para el filtro de año de la SPA) y
	`facturacion_real` (todas sus facturas reales; en un acuerdo marco, también las de sus contratos
	basados, que es donde se factura)."""
	exigir_rol(ROL_COORDINADOR)
	anio_actual = getdate(nowdate()).year

	proyectos = frappe.get_list(
		"Proyecto",
		filters={"responsable": frappe.session.user},
		fields=CAMPOS_PROYECTO,
		order_by="creation desc",
		limit_page_length=0,
	)
	repartir_por_anio(proyectos)

	# Contratos basados de sus acuerdos marco, para la facturación real de cada acuerdo
	acuerdos = [p.name for p in proyectos if p.tipo == TIPO_ACUERDO_MARCO]
	basados_de = {}
	if acuerdos:
		for b in frappe.get_all(
			"Proyecto", filters={"acuerdo_marco": ["in", acuerdos]}, fields=["name", "acuerdo_marco"]
		):
			basados_de.setdefault(b.acuerdo_marco, []).append(b.name)

	facturacion = facturacion_real_por_anio(
		list({p.name for p in proyectos} | {b for lista in basados_de.values() for b in lista})
	)
	total_facturado = {nombre: sum(anios.values()) for nombre, anios in facturacion.items()}

	aceptados = [p for p in proyectos if p.estado == ESTADO_ACEPTADO]

	for p in proyectos:
		p["anios"] = sorted((a for a, importe in p.pop("por_anio").items() if importe), reverse=True)
		p["facturacion_real"] = flt(
			total_facturado.get(p.name, 0) + sum(total_facturado.get(b, 0) for b in basados_de.get(p.name, []))
		)
		p.pop("importe", None)
		p.pop("fecha_alta", None)

	return {
		"anio": anio_actual,
		"kpis": {
			"aceptados_en_anio": None,
			"aceptados_del_anio": sum(1 for p in aceptados if anio_actual in p["anios"]),
			# Cada factura cuenta una vez: la de su propio proyecto (no la suma del acuerdo marco)
			"facturacion_real_anio": flt(sum(facturacion.get(p.name, {}).get(anio_actual, 0) for p in aceptados)),
			"en_propuesta": sum(1 for p in proyectos if p.estado == ESTADO_PROPUESTA),
			"en_oportunidad": sum(1 for p in proyectos if p.estado == ESTADO_OPORTUNIDAD),
		},
		"kpis_no_disponibles": KPIS_NO_DISPONIBLES,
		"proyectos": proyectos,
	}


@frappe.whitelist()
def obtener_dashboard_general():
	"""Dashboard de los empleados: KPIs de lo que ha hecho el usuario de la sesión.

	- proyectos_trabajados: proyectos distintos en los que ha imputado horas alguna vez (todo su
	  histórico), según sus registros de imputación, no los proyectos que tenga asignados."""
	exigir_rol(ROL_EMPLEADO)

	proyectos_trabajados = frappe.db.sql(
		"""select count(distinct l.proyecto)
		from `tabLinea Imputacion` l
		inner join `tabImputacion Semana` s on s.name = l.parent
		where l.parenttype = 'Imputacion Semana'
			and s.empleado = %(empleado)s
			and l.concepto = %(concepto)s
			and ifnull(l.proyecto, '') != ''
			and l.horas > 0""",
		{"empleado": frappe.session.user, "concepto": CONCEPTO_PROYECTO},
	)[0][0]

	return {"kpis": {"proyectos_trabajados": cint(proyectos_trabajados)}}
