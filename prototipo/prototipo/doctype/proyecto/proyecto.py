import math
import re
from datetime import timedelta

import frappe
from frappe.model.document import Document
from frappe.model.naming import getseries, make_autoname
from frappe.model.rename_doc import rename_doc as renombrar
from frappe.utils import add_months, cint, flt, fmt_money, getdate, nowdate

from prototipo.api.responsables import responsables_posibles

# Prefijos de los proyectos que se crean sueltos.
# Los contratos basados no tienen prefijo propio: su código deriva del acuerdo marco.
# Los proyectos que ya tienen código CON- lo conservan; los nuevos usan LIC- o CM-.
PREFIJOS = {
	"Licitación": "LIC",
	"Contrato menor": "CM",
	"Acuerdo marco": "AM",
	"Subvención": "SUB",
	"Contrato privado": "CP",
}

# Un proyecto cerrado ya no admite cambios ni horas (imputadas o planificadas), pero sigue contando en
# los históricos e indicadores. Solo CEO y Administración lo pueden reabrir (vuelve a Aceptado).
ESTADO_CERRADO = "Cerrado"
ESTADO_ACEPTADO = "Aceptado"
# Estados de un proyecto ganado: los que cuentan en indicadores, gastos, facturación, etc.
ESTADOS_GANADOS = (ESTADO_ACEPTADO, ESTADO_CERRADO)

# Estados de un contrato basado que consumen presupuesto del acuerdo marco
ESTADOS_COMPUTABLES = ESTADOS_GANADOS

# Estados en los que un acuerdo marco admite contratos basados nuevos (ya ha sido aceptado y sigue abierto)
ESTADOS_ACUERDO_ADMITE_BASADOS = (ESTADO_ACEPTADO,)
# Estados en los que puede estar un acuerdo marco que tiene contratos basados
ESTADOS_ACUERDO_CON_BASADOS = ESTADOS_GANADOS
# Un acuerdo marco solo se cierra cuando todos sus contratos basados están en uno de estos estados
ESTADOS_BASADO_TERMINADO = (ESTADO_CERRADO, "Rechazado")

# Las subvenciones no llevan IVA
TIPO_SUBVENCION = "Subvención"
IVA_SUBVENCION = 0

# Campos que el contrato basado hereda de su acuerdo marco
CAMPOS_HEREDADOS = ("cliente",)

# Campos exclusivos de las subvenciones
CAMPOS_SUBVENCION = ("lider_proyecto", "miembros_consorcio", "subtipo")

# IVA del proyecto para Facturación › Histórico: 21 % de partida y 0 % en Canarias (no lleva impuesto)
IVA_POR_DEFECTO = 21
IVA_CANARIAS = 0

# Para pasar a estos estados, los proyectos de estos tipos necesitan un fee estimate (Propuesta)
# guardado con honorarios
ESTADOS_CON_FEE = ("Aceptado",)
TIPOS_CON_FEE = ("Licitación", "Contrato menor", "Contrato privado", "Contrato basado", "Subvención")

# El código de un proyecto suelto: PREFIJO-AA-NNN (también los antiguos con el año en cuatro cifras)
PATRON_CODIGO = re.compile(r"^[A-Z]+-(\d{2}|\d{4})-\d+$")


def esta_cerrado(proyecto):
	"""¿Está cerrado el proyecto? (en la base de datos)"""
	return bool(proyecto) and frappe.db.get_value("Proyecto", proyecto, "estado") == ESTADO_CERRADO


def proyectos_cerrados(proyectos):
	"""De una lista de códigos, los de proyectos cerrados."""
	proyectos = [p for p in set(proyectos or []) if p]
	if not proyectos:
		return []
	return frappe.get_all("Proyecto", filters={"name": ["in", proyectos], "estado": ESTADO_CERRADO}, pluck="name")


def comprobar_no_cerrado(proyecto, accion="modificar"):
	"""Error claro si el proyecto está cerrado. accion completa la frase: «no se puede {accion}»."""
	if esta_cerrado(proyecto):
		frappe.throw(
			f"El proyecto {proyecto} está cerrado: no se puede {accion}. "
			"Si se cerró por error, CEO o Administración pueden reabrirlo desde el Pipeline."
		)


