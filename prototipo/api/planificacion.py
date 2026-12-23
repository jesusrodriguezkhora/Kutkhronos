import calendar
from datetime import date, timedelta

import frappe
from frappe.utils import cint, flt, get_fullname, getdate, today

from prototipo.imputacion.reglas import esta_cerrada
from prototipo.planificacion.festivos import (
	festivos_detalle,
	festivos_entre,
	nombre_lista,
)
from prototipo.planificacion.semanas import (
	DIAS_SEMANA,
	dias_de_semana,
	es_pasada,
	horas_maximas,
	indices_laborables,
	lunes_de,
	plantilla,
)
from prototipo.prototipo.doctype.planificacion_semana.planificacion_semana import (
	CONCEPTO_PROYECTO,
	CONCEPTO_VACACIONES,
	CONCEPTOS,
	CONCEPTOS_SEMANALES,
)
from prototipo.prototipo.doctype.proyecto.proyecto import proyectos_de_coordinador
from prototipo.reglas_proyecto import ESTADOS_PLANIFICABLES, TIPO_ACUERDO_MARCO
from prototipo.roles import (
	ROL_ADMINISTRACION,
	ROL_CEO,
	ROLES_GESTION,
	exigir_rol,
	tiene_rol,
)

MESES = (
	"enero", "febrero", "marzo", "abril", "mayo", "junio",
	"julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
)

NOMBRES_DIA = ("lunes", "martes", "miércoles", "jueves", "viernes")

# Al comparar lo cargado con lo planificado, CEO y Administración empiezan viendo toda la empresa; el
# resto de gestión, solo los proyectos de los que son responsables (con la opción de ver todos)
ROLES_VISTA_COMPLETA = (ROL_CEO, ROL_ADMINISTRACION)

# Proyectos que se pueden añadir a una semana (mismas reglas que el controlador)
FILTRO_PLANIFICABLES = {"estado": ["in", ESTADOS_PLANIFICABLES], "tipo": ["!=", TIPO_ACUERDO_MARCO]}


# --- Utilidades ---------------------------------------------------------------

def comprobar_lunes(lunes):
	try:
		lunes = getdate(lunes)
	except Exception:  # noqa: BLE001
		lunes = None
	if not lunes or lunes.weekday() != 0:
		frappe.throw("La semana debe indicarse con la fecha de su lunes.")
	return lunes


def etiqueta(lunes):
	"""'Semana del 19 al 23 de octubre' o 'Semana del 29 de septiembre al 3 de octubre'."""
	viernes = lunes + timedelta(days=DIAS_SEMANA - 1)
	if lunes.month == viernes.month:
		return f"Semana del {lunes.day} al {viernes.day} de {MESES[viernes.month - 1]}"
	return f"Semana del {lunes.day} de {MESES[lunes.month - 1]} al {viernes.day} de {MESES[viernes.month - 1]}"


def info_semana(lunes):
	dias = dias_de_semana(lunes)
	festivos = festivos_detalle(dias[0], dias[-1])
	nombres_festivos = {f["fecha"]: f["descripcion"] for f in festivos}
	return {
		"lunes": lunes,
		"viernes": dias[-1],
		"etiqueta": etiqueta(lunes),
		"festivos": festivos,
		# Los cinco días, para el detalle diario de vacaciones y formación
		"dias": [
			{"fecha": d, "nombre": NOMBRES_DIA[i], "festivo": nombres_festivos.get(d)}
			for i, d in enumerate(dias)
		],
		"dias_laborables": DIAS_SEMANA - len(festivos),
		"editable": not es_pasada(lunes),
		# Años de la semana sin calendario de festivos importado (el máximo no tendría en cuenta festivos)
		"sin_calendario": sorted(
			a for a in {dias[0].year, dias[-1].year} if not frappe.db.exists("Holiday List", nombre_lista(a))
		),
	}


def planificacion_de(lunes):
	nombre = frappe.db.get_value("Planificacion Semana", {"semana": lunes})
	return frappe.get_doc("Planificacion Semana", nombre) if nombre else None


