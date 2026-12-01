import frappe
from frappe.model.rename_doc import rename_doc

from prototipo.api.clientes import nombre_cliente


def execute():
	"""Pasa a mayúsculas el nombre de los clientes que ya existían ("Ayuntamiento de Algeciras" ->
	"AYUNTAMIENTO DE ALGECIRAS"). Si el identificador del cliente es su nombre (lo habitual), se
	renombra también; rename_doc actualiza los proyectos enlazados."""
	for c in frappe.get_all("Customer", fields=["name", "customer_name"]):
		nuevo = nombre_cliente(c.customer_name)
		if not nuevo or nuevo == c.customer_name:
			continue
		frappe.db.set_value("Customer", c.name, "customer_name", nuevo, update_modified=False)
		if c.name == c.customer_name and c.name != nuevo:
			rename_doc("Customer", c.name, nuevo, ignore_permissions=True, show_alert=False)
