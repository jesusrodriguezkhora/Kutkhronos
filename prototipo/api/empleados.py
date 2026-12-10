import frappe
from frappe.utils import cint, flt, validate_email_address

from prototipo.planificacion.semanas import CAMPOS_DIAS, DIAS_SEMANA
from prototipo.roles import (
	ROLES_APP,
	ROLES_ASIGNABLES,
	ROLES_DATOS_LABORALES,
	ROLES_DIRECCION,
	ROLES_CEO_ADMINISTRACION,
	ROLES_SOLO_DIRECCION,
	exigir_rol,
	rol_principal,
	roles_asignables,
	tiene_rol,
)

CAMPOS_USUARIO = [
	"name",
	"email",
	"first_name",
	"last_name",
	"full_name",
	"mobile_no",
	"enabled",
	"creation",
]

USUARIOS_SISTEMA = ("Administrator", "Guest")

# Datos de cada cuenta que solo ven y editan los roles de ROLES_DATOS_LABORALES.
# Están en un DocType aparte (no en User) para que nadie más pueda leerlos, ni siquiera el propio empleado.
DOCTYPE_LABORAL = "Datos Laborales"
CAMPOS_LABORALES = [
	"posicion",
	"salario_anual",
	"horas_semanales",
	*CAMPOS_DIAS,
	"coste_hora",
	"dias_vacaciones",
	"dias_acumulados",
	"vacaciones_2026",
]

# Días de vacaciones al año si no se indican otros (mismo valor que prototipo.vacaciones.CUPO_ANUAL)
DIAS_VACACIONES_POR_DEFECTO = 23


def roles_por_usuario(*roles):
	"""{usuario: {roles}} de los usuarios que tienen alguno de los roles indicados
	(los roles de un usuario se guardan en la tabla hija Has Role)."""
	resultado = {}
	for fila in frappe.get_all(
		"Has Role",
		filters={"role": ["in", roles], "parenttype": "User"},
		fields=["parent", "role"],
	):
		resultado.setdefault(fila.parent, set()).add(fila.role)
	return resultado


def comprobar_gestionable(usuario):
	"""Detiene la petición si el usuario de la sesión no puede modificar o borrar esa cuenta."""
	if usuario in USUARIOS_SISTEMA:
		frappe.throw("Las cuentas del sistema no se pueden modificar.")
	if usuario == frappe.session.user:
		frappe.throw("No puedes modificar ni eliminar tu propia cuenta desde aquí.")
	if not frappe.db.exists("User", usuario):
		frappe.throw("La cuenta no existe.")

	roles = set(frappe.get_roles(usuario))
	if not roles & set(ROLES_APP):
		frappe.throw("Solo se pueden gestionar cuentas de la aplicación.")
	if roles & set(ROLES_SOLO_DIRECCION) and not tiene_rol(*ROLES_DIRECCION):
		frappe.throw("No tienes permiso para modificar esta cuenta.", frappe.PermissionError)


def limpiar_datos(nombre, apellidos, telefono, rol, rol_actual=None):
	"""Normaliza y valida los campos comunes de alta y modificación.
	`rol_actual`: al editar, mantener el rol que ya tiene la cuenta siempre está permitido."""
	nombre = (nombre or "").strip()
	apellidos = (apellidos or "").strip()
	telefono = (telefono or "").strip() or None

	if not nombre:
		frappe.throw("El nombre es obligatorio.")
	if rol != rol_actual and rol not in roles_asignables():
		frappe.throw("No puedes asignar ese rol.", frappe.PermissionError)

	return nombre, apellidos, telefono


def leer_horas_dia(horas_dia):
	"""[lunes, …, viernes] enviados por la SPA (lista o JSON), o None si no se enviaron o están todos
	vacíos (entonces se usa el reparto por defecto, ver DatosLaborales.validar_jornada)."""
	if horas_dia in (None, ""):
		return None
	horas_dia = frappe.parse_json(horas_dia)
	if not isinstance(horas_dia, list) or len(horas_dia) != DIAS_SEMANA:
		frappe.throw("La jornada debe tener las horas de lunes a viernes.")
	horas_dia = [flt(h) for h in horas_dia]
	return horas_dia if any(horas_dia) else None


