"""Importación del Excel de facturación (FACTURACION 2025-2026 y los de años anteriores, desde 2017).

Formato: una hoja por año (se leen todas) con una fila de cabecera y una factura por fila:

    Número de factura | Fecha de factura | Cliente | Concepto | Base Imponible | IVA - IGIC | Total |
    Estado | Fecha emisión | Fecha de pago | Estado en FACE o comentario | INFORME (opcional)

- La cabecera se busca en las primeras filas y las columnas se reconocen por su nombre (sin importar
  mayúsculas, tildes, espacios ni el orden), así valen las hojas antiguas aunque cambie algo.
- Importes como números o como texto español ("5.366,08 €"). IVA vacío = 0 (inversión del sujeto
  pasivo, IGIC...). Se guardan la base, el IVA y el total del Excel; el % se deduce.
- Fechas como fecha de Excel o como texto dd/mm/aaaa.
- Estado: "cobrada" -> Cobrada, "anulada" -> Anulada, "abono"/"rectificativa" -> Abono y el resto
  (vacío, "enviada", "pendiente"...) -> Enviada. Los valores que no se reconocen se avisan.
- Una factura que ya existe (mismo número) se actualiza con los datos del Excel, sin tocar su proyecto.
- Las filas con errores (sin número, sin fecha, sin cliente, número repetido en el Excel...) no se
  importan y se listan; el resto, sí.

Las facturas se guardan sin proyecto (importada = 1): se enlazan después desde Proyectos > Estado."""
import io
import re
import unicodedata
from datetime import date, datetime

import frappe
from frappe.utils import flt

from prototipo.prototipo.doctype.factura.factura import FLAG_IMPORTANDO

ESTADO_ENVIADA = "Enviada"
ESTADO_COBRADA = "Cobrada"
ESTADO_ANULADA = "Anulada"
ESTADO_ABONO = "Abono"

# Columna -> cómo empieza su cabecera (normalizada). La primera que encaja gana.
COLUMNAS = {
	"numero": ("numero de factura", "n factura", "no factura", "numero"),
	"fecha_emision": ("fecha de factura", "fecha factura"),
	"cliente": ("cliente",),
	"concepto": ("concepto",),
	"base": ("base imponible", "base"),
	"iva": ("iva", "igic"),
	"total": ("total",),
	"estado": ("estado en face", "estado"),
	"fecha_envio": ("fecha emision", "fecha de emision"),
	"fecha_pago": ("fecha de pago", "fecha pago"),
	"informe": ("informe",),
}
# "Estado en FACE o comentario" empieza como "Estado": se mira antes que el estado
COLUMNA_COMENTARIO = ("estado en face", "comentario", "observaciones")
OBLIGATORIAS = ("numero", "fecha_emision", "cliente", "base")

# Filas en las que se busca la cabecera
FILAS_CABECERA = 15
# Diferencia que se tolera entre el total y base + IVA (redondeos del Excel)
TOLERANCIA_TOTAL = 0.05


def normalizar(texto):
	"""Sin tildes, en minúsculas y con un solo espacio: "Número  de factura" -> "numero de factura"."""
	texto = unicodedata.normalize("NFKD", str(texto or "")).encode("ascii", "ignore").decode()
	texto = re.sub(r"[^a-z0-9]+", " ", texto.lower())
	return texto.strip()


def columnas_de(fila):
	"""{campo: índice} de una fila de cabecera, o None si no lo es (no tiene número de factura)."""
	resultado = {}
	for i, celda in enumerate(fila):
		texto = normalizar(celda)
		if not texto:
			continue
		if texto.startswith(COLUMNA_COMENTARIO) and "comentario" not in resultado:
			resultado["comentario"] = i
			continue
		for campo, inicios in COLUMNAS.items():
			if campo in resultado:
				continue
			if any(texto == ini or texto.startswith(ini + " ") for ini in inicios):
				resultado[campo] = i
				break
	return resultado if "numero" in resultado and "fecha_emision" in resultado else None


def importe(valor):
	"""Número de una celda: 5366.08, "5.366,08 €", "-1.200 €", "" -> None si está vacía."""
	if valor is None:
		return None
	if isinstance(valor, (int, float)):
		return flt(valor, 2)
	texto = str(valor).replace("€", "").replace("\xa0", "").replace(" ", "").strip()
	if not texto or texto in ("-", "—"):
		return None
	if "," in texto:
		texto = texto.replace(".", "").replace(",", ".")
	try:
		return flt(float(texto), 2)
	except ValueError:
		raise ValueError(f"importe no válido «{valor}»")


