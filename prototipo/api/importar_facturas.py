"""Facturación > Importar facturas (temporal): sube el Excel de facturación y guarda sus facturas (ver
prototipo.facturas_excel). Solo CEO y Administración. Primero se previsualiza (no guarda nada) y después
se importa el mismo archivo."""
import base64

import frappe

from prototipo import facturas_excel
from prototipo.roles import ROLES_CEO_ADMINISTRACION, exigir_rol

# Tamaño máximo del Excel
MAXIMO_BYTES = 15 * 1024 * 1024


def contenido_de(archivo):
	"""Bytes del Excel que llega en base64 (con o sin el prefijo "data:...;base64,")."""
	if not archivo:
		frappe.throw("Elige el Excel de facturación.")
	if "," in archivo[:200]:
		archivo = archivo.split(",", 1)[1]
	try:
		contenido = base64.b64decode(archivo)
	except Exception:
		frappe.throw("No se ha podido leer el archivo.")
	if len(contenido) > MAXIMO_BYTES:
		frappe.throw("El archivo es demasiado grande (máximo 15 MB).")
	return contenido


@frappe.whitelist(methods=["POST"])
def previsualizar(archivo):
	"""Lee el Excel y devuelve qué se importaría (ver facturas_excel.resumen). No guarda nada."""
	exigir_rol(*ROLES_CEO_ADMINISTRACION)
	return facturas_excel.resumen(facturas_excel.leer_excel(contenido_de(archivo)))


@frappe.whitelist(methods=["POST"])
def importar(archivo):
	"""Importa las facturas correctas del Excel: crea las nuevas y actualiza las que ya existen."""
	exigir_rol(*ROLES_CEO_ADMINISTRACION)
	lectura = facturas_excel.leer_excel(contenido_de(archivo))
	if not lectura["facturas"]:
		frappe.throw("El Excel no tiene ninguna factura que se pueda importar.")
	resultado = facturas_excel.importar(lectura)
	resultado["errores"] = len(lectura["errores"])
	return resultado
