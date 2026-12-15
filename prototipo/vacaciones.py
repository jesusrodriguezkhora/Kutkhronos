"""Vacaciones: días de cada persona, atrasados, solicitudes y su paso a la planificación.

- Tienen vacaciones todas las cuentas activas de empleado o de coordinación (personas()).
- El saldo se cuenta desde ANIO_INICIO: cada persona tiene al año los días de vacaciones de sus datos laborales (los que se
  ponen al darla de alta en Recursos > Empleados; CUPO_ANUAL si no tiene). Para un año concreto se
  pueden cambiar con un Cupo Vacaciones (desde el Desk).
- Lo que sobra de un año se puede gastar hasta el 31 de enero del siguiente. Los días de enero gastan
  primero esos atrasados y después los del año nuevo.
- Días acumulados (Datos Laborales, dias_acumulados): días de años anteriores que una persona aún
  tiene. Se suman al saldo, no caducan y se gastan antes que los del año (después de los atrasados).
- 2026 es el año de transición (ANIO_TRANSICION): el cómputo empezó en diciembre de 2026 y los días de
  2026 de cada uno son los que le quedaban entonces (Datos Laborales, vacaciones_2026, temporal; 0 si
  no se ha puesto). Lo que sobre de 2026 no caduca en enero: pasa a los acumulados. Ese año no tiene
  regla de ventanas.
- Las vacaciones aceptadas son las de la planificación (fila Vacaciones de Planificacion Semana): las
  de las solicitudes aceptadas y las que Administración pone a mano allí. Así la carga de horas y los
  máximos de la planificación siguen funcionando igual que siempre. Quien no tiene horas semanales no
  sale en la planificación: sus vacaciones aceptadas son las de sus solicitudes (en_planificacion = 0).
- Las vacaciones de antes de ANIO_INICIO se pueden poner (p. ej., para apuntar las de 2025), pero no
  gastan días.
- Quien aprueba puede borrar vacaciones de los demás (solicitudes en cualquier estado y días puestos a
  mano en la planificación): borrar_vacaciones.
- Cada persona pide las suyas (quedan pendientes) y coordinación, CEO y Administración
  (ROLES_APRUEBAN_VACACIONES) las aceptan o las rechazan. También pueden ponérselas directamente a
  cualquiera (asignar_vacaciones). Nadie acepta, rechaza ni se pone sus propias vacaciones.
- Una solicitud pendiente reserva sus días: no se pueden volver a pedir y cuentan para el saldo al
  pedir otras.
- Solo cuentan los días laborables: ni fines de semana ni festivos (los de prototipo.planificacion.festivos,
  que incluyen los días libres extra de la empresa, como el Día Khora).
- Ventanas (Ventana Vacaciones, las crean CEO y Administración): periodos recomendados y el cierre
  obligatorio. De los días de un año, como mucho MAXIMO_FUERA_VENTANA pueden ir fuera de ellas (el
  resto, dentro, cierre incluido). Se puede pedir más fuera, pero se avisa (aviso_fuera_de_ventana).
  Los años sin ninguna ventana no tienen esta regla.
"""
from collections import Counter
from datetime import date, timedelta

import frappe
from frappe.utils import cint, escape_html, flt, get_fullname, getdate, now_datetime, today

from prototipo.correo import enviar_correo
from prototipo.hooks import app_title
from prototipo.planificacion.festivos import festivos_entre, nombre_lista
from prototipo.planificacion.semanas import (
	CAMPOS_DIAS,
	ROLES_PLANTILLA,
	horas_maximas,
	horas_por_dia,
	indices_laborables,
	jornada_del_dia,
	lunes_de,
)
from prototipo.prototipo.doctype.planificacion_semana.planificacion_semana import (
	CONCEPTO_VACACIONES,
	FLAG_VACACIONES_ACEPTADAS,
)
from prototipo.prototipo.doctype.ventana_vacaciones.ventana_vacaciones import TIPO_CIERRE, TIPOS_EN_VENTANA

CUPO_ANUAL = 23
# Primer año con cómputo de vacaciones: lo anterior lo llevaba Administración a mano
ANIO_INICIO = 2026
# Año de transición: sus días son los de Datos Laborales.vacaciones_2026 (lo que le quedaba a cada uno
# en diciembre de 2026), lo que sobra pasa a los acumulados y no tiene regla de ventanas
ANIO_TRANSICION = 2026

# Años por delante que se miran al calcular lo que le queda a alguien (sus días pueden gastar lo que
# sobre del año actual)
ANIOS_POR_DELANTE = 5
# Los días que sobran de un año se gastan hasta el final de este mes del año siguiente
MES_ATRASADOS = 1
# De los días de vacaciones de un año, como mucho estos pueden ir fuera de las ventanas (de libre
# elección); el resto se cogen dentro de las ventanas o en el cierre
MAXIMO_FUERA_VENTANA = 5
# Posiciones (Datos Laborales) sin ese límite: las prácticas y becas no tienen vacaciones como tal; se
# les pide que se ajusten a las ventanas, pero no se les avisa por cogerlas fuera. El cierre sí les aplica.
POSICIONES_SIN_LIMITE_FUERA = ("Beca", "Prácticas")

ESTADO_PENDIENTE = "Pendiente"
ESTADO_ACEPTADA = "Aceptada"
ESTADO_RECHAZADA = "Rechazada"

LONGITUD_MAXIMA_MOTIVO = 500
# Una solicitud no puede abarcar más días naturales que estos (evita errores al elegir las fechas)
MAXIMO_DIAS_NATURALES = 92

MESES = (
	"enero", "febrero", "marzo", "abril", "mayo", "junio",
	"julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
)


# --- Fechas -------------------------------------------------------------------

def dias_laborables(inicio, fin, festivos=None):
	"""Días de lunes a viernes entre dos fechas (ambas incluidas) que no son festivo."""
	inicio, fin = getdate(inicio), getdate(fin)
	if festivos is None:
		festivos = festivos_entre(inicio, fin)
	todos = (inicio + timedelta(days=i) for i in range((fin - inicio).days + 1))
	return [d for d in todos if d.weekday() < 5 and d not in festivos]


