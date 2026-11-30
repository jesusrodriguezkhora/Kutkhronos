import frappe
from frappe.model.document import Document
from frappe.utils import cint, flt, getdate, nowdate

ESTADO_FACTURABLE = "Aceptado"
# Los acuerdos marco no se facturan: se facturan sus contratos basados
TIPO_NO_FACTURABLE = "Acuerdo marco"
MESES = range(1, 13)


def anio_editable(anio, hoy=None):
	"""El histórico de un año se edita durante ese año, hasta el 31 de enero del siguiente, y en
	cualquier año futuro. Los años anteriores quedan cerrados."""
	hoy = getdate(hoy or nowdate())
	anio = cint(anio)
	return anio >= hoy.year or (anio == hoy.year - 1 and hoy.month == 1)


def meses_de(doc):
	"""{mes: (importe, emitida)} de un documento (vacío si no hay documento)."""
	if not doc:
		return {}
	return {cint(m.mes): (flt(m.importe, 2), cint(m.emitida)) for m in doc.meses}


class FacturacionAnual(Document):
	def validate(self):
		self.validar_proyecto()
		self.normalizar_meses()
		self.validar_anio()
		self.validar_emitidas()

	def validar_proyecto(self):
		"""Un histórico nuevo solo para proyectos aceptados que no sean acuerdos marco. Si el proyecto
		cambia de estado después, lo ya facturado se sigue viendo y editando."""
		if not self.is_new():
			return
		proyecto = frappe.db.get_value("Proyecto", self.proyecto, ["estado", "tipo"], as_dict=True)
		if not proyecto:
			frappe.throw(f"El proyecto {self.proyecto} no existe.")
		if proyecto.tipo == TIPO_NO_FACTURABLE:
			frappe.throw(f"{self.proyecto} es un acuerdo marco: se facturan sus contratos basados.")
		if proyecto.estado != ESTADO_FACTURABLE:
			frappe.throw(f"El proyecto {self.proyecto} no está aceptado.")

	def normalizar_meses(self):
		"""Un mes como mucho una vez, entre 1 y 12; fuera los meses sin importe ni marca; en orden."""
		vistos = set()
		filas = []
		for m in self.meses:
			mes = cint(m.mes)
			if mes not in MESES:
				frappe.throw(f"Mes no válido en {self.proyecto}: {m.mes}.")
			if mes in vistos:
				frappe.throw(f"El mes {mes} está repetido en {self.proyecto} ({self.anio}).")
			vistos.add(mes)
			m.importe = flt(m.importe, 2)
			if m.importe or cint(m.emitida):
				filas.append(m)
		self.set("meses", sorted(filas, key=lambda m: cint(m.mes)))
		for i, m in enumerate(self.meses, start=1):
			m.idx = i

	def validar_anio(self):
		"""Años cerrados: sin cambios. Un mes con la factura emitida no cambia de importe mientras siga
		marcado (para corregirlo, primero se desmarca)."""
		if frappe.flags.in_patch:
			return
		antes = meses_de(self.get_doc_before_save())
		ahora = meses_de(self)
		if antes == ahora:
			return
		if not anio_editable(self.anio):
			frappe.throw(f"El histórico de {self.anio} está cerrado: no se puede modificar.")
		for mes, (importe, emitida) in ahora.items():
			importe_antes, emitida_antes = antes.get(mes, (0, 0))
			if emitida and emitida_antes and importe != importe_antes:
				frappe.throw(
					f"{self.proyecto}, mes {mes}: la factura ya está marcada como emitida. Desmárcala para "
					"cambiar el importe."
				)

	def validar_emitidas(self):
		for m in self.meses:
			if cint(m.emitida) and not m.importe:
				frappe.throw(f"{self.proyecto}, mes {m.mes}: solo se puede marcar como emitida con importe.")