import frappe
from frappe.handler import upload_file

from prototipo.roles import ROLES_CARGA_ARCHIVOS, exigir_rol


@frappe.whitelist(methods=["POST"])
def subir_archivo():
	"""Sube un archivo desde la página Carga de la SPA. Solo CEO y Administración.

	Es la subida estándar de Frappe (frappe.handler.upload_file: mismos parámetros, límites de
	tamaño y extensiones permitidas) con la comprobación de rol delante. Devuelve el File creado."""
	exigir_rol(*ROLES_CARGA_ARCHIVOS)
	return upload_file()
