"""Comandos de bench de Khronos.

    bench importar-proyectos <excel> [--hoja Hoja1] [--guardar]
    bench borrar-proyectos [--dependientes] [--guardar]
    bench limpiar-horas-vacaciones [--guardar]
    bench importar-facturas <excel> [--guardar]

Sin --guardar, todo es una simulación. Ayuda: bench <comando> --help
"""
import os

import click
import frappe
from frappe.commands import get_site, pass_context


def _ejecutar(context, funcion, **kwargs):
	"""Conecta al site, ejecuta la función y sale con código 1 si hubo errores."""
	frappe.init(site=get_site(context))
	frappe.connect()
	try:
		resultado = funcion(**kwargs)
	finally:
		frappe.destroy()
	if isinstance(resultado, dict) and resultado.get("errores"):
		raise SystemExit(1)


def _ruta(ruta):
	"""Busca el Excel en el directorio actual y, si no está, en la carpeta que contiene el bench
	(en local, /workspace/development/). bench ejecuta los comandos desde sites/, por eso se usa $PWD."""
	if os.path.isabs(ruta):
		candidatas = [ruta]
	else:
		actual = os.environ.get("PWD", os.getcwd())
		padre_bench = os.path.dirname(frappe.utils.get_bench_path())
		candidatas = [os.path.join(actual, ruta), os.path.join(padre_bench, ruta)]

	for candidata in candidatas:
		if os.path.isfile(candidata):
			return candidata
	raise click.BadParameter("no existe el archivo. Buscado en:\n  " + "\n  ".join(candidatas))


@click.command("importar-proyectos")
@click.argument("excel")
@click.option("--hoja", default=None, help="Hoja del Excel (por defecto, la primera).")
@click.option("--guardar", is_flag=True, help="Guarda la importación. Sin esta opción solo simula.")
@pass_context
def importar_proyectos(context, excel, hoja, guardar):
	"""Importa en Khronos los proyectos del Excel limpio (todo o nada)."""
	from prototipo.migracion.importar_proyectos import importar

	kwargs = {"ruta": _ruta(excel), "simular": not guardar}
	if hoja:
		kwargs["hoja"] = hoja
	_ejecutar(context, importar, **kwargs)


@click.command("borrar-proyectos")
@click.option("--dependientes", is_flag=True, help="Vacía también planificación, imputaciones, gastos y demás DocTypes que enlazan proyectos.")
@click.option("--guardar", is_flag=True, help="Borra de verdad. Sin esta opción solo simula.")
@pass_context
def borrar_proyectos(context, dependientes, guardar):
	"""Borra todos los proyectos de la pipeline (todo o nada)."""
	from prototipo.migracion.borrar_proyectos import borrar

	if guardar:
		click.confirm(f"Se van a BORRAR todos los proyectos de {get_site(context)}. ¿Continuar?", abort=True)
	_ejecutar(context, borrar, simular=not guardar, dependientes=dependientes)


@click.command("limpiar-horas-vacaciones")
@click.option("--guardar", is_flag=True, help="Borra y guarda de verdad. Sin esta opción solo simula.")
@pass_context
def limpiar_horas_vacaciones(context, guardar):
	"""Borra horas imputadas, planificadas y vacaciones, y apunta las vacaciones que quedan de 2026."""
	from prototipo.migracion.limpiar_horas_vacaciones import limpiar

	if guardar:
		click.confirm(
			f"Se van a BORRAR todas las horas imputadas, planificadas y las vacaciones de {get_site(context)}. "
			"¿Continuar?",
			abort=True,
		)
	_ejecutar(context, limpiar, simular=not guardar)


@click.command("importar-facturas")
@click.argument("excel")
@click.option("--guardar", is_flag=True, help="Guarda las facturas. Sin esta opción solo simula.")
@pass_context
def importar_facturas(context, excel, guardar):
	"""Importa las facturas del Excel de facturación (todas sus hojas). Lo mismo que Facturación >
	Importar facturas en la aplicación."""
	ruta = _ruta(excel)

	def ejecutar():
		from prototipo import facturas_excel

		with open(ruta, "rb") as f:
			lectura = facturas_excel.leer_excel(f.read())
		r = facturas_excel.resumen(lectura)
		for h in r["hojas"]:
			estado = "sin cabecera reconocible" if h["sin_cabecera"] else f"{h['facturas']} facturas, {h['errores']} con errores"
			print(f"Hoja {h['hoja']}: {estado}")
		for a in r["por_anio"]:
			estados = ", ".join(f"{e} {n}" for e, n in sorted(a["por_estado"].items()))
			print(f"  {a['anio']}: {a['facturas']} facturas, base {a['base']:,.2f} € ({estados})")
		print(f"\n{r['facturas']} facturas: {r['nuevas']} nuevas y {r['existentes']} que ya existen (se actualizan).")
		for e in r["errores"]:
			print(f"  ERROR hoja {e['hoja']} fila {e['fila']} {e['numero']}: {e['error']}")
		for a in r["avisos"]:
			print(f"  aviso hoja {a['hoja']} fila {a['fila']} {a['numero']}: {a['aviso']}")
		if not guardar:
			print("\nSimulación: no se ha guardado nada. Para importar, repite con --guardar.")
			return {}
		resultado = facturas_excel.importar(lectura)
		frappe.db.commit()
		print(f"\nImportadas: {resultado['creadas']} nuevas y {resultado['actualizadas']} actualizadas.")
		return {}

	_ejecutar(context, ejecutar)


commands = [importar_proyectos, borrar_proyectos, limpiar_horas_vacaciones, importar_facturas]