"""El índice de la vida: lo que se busca con «¿qué le regalé a mi madre el año pasado?».

Lógica pura sobre SQLite (FTS5, de la biblioteca estándar): guardar documentos, buscarlos
y decir cuántos hay. Sin red y sin modelo: lo usa `servidor.py` en jacobo y lo prueban
los tests del repositorio (tests/backend/test_vida_indice.py). Ver docs/VIDA.md.

Un documento es una cosa con fecha: un WhatsApp, un correo, un evento del calendario, una
idea, un archivo de OneDrive o el adjunto de un correo. Tiene un `id` estable que pone quien
lo manda (el backend), así que mandarlo dos veces lo deja igual: se reescribe, no se duplica.

**El catálogo** (2026-12-02): los archivos y los adjuntos son el «qué es y dónde está» de
todo lo que Mikel tiene. Su `extra` dice dónde (ruta, enlace) y lleva `version` (cambia si
cambia el contenido) y `legible` (si se le puede sacar el texto). El taller de Qwen pide
los `pendientes`, lee cada uno y devuelve un resumen con `resumir`; el resumen se guarda
aparte, por `id` y `version`, y se pega al texto del documento para que se encuentre por lo
que DICE y no solo por cómo se llama. Volver a mandar el documento no lo pierde; cambiarlo
(otra `version`) sí, y vuelve a estar pendiente.

La búsqueda es por palabras, no por significado, y es a propósito: la pregunta la
convierte en palabras Jarvis (el modelo que ya está pagado en cada turno), que sabe que
«regalo de mi madre» también puede ser «cumpleaños ama» o «perfume». Un modelo de
vectores aquí sería otro servicio que mantener para ganar poco: lo que Mikel busca son
cosas que dijo con palabras concretas.
"""

import json
import re
import sqlite3
import threading
import unicodedata

FUENTE_RE   = re.compile(r"^[a-z_]{1,20}$")
ID_MAX      = 200
TITULO_MAX  = 200
TEXTO_MAX   = 4000
QUIEN_MAX   = 80
EXTRA_MAX   = 2000
LIMITE_MAX  = 40
FOTOS_EXT   = ("jpg", "jpeg", "png", "heic", "webp")   # las que el modelo de visión describe
LISTAR_MAX  = 400
RESUMEN_MAX = 2500
PENDIENTES_MAX = 200
OBTENER_MAX = 50
CONTEXTO_MAX = 10       # mensajes de antes y de después, cada lado
CONTEXTO_IDS_MAX = 8
# Lo que separa el texto que manda el backend del resumen que se le pega detrás.
MARCA_RESUMEN = "\n\nResumen: "
# Palabras que no ayudan a encontrar nada y que, en modo «todas», dejarían sin resultados
# una búsqueda que Jarvis escriba en lenguaje natural.
VACIAS = frozenset("""
a al algo ante con contra de del desde donde durante el ella ellas ellos en entre era es
esa ese eso esta este esto fue fui ha han hasta la las le les lo los me mi mis muy nos o
para pero por que quien se sea si sin sobre su sus te tu tus un una uno unos unas y ya yo
cuando cual como mas otra otro hace hizo vez veces ultima ultimo pasado pasada año ano
""".split())

_ESQUEMA = """
create table if not exists docs (
    id      text primary key,
    fuente  text not null,
    fecha   text not null,
    titulo  text not null default '',
    texto   text not null default '',
    quien   text not null default '',
    extra   text not null default '{}'
);
create index if not exists docs_fuente_fecha on docs (fuente, fecha);
create index if not exists docs_chat_fecha on docs (json_extract(extra, '$.chat'), fecha)
    where fuente = 'whatsapp';
create table if not exists resumenes (
    id      text primary key,
    version text not null default '',
    resumen text not null default '',
    hecho   text not null default ''
);
create virtual table if not exists docs_fts using fts5(
    titulo, texto, quien,
    content='docs', content_rowid='rowid',
    tokenize="unicode61 remove_diacritics 2"
);
create trigger if not exists docs_ai after insert on docs begin
    insert into docs_fts(rowid, titulo, texto, quien)
    values (new.rowid, new.titulo, new.texto, new.quien);
end;
create trigger if not exists docs_ad after delete on docs begin
    insert into docs_fts(docs_fts, rowid, titulo, texto, quien)
    values ('delete', old.rowid, old.titulo, old.texto, old.quien);
end;
create trigger if not exists docs_au after update on docs begin
    insert into docs_fts(docs_fts, rowid, titulo, texto, quien)
    values ('delete', old.rowid, old.titulo, old.texto, old.quien);
    insert into docs_fts(rowid, titulo, texto, quien)
    values (new.rowid, new.titulo, new.texto, new.quien);
end;
"""


