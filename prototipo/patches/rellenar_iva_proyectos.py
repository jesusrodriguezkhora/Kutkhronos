import frappe

from prototipo.prototipo.doctype.proyecto.proyecto import IVA_CANARIAS, IVA_POR_DEFECTO


def execute():
	"""IVA de partida de los proyectos que ya existían: 0 % los de Canarias y 21 % el resto."""
	frappe.db.sql(
		"update `tabProyecto` set iva_porcentaje = if(ifnull(canarias, 0) = 1, %s, %s)",
		(IVA_CANARIAS, IVA_POR_DEFECTO),
	)