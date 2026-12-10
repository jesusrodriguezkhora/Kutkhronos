import frappe
from frappe.model.document import Document

# Colores que se pueden elegir (mismas opciones que el campo «color» y que COLORES_GRUPO de la SPA,
# en dashboard/src/componentes/grupos/colores.js)
COLORES = ("salvia", "azul", "violeta", "rosa", "naranja", "ambar", "turquesa", "gris")


class GrupoPersonas(Document):
	"""Grupo de personas con nombre y color, compartido por coordinación, CEO y Administración
	(ver prototipo.api.grupos)."""

	def validate(self):
		self.nombre = " ".join((self.nombre or "").split())
		if not self.nombre:
			frappe.throw("Ponle un nombre al grupo.")
		otro = frappe.db.get_value(
			"Grupo Personas", {"nombre": self.nombre, "name": ["!=", self.name or ""]}, "name"
		)
		if otro:
			frappe.throw(f"Ya hay un grupo que se llama «{self.nombre}».")
		if self.color not in COLORES:
			self.color = COLORES[0]

		# Sin repetidos, en el orden en que se eligieron
		vistos = set()
		filas = []
		for fila in self.miembros:
			if fila.usuario and fila.usuario not in vistos:
				vistos.add(fila.usuario)
				filas.append(fila)
		self.miembros = filas
		if not self.miembros:
			frappe.throw("Elige al menos una persona para el grupo.")
