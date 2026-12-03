import frappe
from frappe.utils import cint, flt, get_fullname, getdate, nowdate

from prototipo.api.panel import ingresos_previstos
from prototipo.api.proyectos import importes_del_anio
from prototipo.prototipo.doctype.facturacion_anual.facturacion_anual import (
	ESTADO_FACTURABLE,
	MESES,
	TIPO_NO_FACTURABLE,
	anio_editable,
)
from prototipo.roles import (
	ROL_ADMINISTRACION,
	ROL_CEO,
	ROLES_CEO_ADMINISTRACION,
	exigir_rol,
	tiene_rol,
)

# Ven el histórico todos los roles de gestión; lo editan Administración y CEO
ROLES_EDITAN_HISTORICO = (ROL_ADMINISTRACION, ROL_CEO)

CAMPOS_PROYECTO = ["name", "descripcion", "cliente", "tipo", "estado", "acuerdo_marco", "iva_porcentaje"]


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
		fields=["parent", "mes", "importe", "emitida"],
	):
		resultado[proyecto_de[m.parent]]["meses"][cint(m.mes)] = {
			"importe": flt(m.importe, 2),
			"emitida": cint(m.emitida),
		}
	return resultado


@frappe.whitelist()
def anios_historico():
	"""Años con importes asignados o con algo facturado, más el actual. De más reciente a más antiguo."""
	exigir_rol(*ROLES_CEO_ADMINISTRACION)
	anios = set(frappe.get_all("Importe Anual", filters={"parenttype": "Proyecto"}, pluck="anio", distinct=True))
	anios |= set(frappe.get_all("Facturacion Anual", pluck="anio", distinct=True))
	anios.add(getdate(nowdate()).year)
	return sorted({cint(a) for a in anios if a}, reverse=True)


@frappe.whitelist()
def obtener_historico(anio):
	"""Filas del histórico de un año, ordenadas por cliente y código:
	- proyectos aceptados (no acuerdos marco) con importe asignado ese año
	- y cualquier proyecto con algo facturado ese año, aunque no tenga importe o ya no esté aceptado
	Y `previsto`: el importe previsto de ingresos de ese año en el pipeline, con el que la SPA compara la
	suma de lo facturado."""
	exigir_rol(*ROLES_CEO_ADMINISTRACION)
	anio = cint(anio)

	asignado = importes_del_anio(anio)
	historicos = facturado_del_anio(anio)
	con_facturacion = [p for p, h in historicos.items() if h["meses"]]

	con_importe = frappe.get_all(
		"Proyecto",
		filters={
			"name": ["in", [p for p, importe in asignado.items() if importe] or [""]],
			"estado": ESTADO_FACTURABLE,
			"tipo": ["!=", TIPO_NO_FACTURABLE],
		},
		pluck="name",
	)
	nombres = set(con_importe) | set(con_facturacion)
	proyectos = frappe.get_all("Proyecto", filters={"name": ["in", list(nombres) or [""]]}, fields=CAMPOS_PROYECTO)

	filas = []
	for p in proyectos:
		historico = historicos.get(p.name, {})
		filas.append(
			{
				"proyecto": p.name,
				"descripcion": p.descripcion,
				"cliente": p.cliente,
				"tipo": p.tipo,
				"estado": p.estado,
				"acuerdo_marco": p.acuerdo_marco,
				"iva_porcentaje": flt(p.iva_porcentaje),
				"asignado": flt(asignado.get(p.name), 2),
				"meses": historico.get("meses", {}),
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
	}


@frappe.whitelist(methods=["POST"])
def guardar_historico(anio, filas):
	"""Guarda las filas modificadas del histórico de un año, todas o ninguna. Cada fila:
	{proyecto, modificado, meses: [{mes, importe, emitida}], iva_porcentaje (si se ha cambiado)}.
	"modificado" detecta si otra persona ha guardado esa fila mientras tanto. Devuelve el año guardado."""
	exigir_rol(*ROLES_EDITAN_HISTORICO)
	anio = cint(anio)
	if not anio_editable(anio):
		frappe.throw(f"El histórico de {anio} está cerrado: no se puede modificar.")

	for fila in frappe.parse_json(filas) or []:
		proyecto = fila.get("proyecto")
		if not proyecto or not frappe.db.exists("Proyecto", proyecto):
			frappe.throw(f"El proyecto {proyecto} no existe.")

		# IVA del proyecto (vale para todos sus años)
		if fila.get("iva_porcentaje") is not None:
			iva = flt(fila["iva_porcentaje"])
			if not 0 <= iva <= 100:
				frappe.throw(f"El IVA de {proyecto} tiene que estar entre 0 % y 100 %.")
			frappe.db.set_value("Proyecto", proyecto, "iva_porcentaje", iva)

		if "meses" not in fila:
			continue

		nombre = nombre_documento(proyecto, anio)
		if frappe.db.exists("Facturacion Anual", nombre):
			doc = frappe.get_doc("Facturacion Anual", nombre)
			if str(doc.modified) != str(fila.get("modificado") or ""):
				frappe.throw(
					f"{get_fullname(doc.modified_by)} ha modificado el histórico de {proyecto} mientras "
					"editabas. Recarga la tabla para ver sus cambios (perderás los tuyos sin guardar)."
				)
		else:
			# Sin histórico todavía y sin nada que guardar: no se crea un documento vacío
			if not any(flt(m.get("importe")) or cint(m.get("emitida")) for m in fila["meses"]):
				continue
			if fila.get("modificado"):
				frappe.throw(f"El histórico de {proyecto} se ha borrado mientras editabas. Recarga la tabla.")
			doc = frappe.new_doc("Facturacion Anual")
			doc.proyecto = proyecto
			doc.anio = anio

		doc.set("meses", [])
		for m in fila["meses"]:
			if cint(m.get("mes")) not in MESES:
				frappe.throw(f"Mes no válido en {proyecto}: {m.get('mes')}.")
			doc.append(
				"meses",
				{"mes": cint(m["mes"]), "importe": flt(m.get("importe"), 2), "emitida": cint(m.get("emitida"))},
			)
		doc.save()

	return obtener_historico(anio)