def datos_proyectos(nombres):
	"""Datos para mostrar las filas de proyecto, en el orden recibido."""
	if not nombres:
		return []
	datos = {
		p.name: p
		for p in frappe.get_all(
			"Proyecto",
			filters={"name": ["in", nombres]},
			fields=["name", "nombre", "descripcion", "cliente", "estado", "tipo"],
		)
	}
	return [datos[n] for n in nombres if n in datos]


def celdas_de(doc, filtro=None):
	return [
		{
			"concepto": a.concepto,
			"proyecto": a.proyecto,
			"empleado": a.empleado,
			"fecha": a.fecha,
			"horas": flt(a.horas),
			"comentario": a.comentario or None,
		}
		for a in (doc.asignaciones if doc else [])
		if not filtro or filtro(a)
	]


# --- Endpoints ----------------------------------------------------------------

@frappe.whitelist()
def semanas_del_mes(anio, mes):
	"""Semanas de un mes: las que tienen su lunes en ese mes. Solo para los roles de gestión."""
	exigir_rol(*ROLES_GESTION)
	anio, mes = int(anio), int(mes)
	if not 1 <= mes <= 12:
		frappe.throw("Mes no válido.")

	primero = date(anio, mes, 1)
	lunes = primero + timedelta(days=(7 - primero.weekday()) % 7)
	semanas = []
	while lunes.month == mes:
		semanas.append(
			{**info_semana(lunes), "planificada": bool(frappe.db.exists("Planificacion Semana", {"semana": lunes}))}
		)
		lunes += timedelta(days=7)

	return {"semanas": semanas, "semana_actual": lunes_de(today())}


@frappe.whitelist()
def obtener_semana(lunes):
	"""Todo lo necesario para pintar la tabla de una semana. Solo para los roles de gestión: los
	empleados ven únicamente sus propias horas (en la carga de horas y en su dashboard)."""
	exigir_rol(*ROLES_GESTION)
	puede_editar = tiene_rol(*ROLES_GESTION)
	lunes = comprobar_lunes(lunes)
	info = info_semana(lunes)
	doc = planificacion_de(lunes)
	laborables = [i for i, d in enumerate(info["dias"]) if not d["festivo"]]

	equipo = plantilla()
	empleados = [
		{
			**e,
			"maximo": horas_maximas(e["horas_dia"], laborables),
			"en_plantilla": True,
		}
		for e in equipo
	]
	# Quien tenga horas guardadas en la semana pero ya no esté en la plantilla (sobre todo, semanas pasadas)
	en_plantilla = {e["usuario"] for e in equipo}
	con_horas = {a.empleado for a in (doc.asignaciones if doc else [])}
	for usuario in sorted(con_horas - en_plantilla):
		empleados.append(
			{
				"usuario": usuario,
				"nombre": get_fullname(usuario),
				"horas_semanales": None,
				"horas_dia": None,
				"maximo": None,
				"en_plantilla": False,
			}
		)

	return {
		"semana": info,
		"empleados": empleados,
		# Solo los proyectos con horas: el resto se añade con el buscador
		"filas": filas_de_semana(doc),
		"celdas": celdas_de(doc),
		"conceptos": CONCEPTOS,
		"puede_editar": puede_editar,
		"puede_editar_vacaciones": tiene_rol(ROL_ADMINISTRACION),
		"hay_semana_anterior": puede_editar and bool(planificacion_de(lunes - timedelta(days=7))),
		"yo": frappe.session.user,
		"modificado": doc.modified if doc else None,
		"modificado_por": get_fullname(doc.modified_by) if doc else None,
	}


