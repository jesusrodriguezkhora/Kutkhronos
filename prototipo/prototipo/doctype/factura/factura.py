import frappe
from frappe.model.document import Document
from frappe.utils import flt, getdate, nowdate

ESTADO_COBRADA = "Cobrada"
ESTADO_PROYECTO_FACTURABLE = "Aceptado"

# Facturación real: las facturas emitidas que siguen vigentes (enviadas o ya cobradas). Las anuladas y
# las abonadas no cuentan. Se suma la base (sin IVA), como el resto de importes de la aplicación.
ESTADOS_FACTURACION_REAL = ("Enviada", ESTADO_COBRADA)
IVA_POR_DEFECTO = 21

# Campos que se pueden cambiar aunque el año de la factura ya esté cerrado (cobros tardíos)
CAMPOS_SIEMPRE_EDITABLES = ("estado", "fecha_pago")
# El resto de campos que rellena el usuario (iva y total se calculan)
CAMPOS_DEL_ANIO = ("numero", "fecha_emision", "cliente", "proyecto", "concepto", "base", "iva_porcentaje")


def anio_editable(anio, hoy=None):
	"""Las facturas de un año se editan durante ese año y hasta el 31 de enero del siguiente."""
	hoy = getdate(hoy or nowdate())
	anio = int(anio)
	return hoy.year == anio or (hoy.year == anio + 1 and hoy.month == 1)


class Factura(Document):
	def validate(self):
		self.normalizar()
		self.calcular_importes()
		self.validar_anio()
		self.validar_numero()
		self.validar_importes()
		self.validar_fecha_pago()
		self.validar_proyecto()

	# --- Fase 1: limpiar y calcular ---

	def normalizar(self):
		self.numero = (self.numero or "").strip()
		self.cliente = (self.cliente or "").strip()
		self.concepto = (self.concepto or "").strip()
		if self.iva_porcentaje is None:
			self.iva_porcentaje = IVA_POR_DEFECTO

	def calcular_importes(self):
		self.iva = flt(flt(self.base) * flt(self.iva_porcentaje) / 100, 2)
		self.total = flt(flt(self.base) + self.iva, 2)

	# --- Fase 2: reglas ---

	def validar_anio(self):
		"""Una factura nueva, o un cambio de su fecha de emisión, solo puede caer en un año editable.
		En una factura de un año cerrado solo se pueden cambiar el estado y la fecha de pago."""
		if frappe.flags.in_patch:
			return

		anio = getdate(self.fecha_emision).year
		antes = self.get_doc_before_save()

		if not antes:
			if not anio_editable(anio):
				frappe.throw(f"No se pueden crear facturas con fecha de emisión en {anio}: ese año no es editable.")
			return

		anio_antes = getdate(antes.fecha_emision).year
		if anio_editable(anio_antes):
			if anio != anio_antes and not anio_editable(anio):
				frappe.throw(f"La fecha de emisión no puede pasar a {anio}: ese año no es editable.")
			return

		cambiados = [c for c in CAMPOS_DEL_ANIO if self.has_value_changed(c)]
		if cambiados:
			frappe.throw(
				f"La factura {antes.numero} es de {anio_antes}, un año ya cerrado: solo se pueden cambiar "
				"su estado y su fecha de pago."
			)

	def validar_numero(self):
		if frappe.db.exists("Factura", {"numero": self.numero, "name": ["!=", self.name]}):
			frappe.throw(f"Ya existe una factura con el número {self.numero}.")

	def validar_importes(self):
		if flt(self.base) <= 0:
			frappe.throw(f"La base de la factura {self.numero} tiene que ser mayor que cero.")
		if not 0 <= flt(self.iva_porcentaje) <= 100:
			frappe.throw(f"El IVA de la factura {self.numero} tiene que estar entre 0 % y 100 %.")

	def validar_fecha_pago(self):
		if self.estado == ESTADO_COBRADA and not self.fecha_pago:
			frappe.throw(f"La factura {self.numero} está cobrada: indica su fecha de pago.")
		if self.fecha_pago and getdate(self.fecha_pago) < getdate(self.fecha_emision):
			frappe.throw(f"La fecha de pago de la factura {self.numero} no puede ser anterior a su emisión.")

	def validar_proyecto(self):
		"""Al elegir proyecto (o cambiar el cliente con uno elegido): aceptado y del mismo cliente. Si el
		proyecto cambia de estado después, la factura se sigue pudiendo guardar."""
		if not self.proyecto:
			return
		if not (self.is_new() or self.has_value_changed("proyecto") or self.has_value_changed("cliente")):
			return

		proyecto = frappe.db.get_value("Proyecto", self.proyecto, ["estado", "cliente"], as_dict=True)
		if not proyecto:
			frappe.throw(f"El proyecto {self.proyecto} no existe.")
		if proyecto.estado != ESTADO_PROYECTO_FACTURABLE:
			frappe.throw(f"El proyecto {self.proyecto} no está aceptado.")
		if proyecto.cliente != self.cliente:
			frappe.throw(f"El proyecto {self.proyecto} no es del cliente {self.cliente}.")