def fecha(valor):
	"""Fecha de una celda: fecha de Excel o texto dd/mm/aaaa (o dd-mm-aa). None si está vacía."""
	if valor is None or valor == "":
		return None
	if isinstance(valor, datetime):
		return valor.date()
	if isinstance(valor, date):
		return valor
	texto = str(valor).strip()
	if not texto:
		return None
	m = re.fullmatch(r"(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})", texto)
	if m:
		d, mes, a = (int(x) for x in m.groups())
		if a < 100:
			a += 2000
		try:
			return date(a, mes, d)
		except ValueError:
			pass
	m = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2}).*", texto)
	if m:
		return date(*(int(x) for x in m.groups()))
	raise ValueError(f"fecha no válida «{valor}»")


def texto(valor):
	"""Texto de una celda; los números enteros sin ".0" (el número de factura 12026, no 12026.0)."""
	if valor is None:
		return ""
	if isinstance(valor, float) and valor.is_integer():
		valor = int(valor)
	return str(valor).strip()


def estado_de(valor):
	"""(estado de la aplicación, reconocido)"""
	t = normalizar(valor)
	if "anulad" in t:
		return ESTADO_ANULADA, True
	if "abono" in t or "rectificativ" in t:
		return ESTADO_ABONO, True
	if "cobrad" in t or "pagad" in t:
		return ESTADO_COBRADA, True
	if not t or any(p in t for p in ("enviad", "emitid", "pendiente", "presentad", "registrad")):
		return ESTADO_ENVIADA, True
	return ESTADO_ENVIADA, False


def leer_excel(contenido):
	"""Lee el Excel (bytes de un .xlsx) y devuelve:
	{"facturas": [dict por factura correcta], "errores": [{hoja, fila, numero, error}],
	 "avisos": [{hoja, fila, numero, aviso}], "hojas": [{hoja, filas, facturas, errores, sin_cabecera}]}"""
	import openpyxl

	try:
		libro = openpyxl.load_workbook(io.BytesIO(contenido), read_only=True, data_only=True)
	except Exception:
		frappe.throw("No se ha podido abrir el archivo: tiene que ser un Excel (.xlsx).")

	facturas, errores, avisos, hojas = [], [], [], []
	vistos = {}  # número -> (hoja, fila) de la primera vez
	for hoja in libro.worksheets:
		resumen = {"hoja": hoja.title, "filas": 0, "facturas": 0, "errores": 0, "sin_cabecera": False}
		hojas.append(resumen)
		filas = hoja.iter_rows(values_only=True)
		columnas = None
		numero_fila = 0
		for fila in filas:
			numero_fila += 1
			columnas = columnas_de(fila)
			if columnas or numero_fila >= FILAS_CABECERA:
				break
		if not columnas:
			resumen["sin_cabecera"] = True
			continue
		faltan = [c for c in OBLIGATORIAS if c not in columnas]
		if faltan:
			errores.append(
				{"hoja": hoja.title, "fila": numero_fila, "numero": "", "error": f"Faltan columnas: {', '.join(faltan)}"}
			)
			resumen["errores"] += 1
			continue

		for fila in filas:
			numero_fila += 1
			celda = lambda campo: fila[columnas[campo]] if campo in columnas and columnas[campo] < len(fila) else None  # noqa: E731
			if all(v is None or str(v).strip() == "" for v in fila):
				continue
			resumen["filas"] += 1
			numero = texto(celda("numero"))

			def error(mensaje):
				errores.append({"hoja": hoja.title, "fila": numero_fila, "numero": numero, "error": mensaje})
				resumen["errores"] += 1

			def aviso(mensaje):
				avisos.append({"hoja": hoja.title, "fila": numero_fila, "numero": numero, "aviso": mensaje})

			if not numero:
				# Filas de totales o notas al pie (sin número, cliente ni fecha): no son facturas
				if not texto(celda("cliente")) and not texto(celda("fecha_emision")):
					resumen["filas"] -= 1
					continue
				error("Sin número de factura")
				continue
			try:
				emision = fecha(celda("fecha_emision"))
				envio = fecha(celda("fecha_envio"))
				pago = fecha(celda("fecha_pago"))
				base = importe(celda("base"))
				iva = importe(celda("iva"))
				total = importe(celda("total"))
			except ValueError as e:
				error(str(e).capitalize())
				continue
			cliente = texto(celda("cliente"))
			if not emision:
				error("Sin fecha de factura")
				continue
			if not cliente:
				error("Sin cliente")
				continue
			if base is None and total is not None:
				base = flt(total - (iva or 0), 2)
			if base is None:
				error("Sin base imponible ni total")
				continue
			if numero in vistos:
				h, f = vistos[numero]
				error(f"Número repetido: ya está en la hoja {h}, fila {f}")
				continue
			vistos[numero] = (hoja.title, numero_fila)

			iva = iva or 0
			if total is None:
				total = flt(base + iva, 2)
			elif abs(total - (base + iva)) > TOLERANCIA_TOTAL:
				aviso(f"El total ({total:.2f}) no es base + IVA ({base + iva:.2f}): se guarda el del Excel")
			estado_excel = texto(celda("estado"))
			estado, reconocido = estado_de(estado_excel)
			if not reconocido:
				aviso(f"Estado «{estado_excel}» no reconocido: se guarda como {ESTADO_ENVIADA}")
			if estado == ESTADO_COBRADA and not pago:
				aviso("Cobrada sin fecha de pago")
			if pago and pago < emision:
				aviso("La fecha de pago es anterior a la de la factura")
			concepto = texto(celda("concepto"))
			if not concepto:
				aviso("Sin concepto")

			facturas.append(
				{
					"numero": numero,
					"fecha_emision": emision,
					"cliente": cliente[:140],
					"concepto": concepto or "Sin concepto",
					"base": base,
					"iva": iva,
					"iva_porcentaje": flt(iva / base * 100, 2) if base else 0,
					"total": total,
					"estado": estado,
					"estado_excel": estado_excel,
					"fecha_envio": envio,
					"fecha_pago": pago,
					"comentario": texto(celda("comentario")) or None,
					"informe": texto(celda("informe")) or None,
					"hoja": hoja.title,
				}
			)
			resumen["facturas"] += 1
	libro.close()
	return {"facturas": facturas, "errores": errores, "avisos": avisos, "hojas": hojas}


