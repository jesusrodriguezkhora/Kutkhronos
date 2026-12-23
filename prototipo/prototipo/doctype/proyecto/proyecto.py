import frappe
from frappe.model.document import Document
from frappe.model.naming import getseries
from frappe.utils import add_months, cint, flt, fmt_money, getdate, nowdate

from prototipo.api.responsables import responsables_posibles
from prototipo.prototipo.doctype.propuesta.propuesta import igualar_honorarios
from prototipo.proyectos.codigos import PREFIJOS, nuevo_codigo
from prototipo.proyectos.consultas import (
	actualizar_saldo,
	calcular_consumido,
	coordinadores_de,
)
from prototipo.proyectos.fechas import (
	a_meses,
	anios_del_proyecto,
	meses_entre,
	repartir_importe,
)
from prototipo.proyectos.fee import (
	honorarios_fijos,
	importes_para_fee,
	tiene_fee_relleno,
)
from prototipo.reglas_proyecto import (
	ESTADO_ACEPTADO,
	ESTADO_CERRADO,
	ESTADO_RECHAZADO,
	ESTADOS_ACUERDO_ADMITE_BASADOS,
	ESTADOS_ACUERDO_CON_BASADOS,
	ESTADOS_BASADO_TERMINADO,
	ESTADOS_COMPUTABLES,
	ESTADOS_CON_FEE,
	TIPO_ACUERDO_MARCO,
	TIPO_CONTRATO_BASADO,
	TIPO_SUBVENCION,
	TIPOS_CON_FEE,
)

# Las subvenciones no llevan IVA
IVA_SUBVENCION = 0

# Campos que el contrato basado hereda de su acuerdo marco
CAMPOS_HEREDADOS = ("cliente",)

# Campos exclusivos de las subvenciones
CAMPOS_SUBVENCION = ("lider_proyecto", "miembros_consorcio", "subtipo")

# IVA de partida de los proyectos (para Facturación › Plan de facturación) y de las facturas: 21 %.
# 0 % en Canarias (no lleva impuesto)
IVA_POR_DEFECTO = 21
IVA_CANARIAS = 0