def guardar_datos_laborales(
	usuario,
	posicion,
	salario_anual,
	horas_semanales,
	dias_vacaciones=None,
	horas_dia=None,
	dias_acumulados=None,
	vacaciones_2026=None,
):
	"""Crea o actualiza los datos laborales de una cuenta. Todos a None significa que no se enviaron
	(la SPA solo los envía a quien puede verlos), y entonces no se tocan. Sin días de vacaciones, los
	de siempre (DIAS_VACACIONES_POR_DEFECTO). Sin jornada de cada día, el reparto por defecto de las
	horas semanales. Días acumulados y vacaciones de 2026 (temporal): sin valor, 0 (ver
	prototipo.vacaciones)."""
	if (
		posicion is None
		and salario_anual is None
		and horas_semanales is None
		and dias_vacaciones is None
		and horas_dia is None
		and dias_acumulados is None
		and vacaciones_2026 is None
	):
		return
	exigir_rol(*ROLES_DATOS_LABORALES)

	posicion = (posicion or "").strip() or None
	salario_anual = flt(salario_anual) or None
	horas_semanales = flt(horas_semanales) or None
	dias_vacaciones = DIAS_VACACIONES_POR_DEFECTO if dias_vacaciones in (None, "") else cint(dias_vacaciones)
	dias_acumulados = cint(dias_acumulados)
	vacaciones_2026 = cint(vacaciones_2026)
	horas_dia = leer_horas_dia(horas_dia) if horas_semanales else None
	if salario_anual is not None and salario_anual < 0:
		frappe.throw("El salario no puede ser negativo.")
	if horas_semanales is not None and not 0 < horas_semanales <= 168:
		frappe.throw("Las horas semanales deben estar entre 0 y 168.")
	if not 0 <= dias_vacaciones <= 366:
		frappe.throw("Los días de vacaciones al año deben estar entre 0 y 366.")
	if not 0 <= dias_acumulados <= 366:
		frappe.throw("Los días de vacaciones acumulados deben estar entre 0 y 366.")
	if not 0 <= vacaciones_2026 <= 366:
		frappe.throw("Las vacaciones que le quedan de 2026 deben estar entre 0 y 366.")

	if frappe.db.exists(DOCTYPE_LABORAL, usuario):
		doc = frappe.get_doc(DOCTYPE_LABORAL, usuario)
	elif (
		not (posicion or salario_anual or horas_semanales or dias_acumulados or vacaciones_2026)
		and dias_vacaciones == DIAS_VACACIONES_POR_DEFECTO
	):
		return  # Todo vacío (o por defecto) y sin registro previo: no hace falta crearlo
	else:
		doc = frappe.new_doc(DOCTYPE_LABORAL)
		doc.usuario = usuario
	doc.posicion = posicion
	doc.salario_anual = salario_anual
	doc.horas_semanales = horas_semanales
	doc.dias_vacaciones = dias_vacaciones
	doc.dias_acumulados = dias_acumulados
	doc.vacaciones_2026 = vacaciones_2026
	# Sin jornada (o sin horas semanales) se vacían los días y validate pone el reparto por defecto
	for campo, horas in zip(CAMPOS_DIAS, horas_dia or [None] * DIAS_SEMANA):
		doc.set(campo, horas)
	doc.save(ignore_permissions=True)


@frappe.whitelist()
def listar_empleados():
	"""Todas las cuentas con algún rol de la aplicación. Solo para CEO y Administración."""
	exigir_rol(*ROLES_CEO_ADMINISTRACION)

	roles = roles_por_usuario(*ROLES_APP, *ROLES_DIRECCION)
	cuentas = [u for u, r in roles.items() if r & set(ROLES_APP) and u not in USUARIOS_SISTEMA]
	if not cuentas:
		return []

	soy_direccion = tiene_rol(*ROLES_DIRECCION)
	ve_laborales = tiene_rol(*ROLES_DATOS_LABORALES)
	laborales = {}
	if ve_laborales:
		for d in frappe.get_all(DOCTYPE_LABORAL, fields=["usuario", *CAMPOS_LABORALES]):
			laborales[d.pop("usuario")] = d

	usuarios = frappe.get_all(
		"User",
		filters={"name": ["in", cuentas]},
		fields=CAMPOS_USUARIO,
		order_by="full_name asc",
	)
	for u in usuarios:
		u["rol"] = rol_principal(roles[u.name])
		# Mismas reglas que comprobar_gestionable, para que la SPA solo muestre los botones útiles
		u["editable"] = u.name != frappe.session.user and (
			soy_direccion or not roles[u.name] & set(ROLES_SOLO_DIRECCION)
		)
		if ve_laborales:
			u.update(laborales.get(u.name) or dict.fromkeys(CAMPOS_LABORALES))
	return usuarios