CAMPOS_GUARDADOS = (
	"numero",
	"fecha_emision",
	"cliente",
	"concepto",
	"base",
	"iva",
	"iva_porcentaje",
	"total",
	"estado",
	"fecha_envio",
	"fecha_pago",
	"comentario",
	"informe",
)


def resumen(lectura):
	"""Lo que se enseña antes de importar: totales por año y por estado, cuántas son nuevas y cuántas
	ya existen (se actualizarán), errores y avisos."""
	facturas = lectura["facturas"]
	existentes = set(
		frappe.get_all("Factura", filters={"numero": ["in", [f["numero"] for f in facturas] or [""]]}, pluck="numero")
	)
	por_anio = {}
	for f in facturas:
		a = por_anio.setdefault(f["fecha_emision"].year, {"anio": f["fecha_emision"].year, "facturas": 0, "base": 0, "por_estado": {}})
		a["facturas"] += 1
		a["base"] = flt(a["base"] + f["base"], 2)
		a["por_estado"][f["estado"]] = a["por_estado"].get(f["estado"], 0) + 1
	return {
		"hojas": lectura["hojas"],
		"facturas": len(facturas),
		"nuevas": sum(1 for f in facturas if f["numero"] not in existentes),
		"existentes": sum(1 for f in facturas if f["numero"] in existentes),
		"por_anio": sorted(por_anio.values(), key=lambda a: a["anio"], reverse=True),
		"errores": lectura["errores"],
		"avisos": lectura["avisos"],
		"ejemplos": [{k: f[k] for k in (*CAMPOS_GUARDADOS, "estado_excel", "hoja")} for f in facturas[:5]],
	}


def importar(lectura):
	"""Guarda las facturas leídas: crea las nuevas y actualiza las que ya existen (mismo número) sin
	tocar su proyecto. Todas o ninguna. Devuelve {"creadas", "actualizadas"}."""
	facturas = lectura["facturas"]
	nombres = dict(
		frappe.get_all(
			"Factura",
			filters={"numero": ["in", [f["numero"] for f in facturas] or [""]]},
			fields=["numero", "name"],
			as_list=True,
		)
	)
	creadas = actualizadas = 0
	frappe.flags[FLAG_IMPORTANDO] = True
	try:
		for f in facturas:
			if f["numero"] in nombres:
				doc = frappe.get_doc("Factura", nombres[f["numero"]])
				actualizadas += 1
			else:
				doc = frappe.new_doc("Factura")
				creadas += 1
			doc.update({c: f[c] for c in CAMPOS_GUARDADOS})
			doc.importada = 1
			doc.save(ignore_permissions=True)
	finally:
		frappe.flags[FLAG_IMPORTANDO] = False
	return {"creadas": creadas, "actualizadas": actualizadas}
