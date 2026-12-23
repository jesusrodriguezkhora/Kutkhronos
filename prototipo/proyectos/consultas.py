"""Consultas sobre proyectos que usan varios módulos: si están cerrados, sus coordinadores, el buscador
y el saldo de los acuerdos marco."""
import frappe
from frappe.utils import flt

from prototipo.reglas_proyecto import ESTADO_CERRADO, ESTADOS_COMPUTABLES


def esta_cerrado(proyecto):
	"""¿Está cerrado el proyecto? (en la base de datos)"""
	return bool(proyecto) and frappe.db.get_value("Proyecto", proyecto, "estado") == ESTADO_CERRADO


def proyectos_cerrados(proyectos):
	"""De una lista de códigos, los de proyectos cerrados."""
	proyectos = [p for p in set(proyectos or []) if p]
	if not proyectos:
		return []
	return frappe.get_all("Proyecto", filters={"name": ["in", proyectos], "estado": ESTADO_CERRADO}, pluck="name")


def comprobar_no_cerrado(proyecto, accion="modificar"):
	"""Error claro si el proyecto está cerrado. accion completa la frase: «no se puede {accion}»."""
	if esta_cerrado(proyecto):
		frappe.throw(
			f"El proyecto {proyecto} está cerrado: no se puede {accion}. "
			"Si se cerró por error, CEO o Administración pueden reabrirlo desde el Pipeline."
		)


def coordinadores_de(proyecto):
	"""Usuarios coordinadores de un proyecto, en orden."""
	return frappe.get_all(
		"Coordinador Proyecto",
		filters={"parent": proyecto, "parenttype": "Proyecto", "parentfield": "coordinadores"},
		pluck="usuario",
		order_by="idx asc",
	)


def filtro_busqueda(texto):
	"""Condiciones "o" (or_filters) de los buscadores de proyectos: el texto aparece en el código (también
	uno anterior a un cambio de tipo), el nombre, la descripción o el cliente. La base de datos ya ignora
	mayúsculas y tildes. Sin texto, None (sin condiciones)."""
	texto = (texto or "").strip()
	if not texto:
		return None
	patron = f"%{texto}%"
	return [
		["name", "like", patron],
		["codigos_anteriores", "like", patron],
		["nombre", "like", patron],
		["descripcion", "like", patron],
		["cliente", "like", patron],
	]


def proyectos_de_coordinador(usuario):
	"""Códigos de los proyectos en los que el usuario es (uno de los) coordinador(es)."""
	return frappe.get_all(
		"Coordinador Proyecto",
		filters={"usuario": usuario, "parenttype": "Proyecto", "parentfield": "coordinadores"},
		pluck="parent",
		distinct=True,
	)


def calcular_consumido(acuerdo, excluir=None):
	"""Suma el importe de los contratos basados computables de un acuerdo marco."""
	filtros = {"acuerdo_marco": acuerdo, "estado": ["in", ESTADOS_COMPUTABLES]}
	if excluir:
		filtros["name"] = ["!=", excluir]
	importes = frappe.get_all("Proyecto", filters=filtros, pluck="importe")
	return sum(flt(i) for i in importes)


def actualizar_saldo(acuerdo, excluir=None):
	"""Recalcula y guarda el consumido y el disponible de un acuerdo marco."""
	importe = flt(frappe.db.get_value("Proyecto", acuerdo, "importe"))
	consumido = calcular_consumido(acuerdo, excluir)
	frappe.db.set_value(
		"Proyecto",
		acuerdo,
		{"importe_consumido": consumido, "importe_disponible": importe - consumido},
	)