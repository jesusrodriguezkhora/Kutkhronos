"""Módulo Estados: buscador de proyectos aceptados y estado de cada uno (facturas, gastos reales,
márgenes frente al fee y evolución mes a mes). Para coordinación, CEO y Administración (ROLES_GESTION).

Desde aquí se enlazan al proyecto las facturas que no tienen ninguno (p. ej., las importadas del Excel
de facturación, que llegan sin proyecto)."""
import re
import unicodedata

import frappe
from frappe.utils import flt, get_fullname

from prototipo.api.facturas import ROLES_EDITAN_FACTURAS
from prototipo.api.gastos import calcular_gastos
from prototipo.prototipo.doctype.factura.factura import ESTADO_COBRADA
from prototipo.prototipo.doctype.planificacion_semana.planificacion_semana import (
	CONCEPTO_PROYECTO,
)
from prototipo.prototipo.doctype.propuesta.propuesta import (
	MARGEN_BRUTO_OBJETIVO,
	MARGEN_NETO_OBJETIVO,
)
from prototipo.prototipo.doctype.proyecto.proyecto import coordinadores_de
from prototipo.reglas_proyecto import ESTADO_CERRADO, ESTADOS_CON_GASTOS
from prototipo.roles import ROLES_GESTION, exigir_rol, tiene_rol

# Situación de cada factura en el estado del proyecto
SITUACION_COBRADA = "cobrada"
SITUACION_PENDIENTE = "pendiente"  # enviada, sin cobrar
SITUACION_RECHAZADA = "rechazada"  # anulada (en el Excel, las rechazadas en FACe se marcan anuladas)
SITUACION_ABONO = "abono"

# Palabras que no sirven para reconocer al cliente de una factura importada ("Ayto Mogán 33")
PALABRAS_VACIAS = {
	"ayto", "ayuntamiento", "ajuntament", "concello", "excmo", "excma", "ilmo", "ilma", "de", "del", "la",
	"las", "el", "los", "y", "i", "en", "sa", "sl", "slu", "s", "l", "a", "u",
}
# Máximo de facturas sin proyecto que se devuelven al buscarlas
MAXIMO_SIN_PROYECTO = 60
CAMPOS_FACTURA = [
	"name", "numero", "fecha_emision", "cliente", "proyecto", "concepto", "base", "iva", "total", "estado",
	"fecha_pago", "comentario", "importada",
]


def porcentaje(valor, base):
	return flt(valor) / flt(base) * 100 if base else None


def margenes(ingresos, bruto, neto):
	"""Margen bruto y neto en € y en % sobre los ingresos."""
	return {
		"bruto": flt(bruto, 2),
		"neto": flt(neto, 2),
		"bruto_pct": porcentaje(bruto, ingresos),
		"neto_pct": porcentaje(neto, ingresos),
	}


def margenes_de(gastos):
	"""Márgenes real y previsto (los del fee) sobre los honorarios del fee, frente al objetivo.
	`gastos`: el resultado de calcular_gastos (de un año o del proyecto entero)."""
	ingresos = gastos["honorarios"]
	real_bruto = ingresos - gastos["personal"]["coste"] - gastos["directos"]["coste"]
	real_neto = real_bruto - gastos["indirectos"]["coste"]
	return {
		"ingresos": ingresos,
		# Sin fee no hay ingresos con los que calcular márgenes
		"real": margenes(ingresos, real_bruto, real_neto) if ingresos else None,
		"previsto": margenes(ingresos, gastos["fee_margen_bruto"], gastos["fee_margen_neto"]) if ingresos else None,
		"objetivo": {"bruto_pct": MARGEN_BRUTO_OBJETIVO, "neto_pct": MARGEN_NETO_OBJETIVO},
	}


def siguiente_mes(mes):
	"""'2026-12' -> '2027-01'"""
	anio, m = map(int, mes.split("-"))
	return f"{anio + m // 12:04d}-{m % 12 + 1:02d}"


def evolucion_mensual(proyectos):
	"""[{mes: 'AAAA-MM', horas, personal, directos, gasto}], del primer mes con actividad al último, con
	los meses intermedios sin actividad a 0. Gasto = personal (horas × coste congelado) + directos."""
	if not proyectos:
		return []
	por_mes = {}

	def mes_de(mes):
		return por_mes.setdefault(mes, {"horas": 0, "personal": 0, "directos": 0})

	for mes, horas, coste in frappe.db.sql(
		"""select date_format(fecha, '%%Y-%%m'), sum(horas), sum(horas * coste_hora)
		from `tabLinea Imputacion`
		where parenttype = 'Imputacion Semana' and concepto = %(concepto)s and proyecto in %(proyectos)s
		group by 1""",
		{"concepto": CONCEPTO_PROYECTO, "proyectos": tuple(proyectos)},
	):
		mes_de(mes).update(horas=flt(horas), personal=flt(coste, 2))

	for mes, coste in frappe.db.sql(
		"""select date_format(fecha, '%%Y-%%m'), sum(coste)
		from `tabGasto Directo` where proyecto in %(proyectos)s group by 1""",
		{"proyectos": tuple(proyectos)},
	):
		mes_de(mes)["directos"] = flt(coste, 2)

	if not por_mes:
		return []
	resultado, mes, ultimo = [], min(por_mes), max(por_mes)
	while mes <= ultimo:
		valores = por_mes.get(mes, {"horas": 0, "personal": 0, "directos": 0})
		resultado.append({"mes": mes, **valores, "gasto": flt(valores["personal"] + valores["directos"], 2)})
		mes = siguiente_mes(mes)
	return resultado


