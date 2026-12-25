"""El gemelo de la casa, preguntado de palabra: lo que hay detrás de `casa_gemelo`.

Ver docs/GEMELO.md, «Preguntárselo a Jarvis». El modelo monta la regla con lo que él ha
dicho («las luces al llegar», «la luz del cuarto a las tres»), con los aparatos y los
estados en español; aquí se pasa a lo que entiende el reproductor, se prueba y se contesta
con una frase que se pueda decir. Todo lo que no encaja vuelve como un motivo con el que el
modelo pueda corregirse solo (`NoEncaja`), nunca como una cuenta a medias.

Qué sale de aquí, porque lo lee un modelo que no vive en casa: cuentas. Ni una lista de a
qué hora entró o salió nadie, ni un solo aparato de los que la configuración excluye.
"""
from __future__ import annotations

import difflib
import json
import sqlite3
import time
from datetime import datetime
from pathlib import Path

import casa_cuando

from . import historia, reglas, rutinas, traducir

DIAS_POR_DEFECTO = 30
DIAS_RUTINAS = 60           # lo que hacía la casa hace medio año ya no es una rutina
# Lo de antes del tramo que se lee igual, para saber cómo estaba cada cosa al empezar. Cada
# día del archivo empieza con el estado que traía todo; una semana aguanta varios días sin leer.
DIAS_DE_CUERDA = 7
ATRASADO_S = 2 * 86400
MAX_CANDIDATOS, MAX_RUTINAS, MAX_AUTOMATIZACIONES = 8, 6, 12
MAX_CONDICIONES = 10

SOL = "sun.sun"
_YO = {"movil", "mi movil", "su movil", "el movil", "telefono", "mi telefono", "yo", "mikel"}
_SOL = {"sol", "el sol", SOL}
_NOCHE, _DIA = ("noche", "puest", "pone", "oscur", "below"), ("dia", "sal", "luz", "above")


class SinArchivo(RuntimeError):
    """No hay de dónde contar: el motivo, para decirlo."""


class NoEncaja(ValueError):
    """La regla no se entiende. `datos`: con qué puede corregirla el modelo."""

    def __init__(self, motivo: str, **datos):
        super().__init__(motivo)
        self.datos = datos


def _veces(n: int) -> str:
    return "una vez" if n == 1 else f"{n} veces"


def _dias(n: int) -> str:
    return "un día" if n == 1 else f"{n} días"


