import frappe
from frappe.model.document import Document
from frappe.utils import cint, flt, getdate, nowdate

ESTADO_COBRADA = "Cobrada"
# Proyectos a los que se puede asignar una factura: los aceptados y los cerrados (un proyecto se
# puede cerrar con la facturación todavía pendiente)
ESTADOS_PROYECTO_FACTURABLES = ("Aceptado", "Cerrado")

# Facturación real: las facturas emitidas que siguen vigentes (enviadas o ya cobradas). Las anuladas y
# las abonadas no cuentan. Se suma la base (sin IVA), como el resto de importes de la aplicación.
# No cuentan las anuladas (también las rechazadas en FACe, que el Excel marca así) ni las de estado Abono
# (abonos y rectificativas del Excel). Una rectificativa guardada como Enviada o Cobrada con base negativa
# resta.
ESTADOS_FACTURACION_REAL = ("Enviada", ESTADO_COBRADA)
IVA_POR_DEFECTO = 21

# Campos que se pueden cambiar aunque el año de la factura ya esté cerrado (cobros tardíos y el
# proyecto, para enlazar las facturas antiguas importadas del Excel)
CAMPOS_SIEMPRE_EDITABLES = ("estado", "fecha_pago", "proyecto")
# El resto de campos que rellena el usuario (iva y total se calculan)
CAMPOS_DEL_ANIO = ("numero", "fecha_emision", "cliente", "concepto", "base", "iva_porcentaje")

# Flag con el que prototipo.facturas_excel guarda las facturas del Excel de facturación: son de
# cualquier año, traen el IVA y el total ya calculados (se respetan) y pueden estar cobradas sin
# fecha de pago o con datos que hoy no se aceptarían (se avisa al importarlas, no se bloquean).
FLAG_IMPORTANDO = "importando_facturas"


def facturacion_real(proyectos, anio=None):
	"""Facturación real de unos proyectos, la única fuente del Dashboard, Estado y Plan de facturación:
	{proyecto: {(año, mes): {"importe": base, "facturas": n}}} según la fecha de emisión (no la de cobro),
	sin IVA y solo con ESTADOS_FACTURACION_REAL. Con anio, solo los meses de ese año."""
	resultado = {}
	if not proyectos:
		return resultado
	filtro_anio = "and year(fecha_emision) = %(anio)s" if anio else ""
	for proyecto, a, mes, base, facturas in frappe.db.sql(
		f"""select proyecto, year(fecha_emision), month(fecha_emision), sum(base), count(*)
		from `tabFactura`
		where proyecto in %(proyectos)s and estado in %(estados)s and fecha_emision is not null {filtro_anio}
		group by proyecto, year(fecha_emision), month(fecha_emision)""",
		{"proyectos": tuple(proyectos), "estados": ESTADOS_FACTURACION_REAL, "anio": cint(anio)},
	):
		resultado.setdefault(proyecto, {})[(cint(a), cint(mes))] = {"importe": flt(base, 2), "facturas": cint(facturas)}
	return resultado


def anio_editable(anio, hoy=None):
	"""Las facturas de un año se editan durante ese año y hasta el 31 de enero del siguiente."""
	hoy = getdate(hoy or nowdate())
	anio = int(anio)
	return hoy.year == anio or (hoy.year == anio + 1 and hoy.month == 1)


class Factura(Document):
	def validate(self):
		self.normalizar()
		if frappe.flags.get(FLAG_IMPORTANDO):
			self.validar_numero()
			return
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
		"""IVA y total a partir de la base y el %. Las importadas conservan los del Excel mientras no se
		cambien su base ni su %."""
		if self.importada and not (self.has_value_changed("base") or self.has_value_changed("iva_porcentaje")):
			return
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
		# Negativa en los abonos y las rectificativas
		if not flt(self.base) and not self.importada:
			frappe.throw(f"La base de la factura {self.numero} no puede ser cero.")
		if not 0 <= flt(self.iva_porcentaje) <= 100:
			frappe.throw(f"El IVA de la factura {self.numero} tiene que estar entre 0 % y 100 %.")

	def validar_fecha_pago(self):
		# Las importadas pueden estar cobradas sin fecha de pago (en el Excel no siempre se apuntaba)
		if self.estado == ESTADO_COBRADA and not self.fecha_pago and not self.importada:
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
		if proyecto.estado not in ESTADOS_PROYECTO_FACTURABLES:
			frappe.throw(f"El proyecto {self.proyecto} no está aceptado ni cerrado.")
		# Las importadas traen el cliente escrito como en el Excel ("Ayto Mogán 33"), no el de la lista
		# de clientes: no se puede comparar
		if not self.importada and proyecto.cliente != self.cliente:
			frappe.throw(f"El proyecto {self.proyecto} no es del cliente {self.cliente}.")