def fecha_texto(fecha, con_anio=True):
	fecha = getdate(fecha)
	texto = f"{fecha.day} de {MESES[fecha.month - 1]}"
	return f"{texto} de {fecha.year}" if con_anio else texto


def periodo_texto(inicio, fin):
	"""'el 3 de febrero de 2027', 'del 3 al 7 de febrero de 2027', 'del 28 de enero al 2 de febrero de
	2027' o 'del 28 de diciembre de 2027 al 3 de enero de 2028'."""
	inicio, fin = getdate(inicio), getdate(fin)
	if inicio == fin:
		return f"el {fecha_texto(inicio)}"
	if inicio.year != fin.year:
		return f"del {fecha_texto(inicio)} al {fecha_texto(fin)}"
	if inicio.month != fin.month:
		return f"del {fecha_texto(inicio, False)} al {fecha_texto(fin)}"
	return f"del {inicio.day} al {fecha_texto(fin)}"


def lista_dias(fechas):
	"""'03/02, 04/02 y 05/02' (para los mensajes)."""
	textos = [getdate(f).strftime("%d/%m") for f in sorted(fechas)]
	return textos[0] if len(textos) == 1 else f"{', '.join(textos[:-1])} y {textos[-1]}"


def texto_dias(n):
	return f"{n} día{'s' if n != 1 else ''} laborable{'s' if n != 1 else ''}"


# --- Personas -----------------------------------------------------------------

def personas():
	"""Quién tiene vacaciones: las cuentas activas de empleado o de coordinación, ordenadas por nombre.
	[{usuario, nombre, posicion, horas_semanales (None si no tiene), horas_dia (lunes a viernes),
	dias_vacaciones}]"""
	usuarios = frappe.get_all(
		"Has Role",
		filters={"role": ["in", ROLES_PLANTILLA], "parenttype": "User"},
		pluck="parent",
		distinct=True,
	)
	if not usuarios:
		return []
	activos = [
		u
		for u in frappe.get_all("User", filters={"name": ["in", usuarios], "enabled": 1}, fields=["name", "full_name"])
		if u.name not in ("Administrator", "Guest")
	]
	laborales = {
		d.usuario: d
		for d in frappe.get_all(
			"Datos Laborales",
			filters={"usuario": ["in", [u.name for u in activos] or [""]]},
			fields=["usuario", "posicion", "horas_semanales", "dias_vacaciones", *CAMPOS_DIAS],
		)
	}
	resultado = []
	for u in activos:
		d = laborales.get(u.name)
		resultado.append(
			{
				"usuario": u.name,
				"nombre": u.full_name or u.name,
				"posicion": d.posicion if d else None,
				"horas_semanales": (flt(d.horas_semanales) or None) if d else None,
				"horas_dia": horas_por_dia(d) if d else None,
				"dias_vacaciones": cint(d.dias_vacaciones) if d and d.dias_vacaciones is not None else CUPO_ANUAL,
			}
		)
	return sorted(resultado, key=lambda p: p["nombre"].lower())


def persona(empleado):
	"""La persona, si tiene vacaciones (ver personas()); si no, None."""
	return next((p for p in personas() if p["usuario"] == empleado), None)


# --- Lectura ------------------------------------------------------------------

def vacaciones_aceptadas(empleados=None, inicio=None, fin=None):
	"""{empleado: {fecha, ...}} de las vacaciones aceptadas, opcionalmente entre dos fechas: las de la
	planificación y las de las solicitudes aceptadas que no se pasaron a ella (gente sin horas semanales)."""
	filtros = {"parenttype": "Planificacion Semana", "concepto": CONCEPTO_VACACIONES, "horas": [">", 0]}
	if empleados is not None:
		filtros["empleado"] = ["in", list(empleados) or [""]]
	if inicio and fin:
		filtros["fecha"] = ["between", [inicio, fin]]
	resultado = {}
	for a in frappe.get_all("Asignacion Planificacion", filters=filtros, fields=["empleado", "fecha"]):
		resultado.setdefault(a.empleado, set()).add(getdate(a.fecha))

	fuera = solicitudes(ESTADO_ACEPTADA, empleados, inicio, fin, {"en_planificacion": 0})
	for empleado, por_dia in dias_de_solicitudes(fuera).items():
		for d in por_dia:
			if not (inicio and fin) or getdate(inicio) <= d <= getdate(fin):
				resultado.setdefault(empleado, set()).add(d)
	return resultado


def solicitudes(estado, empleados=None, inicio=None, fin=None, otros_filtros=None):
	"""Solicitudes en un estado, opcionalmente solo las que tocan algún día entre dos fechas."""
	filtros = {"estado": estado, **(otros_filtros or {})}
	if empleados is not None:
		filtros["empleado"] = ["in", list(empleados) or [""]]
	if inicio and fin:
		filtros["fecha_inicio"] = ["<=", fin]
		filtros["fecha_fin"] = [">=", inicio]
	return frappe.get_all(
		"Solicitud Vacaciones",
		filters=filtros,
		fields=["name", "empleado", "fecha_inicio", "fecha_fin", "dias", "creation"],
		order_by="fecha_inicio asc, creation asc",
	)


def solicitudes_pendientes(empleados=None, inicio=None, fin=None):
	return solicitudes(ESTADO_PENDIENTE, empleados, inicio, fin)


def dias_de_solicitudes(lista):
	"""{empleado: {fecha: solicitud}} de los días laborables de unas solicitudes."""
	if not lista:
		return {}
	festivos = festivos_entre(min(s.fecha_inicio for s in lista), max(s.fecha_fin for s in lista))
	resultado = {}
	for s in lista:
		for d in dias_laborables(s.fecha_inicio, s.fecha_fin, festivos):
			resultado.setdefault(s.empleado, {})[d] = s.name
	return resultado


# Días de las solicitudes pendientes (mismo formato)
dias_pendientes = dias_de_solicitudes


