"""Grupos de personas (p. ej. «Fondos»: tres personas) para filtrar de un clic Planificación de horas
y Vacaciones.

- Los crean, cambian y borran coordinación, CEO y Administración (ROLES_GESTION), y son compartidos:
  todos ellos ven los mismos grupos en todo el ERP.
- Cada grupo tiene un nombre único, un color (prototipo...grupo_personas.COLORES) y sus personas."""
import frappe
from frappe.utils import get_fullname

from prototipo.prototipo.doctype.grupo_personas.grupo_personas import COLORES
from prototipo.roles import ROLES_GESTION, exigir_rol

# Límites para que un error de la SPA no guarde algo desproporcionado
MAXIMO_GRUPOS = 100
MAXIMO_MIEMBROS = 200


@frappe.whitelist()
def listar_grupos():
	"""[{name, nombre, color, miembros: [usuario], nombres: [nombre completo]}], por nombre."""
	exigir_rol(*ROLES_GESTION)
	grupos = frappe.get_all(
		"Grupo Personas", fields=["name", "nombre", "color"], order_by="nombre asc", limit=MAXIMO_GRUPOS
	)
	if not grupos:
		return {"grupos": [], "colores": list(COLORES)}
	filas = frappe.get_all(
		"Miembro Grupo Personas",
		filters={"parenttype": "Grupo Personas", "parent": ["in", [g.name for g in grupos]]},
		fields=["parent", "usuario"],
		order_by="idx asc",
	)
	por_grupo = {}
	for f in filas:
		por_grupo.setdefault(f.parent, []).append(f.usuario)
	for g in grupos:
		g["miembros"] = por_grupo.get(g.name, [])
		g["nombres"] = [get_fullname(u) for u in g["miembros"]]
	return {"grupos": grupos, "colores": list(COLORES)}


@frappe.whitelist(methods=["POST"])
def guardar_grupo(nombre, color, miembros, grupo=None):
	"""Crea un grupo o, con `grupo`, cambia uno que ya existe. `miembros`: lista de usuarios."""
	exigir_rol(*ROLES_GESTION)
	usuarios = frappe.parse_json(miembros) or []
	if not isinstance(usuarios, list) or len(usuarios) > MAXIMO_MIEMBROS:
		frappe.throw("Lista de personas no válida.")
	usuarios = [u for u in usuarios if isinstance(u, str) and frappe.db.exists("User", u)]

	if grupo:
		if not frappe.db.exists("Grupo Personas", grupo):
			frappe.throw("El grupo ya no existe: puede que otra persona lo haya borrado.")
		doc = frappe.get_doc("Grupo Personas", grupo)
	else:
		if frappe.db.count("Grupo Personas") >= MAXIMO_GRUPOS:
			frappe.throw(f"No se pueden crear más de {MAXIMO_GRUPOS} grupos.")
		doc = frappe.new_doc("Grupo Personas")
	doc.nombre = nombre
	doc.color = color
	doc.set("miembros", [{"usuario": u} for u in usuarios])
	doc.save(ignore_permissions=True)
	return {"grupo": doc.name}


@frappe.whitelist(methods=["POST"])
def eliminar_grupo(grupo):
	"""Borra un grupo (las personas no cambian)."""
	exigir_rol(*ROLES_GESTION)
	if frappe.db.exists("Grupo Personas", grupo):
		frappe.delete_doc("Grupo Personas", grupo, ignore_permissions=True)
	return {"ok": True}