@frappe.whitelist(methods=["POST"])
def crear_empleado(
	nombre,
	apellidos,
	email,
	password,
	telefono=None,
	rol="Empleado",
	posicion=None,
	salario_anual=None,
	horas_semanales=None,
	dias_vacaciones=None,
	horas_dia=None,
	dias_acumulados=None,
	vacaciones_2026=None,
):
	"""Crea una cuenta con el rol elegido. Solo para CEO y Administración.
	Los datos laborales son opcionales y solo los pueden enviar los roles de ROLES_DATOS_LABORALES."""
	exigir_rol(*ROLES_CEO_ADMINISTRACION)

	nombre, apellidos, telefono = limpiar_datos(nombre, apellidos, telefono, rol)
	email = (email or "").strip().lower()

	if not email:
		frappe.throw("El correo es obligatorio.")
	validate_email_address(email, throw=True)
	if frappe.db.exists("User", email):
		frappe.throw("Ya existe una cuenta con ese correo.")
	if not password:
		frappe.throw("La contraseña es obligatoria.")

	usuario = frappe.get_doc(
		{
			"doctype": "User",
			"email": email,
			"first_name": nombre,
			"last_name": apellidos,
			"mobile_no": telefono,
			"send_welcome_email": 0,
			"new_password": password,
			"roles": [{"role": r} for r in ROLES_ASIGNABLES[rol]],
		}
	)
	usuario.insert(ignore_permissions=True)
	guardar_datos_laborales(
		usuario.name, posicion, salario_anual, horas_semanales, dias_vacaciones, horas_dia, dias_acumulados, vacaciones_2026
	)

	return {"name": usuario.name}


@frappe.whitelist(methods=["POST"])
def modificar_empleado(
	usuario,
	nombre,
	apellidos=None,
	telefono=None,
	rol="Empleado",
	activo=1,
	password=None,
	posicion=None,
	salario_anual=None,
	horas_semanales=None,
	dias_vacaciones=None,
	horas_dia=None,
	dias_acumulados=None,
	vacaciones_2026=None,
):
	"""Modifica los datos, el rol, el estado y, opcionalmente, la contraseña y los datos laborales
	de una cuenta. Solo para CEO y Administración."""
	exigir_rol(*ROLES_CEO_ADMINISTRACION)
	comprobar_gestionable(usuario)

	doc = frappe.get_doc("User", usuario)
	rol_actual = rol_principal({r.role for r in doc.roles})
	nombre, apellidos, telefono = limpiar_datos(nombre, apellidos, telefono, rol, rol_actual)

	doc.first_name = nombre
	doc.last_name = apellidos
	doc.mobile_no = telefono
	doc.enabled = 1 if cint(activo) else 0
	if password:
		doc.new_password = password

	# Si cambia el rol, se sustituyen los roles de la aplicación; el resto (System Manager…) se mantienen
	if rol != rol_actual:
		doc.set("roles", [r for r in doc.roles if r.role not in ROLES_APP])
		for r in ROLES_ASIGNABLES[rol]:
			doc.append("roles", {"role": r})

	doc.save(ignore_permissions=True)
	guardar_datos_laborales(
		usuario, posicion, salario_anual, horas_semanales, dias_vacaciones, horas_dia, dias_acumulados, vacaciones_2026
	)


@frappe.whitelist(methods=["POST"])
def eliminar_empleado(usuario):
	"""Borra de la base de datos una cuenta. Solo para CEO y Administración."""
	exigir_rol(*ROLES_CEO_ADMINISTRACION)
	comprobar_gestionable(usuario)

	try:
		# Los datos laborales enlazan con la cuenta: se borran antes para que no la bloqueen
		if frappe.db.exists(DOCTYPE_LABORAL, usuario):
			frappe.delete_doc(DOCTYPE_LABORAL, usuario, ignore_permissions=True)
		frappe.delete_doc("User", usuario, ignore_permissions=True)
	except frappe.LinkExistsError:
		frappe.throw(
			"No se puede eliminar la cuenta porque hay registros vinculados a ella. "
			"Desactívala en su lugar."
		)
