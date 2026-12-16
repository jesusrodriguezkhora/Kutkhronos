import frappe
from frappe.model.document import Document
from frappe.utils import flt, getdate

from prototipo.gastos import coste_actual
from prototipo.imputacion.reglas import (
	CONCEPTO_PROYECTO,
	dias_editables,
	es_imputable,
	jornada_de,
	planificado_de,
)
from prototipo.planificacion.semanas import dias_de_semana, jornada_del_dia
from prototipo.prototipo.doctype.proyecto.proyecto import proyectos_cerrados

# Campos de Teletrabajo Anual, en el orden de WEEKDAY() de MariaDB (0 = lunes)
CAMPOS_DIA = ("lunes", "martes", "miercoles", "jueves", "viernes")


def clave(linea):
	"""Identifica una celda: (concepto, proyecto, fecha). El proyecto solo en las filas de proyecto."""
	proyecto = linea.proyecto if linea.concepto == CONCEPTO_PROYECTO else None
	return (linea.concepto, proyecto, getdate(linea.fecha) if linea.fecha else None)


def celdas(doc):
	"""{(concepto, proyecto, fecha): horas} de una imputación ({} si no hay documento)."""
	return {clave(l): flt(l.horas) for l in doc.lineas} if doc else {}


def horas(valor):
	"""12.0 -> "12", 7.5 -> "7,5" (para los mensajes)."""
	return f"{flt(valor):g}".replace(".", ",")


def dia(fecha):
	return fecha.strftime("%d/%m")


def recalcular_horas_imputadas(proyectos):
	"""Acumulado de horas imputadas de cada proyecto, en todas las semanas y personas."""
	for proyecto in filter(None, set(proyectos)):
		if not frappe.db.exists("Proyecto", proyecto):
			continue
		total = frappe.db.sql(
			"""select coalesce(sum(horas), 0) from `tabLinea Imputacion`
			where parenttype = 'Imputacion Semana' and concepto = %s and proyecto = %s""",
			(CONCEPTO_PROYECTO, proyecto),
		)[0][0]
		frappe.db.set_value("Proyecto", proyecto, "horas_imputadas", flt(total), update_modified=False)


def recalcular_teletrabajo(empleado, anios):
	"""Días teletrabajados de una persona por día de la semana, en cada año indicado. Un día cuenta
	en el año de su fecha."""
	for anio in set(anios):
		conteo = dict(
			frappe.db.sql(
				"""select weekday(t.fecha), count(*) from `tabTeletrabajo Imputacion` t
				join `tabImputacion Semana` i on i.name = t.parent
				where t.parenttype = 'Imputacion Semana' and i.empleado = %s and year(t.fecha) = %s
				group by weekday(t.fecha)""",
				(empleado, anio),
			)
		)
		valores = {campo: int(conteo.get(i, 0)) for i, campo in enumerate(CAMPOS_DIA)}

		nombre = f"TEL-{anio}-{empleado}"
		if frappe.db.exists("Teletrabajo Anual", nombre):
			doc = frappe.get_doc("Teletrabajo Anual", nombre)
		else:
			doc = frappe.new_doc("Teletrabajo Anual")
			doc.empleado = empleado
			doc.anio = anio
		doc.update({**valores, "total": sum(valores.values())})
		doc.save(ignore_permissions=True)


