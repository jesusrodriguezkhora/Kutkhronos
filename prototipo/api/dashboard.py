"""Datos de los dashboards de la SPA que no son el del CEO (ese es prototipo.api.panel).

Cada endpoint devuelve solo datos del usuario de la sesión: no hay forma de pedir los de otra persona.
Para añadir un KPI basta con calcularlo aquí y declararlo en la
lista KPIS del dashboard correspondiente de la SPA (dashboard/src/dashboard/)."""
import frappe
from frappe.utils import cint, flt, getdate, nowdate

from prototipo import vacaciones
from prototipo.api.panel import repartir_por_anio
from prototipo.planificacion.semanas import horas_maximas, indices_laborables, lunes_de, plantilla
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
	"facturacion",
	"importe",
	"iva_porcentaje",
	"fecha_alta",
]

# Clave de los KPIs de todos los años juntos (el resto de claves son años)
TODOS = "todos"


def facturacion_real_por_anio(proyectos):
	"""{proyecto: {año: base}} de las facturas reales (ESTADOS_FACTURACION_REAL) de unos proyectos,
	según su fecha de emisión. Una sola consulta para las tarjetas y los KPIs."""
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


def sumar_por_anio(*diccionarios):
	"""Suma año a año varios {año: importe}."""
	total = {}
	for d in diccionarios:
		for anio, importe in d.items():
			total[anio] = total.get(anio, 0) + importe
	return total


def kpis_coordinacion(proyectos, facturacion, anio=None):
	"""KPIs de un año (anio=None: de todos los años juntos). Un proyecto es de un año si tiene importe
	ese año (su tabla Importe por año o, sin ella, el año de alta: mismo criterio que el Pipeline y el
	panel del CEO).

	- aceptados: proyectos aceptados de ese año.
	- facturacion_prevista: lo que se espera facturar ese año de los aceptados, con IVA (importe del
	  año × (1 + IVA del proyecto)).
	- facturacion_real: base (sin IVA) de las facturas reales emitidas ese año de sus proyectos
	  aceptados. Cada factura cuenta una vez, en su propio proyecto.
	- en_propuesta / en_oportunidad: proyectos de ese año en ese estado."""

	def es_del_anio(p):
		return anio is None or anio in p.anios

	def del_anio(por_anio):
		return por_anio.get(anio, 0) if anio is not None else sum(por_anio.values())

	aceptados = [p for p in proyectos if p.estado == ESTADO_ACEPTADO]
	return {
		"aceptados": sum(1 for p in aceptados if es_del_anio(p)),
		"facturacion_prevista": flt(
			sum(del_anio(p.por_anio) * (1 + flt(p.iva_porcentaje) / 100) for p in aceptados)
		),
		"facturacion_real": flt(sum(del_anio(facturacion.get(p.name, {})) for p in aceptados)),
		"en_propuesta": sum(1 for p in proyectos if p.estado == ESTADO_PROPUESTA and es_del_anio(p)),
		"en_oportunidad": sum(1 for p in proyectos if p.estado == ESTADO_OPORTUNIDAD and es_del_anio(p)),
	}


@frappe.whitelist()
def obtener_dashboard_coordinacion():
	"""Dashboard de coordinación: los proyectos de los que el usuario de la sesión es responsable, con
	sus KPIs.

	- anio: el año en curso (fecha del servidor), el que la SPA selecciona al entrar.
	- anios: años del selector (los de sus proyectos y facturas, más el actual), de más reciente a más
	  antiguo.
	- kpis: {año: KPIs de ese año, "todos": KPIs de todos los años} (ver kpis_coordinacion). Van todos
	  calculados para que el selector de año los cambie sin volver a llamar al servidor.
	- proyectos: cada uno con `anios` (los de su importe, para el filtro) y `facturacion_real` ({año:
	  base} de sus facturas reales; en un acuerdo marco, también las de sus contratos basados, que es
	  donde se factura)."""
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
	for p in proyectos:
		p.anios = sorted((a for a, importe in p.por_anio.items() if importe), reverse=True)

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

	anios = {anio_actual}
	for p in proyectos:
		anios.update(p.anios)
	for por_anio in facturacion.values():
		anios.update(por_anio)
	anios = sorted(anios, reverse=True)

	kpis = {str(a): kpis_coordinacion(proyectos, facturacion, a) for a in anios}
	kpis[TODOS] = kpis_coordinacion(proyectos, facturacion)

	for p in proyectos:
		p["facturacion_real"] = {
			str(a): flt(importe)
			for a, importe in sumar_por_anio(
				facturacion.get(p.name, {}), *(facturacion.get(b, {}) for b in basados_de.get(p.name, []))
			).items()
		}
		for campo in ("por_anio", "importe", "iva_porcentaje", "fecha_alta"):
			p.pop(campo, None)

	return {"anio": anio_actual, "anios": anios, "kpis": kpis, "proyectos": proyectos}


