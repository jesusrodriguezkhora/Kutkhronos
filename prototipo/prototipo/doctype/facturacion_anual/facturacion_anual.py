import frappe
from frappe.model.document import Document
from frappe.utils import cint, flt, getdate, nowdate

from prototipo.roles import ROLES_CEO_ADMINISTRACION, tiene_rol

# Proyectos con plan de facturación: los aceptados y los cerrados (se puede cerrar un proyecto con la
# facturación pendiente)
ESTADOS_FACTURABLES = ("Aceptado", "Cerrado")
# Los acuerdos marco no se facturan: se facturan sus contratos basados
TIPO_NO_FACTURABLE = "Acuerdo marco"
MESES = range(1, 13)
# Solo CEO y Administración marcan o desmarcan «Factura emitida». Coordinación edita los importes y ve la
# marca en solo lectura.
ROLES_MARCAN_EMITIDA = ROLES_CEO_ADMINISTRACION


def marca_emitidas():
	return tiene_rol(*ROLES_MARCAN_EMITIDA)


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
		self.validar_permiso_emitidas()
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
		if proyecto.estado not in ESTADOS_FACTURABLES:
			frappe.throw(f"El proyecto {self.proyecto} no está aceptado ni cerrado.")

	def normalizar_meses(self):
		"""Un mes como mucho una vez, entre 1 y 12; fuera los meses automáticos sin importe; en orden."""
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
			m.automatico = 0 if cint(m.emitida) else cint(m.automatico)
			# Un 0 puesto a mano se guarda (ese mes no se quiere facturar: el autorrellenado no lo toca); un
			# 0 automático es un mes vacío
			if m.importe or cint(m.emitida) or not m.automatico:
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
			frappe.throw(f"El plan de facturación de {self.anio} está cerrado: no se puede modificar.")
		for mes, (importe, emitida) in ahora.items():
			importe_antes, emitida_antes = antes.get(mes, (0, 0))
			if emitida and emitida_antes and importe != importe_antes:
				frappe.throw(
					f"{self.proyecto}, mes {mes}: la factura ya está marcada como emitida. Desmárcala para "
					"cambiar el importe."
				)

	def validar_permiso_emitidas(self):
		"""Marcar o desmarcar «Factura emitida» es cosa de CEO y Administración."""
		if frappe.flags.in_patch or marca_emitidas():
			return
		antes = {mes: emitida for mes, (_, emitida) in meses_de(self.get_doc_before_save()).items()}
		ahora = {mes: emitida for mes, (_, emitida) in meses_de(self).items()}
		for mes in MESES:
			if antes.get(mes, 0) != ahora.get(mes, 0):
				frappe.throw(
					f"{self.proyecto}, mes {mes}: solo CEO y Administración pueden marcar o desmarcar «Factura emitida».",
					frappe.PermissionError,
				)

	def validar_emitidas(self):
		for m in self.meses:
			if cint(m.emitida) and not m.importe:
				frappe.throw(f"{self.proyecto}, mes {m.mes}: solo se puede marcar como emitida con importe.")