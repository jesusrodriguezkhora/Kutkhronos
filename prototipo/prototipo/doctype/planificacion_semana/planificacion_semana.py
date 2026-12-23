import frappe
from frappe.model.document import Document
from frappe.utils import flt, getdate

from prototipo.planificacion.semanas import (
	dias_de_semana,
	es_pasada,
	festivos_de_semana,
	jornada_del_dia,
	plantilla,
)
from prototipo.prototipo.doctype.proyecto.proyecto import proyectos_cerrados
from prototipo.reglas_proyecto import ESTADOS_PLANIFICABLES, TIPO_ACUERDO_MARCO
from prototipo.roles import ROL_ADMINISTRACION, tiene_rol
from prototipo.utilidades import texto_horas

CONCEPTO_PROYECTO = "Proyecto"

# Las vacaciones van por día, son de jornada completa y solo las edita Administración
CONCEPTO_VACACIONES = "Vacaciones"

# Filas fijas de una casilla por persona y semana, como los proyectos; las edita cualquier rol de gestión
CONCEPTOS_SEMANALES = ("Comercial", "Interno", "Formación")

# Todas las filas fijas, en el orden en que salen en la tabla (debajo de los proyectos)
CONCEPTOS = (*CONCEPTOS_SEMANALES, CONCEPTO_VACACIONES)

# Flag con el que prototipo.vacaciones guarda las vacaciones de una solicitud aceptada (por CEO o
# Administración): se guardan aunque la semana esté cerrada o la persona supere su máximo (lo ajusta
# después quien planifica), pero con las mismas reglas de día y jornada completa.
FLAG_VACACIONES_ACEPTADAS = "vacaciones_aceptadas"

# Longitud máxima del comentario de una celda (indicaciones para quien hace el trabajo)
LONGITUD_MAXIMA_COMENTARIO = 500


def clave(asignacion):
	"""Identifica una celda: (concepto, proyecto, empleado, fecha). El proyecto solo en las filas de
	proyecto; la fecha solo en vacaciones, que van por día. Todo lo demás es por semana."""
	proyecto = asignacion.proyecto if asignacion.concepto == CONCEPTO_PROYECTO else None
	fecha = None
	if asignacion.concepto == CONCEPTO_VACACIONES and asignacion.fecha:
		fecha = getdate(asignacion.fecha)
	return (asignacion.concepto, proyecto, asignacion.empleado, fecha)


def celdas(doc):
	"""{(concepto, proyecto, empleado, fecha): horas} de una planificación ({} si no hay documento)."""
	return {clave(a): flt(a.horas) for a in doc.asignaciones} if doc else {}


def planificacion_de(lunes, crear=False):
	"""La Planificacion Semana de una semana. Si aún no existe: None o, con `crear`, una nueva sin guardar."""
	nombre = frappe.db.get_value("Planificacion Semana", {"semana": lunes})
	if nombre:
		return frappe.get_doc("Planificacion Semana", nombre)
	if not crear:
		return None
	doc = frappe.new_doc("Planificacion Semana")
	doc.semana = lunes
	return doc


def recalcular_horas_planificadas(proyectos):
	"""Acumulado de horas planificadas de cada proyecto, en todas las semanas."""
	for proyecto in filter(None, set(proyectos)):
		if not frappe.db.exists("Proyecto", proyecto):
			continue
		total = frappe.db.sql(
			"""select coalesce(sum(horas), 0) from `tabAsignacion Planificacion`
			where parenttype = 'Planificacion Semana' and concepto = %s and proyecto = %s""",
			(CONCEPTO_PROYECTO, proyecto),
		)[0][0]
		frappe.db.set_value("Proyecto", proyecto, "horas_planificadas", flt(total), update_modified=False)