def anio_del_codigo(codigo, por_defecto=None):
	"""Año (cuatro cifras) que lleva el código de un proyecto suelto: SUB-25-004 -> 2025."""
	m = PATRON_CODIGO.match(codigo or "")
	if not m:
		return por_defecto
	anio = m.group(1)
	return int(anio) if len(anio) == 4 else 2000 + int(anio)


def serie_de(prefijo, anio):
	return f"{prefijo}-{str(anio)[2:]}-"


def proximo_codigo(prefijo, anio):
	"""Código que tendría el próximo proyecto de esa serie, SIN consumir el contador (para avisar antes)."""
	serie = serie_de(prefijo, anio)
	actual = frappe.db.sql("select current from `tabSeries` where name = %s", serie)
	if not actual:
		actual = frappe.db.sql("select current from `tabSeries` where name = %s", f"{prefijo}-{anio}-")
	numero = cint(actual[0][0]) if actual else 0
	while True:
		numero += 1
		codigo = f"{serie}{numero:03d}"
		if not frappe.db.exists("Proyecto", codigo):
			return codigo


def nuevo_codigo(prefijo, anio):
	"""Consume el contador de la serie y devuelve un código libre (salta los que ya existan)."""
	continuar_serie(serie_de(prefijo, anio), f"{prefijo}-{anio}-")
	while True:
		codigo = make_autoname(f"{serie_de(prefijo, anio)}.###")
		if not frappe.db.exists("Proyecto", codigo):
			return codigo


def comprobar_cambio_tipo(doc, tipo_nuevo):
	"""Reglas para cambiar el tipo de un proyecto (y con él su código). Devuelve (prefijo, año) de la
	serie del código nuevo: el año es el del código actual (SUB-25-004 -> LIC-25-0XX)."""
	if tipo_nuevo not in PREFIJOS:
		frappe.throw(f"«{tipo_nuevo}» no es un tipo al que se pueda cambiar un proyecto.")
	if doc.acuerdo_marco or doc.tipo == "Contrato basado":
		frappe.throw("Un contrato basado no puede cambiar de tipo: su código depende del acuerdo marco.")
	if doc.tipo == tipo_nuevo:
		frappe.throw(f"El proyecto ya es de tipo {tipo_nuevo}.")
	if doc.estado == ESTADO_CERRADO:
		frappe.throw(f"El proyecto {doc.name} está cerrado: no se puede cambiar su tipo.")
	if doc.tipo == "Acuerdo marco":
		basados = frappe.db.count("Proyecto", {"acuerdo_marco": doc.name})
		if basados:
			frappe.throw(
				f"No se puede cambiar el tipo de un acuerdo marco con {basados} "
				f"{'contrato basado' if basados == 1 else 'contratos basados'}. Elimínalos antes."
			)
	anio = anio_del_codigo(doc.name) or getdate(doc.fecha_alta or nowdate()).year
	return PREFIJOS[tipo_nuevo], anio


def cambiar_tipo(proyecto, tipo_nuevo):
	"""Cambia el tipo de un proyecto y le da el código de la serie del tipo nuevo, sin borrarlo ni crear
	otro: frappe.rename_doc actualiza todos los Link (horas imputadas y planificadas, facturas, gastos,
	plan de facturación, contratos, vistas…), los comentarios, el historial y los adjuntos. Además se
	renombran los documentos que se llaman como el proyecto (fee estimate y plan de facturación de cada
	año). Todo en una transacción: si algo falla, no queda ningún cambio a medias. Devuelve el código nuevo."""
	doc = frappe.get_doc("Proyecto", proyecto)
	tipo_anterior = doc.tipo
	prefijo, anio = comprobar_cambio_tipo(doc, tipo_nuevo)

	punto = f"cambio_tipo_{frappe.generate_hash(length=8)}"
	frappe.db.savepoint(punto)
	try:
		nuevo = nuevo_codigo(prefijo, anio)
		renombrar(
			"Proyecto", proyecto, nuevo, force=True, ignore_permissions=True, show_alert=False, rebuild_search=False
		)
		# Documentos cuyo nombre lleva el código del proyecto: los fees y los planes de facturación de cada año
		for fee in frappe.get_all("Propuesta", filters={"proyecto": nuevo}, fields=["name", "anio"]):
			if fee.name == f"{proyecto}-{fee.anio}":
				renombrar(
					"Propuesta", fee.name, f"{nuevo}-{fee.anio}",
					force=True, ignore_permissions=True, show_alert=False, rebuild_search=False,
				)
		for plan in frappe.get_all("Facturacion Anual", filters={"proyecto": nuevo}, fields=["name", "anio"]):
			if plan.name == f"{proyecto}-{plan.anio}":
				renombrar(
					"Facturacion Anual", plan.name, f"{nuevo}-{plan.anio}",
					force=True, ignore_permissions=True, show_alert=False, rebuild_search=False,
				)

		doc = frappe.get_doc("Proyecto", nuevo)
		doc.flags.cambiando_tipo = True
		doc.tipo = tipo_nuevo
		anteriores = [c for c in (doc.codigos_anteriores or "").split("\n") if c.strip()]
		doc.codigos_anteriores = "\n".join([*anteriores, proyecto])
		doc.save(ignore_permissions=True)
		doc.add_comment(
			"Info",
			f"Cambio de tipo: {tipo_anterior} → {tipo_nuevo}. El código {proyecto} pasa a ser {nuevo} "
			f"(el código {proyecto} deja de estar vigente).",
		)
	except Exception:
		frappe.db.rollback(save_point=punto)
		raise
	return nuevo


