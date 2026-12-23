"""Facturación › Plan de facturación (antes «Histórico»): lo que se prevé facturar cada mes en cada
proyecto, frente a su importe del año. Los nombres internos (este módulo, Facturacion Anual) se conservan."""
import frappe
from frappe.utils import cint, flt, get_fullname, getdate, nowdate

from prototipo.api.panel import ingresos_previstos
from prototipo.api.proyectos import (
	coordinadores_por_proyecto,
	importes_del_anio,
	nombres_de_usuarios,
)
from prototipo.prototipo.doctype.factura.factura import (
	ESTADOS_FACTURACION_REAL,
	facturacion_real,
)
from prototipo.prototipo.doctype.facturacion_anual.facturacion_anual import (
	MESES,
	anio_editable,
	marca_emitidas,
)
from prototipo.prototipo.doctype.proyecto.proyecto import proyectos_de_coordinador
from prototipo.reglas_proyecto import (
	ESTADOS_FACTURABLES,
	TIPO_NO_FACTURABLE,
	TIPO_SUBVENCION,
)
from prototipo.roles import (
	ROLES_CEO_ADMINISTRACION,
	ROLES_GESTION,
	exigir_rol,
	tiene_rol,
)

# Ven el plan y lo editan coordinación, CEO y Administración (los roles de gestión)
ROLES_EDITAN_HISTORICO = ROLES_GESTION
# Ven todos los proyectos. Coordinación ve los suyos y los que añada a su vista.
ROLES_VEN_TODO_EL_PLAN = ROLES_CEO_ADMINISTRACION

DOCTYPE_VISTA = "Proyecto Vista Plan"

CAMPOS_PROYECTO = ["name", "nombre", "descripcion", "cliente", "tipo", "estado", "acuerdo_marco", "iva_porcentaje"]

# Origen de cada fila en la vista de coordinación
ORIGEN_PROPIO = "propio"
ORIGEN_ANADIDO = "anadido"


def ve_todo_el_plan():
	return tiene_rol(*ROLES_VEN_TODO_EL_PLAN)


def anadidos_por(usuario):
	"""Proyectos que el usuario ha añadido a su vista del plan."""
	return frappe.get_all(DOCTYPE_VISTA, filters={"usuario": usuario}, pluck="proyecto")


def propios_de(usuario):
	"""Proyectos de los que el usuario es coordinador, más los contratos basados de sus acuerdos marco
	(los acuerdos no se facturan: se facturan sus basados)."""
	propios = set(proyectos_de_coordinador(usuario))
	acuerdos = frappe.get_all(
		"Proyecto", filters={"name": ["in", list(propios) or [""]], "tipo": TIPO_NO_FACTURABLE}, pluck="name"
	)
	if acuerdos:
		propios |= set(frappe.get_all("Proyecto", filters={"acuerdo_marco": ["in", acuerdos]}, pluck="name"))
	return propios


def nombre_documento(proyecto, anio):
	"""Nombre del documento Facturacion Anual de un proyecto y año (su DocType lo nombra así)."""
	return f"{proyecto}-{cint(anio)}"


def facturado_del_anio(anio):
	"""{proyecto: {"documento", "modificado", "modificado_por", "meses": {mes: {importe, emitida}}}}
	de los históricos de un año."""
	documentos = frappe.get_all(
		"Facturacion Anual",
		filters={"anio": cint(anio)},
		fields=["name", "proyecto", "modified", "modified_by"],
	)
	resultado = {
		d.proyecto: {
			"documento": d.name,
			"modificado": str(d.modified),
			"modificado_por": get_fullname(d.modified_by),
			"meses": {},
		}
		for d in documentos
	}
	proyecto_de = {d.name: d.proyecto for d in documentos}
	for m in frappe.get_all(
		"Facturacion Mes",
		filters={"parenttype": "Facturacion Anual", "parent": ["in", list(proyecto_de) or [""]]},
		fields=["parent", "mes", "importe", "emitida", "automatico"],
	):
		resultado[proyecto_de[m.parent]]["meses"][cint(m.mes)] = {
			"importe": flt(m.importe, 2),
			"emitida": cint(m.emitida),
			"automatico": cint(m.automatico),
		}
	return resultado


