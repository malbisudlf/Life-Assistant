"""Las fichas: quién o qué es cada nombre que sale en una búsqueda.

Pedido por Mikel el 2026-12-18, tras «¿a dónde salgo el 22?»: Jarvis contestó que la gala
era «en el ITUR», y ITUR es una PERSONA (la que vendía las entradas); el sitio estaba en el
enlace. Un resultado suelto no dice si un nombre es alguien o algún sitio, y el modelo lo
adivina. Con la ficha al lado deja de adivinar.

Dos fuentes, de más segura a menos, sin modelo en el momento de buscar:

1. **El propio índice** (vida.db): quien escribe en un WhatsApp es una persona. Eso no lo
   inventa nadie: es el remitente. (El de un correo no: puede ser una organización.)
2. **El cerebro** (cerebro.db, que llena Qwen en jacobo, ver `cerebro.py`): las entidades
   de cada documento con su tipo (persona, organización, proyecto, lugar, tema). Se usa si
   está; si no, solo lo primero. Se abre en solo lectura.

Lo que se devuelve son DATOS para el modelo, no texto de nadie: un tipo, cuántas veces sale
y con qué suele salir. Lógica pura sobre SQLite; la usa `servidor.py`.
"""

import re
import sqlite3
from collections import Counter

from indice import plano

FICHAS_MAX = 6
CON_MAX = 3
# Lo que no es un nombre aunque vaya con mayúscula al empezar una frase.
_NO_NOMBRE = frozenset("""
el la los las un una y o de del en a al por para con sin que se es mi tu su yo tu
hola vale si no ya hoy manana ayer lunes martes miercoles jueves viernes sabado domingo
enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre
whatsapp correo grupo chat foto documento enlace resumen
""".split())
_CANDIDATO = re.compile(r"\b([A-ZÁÉÍÓÚÑ][\wÁÉÍÓÚÑáéíóúñ'-]{2,}(?:\s+[A-ZÁÉÍÓÚÑ][\wáéíóúñ'-]{2,}){0,2})")
_QUIEN_LIMPIO = re.compile(r"^\[?(?:otro:\s*)?|\]?$")


def clave(nombre: str) -> str:
    """Cómo se comparan dos nombres: sin tildes, mayúsculas ni signos (como el cerebro)."""
    return plano(nombre)


def candidatos(resultados: list) -> list:
    """Los nombres propios que salen en unos resultados (título, quién, fragmento), en
    orden de aparición y sin repetir."""
    vistos, salida = set(), []
    for r in resultados or []:
        trozos = [str(r.get("titulo") or ""), str(r.get("fragmento") or "").replace("«", "").replace("»", "")]
        quien = _QUIEN_LIMPIO.sub("", str(r.get("quien") or "")).strip()
        if quien and not quien.upper().startswith("TÚ"):
            trozos.insert(0, quien)
        for t in trozos:
            for m in _CANDIDATO.findall(t):
                c = clave(m)
                if c and c not in vistos and c not in _NO_NOMBRE and not c.isdigit():
                    vistos.add(c)
                    salida.append(m.strip())
    return salida[:30]


def _remitentes(vida: sqlite3.Connection, claves: dict) -> dict:
    """{clave: veces} de los nombres que son, TAL CUAL, alguien que escribe por WhatsApp.

    Solo WhatsApp y solo el nombre entero: el remitente de un correo puede ser una
    organización («Universidad de Deusto», un boletín), y comparar por trozos hacía de
    «Deusto» una persona con 2.296 mensajes (2026-12-18, primera prueba de verdad)."""
    if not claves:
        return {}
    veces = Counter()
    for f in vida.execute("select quien, count(*) n from docs where fuente = 'whatsapp' "
                          "and quien <> '' group by quien"):
        q = clave(_QUIEN_LIMPIO.sub("", f["quien"] or ""))
        if q in claves:
            veces[q] += f["n"]
    return dict(veces)


def _del_cerebro(cerebro: sqlite3.Connection, claves: dict, ids: list) -> dict:
    """{clave: (tipo, nombre, documentos, [con qué suele salir])}"""
    salida = {}
    lista = list(claves)
    for k in range(0, len(lista), 200):
        trozo = lista[k:k + 200]
        marcas = ",".join("?" * len(trozo))
        for f in cerebro.execute(
                f"select clave, tipo, nombre, count(distinct id) n from entidades where clave in ({marcas}) "
                "group by clave, tipo order by n desc", trozo):
            if f["clave"] in salida:
                continue                     # el tipo más frecuente manda
            con = [r["nombre"] for r in cerebro.execute(
                "select e2.nombre, count(*) c from entidades e1 join entidades e2 on e1.id = e2.id "
                "where e1.clave = ? and e2.clave <> e1.clave group by e2.clave order by c desc limit ?",
                (f["clave"], CON_MAX))]
            salida[f["clave"]] = (f["tipo"], f["nombre"], f["n"], con)
    # Y lo que el cerebro sacó de los propios documentos encontrados, aunque no se nombre.
    for k in range(0, len(ids), 200):
        trozo = ids[k:k + 200]
        for f in cerebro.execute("select distinct clave, tipo, nombre from entidades where id in (%s) "
                                 "and tipo <> 'tema'" % ",".join("?" * len(trozo)), trozo):
            if f["clave"] not in salida:
                n = cerebro.execute("select count(distinct id) from entidades where clave = ?",
                                    (f["clave"],)).fetchone()[0]
                salida[f["clave"]] = (f["tipo"], f["nombre"], n, [])
    return salida


def fichas(vida: sqlite3.Connection, resultados: list, cerebro=None) -> list:
    """Las fichas de los nombres de unos resultados: [{nombre, es, veces, suele_salir_con}].
    `es` es «persona (le escribe por WhatsApp)» si es un remitente, y si no, el
    tipo del cerebro. Lo que no sale en ninguna de las dos no tiene ficha: mejor nada que
    una adivinanza."""
    nombres = candidatos(resultados)
    claves = {clave(n): n for n in nombres}
    if not claves:
        return []
    remitentes = _remitentes(vida, claves)
    cer = {}
    if cerebro is not None:
        try:
            cer = _del_cerebro(cerebro, claves, [str(r.get("id")) for r in resultados if r.get("id")])
        except sqlite3.Error:
            cer = {}                         # un cerebro a medio escribir no tumba la búsqueda
    salida = []
    orden = list(claves) + [c for c in cer if c not in claves]
    for c in orden:
        ficha = None
        if c in remitentes:
            ficha = {"nombre": claves.get(c) or cer[c][1], "es": "persona (le escribe por WhatsApp)",
                     "veces": remitentes[c]}
            if c in cer and cer[c][3]:
                ficha["suele_salir_con"] = cer[c][3]
        elif c in cer:
            tipo, nombre, n, con = cer[c]
            ficha = {"nombre": nombre, "es": tipo, "veces": n}
            if con:
                ficha["suele_salir_con"] = con
        if ficha:
            salida.append(ficha)
        if len(salida) >= FICHAS_MAX:
            break
    return salida


def abrir_cerebro(ruta: str):
    """El cerebro en solo lectura, o None si no está (aún no lo hay, o no se monta)."""
    if not ruta:
        return None
    try:
        con = sqlite3.connect(f"file:{ruta}?mode=ro", uri=True, check_same_thread=False)
        con.row_factory = sqlite3.Row
        con.execute("select 1 from entidades limit 1")
        return con
    except sqlite3.Error:
        return None