def con_fee_relleno(proyectos, anio=None):
	"""De esos proyectos, los que tienen algún fee estimate relleno (de `anio`, o de cualquier año sin
	él): con horas o costes directos guardados. Los honorarios no cuentan: al aceptar los pone el importe
	de cada año."""
	if not proyectos:
		return set()
	return set(
		frappe.db.sql_list(
			f"""select distinct p.proyecto from `tabPropuesta` p
			where p.proyecto in %(proyectos)s {"and p.anio = %(anio)s" if anio else ""} and (
				p.viajes > 0 or p.otros_costes_directos > 0 or p.subcontratacion > 0
				or exists (
					select 1 from `tabLinea Propuesta` l
					where l.parenttype = 'Propuesta' and l.parent = p.name and l.horas > 0
				)
			)""",
			{"proyectos": tuple(proyectos), "anio": cint(anio)},
		)
	)


def tiene_fee_relleno(proyecto):
	"""¿Tiene el proyecto algún fee estimate relleno, de cualquier año? (ver con_fee_relleno)"""
	return proyecto in con_fee_relleno([proyecto])


def importes_para_fee(proyecto):
	"""{año: importe} de los años que tienen fee estimate: los de su importe por año (de la fecha de
	inicio a la de fin) o, sin fechas, solo el año de alta con todo el importe. `proyecto`: el documento."""
	if proyecto.importes_anuales:
		return {cint(f.anio): flt(f.importe, 2) for f in proyecto.importes_anuales}
	return {getdate(proyecto.fecha_alta or proyecto.creation or nowdate()).year: flt(proyecto.importe, 2)}


def honorarios_fijos(tipo, estado):
	"""En un proyecto aceptado, los honorarios del fee de cada año son el importe de ese año: no se
	cambian a mano (las horas y los costes, sí)."""
	return tipo in TIPOS_CON_FEE and estado in ESTADOS_CON_FEE


def coordinadores_de(proyecto):
	"""Usuarios coordinadores de un proyecto, en orden."""
	return frappe.get_all(
		"Coordinador Proyecto",
		filters={"parent": proyecto, "parenttype": "Proyecto", "parentfield": "coordinadores"},
		pluck="usuario",
		order_by="idx asc",
	)


def proyectos_de_coordinador(usuario):
	"""Códigos de los proyectos en los que el usuario es (uno de los) coordinador(es)."""
	return frappe.get_all(
		"Coordinador Proyecto",
		filters={"usuario": usuario, "parenttype": "Proyecto", "parentfield": "coordinadores"},
		pluck="parent",
		distinct=True,
	)


def calcular_consumido(acuerdo, excluir=None):
	"""Suma el importe de los contratos basados computables de un acuerdo marco."""
	filtros = {"acuerdo_marco": acuerdo, "estado": ["in", ESTADOS_COMPUTABLES]}
	if excluir:
		filtros["name"] = ["!=", excluir]
	importes = frappe.get_all("Proyecto", filters=filtros, pluck="importe")
	return sum(flt(i) for i in importes)