@frappe.whitelist(methods=["POST"])
def guardar_semana(lunes, filas, celdas, modificado=None):
	"""Crea o actualiza la planificación de una semana. Solo para los roles de gestión.
	filas = [código de proyecto, ...]; [{concepto, proyecto, empleado, fecha, horas, comentario}, ...]
	modificado = fecha de modificación que tenía la semana al abrirla, para no pisar a otra persona."""
	exigir_rol(*ROLES_GESTION)
	lunes = comprobar_lunes(lunes)
	filas = frappe.parse_json(filas) or []
	celdas = frappe.parse_json(celdas) or []

	doc = planificacion_de(lunes)
	if doc and str(doc.modified) != str(modificado or ""):
		frappe.throw(
			f"{get_fullname(doc.modified_by)} ha guardado esta semana mientras la editabas. "
			"Recarga la semana para ver sus cambios antes de guardar los tuyos."
		)
	if not doc:
		doc = frappe.new_doc("Planificacion Semana")
		doc.semana = lunes

	doc.set("proyectos", [{"proyecto": p} for p in filas])
	doc.set(
		"asignaciones",
		[
			{
				"concepto": c.get("concepto"),
				"proyecto": c.get("proyecto"),
				"empleado": c.get("empleado"),
				"fecha": c.get("fecha"),
				"horas": flt(c.get("horas")),
				"comentario": c.get("comentario"),
			}
			for c in celdas
		],
	)
	doc.save(ignore_permissions=True)
	return obtener_semana(lunes)


@frappe.whitelist()
def copiar_semana_anterior(lunes):
	"""Horas de proyecto de la semana anterior, para cargarlas en el editor (no guarda nada).
	Se quedan fuera los proyectos que ya no se pueden planificar y las personas que ya no están en la
	plantilla. Vacaciones y formación no se copian."""
	exigir_rol(*ROLES_GESTION)
	lunes = comprobar_lunes(lunes)
	if es_pasada(lunes):
		frappe.throw("Las semanas pasadas no se pueden modificar.")

	anterior = planificacion_de(lunes - timedelta(days=7))
	if not anterior:
		frappe.throw("La semana anterior no tiene planificación.")

	nombres = [p.proyecto for p in anterior.proyectos]
	planificables = set(
		frappe.get_all("Proyecto", filters={"name": ["in", nombres or [""]], **FILTRO_PLANIFICABLES}, pluck="name")
	)
	en_plantilla = {e["usuario"] for e in plantilla()}

	return {
		"filas": datos_proyectos([p for p in nombres if p in planificables]),
		"celdas": [
			{**c, "comentario": None}
			for c in celdas_de(
				anterior,
				lambda a: a.concepto == CONCEPTO_PROYECTO and a.proyecto in planificables and a.empleado in en_plantilla,
			)
		],
		"proyectos_omitidos": [p for p in nombres if p not in planificables],
	}


def consultar_proyectos(texto=None, estados=ESTADOS_PLANIFICABLES):
	"""Proyectos en alguno de los `estados` (por defecto, los planificables: aceptados), sin acuerdos
	marco, que coinciden con el texto en código (también uno anterior), nombre, descripción o cliente. Máximo 20. La usan los
	buscadores de planificación e imputación."""
	o_filtros = None
	texto = (texto or "").strip()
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
		filters={**FILTRO_PLANIFICABLES, "estado": ["in", estados]},
		or_filters=o_filtros,
		fields=["name", "nombre", "descripcion", "cliente", "estado"],
		order_by="name asc",
		limit_page_length=20,
	)


@frappe.whitelist()
def buscar_proyectos(texto=None):
	"""Buscador de proyectos para los roles de gestión."""
	exigir_rol(*ROLES_GESTION)
	return consultar_proyectos(texto)


def vista_comparativa():
	"""Qué proyectos ve de entrada quien compara lo cargado con lo planificado:
	- vista_completa: CEO y Administración empiezan viendo todo
	- mis_proyectos: los proyectos de los que es (uno de los) coordinador(es) (lo que ve de entrada el resto)"""
	return {
		"vista_completa": tiene_rol(*ROLES_VISTA_COMPLETA),
		"mis_proyectos": proyectos_de_coordinador(frappe.session.user),
	}


def cargado_de_semana(lunes, planificadas):
	"""Lo cargado en una semana cuya carga ya se ha cerrado (None si aún no):
	- celdas: [{fila, empleado, horas}] (fila: código del proyecto o Comercial, Interno, Formación)
	- filas: los proyectos con horas cargadas que no estaban planificados (`planificadas`: los que sí)"""
	if not esta_cerrada(lunes):
		return None
	datos = cargado_y_planificado([lunes])
	celdas = [
		{"fila": fila, "empleado": empleado, "horas": d["cargado"]}
		for (_, fila, empleado), d in sorted(datos.items())
		if d["cargado"]
	]
	sin_planificar = {c["fila"] for c in celdas} - set(planificadas) - set(CONCEPTOS_SEMANALES)
	return {"celdas": celdas, "filas": datos_proyectos(sorted(sin_planificar))}