@frappe.whitelist()
def anios_historico():
	"""Años con importes asignados, con algo planificado o con facturas reales de algún proyecto, más el
	actual. De más reciente a más antiguo."""
	exigir_rol(*ROLES_GESTION)
	anios = set(frappe.get_all("Importe Anual", filters={"parenttype": "Proyecto"}, pluck="anio", distinct=True))
	anios |= set(frappe.get_all("Facturacion Anual", pluck="anio", distinct=True))
	anios |= {
		a
		for (a,) in frappe.db.sql(
			"select distinct year(fecha_emision) from `tabFactura` where ifnull(proyecto, '') != '' and fecha_emision is not null"
		)
	}
	anios.add(getdate(nowdate()).year)
	return sorted({cint(a) for a in anios if a}, reverse=True)


@frappe.whitelist()
def obtener_historico(anio):
	"""Filas del plan de facturación de un año, ordenadas por cliente y código:
	- proyectos aceptados o cerrados (no acuerdos marco) con importe asignado ese año
	- y cualquier proyecto con algo planificado o con facturas reales ese año, aunque no tenga importe o ya no
	  esté aceptado
	CEO y Administración ven todos. Coordinación ve solo los suyos (de los que es coordinador/a) y los que
	haya añadido a su vista (con o sin importe ese año); cada fila lleva `origen` (propio o añadido).
	Cada fila lleva `reales`: {mes: {importe, facturas}}, la facturación real de ese año (facturas vigentes por
	fecha de emisión, sin IVA: factura.facturacion_real). Solo importes agregados: quien no gestiona facturas
	(coordinación) no ve las facturas, pero sí cuánto se ha facturado.
	Y `previsto`: el importe previsto de ingresos de ese año en el pipeline, con el que la SPA compara la
	suma de lo planificado; `hoy`, para saber qué meses han terminado; `marca_emitidas`: si quien lo ve puede
	marcar y desmarcar «Factura emitida» (CEO y Administración)."""
	exigir_rol(*ROLES_GESTION)
	anio = cint(anio)
	ve_todo = ve_todo_el_plan()

	asignado = importes_del_anio(anio)
	historicos = facturado_del_anio(anio)
	con_facturacion = [p for p, h in historicos.items() if h["meses"]]

	con_importe = frappe.get_all(
		"Proyecto",
		filters={
			"name": ["in", [p for p, importe in asignado.items() if importe] or [""]],
			"estado": ["in", ESTADOS_FACTURABLES],
			"tipo": ["!=", TIPO_NO_FACTURABLE],
		},
		pluck="name",
	)
	nombres = set(con_importe) | set(con_facturacion)
	# Proyectos (no acuerdos marco) con facturas reales ese año, aunque no tengan nada planificado
	nombres |= set(
		frappe.db.sql_list(
			"""select distinct f.proyecto from `tabFactura` f join `tabProyecto` p on p.name = f.proyecto
			where year(f.fecha_emision) = %(anio)s and f.estado in %(estados)s and p.tipo != %(tipo)s""",
			{"anio": anio, "estados": ESTADOS_FACTURACION_REAL, "tipo": TIPO_NO_FACTURABLE},
		)
	)
	origen = {}
	if not ve_todo:
		propios = propios_de(frappe.session.user)
		anadidos = set(anadidos_por(frappe.session.user)) - propios
		nombres = (nombres & propios) | anadidos
		origen = {**{p: ORIGEN_ANADIDO for p in anadidos}, **{p: ORIGEN_PROPIO for p in propios}}
	proyectos = frappe.get_all(
		"Proyecto",
		filters={"name": ["in", list(nombres) or [""]], "tipo": ["!=", TIPO_NO_FACTURABLE]},
		fields=CAMPOS_PROYECTO,
	)
	coordinadores = coordinadores_por_proyecto([p.name for p in proyectos])
	reales = facturacion_real([p.name for p in proyectos], anio)
	nombres_usuarios = nombres_de_usuarios([u for lista in coordinadores.values() for u in lista])

	filas = []
	for p in proyectos:
		historico = historicos.get(p.name, {})
		filas.append(
			{
				"proyecto": p.name,
				"nombre": p.nombre,
				"origen": origen.get(p.name),
				"coordinadores": [nombres_usuarios.get(u) or u for u in coordinadores.get(p.name, [])],
				"descripcion": p.descripcion,
				"cliente": p.cliente,
				"tipo": p.tipo,
				"estado": p.estado,
				"acuerdo_marco": p.acuerdo_marco,
				"iva_porcentaje": flt(p.iva_porcentaje),
				"asignado": flt(asignado.get(p.name), 2),
				"meses": historico.get("meses", {}),
				"reales": {mes: valores for (_, mes), valores in reales.get(p.name, {}).items()},
				"modificado": historico.get("modificado"),
				"modificado_por": historico.get("modificado_por"),
			}
		)
	filas.sort(key=lambda f: ((f["cliente"] or "").lower(), f["proyecto"]))

	edita = tiene_rol(*ROLES_EDITAN_HISTORICO)
	return {
		"anio": anio,
		"filas": filas,
		"editable": edita and anio_editable(anio),
		"previsto": ingresos_previstos(anio),
		"ve_todo": ve_todo,
		"marca_emitidas": marca_emitidas(),
		"hoy": nowdate(),
	}


