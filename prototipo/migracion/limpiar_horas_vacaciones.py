"""Limpieza para empezar con Khronos en diciembre de 2026: borra las horas y las vacaciones, y apunta
a cada persona las vacaciones que le quedan de 2026.

Borra POR COMPLETO, directamente en la base de datos (sin hooks ni "Deleted Document"):
- Horas imputadas (Carga de horas): Imputacion Semana con sus líneas y días de teletrabajo, y los
  totales de teletrabajo por año (Teletrabajo Anual), que salen de ellas.
- Horas planificadas (Planificación de horas): Planificacion Semana con sus proyectos y asignaciones.
  Ahí están también las vacaciones aceptadas (filas Vacaciones).
- Vacaciones: todas las solicitudes (pendientes, aceptadas y rechazadas, con quién y cuándo las revisó).
- El historial de cambios (Version) y los comentarios de todo lo anterior.
- Pone a 0 los acumulados de horas imputadas y planificadas de cada proyecto.

NO toca proyectos, clientes, usuarios, datos laborales (salvo el campo nuevo), gastos directos,
ventanas de vacaciones, cupos de vacaciones ni facturación.

Después apunta en Datos Laborales.vacaciones_2026 los días que le quedan a cada persona de la lista
VACACIONES_2026 (columna «Días pendientes»). Las personas se buscan por nombre y apellidos, sin
importar tildes ni mayúsculas.

TODO O NADA: si falta alguien de la lista o hay dos cuentas con su nombre, no se borra nada.

Uso (desde frappe-bench). Por defecto es una SIMULACIÓN: lo hace todo y al final deshace los cambios.
Antes hay que haber hecho `bench migrate` (crea el campo vacaciones_2026).

    bench --site <site> limpiar-horas-vacaciones             # simula
    bench --site <site> limpiar-horas-vacaciones --guardar   # borra de verdad (pide confirmación)

Haz antes un backup: bench --site <site> backup
"""
import unicodedata

import frappe

from prototipo.migracion.borrar_proyectos import vaciar

# Vacaciones de 2026 a fecha de la limpieza (diciembre de 2026):
# (nombre y apellidos, proporcionales del año, arrastrados de 2025, días consumidos, días pendientes)
# Se guardan los «días pendientes»; el resto solo sirve para avisar si las cuentas no cuadran.
VACACIONES_2026 = [
	("Asier Eguilaz", 23, 12, 27, 0),
	("Daniel Ayala", 23, 2, 16, 9),
	("Gabriela Sánchez", 23, 10, 19, 14),
	("Rocío Crenes", 23, 3, 10, 16),
	("Andrea Ayuso", 23, 2, 17, 7),
	("Ana Muñoz", 23, 6, 23, 6),
	("Laura López", 23, 4, 20, 7),
	("Alexandra Caraguay", 23, 3, 13, 13),
	("Sonia Garrido", 23, 1, 21, 3),
	("Cristina García-Blanco", 23, 0, 16, 7),
	("Juan Jimenez", 23, 2, 6, 19),
	("Carmen Dieguez", 23, 2, 19, 6),
	("Paola Sánchez", 8, 0, 10, 0),
	("Patricia Alondo Mendoza", 15, 0, 14, 1),
	("Marta Junqueras", 13, 0, 10, 3),
	("Marta Escribano", 12, 0, 11, 1),
	("Miguel Navarro", 12, 0, 0, 12),
	("Jesus Rodriguez", 12, 0, 0, 12),
	("Alkistis Boutsioukou", 8, 0, 0, 8),
]

# Se vacían por completo, con sus tablas hijas
DOCTYPES_A_VACIAR = (
	"Imputacion Semana",
	"Teletrabajo Anual",
	"Planificacion Semana",
	"Solicitud Vacaciones",
)

CAMPO_2026 = "vacaciones_2026"
USUARIOS_SISTEMA = ("Administrator", "Guest")


def normalizar(texto):
	"""Sin tildes, en minúsculas, con los guiones como espacios y sin espacios de más."""
	texto = unicodedata.normalize("NFD", texto or "")
	texto = "".join(c for c in texto if unicodedata.category(c) != "Mn")
	return " ".join(texto.lower().replace("-", " ").split())


def emparejar(lista):
	"""{nombre de la lista: usuario} y errores. Primero se busca el nombre completo exacto (sin tildes ni
	mayúsculas); si no está, una única cuenta con el mismo nombre de pila que contenga todas las
	palabras (p. ej., «Juan Jimenez» → «Juan Jiménez Fernández»)."""
	cuentas = frappe.get_all(
		"User",
		filters={"name": ["not in", USUARIOS_SISTEMA]},
		fields=["name", "full_name", "enabled"],
	)
	por_nombre = {}
	for c in cuentas:
		por_nombre.setdefault(normalizar(c.full_name), []).append(c)

	encontrados, aproximados, errores = {}, [], []
	for nombre, *_ in lista:
		clave = normalizar(nombre)
		candidatas = por_nombre.get(clave, [])
		if not candidatas:
			palabras = clave.split()
			candidatas = [
				c
				for c in cuentas
				if normalizar(c.full_name).split()[:1] == palabras[:1]
				and set(palabras) <= set(normalizar(c.full_name).split())
			]
			if len(candidatas) == 1:
				aproximados.append((nombre, candidatas[0].full_name, candidatas[0].name))
		if len(candidatas) == 1:
			encontrados[nombre] = candidatas[0]
		elif not candidatas:
			errores.append(f"{nombre}: no hay ninguna cuenta con ese nombre")
		else:
			errores.append(f"{nombre}: hay varias cuentas posibles ({', '.join(c.name for c in candidatas)})")
	return encontrados, aproximados, errores