def cupos_de(empleados):
	"""{empleado: (días al año, {año: (días del año, días atrasados añadidos)}, días acumulados)}: los
	días de sus datos laborales y los de sus Cupo Vacaciones, que mandan en su año. En el año de
	transición mandan los de Datos Laborales.vacaciones_2026 (0 si no tiene datos laborales)."""
	empleados = list(empleados)
	base = {p["usuario"]: p["dias_vacaciones"] for p in personas()}
	por_anio = {}
	for c in frappe.get_all(
		"Cupo Vacaciones",
		filters={"empleado": ["in", empleados or [""]]},
		fields=["empleado", "anio", "dias", "dias_atrasados"],
	):
		por_anio.setdefault(c.empleado, {})[int(c.anio)] = (int(c.dias or 0), int(c.dias_atrasados or 0))
	laborales = {
		d.usuario: d
		for d in frappe.get_all(
			"Datos Laborales",
			filters={"usuario": ["in", empleados or [""]]},
			fields=["usuario", "dias_acumulados", "vacaciones_2026"],
		)
	}
	resultado = {}
	for e in empleados:
		d = laborales.get(e)
		anios = dict(por_anio.get(e, {}))
		anios[ANIO_TRANSICION] = (cint(d.vacaciones_2026) if d else 0, 0)
		resultado[e] = (base.get(e, CUPO_ANUAL), anios, cint(d.dias_acumulados) if d else 0)
	return resultado


# --- Ventanas -----------------------------------------------------------------

CAMPOS_VENTANA = ["name", "nombre", "tipo", "fecha_inicio", "fecha_fin", "nota"]


def ventanas(inicio=None, fin=None, tipos=None):
	"""Ventanas (de cualquier tipo, o de los indicados) que tocan algún día entre dos fechas, por fecha."""
	filtros = {}
	if inicio and fin:
		filtros["fecha_inicio"] = ["<=", fin]
		filtros["fecha_fin"] = [">=", inicio]
	if tipos:
		filtros["tipo"] = ["in", list(tipos)]
	return frappe.get_all(
		"Ventana Vacaciones", filters=filtros, fields=CAMPOS_VENTANA, order_by="fecha_inicio asc, nombre asc"
	)


def mapa_ventanas(anio):
	"""{fecha: tipo} de los días de un año que caen en una ventana o en el cierre (si se solapan, manda
	el cierre). Vacío si ese año no tiene ventanas, y en el año de transición (sin regla de ventanas:
	sus días ya se habían repartido antes de llevarlos en Khronos)."""
	if anio <= ANIO_TRANSICION:
		return {}
	inicio, fin = date(anio, 1, 1), date(anio, 12, 31)
	resultado = {}
	for v in ventanas(inicio, fin, TIPOS_EN_VENTANA):
		d = max(getdate(v.fecha_inicio), inicio)
		while d <= min(getdate(v.fecha_fin), fin):
			if resultado.get(d) != TIPO_CIERRE:
				resultado[d] = v.tipo
			d += timedelta(days=1)
	return resultado


def sin_limite_fuera(posicion):
	"""Prácticas y becas: no tienen límite de días fuera de ventana (ver POSICIONES_SIN_LIMITE_FUERA)."""
	return posicion in POSICIONES_SIN_LIMITE_FUERA


def cuenta_ventanas(fechas, anio, mapa, dias_cierre, posicion=None):
	"""Cómo reparte una persona sus días de vacaciones de un año (aceptados y pendientes) entre las
	ventanas: {activas, en_ventana, fuera, maximo_fuera (None si no tiene límite), cierre, cierre_cogidos}."""
	del_anio = [d for d in fechas if d.year == anio]
	return {
		"activas": bool(mapa),
		"en_ventana": sum(1 for d in del_anio if d in mapa),
		"fuera": sum(1 for d in del_anio if d not in mapa) if mapa else 0,
		"maximo_fuera": None if sin_limite_fuera(posicion) else MAXIMO_FUERA_VENTANA,
		"cierre": len(dias_cierre),
		"cierre_cogidos": sum(1 for d in del_anio if d in dias_cierre),
	}


def dias_de_cierre(anio, mapa):
	"""Días laborables del cierre obligatorio de un año."""
	cierre = sorted(d for d, tipo in mapa.items() if tipo == TIPO_CIERRE)
	if not cierre:
		return set()
	return set(dias_laborables(cierre[0], cierre[-1])) & set(cierre)


def aviso_fuera_de_ventana(empleado, inicio, fin, sujeto="tendrás", final=": coméntalo con tu coordinador/a."):
	"""Aviso si, con las vacaciones de inicio a fin (ya guardadas, pendientes o aceptadas), la persona
	pasa de MAXIMO_FUERA_VENTANA días fuera de las ventanas en algún año. None si no (ni para prácticas
	y becas, que no tienen ese límite)."""
	quien = persona(empleado)
	if quien and sin_limite_fuera(quien["posicion"]):
		return None
	dias = dias_laborables(inicio, fin)
	avisos = []
	for anio in sorted({d.year for d in dias}):
		mapa = mapa_ventanas(anio)
		if not mapa:
			continue
		nuevos = [d for d in dias if d.year == anio and d not in mapa]
		if not nuevos:
			continue
		desde, hasta = date(anio, 1, 1), date(anio, 12, 31)
		todos = set(vacaciones_aceptadas([empleado], desde, hasta).get(empleado, set()))
		todos |= set(dias_pendientes(solicitudes_pendientes([empleado], desde, hasta)).get(empleado, {}))
		fuera = sum(1 for d in todos if d.year == anio and d not in mapa)
		if fuera > MAXIMO_FUERA_VENTANA:
			avisos.append(
				f"{texto_dias(len(nuevos)).capitalize()} de estas vacaciones {'está' if len(nuevos) == 1 else 'están'} "
				f"fuera de las ventanas de {anio}. Con ellas, {sujeto} {fuera} días fuera de ventana y lo máximo "
				f"son {MAXIMO_FUERA_VENTANA}{final}"
			)
	return " ".join(avisos) or None


# --- Saldo --------------------------------------------------------------------

