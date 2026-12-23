import frappe
from frappe.utils import cint, flt, getdate, nowdate

from prototipo.reglas_proyecto import (
	ESTADO_ACEPTADO,
	ESTADO_CERRADO,
	ESTADO_OPORTUNIDAD,
	ESTADO_PROPUESTA,
	ESTADO_RECHAZADO,
	ESTADOS_GANADOS,
	TIPO_ACUERDO_MARCO,
	TIPO_CONTRATO_MENOR,
	TIPO_CONTRATO_PRIVADO,
	TIPO_LICITACION,
	TIPO_SUBVENCION,
)
from prototipo.roles import ROLES_APP, ROLES_DIRECCION, exigir_rol, tiene_rol

# Cartera de un año: lo ganado (ESTADOS_GANADOS) más lo que aún puede llegar (propuestas y oportunidades)
ESTADOS_CARTERA = (*ESTADOS_GANADOS, ESTADO_PROPUESTA, ESTADO_OPORTUNIDAD)

# Columnas del pipeline, en orden. Los cerrados cuentan en la de aceptados (se ganaron).
PIPELINE = (ESTADO_ACEPTADO, ESTADO_PROPUESTA, ESTADO_OPORTUNIDAD, ESTADO_RECHAZADO)
COLUMNA_DE_ESTADO = {ESTADO_CERRADO: ESTADO_ACEPTADO}

# Tipos del reparto por tipo, siempre en este orden (aunque no tengan importe). Los contratos basados
# cuentan dentro de su acuerdo marco.
TIPOS = (TIPO_SUBVENCION, TIPO_ACUERDO_MARCO, TIPO_LICITACION, TIPO_CONTRATO_MENOR, TIPO_CONTRATO_PRIVADO)

CAMPOS = ["name", "cliente", "tipo", "estado", "importe", "fecha_alta"]


def importes_por_anio(nombres):
	"""{proyecto: {año: importe}} de los proyectos indicados, desde su tabla Importe por año."""
	por_proyecto = {}
	if not nombres:
		return por_proyecto
	for f in frappe.get_all(
		"Importe Anual",
		filters={"parenttype": "Proyecto", "parent": ["in", nombres]},
		fields=["parent", "anio", "importe"],
	):
		anios = por_proyecto.setdefault(f.parent, {})
		anios[cint(f.anio)] = anios.get(cint(f.anio), 0) + flt(f.importe)
	return por_proyecto


def repartir_por_anio(proyectos):
	"""Añade a cada proyecto `por_anio` ({año: importe}). Sin importe por año (no tiene fechas de
	inicio y fin, algo habitual en oportunidades y propuestas), todo su importe va al año de alta."""
	tabla = importes_por_anio([p.name for p in proyectos])
	for p in proyectos:
		p.por_anio = tabla.get(p.name) or (
			{getdate(p.fecha_alta).year: flt(p.importe)} if p.fecha_alta else {}
		)


def proyectos_principales():
	"""Proyectos principales (no contratos basados) con su `por_anio`. El importe de los contratos
	basados ya está dentro del de su acuerdo marco: sumar los dos lo contaría dos veces."""
	principales = frappe.get_list(
		"Proyecto", filters=[["acuerdo_marco", "is", "not set"]], fields=CAMPOS, limit_page_length=0
	)
	repartir_por_anio(principales)
	return principales


def ingresos_previstos(anio, principales=None):
	"""Importe previsto de ingresos de un año según el pipeline: lo que tienen ese año los proyectos
	aceptados (ESTADOS_GANADOS). Es el «importe de este año» del panel de CEO y Administración."""
	if principales is None:
		principales = proyectos_principales()
	return flt(sum(p.por_anio.get(cint(anio), 0) for p in principales if p.estado in ESTADOS_GANADOS), 2)


def objetivo_del_anio(anio):
	valor = frappe.db.get_value("Objetivo Anual", {"anio": anio}, "importe")
	return flt(valor) if valor is not None else None


