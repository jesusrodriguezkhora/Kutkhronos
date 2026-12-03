"""Vacaciones: días de cada persona, atrasados, solicitudes y su paso a la planificación.

- Tienen vacaciones todas las cuentas activas de empleado o de coordinación (personas()).
- El saldo se cuenta desde ANIO_INICIO: cada persona tiene al año los días de vacaciones de sus datos laborales (los que se
  ponen al darla de alta en Recursos > Empleados; CUPO_ANUAL si no tiene). Para un año concreto se
  pueden cambiar con un Cupo Vacaciones (desde el Desk).
- Lo que sobra de un año se puede gastar hasta el 31 de enero del siguiente. Los días de enero gastan
  primero esos atrasados y después los del año nuevo.
- Las vacaciones aceptadas son las de la planificación (fila Vacaciones de Planificacion Semana): las
  de las solicitudes aceptadas y las que Administración pone a mano allí. Así la carga de horas y los
  máximos de la planificación siguen funcionando igual que siempre. Quien no tiene horas semanales no
  sale en la planificación: sus vacaciones aceptadas son las de sus solicitudes (en_planificacion = 0).
- Las vacaciones de antes de ANIO_INICIO se pueden pedir y poner (p. ej., para probar en diciembre de
  2026), pero no gastan días.
- Cada persona pide las suyas (quedan pendientes) y coordinación, CEO y Administración
  (ROLES_APRUEBAN_VACACIONES) las aceptan o las rechazan. También pueden ponérselas directamente a
  cualquiera (asignar_vacaciones). Nadie acepta, rechaza ni se pone sus propias vacaciones.
- Una solicitud pendiente reserva sus días: no se pueden volver a pedir y cuentan para el saldo al
  pedir otras.
- Solo cuentan los días laborables: ni fines de semana ni festivos (los de prototipo.planificacion.festivos).
"""
from collections import Counter
from datetime import date, timedelta

import frappe
from frappe.utils import cint, escape_html, flt, get_fullname, getdate, now_datetime, today

from prototipo.correo import enviar_correo
from prototipo.hooks import app_title
from prototipo.planificacion.festivos import festivos_entre, nombre_lista
from prototipo.planificacion.semanas import ROLES_PLANTILLA, horas_maximas, jornada_diaria, lunes_de
from prototipo.planificacion.semanas import dias_laborables as laborables_de_semana
from prototipo.prototipo.doctype.planificacion_semana.planificacion_semana import (
	CONCEPTO_VACACIONES,
	FLAG_VACACIONES_ACEPTADAS,
)