def saldo_por_anio(fechas, cupos, hasta, base=CUPO_ANUAL, acumulados=0):
	"""Saldo de cada año desde ANIO_INICIO hasta `hasta`, gastando `fechas` (días de vacaciones):
	{año: {cupo, usados, restantes, atrasados, atrasados_usados, atrasados_restantes, acumulados,
	acumulados_usados, acumulados_restantes}}.

	- cupos: {año: (días del año, atrasados añadidos)}; los años sin cupo tienen `base` días.
	- atrasados: días que sobraron del año anterior (más los añadidos a mano), gastables en enero.
	- acumulados: días que no caducan (los de Datos Laborales y lo que sobró del año de transición).
	  Los días de cada año gastan primero los atrasados, después los acumulados y después los del año.
	- usados / restantes: días del cupo del año gastados y los que quedan (puede ser negativo si
	  se han puesto más vacaciones de la cuenta)."""
	por_anio = Counter(f.year for f in fechas)
	en_enero = Counter(f.year for f in fechas if f.month <= MES_ATRASADOS)
	resultado = {}
	sobrantes = 0
	bolsa = acumulados
	for anio in range(ANIO_INICIO, hasta + 1):
		cupo, anadidos = cupos.get(anio, (base, 0))
		atrasados = sobrantes + anadidos
		de_atrasados = min(en_enero[anio], atrasados)
		resto = por_anio[anio] - de_atrasados
		de_acumulados = min(resto, bolsa)
		usados = resto - de_acumulados
		resultado[anio] = {
			"cupo": cupo,
			"usados": usados,
			"restantes": cupo - usados,
			"atrasados": atrasados,
			"atrasados_usados": de_atrasados,
			"atrasados_restantes": atrasados - de_atrasados,
			"acumulados": bolsa,
			"acumulados_usados": de_acumulados,
			"acumulados_restantes": bolsa - de_acumulados,
		}
		bolsa -= de_acumulados
		sobrantes = max(0, cupo - usados)
		if anio == ANIO_TRANSICION:
			# Lo que sobra del año de transición no caduca en enero: pasa a los acumulados
			bolsa += sobrantes
			sobrantes = 0
	return resultado


def saldo_previsto(fechas, cupos, anio, base=CUPO_ANUAL, acumulados=0):
	"""Lo que le queda a alguien de `anio` gastando `fechas` (aceptadas y pedidas, de cualquier año):
	{quedan, atrasados, acumulados, siguientes}. Los días de los años siguientes que se pagan con lo
	que sobra de `anio` (los de enero del siguiente o, en el año de transición, los que gastan los
	acumulados) se descuentan primero de lo que sobra del año y después de los acumulados."""
	fechas = {f for f in fechas if f.year >= ANIO_INICIO}
	hasta = max([anio] + [f.year for f in fechas])
	cuenta = saldo_por_anio(fechas, cupos, hasta, base, acumulados)
	este = cuenta[anio]
	sobran = max(0, este["restantes"])
	despues = [cuenta[a] for a in range(anio + 1, hasta + 1)]
	de_bolsa = sum(c["acumulados_usados"] for c in despues)
	if anio == ANIO_TRANSICION:
		# Lo que sobra del año pasó a la bolsa: los días de después gastan primero eso
		del_anio = min(de_bolsa, sobran)
		de_acumulados = de_bolsa - del_anio
	else:
		del_anio = min(despues[0]["atrasados_usados"], sobran) if despues else 0
		de_acumulados = de_bolsa
	return {
		"quedan": este["restantes"] - del_anio,
		"atrasados": este["atrasados_restantes"],
		"acumulados": max(0, este["acumulados_restantes"] - de_acumulados),
		"siguientes": del_anio,
	}


def anio_del_saldo(hoy=None):
	"""Año cuyo saldo se enseña: el actual o, antes de empezar el cómputo, el primero."""
	return max(getdate(hoy or today()).year, ANIO_INICIO)


def saldos(empleados, hoy=None):
	"""Saldo de vacaciones que ve cada persona, a día de hoy:
	{empleado: {anio, cupo, disfrutados, restantes, pendientes, atrasados, anio_atrasados, disponibles}}

	- restantes: días del año que le quedan (sin contar las solicitudes pendientes).
	- atrasados: días del año anterior que aún puede gastar; solo durante enero, después caducan.
	- pendientes: días del año pedidos y aún sin aceptar.
	- acumulados: días que no caducan que aún le quedan (ver saldo_por_anio).
	- disponibles: restantes + atrasados + acumulados (lo que puede gastar ahora mismo).
	- quedan / atrasados_quedan / acumulados_quedan: lo mismo, pero descontando también lo pedido sin
	  aceptar y los días de años siguientes que se pagan con ellos (los de enero del año siguiente con
	  los que sobran del año; en el año de transición, todos los que gastan lo que pasa a acumulados).
	  Es lo que la persona aún puede pedir, y lo que ve en su tarjeta "Te quedan".
	- siguientes / anio_siguiente: días de años siguientes (aceptados o pedidos) que se pagan con los
	  que sobran del año.
	- ventanas: cómo reparte los días del año (aceptados y pendientes) entre las ventanas y el cierre
	  (ver cuenta_ventanas)."""
	empleados = list(empleados)
	if not empleados:
		return {}
	hoy = getdate(hoy or today())
	anio = anio_del_saldo(hoy)
	# Con los años siguientes: sus días pueden gastar lo que sobre de este
	inicio, fin = date(ANIO_INICIO, 1, 1), date(anio + ANIOS_POR_DELANTE, 12, 31)
	aceptadas = vacaciones_aceptadas(empleados, inicio, fin)
	pendientes = dias_pendientes(solicitudes_pendientes(empleados, inicio, fin))
	cupos = cupos_de(empleados)
	posiciones = {p["usuario"]: p["posicion"] for p in personas()}
	mapa = mapa_ventanas(anio)
	cierre = dias_de_cierre(anio, mapa)

	resultado = {}
	for e in empleados:
		base, por_anio, acumulados = cupos[e]
		suyas = {d for d in aceptadas.get(e, set()) if d.year <= anio}
		del_anio = saldo_por_anio(suyas, por_anio, anio, base, acumulados)[anio]
		en_enero = hoy.year == anio and hoy.month <= MES_ATRASADOS
		atrasados = del_anio["atrasados_restantes"] if en_enero else 0
		previsto = saldo_previsto(aceptadas.get(e, set()) | set(pendientes.get(e, {})), por_anio, anio, base, acumulados)
		atrasados_quedan = previsto["atrasados"] if en_enero else 0
		resultado[e] = {
			"anio": anio,
			"cupo": del_anio["cupo"],
			"disfrutados": del_anio["usados"],
			"restantes": del_anio["restantes"],
			"pendientes": sum(1 for d in pendientes.get(e, {}) if d.year == anio),
			"atrasados": atrasados,
			"anio_atrasados": anio - 1,
			"acumulados": del_anio["acumulados_restantes"],
			"disponibles": del_anio["restantes"] + atrasados + del_anio["acumulados_restantes"],
			"quedan": previsto["quedan"],
			"atrasados_quedan": atrasados_quedan,
			"acumulados_quedan": previsto["acumulados"],
			"siguientes": previsto["siguientes"],
			"anio_siguiente": anio + 1,
			"ventanas": cuenta_ventanas(
				aceptadas.get(e, set()) | set(pendientes.get(e, {})), anio, mapa, cierre, posiciones.get(e)
			),
		}
	return resultado