def situacion(factura):
	if factura.estado == ESTADO_COBRADA:
		return SITUACION_COBRADA
	if factura.estado == "Anulada":
		return SITUACION_RECHAZADA
	if factura.estado == "Abono":
		return SITUACION_ABONO
	return SITUACION_PENDIENTE


def facturas_de(proyectos, importe):
	"""Facturas de unos proyectos (el proyecto y, en un acuerdo marco, sus basados) y su resumen frente
	al importe del proyecto (todo sin IVA, sobre la base):
	- facturado: enviadas y cobradas (la facturación real del resto de la aplicación); pct del importe.
	- cobrado / pendiente: lo cobrado y lo enviado sin cobrar (pendiente_total, con IVA).
	- rechazado: anuladas (las rechazadas en FACe se marcan así en el Excel). abonos: suma (negativa).
	- por_facturar: importe - facturado (None sin importe).
	- rechazadas_face: enviadas cuyo comentario dice que FACe las ha rechazado (para revisarlas)."""
	lista = frappe.get_all(
		"Factura",
		filters={"proyecto": ["in", list(proyectos) or [""]]},
		fields=CAMPOS_FACTURA,
		order_by="fecha_emision desc, numero desc",
	)
	suma = {s: 0 for s in (SITUACION_COBRADA, SITUACION_PENDIENTE, SITUACION_RECHAZADA, SITUACION_ABONO)}
	cuantas = dict.fromkeys(suma, 0)
	pendiente_total = 0
	rechazadas_face = 0
	for f in lista:
		f.situacion = situacion(f)
		f.rechazada_face = f.situacion == SITUACION_PENDIENTE and "rechaz" in (f.comentario or "").lower()
		suma[f.situacion] += flt(f.base)
		cuantas[f.situacion] += 1
		if f.situacion == SITUACION_PENDIENTE:
			pendiente_total += flt(f.total)
		rechazadas_face += 1 if f.rechazada_face else 0
	facturado = suma[SITUACION_COBRADA] + suma[SITUACION_PENDIENTE]
	return {
		"lista": lista,
		"resumen": {
			"importe": flt(importe, 2),
			"facturado": flt(facturado, 2),
			"facturado_pct": porcentaje(facturado, importe),
			"cobrado": flt(suma[SITUACION_COBRADA], 2),
			"pendiente": flt(suma[SITUACION_PENDIENTE], 2),
			"pendiente_total": flt(pendiente_total, 2),
			"rechazado": flt(suma[SITUACION_RECHAZADA], 2),
			"abonos": flt(suma[SITUACION_ABONO], 2),
			"por_facturar": flt(flt(importe) - facturado, 2) if importe else None,
			"cuantas": cuantas,
			"rechazadas_face": rechazadas_face,
		},
	}


def palabras(texto):
	"""Palabras que identifican a un cliente: "Ayto Mogán 33" -> {"mogan"}."""
	texto = unicodedata.normalize("NFKD", texto or "").encode("ascii", "ignore").decode().lower()
	return {p for p in re.findall(r"[a-z]+", texto) if len(p) > 2 and p not in PALABRAS_VACIAS}


@frappe.whitelist()
def facturas_sin_proyecto(proyecto, texto=None):
	"""Facturas sin proyecto que se pueden enlazar a uno, de la más reciente a la más antigua (máximo
	MAXIMO_SIN_PROYECTO). Con texto, las que lo tienen en el número, el cliente o el concepto; sin
	texto, las sugeridas: las de un cliente que se parece al del proyecto (sugerida = True)."""
	exigir_rol(*ROLES_EDITAN_FACTURAS)
	cliente = frappe.db.get_value("Proyecto", proyecto, "cliente")
	if cliente is None and not frappe.db.exists("Proyecto", proyecto):
		frappe.throw("El proyecto no existe.")
	texto = (texto or "").strip()
	o_filtros = None
	if texto:
		patron = f"%{texto}%"
		o_filtros = [["numero", "like", patron], ["cliente", "like", patron], ["concepto", "like", patron]]
	lista = frappe.get_all(
		"Factura",
		filters={"proyecto": ["is", "not set"]},
		or_filters=o_filtros,
		fields=CAMPOS_FACTURA,
		order_by="fecha_emision desc, numero desc",
		limit_page_length=0 if not texto else MAXIMO_SIN_PROYECTO,
	)
	del_cliente = palabras(frappe.db.get_value("Customer", cliente, "customer_name") or cliente) if cliente else set()
	for f in lista:
		f.situacion = situacion(f)
		f.sugerida = bool(del_cliente & palabras(f.cliente)) or f.cliente == cliente
	if not texto:
		lista = [f for f in lista if f.sugerida]
	return {"facturas": lista[:MAXIMO_SIN_PROYECTO], "mas": len(lista) > MAXIMO_SIN_PROYECTO}


