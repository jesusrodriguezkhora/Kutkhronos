import frappe
from frappe.model.document import Document
from frappe.utils import getdate


class SolicitudVacaciones(Document):
	"""Petición de vacaciones de una persona (de fecha_inicio a fecha_fin), que CEO o Administración
	aceptan o rechazan. Las reglas (saldo, días libres, festivos) y el paso a la planificación están en
	prototipo.vacaciones: este controlador solo comprueba que el documento tenga sentido."""

	def validate(self):
		if getdate(self.fecha_fin) < getdate(self.fecha_inicio):
			frappe.throw("La fecha de fin de las vacaciones no puede ser anterior a la de inicio.")
		self.motivo_rechazo = (self.motivo_rechazo or "").strip() or None
		if self.estado == "Rechazada" and not self.motivo_rechazo:
			frappe.throw("Indica el motivo del rechazo.")