def saldo(empleado, hoy=None):
	return saldos([empleado], hoy)[empleado]


# --- Solicitar ----------------------------------------------------------------

def comprobar_periodo(inicio, fin, por_direccion=False):
	if fin < inicio:
		frappe.throw("La fecha de fin no puede ser anterior a la de inicio.")
	# Quien aprueba puede apuntar vacaciones ya pasadas (p. ej., las que se olvidaron)
	if inicio < getdate(today()) and not por_direccion:
		frappe.throw("No se pueden pedir vacaciones de días que ya han pasado.")
	if (fin - inicio).days + 1 > MAXIMO_DIAS_NATURALES:
		frappe.throw(f"Unas vacaciones no pueden abarcar más de {MAXIMO_DIAS_NATURALES} días naturales.")
	sin_calendario = [a for a in range(inicio.year, fin.year + 1) if not frappe.db.exists("Holiday List", nombre_lista(a))]
	if sin_calendario:
		frappe.throw(
			f"Todavía no está el calendario de festivos de {', '.join(map(str, sin_calendario))}: no se pueden "
			"poner vacaciones de ese año hasta que se publique."
		)


def crear_solicitud(empleado, fecha_inicio, fecha_fin, por_direccion=False):
	"""Crea una solicitud pendiente de `empleado` si los días están libres y le quedan suficientes.
	por_direccion: la crea quien aprueba para ponérsela directamente (asignar_vacaciones): se
	permiten días pasados y no se comprueba el saldo (asignar_vacaciones avisa si se queda sin días)."""
	quien = persona(empleado)
	if not quien:
		frappe.throw(
			"Solo tienen vacaciones las cuentas activas de empleado o de coordinación."
			if por_direccion
			else "Tu cuenta no es de empleado ni de coordinación: no puedes pedir vacaciones."
		)
	inicio, fin = getdate(fecha_inicio), getdate(fecha_fin)
	comprobar_periodo(inicio, fin, por_direccion)

	dias = dias_laborables(inicio, fin)
	if not dias:
		frappe.throw("En esas fechas no hay ningún día laborable: todos son fin de semana o festivo.")

	sujeto = f"{quien['nombre']} ya tiene" if por_direccion else "Ya tienes"
	aceptadas = vacaciones_aceptadas([empleado]).get(empleado, set())
	ya = aceptadas & set(dias)
	if ya:
		frappe.throw(f"{sujeto} vacaciones el {lista_dias(ya)}.")
	pedidas = dias_pendientes(solicitudes_pendientes([empleado])).get(empleado, {})
	ya = set(pedidas) & set(dias)
	if ya:
		if por_direccion:
			frappe.throw(
				f"{quien['nombre']} ya ha pedido el {lista_dias(ya)}: acepta o rechaza esa solicitud."
			)
		frappe.throw(f"Ya has pedido el {lista_dias(ya)} y está pendiente de aceptar.")

	if not por_direccion:
		# Saldo contando lo aceptado, lo pendiente y lo nuevo: no puede quedar en negativo ningún año que
		# toque la solicitud
		usados = [d for d in aceptadas | set(pedidas) | set(dias) if d.year >= ANIO_INICIO]
		base, por_anio, acumulados = cupos_de([empleado])[empleado]
		hasta = max(d.year for d in usados) if usados else fin.year
		cuenta = saldo_por_anio(usados, por_anio, hasta, base, acumulados)
		# Los años de antes de ANIO_INICIO no tienen saldo: sus días no gastan. Se miran también los
		# años siguientes a la solicitud: si ya hay días pedidos allí, puede que contaran con lo que sobraba
		desde = max(inicio.year, ANIO_INICIO)
		for anio in range(desde, hasta + 1):
			if cuenta[anio]["restantes"] < 0:
				pedidos = sum(1 for d in dias if d.year == anio)
				if not pedidos:
					frappe.throw(
						f"No te quedan días suficientes: con estas vacaciones te faltarían {-cuenta[anio]['restantes']} "
						f"para las que ya tienes en {anio} (contando las solicitudes pendientes)."
					)
				quedan = cuenta[anio]["restantes"] + pedidos
				frappe.throw(
					f"No te quedan días suficientes de {anio}: pides {pedidos} y te quedan {max(quedan, 0)} "
					"(contando las solicitudes pendientes)."
				)

	doc = frappe.get_doc(
		{
			"doctype": "Solicitud Vacaciones",
			"empleado": empleado,
			"fecha_inicio": inicio,
			"fecha_fin": fin,
			"dias": len(dias),
			"estado": ESTADO_PENDIENTE,
		}
	)
	doc.insert(ignore_permissions=True)
	return doc


def solicitud_pendiente(nombre):
	"""La solicitud, bloqueada hasta el final de la petición, si sigue pendiente."""
	if not frappe.db.exists("Solicitud Vacaciones", nombre):
		frappe.throw("La solicitud de vacaciones ya no existe.")
	frappe.db.get_value("Solicitud Vacaciones", nombre, "name", for_update=True)
	doc = frappe.get_doc("Solicitud Vacaciones", nombre)
	if doc.estado != ESTADO_PENDIENTE:
		frappe.throw(f"Esta solicitud ya está {doc.estado.lower()}.")
	return doc