@frappe.whitelist(methods=["POST"])
def guardar_historico(anio, filas):
	"""Guarda las filas modificadas del histórico de un año, todas o ninguna. Cada fila:
	{proyecto, modificado, meses: [{mes, importe, emitida, automatico}], iva_porcentaje (si se ha cambiado)}.
	«emitida» solo la cambian CEO y Administración (lo comprueba Facturacion Anual); la facturación real no
	se guarda aquí: sale de las facturas. "modificado" detecta si otra persona ha guardado esa fila mientras tanto. Devuelve el año guardado."""
	exigir_rol(*ROLES_EDITAN_HISTORICO)
	anio = cint(anio)
	if not anio_editable(anio):
		frappe.throw(f"El plan de facturación de {anio} está cerrado: no se puede modificar.")

	for fila in frappe.parse_json(filas) or []:
		proyecto = fila.get("proyecto")
		if not proyecto or not frappe.db.exists("Proyecto", proyecto):
			frappe.throw(f"El proyecto {proyecto} no existe.")

		# IVA del proyecto (vale para todos sus años). Las subvenciones van siempre al 0 %.
		if fila.get("iva_porcentaje") is not None:
			iva = flt(fila["iva_porcentaje"])
			if not 0 <= iva <= 100:
				frappe.throw(f"El IVA de {proyecto} tiene que estar entre 0 % y 100 %.")
			if iva and frappe.db.get_value("Proyecto", proyecto, "tipo") == TIPO_SUBVENCION:
				frappe.throw(f"{proyecto} es una subvención: las subvenciones van sin IVA (0 %).")
			frappe.db.set_value("Proyecto", proyecto, "iva_porcentaje", iva)

		if "meses" not in fila:
			continue

		nombre = nombre_documento(proyecto, anio)
		if frappe.db.exists("Facturacion Anual", nombre):
			doc = frappe.get_doc("Facturacion Anual", nombre)
			if str(doc.modified) != str(fila.get("modificado") or ""):
				frappe.throw(
					f"{get_fullname(doc.modified_by)} ha modificado el plan de facturación de {proyecto} mientras "
					"editabas. Recarga la tabla para ver sus cambios (perderás los tuyos sin guardar)."
				)
		else:
			# Sin plan todavía y sin nada que guardar: no se crea un documento vacío (un 0 puesto a mano sí
			# se guarda: es un mes en el que no se quiere facturar)
			if not any(
				flt(m.get("importe")) or cint(m.get("emitida")) or not cint(m.get("automatico")) for m in fila["meses"]
			):
				continue
			if fila.get("modificado"):
				frappe.throw(f"El plan de facturación de {proyecto} se ha borrado mientras editabas. Recarga la tabla.")
			doc = frappe.new_doc("Facturacion Anual")
			doc.proyecto = proyecto
			doc.anio = anio

		doc.set("meses", [])
		for m in fila["meses"]:
			if cint(m.get("mes")) not in MESES:
				frappe.throw(f"Mes no válido en {proyecto}: {m.get('mes')}.")
			doc.append(
				"meses",
				{
					"mes": cint(m["mes"]),
					"importe": flt(m.get("importe"), 2),
					"emitida": cint(m.get("emitida")),
					"automatico": cint(m.get("automatico")),
				},
			)
		doc.save()

	return obtener_historico(anio)


