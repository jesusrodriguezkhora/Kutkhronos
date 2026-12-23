import frappe
from frappe.utils import get_fullname

from prototipo.reglas_proyecto import para_spa
from prototipo.roles import (
	ROL_EMPLEADO,
	ROLES_APP,
	ROLES_APRUEBAN_VACACIONES,
	ROLES_CARGA_ARCHIVOS,
	ROLES_CEO_ADMINISTRACION,
	ROLES_DATOS_LABORALES,
	ROLES_GESTION,
	dashboard_del_usuario,
	roles_asignables,
	tiene_rol,
)


@frappe.whitelist()
def mi_perfil():
	"""Datos del usuario de la sesión y los módulos de la SPA a los que tiene acceso."""
	es_gestion = tiene_rol(*ROLES_GESTION)
	# CEO y Administración. Coordinación tiene Pipeline, Estado, Clientes, Planificación y Plan de facturación
	es_direccion = tiene_rol(*ROLES_CEO_ADMINISTRACION)
	imputa_horas = tiene_rol(ROL_EMPLEADO)

	roles = [r for r in frappe.get_roles() if r in ROLES_APP]

	# El orden del menú y la página de entrada los decide NAVEGACION en la SPA (src/navegacion.jsx).
	# Las APIs de cada módulo comprueban los mismos roles.
	modulos = []
	if roles:
		# Todos los perfiles tienen dashboard; cuál ve cada uno lo indica "dashboard"
		modulos.append("dashboard")
	if es_gestion:
		modulos += [
			"proyectos",  # Proyectos > Pipeline (crear y editar proyectos)
			"estado_proyectos",  # Proyectos > Estado (gastos y márgenes de cada proyecto aceptado)
			"clientes",  # Recursos > Clientes
			# Planificación > Planificación de horas. Los empleados no la ven: solo ven lo suyo (su carga
			# de horas, con lo que tienen planificado) y las vacaciones de todos.
			"planificacion",
			"plan_facturacion",  # Facturación > Plan de facturación (antes «Histórico»)
		]
	if es_direccion:
		modulos += [
			"empleados",  # Recursos > Empleados (con la pestaña Coste hora)
			"facturas",  # Facturación > Facturas (las facturas reales)
			"importar_facturas",  # Facturación > Importar facturas (temporal, ver prototipo.api.importar_facturas)
		]
	if imputa_horas or es_gestion:
		# Carga: empleados y coordinadores imputan sus horas. CEO y Administración la ven, pero no cargan
		# (lo cargado frente a lo planificado está en Planificación de horas)
		modulos.append("imputacion")
	if roles:
		# Planificación > Vacaciones: todos ven las de todos; quien está en la plantilla las pide y
		# coordinación, CEO y Administración las aceptan o rechazan (ver prototipo.api.vacaciones)
		modulos.append("vacaciones")
	if tiene_rol(*ROLES_CARGA_ARCHIVOS):
		# Carga: subida de archivos (solo CEO y Administración, ver prototipo.api.carga)
		modulos.append("carga_archivos")

	return {
		"usuario": frappe.session.user,
		"nombre": get_fullname(frappe.session.user),
		"roles": roles,
		"modulos": modulos,
		# Dashboard que ve: "ceo", "administracion", "coordinacion" o "general" (ver roles.DASHBOARDS_POR_ROL)
		"dashboard": dashboard_del_usuario(roles),
		# Si tiene tabla de carga de horas propia (CEO y Administración no cargan horas)
		"imputa_horas": imputa_horas,
		# Si edita la planificación de horas (solo la ven los roles de gestión, y todos ellos la editan)
		"edita_planificacion": es_gestion,
		# Roles que puede dar al crear o editar cuentas en la página Empleados
		"roles_asignables": roles_asignables() if es_direccion else [],
		# Si ve y edita posición, salario, horas y coste por hora en la página Empleados
		"ve_datos_laborales": es_direccion and tiene_rol(*ROLES_DATOS_LABORALES),
		# Si acepta o rechaza solicitudes de vacaciones
		"aprueba_vacaciones": tiene_rol(*ROLES_APRUEBAN_VACACIONES),
		# Estados, tipos y reglas de los proyectos (prototipo/reglas_proyecto.py), para src/proyectos/opciones.js
		"reglas_proyecto": para_spa(),
	}