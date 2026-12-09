import frappe
from frappe.model.document import Document
from frappe.utils import getdate

# Tipos de ventana (mismas opciones que el campo «tipo»)
TIPO_VENTANA = "Ventana recomendada"
TIPO_CIERRE = "Cierre obligatorio"
TIPO_DIA_LIBRE = "Día libre extra"
TIPOS = (TIPO_VENTANA, TIPO_CIERRE, TIPO_DIA_LIBRE)

# Los días de vacaciones dentro de estos tipos cuentan como «en ventana». Los días libres extra no
# gastan vacaciones: son como un festivo (ver prototipo.planificacion.festivos.festivos_detalle).
TIPOS_EN_VENTANA = (TIPO_VENTANA, TIPO_CIERRE)

# Una ventana no puede abarcar más días naturales que estos (evita errores al elegir las fechas)
MAXIMO_DIAS_NATURALES = 120


class VentanaVacaciones(Document):
	"""Periodo del calendario de vacaciones (ver prototipo.vacaciones: TIPOS_EN_VENTANA, TIPO_DIA_LIBRE)."""

	def validate(self):
		self.nombre = (self.nombre or "").strip()
		if not self.nombre:
			frappe.throw("Ponle un nombre a la ventana.")
		if self.tipo not in TIPOS:
			frappe.throw("Tipo de ventana no válido.")
		inicio, fin = getdate(self.fecha_inicio), getdate(self.fecha_fin)
		if fin < inicio:
			frappe.throw("La fecha de fin no puede ser anterior a la de inicio.")
		if (fin - inicio).days + 1 > MAXIMO_DIAS_NATURALES:
			frappe.throw(f"Una ventana no puede abarcar más de {MAXIMO_DIAS_NATURALES} días naturales.")