def descuadres(lista):
	"""Personas en las que proporcionales + arrastrados - consumidos no da los días pendientes."""
	resultado = []
	for nombre, proporcionales, arrastrados, consumidos, pendientes in lista:
		calculado = proporcionales + arrastrados - consumidos
		if calculado != pendientes:
			resultado.append((nombre, calculado, pendientes))
	return resultado


def apuntar_2026(usuario, dias):
	"""Guarda los días que le quedan de 2026 en sus datos laborales (los crea si no tiene)."""
	if frappe.db.exists("Datos Laborales", usuario):
		frappe.db.set_value("Datos Laborales", usuario, CAMPO_2026, dias, update_modified=True)
		return False
	doc = frappe.new_doc("Datos Laborales")
	doc.usuario = usuario
	doc.set(CAMPO_2026, dias)
	doc.insert(ignore_permissions=True)
	return True


def limpiar(simular=True, lista=None):
	lista = VACACIONES_2026 if lista is None else lista

	if not frappe.get_meta("Datos Laborales").has_field(CAMPO_2026):
		print(f"\nFalta el campo Datos Laborales.{CAMPO_2026}: ejecuta antes `bench --site <site> migrate`.\n")
		return {"guardado": False, "errores": 1}

	# 1. Personas de la lista, antes de borrar nada
	encontrados, aproximados, errores = emparejar(lista)

	# 2. Vaciar horas y vacaciones
	vaciados = {}
	for doctype in DOCTYPES_A_VACIAR:
		vaciados[doctype] = vaciar(doctype)
	historial = frappe.db.count("Version", {"ref_doctype": ["in", DOCTYPES_A_VACIAR]})
	frappe.db.delete("Version", {"ref_doctype": ["in", DOCTYPES_A_VACIAR]})
	comentarios = frappe.db.count("Comment", {"reference_doctype": ["in", DOCTYPES_A_VACIAR]})
	frappe.db.delete("Comment", {"reference_doctype": ["in", DOCTYPES_A_VACIAR]})

	# 3. Acumulados de horas de los proyectos
	con_horas = "ifnull(horas_imputadas, 0) != 0 or ifnull(horas_planificadas, 0) != 0"
	proyectos = frappe.db.sql(f"select count(*) from `tabProyecto` where {con_horas}")[0][0]
	frappe.db.sql(f"update `tabProyecto` set horas_imputadas = 0, horas_planificadas = 0 where {con_horas}")

	# 4. Vacaciones que le quedan a cada uno de 2026
	apuntados, creados = [], 0
	for nombre, _, _, _, pendientes in lista:
		cuenta = encontrados.get(nombre)
		if not cuenta:
			continue
		creados += apuntar_2026(cuenta.name, pendientes)
		apuntados.append((nombre, cuenta, pendientes))

	# Personas con vacaciones que no están en la lista: se quedan con 0 días de 2026
	from prototipo.vacaciones import personas

	en_lista = {c.name for c in encontrados.values()}
	fuera_de_lista = [p for p in personas() if p["usuario"] not in en_lista]

	guardado = not simular and not errores
	if guardado:
		frappe.db.commit()
	else:
		frappe.db.rollback()

	# 5. Resumen
	if guardado:
		titulo = "LIMPIEZA GUARDADA"
	elif errores:
		titulo = "HAY ERRORES: no se ha borrado ni guardado nada"
	else:
		titulo = "SIMULACIÓN: no se ha borrado ni guardado nada"
	verbo = "borrados" if guardado else "que se borrarían"
	print(f"\n{titulo}")
	print(f"  Registros {verbo}:")
	for doctype, total in vaciados.items():
		print(f"    {doctype}: {total}")
	print(f"    Historial de cambios: {historial}")
	print(f"    Comentarios: {comentarios}")
	print(f"  Proyectos con horas acumuladas que se ponen a 0: {proyectos}")

	print(f"\n  Vacaciones que le quedan de 2026 ({'guardadas' if guardado else 'que se guardarían'}):")
	for nombre, cuenta, dias in apuntados:
		desactivada = "" if cuenta.enabled else "  [cuenta desactivada]"
		print(f"    {nombre:<26} {dias:>3}  → {cuenta.name}{desactivada}")
	if creados:
		print(f"  (Se crean los datos laborales de {creados} personas que no tenían)")

	if aproximados:
		print("\n  Encontradas por parecido (revisa que sean ellas):")
		for nombre, completo, usuario in aproximados:
			print(f"    {nombre} → {completo} ({usuario})")

	cuadre = descuadres(lista)
	if cuadre:
		print("\n  Aviso: en estas personas, proporcionales + arrastrados - consumidos no da los pendientes.")
		print("  Se guardan los pendientes de la lista; revísalo si hace falta:")
		for nombre, calculado, pendientes in cuadre:
			print(f"    {nombre}: sale {calculado}, la lista dice {pendientes}")

	if fuera_de_lista:
		print("\n  Aviso: estas personas tienen vacaciones y no están en la lista. Se quedan con 0 días de 2026")
		print("  hasta que se les pongan en Recursos > Empleados («Vacaciones que le quedan de 2026»):")
		for p in fuera_de_lista:
			print(f"    {p['nombre']} ({p['usuario']})")

	if errores:
		print(f"\n  Errores ({len(errores)}):")
		for e in errores:
			print(f"    {e}")
	print()

	return {"guardado": guardado, "errores": len(errores), "vaciados": vaciados, "apuntados": len(apuntados)}