CUPO_ANUAL = 23
# Primer año con cómputo de vacaciones: lo anterior lo llevaba Administración a mano
ANIO_INICIO = 2027
# Los días que sobran de un año se gastan hasta el final de este mes del año siguiente
MES_ATRASADOS = 1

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
	[{usuario, nombre, horas_semanales (None si no tiene), dias_vacaciones}]"""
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
			fields=["usuario", "horas_semanales", "dias_vacaciones"],
		)
	}
	resultado = []
	for u in activos:
		d = laborales.get(u.name)
		resultado.append(
			{
				"usuario": u.name,
				"nombre": u.full_name or u.name,
				"horas_semanales": (flt(d.horas_semanales) or None) if d else None,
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
	"""{empleado: (días al año, {año: (días del año, días atrasados añadidos)})}: los días de sus datos
	laborales y los de sus Cupo Vacaciones, que mandan en su año."""
	base = {p["usuario"]: p["dias_vacaciones"] for p in personas()}
	por_anio = {}
	for c in frappe.get_all(
		"Cupo Vacaciones",
		filters={"empleado": ["in", list(empleados) or [""]]},
		fields=["empleado", "anio", "dias", "dias_atrasados"],
	):
		por_anio.setdefault(c.empleado, {})[int(c.anio)] = (int(c.dias or 0), int(c.dias_atrasados or 0))
	return {e: (base.get(e, CUPO_ANUAL), por_anio.get(e, {})) for e in empleados}


# --- Saldo --------------------------------------------------------------------

def saldo_por_anio(fechas, cupos, hasta, base=CUPO_ANUAL):
	"""Saldo de cada año desde ANIO_INICIO hasta `hasta`, gastando `fechas` (días de vacaciones):
	{año: {cupo, usados, restantes, atrasados, atrasados_usados, atrasados_restantes}}.

	- cupos: {año: (días del año, atrasados añadidos)}; los años sin cupo tienen `base` días.
	- atrasados: días que sobraron del año anterior (más los añadidos a mano), gastables en enero.
	- usados / restantes: días del cupo del año gastados y los que quedan (puede ser negativo si
	  se han puesto más vacaciones de la cuenta)."""
	por_anio = Counter(f.year for f in fechas)
	en_enero = Counter(f.year for f in fechas if f.month <= MES_ATRASADOS)
	resultado = {}
	sobrantes = 0
	for anio in range(ANIO_INICIO, hasta + 1):
		cupo, anadidos = cupos.get(anio, (base, 0))
		atrasados = sobrantes + anadidos
		de_atrasados = min(en_enero[anio], atrasados)
		usados = por_anio[anio] - de_atrasados
		resultado[anio] = {
			"cupo": cupo,
			"usados": usados,
			"restantes": cupo - usados,
			"atrasados": atrasados,
			"atrasados_usados": de_atrasados,
			"atrasados_restantes": atrasados - de_atrasados,
		}
		sobrantes = max(0, cupo - usados)
	return resultado


def anio_del_saldo(hoy=None):
	"""Año cuyo saldo se enseña: el actual o, antes de empezar el cómputo, el primero."""
	return max(getdate(hoy or today()).year, ANIO_INICIO)


def saldos(empleados, hoy=None):
	"""Saldo de vacaciones que ve cada persona, a día de hoy:
	{empleado: {anio, cupo, disfrutados, restantes, pendientes, atrasados, anio_atrasados, disponibles}}

	- restantes: días del año que le quedan (sin contar las solicitudes pendientes).
	- atrasados: días del año anterior que aún puede gastar; solo durante enero, después caducan.
	- pendientes: días del año pedidos y aún sin aceptar.
	- disponibles: restantes + atrasados (lo que puede gastar ahora mismo)."""
	empleados = list(empleados)
	if not empleados:
		return {}
	hoy = getdate(hoy or today())
	anio = anio_del_saldo(hoy)
	inicio, fin = date(ANIO_INICIO, 1, 1), date(anio, 12, 31)
	aceptadas = vacaciones_aceptadas(empleados, inicio, fin)
	pendientes = dias_pendientes(solicitudes_pendientes(empleados, inicio, fin))
	cupos = cupos_de(empleados)

	resultado = {}
	for e in empleados:
		base, por_anio = cupos[e]
		del_anio = saldo_por_anio(aceptadas.get(e, set()), por_anio, anio, base)[anio]
		en_enero = hoy.year == anio and hoy.month <= MES_ATRASADOS
		atrasados = del_anio["atrasados_restantes"] if en_enero else 0
		resultado[e] = {
			"anio": anio,
			"cupo": del_anio["cupo"],
			"disfrutados": del_anio["usados"],
			"restantes": del_anio["restantes"],
			"pendientes": sum(1 for d in pendientes.get(e, {}) if d.year == anio),
			"atrasados": atrasados,
			"anio_atrasados": anio - 1,
			"disponibles": del_anio["restantes"] + atrasados,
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
		base, por_anio = cupos_de([empleado])[empleado]
		cuenta = saldo_por_anio(usados, por_anio, fin.year, base)
		# Los años de antes de ANIO_INICIO no tienen saldo: sus días no gastan
		for anio in sorted({d.year for d in dias if d.year >= ANIO_INICIO}):
			if cuenta[anio]["restantes"] < 0:
				pedidos = sum(1 for d in dias if d.year == anio)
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
	persona. Devuelve avisos de las semanas en que, con ellas, supera su máximo de horas."""
	jornada = jornada_diaria(quien["horas_semanales"])
	empleado = quien["usuario"]
	por_semana = {}
	for d in dias:
		por_semana.setdefault(lunes_de(d), []).append(d)

	avisos = []
	for lunes, dias_semana in sorted(por_semana.items()):
		doc = planificacion_de(lunes)
		for d in dias_semana:
			doc.append("asignaciones", {"concepto": CONCEPTO_VACACIONES, "empleado": empleado, "fecha": d, "horas": jornada})
		frappe.flags[FLAG_VACACIONES_ACEPTADAS] = True
		try:
			doc.save(ignore_permissions=True)
		finally:
			frappe.flags[FLAG_VACACIONES_ACEPTADAS] = False

		total = sum(a.horas for a in doc.asignaciones if a.empleado == empleado)
		maximo = horas_maximas(quien["horas_semanales"], laborables_de_semana(lunes))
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
	s = saldo(empleado)
	if s["disponibles"] < 0 and getdate(fecha_fin).year >= ANIO_INICIO:
		resultado["avisos"].insert(
			0,
			f"Con estas vacaciones, {get_fullname(empleado)} tiene {-s['disponibles']} días más de los que le "
			f"corresponden en {s['anio']}.",
		)
	return resultado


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