def actualizar_saldo(acuerdo, excluir=None):
	"""Recalcula y guarda el consumido y el disponible de un acuerdo marco."""
	importe = flt(frappe.db.get_value("Proyecto", acuerdo, "importe"))
	consumido = calcular_consumido(acuerdo, excluir)
	frappe.db.set_value(
		"Proyecto",
		acuerdo,
		{"importe_consumido": consumido, "importe_disponible": importe - consumido},
	)


def continuar_serie(nueva, anterior):
	"""Crea el contador de la serie nueva con el valor del de la anterior, si la nueva aún no existe."""
	if frappe.db.sql("select 1 from `tabSeries` where name = %s", nueva):
		return
	actual = frappe.db.sql("select current from `tabSeries` where name = %s", anterior)
	if actual:
		frappe.db.sql("insert into `tabSeries` (name, current) values (%s, %s)", (nueva, actual[0][0]))

CALCULO_POR_DURACION = "Por duración"


def meses_entre(inicio, fin):
	"""Meses de inicio a fin, redondeando siempre al siguiente mes entero (15/01 -> 10/07 = 6;
	01/01/2026 -> 01/01/2027 = 12)."""
	inicio, fin = getdate(inicio), getdate(fin)
	meses = (fin.year - inicio.year) * 12 + fin.month - inicio.month
	if getdate(add_months(inicio, meses)) > fin:
		meses -= 1
	if getdate(add_months(inicio, meses)) < fin:
		meses += 1
	return max(meses, 0)


def a_meses(duracion, unidad):
	"""Duración en meses enteros (1,5 años = 18 meses), redondeando hacia arriba si no sale exacto."""
	meses = flt(duracion) * (12 if unidad == "Años" else 1)
	return math.ceil(meses - 1e-9)


def anios_del_proyecto(inicio, fin):
	"""Años naturales que toca el proyecto. La fecha de fin no cuenta como día trabajado (un
	proyecto de 12 meses del 01/01/2026 al 01/01/2027 es solo de 2026). Sin fechas: []."""
	if not inicio or not fin or getdate(fin) < getdate(inicio):
		return []
	inicio, fin = getdate(inicio), getdate(fin)
	ultimo = fin - timedelta(days=1) if fin > inicio else fin
	return list(range(inicio.year, ultimo.year + 1))


def repartir_importe(importe, anios):
	"""Reparto por defecto: importe / número de años, en céntimos; la diferencia del redondeo va al
	último año, para que la suma sea exactamente el importe. [(año, importe), …]"""
	centimos = round(flt(importe) * 100)
	base = centimos // len(anios)
	resto = centimos - base * len(anios)
	return [(a, (base + (resto if i == len(anios) - 1 else 0)) / 100) for i, a in enumerate(anios)]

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

		if self.tipo == "Acuerdo marco":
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
			if not acuerdo or acuerdo.tipo != "Acuerdo marco":
				frappe.throw(f"{self.acuerdo_marco} no es un acuerdo marco.")
			self.tipo = "Contrato basado"
			for campo in CAMPOS_HEREDADOS:
				self.set(campo, acuerdo.get(campo))

		elif self.tipo == "Contrato basado":
			frappe.throw("Un contrato basado solo puede crearse desde un acuerdo marco.")

		self.nombre = " ".join((self.nombre or "").split()) or None

		if self.tipo != "Subvención":
			for campo in CAMPOS_SUBVENCION:
				self.set(campo, None)

		# Consumido y disponible solo tienen sentido en un acuerdo marco (p. ej., si deja de serlo)
		if self.tipo != "Acuerdo marco":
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
				faltan.append("el donante" if self.tipo == "Subvención" else "el cliente")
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
		if anterior == "Acuerdo marco":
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
		if self.tipo == "Acuerdo marco":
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
		if self.estado != "Rechazado":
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
		# que cambie el importe). Import aquí dentro: propuesta.py ya importa de este módulo.
		if honorarios_fijos(self.tipo, self.estado) and (
			self.has_value_changed("estado") or self.importes_fee_cambiados()
		):
			from prototipo.prototipo.doctype.propuesta.propuesta import (
				igualar_honorarios,
			)

			igualar_honorarios(self.name, importes_para_fee(self))

		if self.tipo == "Acuerdo marco":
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