def reparto(proyectos, anio, clave, vacio):
	"""Importe en el año y nº de proyectos agrupados por `clave(p)`, de mayor a menor importe."""
	grupos = {}
	for p in proyectos:
		importe = p.por_anio.get(anio, 0)
		if not importe:
			continue
		g = grupos.setdefault(clave(p) or vacio, {"num": 0, "importe": 0})
		g["num"] += 1
		g["importe"] += importe
	filas = [{"clave": k, **g} for k, g in grupos.items()]
	filas.sort(key=lambda f: f["importe"], reverse=True)
	return filas


@frappe.whitelist()
def obtener_panel(anio=None):
	"""Datos del dashboard del CEO. Lo ven todos los perfiles (cada uno lo elige desde su dashboard); el
	budget goal solo lo cambia dirección. Todo es del año `anio` (por defecto, el actual):

	- Cartera del año: budget goal del año; importe total de ese año de lo aceptado (también cerrado),
	  las propuestas y las oportunidades; importe de ese año de lo aceptado y % sobre el budget goal.
	- Pipeline del año: importe de ese año por estado, por cliente y por tipo. Los repartos por cliente y
	  tipo son de lo aceptado, como el importe del año.

	Los importes suman los proyectos principales, como las filas de la página Proyectos: el importe de
	los contratos basados ya está dentro del de su acuerdo marco, y sumar los dos lo contaría dos veces."""
	exigir_rol(*ROLES_APP)

	actual = getdate(nowdate()).year
	anio = cint(anio) or actual

	principales = proyectos_principales()

	ganados = [p for p in principales if p.estado in ESTADOS_GANADOS]
	en_cartera = [p for p in principales if p.estado in ESTADOS_CARTERA and p.por_anio.get(anio)]

	# --- Cartera del año ---
	objetivo = objetivo_del_anio(anio)

	# --- Pipeline del año ---
	columnas = {c: {"estado": c, "num": 0, "importe": 0} for c in PIPELINE}
	for p in principales:
		columna = COLUMNA_DE_ESTADO.get(p.estado, p.estado)
		importe = p.por_anio.get(anio, 0)
		if columna in columnas and importe:
			columnas[columna]["num"] += 1
			columnas[columna]["importe"] += importe

	por_tipo = {f["clave"]: f for f in reparto(ganados, anio, lambda p: p.tipo, "Sin tipo")}

	anios = {actual}
	for p in principales:
		anios.update(p.por_anio)

	return {
		"anio": anio,
		"anios": sorted(anios, reverse=True),
		"cartera": {
			"anio": anio,
			"objetivo": objetivo,
			"importe_total": flt(sum(p.por_anio.get(anio, 0) for p in en_cartera), 2),
			"num_total": len(en_cartera),
			"importe_anio": ingresos_previstos(anio, principales),
			"num_anio": sum(1 for p in ganados if p.por_anio.get(anio)),
			"puede_editar_objetivo": tiene_rol(*ROLES_DIRECCION),
		},
		"pipeline": {
			"anio": anio,
			"por_estado": list(columnas.values()),
			"por_cliente": reparto(ganados, anio, lambda p: p.cliente, "Sin cliente"),
			"por_tipo": [
				por_tipo.pop(t, {"clave": t, "num": 0, "importe": 0}) for t in TIPOS
			]
			+ list(por_tipo.values()),
		},
	}


@frappe.whitelist(methods=["POST"])
def guardar_objetivo(anio, importe):
	"""Fija el budget goal de un año. Solo dirección."""
	exigir_rol(*ROLES_DIRECCION)
	anio, importe = cint(anio), flt(importe)
	if anio < 2000 or anio > 2100:
		frappe.throw("Año no válido.")
	if frappe.db.exists("Objetivo Anual", {"anio": anio}):
		doc = frappe.get_doc("Objetivo Anual", {"anio": anio})
		doc.importe = importe
		doc.save(ignore_permissions=True)
	else:
		frappe.get_doc({"doctype": "Objetivo Anual", "anio": anio, "importe": importe}).insert(
			ignore_permissions=True
		)
	return importe
