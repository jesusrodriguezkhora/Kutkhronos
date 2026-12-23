"""Duración e importe por año de los proyectos: cálculos sin base de datos."""
import math
from datetime import timedelta

from frappe.utils import add_months, flt, getdate

def meses_entre(inicio, fin):
	"""Meses de inicio a fin, redondeando siempre al siguiente mes entero (15/01 -> 10/07 = 6;
	01/01/2026 -> 01/01/2027 = 12)."""
	inicio, fin = getdate(inicio), getdate(fin)
	meses = (fin.year - inicio.year) * 12 + fin.month - inicio.month
	if getdate(add_months(inicio, meses)) > fin:
		meses -= 1
	if getdate(add_months(inicio, meses)) < fin:
		meses += 1
	return max(meses, 0)


def a_meses(duracion, unidad):
	"""Duración en meses enteros (1,5 años = 18 meses), redondeando hacia arriba si no sale exacto."""
	meses = flt(duracion) * (12 if unidad == "Años" else 1)
	return math.ceil(meses - 1e-9)


def anios_del_proyecto(inicio, fin):
	"""Años naturales que toca el proyecto. La fecha de fin no cuenta como día trabajado (un
	proyecto de 12 meses del 01/01/2026 al 01/01/2027 es solo de 2026). Sin fechas: []."""
	if not inicio or not fin or getdate(fin) < getdate(inicio):
		return []
	inicio, fin = getdate(inicio), getdate(fin)
	ultimo = fin - timedelta(days=1) if fin > inicio else fin
	return list(range(inicio.year, ultimo.year + 1))


def repartir_importe(importe, anios):
	"""Reparto por defecto: importe / número de años, en céntimos; la diferencia del redondeo va al
	último año, para que la suma sea exactamente el importe. [(año, importe), …]"""
	centimos = round(flt(importe) * 100)
	base = centimos // len(anios)
	resto = centimos - base * len(anios)
	return [(a, (base + (resto if i == len(anios) - 1 else 0)) / 100) for i, a in enumerate(anios)]