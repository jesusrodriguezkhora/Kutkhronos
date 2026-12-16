import frappe
from frappe.model.document import Document
from frappe.utils import cint, flt

DOCTYPE = "Coste Hora Posicion"

# Posiciones con coste por hora (las del fee estimate). Director no tiene: sus horas cuentan, pero no
# suman gasto, como hasta ahora. Mismo orden que propuesta.POSICIONES.
POSICIONES_CON_COSTE = ("Coordinador", "Consultor Senior", "Consultor", "Prácticas", "Beca")

AVISO_CONFIGURAR = "CEO o Administración lo configuran en Recursos › Empleados › Coste hora."


def costes_hora(anio):
	"""{posición: coste/hora} configurados para ese año (solo los que existen)."""
	return {
		c.posicion: flt(c.coste_hora, 2)
		for c in frappe.get_all(DOCTYPE, filters={"anio": cint(anio)}, fields=["posicion", "coste_hora"])
	}


def coste_hora(posicion, anio):
	"""Coste/hora de una posición en un año. Las posiciones sin coste (Director, o ninguna) valen 0. Si
	una posición con coste no lo tiene configurado para ese año, error claro: nunca se usa el de otro año
	ni un 0 por defecto."""
	if posicion not in POSICIONES_CON_COSTE:
		return 0
	coste = frappe.db.get_value(DOCTYPE, {"posicion": posicion, "anio": cint(anio)}, "coste_hora")
	if not flt(coste):
		frappe.throw(f"No hay coste por hora de {posicion} para {cint(anio)}. {AVISO_CONFIGURAR}")
	return flt(coste, 2)


class CosteHoraPosicion(Document):
	def validate(self):
		self.anio = cint(self.anio)
		if not 2000 <= self.anio <= 2100:
			frappe.throw("Año no válido.")
		if self.posicion not in POSICIONES_CON_COSTE:
			frappe.throw(f"La posición {self.posicion} no tiene coste por hora.")
		if flt(self.coste_hora) <= 0:
			frappe.throw(f"El coste por hora de {self.posicion} en {self.anio} tiene que ser mayor que cero.")
		self.coste_hora = flt(self.coste_hora, 2)
		otros = {"posicion": self.posicion, "anio": self.anio}
		if not self.is_new():
			otros["name"] = ["!=", self.name]
		if frappe.db.exists(DOCTYPE, otros):
			frappe.throw(f"Ya hay un coste por hora de {self.posicion} para {self.anio}.")