# Líneas de imputación de horas a proyectos de una persona (base de los KPIs del dashboard general)
LINEAS_DE_PROYECTO = """
	from `tabLinea Imputacion` l
	inner join `tabImputacion Semana` s on s.name = l.parent
	where l.parenttype = 'Imputacion Semana'
		and s.empleado = %(empleado)s
		and l.concepto = %(concepto)s
		and ifnull(l.proyecto, '') != ''
		and l.horas > 0"""


@frappe.whitelist()
def obtener_dashboard_general():
	"""Dashboard de los empleados: lo que ha hecho el usuario de la sesión.

	- kpis.proyectos_trabajados: proyectos distintos en los que ha imputado horas alguna vez (todo su
	  histórico), según sus registros de imputación, no los proyectos que tenga asignados.
	- kpis.propuestas: de esos, en cuántos imputó horas mientras estaban en Propuesta (el estado se
	  guarda en cada línea al imputar, así que cuenta aunque después la propuesta no saliera).
	- kpis.vacaciones_restantes: días de vacaciones que le quedan; el detalle, en `vacaciones` (ver
	  prototipo.vacaciones.saldos).
	- kpis.horas_semana: horas que tiene planificadas esta semana (todo: proyectos, comercial, interno,
	  formación y vacaciones); en `semana`, su máximo y su jornada de cada día.
	- proyectos: los proyectos en los que ha imputado horas, con su descripción y sus fechas de inicio
	  y de fin, del más reciente al más antiguo."""
	exigir_rol(ROL_EMPLEADO)
	parametros = {"empleado": frappe.session.user, "concepto": CONCEPTO_PROYECTO, "propuesta": ESTADO_PROPUESTA}

	trabajados = [
		fila[0] for fila in frappe.db.sql(f"select distinct l.proyecto {LINEAS_DE_PROYECTO}", parametros)
	]
	propuestas = frappe.db.sql(
		f"select count(distinct l.proyecto) {LINEAS_DE_PROYECTO} and l.estado_proyecto = %(propuesta)s",
		parametros,
	)[0][0]

	proyectos = frappe.get_all(
		"Proyecto",
		filters={"name": ["in", trabajados or [""]]},
		fields=["name", "descripcion", "fecha_inicio", "fecha_fin"],
	)
	# Primero los que empezaron más tarde; los que no tienen fecha de inicio, al final
	proyectos.sort(key=lambda p: (p.fecha_inicio is not None, p.fecha_inicio or "", p.name), reverse=True)

	saldo = vacaciones.saldo(frappe.session.user) if vacaciones.persona(frappe.session.user) else None
	semana = horas_de_la_semana(frappe.session.user)

	return {
		"kpis": {
			"proyectos_trabajados": len(trabajados),
			"propuestas": cint(propuestas),
			"vacaciones_restantes": saldo["disponibles"] if saldo else None,
			"horas_semana": semana["planificado"] if semana else None,
		},
		"vacaciones": saldo,
		"semana": semana,
		"proyectos": proyectos,
	}


def horas_de_la_semana(usuario):
	"""{lunes, planificado, maximo, horas_dia} de la semana actual de una persona de la plantilla, o
	None si no está en ella (sin horas semanales)."""
	yo = next((e for e in plantilla() if e["usuario"] == usuario), None)
	if not yo:
		return None
	lunes = lunes_de(nowdate())
	plan = frappe.db.get_value("Planificacion Semana", {"semana": lunes})
	planificado = (
		flt(
			frappe.db.sql(
				"""select coalesce(sum(horas), 0) from `tabAsignacion Planificacion`
				where parenttype = 'Planificacion Semana' and parent = %s and empleado = %s""",
				(plan, usuario),
			)[0][0]
		)
		if plan
		else 0
	)
	return {
		"lunes": lunes,
		"planificado": planificado,
		"maximo": horas_maximas(yo["horas_dia"], indices_laborables(lunes)),
		"horas_dia": yo["horas_dia"],
	}