@frappe.whitelist()
def buscar_proyectos_plan(texto=None):
	"""Proyectos que se pueden añadir a la vista del plan (aceptados o cerrados, no acuerdos marco), por
	código (también uno anterior), nombre o cliente. Cada uno con `en_vista` si ya se ve."""
	exigir_rol(*ROLES_GESTION)
	texto = (texto or "").strip()
	o_filtros = None
	if texto:
		patron = f"%{texto}%"
		o_filtros = [
			["name", "like", patron],
			["codigos_anteriores", "like", patron],
			["nombre", "like", patron],
			["cliente", "like", patron],
		]
	proyectos = frappe.get_all(
		"Proyecto",
		filters={"estado": ["in", ESTADOS_FACTURABLES], "tipo": ["!=", TIPO_NO_FACTURABLE]},
		or_filters=o_filtros,
		fields=["name", "nombre", "cliente", "estado"],
		order_by="name desc",
		limit_page_length=30,
	)
	en_vista = set()
	if not ve_todo_el_plan():
		en_vista = propios_de(frappe.session.user) | set(anadidos_por(frappe.session.user))
	for p in proyectos:
		p["en_vista"] = p.name in en_vista
	return proyectos


@frappe.whitelist(methods=["POST"])
def anadir_proyecto_plan(proyecto):
	"""Añade un proyecto a la vista del plan de la persona de la sesión. No cambia nada del proyecto (ni sus
	coordinadores, ni su plan): solo hace que se vea."""
	exigir_rol(*ROLES_GESTION)
	datos = frappe.db.get_value("Proyecto", proyecto, ["estado", "tipo"], as_dict=True)
	if not datos:
		frappe.throw("El proyecto no existe.")
	if datos.tipo == TIPO_NO_FACTURABLE:
		frappe.throw(f"{proyecto} es un acuerdo marco: se facturan sus contratos basados. Añade el basado.")
	if datos.estado not in ESTADOS_FACTURABLES:
		frappe.throw(f"El proyecto {proyecto} no está aceptado ni cerrado.")
	usuario = frappe.session.user
	if not frappe.db.exists(DOCTYPE_VISTA, {"usuario": usuario, "proyecto": proyecto}):
		frappe.get_doc({"doctype": DOCTYPE_VISTA, "usuario": usuario, "proyecto": proyecto}).insert(
			ignore_permissions=True
		)
	return {"proyecto": proyecto}


@frappe.whitelist(methods=["POST"])
def quitar_proyecto_plan(proyecto):
	"""Quita de la vista del plan un proyecto añadido a mano. No borra ningún dato."""
	exigir_rol(*ROLES_GESTION)
	for nombre in frappe.get_all(
		DOCTYPE_VISTA, filters={"usuario": frappe.session.user, "proyecto": proyecto}, pluck="name"
	):
		frappe.delete_doc(DOCTYPE_VISTA, nombre, ignore_permissions=True)
	return {"proyecto": proyecto}