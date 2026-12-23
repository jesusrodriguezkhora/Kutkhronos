import frappe
from frappe.utils import cint, flt, get_fullname, getdate, nowdate

from prototipo.api.panel import ingresos_previstos
from prototipo.prototipo.doctype.factura.factura import (
	CAMPOS_DEL_ANIO,
	CAMPOS_SIEMPRE_EDITABLES,
	anio_editable,
)
from prototipo.reglas_proyecto import ESTADOS_FACTURABLES
from prototipo.roles import (
	ROLES_CEO_ADMINISTRACION,
	exigir_rol,
	tiene_rol,
)

# Facturación › Facturas (las facturas reales): solo CEO y Administración las ven y las editan.
# Coordinación planifica la facturación (Plan de facturación) y ve el resumen de facturas de cada proyecto
# en Proyectos › Estado, pero no entra en este módulo.
ROLES_VEN_FACTURAS = ROLES_CEO_ADMINISTRACION
ROLES_EDITAN_FACTURAS = ROLES_CEO_ADMINISTRACION

CAMPOS = [
	"name",
	"numero",
	"fecha_emision",
	"cliente",
	"proyecto",
	"concepto",
	"base",
	"iva_porcentaje",
	"iva",
	"total",
	"estado",
	"fecha_pago",
	"fecha_envio",
	"comentario",
	"informe",
	"importada",
	"modified",
	"modified_by",
]


def limpiar(campo, valor):
	"""Valor que llega de la SPA -> valor que se guarda (vacíos a None, importes a número)."""
	if campo in ("base", "iva_porcentaje"):
		return None if valor in (None, "") else flt(valor)
	if isinstance(valor, str):
		valor = valor.strip()
	return valor or None


@frappe.whitelist()
def anios_facturas():
	"""Años con facturas, más el año en curso (y el anterior durante enero, que aún se edita).
	De más reciente a más antiguo."""
	exigir_rol(*ROLES_VEN_FACTURAS)
	anios = {
		cint(a)
		for a in frappe.db.sql_list(
			"select distinct year(fecha_emision) from `tabFactura` where fecha_emision is not null"
		)
	}
	hoy = getdate(nowdate())
	anios.add(hoy.year)
	if hoy.month == 1:
		anios.add(hoy.year - 1)
	return sorted(anios, reverse=True)


# Valor de `anio` para ver las facturas de todos los años juntas
TODOS_LOS_ANIOS = "todos"


def anio_pedido(anio):
	"""El año de la tabla (int) o None si son todos los años."""
	return None if str(anio) == TODOS_LOS_ANIOS else cint(anio)


@frappe.whitelist()
def obtener_facturas(anio):
	"""Facturas emitidas en un año (o en todos, con anio = "todos"), por fecha de emisión, y qué se
	puede editar de ellas:
	- edita_todo: año editable (hasta el 31 de enero del siguiente) y rol que edita facturas. Con todos
	  los años, False (no se añaden facturas) y cada factura trae `editable` (su año es editable).
	- edita_estado: rol que edita facturas (estado, fecha de pago y proyecto se cambian aunque el año
	  esté cerrado)
	- elimina: rol que puede eliminar facturas (de cualquier año, ver eliminar_factura)
	- previsto: importe previsto de ingresos de ese año en el pipeline, con el que la SPA compara la
	  facturación real (base de las facturas enviadas o cobradas). None con todos los años."""
	exigir_rol(*ROLES_VEN_FACTURAS)
	anio = anio_pedido(anio)

	filtros = {"fecha_emision": ["between", [f"{anio}-01-01", f"{anio}-12-31"]]} if anio else {}
	facturas = frappe.get_all(
		"Factura",
		filters=filtros,
		fields=CAMPOS,
		order_by="fecha_emision asc, numero asc",
		limit_page_length=0,
	)

	# Nombre de cada proyecto, para mostrarlo junto al código
	codigos = list({f.proyecto for f in facturas if f.proyecto})
	descripciones = {
		p.name: p.nombre or p.descripcion
		for p in frappe.get_all("Proyecto", filters={"name": ["in", codigos]}, fields=["name", "nombre", "descripcion"])
	} if codigos else {}
	edita = tiene_rol(*ROLES_EDITAN_FACTURAS)
	nombres = {}
	for f in facturas:
		f.proyecto_descripcion = descripciones.get(f.proyecto)
		quien = f.pop("modified_by")
		if quien not in nombres:
			nombres[quien] = get_fullname(quien)
		f.modificado_por = nombres[quien]
		f.modificado = str(f.pop("modified"))
		f.editable = edita and anio_editable(getdate(f.fecha_emision).year)
	return {
		"anio": anio or TODOS_LOS_ANIOS,
		"facturas": facturas,
		"edita_todo": bool(anio) and edita and anio_editable(anio),
		"edita_estado": edita,
		"elimina": edita,
		"previsto": ingresos_previstos(anio) if anio else None,
	}


