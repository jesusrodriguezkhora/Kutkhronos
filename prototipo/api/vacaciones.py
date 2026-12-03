"""Planificación > Vacaciones: calendario de las vacaciones de toda la plantilla y sus solicitudes.

- Todos los roles de la aplicación ven las vacaciones de todos (aceptadas y pendientes).
- Quien está en la plantilla (empleados y coordinación con horas semanales) pide las suyas y puede
  retirar sus solicitudes pendientes.
- CEO y Administración (ROLES_APRUEBAN_VACACIONES) las aceptan o las rechazan con un motivo; quien las
  pidió recibe un correo en los dos casos.

Las reglas (saldo, atrasados, días libres) están en prototipo.vacaciones."""
import calendar
from datetime import date

import frappe
from frappe.utils import cint, get_fullname, today

from prototipo import vacaciones
from prototipo.planificacion.festivos import festivos_detalle
from prototipo.planificacion.semanas import plantilla
from prototipo.roles import ROLES_APP, ROLES_APRUEBAN_VACACIONES, exigir_rol, tiene_rol

# Inicial de cada día de la semana (0 = lunes), para la cabecera del calendario
INICIALES_DIA = ("L", "M", "X", "J", "V", "S", "D")

# Solicitudes propias que se devuelven, de la más reciente a la más antigua
MAXIMO_MIS_SOLICITUDES = 30

CAMPOS_SOLICITUD = ["name", "empleado", "fecha_inicio", "fecha_fin", "dias", "estado", "motivo_rechazo", "revisado_por", "fecha_revision", "creation"]


def aprueba():
	return tiene_rol(*ROLES_APRUEBAN_VACACIONES)


@frappe.whitelist()
def obtener_calendario(anio, mes):
	"""Calendario de un mes: un día por columna y una fila por persona de la plantilla (la persona de la
	sesión, primero), con sus vacaciones aceptadas y pendientes.

	- dias: [{fecha, dia, inicial, fin_de_semana, festivo (descripción o None)}]
	- personas: [{usuario, nombre, en_plantilla, saldo (solo para quien aprueba)}]
	- celdas: {usuario: {fecha: {"estado": "aceptada"} | {"estado": "pendiente", "solicitud": nombre}}}
	- festivos: fechas festivas del año anterior al siguiente, para contar los días laborables de un
	  periodo que se elige en varios meses."""
	exigir_rol(*ROLES_APP)
	anio, mes = cint(anio), cint(mes)
	if not 1 <= mes <= 12 or not 2000 <= anio <= 2100:
		frappe.throw("Mes no válido.")

	primero = date(anio, mes, 1)
	ultimo = date(anio, mes, calendar.monthrange(anio, mes)[1])
	festivos = {f["fecha"]: f["descripcion"] for f in festivos_detalle(primero, ultimo)}
	dias = [
		{
			"fecha": d,
			"dia": d.day,
			"inicial": INICIALES_DIA[d.weekday()],
			"fin_de_semana": d.weekday() >= 5,
			"festivo": festivos.get(d),
		}
		for d in (date(anio, mes, n) for n in range(1, ultimo.day + 1))
	]

	aceptadas = vacaciones.vacaciones_aceptadas(inicio=primero, fin=ultimo)
	pendientes = vacaciones.dias_pendientes(vacaciones.solicitudes_pendientes(inicio=primero, fin=ultimo))

	# La plantilla y, al final, quien tenga vacaciones ese mes aunque ya no esté en ella
	personas = [{"usuario": e["usuario"], "nombre": e["nombre"], "en_plantilla": True} for e in plantilla()]
	en_plantilla = {p["usuario"] for p in personas}
	for usuario in sorted((set(aceptadas) | set(pendientes)) - en_plantilla, key=lambda u: get_fullname(u).lower()):
		personas.append({"usuario": usuario, "nombre": get_fullname(usuario), "en_plantilla": False})
	# La persona de la sesión, la primera, para que se encuentre enseguida
	yo = frappe.session.user
	personas.sort(key=lambda p: p["usuario"] != yo)

	if aprueba():
		de_cada_uno = vacaciones.saldos(en_plantilla)
		for p in personas:
			p["saldo"] = de_cada_uno.get(p["usuario"])

	celdas = {}
	for usuario, fechas in aceptadas.items():
		for f in fechas:
			celdas.setdefault(usuario, {})[str(f)] = {"estado": "aceptada"}
	for usuario, por_dia in pendientes.items():
		for f, solicitud in por_dia.items():
			if f < primero or f > ultimo:
				continue
			# Si un día está aceptado y además pedido (p. ej., Administración lo ha puesto a mano después),
			# manda la planificación
			celdas.setdefault(usuario, {}).setdefault(str(f), {"estado": "pendiente", "solicitud": solicitud})

	return {
		"anio": anio,
		"mes": mes,
		"hoy": today(),
		"dias": dias,
		"personas": personas,
		"celdas": celdas,
		"festivos": [f["fecha"] for f in festivos_detalle(date(anio - 1, 1, 1), date(anio + 1, 12, 31))],
		"yo": yo,
		"puede_solicitar": yo in en_plantilla,
		"aprueba": aprueba(),
		"anio_inicio": vacaciones.ANIO_INICIO,
	}