def anular_solicitud(nombre, empleado):
	"""Quien pidió unas vacaciones puede retirar la solicitud mientras está pendiente."""
	doc = solicitud_pendiente(nombre)
	if doc.empleado != empleado:
		frappe.throw("Solo puedes anular tus propias solicitudes.", frappe.PermissionError)
	frappe.delete_doc("Solicitud Vacaciones", doc.name, ignore_permissions=True)


# --- Aceptar, rechazar y asignar ----------------------------------------------

def planificacion_de(lunes):
	nombre = frappe.db.get_value("Planificacion Semana", {"semana": lunes})
	if nombre:
		return frappe.get_doc("Planificacion Semana", nombre)
	doc = frappe.new_doc("Planificacion Semana")
	doc.semana = lunes
	return doc


def pasar_a_planificacion(quien, dias):
	"""Añade los días de vacaciones a la planificación de sus semanas, con la jornada completa de la
	persona ese día. Devuelve avisos de las semanas en que, con ellas, supera su máximo de horas."""
	horas_dia = quien["horas_dia"]
	empleado = quien["usuario"]
	por_semana = {}
	for d in dias:
		por_semana.setdefault(lunes_de(d), []).append(d)

	avisos = []
	for lunes, dias_semana in sorted(por_semana.items()):
		doc = planificacion_de(lunes)
		for d in dias_semana:
			doc.append(
				"asignaciones",
				{"concepto": CONCEPTO_VACACIONES, "empleado": empleado, "fecha": d, "horas": jornada_del_dia(horas_dia, d)},
			)
		frappe.flags[FLAG_VACACIONES_ACEPTADAS] = True
		try:
			doc.save(ignore_permissions=True)
		finally:
			frappe.flags[FLAG_VACACIONES_ACEPTADAS] = False

		total = sum(a.horas for a in doc.asignaciones if a.empleado == empleado)
		maximo = horas_maximas(horas_dia, indices_laborables(lunes))
		if total > maximo + 1e-9:
			avisos.append(
				f"La semana del {fecha_texto(lunes, False)}, {quien['nombre']} queda con {total:g} h "
				f"planificadas y su máximo es {maximo:g} h: revisa su planificación."
			)
	return avisos


def comprobar_no_es_propia(empleado):
	"""Nadie acepta, rechaza ni se pone sus propias vacaciones: las pide y las acepta otra persona."""
	if empleado == frappe.session.user:
		frappe.throw("Tus vacaciones las tiene que aceptar otra persona: pídelas y espera a que las revisen.")


def aceptar_solicitud(nombre, asignada=False):
	"""Acepta una solicitud pendiente: sus días pasan a la planificación (si la persona tiene horas
	semanales) y se le avisa por correo. asignada: la ha puesto directamente quien aprueba.
	Devuelve {"avisos": [...]}: semanas que superan el máximo y si no se ha podido enviar el correo."""
	doc = solicitud_pendiente(nombre)
	comprobar_no_es_propia(doc.empleado)
	quien = persona(doc.empleado)
	if not quien:
		frappe.throw(f"{get_fullname(doc.empleado)} ya no tiene una cuenta activa de empleado o de coordinación.")

	# Los días se recalculan por si ha cambiado el calendario de festivos o Administración ha puesto
	# alguno de ellos a mano en la planificación
	ya = vacaciones_aceptadas([doc.empleado], doc.fecha_inicio, doc.fecha_fin).get(doc.empleado, set())
	dias = [d for d in dias_laborables(doc.fecha_inicio, doc.fecha_fin) if d not in ya]
	avisos = []
	en_planificacion = bool(quien["horas_semanales"])
	if en_planificacion and dias:
		avisos += pasar_a_planificacion(quien, dias)

	doc.update(
		{
			"estado": ESTADO_ACEPTADA,
			"dias": len(dias) + len(ya),
			"en_planificacion": 1 if en_planificacion else 0,
			"revisado_por": frappe.session.user,
			"fecha_revision": now_datetime(),
		}
	)
	doc.save(ignore_permissions=True)
	if not avisar_por_correo(doc, asignada):
		avisos.append(f"No se ha podido enviar el correo a {doc.empleado}: avísale tú.")
	return {"avisos": avisos}


def rechazar_solicitud(nombre, motivo):
	"""Rechaza una solicitud pendiente con un motivo, que se envía por correo a quien la pidió."""
	motivo = (motivo or "").strip()
	if not motivo:
		frappe.throw("Indica el motivo del rechazo: se le enviará por correo.")
	if len(motivo) > LONGITUD_MAXIMA_MOTIVO:
		frappe.throw(f"El motivo no puede superar los {LONGITUD_MAXIMA_MOTIVO} caracteres.")

	doc = solicitud_pendiente(nombre)
	comprobar_no_es_propia(doc.empleado)
	doc.update(
		{
			"estado": ESTADO_RECHAZADA,
			"motivo_rechazo": motivo,
			"revisado_por": frappe.session.user,
			"fecha_revision": now_datetime(),
		}
	)
	doc.save(ignore_permissions=True)
	avisos = []
	if not avisar_por_correo(doc):
		avisos.append(f"No se ha podido enviar el correo a {doc.empleado}: avísale tú.")
	return {"avisos": avisos}


def asignar_vacaciones(empleado, fecha_inicio, fecha_fin):
	"""Quien aprueba pone vacaciones directamente a otra persona: quedan aceptadas y se le avisa por
	correo. Si con ellas se queda sin días, se avisa (pero se ponen igual: lo decide quien asigna)."""
	comprobar_no_es_propia(empleado)
	doc = crear_solicitud(empleado, fecha_inicio, fecha_fin, por_direccion=True)
	resultado = aceptar_solicitud(doc.name, asignada=True)
	aviso = aviso_fuera_de_ventana(empleado, fecha_inicio, fecha_fin, f"{get_fullname(empleado)} tiene", ".")
	if aviso:
		resultado["avisos"].insert(0, aviso)
	s = saldo(empleado)
	if s["disponibles"] < 0 and getdate(fecha_fin).year >= ANIO_INICIO:
		resultado["avisos"].insert(
			0,
			f"Con estas vacaciones, {get_fullname(empleado)} tiene {-s['disponibles']} días más de los que le "
			f"corresponden en {s['anio']}.",
		)
	return resultado


