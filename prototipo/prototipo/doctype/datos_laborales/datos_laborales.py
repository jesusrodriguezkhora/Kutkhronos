import frappe
from frappe.model.document import Document
from frappe.utils import flt

from prototipo.planificacion.semanas import CAMPOS_DIAS, reparto_por_defecto

# Semanas que se cuentan en un año para calcular las horas anuales
SEMANAS_ANIO = 52

# Nombre de cada día en los mensajes (mismo orden que CAMPOS_DIAS)
NOMBRES_DIAS = ("lunes", "martes", "miércoles", "jueves", "viernes")


def calcular_coste_hora(salario_anual, horas_semanales):
	"""Salario anual entre las horas que se trabajan en un año. None si falta alguno de los dos datos."""
	horas_anio = flt(horas_semanales) * SEMANAS_ANIO
	if flt(salario_anual) <= 0 or horas_anio <= 0:
		return None
	return flt(salario_anual) / horas_anio


def texto_horas(valor):
	"""8.5 -> "8,5" (para los mensajes)."""
	return f"{flt(valor):g}".replace(".", ",")


class DatosLaborales(Document):
	def validate(self):
		self.coste_hora = calcular_coste_hora(self.salario_anual, self.horas_semanales)
		self.validar_jornada()

	def validar_jornada(self):
		"""La jornada de cada día: si no hay ninguna, el reparto por defecto de las horas semanales; si
		la hay, ningún día por encima de 24 h y, entre todos, nunca más que las horas semanales."""
		semanales = flt(self.horas_semanales)
		dias = [flt(self.get(c)) for c in CAMPOS_DIAS]
		if not any(dias):
			for campo, horas in zip(CAMPOS_DIAS, reparto_por_defecto(semanales)):
				self.set(campo, horas or None)
			return

		for nombre, horas in zip(NOMBRES_DIAS, dias):
			if horas < 0 or horas > 24:
				frappe.throw(f"Las horas del {nombre} deben estar entre 0 y 24.")
		total = sum(dias)
		if total > semanales + 1e-9:
			frappe.throw(
				f"La jornada de lunes a viernes suma {texto_horas(total)} h y las horas semanales son "
				f"{texto_horas(semanales)} h: entre todos los días no pueden superarlas."
			)
