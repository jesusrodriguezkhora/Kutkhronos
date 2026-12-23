"""Códigos de los proyectos (PREFIJO-AA-NNN) y cambio de tipo, que da al proyecto un código nuevo."""
import re

import frappe
from frappe.model.naming import make_autoname
from frappe.model.rename_doc import rename_doc as renombrar
from frappe.utils import cint, getdate, nowdate

from prototipo.reglas_proyecto import (
	ESTADO_CERRADO,
	TIPO_ACUERDO_MARCO,
	TIPO_CONTRATO_BASADO,
	TIPO_CONTRATO_MENOR,
	TIPO_CONTRATO_PRIVADO,
	TIPO_LICITACION,
	TIPO_SUBVENCION,
)

# Prefijos de los proyectos que se crean sueltos.
# Los contratos basados no tienen prefijo propio: su código deriva del acuerdo marco.
# Los proyectos que ya tienen código CON- lo conservan; los nuevos usan LIC- o CM-.
PREFIJOS = {
	TIPO_LICITACION: "LIC",
	TIPO_CONTRATO_MENOR: "CM",
	TIPO_ACUERDO_MARCO: "AM",
	TIPO_SUBVENCION: "SUB",
	TIPO_CONTRATO_PRIVADO: "CP",
}

# El código de un proyecto suelto: PREFIJO-AA-NNN (también los antiguos con el año en cuatro cifras)
PATRON_CODIGO = re.compile(r"^[A-Z]+-(\d{2}|\d{4})-\d+$")

def anio_del_codigo(codigo, por_defecto=None):
	"""Año (cuatro cifras) que lleva el código de un proyecto suelto: SUB-25-004 -> 2025."""
	m = PATRON_CODIGO.match(codigo or "")
	if not m:
		return por_defecto
	anio = m.group(1)
	return int(anio) if len(anio) == 4 else 2000 + int(anio)


def serie_de(prefijo, anio):
	return f"{prefijo}-{str(anio)[2:]}-"


def proximo_codigo(prefijo, anio):
	"""Código que tendría el próximo proyecto de esa serie, SIN consumir el contador (para avisar antes)."""
	serie = serie_de(prefijo, anio)
	actual = frappe.db.sql("select current from `tabSeries` where name = %s", serie)
	if not actual:
		actual = frappe.db.sql("select current from `tabSeries` where name = %s", f"{prefijo}-{anio}-")
	numero = cint(actual[0][0]) if actual else 0
	while True:
		numero += 1
		codigo = f"{serie}{numero:03d}"
		if not frappe.db.exists("Proyecto", codigo):
			return codigo


def nuevo_codigo(prefijo, anio):
	"""Consume el contador de la serie y devuelve un código libre (salta los que ya existan)."""
	continuar_serie(serie_de(prefijo, anio), f"{prefijo}-{anio}-")
	while True:
		codigo = make_autoname(f"{serie_de(prefijo, anio)}.###")
		if not frappe.db.exists("Proyecto", codigo):
			return codigo


def comprobar_cambio_tipo(doc, tipo_nuevo):
	"""Reglas para cambiar el tipo de un proyecto (y con él su código). Devuelve (prefijo, año) de la
	serie del código nuevo: el año es el del código actual (SUB-25-004 -> LIC-25-0XX)."""
	if tipo_nuevo not in PREFIJOS:
		frappe.throw(f"«{tipo_nuevo}» no es un tipo al que se pueda cambiar un proyecto.")
	if doc.acuerdo_marco or doc.tipo == TIPO_CONTRATO_BASADO:
		frappe.throw("Un contrato basado no puede cambiar de tipo: su código depende del acuerdo marco.")
	if doc.tipo == tipo_nuevo:
		frappe.throw(f"El proyecto ya es de tipo {tipo_nuevo}.")
	if doc.estado == ESTADO_CERRADO:
		frappe.throw(f"El proyecto {doc.name} está cerrado: no se puede cambiar su tipo.")
	if doc.tipo == TIPO_ACUERDO_MARCO:
		basados = frappe.db.count("Proyecto", {"acuerdo_marco": doc.name})
		if basados:
			frappe.throw(
				f"No se puede cambiar el tipo de un acuerdo marco con {basados} "
				f"{'contrato basado' if basados == 1 else 'contratos basados'}. Elimínalos antes."
			)
	anio = anio_del_codigo(doc.name) or getdate(doc.fecha_alta or nowdate()).year
	return PREFIJOS[tipo_nuevo], anio


def cambiar_tipo(proyecto, tipo_nuevo):
	"""Cambia el tipo de un proyecto y le da el código de la serie del tipo nuevo, sin borrarlo ni crear
	otro: frappe.rename_doc actualiza todos los Link (horas imputadas y planificadas, facturas, gastos,
	plan de facturación, contratos, vistas…), los comentarios, el historial y los adjuntos. Además se
	renombran los documentos que se llaman como el proyecto (fee estimate y plan de facturación de cada
	año). Todo en una transacción: si algo falla, no queda ningún cambio a medias. Devuelve el código nuevo."""
	doc = frappe.get_doc("Proyecto", proyecto)
	tipo_anterior = doc.tipo
	prefijo, anio = comprobar_cambio_tipo(doc, tipo_nuevo)

	punto = f"cambio_tipo_{frappe.generate_hash(length=8)}"
	frappe.db.savepoint(punto)
	try:
		nuevo = nuevo_codigo(prefijo, anio)
		renombrar(
			"Proyecto", proyecto, nuevo, force=True, ignore_permissions=True, show_alert=False, rebuild_search=False
		)
		# Documentos cuyo nombre lleva el código del proyecto: los fees y los planes de facturación de cada año
		for fee in frappe.get_all("Propuesta", filters={"proyecto": nuevo}, fields=["name", "anio"]):
			if fee.name == f"{proyecto}-{fee.anio}":
				renombrar(
					"Propuesta", fee.name, f"{nuevo}-{fee.anio}",
					force=True, ignore_permissions=True, show_alert=False, rebuild_search=False,
				)
		for plan in frappe.get_all("Facturacion Anual", filters={"proyecto": nuevo}, fields=["name", "anio"]):
			if plan.name == f"{proyecto}-{plan.anio}":
				renombrar(
					"Facturacion Anual", plan.name, f"{nuevo}-{plan.anio}",
					force=True, ignore_permissions=True, show_alert=False, rebuild_search=False,
				)

		doc = frappe.get_doc("Proyecto", nuevo)
		doc.flags.cambiando_tipo = True
		doc.tipo = tipo_nuevo
		anteriores = [c for c in (doc.codigos_anteriores or "").split("\n") if c.strip()]
		doc.codigos_anteriores = "\n".join([*anteriores, proyecto])
		doc.save(ignore_permissions=True)
		doc.add_comment(
			"Info",
			f"Cambio de tipo: {tipo_anterior} → {tipo_nuevo}. El código {proyecto} pasa a ser {nuevo} "
			f"(el código {proyecto} deja de estar vigente).",
		)
	except Exception:
		frappe.db.rollback(save_point=punto)
		raise
	return nuevo


def continuar_serie(nueva, anterior):
	"""Crea el contador de la serie nueva con el valor del de la anterior, si la nueva aún no existe."""
	if frappe.db.sql("select 1 from `tabSeries` where name = %s", nueva):
		return
	actual = frappe.db.sql("select current from `tabSeries` where name = %s", anterior)
	if actual:
		frappe.db.sql("insert into `tabSeries` (name, current) values (%s, %s)", (nueva, actual[0][0]))