class Proyecto(Document):
	# begin: auto-generated types
	# ... (conserva aquí el bloque de tu fichero)
	# end: auto-generated types

	def autoname(self):
		if self.acuerdo_marco:
			# Contrato basado: código del acuerdo + correlativo propio de ese acuerdo
			self.name = f"{self.acuerdo_marco}-{getseries(self.acuerdo_marco + '-', 2)}"
		elif self.tipo in PREFIJOS:
			prefijo = PREFIJOS[self.tipo]
			# Año del código en dos cifras (CON-26-001): el de la fecha de alta, que normalmente es el año
			# actual. En la importación del Excel, el alta es el día de la importación, así que se usa la
			# fecha de inicio (la única fecha de referencia que tenemos de esos proyectos).
			fecha_codigo = self.fecha_alta
			if frappe.flags.importando_proyectos and self.fecha_inicio:
				fecha_codigo = self.fecha_inicio
			anio = getdate(fecha_codigo or nowdate()).year
			# La serie sigue la numeración que ya tuviera ese año con el formato anterior
			# de cuatro cifras (CON-2026-001)
			self.name = nuevo_codigo(prefijo, anio)
		else:
			frappe.throw("Un contrato basado solo puede crearse desde un acuerdo marco.")

	def validate(self):
		self.validar_cerrado()
		self.normalizar()
		self.fijar_iva()
		self.validar_obligatorios()
		self.validar_cambio_tipo()
		self.calcular_duracion()
		self.validar_fechas()
		self.validar_importes_anuales()
		self.validar_coordinadores()
		self.validar_fee_estimate()
		self.validar_motivo_rechazo()
		self.validar_cierre()

		if self.tipo == TIPO_ACUERDO_MARCO:
			self.validar_acuerdo_marco()
		if self.acuerdo_marco:
			self.validar_contrato_basado()

	# --- Fase 0: un proyecto cerrado no se toca ---

	def validar_cerrado(self):
		"""Un proyecto cerrado no admite cambios. La única salida es reabrirlo (vuelve a Aceptado), que
		solo hace prototipo.api.proyectos.reabrir_proyecto (CEO y Administración)."""
		if self.is_new() or frappe.flags.in_patch:
			return
		antes = self.get_doc_before_save()
		if not antes or antes.estado != ESTADO_CERRADO:
			return
		if self.flags.reabriendo and self.estado == ESTADO_ACEPTADO:
			return
		frappe.throw(
			f"El proyecto {self.name} está cerrado: no se puede modificar. "
			"Si se cerró por error, CEO o Administración pueden reabrirlo."
		)

	# --- Fase 1: fijar los valores que se deducen de otros ---

	def normalizar(self):
		if self.acuerdo_marco:
			acuerdo = frappe.db.get_value(
				"Proyecto", self.acuerdo_marco, ["tipo", *CAMPOS_HEREDADOS], as_dict=True
			)
			if not acuerdo or acuerdo.tipo != TIPO_ACUERDO_MARCO:
				frappe.throw(f"{self.acuerdo_marco} no es un acuerdo marco.")
			self.tipo = TIPO_CONTRATO_BASADO
			for campo in CAMPOS_HEREDADOS:
				self.set(campo, acuerdo.get(campo))

		elif self.tipo == TIPO_CONTRATO_BASADO:
			frappe.throw("Un contrato basado solo puede crearse desde un acuerdo marco.")

		self.nombre = " ".join((self.nombre or "").split()) or None

		if self.tipo != TIPO_SUBVENCION:
			for campo in CAMPOS_SUBVENCION:
				self.set(campo, None)

		# Consumido y disponible solo tienen sentido en un acuerdo marco (p. ej., si deja de serlo)
		if self.tipo != TIPO_ACUERDO_MARCO:
			self.importe_consumido = 0
			self.importe_disponible = 0

	def fijar_iva(self):
		"""Las subvenciones van siempre sin IVA (0 %), también si un proyecto pasa a ser subvención. El resto
		parte del 21 % (0 % en Canarias) al crearse, al marcar o desmarcar Canarias y al dejar de ser
		subvención; después se puede cambiar a mano desde el Plan de facturación."""
		if self.tipo == TIPO_SUBVENCION:
			self.iva_porcentaje = IVA_SUBVENCION
			return
		deja_de_ser_subvencion = (
			not self.is_new()
			and self.has_value_changed("tipo")
			and self.get_doc_before_save().tipo == TIPO_SUBVENCION
		)
		if self.is_new() or self.has_value_changed("canarias") or deja_de_ser_subvencion:
			self.iva_porcentaje = IVA_CANARIAS if cint(self.canarias) else IVA_POR_DEFECTO

	def calcular_duracion(self):
		"""Duración y fecha de fin, una calculada a partir de la otra. La fecha de fin manda: con inicio y
		fin, la duración sale de las fechas (meses redondeando al alza, o años con dos decimales); sin
		fin, la fecha de fin sale de la duración (mismo día N meses después)."""
		self.unidad_duracion = self.unidad_duracion or "Meses"
		if flt(self.duracion) < 0:
			frappe.throw("La duración no puede ser negativa.")

		if self.fecha_inicio and self.fecha_fin:
			if getdate(self.fecha_fin) >= getdate(self.fecha_inicio):
				meses = meses_entre(self.fecha_inicio, self.fecha_fin)
				self.duracion = meses if self.unidad_duracion == "Meses" else flt(meses / 12, 2)
			else:
				self.duracion = None  # el error lo da validar_fechas
		elif self.fecha_inicio and flt(self.duracion) > 0:
			self.fecha_fin = add_months(getdate(self.fecha_inicio), a_meses(self.duracion, self.unidad_duracion))

	# --- Fase 2: comprobar las reglas que dependen del usuario ---

	def validar_obligatorios(self):
		"""Nombre, tipo, cliente, estado e importe (0 vale), al crear y al editar. La importación del
		Excel no lo comprueba: las filas incompletas entran igual y se completan a mano después."""
		if frappe.flags.importando_proyectos or frappe.flags.in_patch:
			return

		faltan = []
		if not self.nombre:
			faltan.append("el nombre")
		if not self.tipo:
			faltan.append("el tipo")
		if not self.cliente:
			if self.acuerdo_marco:
				faltan.append(f"el cliente (se hereda del acuerdo marco {self.acuerdo_marco}: complétalo allí)")
			else:
				faltan.append("el donante" if self.tipo == TIPO_SUBVENCION else "el cliente")
		if not self.estado:
			faltan.append("el estado")
		if self.importe is None:
			faltan.append("el importe")

		if faltan:
			lista = faltan[0] if len(faltan) == 1 else f"{', '.join(faltan[:-1])} y {faltan[-1]}"
			frappe.throw(f"Para guardar el proyecto falta {lista}.")

	def validar_cambio_tipo(self):
		"""El tipo de un proyecto suelto se cambia solo con cambiar_tipo (prototipo.proyectos_tipo), que le
		da el código de la serie del tipo nuevo. Un contrato basado no cambia de tipo (lo fija normalizar)
		y un acuerdo marco con contratos basados tampoco puede dejar de serlo."""
		if self.is_new() or not self.has_value_changed("tipo"):
			return
		anterior = self.get_doc_before_save().tipo
		if not (self.flags.cambiando_tipo or frappe.flags.importando_proyectos or frappe.flags.in_patch):
			frappe.throw(
				"Para cambiar el tipo de un proyecto usa «Cambiar tipo»: le da un código nuevo de la serie "
				f"del tipo ({anterior} → {self.tipo})."
			)
		if anterior == TIPO_ACUERDO_MARCO:
			basados = frappe.db.count("Proyecto", {"acuerdo_marco": self.name})
			if basados:
				frappe.throw(
					f"No se puede cambiar el tipo de un acuerdo marco con {basados} "
					f"{'contrato basado' if basados == 1 else 'contratos basados'}. Elimínalos antes."
				)

	def validar_fechas(self):
		# La fecha de alta es solo cuándo se registró en Khronos: un proyecto importado puede haber
		# terminado antes. La regla que importa es entre inicio y fin.
		if self.fecha_fin and self.fecha_inicio and getdate(self.fecha_fin) < getdate(self.fecha_inicio):
			frappe.throw("La fecha de fin no puede ser anterior a la fecha de inicio.")

	def validar_importes_anuales(self):
		"""Una fila por año natural del proyecto. Si llega vacía, se pone el reparto por defecto (el importe
		total a partes iguales). La suma de los años puede no coincidir con el importe total (de más o de
		menos): se permite y la SPA lo avisa al editar. Sin fechas de inicio y fin, no hay filas."""
		anios = anios_del_proyecto(self.fecha_inicio, self.fecha_fin)
		if not anios:
			self.set("importes_anuales", [])
			return
		if not self.importes_anuales:
			self.set("importes_anuales", [{"anio": a, "importe": i} for a, i in repartir_importe(self.importe, anios)])
			return

		por_anio = {}
		for fila in self.importes_anuales:
			anio = cint(fila.anio)
			if anio in por_anio:
				frappe.throw(f"El año {anio} está repetido en el importe por año.")
			if flt(fila.importe) < 0:
				frappe.throw(f"El importe de {anio} no puede ser negativo.")
			por_anio[anio] = flt(fila.importe, 2)

		if sorted(por_anio) != anios:
			frappe.throw(
				f"El importe por año debe tener una fila por cada año del proyecto ({anios[0]} a {anios[-1]})."
			)
		# Ordenadas por año
		self.set("importes_anuales", [{"anio": a, "importe": por_anio[a]} for a in anios])

	def validar_coordinadores(self):
		"""Uno o varios coordinadores, sin repetir. Solo se comprueban los que se añaden: si alguno se da de
		baja más tarde, el proyecto se sigue pudiendo editar sin quitarlo. `responsable` (campo antiguo,
		oculto) queda como el primero de la lista, para lo que todavía lo use."""
		if self.is_new() and self.responsable and not self.coordinadores:
			self.append("coordinadores", {"usuario": self.responsable})

		vistos, filas = set(), []
		for fila in self.coordinadores:
			if not fila.usuario or fila.usuario in vistos:
				continue
			vistos.add(fila.usuario)
			filas.append({"usuario": fila.usuario})
		if len(filas) != len(self.coordinadores):
			self.set("coordinadores", filas)

		antes = set() if self.is_new() else set(coordinadores_de(self.name))
		nuevos = vistos - antes
		if nuevos and not frappe.flags.importando_proyectos and not frappe.flags.in_patch:
			validos = {u.name for u in responsables_posibles()}
			malos = sorted(nuevos - validos)
			if malos:
				frappe.throw(f"No se puede asignar como coordinador a {', '.join(malos)}: debe ser un coordinador o CEO activo.")

		self.responsable = self.coordinadores[0].usuario if self.coordinadores else None

	def validar_cierre(self):
		"""Se cierra un proyecto aceptado (no uno nuevo ni de otro estado). Un acuerdo marco solo se cierra
		cuando todos sus contratos basados están cerrados o rechazados."""
		if self.estado != ESTADO_CERRADO or frappe.flags.importando_proyectos or frappe.flags.in_patch:
			return
		if self.is_new():
			frappe.throw("Un proyecto nuevo no puede crearse cerrado.")
		if not self.has_value_changed("estado"):
			return
		anterior = self.get_doc_before_save().estado
		if anterior != ESTADO_ACEPTADO:
			frappe.throw(f"Solo se puede cerrar un proyecto aceptado (este está en {anterior or 'sin estado'}).")
		if self.tipo == TIPO_ACUERDO_MARCO:
			abiertos = frappe.get_all(
				"Proyecto",
				filters={"acuerdo_marco": self.name, "estado": ["not in", ESTADOS_BASADO_TERMINADO]},
				pluck="name",
			)
			if abiertos:
				frappe.throw(
					"Antes de cerrar el acuerdo marco hay que cerrar o rechazar sus contratos basados: "
					f"{', '.join(abiertos)}."
				)

	def validar_fee_estimate(self):
		"""Para pasar a aceptado hace falta un fee estimate relleno en al menos un año (con horas o costes,
		ver tiene_fee_relleno) y un importe mayor que 0: al aceptar, los honorarios del fee de cada año
		pasan a ser el importe de ese año (ver on_update). Por lo mismo, un proyecto aceptado no puede
		quedarse con importe 0.
		Solo se comprueba al cambiar de estado o de importe: los proyectos que ya estaban así (p. ej.,
		migrados) se siguen pudiendo editar. La importación de proyectos se salta la regla."""
		if frappe.flags.importando_proyectos:
			return
		if self.tipo not in TIPOS_CON_FEE or self.estado not in ESTADOS_CON_FEE:
			return
		if not self.is_new() and not self.has_value_changed("estado") and not self.has_value_changed("importe"):
			return
		if self.is_new():
			frappe.throw(
				f"Un proyecto nuevo no puede crearse en estado {self.estado}: primero guárdalo como "
				"oportunidad y prepara su fee estimate."
			)
		if flt(self.importe) <= 0:
			frappe.throw(
				f"Un proyecto en estado {self.estado} necesita un importe mayor que 0: es el valor de los "
				"honorarios de su fee estimate."
			)
		if self.has_value_changed("estado") and not tiene_fee_relleno(self.name):
			frappe.throw(
				f"Para pasar a {self.estado} hace falta un fee estimate con horas o costes en al menos un "
				"año. Prepáralo en la pestaña Fee Estimate y guarda."
			)

	def validar_motivo_rechazo(self):
		"""Al pasar a Rechazado hace falta un motivo; si sale de Rechazado, el motivo se borra.
		Los que ya estaban rechazados sin motivo (p. ej. migrados) se siguen pudiendo editar, y la
		importación del Excel no lo exige."""
		if self.estado != ESTADO_RECHAZADO:
			self.motivo_rechazo = None
			return

		self.motivo_rechazo = (self.motivo_rechazo or "").strip() or None
		if frappe.flags.importando_proyectos or self.motivo_rechazo:
			return
		pasa_a_rechazado = self.is_new() or self.has_value_changed("estado")
		borra_el_motivo = not self.is_new() and self.has_value_changed("motivo_rechazo")
		if pasa_a_rechazado or borra_el_motivo:
			frappe.throw("Indica el motivo de rechazo del proyecto.")

	def validar_acuerdo_marco(self):
		if flt(self.importe) <= 0:
			frappe.throw("Un acuerdo marco debe tener un importe inicial mayor que cero.")

		consumido = 0 if self.is_new() else calcular_consumido(self.name)
		if consumido > flt(self.importe):
			frappe.throw(
				f"El importe no puede ser menor que lo ya consumido por sus contratos basados "
				f"({fmt_money(consumido, currency='EUR')})."
			)
		self.importe_consumido = consumido
		self.importe_disponible = flt(self.importe) - consumido

		if (
			not self.is_new()
			and self.has_value_changed("estado")
			and self.estado not in ESTADOS_ACUERDO_CON_BASADOS
		):
			basados = frappe.db.count("Proyecto", {"acuerdo_marco": self.name})
			if basados:
				frappe.throw(
					f"No se puede pasar a {self.estado or 'sin estado'} un acuerdo marco con "
					f"{basados} {'contrato basado' if basados == 1 else 'contratos basados'}."
				)

	def validar_contrato_basado(self):
		if self.is_new():
			estado_acuerdo = frappe.db.get_value("Proyecto", self.acuerdo_marco, "estado")
			if estado_acuerdo not in ESTADOS_ACUERDO_ADMITE_BASADOS:
				frappe.throw(
					"Solo se pueden añadir contratos basados a un acuerdo marco aceptado "
					f"(este está en {estado_acuerdo or 'sin estado'})."
				)
	
		if self.estado in ESTADOS_COMPUTABLES:
			importe_acuerdo = flt(frappe.db.get_value("Proyecto", self.acuerdo_marco, "importe"))
			disponible = importe_acuerdo - calcular_consumido(self.acuerdo_marco, excluir=self.name)
			if flt(self.importe) > disponible:
				frappe.throw(
					f"El importe supera el saldo disponible del acuerdo marco "
					f"({fmt_money(disponible, currency='EUR')})."
				)

	# --- Después de guardar o borrar ---

	def on_update(self):
		if self.acuerdo_marco:
			actualizar_saldo(self.acuerdo_marco)

		# Aceptado: los honorarios del fee de cada año son el importe de ese año (al aceptarlo y cada vez
		# que cambie el importe)
		if honorarios_fijos(self.tipo, self.estado) and (
			self.has_value_changed("estado") or self.importes_fee_cambiados()
		):
			igualar_honorarios(self.name, importes_para_fee(self))

		if self.tipo == TIPO_ACUERDO_MARCO:
			self.propagar_a_contratos_basados()

	def importes_fee_cambiados(self):
		"""¿Ha cambiado el importe de algún año con fee (importe total o importe por año)?"""
		antes = self.get_doc_before_save()
		return not antes or importes_para_fee(antes) != importes_para_fee(self)

	def on_trash(self):
		if self.estado == ESTADO_CERRADO:
			frappe.throw(f"El proyecto {self.name} está cerrado: no se puede eliminar.")
		if self.acuerdo_marco:
			actualizar_saldo(self.acuerdo_marco, excluir=self.name)
		# Los fees (uno por año) son parte del proyecto: se borran con él
		for fee in frappe.get_all("Propuesta", filters={"proyecto": self.name}, pluck="name"):
			frappe.delete_doc("Propuesta", fee, ignore_permissions=True)

	def propagar_a_contratos_basados(self):
		"""Copia el cliente del acuerdo a sus contratos basados si han cambiado."""
		cambios = {c: self.get(c) for c in CAMPOS_HEREDADOS if self.has_value_changed(c)}
		if not cambios:
			return
		for nombre in frappe.get_all("Proyecto", filters={"acuerdo_marco": self.name}, pluck="name"):
			frappe.db.set_value("Proyecto", nombre, cambios)