def filas_de_semana(doc):
	"""Filas de proyecto de una semana: los proyectos con horas, ordenados por código. Los que no
	tienen horas no se muestran (se añaden con el buscador), para que la lista no sea interminable."""
	con_horas = {a.proyecto for a in (doc.asignaciones if doc else []) if a.concepto == CONCEPTO_PROYECTO}
	return datos_proyectos(sorted(con_horas))


# --- Resumen mensual y anual --------------------------------------------------

def lunes_entre(inicio, fin):
	"""Lunes de las semanas que empiezan entre dos fechas (ambas incluidas). Como en semanas_del_mes,
	una semana es del mes de su lunes."""
	lunes = inicio + timedelta(days=(7 - inicio.weekday()) % 7)
	resultado = []
	while lunes <= fin:
		resultado.append(lunes)
		lunes += timedelta(days=7)
	return resultado


def etiqueta_corta(lunes):
	"""'7-11 dic' o '29 sep-3 oct'."""
	viernes = lunes + timedelta(days=DIAS_SEMANA - 1)
	if lunes.month == viernes.month:
		return f"{lunes.day}-{viernes.day} {MESES[lunes.month - 1][:3]}"
	return f"{lunes.day} {MESES[lunes.month - 1][:3]}-{viernes.day} {MESES[viernes.month - 1][:3]}"


