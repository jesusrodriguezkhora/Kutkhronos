import frappe
from frappe.model.document import Document
from frappe.utils import cint, flt, getdate, nowdate

from prototipo.prototipo.doctype.coste_hora_posicion.coste_hora_posicion import (
	AVISO_CONFIGURAR,
	costes_hora,
)
from prototipo.prototipo.doctype.proyecto.proyecto import (
	comprobar_no_cerrado,
	honorarios_fijos,
	importes_para_fee,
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

def coste_hora_del_anio(anio):
	"""{posición: coste/hora} para el fee de un año: el de ese año y, en las posiciones que aún no lo
	tienen configurado (p. ej., años futuros), el del año en curso."""
	return {**coste_hora_actual(), **costes_hora(anio)}

def porcentaje(valor, base):
	return flt(valor) / flt(base) * 100 if flt(base) else 0

def nombre_fee(proyecto, anio):
	"""Nombre del fee estimate de un proyecto y un año (el autoname de Propuesta)."""
	return f"{proyecto}-{cint(anio)}"


def igualar_honorarios(proyecto, importes):
	"""Proyectos aceptados: pone como honorarios del fee de cada año el importe de ese año
	(`importes`: {año: importe}).
	- Años con fee: si el año ya no tiene importe, sus honorarios quedan a 0. Los costes de personal se
	  quedan con el coste/hora con el que se guardó cada fee; los gastos indirectos y los márgenes se
	  recalculan sobre los honorarios nuevos.
	- Años con importe y sin fee: se crea su fee solo con los honorarios (sin horas ni costes)."""
	existentes = {
		cint(f.anio): f.name
		for f in frappe.get_all("Propuesta", filters={"proyecto": proyecto}, fields=["name", "anio"])
	}
	for anio in sorted(set(existentes) | {a for a, i in importes.items() if flt(i) > 0}):
		importe = flt(importes.get(anio), 2)
		if anio in existentes:
			doc = frappe.get_doc("Propuesta", existentes[anio])
			if flt(doc.honorarios, 2) == importe:
				continue
		else:
			doc = frappe.new_doc("Propuesta")
			doc.proyecto = proyecto
			doc.anio = anio
		doc.honorarios = importe
		doc.flags.igualando_honorarios = True
		doc.save(ignore_permissions=True)

class Propuesta(Document):
	def validate(self):
		if self.flags.igualando_honorarios:
			# Solo cambian los honorarios: el personal mantiene su coste/hora (un fee nuevo, sin horas,
			# lleva su tabla de personal a 0)
			if self.is_new():
				self.completar_lineas()
			self.calcular()
			return
		comprobar_no_cerrado(self.proyecto, "modificar su fee estimate")
		self.comprobar_editable()
		self.validar_anio()
		self.validar_importes()
		self.completar_lineas()
		self.calcular()

	def validar_anio(self):
		if not 2000 <= cint(self.anio) <= 2100:
			frappe.throw("El año del fee estimate no es válido.")

	def validar_importes(self):
		for campo in IMPORTES:
			if flt(self.get(campo)) < 0:
				frappe.throw(f"{self.meta.get_label(campo)} no puede ser negativo.")

	def completar_lineas(self):
		"""Rehace la tabla de personal: una fila por posición, en orden fijo, con el coste/hora de esa
		posición en el año del fee (ver coste_hora_del_anio). Así el coste queda congelado hasta la
		próxima vez que se guarde."""
		horas = {l.categoria: cint(l.horas) for l in self.lineas}
		medias = coste_hora_del_anio(self.anio)

		self.set("lineas", [])
		for posicion in POSICIONES:
			h = horas.get(posicion, 0)
			if h < 0:
				frappe.throw(f"Las horas de {posicion} no pueden ser negativas.")
			coste_hora = flt(medias.get(posicion), 2)
			if h and not coste_hora:
				frappe.throw(
					f"No hay coste por hora de {posicion} para {self.anio} ni para {anio_actual()}: no se puede calcular el coste "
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
		"""Los fees de años ya pasados son de solo lectura; los del año en curso y los futuros se editan.
		Con el proyecto aceptado, sus honorarios son el importe de su año: se ponen solos (aquí y en
		igualar_honorarios) y no se cambian a mano."""
		if cint(self.anio) < anio_actual():
			frappe.throw(f"El fee estimate de {self.anio} es de un año ya pasado: es de solo lectura.")
		proyecto = frappe.get_doc("Proyecto", self.proyecto)
		if honorarios_fijos(proyecto.tipo, proyecto.estado):
			self.honorarios = flt(importes_para_fee(proyecto).get(cint(self.anio)), 2)

	