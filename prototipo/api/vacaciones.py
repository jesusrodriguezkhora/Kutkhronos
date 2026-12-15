"""Planificación > Vacaciones: calendario de las vacaciones de todo el equipo y sus solicitudes.

- Todos los roles de la aplicación ven las vacaciones de todos (aceptadas y pendientes).
- Los empleados y la coordinación piden las suyas y pueden retirar sus solicitudes pendientes.
- Coordinación, CEO y Administración (ROLES_APRUEBAN_VACACIONES) las aceptan o las rechazan con un
  motivo, y pueden ponérselas directamente a otros (nunca a sí mismos). La persona recibe un correo en
  todos los casos. También pueden borrar las de los demás (sin correo).

Las reglas (días de cada uno, atrasados, días libres) están en prototipo.vacaciones."""
import calendar
from datetime import date

import frappe
from frappe.utils import cint, get_fullname, getdate, today

from prototipo import vacaciones
from prototipo.planificacion.festivos import festivos_detalle
from prototipo.prototipo.doctype.ventana_vacaciones.ventana_vacaciones import TIPOS
from prototipo.roles import (
	ROLES_APP,
	ROLES_APRUEBAN_VACACIONES,
	ROLES_CEO_ADMINISTRACION,
	exigir_rol,
	tiene_rol,
)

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


def gestiona_ventanas():
	"""CEO y Administración crean, cambian y borran las ventanas de vacaciones; el resto las ve."""
	return tiene_rol(*ROLES_CEO_ADMINISTRACION)


def ventanas_vigentes():
	"""Ventanas desde el 1 de enero del año pasado: las que se muestran y con las que la SPA calcula
	los días fuera de ventana al pedir."""
	return vacaciones.ventanas(date(getdate(today()).year - 1, 1, 1), date(2100, 12, 31))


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
		mapas = {}
		for s in pendientes:
			s["nombre"] = get_fullname(s.empleado)
			s["saldo"] = de_cada_uno.get(s.empleado)
			# Días de la solicitud fuera de las ventanas (solo en los años que tienen ventanas)
			fuera = 0
			for d in vacaciones.dias_laborables(s.fecha_inicio, s.fecha_fin):
				if d.year not in mapas:
					mapas[d.year] = vacaciones.mapa_ventanas(d.year)
				fuera += 1 if mapas[d.year] and d not in mapas[d.year] else 0
			s["fuera_ventana"] = fuera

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
		"ventanas": ventanas_vigentes(),
		"gestiona_ventanas": gestiona_ventanas(),
		"maximo_fuera_ventana": vacaciones.MAXIMO_FUERA_VENTANA,
	}


@frappe.whitelist(methods=["POST"])
def solicitar(fecha_inicio, fecha_fin):
	"""La persona de la sesión pide vacaciones de fecha_inicio a fecha_fin (ambas incluidas). Cuentan
	solo los días laborables. Si con ellas pasa de los días fuera de ventana, se pide igual y se avisa."""
	exigir_rol(*ROLES_APP)
	doc = vacaciones.crear_solicitud(frappe.session.user, fecha_inicio, fecha_fin)
	aviso = vacaciones.aviso_fuera_de_ventana(frappe.session.user, doc.fecha_inicio, doc.fecha_fin)
	return {"solicitud": doc.name, "dias": doc.dias, "avisos": [aviso] if aviso else []}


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


@frappe.whitelist()
def listar_borrables(anio):
	"""Vacaciones de los demás de un año que quien aprueba puede borrar (ver
	prototipo.vacaciones.vacaciones_borrables)."""
	exigir_rol(*ROLES_APRUEBAN_VACACIONES)
	anio = cint(anio)
	if not 2000 <= anio <= 2100:
		frappe.throw("Año no válido.")
	return {"anio": anio, "vacaciones": vacaciones.vacaciones_borrables(anio)}


@frappe.whitelist(methods=["POST"])
def borrar(elementos):
	"""Borra vacaciones de otras personas: solicitudes (en cualquier estado; si estaban aceptadas, también
	sus días de la planificación) y días puestos a mano en la planificación. No se avisa por correo."""
	exigir_rol(*ROLES_APRUEBAN_VACACIONES)
	if isinstance(elementos, str):
		elementos = frappe.parse_json(elementos)
	if not isinstance(elementos, list):
		frappe.throw("Lista de vacaciones no válida.")
	return vacaciones.borrar_vacaciones(elementos)


# --- Ventanas -----------------------------------------------------------------

@frappe.whitelist()
def listar_ventanas(anio):
	"""Ventanas que tocan algún día de un año. Las ven todos los roles de la aplicación."""
	exigir_rol(*ROLES_APP)
	anio = cint(anio)
	if not 2000 <= anio <= 2100:
		frappe.throw("Año no válido.")
	return vacaciones.ventanas(date(anio, 1, 1), date(anio, 12, 31))


@frappe.whitelist(methods=["POST"])
def guardar_ventana(nombre, tipo, fecha_inicio, fecha_fin, nota=None, ventana=None):
	"""Crea una ventana o, con `ventana`, cambia una que ya existe. Solo CEO y Administración."""
	exigir_rol(*ROLES_CEO_ADMINISTRACION)
	if tipo not in TIPOS:
		frappe.throw("Tipo de ventana no válido.")
	if ventana:
		if not frappe.db.exists("Ventana Vacaciones", ventana):
			frappe.throw("La ventana ya no existe.")
		doc = frappe.get_doc("Ventana Vacaciones", ventana)
	else:
		doc = frappe.new_doc("Ventana Vacaciones")
	doc.update(
		{
			"nombre": nombre,
			"tipo": tipo,
			"fecha_inicio": getdate(fecha_inicio),
			"fecha_fin": getdate(fecha_fin),
			"nota": (nota or "").strip() or None,
		}
	)
	doc.save(ignore_permissions=True)
	return {"ventana": doc.name}


@frappe.whitelist(methods=["POST"])
def eliminar_ventana(ventana):
	"""Borra una ventana. Solo CEO y Administración."""
	exigir_rol(*ROLES_CEO_ADMINISTRACION)
	if frappe.db.exists("Ventana Vacaciones", ventana):
		frappe.delete_doc("Ventana Vacaciones", ventana, ignore_permissions=True)
	return {"ok": True}


@frappe.whitelist()
def estado_cierre(ventana):
	"""Quién tiene ya las vacaciones de un cierre obligatorio y cuántos días se le pondrían a cada uno.
	Solo CEO y Administración."""
	exigir_rol(*ROLES_CEO_ADMINISTRACION)
	return vacaciones.estado_cierre(ventana)


@frappe.whitelist(methods=["POST"])
def aplicar_cierre(ventana, empleados):
	"""Pone las vacaciones de un cierre obligatorio a las personas elegidas. Solo CEO y Administración."""
	exigir_rol(*ROLES_CEO_ADMINISTRACION)
	return vacaciones.aplicar_cierre(ventana, frappe.parse_json(empleados) or [])
