import frappe
from frappe.utils import cint, flt, getdate, nowdate

from prototipo.api.propuestas import guardar_fee
from prototipo.prototipo.doctype.proyecto.proyecto import (
	cambiar_tipo,
	comprobar_cambio_tipo,
	con_fee_relleno,
	proximo_codigo,
	proyectos_de_coordinador,
	serie_de,
)
from prototipo.reglas_proyecto import (
	ESTADO_ACEPTADO,
	ESTADO_CERRADO,
	ESTADOS_COMPUTABLES,
	ESTADOS_CON_FEE,
	TIPO_ACUERDO_MARCO,
	TIPO_SUBVENCION,
	TIPOS_CON_FEE,
)
from prototipo.roles import ROLES_CEO_ADMINISTRACION, ROLES_GESTION, exigir_rol

CAMPOS = [
	"name",
	"creation",
	"fecha_alta",
	"cliente",
	"tipo",
	"importe",
	"estado",
	"importe_consumido",
	"importe_disponible",
	"acuerdo_marco",
	"nombre",
	"descripcion",
	"comentarios",
	"codigos_anteriores",
	"fecha_inicio",
	"fecha_fin",
	"responsable",
	"lider_proyecto",
	"miembros_consorcio",
	"facturacion",
	"canarias",
	"motivo_rechazo",
	"duracion",
	"unidad_duracion",
	"subtipo",
]

# Filtros que aceptamos por igualdad exacta
FILTROS_EXACTOS = ("cliente", "tipo", "estado")
# Valor del filtro de responsable para los proyectos que no tienen ninguno
SIN_RESPONSABLE = "__sin_responsable__"


def construir_condiciones(filtros, por_anio=False):
	"""Traduce los filtros recibidos a condiciones de Frappe, solo con campos permitidos. En un año
	concreto, el importe mínimo y máximo se aplican al importe de ese año (en obtener_proyectos)."""
	condiciones = []
	for campo in FILTROS_EXACTOS:
		if filtros.get(campo):
			condiciones.append([campo, "=", filtros[campo]])
	if not por_anio and filtros.get("importe_min") not in (None, ""):
		condiciones.append(["importe", ">=", flt(filtros["importe_min"])])
	if not por_anio and filtros.get("importe_max") not in (None, ""):
		condiciones.append(["importe", "<=", flt(filtros["importe_max"])])
	# Coordinador: el proyecto cumple si es uno de sus coordinadores (un proyecto puede tener varios)
	responsable = filtros.get("responsable")
	if responsable == SIN_RESPONSABLE:
		condiciones.append(["name", "not in", proyectos_con_coordinador() or [""]])
	elif responsable:
		condiciones.append(["name", "in", proyectos_de_coordinador(responsable) or [""]])
	return condiciones


def proyectos_con_coordinador():
	return frappe.get_all(
		"Coordinador Proyecto",
		filters={"parenttype": "Proyecto", "parentfield": "coordinadores"},
		pluck="parent",
		distinct=True,
	)


def condiciones_busqueda(filtros):
	"""Búsqueda de texto libre: el proyecto cumple si el texto aparece en el nombre, la descripción, el
	código (también uno anterior a un cambio de tipo) o el cliente. Son condiciones "o" (or_filters). La comparación de la base de datos ya ignora
	mayúsculas y tildes."""
	texto = (filtros.get("busqueda") or "").strip()
	if not texto:
		return None
	patron = f"%{texto}%"
	return [
		["nombre", "like", patron],
		["descripcion", "like", patron],
		["name", "like", patron],
		["codigos_anteriores", "like", patron],
		["cliente", "like", patron],
	]


def listar(condiciones, o_condiciones=None, order_by="creation desc"):
	return frappe.get_list(
		"Proyecto",
		fields=CAMPOS,
		filters=condiciones,
		or_filters=o_condiciones,
		order_by=order_by,
		limit_page_length=0,
	)

def coordinadores_por_proyecto(nombres):
	"""{proyecto: [usuario, …]} (en orden) de los proyectos dados, en una sola consulta."""
	por_proyecto = {}
	if not nombres:
		return por_proyecto
	for f in frappe.get_all(
		"Coordinador Proyecto",
		filters={"parenttype": "Proyecto", "parentfield": "coordinadores", "parent": ["in", list(nombres)]},
		fields=["parent", "usuario"],
		order_by="idx asc",
	):
		por_proyecto.setdefault(f.parent, []).append(f.usuario)
	return por_proyecto


