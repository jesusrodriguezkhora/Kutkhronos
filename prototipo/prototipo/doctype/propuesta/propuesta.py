import frappe
from frappe.model.document import Document
from frappe.utils import cint, flt, getdate, nowdate

from prototipo.prototipo.doctype.coste_hora_posicion.coste_hora_posicion import (
	AVISO_CONFIGURAR,
	costes_hora,
)
from prototipo.prototipo.doctype.proyecto.proyecto import (
	comprobar_no_cerrado,
	fee_en_solo_lectura,
)

# Categorías de personal de la propuesta, en el orden de la tabla. Son posiciones de Datos Laborales:
# de ellas sale el coste/hora medio. Director existe como posición de los empleados, pero no entra
# en el fee (ni, por tanto, en la pestaña Gastos).
POSICIONES = ("Coordinador", "Consultor Senior", "Consultor", "Prácticas", "Beca")

# Gastos indirectos: porcentaje fijo de los honorarios
PORCENTAJE_INDIRECTOS = 12

# Márgenes objetivo (%), iguales para todos los proyectos. Los usa la SPA para resaltar los márgenes.
MARGEN_BRUTO_OBJETIVO = 40
MARGEN_NETO_OBJETIVO = 25

# Importes que introduce el usuario (no pueden ser negativos)
IMPORTES = ("honorarios", "viajes", "otros_costes_directos", "subcontratacion")


def anio_actual():
	return getdate(nowdate()).year


def coste_hora_actual():
	"""{posición: coste/hora} del año en curso (Recursos › Empleados › Coste hora)."""
	return costes_hora(anio_actual())


def porcentaje(valor, base):
	return flt(valor) / flt(base) * 100 if flt(base) else 0

def igualar_honorarios(proyecto, importe):
	"""Pone como honorarios del fee el importe del proyecto (proyectos aceptados), si no lo son ya. Los
	costes de personal se quedan con el coste/hora con el que se guardó el fee; los gastos indirectos y
	los márgenes se recalculan sobre los honorarios nuevos. Sin fee guardado, no hace nada."""
	if not frappe.db.exists("Propuesta", proyecto):
		return
	doc = frappe.get_doc("Propuesta", proyecto)
	if flt(doc.honorarios, 2) == flt(importe, 2):
		return
	doc.honorarios = flt(importe, 2)
	doc.flags.igualando_honorarios = True
	doc.save(ignore_permissions=True)

class Propuesta(Document):
	def validate(self):
		if self.flags.igualando_honorarios:
			# Solo cambian los honorarios: el personal mantiene su coste/hora
			self.calcular()
			return
		comprobar_no_cerrado(self.proyecto, "modificar su fee estimate")
		self.comprobar_editable()
		self.validar_importes()
		self.completar_lineas()
		self.calcular()

	def validar_importes(self):
		for campo in IMPORTES:
			if flt(self.get(campo)) < 0:
				frappe.throw(f"{self.meta.get_label(campo)} no puede ser negativo.")

	def completar_lineas(self):
		"""Rehace la tabla de personal: una fila por posición, en orden fijo, con el coste/hora de esa
		posición del año en curso. Así el coste queda congelado hasta la próxima vez que se guarde."""
		horas = {l.categoria: cint(l.horas) for l in self.lineas}
		medias = coste_hora_actual()

		self.set("lineas", [])
		for posicion in POSICIONES:
			h = horas.get(posicion, 0)
			if h < 0:
				frappe.throw(f"Las horas de {posicion} no pueden ser negativas.")
			coste_hora = flt(medias.get(posicion), 2)
			if h and not coste_hora:
				frappe.throw(
					f"No hay coste por hora de {posicion} para {anio_actual()}: no se puede calcular el coste "
					f"de sus horas. {AVISO_CONFIGURAR}"
				)
			self.append(
				"lineas",
				{"categoria": posicion, "horas": h, "coste_hora": coste_hora, "coste": flt(h * coste_hora, 2)},
			)

	def calcular(self):
		honorarios = flt(self.honorarios)
		directos = flt(self.viajes) + flt(self.otros_costes_directos)

		self.coste_personal = flt(sum(flt(l.coste) for l in self.lineas), 2)
		self.gastos_indirectos = flt(honorarios * PORCENTAJE_INDIRECTOS / 100, 2)
		self.coste_total = flt(
			self.coste_personal + directos + flt(self.subcontratacion) + self.gastos_indirectos, 2
		)

		self.margen_bruto = flt(honorarios - self.coste_personal - directos - flt(self.subcontratacion), 2)
		self.margen_neto = flt(self.margen_bruto - self.gastos_indirectos, 2)
		self.margen_bruto_pct = flt(porcentaje(self.margen_bruto, honorarios), 2)
		self.margen_neto_pct = flt(porcentaje(self.margen_neto, honorarios), 2)

	def comprobar_editable(self):
		"""Con el proyecto aceptado, el fee es de solo lectura: sus honorarios son el importe del proyecto
		y cambian solos con él (igualar_honorarios). Si el proyecto deja de estar aceptado, se vuelve a
		poder editar."""
		proyecto = frappe.db.get_value("Proyecto", self.proyecto, ["tipo", "estado"], as_dict=True)
		if proyecto and fee_en_solo_lectura(proyecto.tipo, proyecto.estado):
			frappe.throw(
				f"{self.proyecto} está {proyecto.estado.lower()}: su fee estimate es de solo lectura y sus "
				"honorarios son el importe del proyecto."
			)

	