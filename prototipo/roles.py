import frappe

ROL_EMPLEADO = "Empleado"
ROL_COORDINADOR = "Coordinador"
ROL_CEO = "CEO"
ROL_ADMINISTRACION = "Administracion"

ROLES_APP = (ROL_EMPLEADO, ROL_COORDINADOR, ROL_CEO, ROL_ADMINISTRACION)

# Roles que gestionan proyectos, clientes y empleados
ROLES_GESTION = (ROL_COORDINADOR, ROL_CEO, ROL_ADMINISTRACION)

# CEO y Administración: los únicos que entran en Recursos > Empleados y el panel
# del CEO. Coordinación tiene Pipeline, Estado, Clientes, Planificación y Plan de facturación (ROLES_GESTION);
# Facturas, Importar facturas, Empleados y Coste hora son solo de CEO y Administración.
ROLES_CEO_ADMINISTRACION = (ROL_CEO, ROL_ADMINISTRACION)

# Quién acepta o rechaza las solicitudes de vacaciones y puede ponérselas directamente a otros
# (nunca las suyas: esas las tiene que aceptar otra persona)
ROLES_APRUEBAN_VACACIONES = (ROL_COORDINADOR, *ROLES_CEO_ADMINISTRACION)

# Roles de dirección: sus cuentas solo las pueden modificar o borrar otros usuarios de dirección.
# System Manager es el rol de administrador de Frappe (el usuario Administrator siempre lo tiene).
ROLES_DIRECCION = (ROL_CEO, ROL_ADMINISTRACION, "System Manager")

# Cuentas que solo puede modificar o borrar dirección: las de dirección y las de los coordinadores.
# (Coordinación ya no entra en Recursos > Empleados: la página y su API son solo de CEO y Administración.)
ROLES_SOLO_DIRECCION = (ROL_COORDINADOR, *ROLES_DIRECCION)

# Roles que suben archivos desde la página Carga de la SPA
ROLES_CARGA_ARCHIVOS = (ROL_CEO, ROL_ADMINISTRACION)

# Roles que ven y editan los datos laborales (posición, salario, horas, coste por hora)
ROLES_DATOS_LABORALES = ROLES_DIRECCION

# Rol que se elige en la SPA → roles de Frappe que recibe la cuenta.
# Los coordinadores también son empleados (imputan horas).
# CEO no se puede asignar desde la SPA (ver roles_asignables), pero se mantiene en las cuentas que ya lo tienen.
ROLES_ASIGNABLES = {
	ROL_EMPLEADO: [ROL_EMPLEADO],
	ROL_COORDINADOR: [ROL_EMPLEADO, ROL_COORDINADOR],
	ROL_CEO: [ROL_CEO],
	ROL_ADMINISTRACION: [ROL_ADMINISTRACION],
}

# De mayor a menor: el rol que se muestra de una cuenta es el primero de esta lista que tenga
ORDEN_ROLES = (ROL_ADMINISTRACION, ROL_CEO, ROL_COORDINADOR, ROL_EMPLEADO)


def tiene_rol(*roles):
	"""True si el usuario de la sesión tiene alguno de los roles indicados."""
	return bool(set(roles) & set(frappe.get_roles()))


def exigir_rol(*roles):
	"""Detiene la petición con un error de permisos si el usuario no tiene ninguno de los roles."""
	if not tiene_rol(*roles):
		frappe.throw("No tienes permiso para realizar esta acción.", frappe.PermissionError)


def rol_principal(roles):
	"""El rol de la aplicación más alto de una colección de roles, o None si no tiene ninguno."""
	return next((r for r in ORDEN_ROLES if r in roles), None)


def roles_asignables():
	"""Roles que el usuario de la sesión puede dar a otras cuentas. CEO no se asigna desde la SPA.
	Dirección da cualquiera de los demás; un coordinador, solo Empleado."""
	if tiene_rol(*ROLES_DIRECCION):
		return [ROL_EMPLEADO, ROL_COORDINADOR, ROL_ADMINISTRACION]
	return [ROL_EMPLEADO]

# Dashboard de la SPA según el perfil del usuario. Se evalúa en este orden: una cuenta con varios
# roles (por ejemplo, CEO y coordinador a la vez) ve el dashboard del primero que tenga.
# Sin ninguno de estos roles, ve el dashboard general.
DASHBOARD_CEO = "ceo"
DASHBOARD_ADMINISTRACION = "administracion"
DASHBOARD_COORDINACION = "coordinacion"
DASHBOARD_GENERAL = "general"

DASHBOARDS_POR_ROL = (
	(ROL_CEO, DASHBOARD_CEO),
	(ROL_ADMINISTRACION, DASHBOARD_ADMINISTRACION),
	(ROL_COORDINADOR, DASHBOARD_COORDINACION),
)


def dashboard_del_usuario(roles=None):
	"""Clave del dashboard que corresponde a unos roles (por defecto, los del usuario de la sesión)."""
	roles = set(frappe.get_roles() if roles is None else roles)
	return next((d for rol, d in DASHBOARDS_POR_ROL if rol in roles), DASHBOARD_GENERAL)