def nombres_de_usuarios(usuarios):
	usuarios = list({u for u in usuarios if u})
	if not usuarios:
		return {}
	return dict(frappe.get_all("User", filters={"name": ["in", usuarios]}, fields=["name", "full_name"], as_list=True))


def anadir_nombre_responsable(proyectos):
	"""Añade a cada proyecto sus coordinadores ([{usuario, nombre}], en orden) y, para lo que aún lo use,
	responsable_nombre (todos los nombres separados por comas), para que la SPA no muestre emails."""
	por_proyecto = coordinadores_por_proyecto([p.name for p in proyectos])
	nombres = nombres_de_usuarios([u for lista in por_proyecto.values() for u in lista])
	for p in proyectos:
		lista = por_proyecto.get(p.name, [])
		p["coordinadores"] = [{"usuario": u, "nombre": nombres.get(u) or u} for u in lista]
		p["responsable_nombre"] = ", ".join(c["nombre"] for c in p["coordinadores"]) or None

def anadir_importes_anuales(proyectos):
	"""Añade importes_anuales ([{anio, importe}], por año) a cada proyecto, en una sola consulta."""
	nombres = [p.name for p in proyectos]
	por_proyecto = {}
	for f in frappe.get_all(
		"Importe Anual",
		filters={"parenttype": "Proyecto", "parent": ["in", nombres or [""]]},
		fields=["parent", "anio", "importe"],
		order_by="anio asc",
	):
		por_proyecto.setdefault(f.parent, []).append({"anio": f.anio, "importe": f.importe})
	for p in proyectos:
		p["importes_anuales"] = por_proyecto.get(p.name, [])

def anadir_aviso_fee(proyectos):
	"""Añade falta_fee (el año en curso, o None) a cada proyecto: los aceptados con importe este año
	cuyo fee de este año no tiene horas ni costes (no tiene fee, o solo los honorarios que se ponen al
	aceptar). Usa importes_anuales (anadir_importes_anuales) y, sin fechas, el importe en su año de alta."""
	actual = getdate(nowdate()).year

	def importe_actual(p):
		if p.get("importes_anuales"):
			return sum(flt(f["importe"]) for f in p["importes_anuales"] if cint(f["anio"]) == actual)
		alta = p.get("fecha_alta") or p.get("creation")
		return flt(p.importe) if alta and getdate(alta).year == actual else 0

	candidatos = [
		p for p in proyectos
		if p.estado in ESTADOS_CON_FEE and p.tipo in TIPOS_CON_FEE and importe_actual(p) > 0
	]
	rellenos = con_fee_relleno([p.name for p in candidatos], actual)
	for p in proyectos:
		p["falta_fee"] = None
	for p in candidatos:
		if p.name not in rellenos:
			p["falta_fee"] = actual

def importes_del_anio(anio):
	"""{proyecto: importe de ese año} de todos los proyectos con importe en ese año."""
	return {
		f.parent: flt(f.importe)
		for f in frappe.get_all(
			"Importe Anual", filters={"parenttype": "Proyecto", "anio": anio}, fields=["parent", "importe"]
		)
	}


def en_rango(valor, minimo, maximo):
	return (minimo in (None, "") or valor >= flt(minimo)) and (maximo in (None, "") or valor <= flt(maximo))


def anadir_importes_del_anio(proyectos, principales, del_anio):
	"""Importe del año de cada proyecto y, en los acuerdos marco, su disponible en ese año: importe del
	acuerdo ese año menos lo que tienen ese año sus contratos basados computables."""
	for p in proyectos:
		p["importe_anio"] = del_anio.get(p.name, 0)

	acuerdos = [p.name for p in principales if p.tipo == TIPO_ACUERDO_MARCO]
	consumido = {}
	if acuerdos:
		for c in frappe.get_all(
			"Proyecto",
			filters={"acuerdo_marco": ["in", acuerdos], "estado": ["in", ESTADOS_COMPUTABLES]},
			fields=["name", "acuerdo_marco"],
		):
			consumido[c.acuerdo_marco] = consumido.get(c.acuerdo_marco, 0) + del_anio.get(c.name, 0)
	for p in principales:
		if p.tipo == TIPO_ACUERDO_MARCO:
			p["disponible_anio"] = flt(p["importe_anio"] - consumido.get(p.name, 0), 2)