@frappe.whitelist()
def resumen_horas(anio, mes=None):
	"""Horas planificadas frente a las disponibles de cada persona en un mes (una columna por semana:
	las que tienen su lunes en el mes) o en un año (una columna por mes). Solo para los roles de gestión.

	- columnas: [{clave, etiqueta, lunes}] (mes) o [{clave, etiqueta, mes}] (año)
	- personas: [{usuario, nombre, horas_semanales, horas_dia, en_plantilla}]
	- celdas: {usuario: {clave: {planificado, capacidad}}}
	- totales: {usuario: {planificado, capacidad, conceptos: {concepto: horas}}}
	- conceptos: los conceptos del desglose, en orden (Proyecto, Comercial, Interno, Formación, Vacaciones)
	- por_proyecto: {usuario: {clave: {proyecto: horas}}}, para filtrar por proyectos en la página
	- proyectos: los proyectos con horas planificadas en el periodo
	- vista_completa y mis_proyectos: ver vista_comparativa

	La capacidad de una semana es la suma de la jornada de sus días laborables (sin festivos), con la
	jornada que cada persona tiene hoy en sus datos laborales."""
	exigir_rol(*ROLES_GESTION)
	anio = cint(anio)
	mes = cint(mes) or None
	if not 2000 <= anio <= 2100 or (mes is not None and not 1 <= mes <= 12):
		frappe.throw("Periodo no válido.")

	if mes:
		inicio, fin = date(anio, mes, 1), date(anio, mes, calendar.monthrange(anio, mes)[1])
	else:
		inicio, fin = date(anio, 1, 1), date(anio, 12, 31)
	semanas = lunes_entre(inicio, fin)
	if mes:
		columnas = [{"clave": str(l), "etiqueta": etiqueta_corta(l), "lunes": l} for l in semanas]
		columna_de = {l: str(l) for l in semanas}
	else:
		columnas = [{"clave": str(m), "etiqueta": MESES[m - 1], "mes": m} for m in range(1, 13)]
		columna_de = {l: str(l.month) for l in semanas}

	celdas = {}
	totales = {}
	por_proyecto = {}

	def sumar(usuario, clave, campo, horas):
		celda = celdas.setdefault(usuario, {}).setdefault(clave, {"planificado": 0, "capacidad": 0})
		celda[campo] += horas
		total = totales.setdefault(usuario, {"planificado": 0, "capacidad": 0, "conceptos": {}})
		total[campo] += horas

	# Capacidad: la jornada de cada día laborable de cada semana
	equipo = plantilla()
	festivos = festivos_entre(semanas[0], semanas[-1] + timedelta(days=DIAS_SEMANA - 1)) if semanas else set()
	laborables = {l: indices_laborables(l, festivos) for l in semanas}
	for e in equipo:
		for l in semanas:
			sumar(e["usuario"], columna_de[l], "capacidad", horas_maximas(e["horas_dia"], laborables[l]))

	# Planificado: todo lo de la tabla de planificación (proyectos, comercial, interno, formación y vacaciones)
	planificado = (
		frappe.db.sql(
			"""select p.semana, a.empleado, a.concepto, a.proyecto, sum(a.horas)
			from `tabAsignacion Planificacion` a
			join `tabPlanificacion Semana` p on p.name = a.parent
			where a.parenttype = 'Planificacion Semana' and p.semana between %s and %s
			group by p.semana, a.empleado, a.concepto, a.proyecto""",
			(semanas[0], semanas[-1]),
		)
		if semanas
		else []
	)
	for semana, empleado, concepto, proyecto, horas in planificado:
		horas = flt(horas)
		clave = columna_de.get(getdate(semana))
		if not clave or not horas:
			continue
		sumar(empleado, clave, "planificado", horas)
		conceptos = totales[empleado]["conceptos"]
		conceptos[concepto] = conceptos.get(concepto, 0) + horas
		if concepto == CONCEPTO_PROYECTO and proyecto:
			celda = por_proyecto.setdefault(empleado, {}).setdefault(clave, {})
			celda[proyecto] = celda.get(proyecto, 0) + horas

	personas = [
		{
			"usuario": e["usuario"],
			"nombre": e["nombre"],
			"horas_semanales": e["horas_semanales"],
			"horas_dia": e["horas_dia"],
			"en_plantilla": True,
		}
		for e in equipo
	]
	# Quien tenga horas planificadas en el periodo pero ya no esté en la plantilla
	en_plantilla = {e["usuario"] for e in equipo}
	for usuario in sorted(set(totales) - en_plantilla, key=lambda u: get_fullname(u).lower()):
		personas.append(
			{"usuario": usuario, "nombre": get_fullname(usuario), "horas_semanales": None, "horas_dia": None, "en_plantilla": False}
		)

	return {
		"anio": anio,
		"mes": mes,
		"columnas": columnas,
		"personas": personas,
		"celdas": celdas,
		"totales": totales,
		"conceptos": [CONCEPTO_PROYECTO, *CONCEPTOS],
		"por_proyecto": por_proyecto,
		"proyectos": datos_proyectos(
			sorted({p for por_clave in por_proyecto.values() for celda in por_clave.values() for p in celda})
		),
		"yo": frappe.session.user,
		**vista_comparativa(),
	}


# --- Cargado frente a planificado ----------------------------------------------

def fila_de(concepto, proyecto):
	"""Clave de fila: el código del proyecto o el nombre del concepto (Comercial, Interno, Formación)."""
	return proyecto if concepto == CONCEPTO_PROYECTO else concepto


def cargado_y_planificado(semanas):
	"""{(lunes, fila, empleado): {"planificado": horas, "cargado": horas}} de las semanas indicadas.
	Sin vacaciones: no se cargan (se leen de la planificación), así que no se comparan."""
	resultado = {}
	if not semanas:
		return resultado
	valores = {"semanas": tuple(semanas), "vacaciones": CONCEPTO_VACACIONES}

	def sumar(lunes, concepto, proyecto, empleado, campo, horas):
		clave = (getdate(lunes), fila_de(concepto, proyecto), empleado)
		datos = resultado.setdefault(clave, {"planificado": 0, "cargado": 0})
		datos[campo] += flt(horas)

	for lunes, concepto, proyecto, empleado, horas in frappe.db.sql(
		"""select p.semana, a.concepto, a.proyecto, a.empleado, sum(a.horas)
		from `tabAsignacion Planificacion` a
		join `tabPlanificacion Semana` p on p.name = a.parent
		where a.parenttype = 'Planificacion Semana' and a.concepto != %(vacaciones)s
			and p.semana in %(semanas)s
		group by p.semana, a.concepto, a.proyecto, a.empleado""",
		valores,
	):
		sumar(lunes, concepto, proyecto, empleado, "planificado", horas)

	for lunes, concepto, proyecto, empleado, horas in frappe.db.sql(
		"""select i.semana, l.concepto, l.proyecto, i.empleado, sum(l.horas)
		from `tabLinea Imputacion` l
		join `tabImputacion Semana` i on i.name = l.parent
		where l.parenttype = 'Imputacion Semana' and i.semana in %(semanas)s
		group by i.semana, l.concepto, l.proyecto, i.empleado""",
		valores,
	):
		sumar(lunes, concepto, proyecto, empleado, "cargado", horas)

	return resultado


