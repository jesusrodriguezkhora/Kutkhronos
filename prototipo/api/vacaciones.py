"""Planificación > Vacaciones: calendario de las vacaciones de todo el equipo y sus solicitudes.

- Todos los roles de la aplicación ven las vacaciones de todos (aceptadas y pendientes).
- Los empleados y la coordinación piden las suyas y pueden retirar sus solicitudes pendientes.
- Coordinación, CEO y Administración (ROLES_APRUEBAN_VACACIONES) las aceptan o las rechazan con un
  motivo, y pueden ponérselas directamente a otros (nunca a sí mismos). La persona recibe un correo en
  todos los casos.

Las reglas (días de cada uno, atrasados, días libres) están en prototipo.vacaciones."""
import calendar
from datetime import date

import frappe
from frappe.utils import cint, get_fullname, today

from prototipo import vacaciones
from prototipo.planificacion.festivos import festivos_detalle
from prototipo.roles import ROLES_APP, ROLES_APRUEBAN_VACACIONES, exigir_rol, tiene_rol

# Inicial de cada día de la semana (0 = lunes), para la cabecera del calendario
INICIALES_DIA = ("L", "M", "X", "J", "V", "S", "D")

# Meses que se cargan de una vez en el calendario (la SPA pide más al desplazarse) y máximo permitido
MESES_CALENDARIO = 4
MAXIMO_MESES_CALENDARIO = 24

# Solicitudes propias que se devuelven, de la más reciente a la más antigua
MAXIMO_MIS_SOLICITUDES = 30

CAMPOS_SOLICITUD = ["name", "empleado", "fecha_inicio", "fecha_fin", "dias", "estado", "motivo_rechazo", "revisado_por", "fecha_revision", "creation"]


def aprueba():
	return tiene_rol(*ROLES_APRUEBAN_VACACIONES)