class Casa:
    """El archivo, con lo que Jarvis puede ver de él.

    `estados`: lo que dice Home Assistant ahora (nombres y clases); sin él se tira de los
    ids. `privado(texto)`: lo que es de otra persona de la casa. `ruido(id)`: lo que no es
    de nadie (leds, ajustes de los altavoces)."""

    def __init__(self, carpeta, estados=None, privado=lambda t: False, ruido=lambda t: False,
                 ahora: float | None = None):
        carpeta = Path(carpeta)
        self.ahora = time.time() if ahora is None else ahora
        try:
            # Sin la configuración no se sabe qué se ha excluido, y entonces no se cuenta nada.
            conf = json.loads((carpeta / "config.json").read_text(encoding="utf-8"))
            if not isinstance(conf, dict):
                raise ValueError
        except (OSError, ValueError):
            raise SinArchivo("El gemelo de la casa no tiene su configuración a mano (config.json), y sin "
                             "ella no sé qué es de otros: no miro nada.") from None
        try:
            self.db = historia.abrir_para_leer(carpeta / "historia.sqlite")
            self.resumen = historia.resumen(self.db)
            vistos = historia.estados_vistos(self.db)
        except FileNotFoundError:
            raise SinArchivo("El gemelo de la casa aún no tiene nada guardado.") from None
        except sqlite3.Error as e:
            raise SinArchivo(f"No puedo leer el archivo del gemelo ({type(e).__name__}): si está "
                             "archivando ahora mismo, en un minuto vale.") from None
        if not self.resumen["cambios"]:
            self.db.close()
            raise SinArchivo("El gemelo de la casa aún no tiene nada guardado.")
        self.conf, self.movil = conf, conf.get("movil")
        self.privado = privado
        lecturas = {l["entidad"]: l for l in map(casa_cuando.lectura, estados or [])}
        self.lecturas, self.vistos = {}, {}
        for entidad, lista in vistos.items():
            lec = lecturas.get(entidad) or casa_cuando.lectura({"entity_id": entidad})
            if entidad == self.movil:
                lec = {**lec, "nombre": "tu móvil"}
            # Excluir algo borra lo archivado en la pasada de esa noche: hasta entonces, aquí
            # ya no se ve.
            elif not historia.se_archiva(entidad, conf) or ruido(entidad) \
                    or privado(f"{entidad} {lec['nombre']}"):
                continue
            self.lecturas[entidad], self.vistos[entidad] = lec, lista

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.db.close()

    def nombre(self, entidad: str) -> str:
        if entidad == SOL:
            return "el sol"
        lec = self.lecturas.get(entidad)
        return (lec and lec["nombre"]) or entidad.split(".", 1)[-1].replace("_", " ")

    def tramo(self, dias) -> tuple:
        """(desde, hasta) de los últimos `dias` del archivo, sin pasarse de lo que hay."""
        n = casa_cuando.numero(dias)
        n = DIAS_POR_DEFECTO if n is None or n < 1 else n
        hasta = self.resumen["hasta"]
        return max(self.resumen["desde"], hasta - n * 86400), hasta

    def leer(self, desde: float, hasta: float, entidades) -> list:
        # `hasta` entra: es el último cambio que hay.
        return historia.leer(self.db, desde - DIAS_DE_CUERDA * 86400, hasta + 1, entidades) if entidades else []

    def atraso(self) -> str:
        if self.ahora - self.resumen["hasta"] <= ATRASADO_S:
            return ""
        dia = datetime.fromtimestamp(self.resumen["hasta"], reglas.ZONA).strftime("%d/%m")
        return f"El archivo va atrasado: solo llega hasta el {dia}."

    # ── De lo que ha dicho él a lo que hay en casa ────────────────────────────

    def _ficha(self, lec: dict) -> dict:
        return {"id": "mi móvil" if lec["entidad"] == self.movil else lec["entidad"], "nombre": self.nombre(lec["entidad"]),
                "estados": [v for v in self.vistos[lec["entidad"]] if casa_cuando.hay_dato(v)][:6]}

    def estados_de(self, entidad: str, pedido) -> list:
        """Los estados de Home Assistant de lo que ha dicho («encendida»), o []."""
        if isinstance(pedido, bool):
            pedido = "on" if pedido else "off"
        if isinstance(pedido, (list, tuple)):
            return list(dict.fromkeys(e for p in pedido for e in self.estados_de(entidad, p)))
        crudo, dicho = str(pedido or "").strip().lower(), casa_cuando.normal(pedido)
        vistos = self.vistos.get(entidad) or []
        if entidad == SOL:
            # La noche antes: «se pone de noche» lleva dentro el «día» de nadie.
            return (["below_horizon"] if any(p in dicho for p in _NOCHE)
                    else ["above_horizon"] if any(p in dicho for p in _DIA) else [])
        if entidad == self.movil:
            if dicho in ("home", "casa", "en casa", "a casa", "llega", "llega a casa", "dentro"):
                return ["home"]
            if dicho in ("not home", "fuera", "fuera de casa", "sale", "sale de casa", "se va"):
                # Fuera es cualquier sitio que no sea casa: HA dice el nombre de la zona.
                return ["not_home"] + [v for v in vistos if casa_cuando.hay_dato(v) and v not in ("home", "not_home")]
        for v in vistos:
            if v.lower() == crudo:
                return [v]
        lec = self.lecturas[entidad]
        estados = casa_cuando.estados_de(lec, pedido)
        if not estados and lec["dominio"] == "binary_sensor" and not lec["clase"]:
            # Sin Home Assistant delante no se sabe de qué es el sensor: se le cree.
            s = casa_cuando.sentido(pedido)
            estados = ["on"] if s in ("abierto", "encendido", "presencia") else ["off"] if s else []
        return estados

    def aparato(self, pedido, sirve=lambda entidad: True, que: str = "") -> str:
        """El id de lo que ha nombrado, o `NoEncaja` con los que se le parecen."""
        dicho = " ".join(str(pedido or "").lower().split())
        if casa_cuando.normal(dicho) in _YO or (self.movil and dicho == self.movil):
            if self.movil in self.vistos:
                return self.movil
            raise NoEncaja("El gemelo no guarda dónde está su móvil (falta `movil` en su configuración).")
        if dicho in _SOL:
            if SOL in self.vistos:
                return SOL
            raise NoEncaja("El gemelo no guarda cuándo sale o se pone el sol.")
        lecturas = [l for e, l in self.lecturas.items() if e not in (self.movil, SOL)]
        buenas, cerca = casa_cuando.elegir(lecturas, dicho, lambda l: sirve(l["entidad"]))
        if len(buenas) == 1:
            return buenas[0]["entidad"]
        if buenas:
            raise NoEncaja(f"Hay varios que encajan con «{pedido}»: repite con el id del que toca, y "
                           "pregúntale solo si no está claro.", candidatos=[self._ficha(l) for l in buenas[:MAX_CANDIDATOS]])
        if cerca:
            raise NoEncaja(f"«{pedido}» existe, pero no {que or 'encaja'}. Mira por qué estados ha pasado.",
                           candidatos=[self._ficha(l) for l in cerca[:MAX_CANDIDATOS]])
        raise NoEncaja(f"El gemelo no guarda nada que se llame «{pedido}». Las temperaturas y los consumos no "
                       "los guarda si no se añaden a mano, y lo de los demás de la casa, nunca.",
                       candidatos=[self._ficha(l) for l in self._parecidas(lecturas, dicho)])

    def _parecidas(self, lecturas: list, dicho: str) -> list:
        buscadas = casa_cuando.palabras(dicho.replace("_", " "))

        def puntos(l):
            suyas = casa_cuando.palabras(f"{l['entidad'].replace('_', ' ')} {l['nombre']}")
            return sum(max((difflib.SequenceMatcher(None, b, s).ratio() for s in suyas), default=0) for b in buscadas)
        orden = sorted(((puntos(l), l["entidad"], l) for l in lecturas), key=lambda x: (-x[0], x[1]))
        return [l for p, _, l in orden if p >= 0.7][:MAX_CANDIDATOS]

    def _con_estado(self, pieza: dict, campo: str) -> dict:
        """La pieza con el aparato y sus estados resueltos."""
        pedido = pieza[campo]
        entidad = self.aparato(pieza["entidad"], lambda e: bool(self.estados_de(e, pedido)), f"pasa a «{pedido}»")
        estados = self.estados_de(entidad, pedido)
        if not estados:
            raise NoEncaja(f"«{pieza['entidad']}» no pasa a «{pedido}».",
                           candidatos=[self._ficha(self.lecturas[entidad])])
        return {**pieza, "entidad": entidad, campo: estados}

    def _numerica(self, entidad: str) -> bool:
        return any(casa_cuando.numero(v) is not None for v in self.vistos[entidad])

    def entender(self, regla) -> dict:
        """La regla del modelo, con los ids y los estados de Home Assistant."""
        if isinstance(regla, str):
            try:
                regla = json.loads(regla)
            except ValueError:
                raise NoEncaja("`regla` no es un objeto JSON válido.") from None
        if not isinstance(regla, dict) or not regla:
            raise NoEncaja("Falta la `regla`: monta `cuando` y, si hace falta, `si`.")
        regla = json.loads(json.dumps(regla))
        condiciones = regla.get("si") or []
        if isinstance(condiciones, dict):
            condiciones = [condiciones]
        if isinstance(condiciones, list):
            condiciones = [{**s, "dias": _dias_cortos(s["dias"])} if isinstance(s, dict) and "dias" in s else s
                           for s in condiciones]
            regla["si"] = condiciones
        motivo = reglas.validar(regla)
        if motivo:
            raise NoEncaja(motivo)
        if len(condiciones) > MAX_CONDICIONES:
            raise NoEncaja(f"Demasiadas condiciones: {MAX_CONDICIONES} como mucho.")
        cuando = regla["cuando"]
        if "pasa_a" in cuando:
            cuando = self._con_estado(cuando, "pasa_a")
            if "de" in cuando:
                cuando["de"] = self.estados_de(cuando["entidad"], cuando["de"]) or [str(cuando["de"])]
            elif cuando["entidad"] == self.movil and "home" not in cuando["pasa_a"]:
                # Salir es salir DE CASA: ir de la uni al gimnasio no lo es.
                cuando["de"] = ["home"]
        elif "entidad" in cuando:
            cuando = {**cuando, "entidad": self.aparato(cuando["entidad"], self._numerica, "da un número")}
        regla["cuando"] = cuando
        for i, s in enumerate(condiciones):
            for campo in ("es", "no_es"):
                if campo in s:
                    condiciones[i] = self._con_estado(s, campo)
            if "por_encima" in s or "por_debajo" in s:
                condiciones[i] = {**s, "entidad": self.aparato(s["entidad"], self._numerica, "da un número")}
        if regla.get("en_falso_si"):
            regla["en_falso_si"] = self._con_estado(regla["en_falso_si"], "pasa_a")
        return regla

    # ── Las cuatro preguntas ──────────────────────────────────────────────────

    def probar(self, pedida, dias=None) -> dict:
        regla = self.entender(pedida)
        inf = self._reproducir([regla], dias)
        r = {"ok": True, "frase": frase(inf, regla), **_cuentas(inf), "regla": self._para_repetir(regla)}
        avisos = [self.atraso()]
        c = regla["cuando"]
        if inf["tras_reconexion"] and "de" not in c:
            avisos.append("Las de reconexión se quitan añadiendo `de` (el estado del que tiene que venir).")
        for entidad in sorted(reglas.entidades_de(regla)):
            if len([v for v in self.vistos[entidad] if casa_cuando.hay_dato(v)]) < 2:
                avisos.append(f"Ojo: {self.nombre(entidad)} no ha cambiado ni una vez en "
                              f"{_dias(round(self.resumen['dias']))}: puede que no informe.")
        return _con_avisos(r, avisos)

    def _para_repetir(self, regla: dict) -> dict:
        """La regla para devolvérsela al modelo: sin el nombre de máquina, sin listas de uno y
        con su móvil por su nombre."""
        def corta(v):
            if isinstance(v, dict):
                return {k: corta(x) for k, x in v.items()}
            if isinstance(v, list):
                return v[0] if len(v) == 1 and isinstance(v[0], str) else [corta(x) for x in v]
            return "mi móvil" if v == self.movil else v
        return {k: [corta(x) for x in v] if k == "si" else corta(v)
                for k, v in regla.items() if k not in ("id", "descripcion") and v not in ([], None)}

    def _reproducir(self, lista: list, dias) -> dict:
        desde, hasta = self.tramo(dias)
        cambios = self.leer(desde, hasta, set().union(*(reglas.entidades_de(r) for r in lista)))
        # Una regla que solo mira la hora no necesita ningún aparato, pero sí un tramo.
        return reglas.reproducir_varias(lista, cambios or [(desde, SOL, "")], desde, hasta)

    def rutinas(self, buscar: str = "") -> dict:
        desde, hasta = self.tramo(DIAS_RUTINAS)
        entidades = set(self.lecturas)
        cambios = self.leer(desde + DIAS_DE_CUERDA * 86400, hasta, entidades)
        palabras = casa_cuando.palabras(buscar)
        salida = []
        for ru in rutinas.todas(cambios, puertas=tuple(self.conf.get("puertas") or ())):
            if ru.get("ya_automatizada"):
                continue
            suyas = casa_cuando.normal(" ".join(f"{self.nombre(ru[k])} {ru[k]}" for k in ("entidad", "tras") if k in ru))
            if palabras and not all(p in suyas for p in palabras):
                continue
            una = {"tipo": ru["tipo"], "frase": self._rutina(ru)}
            if ru.get("regla"):
                una["regla"] = self._para_repetir(ru["regla"])
            salida.append(una)
        n = round(self.resumen["dias"] if self.resumen["dias"] < DIAS_RUTINAS else DIAS_RUTINAS)
        if not salida:
            dicho = f"En {_dias(n)} de archivo no veo ninguna rutina clara" + (" de eso." if palabras else ".")
        else:
            dicho = f"En {_dias(n)} veo {len(salida)} {'rutina' if len(salida) == 1 else 'rutinas'}. {salida[0]['frase']}"
        r = {"ok": True, "frase": dicho, "rutinas": salida[:MAX_RUTINAS], "hay_mas": len(salida) > MAX_RUTINAS,
             "nota": "Hablando, di dos o tres como mucho. Son propuestas: probar una es repetir con su `regla`."}
        return _con_avisos(r, [self.atraso()])

    def _rutina(self, ru: dict) -> str:
        nombre = self.nombre(ru["entidad"])
        nombre = nombre[:1].upper() + nombre[1:]
        if ru["tipo"] == "olvido":
            return (f"{nombre} se queda más de {_rato(ru['umbral_min'])} sin apagar o sin cerrar: "
                    f"{ru['veces']} de {_veces(ru['de'])}.")
        pasa = self._pasa(ru["entidad"], ru["estado"])
        if ru["tipo"] == "horario":
            cuando = "los laborables" if ru["cuando"] == "laborables" else "los fines de semana"
            return f"{nombre} {pasa} hacia las {ru['hora']} {cuando}: {ru['dias']} de {_dias(ru['de'])}."
        return (f"{nombre} {pasa} después de que {self.nombre(ru['tras'])} "
                f"{self._pasa(ru['tras'], ru['tras_estado'])}: {ru['veces']} de {_veces(ru['de'])}.")

    def _pasa(self, entidad: str, estado: str) -> str:
        """Cómo se dice que algo pasa a un estado."""
        if entidad == self.movil:
            return "llega a casa" if estado == "home" else "sale de casa"
        lec = self.lecturas[entidad]
        clase, dominio = lec["clase"], lec["dominio"]
        if dominio in ("light", "switch", "fan", "input_boolean", "climate") and estado in ("on", "off"):
            return "se enciende" if estado == "on" else "se apaga"
        if estado in ("open", "closed") or clase in casa_cuando._ABERTURAS and estado in ("on", "off"):
            return "se abre" if estado in ("open", "on") else "se cierra"
        if clase in casa_cuando._PRESENCIAS and estado in ("on", "off"):
            return "detecta a alguien" if estado == "on" else "deja de detectar a nadie"
        return f"pasa a «{estado}»"

    def escribir(self, pedida, dias=None, rechazo=lambda servicio, entidad: "") -> dict:
        """La regla, probada, y su YAML. Es una propuesta: instalarla lo hace una persona."""
        regla = self.entender(pedida)
        entonces = regla.get("entonces")
        if entonces is not None:
            if not isinstance(entonces, dict) or not (entonces.get("avisar") or entonces.get("entidad")):
                raise NoEncaja("`entonces` es {entidad, estado} o {avisar: texto}.")
            if entonces.get("entidad"):
                if not entonces.get("estado"):
                    raise NoEncaja("`entonces` necesita el `estado` en que dejar el aparato.")
                e = self._con_estado(entonces, "estado")
                # Abrir una persiana es «opening» y «open»: la orden es dejarla en el último.
                regla["entonces"] = {"entidad": e["entidad"], "estado": e["estado"][-1]}
        inf = self._reproducir([regla], dias)
        try:
            texto = traducir.yaml(traducir.a_automatizacion(regla, rechazo))
        except traducir.NoSeTraduce as e:
            raise NoEncaja(str(e)) from None
        prueba = frase(inf, regla)
        cabecera = ("# Propuesta del gemelo, SIN instalar. Para ponerla: Home Assistant → Ajustes →\n"
                    "# Automatizaciones → Crear → Editar en YAML, y pegar esto.\n"
                    f"# {prueba}\n")
        return _con_avisos({
            "ok": True, "frase": prueba, **_cuentas(inf), "yaml": cabecera + texto + "\n", "instalada": False,
            "nota": "Es una propuesta: no está puesta y tú no puedes ponerla. Por escrito, enséñale el YAML "
                    "entero en un bloque de código. Hablando no lo leas: di la frase y ofrécele guardárselo "
                    "en sus notas (`guardar_idea`) para pegarlo luego."
                    + ("" if entonces else " Sin `entonces`, la acción es un aviso en Home Assistant: pregúntale qué tiene que hacer."),
        }, [self.atraso()])

    def automatizaciones(self, configuraciones: list, dias=None, buscar: str = "") -> dict:
        """Las que ya hay, por el reproductor. `configuraciones`: [{"nombre", "activa",
        "conf": la de Home Assistant o None}]."""
        palabras = casa_cuando.palabras(buscar)
        salen, no_salen, ajenas, miradas = [], {}, 0, 0
        for a in configuraciones:
            nombre = " ".join(str(a.get("nombre") or "sin nombre").split())[:80]
            if self.privado(nombre):
                ajenas += 1
                continue
            if palabras and not all(p in casa_cuando.normal(nombre) for p in palabras):
                continue
            miradas += 1
            try:
                if not isinstance(a.get("conf"), dict):
                    raise traducir.NoSeTraduce("Home Assistant no me deja leerla (está escrita a mano)")
                lista, matiz = traducir.de_automatizacion(a["conf"])
                for r in lista:
                    if reglas.validar(r):
                        raise traducir.NoSeTraduce("no cabe en el formato del gemelo")
                    for entidad in reglas.entidades_de(r):
                        self._guardada(entidad)
            except traducir.NoSeTraduce as e:
                no_salen.setdefault(str(e), []).append(nombre)
                continue
            inf = self._reproducir(lista, dias)
            una = {"nombre": nombre, "activa": bool(a.get("activa")), **_cuentas(inf, corto=True)}
            if matiz:
                una["matiz"] = matiz
            salen.append(una)
        salen.sort(key=lambda u: (-u["veces"], u["nombre"]))
        n = round((lambda t: t[1] - t[0])(self.tramo(dias)) / 86400)
        if not miradas:
            dicho = "No encuentro ninguna automatización" + (" con ese nombre." if palabras else " que mirar.")
        else:
            dicho = (f"De {miradas} {'automatización' if miradas == 1 else 'automatizaciones'} puedo repasar {len(salen)}"
                     f" con el archivo de {_dias(n)}.")
            if salen and salen[0]["veces"]:
                u = salen[0]
                dicho += (f" La que más habría saltado es «{u['nombre']}»: {_veces(u['veces'])}"
                          + (f", {u['dudosas']} dudosas." if u["dudosas"] else "."))
            calladas = sum(not u["veces"] for u in salen)
            if calladas:
                dicho += f" {calladas} no {'habría' if calladas == 1 else 'habrían'} saltado nunca."
        r = {"ok": True, "frase": dicho, "dias": n, "repasadas": salen[:MAX_AUTOMATIZACIONES],
             "hay_mas": len(salen) > MAX_AUTOMATIZACIONES,
             "no_se_pueden": [{"motivo": m, "cuantas": len(l), "ejemplos": l[:3]}
                              for m, l in sorted(no_salen.items(), key=lambda x: -len(x[1]))],
             "nota": "Es lo que habrían saltado con lo que pasó de verdad, no lo que saltaron. «Dudosas»: al "
                     "volver un sensor de estar sin señal, repetidas en cinco minutos o de madrugada."}
        if ajenas:
            r["de_otros"] = f"{ajenas} son de otras personas de la casa: no se miran."
        return _con_avisos(r, [self.atraso()])

    def _guardada(self, entidad: str) -> None:
        """Lanza si esa entidad no está en el archivo, sin decir cuál si es de otro."""
        if entidad in self.vistos:
            return
        dominio = entidad.split(".", 1)[0]
        if dominio in ("person", "device_tracker"):
            raise traducir.NoSeTraduce("mira dónde está alguien, que el gemelo no lo guarda")
        if dominio == "media_player":
            raise traducir.NoSeTraduce("mira una tele o un altavoz, que el gemelo no los guarda")
        if dominio == "sensor":
            raise traducir.NoSeTraduce("mira un sensor que el gemelo no guarda (se añade en `incluir`)")
        raise traducir.NoSeTraduce("mira algo que el gemelo no guarda")


