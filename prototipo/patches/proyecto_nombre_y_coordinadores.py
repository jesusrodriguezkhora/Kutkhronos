import frappe


def execute():
	"""Nombre y coordinadores de los proyectos que ya existían.

	- Nombre: hasta ahora se usaba la descripción como nombre. Se copia (sin espacios de más) al campo
	  nuevo y la descripción se queda como estaba. Si no tienen descripción, el nombre es su código.
	- Coordinadores: el responsable único pasa a ser el primer (y único) coordinador. El campo
	  responsable se conserva (oculto) como el primero de la lista.
	Solo toca los proyectos que aún no tienen nombre o coordinadores: se puede lanzar varias veces."""
	for p in frappe.db.sql(
		"""select name, descripcion from `tabProyecto` where ifnull(trim(nombre), '') = ''""", as_dict=True
	):
		nombre = " ".join((p.descripcion or "").split()) or p.name
		frappe.db.set_value("Proyecto", p.name, "nombre", nombre, update_modified=False)

	con_coordinadores = set(
		frappe.db.sql_list(
			"""select distinct parent from `tabCoordinador Proyecto`
			where parenttype = 'Proyecto' and parentfield = 'coordinadores'"""
		)
	)
	for p in frappe.db.sql(
		"""select name, responsable from `tabProyecto` where ifnull(responsable, '') != ''""", as_dict=True
	):
		if p.name in con_coordinadores:
			continue
		frappe.get_doc(
			{
				"doctype": "Coordinador Proyecto",
				"parent": p.name,
				"parenttype": "Proyecto",
				"parentfield": "coordinadores",
				"idx": 1,
				"usuario": p.responsable,
			}
		).db_insert()
