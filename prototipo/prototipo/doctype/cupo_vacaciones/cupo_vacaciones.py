import frappe
from frappe.model.document import Document


class CupoVacaciones(Document):
	"""Días de vacaciones de una persona en un año, cuando no son los de siempre (ver prototipo.vacaciones).
	Se edita desde el Desk."""

	def autoname(self):
		# Uno por persona y año
		self.name = f"CUPO-{self.anio}-{self.empleado}"

	def validate(self):
		if self.dias < 0 or (self.dias_atrasados or 0) < 0:
			frappe.throw("Los días de vacaciones no pueden ser negativos.")
