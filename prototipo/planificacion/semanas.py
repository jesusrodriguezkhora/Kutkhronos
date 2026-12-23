"""Semanas, festivos y plantilla: lo que comparten el controlador de Planificacion Semana y la API."""
import calendar
from datetime import date, timedelta

import frappe
from frappe.utils import cint, flt, getdate, today

from prototipo.planificacion.festivos import festivos_entre
from prototipo.roles import ROL_COORDINADOR, ROL_EMPLEADO

# Quién aparece en la planificación: cuentas activas con estos roles y horas semanales definidas
ROLES_PLANTILLA = (ROL_EMPLEADO, ROL_COORDINADOR)

# La semana de trabajo va de lunes a viernes
DIAS_SEMANA = 5


def lunes_de(fecha):
	fecha = getdate(fecha)
	return fecha - timedelta(days=fecha.weekday())


def lunes_entre(inicio, fin):
	"""Lunes de las semanas que empiezan entre dos fechas (ambas incluidas): una semana es del mes (y
	del año) de su lunes."""
	lunes = inicio + timedelta(days=(7 - inicio.weekday()) % 7)
	resultado = []
	while lunes <= fin:
		resultado.append(lunes)
		lunes += timedelta(days=7)
	return resultado


def limites_periodo(anio, mes=None):
	"""(primer día, último día) de un mes o, sin mes, de un año. Error si el periodo no es válido."""
	anio, mes = cint(anio), cint(mes) or None
	if not 2000 <= anio <= 2100 or (mes is not None and not 1 <= mes <= 12):
		frappe.throw("Periodo no válido.")
	if mes:
		return date(anio, mes, 1), date(anio, mes, calendar.monthrange(anio, mes)[1])
	return date(anio, 1, 1), date(anio, 12, 31)


def lunes_del_mes(anio, mes):
	"""Lunes de las semanas de un mes (las que tienen su lunes en él)."""
	if not 1 <= cint(mes) <= 12:
		frappe.throw("Mes no válido.")
	return lunes_entre(*limites_periodo(anio, mes))


def es_pasada(semana):
	"""Una semana se cierra (solo lectura) el martes a las 00:00 de esa misma semana: solo se puede
	editar hasta el final de su lunes."""
	return getdate(semana) < getdate(today())


def dias_de_semana(lunes):
	"""Los cinco días (lunes a viernes) de la semana que empieza en `lunes`."""
	lunes = getdate(lunes)
	return [lunes + timedelta(days=i) for i in range(DIAS_SEMANA)]


def festivos_de_semana(lunes):
	dias = dias_de_semana(lunes)
	return sorted(festivos_entre(dias[0], dias[-1]))


def dias_laborables(lunes):
	return DIAS_SEMANA - len(festivos_de_semana(lunes))


def indices_laborables(lunes, festivos=None):
	"""Posición (0 = lunes … 4 = viernes) de los días de la semana que no son festivo.
	`festivos`: conjunto de fechas ya leído, para no consultarlo otra vez."""
	if festivos is None:
		festivos = set(festivos_de_semana(lunes))
	return [i for i, d in enumerate(dias_de_semana(lunes)) if d not in festivos]


# --- Jornada de cada día -------------------------------------------------------

# Campos de Datos Laborales con las horas de cada día, de lunes a viernes
CAMPOS_DIAS = ("horas_lunes", "horas_martes", "horas_miercoles", "horas_jueves", "horas_viernes")

# Reparto habitual de las 40 horas: 8,5 h de lunes a jueves y 6 h el viernes
REPARTO_40 = (8.5, 8.5, 8.5, 8.5, 6.0)


def reparto_por_defecto(horas_semanales):
	"""Horas de cada día (lunes a viernes) que se proponen para unas horas semanales: el reparto
	habitual con 40 h y, con cualquier otra cifra, lo mismo cada día (25 h -> 5 h al día). Lo que no
	cuadre al redondear va al viernes, para que la suma sea siempre la semanal."""
	h = flt(horas_semanales)
	if h <= 0:
		return [0.0] * DIAS_SEMANA
	if abs(h - 40) < 1e-9:
		return list(REPARTO_40)
	cada_dia = flt(h / DIAS_SEMANA, 2)
	return [cada_dia] * (DIAS_SEMANA - 1) + [flt(h - cada_dia * (DIAS_SEMANA - 1), 2)]


def horas_por_dia(datos):
	"""[lunes, …, viernes] de unos Datos Laborales (o un dict con sus campos). Si no tiene ningún día
	puesto, el reparto por defecto de sus horas semanales."""
	dias = [flt(datos.get(c)) for c in CAMPOS_DIAS]
	return dias if any(dias) else reparto_por_defecto(datos.get("horas_semanales"))


def horas_maximas(horas_dia, laborables):
	"""Lo máximo que se puede planificar a una persona en una semana: la suma de las horas de sus días
	laborables (`laborables`: posiciones 0-4, ver indices_laborables)."""
	return sum(flt(horas_dia[i]) for i in laborables)


def jornada_del_dia(horas_dia, fecha):
	"""Horas de trabajo de una persona en una fecha (0 en fin de semana)."""
	dia = getdate(fecha).weekday()
	return flt(horas_dia[dia]) if dia < DIAS_SEMANA else 0.0


def plantilla():
	"""Empleados y coordinadores activos con horas semanales:
	[{usuario, nombre, horas_semanales, horas_dia (lunes a viernes)}],
	ordenados por nombre."""
	usuarios = frappe.get_all(
		"Has Role",
		filters={"role": ["in", ROLES_PLANTILLA], "parenttype": "User"},
		pluck="parent",
		distinct=True,
	)
	if not usuarios:
		return []

	activos = {
		u.name: u.full_name
		for u in frappe.get_all("User", filters={"name": ["in", usuarios], "enabled": 1}, fields=["name", "full_name"])
	}
	if not activos:
		return []

	equipo = [
		{
			"usuario": d.usuario,
			"nombre": activos[d.usuario] or d.usuario,
			"horas_semanales": flt(d.horas_semanales),
			"horas_dia": horas_por_dia(d),
		}
		for d in frappe.get_all(
			"Datos Laborales",
			filters={"usuario": ["in", list(activos)], "horas_semanales": [">", 0]},
			fields=["usuario", "horas_semanales", *CAMPOS_DIAS],
		)
	]
	return sorted(equipo, key=lambda e: e["nombre"].lower())