class ImputacionSemana(Document):
	def autoname(self):
		# Una imputación por persona y semana: el nombre ya lo garantiza
		self.name = f"IMP-{getdate(self.semana)}-{self.empleado}"

	def validate(self):
		if getdate(self.semana).weekday() != 0:
			frappe.throw("La semana de una imputación debe empezar en lunes.")

		self.normalizar()

		antes = self.get_doc_before_save()
		ahora = celdas(self)
		previas = celdas(antes)
		cambiadas = {k for k in set(previas) | set(ahora) if previas.get(k) != ahora.get(k)}
		# Días tocados: los de las horas que cambian. El teletrabajo ya no se marca desde la SPA: los
		# días marcados antes se conservan (histórico) y no se validan.
		dias_cambiados = {f for _, _, f in cambiadas}

		if frappe.flags.in_patch:
			return
		self.validar_dias_editables(dias_cambiados)
		self.validar_proyectos(cambiadas, ahora)
		self.validar_jornada(dias_cambiados, ahora)
	# --- Fase 1: dejar los datos en forma ---

	def normalizar(self):
		"""Horas en medias horas, de lunes a viernes de esta semana, sin ceros ni repetidas; teletrabajo
		sin días repetidos. Todo ordenado."""
		dias = set(dias_de_semana(self.semana))

		valores = {}
		for l in self.lineas:
			h = flt(l.horas)
			if h < 0:
				frappe.throw("Las horas no pueden ser negativas.")
			if abs(h * 2 - round(h * 2)) > 1e-9:
				frappe.throw(f"Las horas van en medias horas (0,5 · 1 · 1,5…): {horas(h)} no es válido.")
			if l.concepto == CONCEPTO_PROYECTO and not l.proyecto:
				frappe.throw("Falta el proyecto en una de las horas imputadas.")
			if not l.fecha or getdate(l.fecha) not in dias:
				frappe.throw(f"{l.proyecto or l.concepto}: el día {l.fecha or '(vacío)'} no es de esta semana.")
			if not h:
				continue
			k = clave(l)
			if k in valores:
				frappe.throw(f"Hay horas repetidas en {l.proyecto or l.concepto} el {dia(k[2])}.")
			valores[k] = h

		teletrabajo = set()
		for t in self.teletrabajo:
			if not t.fecha or getdate(t.fecha) not in dias:
				frappe.throw(f"El día de teletrabajo {t.fecha or '(vacío)'} no es de esta semana.")
			teletrabajo.add(getdate(t.fecha))

		# Coste congelado: cada celda guarda la posición de la persona y el coste/hora de esa posición en el
		# año de la fecha de la celda (Recursos › Empleados › Coste hora), del momento en que se cargó por
		# primera vez. Si después cambian la posición o el coste, no se recalcula.
		# Igual con el estado del proyecto: así una propuesta sigue contando como tal aunque después
		# se acepte o se rechace (KPI "propuestas" del dashboard de los empleados).
		antes = self.get_doc_before_save()
		congelado = {
			clave(l): (l.posicion, flt(l.coste_hora), l.estado_proyecto) for l in (antes.lineas if antes else [])
		}
		costes_por_anio = {}

		def actual(fecha):
			anio = getdate(fecha).year
			if anio not in costes_por_anio:
				costes_por_anio[anio] = coste_actual(self.empleado, anio)
			return costes_por_anio[anio]
		proyectos = [p for c, p, _ in valores if c == CONCEPTO_PROYECTO]
		estados = dict(
			frappe.get_all("Proyecto", filters={"name": ["in", proyectos or [""]]}, fields=["name", "estado"], as_list=True)
		)

		lineas = []
		for (c, p, f), h in sorted(valores.items(), key=lambda x: (x[0][2], x[0][0], x[0][1] or "")):
			# Las líneas anteriores al campo estado_proyecto no lo tienen (entonces solo se imputaba a
			# proyectos aceptados): se quedan sin él
			if (c, p, f) in congelado:
				posicion, coste_hora, estado_proyecto = congelado[(c, p, f)]
			else:
				posicion, coste_hora = actual(f)
				estado_proyecto = estados.get(p) if c == CONCEPTO_PROYECTO else None
			lineas.append(
				{
					"concepto": c,
					"proyecto": p,
					"fecha": f,
					"horas": h,
					"posicion": posicion,
					"coste_hora": coste_hora,
					"estado_proyecto": estado_proyecto,
				}
			)
		self.set("lineas", lineas)
		self.set("teletrabajo", [{"fecha": f} for f in sorted(teletrabajo)])

	# --- Fase 2: reglas (solo sobre lo que cambia) ---

	def validar_dias_editables(self, dias_cambiados):
		bloqueados = sorted(dias_cambiados - dias_editables(self.empleado, self.semana))
		if bloqueados:
			frappe.throw(
				f"No se puede imputar el {', '.join(dia(d) for d in bloqueados)}. Solo se imputan días que ya "
				"han llegado, de semanas sin cerrar (hasta el martes siguiente a las 00:00), que no sean "
				"festivo ni vacaciones."
			)

	def validar_proyectos(self, cambiadas, ahora):
		"""Los proyectos con horas nuevas o cambiadas: los planificados para esta persona esta semana o
		cualquier proyecto aceptado o en propuesta que no sea acuerdo marco."""
		# Un proyecto cerrado no admite horas nuevas ni cambios en las que ya tiene (tampoco borrarlas)
		tocados = {p for c, p, f in cambiadas if c == CONCEPTO_PROYECTO}
		cerrados = sorted(proyectos_cerrados(tocados))
		if cerrados:
			frappe.throw(
				f"{'El proyecto' if len(cerrados) == 1 else 'Los proyectos'} {', '.join(cerrados)} "
				f"{'está cerrado' if len(cerrados) == 1 else 'están cerrados'}: no se pueden imputar horas "
				"ni cambiar las que ya tiene."
			)

		planificados = planificado_de(self.empleado, self.semana)["proyectos"]
		proyectos = {p for c, p, f in cambiadas if c == CONCEPTO_PROYECTO and ahora.get((c, p, f))}
		for proyecto in sorted(proyectos):
			if proyecto not in planificados and not es_imputable(proyecto):
				frappe.throw(
					f"No se pueden imputar horas a {proyecto}: no está planificado para ti esta semana "
					"y no está aceptado ni en propuesta."
				)

	def validar_jornada(self, dias_cambiados, ahora):
		"""Cada día, como mucho la jornada de contrato de ese día, sumando todas las filas. Sin
		excepciones: aunque le hayan planificado más horas (un conflicto entre coordinadores), nadie
		carga más que su jornada."""
		if not dias_cambiados:
			return
		horas_dia = jornada_de(self.empleado)
		if horas_dia is None:
			frappe.throw(
				"No tienes una jornada definida en tus datos laborales. Habla con Administración para poder "
				"cargar horas."
			)

		por_dia = {}
		for (_, _, fecha), h in ahora.items():
			por_dia[fecha] = por_dia.get(fecha, 0) + h
		excedidos = [
			f for f in sorted(dias_cambiados) if por_dia.get(f, 0) > jornada_del_dia(horas_dia, f) + 1e-9
		]
		if excedidos:
			lineas = [
				f"El {dia(f)} suma {horas(por_dia[f])} h: tu jornada ese día es de {horas(jornada_del_dia(horas_dia, f))} h."
				for f in excedidos
			]
			lineas.append("Si tienes más horas planificadas, consulta con tu coordinador cuáles cargar.")
			frappe.throw("\n".join(lineas), title="Por encima de tu jornada")

	# --- Después de guardar o borrar ---

	def proyectos_con_horas(self, doc):
		return [l.proyecto for l in (doc.lineas if doc else []) if l.concepto == CONCEPTO_PROYECTO]

	def anios(self):
		return {d.year for d in dias_de_semana(self.semana)}

	def on_update(self):
		recalcular_horas_imputadas(
			self.proyectos_con_horas(self) + self.proyectos_con_horas(self.get_doc_before_save())
		)
		recalcular_teletrabajo(self.empleado, self.anios())

	def after_delete(self):
		recalcular_horas_imputadas(self.proyectos_con_horas(self))
		recalcular_teletrabajo(self.empleado, self.anios())