@frappe.whitelist(methods=["POST"])
def enlazar_facturas(proyecto, facturas):
	"""Enlaza facturas sin proyecto al proyecto (todas o ninguna)."""
	exigir_rol(*ROLES_EDITAN_FACTURAS)
	facturas = frappe.parse_json(facturas) or []
	if not facturas:
		frappe.throw("Elige las facturas que quieres enlazar.")
	for nombre in facturas:
		doc = frappe.get_doc("Factura", nombre)
		if doc.proyecto and doc.proyecto != proyecto:
			frappe.throw(f"La factura {doc.numero} ya es del proyecto {doc.proyecto}.")
		doc.proyecto = proyecto
		doc.save()
	return {"enlazadas": len(facturas)}


@frappe.whitelist(methods=["POST"])
def desenlazar_factura(factura):
	"""Quita una factura de su proyecto (vuelve a quedar sin proyecto)."""
	exigir_rol(*ROLES_EDITAN_FACTURAS)
	doc = frappe.get_doc("Factura", factura)
	doc.proyecto = None
	doc.save()
	return {"ok": True}


@frappe.whitelist()
def buscar_proyectos(texto=None):
	"""Proyectos aceptados o cerrados cuyo código (también uno anterior), nombre, descripción o cliente
	contienen el texto (máximo 20).
	Sin texto, los últimos modificados."""
	exigir_rol(*ROLES_GESTION)
	texto = (texto or "").strip()
	o_filtros = None
	if texto:
		patron = f"%{texto}%"
		o_filtros = [
			["name", "like", patron],
			["codigos_anteriores", "like", patron],
			["nombre", "like", patron],
			["descripcion", "like", patron],
			["cliente", "like", patron],
		]
	return frappe.get_all(
		"Proyecto",
		filters={"estado": ["in", ESTADOS_CON_GASTOS]},
		or_filters=o_filtros,
		fields=["name", "nombre", "descripcion", "cliente", "tipo", "estado", "acuerdo_marco"],
		order_by="modified desc",
		limit_page_length=20,
	)


@frappe.whitelist()
def obtener_estado(proyecto, anio=None):
	"""Estado de un proyecto aceptado: cabecera, facturas (ver facturas_de), gastos (la misma tabla que la
	antigua pestaña Gastos), márgenes real y previsto frente al objetivo, y evolución mes a mes.
	Los gastos y los márgenes son de `anio` o, sin él, del proyecto entero (gastos.anios: los años que se
	pueden elegir); la cabecera, las facturas y la evolución mensual son siempre del proyecto entero.
	enlaza_facturas: si quien lo ve puede enlazar y quitar facturas."""
	exigir_rol(*ROLES_GESTION)
	gastos = calcular_gastos(proyecto, anio)  # también comprueba que existe y que está aceptado

	cabecera = frappe.db.get_value(
		"Proyecto",
		proyecto,
		["name", "nombre", "descripcion", "cliente", "tipo", "estado", "fecha_inicio", "fecha_fin", "importe"],
		as_dict=True,
	)
	# Uno o varios coordinadores. responsable_nombre: todos, separados por comas
	cabecera["coordinadores"] = [get_fullname(u) for u in coordinadores_de(proyecto)]
	cabecera["responsable_nombre"] = ", ".join(cabecera["coordinadores"]) or None
	# Un proyecto cerrado se consulta en solo lectura (las facturas sí se pueden seguir enlazando)
	cabecera["cerrado"] = cabecera.estado == ESTADO_CERRADO

	proyectos = gastos["basados"] if gastos["acuerdo_marco"] else [proyecto]
	return {
		"proyecto": cabecera,
		"gastos": gastos,
		"margenes": margenes_de(gastos),
		# Los del proyecto entero, para los indicadores de arriba (que no cambian con el año)
		"margenes_total": margenes_de(calcular_gastos(proyecto)) if gastos["anio"] else None,
		"mensual": evolucion_mensual(proyectos),
		# Las del propio proyecto y, en un acuerdo marco, también las de sus basados
		"facturas": facturas_de([proyecto, *gastos["basados"]], cabecera.importe),
		"enlaza_facturas": tiene_rol(*ROLES_EDITAN_FACTURAS),
	}