# --- Borrar vacaciones --------------------------------------------------------

# Máximo de vacaciones que se borran de una vez
MAXIMO_A_BORRAR = 500


def vacaciones_borrables(anio):
	"""Lo que quien aprueba puede borrar de un año (todo menos lo suyo), de la más reciente a la más
	antigua: [{clave, tipo, solicitud, empleado, nombre, fecha_inicio, fecha_fin, dias, estado}].

	- tipo "solicitud": una solicitud pendiente, aceptada (pedida o puesta por quien aprueba) o rechazada.
	- tipo "planificacion": días seguidos de vacaciones que Administración puso a mano en la
	  planificación, sin solicitud (estado "Aceptada")."""
	inicio, fin = date(anio, 1, 1), date(anio, 12, 31)
	yo = frappe.session.user
	lista = frappe.get_all(
		"Solicitud Vacaciones",
		filters={"fecha_inicio": ["<=", fin], "fecha_fin": [">=", inicio], "empleado": ["!=", yo]},
		fields=["name", "empleado", "fecha_inicio", "fecha_fin", "dias", "estado", "en_planificacion"],
	)
	resultado = []
	cubiertos = {}
	for s in lista:
		resultado.append(
			{
				"clave": s.name,
				"tipo": "solicitud",
				"solicitud": s.name,
				"empleado": s.empleado,
				"fecha_inicio": getdate(s.fecha_inicio),
				"fecha_fin": getdate(s.fecha_fin),
				"dias": s.dias,
				"estado": s.estado,
			}
		)
		if s.estado == ESTADO_ACEPTADA and s.en_planificacion:
			cubiertos.setdefault(s.empleado, []).append((getdate(s.fecha_inicio), getdate(s.fecha_fin)))

	# Días de la planificación que no vienen de ninguna solicitud aceptada
	sueltos = {}
	for a in frappe.get_all(
		"Asignacion Planificacion",
		filters={
			"parenttype": "Planificacion Semana",
			"concepto": CONCEPTO_VACACIONES,
			"horas": [">", 0],
			"fecha": ["between", [inicio, fin]],
			"empleado": ["!=", yo],
		},
		fields=["empleado", "fecha"],
	):
		f = getdate(a.fecha)
		if not any(i <= f <= j for i, j in cubiertos.get(a.empleado, [])):
			sueltos.setdefault(a.empleado, set()).add(f)
	for empleado, dias in sueltos.items():
		for i, j in tramos(dias):
			resultado.append(
				{
					"clave": f"{empleado}|{i}|{j}",
					"tipo": "planificacion",
					"solicitud": None,
					"empleado": empleado,
					"fecha_inicio": i,
					"fecha_fin": j,
					"dias": sum(1 for d in dias if i <= d <= j),
					"estado": ESTADO_ACEPTADA,
				}
			)

	nombres = {e: get_fullname(e) for e in {r["empleado"] for r in resultado}}
	for r in resultado:
		r["nombre"] = nombres[r["empleado"]]
	resultado.sort(key=lambda r: (r["fecha_inicio"], r["nombre"].lower()), reverse=True)
	return resultado


def quitar_de_planificacion(empleado, inicio, fin):
	"""Quita de la planificación los días de vacaciones de una persona entre dos fechas (también en
	semanas pasadas o cerradas, como al aceptarlas). Devuelve cuántos días ha quitado."""
	inicio, fin = getdate(inicio), getdate(fin)
	semanas = frappe.get_all(
		"Asignacion Planificacion",
		filters={
			"parenttype": "Planificacion Semana",
			"concepto": CONCEPTO_VACACIONES,
			"empleado": empleado,
			"fecha": ["between", [inicio, fin]],
		},
		pluck="parent",
		distinct=True,
	)
	quitados = 0
	for nombre in semanas:
		doc = frappe.get_doc("Planificacion Semana", nombre)
		quedan = [
			a
			for a in doc.asignaciones
			if not (
				a.concepto == CONCEPTO_VACACIONES and a.empleado == empleado and a.fecha and inicio <= getdate(a.fecha) <= fin
			)
		]
		quitados += len(doc.asignaciones) - len(quedan)
		doc.set("asignaciones", quedan)
		frappe.flags[FLAG_VACACIONES_ACEPTADAS] = True
		try:
			doc.save(ignore_permissions=True)
		finally:
			frappe.flags[FLAG_VACACIONES_ACEPTADAS] = False
	return quitados


def borrar_vacaciones(elementos):
	"""Quien aprueba borra vacaciones de otras personas (nunca las suyas):
	elementos: [{"solicitud": nombre}] (la solicitud, en cualquier estado, y si estaba aceptada sus días
	de la planificación) o [{"empleado", "fecha_inicio", "fecha_fin"}] (días puestos a mano en la
	planificación). No se avisa por correo. Devuelve {"borradas": cuántas}."""
	if not elementos:
		frappe.throw("Elige qué vacaciones quieres borrar.")
	if len(elementos) > MAXIMO_A_BORRAR:
		frappe.throw(f"Como mucho se pueden borrar {MAXIMO_A_BORRAR} de una vez.")
	yo = frappe.session.user

	def no_es_propia(empleado):
		if empleado == yo:
			frappe.throw("No puedes borrar tus propias vacaciones: pídeselo a otra persona que las gestione.")

	for e in elementos:
		if e.get("solicitud"):
			if not frappe.db.exists("Solicitud Vacaciones", e["solicitud"]):
				continue  # ya la ha borrado otra persona
			frappe.db.get_value("Solicitud Vacaciones", e["solicitud"], "name", for_update=True)
			doc = frappe.get_doc("Solicitud Vacaciones", e["solicitud"])
			no_es_propia(doc.empleado)
			if doc.estado == ESTADO_ACEPTADA and doc.en_planificacion:
				quitar_de_planificacion(doc.empleado, doc.fecha_inicio, doc.fecha_fin)
			frappe.delete_doc("Solicitud Vacaciones", doc.name, ignore_permissions=True)
		else:
			empleado, inicio, fin = e.get("empleado"), e.get("fecha_inicio"), e.get("fecha_fin")
			if not (empleado and inicio and fin):
				frappe.throw("Faltan datos de las vacaciones que quieres borrar.")
			no_es_propia(empleado)
			quitar_de_planificacion(empleado, inicio, fin)
	return {"borradas": len(elementos)}