def meses_desde(anio, mes, cuantos):
	"""[(año, mes)] de `cuantos` meses seguidos desde anio/mes."""
	resultado = []
	for i in range(cuantos):
		indice = anio * 12 + mes - 1 + i
		resultado.append((indice // 12, indice % 12 + 1))
	return resultado


@frappe.whitelist()
def obtener_calendario(anio, mes, meses=MESES_CALENDARIO):
	"""Calendario de `meses` meses desde anio/mes: un día por columna y una fila por persona (la de la
	sesión, primero), con sus vacaciones aceptadas y pendientes.

	- meses: [{anio, mes, dias (cuántos)}], para la fila de los meses de la cabecera.
	- dias: [{fecha, dia, inicial, fin_de_semana, festivo (descripción o None)}]
	- personas: [{usuario, nombre, activa, saldo (solo para quien aprueba)}]
	- celdas: {usuario: {fecha: {"estado": "aceptada"} | {"estado": "pendiente", "solicitud": nombre}}}
	- festivos: fechas festivas del año anterior al siguiente, para contar los días laborables de un
	  periodo que se elige en varios meses."""
	exigir_rol(*ROLES_APP)
	anio, mes, cuantos = cint(anio), cint(mes), min(max(cint(meses), 1), MAXIMO_MESES_CALENDARIO)
	if not 1 <= mes <= 12 or not 2000 <= anio <= 2100:
		frappe.throw("Mes no válido.")

	lista_meses = meses_desde(anio, mes, cuantos)
	primero = date(anio, mes, 1)
	ultimo_anio, ultimo_mes = lista_meses[-1]
	ultimo = date(ultimo_anio, ultimo_mes, calendar.monthrange(ultimo_anio, ultimo_mes)[1])

	festivos = {f["fecha"]: f["descripcion"] for f in festivos_detalle(primero, ultimo)}
	dias = []
	for a, m in lista_meses:
		for n in range(1, calendar.monthrange(a, m)[1] + 1):
			d = date(a, m, n)
			dias.append(
				{
					"fecha": d,
					"dia": n,
					"inicial": INICIALES_DIA[d.weekday()],
					"fin_de_semana": d.weekday() >= 5,
					"festivo": festivos.get(d),
				}
			)

	aceptadas = vacaciones.vacaciones_aceptadas(inicio=primero, fin=ultimo)
	pendientes = vacaciones.dias_pendientes(vacaciones.solicitudes_pendientes(inicio=primero, fin=ultimo))

	# Todo el equipo y, al final, quien tenga vacaciones esos meses aunque ya no esté activo
	personas = [{"usuario": p["usuario"], "nombre": p["nombre"], "activa": True} for p in vacaciones.personas()]
	activas = {p["usuario"] for p in personas}
	for usuario in sorted((set(aceptadas) | set(pendientes)) - activas, key=lambda u: get_fullname(u).lower()):
		personas.append({"usuario": usuario, "nombre": get_fullname(usuario), "activa": False})
	# La persona de la sesión, la primera, para que se encuentre enseguida
	yo = frappe.session.user
	personas.sort(key=lambda p: p["usuario"] != yo)

	if aprueba():
		de_cada_uno = vacaciones.saldos(activas)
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
			# mandan las aceptadas
			celdas.setdefault(usuario, {}).setdefault(str(f), {"estado": "pendiente", "solicitud": solicitud})

	return {
		"anio": anio,
		"mes": mes,
		"meses": [{"anio": a, "mes": m, "dias": calendar.monthrange(a, m)[1]} for a, m in lista_meses],
		"hoy": today(),
		"dias": dias,
		"personas": personas,
		"celdas": celdas,
		"festivos": [f["fecha"] for f in festivos_detalle(date(anio - 1, 1, 1), date(ultimo_anio + 1, 12, 31))],
		"yo": yo,
		"puede_solicitar": yo in activas,
		"aprueba": aprueba(),
		"anio_inicio": vacaciones.ANIO_INICIO,
	}


@frappe.whitelist()
def obtener_solicitudes():
	"""Lo que acompaña al calendario:
	- puede_solicitar / saldo: si la persona de la sesión tiene vacaciones y su saldo (ver
	  prototipo.vacaciones.saldos).
	- mias: sus solicitudes, de la más reciente a la más antigua.
	- pendientes: para quien aprueba, las solicitudes pendientes de los demás (con el saldo de cada
	  persona para decidir; las suyas las revisa otra persona).
	- personas: para quien aprueba, a quién le puede poner vacaciones (a todos menos a sí mismo)."""
	exigir_rol(*ROLES_APP)
	yo = frappe.session.user
	equipo = vacaciones.personas()
	puede_solicitar = any(p["usuario"] == yo for p in equipo)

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
		pendientes = [s for s in vacaciones.solicitudes_pendientes() if s.empleado != yo]
		de_cada_uno = vacaciones.saldos({s.empleado for s in pendientes})
		for s in pendientes:
			s["nombre"] = get_fullname(s.empleado)
			s["saldo"] = de_cada_uno.get(s.empleado)

	return {
		"puede_solicitar": puede_solicitar,
		"aprueba": aprueba(),
		"saldo": vacaciones.saldo(yo) if puede_solicitar else None,
		"mias": mias,
		"pendientes": pendientes,
		"personas": [{"usuario": p["usuario"], "nombre": p["nombre"]} for p in equipo if p["usuario"] != yo]
		if aprueba()
		else [],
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
def asignar(empleado, fecha_inicio, fecha_fin):
	"""Quien aprueba pone vacaciones directamente a otra persona (quedan aceptadas)."""
	exigir_rol(*ROLES_APRUEBAN_VACACIONES)
	return vacaciones.asignar_vacaciones(empleado, fecha_inicio, fecha_fin)


@frappe.whitelist(methods=["POST"])
def anular(solicitud):
	"""Retira una solicitud propia que aún está pendiente."""
	exigir_rol(*ROLES_APP)
	vacaciones.anular_solicitud(solicitud, frappe.session.user)
	return {"ok": True}


@frappe.whitelist(methods=["POST"])
def aceptar(solicitud):
	"""Acepta una solicitud pendiente de otra persona; se le avisa por correo."""
	exigir_rol(*ROLES_APRUEBAN_VACACIONES)
	return vacaciones.aceptar_solicitud(solicitud)


@frappe.whitelist(methods=["POST"])
def rechazar(solicitud, motivo):
	"""Rechaza una solicitud pendiente de otra persona con un motivo, que se le envía por correo."""
	exigir_rol(*ROLES_APRUEBAN_VACACIONES)
	return vacaciones.rechazar_solicitud(solicitud, motivo)
