import frappe
from frappe.model.rename_doc import rename_doc
from frappe.utils import getdate


def execute():
	"""Fee estimate por año: cada fee que ya existía (uno por proyecto, llamado como el proyecto) pasa a
	ser el del año de inicio del proyecto (sin fecha de inicio, el de su año de alta) y se renombra a
	<código>-<año>, el nombre de los fees por año."""
	for fee in frappe.db.sql("select name, proyecto from `tabPropuesta` where ifnull(anio, 0) = 0", as_dict=True):
		proyecto = frappe.db.get_value(
			"Proyecto", fee.proyecto, ["fecha_inicio", "fecha_alta", "creation"], as_dict=True
		)
		if not proyecto:
			continue
		anio = getdate(proyecto.fecha_inicio or proyecto.fecha_alta or proyecto.creation).year
		frappe.db.set_value("Propuesta", fee.name, "anio", anio, update_modified=False)
		nuevo = f"{fee.proyecto}-{anio}"
		if fee.name != nuevo:
			rename_doc("Propuesta", fee.name, nuevo, force=True, ignore_permissions=True, show_alert=False)