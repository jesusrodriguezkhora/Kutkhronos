import frappe
from frappe.utils import flt, getdate, nowdate

POSICIONES = ("Coordinador", "Consultor Senior", "Consultor", "Prácticas", "Beca")


def execute():
	"""El coste por hora pasa de cada empleado a cada posición y año (Coste Hora Posicion).

	Para el año en curso se crea, por posición, el coste que la aplicación ya usaba: la media del coste
	por hora de los empleados activos de esa posición (el que se congelaba en las horas imputadas y en
	los fee estimates). Así nada cambia de valor al actualizar. Los costes individuales no se pierden:
	la columna coste_hora sigue en la tabla de Datos Laborales (con el salario y las horas de los que sale).
	No toca las horas ya imputadas: cada una conserva su coste congelado. Solo crea lo que falta."""
	if "coste_hora" not in frappe.db.get_table_columns("Datos Laborales"):
		return
	anio = getdate(nowdate()).year

	por_posicion = {}
	for posicion, coste in frappe.db.sql(
		"""select d.posicion, d.coste_hora from `tabDatos Laborales` d join `tabUser` u on u.name = d.usuario
		where u.enabled = 1 and d.coste_hora > 0 and d.posicion in %(posiciones)s""",
		{"posiciones": POSICIONES},
	):
		por_posicion.setdefault(posicion, []).append(flt(coste))

	for posicion in POSICIONES:
		costes = por_posicion.get(posicion)
		if frappe.db.exists("Coste Hora Posicion", {"posicion": posicion, "anio": anio}):
			continue
		if not costes:
			print(f"Coste hora {anio}: {posicion} sin empleados activos con coste. Configúralo en Coste hora.")
			continue
		media = flt(sum(costes) / len(costes), 2)
		frappe.get_doc(
			{"doctype": "Coste Hora Posicion", "posicion": posicion, "anio": anio, "coste_hora": media}
		).insert(ignore_permissions=True)
		rango = f"{min(costes):.2f} a {max(costes):.2f}" if len(costes) > 1 else f"{costes[0]:.2f}"
		print(f"Coste hora {anio}: {posicion} = {media:.2f} €/h (media de {len(costes)} empleados: {rango})")