@frappe.whitelist()
def obtener_solicitudes():
	"""Lo que acompaña al calendario:
	- saldo: el de la persona de la sesión, si está en la plantilla (ver prototipo.vacaciones.saldos).
	- mias: sus solicitudes, de la más reciente a la más antigua.
	- pendientes: para CEO y Administración, todas las solicitudes pendientes (con el saldo de cada
	  persona para decidir)."""
	exigir_rol(*ROLES_APP)
	yo = frappe.session.user
	en_plantilla = vacaciones.miembro_de_plantilla(yo) is not None

	mias = frappe.get_all(
		"Solicitud Vacaciones",
		filters={"empleado": yo},
		fields=CAMPOS_SOLICITUD,
		order_by="fecha_inicio desc, creation desc",
		limit_page_length=MAXIMO_MIS_SOLICITUDES,
	)
	for s in mias:
		s["revisado_por"] = get_fullname(s.revisado_por) if s.revisado_por else None

	pendientes = []
	if aprueba():
		pendientes = vacaciones.solicitudes_pendientes()
		de_cada_uno = vacaciones.saldos({s.empleado for s in pendientes})
		for s in pendientes:
			s["nombre"] = get_fullname(s.empleado)
			s["saldo"] = de_cada_uno.get(s.empleado)

	return {
		"en_plantilla": en_plantilla,
		"aprueba": aprueba(),
		"saldo": vacaciones.saldo(yo) if en_plantilla else None,
		"mias": mias,
		"pendientes": pendientes,
		"anio_inicio": vacaciones.ANIO_INICIO,
	}


@frappe.whitelist(methods=["POST"])
def solicitar(fecha_inicio, fecha_fin):
	"""La persona de la sesión pide vacaciones de fecha_inicio a fecha_fin (ambas incluidas). Cuentan
	solo los días laborables."""
	exigir_rol(*ROLES_APP)
	doc = vacaciones.crear_solicitud(frappe.session.user, fecha_inicio, fecha_fin)
	return {"solicitud": doc.name, "dias": doc.dias}


@frappe.whitelist(methods=["POST"])
def anular(solicitud):
	"""Retira una solicitud propia que aún está pendiente."""
	exigir_rol(*ROLES_APP)
	vacaciones.anular_solicitud(solicitud, frappe.session.user)
	return {"ok": True}


@frappe.whitelist(methods=["POST"])
def aceptar(solicitud):
	"""Acepta una solicitud pendiente (CEO y Administración): sus días pasan a la planificación y se
	avisa por correo a quien la pidió."""
	exigir_rol(*ROLES_APRUEBAN_VACACIONES)
	return vacaciones.aceptar_solicitud(solicitud)


@frappe.whitelist(methods=["POST"])
def rechazar(solicitud, motivo):
	"""Rechaza una solicitud pendiente con un motivo (CEO y Administración), que se envía por correo."""
	exigir_rol(*ROLES_APRUEBAN_VACACIONES)
	return vacaciones.rechazar_solicitud(solicitud, motivo)