class DocumentoMalo(ValueError):
    """Un documento que no se guarda. El texto dice por qué (sin repetir su contenido)."""


def plano(texto) -> str:
    """Sin tildes, en minúsculas y con los signos como espacios: lo que se compara."""
    t = unicodedata.normalize("NFKD", str(texto or ""))
    t = "".join(c for c in t if not unicodedata.combining(c)).lower()
    return " ".join(re.sub(r"[^\w]+", " ", t).split())


def raiz(palabra: str) -> str:
    """Un plural o un tiempo verbal no pueden esconder lo buscado: «regalos», «regalé» y
    «regalo» acaban en «regal», que con el prefijo de FTS5 detrás los encuentra a todos.
    Corto a propósito: quitar el plural y, en las largas, la última vocal."""
    if len(palabra) > 5 and palabra.endswith("ones"):
        palabra = palabra[:-2]
    elif len(palabra) > 4 and palabra.endswith("es") and palabra[-3] not in "aeiou":
        palabra = palabra[:-2]
    elif len(palabra) > 3 and palabra.endswith("s"):
        palabra = palabra[:-1]
    if len(palabra) >= 6 and palabra[-1] in "aeiou":
        palabra = palabra[:-1]
    return palabra


def palabras(consulta: str) -> list:
    """Las palabras que de verdad se buscan, sin repetir y en orden."""
    vistas, salida = set(), []
    for p in plano(consulta).split():
        if p in VACIAS or (len(p) < 2 and not p.isdigit()):
            continue
        r = raiz(p)
        if r not in vistas:
            vistas.add(r)
            salida.append(r)
    return salida[:12]


def consulta_fts(lista: list, todas: bool = True) -> str:
    """De palabras a la consulta de FTS5. Cada una entre comillas (así ningún carácter
    cuenta como operador) y, si tiene cuatro letras o más, como prefijo."""
    trozos = [f'"{p}"*' if len(p) >= 4 else f'"{p}"' for p in lista]
    return (" " if todas else " OR ").join(trozos)


def _limpio(doc) -> tuple:
    if not isinstance(doc, dict):
        raise DocumentoMalo("no es un objeto")
    id_ = str(doc.get("id") or "").strip()
    fuente = str(doc.get("fuente") or "").strip()
    fecha = str(doc.get("fecha") or "").strip()
    if not id_ or len(id_) > ID_MAX:
        raise DocumentoMalo("id vacío o largo")
    if not FUENTE_RE.match(fuente):
        raise DocumentoMalo("fuente no válida")
    if not re.match(r"^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?)?", fecha):
        raise DocumentoMalo("fecha no válida")
    texto = str(doc.get("texto") or "")[:TEXTO_MAX]
    titulo = str(doc.get("titulo") or "")[:TITULO_MAX]
    if not (texto.strip() or titulo.strip()):
        raise DocumentoMalo("sin texto")
    extra = doc.get("extra") if isinstance(doc.get("extra"), dict) else {}
    extra_json = json.dumps(extra, ensure_ascii=False)
    if len(extra_json) > EXTRA_MAX:
        raise DocumentoMalo("extra demasiado largo")    # recortado no sería JSON
    return (id_, fuente, fecha[:25], titulo, texto, str(doc.get("quien") or "")[:QUIEN_MAX],
            extra_json)


def _version(extra_json: str) -> str:
    try:
        return str((json.loads(extra_json or "{}") or {}).get("version") or "")
    except (ValueError, AttributeError):
        return ""


def _con_resumen(texto: str, resumen: str) -> str:
    """El texto del documento con su resumen detrás (el anterior, si había, se quita)."""
    base = texto.split(MARCA_RESUMEN, 1)[0]
    if not resumen:
        return base
    return (base + MARCA_RESUMEN + resumen)[:TEXTO_MAX + RESUMEN_MAX]