def _dias_cortos(dias) -> list:
    """«lunes», «Miércoles», «laborables» → lun, mie, …"""
    salida = []
    for d in [dias] if isinstance(dias, str) else dias if isinstance(dias, list) else []:
        d = casa_cuando.normal(d)
        salida += (list(reglas.DIAS[:5]) if d.startswith(("laborable", "entre semana"))
                   else list(reglas.DIAS[5:]) if d.startswith(("fin", "finde")) else [d[:3]])
    return salida or ["?"]


def _rato(minutos: float) -> str:
    m = round(minutos)
    if m >= 60 and m % 60 == 0:
        return "una hora" if m == 60 else f"{m // 60} horas"
    return f"{m} minutos"


def _cuentas(inf: dict, corto: bool = False) -> dict:
    marcas = {"al_reconectarse": inf["tras_reconexion"], "en_falso": inf["en_falso"],
              "repetidas": inf["en_rafaga"], "de_madrugada": inf["de_madrugada"]}
    r = {"veces": inf["disparos"], "dudosas": inf["dudosos"]}
    if corto:
        return r
    r.update(dias=inf["dias"], dias_con_alguna=inf["dias_con_disparo"], maximo_en_un_dia=inf["max_en_un_dia"])
    if inf["dudosos"]:
        r["por_que_dudosas"] = {k: v for k, v in marcas.items() if v}
    if inf["disparos"]:
        # Por horas y por días de la semana, y no la lista: la lista de cuándo entra y sale no
        # hace falta para contestar, y no tiene por qué salir de casa.
        r["por_hora"] = {f"{h:02d}h": n for h, n in inf["por_hora"].items()}
        r["por_dia_semana"] = inf["por_dia_semana"]
    return r