# --- Cierre obligatorio para todo el equipo -----------------------------------

def tramos(dias):
	"""Agrupa días laborables (ordenados) en tramos seguidos: dos días van en el mismo tramo si entre
	ellos solo hay fines de semana o festivos. [(inicio, fin), ...]"""
	resultado = []
	if not dias:
		return resultado
	dias = sorted(dias)
	laborables = dias_laborables(dias[0], dias[-1])
	posicion = {d: i for i, d in enumerate(laborables)}
	inicio = anterior = dias[0]
	for d in dias[1:]:
		if posicion[d] != posicion[anterior] + 1:
			resultado.append((inicio, anterior))
			inicio = d
		anterior = d
	resultado.append((inicio, anterior))
	return resultado


def estado_cierre(ventana):
	"""Cómo está cada persona respecto a un cierre obligatorio: [{usuario, nombre, posicion, dias (del
	cierre), ya (aceptados), pendientes (pedidos sin aceptar), a_poner (los que se le pondrían)}]."""
	v = frappe.get_doc("Ventana Vacaciones", ventana)
	if v.tipo != TIPO_CIERRE:
		frappe.throw("Solo se puede aplicar a todo el equipo un cierre obligatorio.")
	dias = dias_laborables(v.fecha_inicio, v.fecha_fin)
	equipo = personas()
	usuarios = [p["usuario"] for p in equipo]
	aceptadas = vacaciones_aceptadas(usuarios, v.fecha_inicio, v.fecha_fin)
	pedidas = dias_pendientes(solicitudes_pendientes(usuarios, v.fecha_inicio, v.fecha_fin))
	resultado = []
	for p in equipo:
		ya = aceptadas.get(p["usuario"], set()) & set(dias)
		pendientes = set(pedidas.get(p["usuario"], {})) & set(dias) - ya
		resultado.append(
			{
				"usuario": p["usuario"],
				"nombre": p["nombre"],
				"posicion": p["posicion"],
				"dias": len(dias),
				"ya": len(ya),
				"pendientes": len(pendientes),
				"a_poner": [d for d in dias if d not in ya and d not in pendientes],
			}
		)
	return {"ventana": v.as_dict(), "dias": dias, "personas": resultado}


def aplicar_cierre(ventana, empleados):
	"""Pone las vacaciones del cierre a las personas indicadas (las que quedan fuera, p. ej. por una
	entrega inaplazable, simplemente no se eligen): quedan aceptadas y cada una recibe un correo. No se
	tocan los días que ya tiene aceptados ni los que tiene pedidos (esos se revisan aparte). Nadie se
	las pone a sí mismo. Devuelve {"personas": cuántas, "avisos": [...]}."""
	estado = estado_cierre(ventana)
	elegidas = set(empleados)
	avisos = []
	aplicadas = 0
	for p in estado["personas"]:
		if p["usuario"] not in elegidas or not p["a_poner"]:
			continue
		if p["usuario"] == frappe.session.user:
			avisos.append("Tus vacaciones del cierre las tiene que poner otra persona (o pídelas tú).")
			continue
		punto = f"cierre_{aplicadas}_{len(avisos)}"
		frappe.db.savepoint(punto)
		try:
			for inicio, fin in tramos(p["a_poner"]):
				doc = crear_solicitud(p["usuario"], inicio, fin, por_direccion=True)
				avisos += aceptar_solicitud(doc.name, asignada=True)["avisos"]
			aplicadas += 1
		except frappe.ValidationError as e:
			frappe.db.rollback(save_point=punto)
			avisos.append(f"{p['nombre']}: no se le ha podido poner el cierre ({e}).")
		if p["pendientes"]:
			avisos.append(
				f"{p['nombre']} tiene pedidos {p['pendientes']} días del cierre sin aceptar: revisa su solicitud."
			)
	return {"personas": aplicadas, "avisos": avisos}


# --- Correo -------------------------------------------------------------------

def plantilla_correo(nombre, cuerpo):
	return f"""
	<div style="font-family: Arial, sans-serif; max-width: 520px; color: #11221e;">
		<h2 style="color: #274941;">{app_title}</h2>
		<p>Hola, {escape_html(nombre)}:</p>
		{cuerpo}
		<p style="color: #578e81; font-size: 12px;">Este es un correo automático, no respondas a él.</p>
	</div>
	"""


def avisar_por_correo(doc, asignada=False):
	"""Correo a la persona con la decisión (y el motivo, si se rechazan). False si falla: la decisión ya
	está guardada y no se deshace por no poder enviar el correo."""
	periodo = periodo_texto(doc.fecha_inicio, doc.fecha_fin)
	revisor = escape_html(get_fullname(doc.revisado_por))
	dias = texto_dias(doc.dias)
	if doc.estado == ESTADO_ACEPTADA:
		asunto = f"{app_title}: vacaciones {'asignadas' if asignada else 'aceptadas'}"
		accion = "te ha puesto vacaciones" if asignada else "ha <strong>aceptado</strong> tus vacaciones"
		cuerpo = (
			f"<p>{revisor} {accion} {periodo} ({dias}).</p>"
			"<p>Ya aparecen en el calendario de vacaciones.</p>"
		)
	else:
		asunto = f"{app_title}: vacaciones rechazadas"
		cuerpo = (
			f"<p>{revisor} ha <strong>rechazado</strong> tus vacaciones {periodo} ({dias}).</p>"
			f"<p><strong>Motivo:</strong><br>{escape_html(doc.motivo_rechazo).replace(chr(10), '<br>')}</p>"
			"<p>Esos días vuelven a estar disponibles para pedirlos en otras fechas.</p>"
		)
	nombre = frappe.db.get_value("User", doc.empleado, "first_name") or doc.empleado
	try:
		enviar_correo(doc.empleado, asunto, plantilla_correo(nombre, cuerpo))
		return True
	except Exception:  # noqa: BLE001
		frappe.log_error(title=f"Vacaciones: no se ha podido enviar el correo de {doc.name}")
		return False