class Indice:
    """Una base SQLite con su lock: el servidor la usa desde varios hilos."""

    def __init__(self, ruta: str = ":memory:"):
        self._db = sqlite3.connect(ruta, check_same_thread=False)
        self._db.row_factory = sqlite3.Row
        self._lock = threading.Lock()
        with self._lock:
            self._db.execute("pragma journal_mode=wal")
            self._db.executescript(_ESQUEMA)
            self._db.commit()

    def guardar(self, docs: list) -> dict:
        """Guarda (o reescribe por `id`) los que valen. {guardados, rechazados}."""
        filas, rechazados = [], 0
        for d in docs or []:
            try:
                filas.append(_limpio(d))
            except DocumentoMalo:
                rechazados += 1
        with self._lock:
            filas = self._pegar_resumenes(filas)
            self._db.executemany(
                "insert into docs (id, fuente, fecha, titulo, texto, quien, extra) "
                "values (?, ?, ?, ?, ?, ?, ?) on conflict(id) do update set "
                "fuente=excluded.fuente, fecha=excluded.fecha, titulo=excluded.titulo, "
                "texto=excluded.texto, quien=excluded.quien, extra=excluded.extra", filas)
            self._db.commit()
        return {"guardados": len(filas), "rechazados": rechazados}

    def _pegar_resumenes(self, filas: list) -> list:
        """A los que tienen un resumen de su misma versión, se les pega (con el lock)."""
        ids = [f[0] for f in filas]
        resumenes = {}
        for k in range(0, len(ids), 500):
            trozo = ids[k:k + 500]
            for r in self._db.execute("select id, version, resumen from resumenes where id in (%s)"
                                      % ",".join("?" * len(trozo)), trozo):
                resumenes[r["id"]] = (r["version"], r["resumen"])
        salida = []
        for f in filas:
            version, resumen = resumenes.get(f[0], ("", ""))
            if resumen and version and version == _version(f[6]):
                f = (*f[:4], _con_resumen(f[4], resumen), *f[5:])
            salida.append(f)
        return salida

    def resumir(self, id_: str, version: str, resumen: str) -> dict:
        """Guarda el resumen de un documento (de esa versión) y lo pega a su texto. Un
        resumen vacío también cuenta: dice «esta versión ya se intentó» (un PDF escaneado,
        uno con contraseña) para que no vuelva a salir en `pendientes`."""
        id_, version = str(id_ or "").strip()[:ID_MAX], str(version or "").strip()[:100]
        if not id_ or not version:
            raise DocumentoMalo("falta id o version")
        resumen = " ".join(str(resumen or "").split())[:RESUMEN_MAX]
        with self._lock:
            self._db.execute(
                "insert into resumenes (id, version, resumen, hecho) values (?, ?, ?, datetime('now')) "
                "on conflict(id) do update set version=excluded.version, resumen=excluded.resumen, "
                "hecho=excluded.hecho", (id_, version, resumen))
            fila = self._db.execute("select texto, extra from docs where id = ?", (id_,)).fetchone()
            aplicado = bool(fila and _version(fila["extra"]) == version)
            if aplicado:
                self._db.execute("update docs set texto = ? where id = ?",
                                 (_con_resumen(fila["texto"], resumen), id_))
            self._db.commit()
        return {"guardado": True, "aplicado": aplicado}

    def pendientes(self, fuentes, limite: int = 50, sin: str = "", fotos: bool = False) -> dict:
        """Los documentos legibles sin resumen de su versión actual, los más nuevos antes.

        Con `sin` (una marca, p. ej. «Se busca como:»), en cambio, los que ya tienen resumen
        de su versión pero sin esa marca, con el resumen en `fragmento`: lo que el taller
        completa sin volver a leer el documento.

        Con `fotos`, las fotos (por extensión, que no son «legibles») sin descripción de su
        versión: las que describe el modelo de visión."""
        fuentes = [f for f in (fuentes or []) if FUENTE_RE.match(str(f))]
        if not fuentes:
            return {"documentos": [], "total": 0}
        try:
            limite = max(1, min(int(limite or 50), PENDIENTES_MAX))
        except (TypeError, ValueError):
            limite = 50
        sin = str(sin or "").strip()[:40]
        if sin:
            falta = ("r.version is json_extract(d.extra, '$.version') and r.resumen <> '' "
                     "and instr(r.resumen, ?) = 0")
            params, fragmento = [*fuentes, sin], "r.resumen"
        else:
            falta = "(r.id is null or r.version is not json_extract(d.extra, '$.version'))"
            params, fragmento = list(fuentes), "''"
        if fotos:
            cual = "(" + " or ".join(f"lower(d.titulo) like '%.{e}'" for e in FOTOS_EXT) + ")"
        else:
            cual = "json_extract(d.extra, '$.legible') = 1"
        donde = ("d.fuente in (%s) and %s and " % (",".join("?" * len(fuentes)), cual)) + falta
        base = "from docs d left join resumenes r on r.id = d.id where " + donde
        with self._lock:
            total = self._db.execute("select count(*) " + base, params).fetchone()[0]
            filas = self._db.execute(
                f"select d.id, d.fuente, d.fecha, d.titulo, d.quien, d.extra, {fragmento} as fragmento "
                + base + " order by d.fecha desc limit ?", [*params, limite]).fetchall()
        return {"documentos": [self._fila(f) for f in filas], "total": total}

    def obtener(self, ids) -> dict:
        """Unos documentos por su id, con su `extra` (dónde están) y el texto recortado."""
        ids = [str(i)[:ID_MAX] for i in (ids or []) if str(i).strip()][:OBTENER_MAX]
        if not ids:
            return {"documentos": []}
        with self._lock:
            filas = self._db.execute(
                "select id, fuente, fecha, titulo, quien, extra, substr(texto, 1, 600) as fragmento "
                "from docs where id in (%s)" % ",".join("?" * len(ids)), ids).fetchall()
        return {"documentos": [self._fila(f) for f in filas]}

    def contexto(self, ids, alrededor: int = 4) -> dict:
        """Lo que rodea a unos documentos encontrados: un WhatsApp suelto («el 22 salimos»)
        no dice a qué contesta ni qué se dijo después. Para cada id de WhatsApp, los
        `alrededor` mensajes de antes y de después del MISMO chat, en orden; los demás
        (correo, archivo) no tienen vecinos: su texto ya es entero. Fase 1 del buscador
        (2026-12-18): lo pide el backend para los primeros resultados de cada búsqueda."""
        ids = [str(i)[:ID_MAX] for i in (ids or []) if str(i).strip()][:CONTEXTO_IDS_MAX]
        try:
            alrededor = max(1, min(int(alrededor or 4), CONTEXTO_MAX))
        except (TypeError, ValueError):
            alrededor = 4
        salida = {}
        campos = "id, fuente, fecha, titulo, quien, extra, substr(texto, 1, 400) as fragmento"
        with self._lock:
            for id_ in ids:
                fila = self._db.execute(
                    "select fuente, fecha, json_extract(extra, '$.chat') as chat from docs where id = ?",
                    (id_,)).fetchone()
                if not fila or fila["fuente"] != "whatsapp" or not fila["chat"]:
                    continue
                params = ("whatsapp", fila["chat"], fila["fecha"], alrededor)
                antes = self._db.execute(
                    f"select {campos} from docs where fuente = ? and json_extract(extra, '$.chat') = ? "
                    "and fecha < ? order by fecha desc limit ?", params).fetchall()
                despues = self._db.execute(
                    f"select {campos} from docs where fuente = ? and json_extract(extra, '$.chat') = ? "
                    "and fecha > ? order by fecha limit ?", params).fetchall()
                mismo = self._db.execute(
                    f"select {campos} from docs where fuente = ? and json_extract(extra, '$.chat') = ? "
                    "and fecha = ? order by rowid", params[:3]).fetchall()
                salida[id_] = [self._fila(f) for f in [*reversed(antes), *mismo, *despues]]
        return {"contextos": salida}

    def podar(self, fuente: str, pasada: str) -> int:
        """Tras repasar una fuente ENTERA, borra lo que no se vio en esa pasada (lo que ya
        no existe: un archivo borrado, un correo que se fue con su adjunto)."""
        pasada = str(pasada or "").strip()
        if not FUENTE_RE.match(fuente or "") or not pasada:
            return 0
        with self._lock:
            cur = self._db.execute(
                "delete from docs where fuente = ? and coalesce(json_extract(extra, '$.pasada'), '') != ?",
                (fuente, pasada))
            self._sin_huerfanos()
            self._db.commit()
            return cur.rowcount

    def buscar(self, consulta: str, fuentes=None, desde: str = "", hasta: str = "",
               limite: int = 10) -> dict:
        """Lo que más se parece, primero. Primero lo que tiene TODAS las palabras y, si no
        llena el límite, lo que tiene alguna (y lo dice, `modo`): una palabra de más, o un
        sinónimo que el documento no usa («cv curriculum» y el PDF del CV no dice
        «currículum»), no puede dejar a Jarvis creyendo que no existe."""
        lista = palabras(consulta)
        if not lista:
            return {"modo": "", "palabras": [], "resultados": []}
        try:
            limite = max(1, min(int(limite or 10), LIMITE_MAX))
        except (TypeError, ValueError):
            limite = 10
        filtros, params = [], []
        fuentes = [f for f in (fuentes or []) if FUENTE_RE.match(str(f))]
        if fuentes:
            filtros.append("d.fuente in (%s)" % ",".join("?" * len(fuentes)))
            params += fuentes
        if re.match(r"^\d{4}-\d{2}-\d{2}", desde or ""):
            filtros.append("d.fecha >= ?")
            params.append(desde[:10])
        if re.match(r"^\d{4}-\d{2}-\d{2}", hasta or ""):
            filtros.append("d.fecha < ?")
            params.append(hasta[:10] + "~")       # «~» va después de cualquier hora
        donde = (" and " + " and ".join(filtros)) if filtros else ""
        sql = ("select d.id, d.fuente, d.fecha, d.titulo, d.quien, d.extra, "
               "snippet(docs_fts, 1, '«', '»', '…', 28) as fragmento, "
               "bm25(docs_fts, 2.0, 1.0, 1.5) as rango "
               "from docs_fts join docs d on d.rowid = docs_fts.rowid "
               f"where docs_fts match ?{donde} order by rango limit ?")
        with self._lock:
            filas = self._db.execute(sql, [consulta_fts(lista, True), *params, limite]).fetchall()
            modo = "todas" if filas else ""
            if len(filas) < limite and len(lista) >= 2:
                vistos = {f["id"] for f in filas}
                mas = [f for f in self._db.execute(sql, [consulta_fts(lista, False), *params, limite]).fetchall()
                       if f["id"] not in vistos]
                if mas:
                    modo = "todas+alguna" if filas else "alguna"
                    filas = filas + mas[:limite - len(filas)]
        return {"modo": modo, "palabras": lista, "resultados": [self._fila(f) for f in filas]}

    def listar(self, desde: str, hasta: str, fuentes=None, limite: int = 200) -> dict:
        """Lo que pasó entre dos instantes (ISO en UTC, `desde` incluido y `hasta` no), por
        orden. Es lo que pide la máquina del tiempo («¿qué hice el 3 de agosto?»): no hay
        palabras que buscar, solo un trozo de calendario. El texto va recortado; el
        entero se busca con `buscar`."""
        bien = re.compile(r"^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}Z)?$")
        if not (bien.match(desde or "") and bien.match(hasta or "")):
            return {"documentos": [], "total": 0}
        try:
            limite = max(1, min(int(limite or 200), LISTAR_MAX))
        except (TypeError, ValueError):
            limite = 200
        filtros, params = ["fecha >= ?", "fecha < ?"], [desde, hasta]
        fuentes = [f for f in (fuentes or []) if FUENTE_RE.match(str(f))]
        if fuentes:
            filtros.append("fuente in (%s)" % ",".join("?" * len(fuentes)))
            params += fuentes
        donde = " and ".join(filtros)
        with self._lock:
            total = self._db.execute(f"select count(*) from docs where {donde}", params).fetchone()[0]
            filas = self._db.execute(
                f"select id, fuente, fecha, titulo, quien, extra, substr(texto, 1, 240) as fragmento "
                f"from docs where {donde} order by fecha limit ?", [*params, limite]).fetchall()
        return {"documentos": [self._fila(f) for f in filas], "total": total}

    @staticmethod
    def _fila(f) -> dict:
        d = {"id": f["id"], "fuente": f["fuente"], "fecha": f["fecha"],
             "fragmento": f["fragmento"] or ""}
        if f["titulo"]:
            d["titulo"] = f["titulo"]
        if f["quien"]:
            d["quien"] = f["quien"]
        try:
            extra = json.loads(f["extra"] or "{}")
        except ValueError:
            extra = {}
        if extra:
            d["extra"] = extra
        return d

    def estado(self) -> dict:
        """Cuántos hay de cada fuente, el más reciente y el más antiguo: de aquí sale por
        dónde sigue el backend al alimentarlo, hacia delante y hacia atrás (no hay que
        guardar ningún cursor en otro sitio)."""
        with self._lock:
            filas = self._db.execute("select fuente, count(*) as n, max(fecha) as ultimo, "
                                     "min(fecha) as primero from docs group by fuente").fetchall()
        return {f["fuente"]: {"n": f["n"], "ultimo": f["ultimo"], "primero": f["primero"]}
                for f in filas}

    def olvidar(self, fuente: str = "", ids=None) -> int:
        """Borra una fuente entera o unos ids. Devuelve cuántos."""
        with self._lock:
            if ids:
                ids = [str(i)[:ID_MAX] for i in ids][:1000]
                cur = self._db.execute("delete from docs where id in (%s)" % ",".join("?" * len(ids)), ids)
            elif FUENTE_RE.match(fuente or ""):
                cur = self._db.execute("delete from docs where fuente = ?", (fuente,))
            else:
                return 0
            self._sin_huerfanos()
            self._db.commit()
            return cur.rowcount

    def _sin_huerfanos(self) -> None:
        """El resumen de un documento que ya no está se va con él: puede llevar lo que el
        documento decía, y lo olvidado tiene que olvidarse entero."""
        self._db.execute("delete from resumenes where id not in (select id from docs)")
