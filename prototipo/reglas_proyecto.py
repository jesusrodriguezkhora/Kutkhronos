"""Reglas de negocio de los proyectos: sus estados, sus tipos y qué se puede hacer en cada uno.

Es la única fuente de estas reglas: el servidor las importa de aquí y el SPA las recibe en
prototipo.api.sesion.mi_perfil (ver para_spa). Para cambiar una regla, se cambia aquí y nada más.
Las opciones de los campos estado y tipo del DocType Proyecto (proyecto.json) tienen que coincidir
con ESTADOS y TIPOS."""

# Estados, en el orden del campo estado
ESTADO_OPORTUNIDAD = "Oportunidad"
ESTADO_PROPUESTA = "Propuesta"
ESTADO_ACEPTADO = "Aceptado"
ESTADO_RECHAZADO = "Rechazado"
# Un proyecto cerrado ya no admite cambios ni horas (imputadas o planificadas), pero sigue contando en
# los históricos e indicadores. Solo se cierra un proyecto aceptado y solo CEO y Administración lo
# reabren (vuelve a aceptado).
ESTADO_CERRADO = "Cerrado"
ESTADOS = (ESTADO_OPORTUNIDAD, ESTADO_PROPUESTA, ESTADO_ACEPTADO, ESTADO_RECHAZADO, ESTADO_CERRADO)

# Tipos, en el orden del campo tipo
TIPO_LICITACION = "Licitación"
TIPO_CONTRATO_MENOR = "Contrato menor"
TIPO_CONTRATO_PRIVADO = "Contrato privado"
TIPO_ACUERDO_MARCO = "Acuerdo marco"
# Las subvenciones no llevan IVA
TIPO_SUBVENCION = "Subvención"
# Un contrato basado solo nace de un acuerdo marco: no se crea suelto
TIPO_CONTRATO_BASADO = "Contrato basado"
TIPOS = (
	TIPO_LICITACION,
	TIPO_CONTRATO_MENOR,
	TIPO_CONTRATO_PRIVADO,
	TIPO_ACUERDO_MARCO,
	TIPO_SUBVENCION,
	TIPO_CONTRATO_BASADO,
)
# Tipos que se pueden elegir al crear un proyecto suelto
TIPOS_SUELTOS = tuple(t for t in TIPOS if t != TIPO_CONTRATO_BASADO)

# Estados de un proyecto ganado (siga abierto o ya cerrado): los que cuentan en indicadores, gastos,
# facturación, etc.
ESTADOS_GANADOS = (ESTADO_ACEPTADO, ESTADO_CERRADO)

# Fee estimate: para pasar a estos estados, los proyectos de estos tipos necesitan un fee relleno.
# Con el proyecto en ellos, los honorarios del fee de cada año son su importe.
ESTADOS_CON_FEE = (ESTADO_ACEPTADO,)
TIPOS_CON_FEE = (TIPO_LICITACION, TIPO_CONTRATO_MENOR, TIPO_CONTRATO_PRIVADO, TIPO_CONTRATO_BASADO, TIPO_SUBVENCION)

# Acuerdos marco y contratos basados
# Estados de un contrato basado que consumen presupuesto del acuerdo marco
ESTADOS_COMPUTABLES = ESTADOS_GANADOS
# Estados en los que un acuerdo marco admite contratos basados nuevos (aceptado y sigue abierto)
ESTADOS_ACUERDO_ADMITE_BASADOS = (ESTADO_ACEPTADO,)
# Estados en los que puede estar un acuerdo marco que tiene contratos basados
ESTADOS_ACUERDO_CON_BASADOS = ESTADOS_GANADOS
# Un acuerdo marco solo se cierra cuando todos sus contratos basados están en uno de estos estados
ESTADOS_BASADO_TERMINADO = (ESTADO_CERRADO, ESTADO_RECHAZADO)

# Planificación e imputación de horas. Los acuerdos marco nunca: se planifican e imputan sus
# contratos basados.
ESTADOS_PLANIFICABLES = (ESTADO_ACEPTADO,)
# Se imputan horas sin tenerlas planificadas a los aceptados y a las propuestas (las horas de preparar
# una propuesta van a su proyecto, aunque luego no salga)
ESTADOS_IMPUTABLES = (*ESTADOS_PLANIFICABLES, ESTADO_PROPUESTA)

# Gastos: la página Estado y la pestaña Gastos son de los proyectos ganados (los cerrados, en solo
# lectura); los gastos directos solo se registran o cambian en los aceptados
ESTADOS_CON_GASTOS = ESTADOS_GANADOS
ESTADOS_GASTOS_EDITABLES = (ESTADO_ACEPTADO,)

# Facturación (facturas y plan de facturación): los aceptados y los cerrados (un proyecto se puede
# cerrar con la facturación pendiente). Los acuerdos marco no se facturan: se facturan sus contratos
# basados.
ESTADOS_FACTURABLES = ESTADOS_GANADOS
TIPO_NO_FACTURABLE = TIPO_ACUERDO_MARCO


def para_spa():
	"""Las reglas que necesita el SPA (las recibe en mi_perfil y las usa src/proyectos/opciones.js)."""
	return {
		"estados": ESTADOS,
		"tipos": TIPOS,
		"tipos_sueltos": TIPOS_SUELTOS,
		"estado_oportunidad": ESTADO_OPORTUNIDAD,
		"estado_propuesta": ESTADO_PROPUESTA,
		"estado_aceptado": ESTADO_ACEPTADO,
		"estado_rechazado": ESTADO_RECHAZADO,
		"estado_cerrado": ESTADO_CERRADO,
		"tipo_acuerdo_marco": TIPO_ACUERDO_MARCO,
		"tipo_subvencion": TIPO_SUBVENCION,
		"tipo_contrato_basado": TIPO_CONTRATO_BASADO,
		"estados_ganados": ESTADOS_GANADOS,
		"estados_con_fee": ESTADOS_CON_FEE,
		"tipos_con_fee": TIPOS_CON_FEE,
		"estados_acuerdo_admite_basados": ESTADOS_ACUERDO_ADMITE_BASADOS,
	}