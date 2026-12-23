"""Funciones pequeñas de texto y números que se usan en varios módulos."""
import unicodedata

from frappe.utils import flt


def sin_tildes(texto):
	"""En minúsculas y sin tildes, para comparar o buscar texto: "Formación" -> "formacion".
	NFKD separa también los caracteres compuestos ("º" -> "o")."""
	return unicodedata.normalize("NFKD", str(texto or "")).encode("ascii", "ignore").decode().lower()


def texto_horas(valor):
	"""12.0 -> "12", 7.5 -> "7,5" (para los mensajes)."""
	return f"{flt(valor):g}".replace(".", ",")


def porcentaje(valor, base, sin_base=None):
	"""`valor` sobre `base`, en %. Si la base es 0 (o no hay), devuelve `sin_base`."""
	return flt(valor) / flt(base) * 100 if flt(base) else sin_base