@frappe.whitelist(methods=["POST"])
def guardar_facturas(anio, facturas):
	"""Guarda las facturas nuevas y las modificadas de la tabla de un año, todas o ninguna (si una falla,
	no se guarda nada). Cada factura existente trae su "modificado" para detectar si otra persona la ha
	cambiado mientras tanto. Devuelve la tabla del año ya guardada."""
	exigir_rol(*ROLES_EDITAN_FACTURAS)
	anio = anio_pedido(anio)
	facturas = frappe.parse_json(facturas) or []

	for fila in facturas:
		numero = (fila.get("numero") or "").strip() or "sin número"

		if fila.get("name"):
			doc = frappe.get_doc("Factura", fila["name"])
			anio_fila = getdate(doc.fecha_emision).year
			if anio and anio_fila != anio:
				frappe.throw(f"La factura {doc.numero} no es de {anio}.")
			edita_todo = anio_editable(anio_fila)
			if str(doc.modified) != str(fila.get("modificado") or ""):
				frappe.throw(
					f"{get_fullname(doc.modified_by)} ha modificado la factura {doc.numero} mientras "
					"editabas. Recarga la tabla para ver sus cambios (perderás los tuyos sin guardar)."
				)
			campos = (*CAMPOS_DEL_ANIO, *CAMPOS_SIEMPRE_EDITABLES) if edita_todo else CAMPOS_SIEMPRE_EDITABLES
		else:
			if not anio:
				frappe.throw("Para añadir una factura, elige antes su año.")
			edita_todo = anio_editable(anio)
			if not edita_todo:
				frappe.throw(f"No se pueden añadir facturas a {anio}: ese año ya no es editable.")
			doc = frappe.new_doc("Factura")
			campos = (*CAMPOS_DEL_ANIO, *CAMPOS_SIEMPRE_EDITABLES)

		for campo in campos:
			if campo in fila:
				doc.set(campo, limpiar(campo, fila[campo]))

		# La fecha de emisión decide el año: tiene que ser el de la tabla (o, con todos los años, el que tenía)
		anio_tabla = anio or anio_fila
		if not doc.fecha_emision or getdate(doc.fecha_emision).year != anio_tabla:
			frappe.throw(f"La fecha de emisión de la factura {numero} tiene que ser de {anio_tabla}.")

		doc.save()

	return obtener_facturas(anio)


@frappe.whitelist(methods=["POST"])
def eliminar_factura(factura, confirmacion=None):
	"""Borra una factura, de cualquier año (p. ej., una importada por error o repetida). Hay que
	confirmar escribiendo su número (`confirmacion`), sin distinguir mayúsculas."""
	exigir_rol(*ROLES_EDITAN_FACTURAS)
	numero = frappe.db.get_value("Factura", factura, "numero")
	if numero is None:
		frappe.throw("La factura ya no existe.")
	if (confirmacion or "").strip().upper() != numero.strip().upper():
		frappe.throw("Para eliminar la factura, escribe su número exactamente.")
	frappe.delete_doc("Factura", factura, ignore_permissions=True)
	return {"ok": True}


@frappe.whitelist()
def proyectos_de_cliente(cliente=None, todos=0):
	"""Proyectos aceptados de un cliente (incluidos sus contratos basados), para el desplegable de
	proyecto de una factura. Con "canarias" para poner el IVA a 0 % al elegirlos.
	todos: todos los aceptados (para las facturas importadas, cuyo cliente está escrito como en el Excel
	y no coincide con la lista de clientes)."""
	exigir_rol(*ROLES_VEN_FACTURAS)
	if not cliente and not cint(todos):
		return []
	filtros = {"estado": ["in", ESTADOS_FACTURABLES]}
	if not cint(todos):
		filtros["cliente"] = cliente
	return frappe.get_all(
		"Proyecto",
		filters=filtros,
		fields=["name", "nombre", "descripcion", "tipo", "estado", "canarias"],
		order_by="name desc",
	)