class PlanificacionSemana(Document):
	def validate(self):
		if getdate(self.semana).weekday() != 0:
			frappe.throw("La semana de una planificación debe empezar en lunes.")
		desde_solicitud = frappe.flags.get(FLAG_VACACIONES_ACEPTADAS)
		if es_pasada(self.semana) and not (frappe.flags.in_patch or desde_solicitud):
			frappe.throw("Las semanas pasadas no se pueden modificar.")

		self.normalizar()

		antes = celdas(self.get_doc_before_save())
		ahora = celdas(self)
		# Solo se comprueba lo que cambia: así, dentro de la semana en curso, no bloquean el guardado
		# las celdas de alguien que haya dejado la empresa o de un proyecto que se haya cerrado
		cambiadas = {k for k in set(antes) | set(ahora) if antes.get(k) != ahora.get(k)}

		self.validar_proyectos_cerrados(cambiadas)
		self.validar_proyectos_nuevos()
		self.validar_vacaciones(cambiadas, ahora, desde_solicitud)
		if not desde_solicitud:
			self.validar_plantilla(cambiadas, ahora)

	# --- Fase 1: dejar los datos en forma ---

	def normalizar(self):
		"""Filas de proyecto sin repetir y en orden; celdas en medias horas, sin ceros ni repetidas.
		Un proyecto con horas que no esté en las filas se añade al final."""
		filas = []
		for f in self.proyectos:
			if f.proyecto and f.proyecto not in filas:
				filas.append(f.proyecto)

		dias = set(dias_de_semana(self.semana))
		festivos = set(festivos_de_semana(self.semana))

		valores = {}
		comentarios = {}
		for a in self.asignaciones:
			h = flt(a.horas)
			comentario = (a.comentario or "").strip()
			if comentario:
				if a.concepto == CONCEPTO_VACACIONES:
					frappe.throw("Las vacaciones no llevan comentario.")
				if len(comentario) > LONGITUD_MAXIMA_COMENTARIO:
					frappe.throw(
						f"El comentario de {a.proyecto or a.concepto} ({a.empleado}) supera los "
						f"{LONGITUD_MAXIMA_COMENTARIO} caracteres."
					)
			if h < 0:
				frappe.throw("Las horas no pueden ser negativas.")
			# Las vacaciones valen la jornada diaria, que no tiene por qué ser múltiplo de media hora
			if a.concepto != CONCEPTO_VACACIONES and abs(h * 2 - round(h * 2)) > 1e-9:
				frappe.throw(f"Las horas van en medias horas (0,5 · 1 · 1,5…): {texto_horas(h)} no es válido.")

			if a.concepto == CONCEPTO_PROYECTO:
				if not a.proyecto:
					frappe.throw("Falta el proyecto en una de las horas planificadas.")
				if a.proyecto not in filas:
					filas.append(a.proyecto)
				a.fecha = None
			elif a.concepto == CONCEPTO_VACACIONES:
				# Las vacaciones van por día: de lunes a viernes de esta semana y nunca en festivo
				a.proyecto = None
				if h:
					if not a.fecha:
						frappe.throw(f"Falta el día en las vacaciones de {a.empleado}.")
					if getdate(a.fecha) not in dias:
						frappe.throw(f"Vacaciones de {a.empleado}: el {a.fecha} no es un día de esta semana.")
					if getdate(a.fecha) in festivos:
						frappe.throw(f"Vacaciones de {a.empleado}: el {a.fecha} es festivo.")
			else:
				# Formación, comercial e interno: una casilla por semana
				a.proyecto = None
				a.fecha = None

			if not h:
				if comentario:
					frappe.throw(
						f"{a.proyecto or a.concepto} ({a.empleado}) tiene un comentario: no se pueden dejar sus "
						"horas a 0. Borra antes el comentario."
					)
				continue
			k = clave(a)
			if k in valores:
				frappe.throw(f"Hay horas repetidas para {a.empleado} en {a.proyecto or a.concepto}.")
			valores[k] = h
			if comentario:
				comentarios[k] = comentario

		self.set("proyectos", [{"proyecto": p} for p in filas])
		self.set(
			"asignaciones",
			[
				{"concepto": c, "proyecto": p, "empleado": e, "fecha": f, "horas": h, "comentario": comentarios.get((c, p, e, f))}
				for (c, p, e, f), h in valores.items()
			],
		)

	# --- Fase 2: reglas ---

	def validar_proyectos_cerrados(self, cambiadas):
		"""Un proyecto cerrado no admite horas planificadas nuevas ni cambios en las que tiene."""
		if frappe.flags.in_patch:
			return
		cerrados = sorted(proyectos_cerrados({p for c, p, _, _ in cambiadas if c == CONCEPTO_PROYECTO}))
		if cerrados:
			frappe.throw(
				f"{'El proyecto' if len(cerrados) == 1 else 'Los proyectos'} {', '.join(cerrados)} "
				f"{'está cerrado' if len(cerrados) == 1 else 'están cerrados'}: no se pueden planificar "
				"horas ni cambiar las que ya tiene."
			)

	def validar_proyectos_nuevos(self):
		"""Las filas de proyecto que se añaden: proyectos aceptados, nunca acuerdos marco."""
		antes = self.get_doc_before_save()
		previos = {f.proyecto for f in antes.proyectos} if antes else set()

		for fila in self.proyectos:
			if fila.proyecto in previos:
				continue
			datos = frappe.db.get_value("Proyecto", fila.proyecto, ["tipo", "estado"], as_dict=True)
			if not datos:
				frappe.throw(f"El proyecto {fila.proyecto} no existe.")
			if datos.tipo == TIPO_ACUERDO_MARCO:
				frappe.throw(
					f"{fila.proyecto} es un acuerdo marco: se planifican sus contratos basados, no el acuerdo."
				)
			if datos.estado not in ESTADOS_PLANIFICABLES:
				frappe.throw(
					f"{fila.proyecto} está en estado {datos.estado or 'sin estado'}: solo se pueden "
					f"planificar proyectos {' o '.join(e.lower() for e in ESTADOS_PLANIFICABLES)}."
				)

	def validar_vacaciones(self, cambiadas, ahora, desde_solicitud=False):
		"""Solo Administración cambia las vacaciones en la planificación (las de una solicitud aceptada
		llegan con desde_solicitud), y cada día de vacaciones vale la jornada completa de ese día (la de
		sus datos laborales: p. ej., 8,5 h de lunes a jueves y 6 h el viernes)."""
		dias_afectados = {(e, f) for c, _, e, f in cambiadas if c == CONCEPTO_VACACIONES}
		if not dias_afectados:
			return
		if not (desde_solicitud or tiene_rol(ROL_ADMINISTRACION)):
			frappe.throw("Solo Administración puede modificar las vacaciones.")

		equipo = {e["usuario"]: e for e in plantilla()}
		errores = []
		for empleado, fecha in sorted(dias_afectados):
			h = ahora.get((CONCEPTO_VACACIONES, None, empleado, fecha))
			if not h or empleado not in equipo:
				continue
			jornada = jornada_del_dia(equipo[empleado]["horas_dia"], fecha)
			if abs(h - jornada) > 1e-9:
				errores.append(
					f"{equipo[empleado]['nombre']}: las vacaciones del {fecha.strftime('%d/%m')} deben ser de "
					f"jornada completa ({texto_horas(jornada)} h)."
				)

		if errores:
			frappe.throw("\n".join(errores), title="Vacaciones")

	def validar_plantilla(self, cambiadas, ahora):
		"""Solo se planifican horas a personas de la plantilla (activas y con horas semanales).
		Superar el máximo de la semana sí se permite: puede haber un conflicto entre coordinadores
		mientras se planifica. La tabla lo marca en rojo y, si la semana se cierra sin resolverlo, la
		persona ve todas sus horas planificadas (en la carga no puede pasar de su jornada diaria)."""
		afectados = {e for _, _, e, _ in cambiadas}
		if not afectados:
			return

		en_plantilla = {e["usuario"] for e in plantilla()}
		con_horas = {e for (_, _, e, _), h in ahora.items() if h}
		fuera = sorted((afectados & con_horas) - en_plantilla)
		if fuera:
			frappe.throw(
				"\n".join(f"{e} no está en la plantilla (o no tiene horas semanales)." for e in fuera),
				title="Personas fuera de la plantilla",
			)

	# --- Después de guardar o borrar ---

	def proyectos_con_horas(self, doc):
		return [a.proyecto for a in (doc.asignaciones if doc else []) if a.concepto == CONCEPTO_PROYECTO]

	def on_update(self):
		recalcular_horas_planificadas(
			self.proyectos_con_horas(self) + self.proyectos_con_horas(self.get_doc_before_save())
		)

	def on_trash(self):
		if es_pasada(self.semana) and not frappe.flags.in_patch:
			frappe.throw("Las semanas pasadas no se pueden borrar.")

	def after_delete(self):
		recalcular_horas_planificadas(self.proyectos_con_horas(self))