@frappe.whitelist()
def anios_pipeline():
	"""Años con algún importe registrado, más el actual, para el selector del Pipeline."""
	exigir_rol(*ROLES_GESTION)
	anios = set(frappe.get_all("Importe Anual", filters={"parenttype": "Proyecto"}, pluck="anio", distinct=True))
	anios.add(getdate(nowdate()).year)
	return sorted(cint(a) for a in anios)

@frappe.whitelist()
def obtener_proyectos(filtros=None):
	"""Proyectos principales con sus contratos basados, aplicando las reglas de filtrado jerárquico."""
	filtros = frappe.parse_json(filtros) or {}
	# Año del Pipeline (sin año: "Total", importes completos)
	anio = cint(filtros.get("anio")) or None
	condiciones = construir_condiciones(filtros, por_anio=bool(anio))
	busqueda = condiciones_busqueda(filtros)

	# En un año concreto, solo los proyectos con importe ese año (y, si se pide, dentro del rango)
	del_anio = {}
	if anio:
		del_anio = importes_del_anio(anio)
		candidatos = [
			p for p, importe in del_anio.items()
			if en_rango(importe, filtros.get("importe_min"), filtros.get("importe_max"))
		]
		condiciones.append(["name", "in", candidatos or [""]])

	# 1. Proyectos principales que cumplen el filtro
	principales = listar([["acuerdo_marco", "is", "not set"], *condiciones], busqueda)
	for p in principales:
		p["cumple_filtro"] = True

	# 2. Contratos basados que cumplen el filtro, de cualquier acuerdo
	basados_que_cumplen = listar([["acuerdo_marco", "is", "set"], *condiciones], busqueda)
	nombres_que_cumplen = {c.name for c in basados_que_cumplen}

	# 3. Acuerdos que solo aparecen como contexto de algún contrato basado que cumple
	presentes = {p.name for p in principales}
	acuerdos_contexto = {c.acuerdo_marco for c in basados_que_cumplen} - presentes
	if acuerdos_contexto:
		for p in listar([["name", "in", list(acuerdos_contexto)]]):
			p["cumple_filtro"] = False
			principales.append(p)

	# 4. Todos los contratos basados de los acuerdos que se van a mostrar
	ids_acuerdos = [p.name for p in principales if p.tipo == TIPO_ACUERDO_MARCO]
	por_acuerdo = {}
	if ids_acuerdos:
		for c in listar([["acuerdo_marco", "in", ids_acuerdos]], order_by="name asc"):
			if anio and c.name not in del_anio:
				continue  # en un año concreto, solo los basados con importe ese año
			c["cumple_filtro"] = c.name in nombres_que_cumplen
			por_acuerdo.setdefault(c.acuerdo_marco, []).append(c)

	for p in principales:
		if p.tipo == TIPO_ACUERDO_MARCO:
			basados = por_acuerdo.get(p.name, [])
			# Si el acuerdo solo está como contexto, mostramos únicamente los que cumplen
			p["contratos_basados"] = basados if p.cumple_filtro else [c for c in basados if c.cumple_filtro]

	todos = principales + [c for p in principales for c in p.get("contratos_basados", [])]
	anadir_nombre_responsable(todos)
	anadir_importes_anuales(todos)
	anadir_aviso_fee(todos)

	if anio:
		anadir_importes_del_anio(todos, principales, del_anio)

	principales.sort(key=lambda p: p.creation, reverse=True)

	return principales