@frappe.whitelist()
def comparativa_horas(anio, mes=None):
	"""Horas cargadas frente a planificadas de un mes (una columna por semana: las que tienen su lunes
	en el mes) o de un año (una columna por mes). Solo cuentan las semanas con la carga ya cerrada (el
	martes de la semana siguiente): las demás quedan fuera hasta que se cierren. Sin vacaciones.
	Para los roles de gestión.

	- columnas: [{clave, etiqueta, lunes, cerrada}] (mes) o [{clave, etiqueta, mes, semanas, cerradas}] (año)
	- datos: [{clave, fila, empleado, planificado, cargado}]: lo que suman las tablas por persona y por
	  proyecto (fila: código del proyecto o Comercial, Interno, Formación)
	- filas: los proyectos que salen en datos; conceptos: los conceptos que salen, en orden
	- personas: [{usuario, nombre, en_plantilla}]
	- vista_completa y mis_proyectos: ver vista_comparativa"""
	exigir_rol(*ROLES_GESTION)
	anio = cint(anio)
	mes = cint(mes) or None
	if not 2000 <= anio <= 2100 or (mes is not None and not 1 <= mes <= 12):
		frappe.throw("Periodo no válido.")

	if mes:
		inicio, fin = date(anio, mes, 1), date(anio, mes, calendar.monthrange(anio, mes)[1])
	else:
		inicio, fin = date(anio, 1, 1), date(anio, 12, 31)
	semanas = lunes_entre(inicio, fin)
	cerradas = [l for l in semanas if esta_cerrada(l)]

	if mes:
		columnas = [
			{"clave": str(l), "etiqueta": etiqueta_corta(l), "lunes": l, "cerrada": l in cerradas} for l in semanas
		]
		columna_de = {l: str(l) for l in semanas}
	else:
		columnas = [
			{
				"clave": str(m),
				"etiqueta": MESES[m - 1],
				"mes": m,
				"semanas": sum(1 for l in semanas if l.month == m),
				"cerradas": sum(1 for l in cerradas if l.month == m),
			}
			for m in range(1, 13)
		]
		columna_de = {l: str(l.month) for l in semanas}

	datos = [
		{"clave": columna_de[lunes], "fila": fila, "empleado": empleado, **horas}
		for (lunes, fila, empleado), horas in cargado_y_planificado(cerradas).items()
	]

	con_datos = {d["fila"] for d in datos}
	equipo = plantilla()
	en_plantilla = {e["usuario"] for e in equipo}
	personas = [{"usuario": e["usuario"], "nombre": e["nombre"], "en_plantilla": True} for e in equipo]
	for usuario in sorted({d["empleado"] for d in datos} - en_plantilla, key=lambda u: get_fullname(u).lower()):
		personas.append({"usuario": usuario, "nombre": get_fullname(usuario), "en_plantilla": False})

	return {
		"anio": anio,
		"mes": mes,
		"columnas": columnas,
		"datos": datos,
		"filas": datos_proyectos(sorted(con_datos - set(CONCEPTOS_SEMANALES))),
		"conceptos": [c for c in CONCEPTOS_SEMANALES if c in con_datos],
		"personas": personas,
		"yo": frappe.session.user,
		**vista_comparativa(),
	}