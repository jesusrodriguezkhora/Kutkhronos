import frappe


def execute():
	"""Las subvenciones van siempre sin IVA (0 %). Solo cambia el IVA del proyecto (el del Plan de
	facturación); las facturas reales ya registradas conservan sus importes."""
	frappe.db.sql("""update `tabProyecto` set iva_porcentaje = 0 where tipo = 'Subvención' and iva_porcentaje != 0""")