def _con_avisos(r: dict, avisos: list) -> dict:
    avisos = [a for a in avisos if a]
    return {**r, "avisos": avisos} if avisos else r


def frase(inf: dict, regla: dict) -> str:
    """Lo que ha salido, para decirlo en voz alta."""
    n, dias = inf["disparos"], inf["dias"]
    ultimos = "En el último día" if dias == 1 else f"En los últimos {dias} días"
    if "a_las" in regla["cuando"]:
        # «¿Cuántas noches…?»: una vez al día como mucho, así que lo que se cuenta son días.
        hora = regla["cuando"]["a_las"]
        if not n:
            return f"{ultimos}, a las {hora}, no se ha dado ni una vez."
        return f"{ultimos}, a las {hora}, se ha dado {_veces(n)}."
    if not n:
        return f"{ultimos} no habría saltado ni una vez."
    dicho = f"{ultimos} habría saltado {_veces(n)}"
    if n > 1:
        dicho += f", en {_dias(inf['dias_con_disparo'])}" + (" distintos" if inf["dias_con_disparo"] > 1 else "")
    d = inf["dudosos"]
    if not d:
        return dicho + ". Ninguna parece dudosa."
    causas = []
    if inf["tras_reconexion"]:
        causas.append("el sensor volvía de estar sin señal")
    if inf["en_falso"]:
        causas.append("se deshizo enseguida")
    if inf["en_rafaga"]:
        causas.append("venía pegada a la anterior")
    if inf["de_madrugada"] and not reglas._elige_la_hora(regla):
        causas.append("era de madrugada")
    porque = causas[0] if len(causas) == 1 else ", ".join(causas[:-1]) + " o " + causas[-1]
    if n == 1:
        return f"{dicho}, y es dudosa, porque {porque}."
    cuantas = "Todas son dudosas" if d == n else "Una es dudosa" if d == 1 else f"{d} son dudosas"
    return f"{dicho}. {cuantas}, porque {porque}."