@frappe.whitelist(methods=["POST"])
def guardar_ficha(proyecto, datos=None, fee=None):
	"""Guarda la ficha de un proyecto (sus datos y su fee estimate) con un solo «Guardar»: todo o nada.
	Si algo falla, Frappe deshace la petición entera y no se guarda ninguna de las dos cosas.
	Solo para los roles de gestión (y, para los datos, con permiso de escritura en el proyecto).
	- datos: los campos del proyecto, como los manda la ficha (None si no han cambiado)
	- fee: {año: datos del fee de ese año, como en propuestas.guardar_fee}, solo los años que han
	  cambiado (None si no ha cambiado ninguno)
	El orden importa: para pasar a Aceptado hace falta un fee relleno, y con el proyecto aceptado o
	cerrado el fee ya no admite cambios. Por eso, si el proyecto queda aceptado o cerrado, primero se
	guarda el fee; si no (p. ej., vuelve a oportunidad), primero los datos."""
	exigir_rol(*ROLES_GESTION)
	datos = frappe.parse_json(datos) if datos else None
	fee = frappe.parse_json(fee) if fee else None

	doc = frappe.get_doc("Proyecto", proyecto)
	if datos:
		doc.update(datos)
	pasos = []
	if datos:
		pasos.append(doc.save)
	for anio, datos_anio in (fee or {}).items():
		pasos.append(lambda anio=anio, datos_anio=datos_anio: guardar_fee(proyecto, {**datos_anio, "anio": anio}))
	if doc.estado in (*ESTADOS_CON_FEE, ESTADO_CERRADO):
		pasos.reverse()
	for paso in pasos:
		paso()
	return {"proyecto": doc.name}


@frappe.whitelist(methods=["POST"])
def eliminar_proyecto(proyecto, confirmacion=None):
	"""Borra un proyecto. Solo para los roles de gestión (y con el permiso de borrar Proyecto).
	Hay que confirmar escribiendo su código (`confirmacion`), sin distinguir mayúsculas."""
	exigir_rol(*ROLES_GESTION)

	if (confirmacion or "").strip().upper() != (proyecto or "").strip().upper():
		frappe.throw("Para eliminar el proyecto, escribe su código exactamente.")

	if not frappe.db.exists("Proyecto", proyecto):
		frappe.throw("El proyecto no existe.")
	basados = frappe.db.count("Proyecto", {"acuerdo_marco": proyecto})
	if basados:
		frappe.throw(
			f"Este acuerdo marco tiene {basados} "
			f"{'contrato basado' if basados == 1 else 'contratos basados'}. Elimínalos antes."
		)

	if frappe.db.get_value("Proyecto", proyecto, "estado") == ESTADO_CERRADO:
		frappe.throw("El proyecto está cerrado: no se puede eliminar.")

	frappe.delete_doc("Proyecto", proyecto)


@frappe.whitelist()
def previsualizar_cambio_tipo(proyecto, tipo):
	"""Lo que va a pasar al cambiar el tipo: tipos, código actual y código nuevo previsto (sin consumir
	todavía el contador de la serie). Lanza el error si el cambio no se puede hacer."""
	exigir_rol(*ROLES_GESTION)
	doc = frappe.get_doc("Proyecto", proyecto)
	doc.check_permission("write")
	prefijo, anio = comprobar_cambio_tipo(doc, tipo)
	return {
		"tipo_actual": doc.tipo,
		"tipo_nuevo": tipo,
		"codigo_actual": doc.name,
		"codigo_nuevo": proximo_codigo(prefijo, anio),
		"serie": serie_de(prefijo, anio),
		"iva_a_cero": tipo == TIPO_SUBVENCION,
	}


@frappe.whitelist(methods=["POST"])
def cambiar_tipo_proyecto(proyecto, tipo):
	"""Cambia el tipo del proyecto y su código (ver proyecto.cambiar_tipo). Devuelve el código nuevo."""
	exigir_rol(*ROLES_GESTION)
	frappe.get_doc("Proyecto", proyecto).check_permission("write")
	return {"codigo": cambiar_tipo(proyecto, tipo)}


@frappe.whitelist(methods=["POST"])
def reabrir_proyecto(proyecto, confirmacion=None):
	"""Vuelve a abrir (a Aceptado) un proyecto cerrado por error. Solo CEO y Administración, y hay que
	confirmar escribiendo su código."""
	exigir_rol(*ROLES_CEO_ADMINISTRACION)
	if (confirmacion or "").strip().upper() != (proyecto or "").strip().upper():
		frappe.throw("Para reabrir el proyecto, escribe su código exactamente.")
	doc = frappe.get_doc("Proyecto", proyecto)
	if doc.estado != ESTADO_CERRADO:
		frappe.throw("El proyecto no está cerrado.")
	doc.flags.reabriendo = True
	doc.estado = ESTADO_ACEPTADO
	doc.save(ignore_permissions=True)
	doc.add_comment("Info", f"Proyecto reabierto (de Cerrado a Aceptado) por {frappe.session.user}.")
	return {"estado": doc.estado}
