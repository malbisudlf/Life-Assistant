"""«Cuando pase X en casa, haz Y»: órdenes que esperan a que cambie algo en Home Assistant.

El caso que lo pidió (2026-12-12, por teléfono): «según se abra la puerta de garaje, quiero
que me recuerdes que tome la pastilla». Había recordatorios por hora, por sitio y por
persona, y órdenes para cuando una cámara viera algo; nada que saltara con una puerta, una
luz, la lavadora o una temperatura.

Aquí está todo lo que no toca `main.py`: qué aparato es el que él nombra, qué estados
cuentan como «abierta» o «encendida», la máquina de estados de cada orden y el vigía que las
recorre. La red entra por funciones que se le pasan al `Vigia` (las pone el enganche,
«CUANDO PASE ALGO EN CASA» de `main.py`); solo el `Timbre` abre un WebSocket él mismo.

Tres reglas que no se negocian:

1. **Salta un cambio, no un estado.** Si la puerta ya estaba abierta al decirlo, tiene que
   cerrarse y volver a abrirse. Y `unavailable`/`unknown` no son un estado: un sensor que
   vuelve de quedarse sin red no ha abierto nada.
2. **Una vez es una vez**, también si el backend se reinicia a medias. Lo último que se vio
   (`marca`) viaja con la orden en `reglas_usuario`; al volver, el histórico de HA dice lo
   que pasó mientras tanto, y la orden se borra ANTES de actuar.
3. **El modelo rellena campos, no escribe la condición**, como en las reglas aprobadas.

Ver «Cuando pase algo en casa» en `docs/JARVIS.md`.
"""

from __future__ import annotations

import json
import logging
import re
import time
import unicodedata
from datetime import datetime

logger = logging.getLogger("life-assistant")

SIN_DATO = frozenset({"", "none", "unknown", "unavailable"})
# Lo que tarda el histórico de HA en tener lo último (su recorder escribe cada 5 s): un
# cambio más reciente que esto se deja para la pasada siguiente en vez de darlo por no visto.
HISTORIA_ASIENTA_S = 8.0
# Sin mirar más de esto (un reinicio, HA caído), lo del medio se le pregunta al histórico.
HUECO_S = 30.0
# Un suceso más viejo que esto se cuenta, pero ya no mueve nada en casa: es la misma regla
# que caduca las órdenes de la cola. Volver a las tres horas encendiendo una luz, no.
TARDE_S = 15 * 60
# Con «siempre», lo que pasa entre dos disparos: una puerta que rebota no son dos avisos.
PAUSA_S = 5 * 60


def normal(texto) -> str:
    texto = unicodedata.normalize("NFKD", str(texto or "").lower())
    return re.sub(r"[^a-z0-9.,]+", " ", texto.encode("ascii", "ignore").decode()).strip()


def numero(valor):
    """El número, o None. Un `nan` tampoco es un número: no pasa de nada ni baja de nada."""
    try:
        n = float(str(valor).replace(",", ".").strip())
    except (TypeError, ValueError):
        return None
    return n if n == n and abs(n) != float("inf") else None


def cifra(n: float) -> str:
    texto = f"{float(n):.2f}".rstrip("0").rstrip(".")
    return ("0" if texto == "-0" else texto).replace(".", ",")


def epoch(iso) -> float:
    try:
        return datetime.fromisoformat(str(iso).replace("Z", "+00:00")).timestamp()
    except ValueError:
        return 0.0


def lectura(x: dict) -> dict:
    """Lo que hace falta de un estado de HA. El valor de un termostato es la temperatura que
    hay, no el modo: «cuando el salón pase de 23» no habla de otra cosa."""
    a = x.get("attributes") or {}
    entidad = str(x.get("entity_id") or "")
    dominio = entidad.split(".")[0]
    estado = str(x.get("state") if x.get("state") is not None else "")
    clima = dominio == "climate"
    return {"entidad": entidad, "dominio": dominio, "estado": estado,
            "nombre": " ".join(str(a.get("friendly_name") or "").split()),
            "clase": str(a.get("device_class") or ""),
            "unidad": "°C" if clima else str(a.get("unit_of_measurement") or ""),
            "opciones": [str(o) for o in (a.get("options") or [])],
            "valor": numero(a.get("current_temperature") if clima else estado),
            "cambio": epoch(x.get("last_changed")),
            "tocado": epoch(x.get("last_updated") or x.get("last_changed"))}


def hay_dato(estado) -> bool:
    return str(estado or "").strip().lower() not in SIN_DATO


# ── De lo que dice él a los estados de Home Assistant ────────────────────────

_SENTIDOS = (   # el orden importa: «desbloqueada» antes que «bloqueada»
    ("abierto",   r"\b(abiert|abr[aei]|abrir|desbloque|open|unlock)"),
    ("cerrado",   r"\b(cerrad|cierr|cerrar|bloque|close|lock)"),
    ("terminado", r"\b(termin|acab|fin\b|finaliz|finish|complet|program ended|hech[ao])"),
    ("marcha",    r"\b(en marcha|empie|empez|arran|funcionando|imprimiendo|lavando|running|in use)"),
    ("vacio",     r"\b(sin (movimiento|presencia|nadie)|nadie|vaci[ao])"),
    ("presencia", r"\b(movimiento|presencia|alguien|ocupad)"),
    ("apagado",   r"\b(apag|off\b|parad[ao]|se pare)"),
    ("encendido", r"\b(encend|enciend|prend|on\b|puest[ao])"),
)
_ABERTURAS  = {"door", "garage_door", "window", "opening"}
_PRESENCIAS = {"motion", "occupancy", "presence", "moving"}
_SI_NO      = {"light", "switch", "fan", "input_boolean", "humidifier", "binary_sensor"}
_TELE_ON    = ["on", "playing", "paused", "idle", "buffering"]
_FINALES    = {"program_ended", "finished", "finish", "complete", "completed", "done", "ended"}
_EN_MARCHA  = {"in_use", "running", "printing", "cleaning", "main_wash", "washing"}


def sentido(texto) -> str:
    t = normal(texto)
    return next((s for s, patron in _SENTIDOS if re.search(patron, t)), "")


def estados_de(lec: dict, pedido: str) -> list:
    """Los estados de HA que valen por lo que ha dicho, para ESE aparato. [] = no encaja.

    Es lo que distingue el sensor de la puerta de su pila, su relé y su botón de reinicio,
    que se llaman igual: solo uno de ellos se puede «abrir»."""
    dominio, clase, opciones = lec["dominio"], lec["clase"], lec["opciones"]
    crudo = str(pedido or "").strip().lower()
    if crudo in opciones or (dominio in _SI_NO and crudo in ("on", "off")):
        return [crudo]
    s = sentido(pedido)
    if s in ("abierto", "cerrado"):
        abre = s == "abierto"
        if dominio == "binary_sensor" and clase in _ABERTURAS:
            return ["on"] if abre else ["off"]
        if dominio == "binary_sensor" and clase == "lock":     # HA: on = sin echar
            return ["on"] if abre else ["off"]
        if dominio == "cover":
            return ["opening", "open"] if abre else ["closed"]
        if dominio == "lock":
            return ["unlocked", "open"] if abre else ["locked"]
        return []
    if s in ("presencia", "vacio"):
        if dominio == "binary_sensor" and clase in _PRESENCIAS:
            return ["on"] if s == "presencia" else ["off"]
        return []
    if s in ("terminado", "marcha"):
        if dominio == "vacuum":
            return ["docked"] if s == "terminado" else ["cleaning"]
        return [o for o in opciones if o in (_FINALES if s == "terminado" else _EN_MARCHA)]
    if s in ("encendido", "apagado"):
        enc = s == "encendido"
        if dominio == "binary_sensor" and clase in _ABERTURAS | _PRESENCIAS | {
                "lock", "battery", "connectivity", "problem", "update"}:
            return []
        if dominio in _SI_NO:
            return ["on"] if enc else ["off"]
        if dominio == "media_player":
            return list(_TELE_ON) if enc else ["off", "standby"]
        if dominio == "climate":
            return ["heat", "cool", "heat_cool", "auto", "dry", "fan_only"] if enc else ["off"]
        return []
    # Lo demás, tal cual lo escribe HA («armed_away»), y solo donde se sabe qué hay.
    if re.fullmatch(r"[a-z_]{2,40}", crudo) and crudo not in SIN_DATO \
            and dominio in ("alarm_control_panel", "vacuum", "climate", "media_player"):
        return [crudo]
    return []


# ── Qué aparato es ───────────────────────────────────────────────────────────

DOMINIOS = frozenset({"binary_sensor", "sensor", "light", "switch", "fan", "cover", "lock", "climate",
                      "media_player", "input_boolean", "humidifier", "vacuum", "alarm_control_panel"})
ENTIDAD_RE = re.compile(r"^[a-z_]{1,32}\.[a-z0-9_]{1,64}$")
_VACIAS    = frozenset("el la los las un una unos unas de del en al a mi su que y".split())
_TELE_RE   = re.compile(r"\b(tv|tele|television|televisor)\b")


def palabras(texto) -> list:
    return [p for p in re.split(r"[ .,]+", normal(texto)) if p and p not in _VACIAS]


def _pajar(lec: dict) -> str:
    extra = {"climate": " temperatura calefaccion termostato clima",
             "media_player": " tele television" if _TELE_RE.search(
                 normal(f"{lec['entidad']} {lec['nombre']}")) else ""}.get(lec["dominio"], "")
    return f" {normal(lec['entidad'].replace('.', ' '))} {normal(lec['nombre'])}{extra} "


def _encaja(pajar: str, palabra: str) -> bool:
    raiz = palabra[:-1] if len(palabra) > 4 and palabra.endswith("s") else palabra
    return f" {raiz}" in pajar


def se_mira(lec: dict) -> bool:
    """De los `media_player`, solo las teles: los Echo están en los cuartos de otros, y saber
    cuándo ponen música no es asunto de Jarvis."""
    if lec["dominio"] not in DOMINIOS:
        return False
    if lec["dominio"] == "media_player":
        return lec["clase"] == "tv" or bool(_TELE_RE.search(normal(f"{lec['entidad']} {lec['nombre']}")))
    return True


def elegir(lecturas: list, pedido: str, sirve) -> tuple:
    """(las que encajan con lo que ha dicho y sirven, las que encajan de nombre).

    `sirve(lectura)` es la condición: un nombre a secas casi siempre da varias. Si una se
    llama exactamente así, es esa."""
    crudo = str(pedido or "").strip().lower()
    miradas = [l for l in lecturas if se_mira(l)]
    if ENTIDAD_RE.match(crudo):
        cerca = [l for l in miradas if l["entidad"] == crudo]
    else:
        buscadas = palabras(pedido)
        cerca = [l for l in miradas if buscadas and all(_encaja(_pajar(l), p) for p in buscadas)]
    buenas = [l for l in cerca if sirve(l)]
    if len(buenas) > 1:
        # Con dos que valen, una sin dato no le gana a la que informa.
        buenas = [l for l in buenas if hay_dato(l["estado"])] or buenas
        exactas = [l for l in buenas if set(palabras(l["nombre"])) == set(palabras(pedido))]
        buenas = exactas or buenas
    return buenas, cerca


def pila_baja(lecturas: list, entidad: str, limite: float = 20):
    """La pila del sensor elegido, si está en las últimas: «sensor.X_bateria» para
    «binary_sensor.X_…». El de la puerta del garaje estuvo un mes entero callado."""
    objeto = entidad.split(".")[-1]
    for l in lecturas:
        m = re.fullmatch(r"sensor\.([a-z0-9_]+)_(bateria|battery|battery_level)", l["entidad"])
        if m and (objeto == m[1] or objeto.startswith(m[1] + "_")):
            if l["valor"] is not None and l["valor"] <= limite:
                return l["valor"]
    return None


# ── La máquina de estados de una orden ───────────────────────────────────────
# `cond`: {"tipo": "estado", "estados": [...]} | {"tipo": "encima"|"debajo", "valor": n},
# con "minutos" (0 = en cuanto pase). `marca`: lo que se recuerda entre pasadas.
#   cumple  si lo último que se vio cumple la condición; None = aún no se ha visto nada
#   desde   desde cuándo está así
#   hecho   este tramo ya ha saltado (o ya venía cumplido): hay que salir y volver a entrar
#   visto   el `last_changed` de HA de lo último que se vio

def cumple(cond: dict, estado, valor=None):
    """True/False, o None si ahí no hay dato."""
    if cond.get("tipo") == "estado":
        return str(estado).lower() in cond["estados"] if hay_dato(estado) else None
    if valor is None:
        return None
    return valor > cond["valor"] if cond["tipo"] == "encima" else valor < cond["valor"]


def marca_inicial(cond: dict, lec: dict, ahora: float) -> dict:
    c = cumple(cond, lec["estado"], lec["valor"])
    if c is None:
        # Pedida con el sensor sin señal: lo de antes de pedirla no cuenta, y lo primero que
        # diga al volver es el punto de partida, no un cambio.
        return {"cumple": None, "desde": ahora, "hecho": False, "visto": ahora}
    minutos = float(cond.get("minutos") or 0)
    desde = min(lec["cambio"] or ahora, ahora)
    # «Si lleva diez minutos abierta»: el rato que ya lleva cuenta, salvo que ya se haya
    # pasado. Con un número no: el enchufe de la lavadora parada ya está por debajo de 5 W,
    # y «cuando acabe» es cuando vuelva a bajar.
    cuenta = cond["tipo"] == "estado" and minutos > 0 and ahora - desde < minutos * 60
    return {"cumple": c, "desde": desde, "hecho": c and not cuenta, "visto": lec["cambio"]}


def paso(marca: dict, cond: dict, c, cambio: float, ahora: float) -> tuple:
    """Un paso con lo que se ve ahora: (marca nueva, cuándo saltó o None)."""
    if c is None:
        return marca, None
    marca = {**marca, "visto": max(float(marca.get("visto") or 0), cambio)}
    espera = float(cond.get("minutos") or 0) * 60
    if c != marca["cumple"]:
        de_partida = marca["cumple"] is None and c and not (cond["tipo"] == "estado" and espera)
        marca.update(cumple=c, desde=min(cambio or ahora, ahora), hecho=de_partida)
    if marca["cumple"] and not marca["hecho"] and ahora - marca["desde"] >= espera:
        marca["hecho"] = True
        return marca, marca["desde"] + espera
    return marca, None


def repasar(marca: dict, cond: dict, tramos: list, ahora: float) -> tuple:
    """Lo que pasó mientras no se miraba: `tramos` = [(cuándo, estado)…] del histórico."""
    salto = None
    tramos = sorted(t for t in tramos if hay_dato(t[1]) and t[0] > float(marca.get("visto") or 0))
    for i, (ts, estado) in enumerate(tramos):
        fin = tramos[i + 1][0] if i + 1 < len(tramos) else ahora
        marca, t = paso(marca, cond, cumple(cond, estado), ts, fin)
        salto = salto if salto is not None else t
    return marca, salto


def informa(tramos, cond: dict) -> str:
    """Qué dice el histórico de un sensor: "si" (ha estado así alguna vez), "nunca", "mudo"
    (ni un dato) o "" si no se pudo mirar."""
    if tramos is None:
        return ""
    reales = [e for _, e in tramos if hay_dato(e)]
    if not reales:
        return "mudo"
    return "si" if any(cumple(cond, e) for e in reales) else "nunca"


def de_diario(lec: dict) -> bool:
    """Si es de los que cambian a diario, y dos semanas sin hacerlo significan que no
    informa. Un detector de humo callado está bien; una puerta que nunca se abre, no."""
    return (lec["dominio"] in ("cover", "lock")
            or lec["dominio"] == "binary_sensor" and lec["clase"] in _ABERTURAS | _PRESENCIAS | {"lock"})


# ── Cómo se dice ─────────────────────────────────────────────────────────────

_FEMENINAS  = set("puerta luz luces tele television lavadora secadora lampara impresora ventana "
                  "temperatura persiana alarma calefaccion caldera cocina".split())
_MASCULINAS = set("enchufe ventilador garaje coche salon termostato sensor purificador jardin "
                  "pasillo toldo bano".split())
_SE = {"abierto": "se abra", "cerrado": "se cierre", "encendido": "se encienda",
       "apagado": "se apague", "terminado": "termine", "marcha": "se ponga en marcha",
       "presencia": "detecte a alguien", "vacio": "deje de detectar a nadie"}
_YA = {"abierto": "se ha abierto", "cerrado": "se ha cerrado", "encendido": "se ha encendido",
       "apagado": "se ha apagado", "terminado": "ha terminado",
       "marcha": "se ha puesto en marcha", "presencia": "ha detectado a alguien",
       "vacio": "ya no detecta a nadie"}


def como_se_llama(pedido: str, lec: dict) -> str:
    """Como lo dice él, con su artículo. Si vino el id, el nombre de HA; y si ese no dice
    nada (el de la puerta del garaje se llama «Puerta»), lo que cuenta su id."""
    nombre = " ".join(str(pedido or "").split())[:60]
    if not nombre or ENTIDAD_RE.match(nombre.lower()):
        nombre = lec["nombre"]
        if len(palabras(nombre)) < 2:
            nombre = " ".join(dict.fromkeys(lec["entidad"].split(".")[-1].split("_"))) or nombre
    primera = normal(nombre).split(" ")[0]
    if primera in _FEMENINAS:
        return f"{'las' if primera == 'luces' else 'la'} {nombre[:1].lower()}{nombre[1:]}"
    if primera in _MASCULINAS:
        return f"el {nombre[:1].lower()}{nombre[1:]}"
    return nombre


def _umbral(cond: dict) -> str:
    return f"{cifra(cond['valor'])} {cond.get('unidad') or ''}".strip()


def condicion_hablada(cond: dict, nombre: str) -> str:
    """«se abra la puerta del garaje», para ir detrás de «cuando»."""
    minutos = float(cond.get("minutos") or 0)
    rato = f" y siga así {cifra(minutos)} minuto{'' if minutos == 1 else 's'}" if minutos else ""
    if cond["tipo"] == "encima":
        return f"{nombre} pase de {_umbral(cond)}{rato}"
    if cond["tipo"] == "debajo":
        return f"{nombre} baje de {_umbral(cond)}{rato}"
    verbo = _SE.get(cond.get("sentido") or "")
    if not verbo:
        return f"{nombre} pase a «{cond['estados'][0]}»{rato}"
    return f"{verbo} {nombre}{rato}" if verbo.startswith("se ") else f"{nombre} {verbo}{rato}"


def suceso_hablado(cond: dict, nombre: str, hora: str, valor=None) -> str:
    minutos = float(cond.get("minutos") or 0)
    if cond["tipo"] in ("encima", "debajo"):
        pasa = "ha pasado de" if cond["tipo"] == "encima" else "ha bajado de"
        ahora = f" (está en {cifra(valor)})" if valor is not None else ""
        frase = f"{nombre} {pasa} {_umbral(cond)}{ahora}"
    else:
        ya = _YA.get(cond.get("sentido") or "") or f"ha pasado a «{cond['estados'][0]}»"
        frase = f"{ya} {nombre}" if ya.startswith("se ha") else f"{nombre} {ya}"
    if minutos:
        frase += f" y lleva así {cifra(minutos)} min"
    # La de otro día ya viene entera: «ayer a las 23:50».
    return f"{frase[:1].upper()}{frase[1:]}, {hora if ' ' in hora else f'a las {hora}'}"


# ── El vigía ─────────────────────────────────────────────────────────────────

class Vigia:
    """Recorre las órdenes vivas. No sabe de Supabase ni de HA: se lo dan hecho.

    - `reglas()`                 → [{"clave", "parametros"}…]
    - `leer(entidades)`          → {entidad: lectura}; lanza si HA no contesta
    - `historia(entidad, desde)` → [(cuándo, estado)…] o None
    - `guardar(clave, parametros)` y `borrar(clave, desde)`: solo la fila de ESA orden. Con
      la clave sola, quitarla y volver a pedirla dejaría a la vieja borrar a la nueva.
    - `actuar(clave, parametros, cuando, lectura, tarde)`
    """

    def __init__(self, *, reglas, leer, historia, guardar, borrar, actuar, ahora=None):
        self._reglas, self._leer, self._historia = reglas, leer, historia
        self._guardar, self._borrar, self._actuar = guardar, borrar, actuar
        self._ahora = ahora or (lambda: time.time())
        self._mem: dict = {}          # (clave, desde) → lo de esa orden entre pasadas
        self._acabadas: set = set()   # disparadas o caducadas: no vuelven aunque falle el borrado
        self.entidades: tuple = ()    # las que hay que mirar, para el timbre

    def pasada(self) -> bool:
        """Una vuelta. True si queda alguna orden que vigilar."""
        ahora, vivas = self._ahora(), []
        for regla in self._reglas():
            clave, p = str(regla.get("clave") or ""), regla.get("parametros") or {}
            if not (clave and ENTIDAD_RE.match(str(p.get("entidad") or "")) and _cond_buena(p.get("cond"))):
                continue
            quien = (clave, p.get("desde"))
            if quien in self._acabadas or 0 < float(p.get("hasta") or 0) < ahora:
                self._acabadas.add(quien)
                self._borrar(clave, p.get("desde"))
                continue
            vivas.append((quien, p))
        self._mem = {q: self._mem[q] for q, _ in vivas if q in self._mem}
        self.entidades = tuple(sorted({p["entidad"] for _, p in vivas}))
        if not vivas:
            return False
        lecturas = self._leer(self.entidades)
        for quien, p in vivas:
            lec = lecturas.get(p["entidad"])
            if not lec:
                continue
            try:
                self._una(quien, p, lec)
            except Exception as e:   # noqa: BLE001 — una orden rota no se lleva a las demás
                logger.warning("Casa, cuando: la orden '%s' falló (%s)", quien[0], type(e).__name__)
        return True

    def _una(self, quien: tuple, p: dict, lec: dict) -> None:
        ahora, cond = self._ahora(), p["cond"]
        m = self._mem.setdefault(quien, {
            "marca": dict(p.get("marca") or marca_inicial(cond, lec, ahora)),
            "mirado": 0.0, "guardado": 0.0, "disparo": float(p.get("disparo") or 0)})
        antes = m["marca"]
        hueco = ahora - m["mirado"] > HUECO_S
        c = cumple(cond, lec["estado"], lec["valor"])
        if c is None:
            return
        # El estado es el mismo pero HA dice que ha cambiado (se abrió y se cerró entre dos
        # miradas), o llevamos un rato sin mirar: lo que pasó lo sabe el histórico.
        marca, salto = None, None
        if (cond["tipo"] == "estado" and lec["cambio"] > float(antes.get("visto") or 0) + 0.5
                and (c == antes["cumple"] or hueco)):
            if ahora - lec["cambio"] < HISTORIA_ASIENTA_S and c == antes["cumple"]:
                return
            tramos = self._historia(p["entidad"], float(antes.get("visto") or 0))
            if tramos is not None:
                marca, salto = repasar(antes, cond, tramos, ahora)
        nueva, otro = paso(marca or antes, cond, c, lec["cambio"], ahora)
        salto = salto if salto is not None else otro
        m.update(marca=nueva, mirado=ahora)
        if salto is not None and salto - m["disparo"] >= PAUSA_S:
            m["disparo"] = salto
            if p.get("veces") != "siempre":
                # Antes de actuar: si el backend muere en medio, mejor perder un aviso que
                # repetir una orden a la casa.
                self._acabadas.add(quien)
                self._borrar(*quien)
            else:
                self._guardar(quien[0], {**p, "marca": nueva, "disparo": salto})
                m["guardado"] = ahora
            logger.info("Casa, cuando: salta '%s' (%s)", quien[0], p["entidad"])
            self._actuar(quien[0], p, salto, lec, ahora - salto > TARDE_S)
            return
        # Lo que cambia la decisión se guarda; un vatio que baila en el umbral, una vez por
        # minuto como mucho.
        if (any(nueva[k] != (p.get("marca") or {}).get(k) for k in ("cumple", "hecho"))
                and (cond["tipo"] == "estado" or ahora - m["guardado"] >= 60)):
            m["guardado"] = ahora
            p["marca"] = nueva
            self._guardar(quien[0], {**p, "disparo": m["disparo"]})


def _cond_buena(cond) -> bool:
    if not isinstance(cond, dict):
        return False
    if cond.get("tipo") == "estado":
        return bool(cond.get("estados")) and isinstance(cond["estados"], list)
    return cond.get("tipo") in ("encima", "debajo") and numero(cond.get("valor")) is not None


# ── El timbre ────────────────────────────────────────────────────────────────

class Timbre:
    """El WebSocket de HA suscrito a las entidades que importan, SOLO para no esperar.

    No decide nada: cuando HA dice que algo ha cambiado, `esperar` vuelve antes y el vigía
    hace la pasada de siempre. Si se cae, se sigue mirando cada pocos segundos y no se
    pierde ningún suceso: solo llega algo después."""

    REINTENTO_S = 60.0
    VETO_S      = 600.0    # con el token rechazado, insistir solo sirve para que HA banee la IP

    def __init__(self, url: str, token: str, conectar=None, dormir=time.sleep):
        self._url = re.sub(r"^http", "ws", url.rstrip("/"), count=1) + "/api/websocket"
        self._token, self._conectar, self._dormir = token, conectar, dormir
        self._ws, self._suscritas, self._no_antes = None, (), 0.0
        self._sono, self._dicho = 0.0, False

    def _abrir(self, entidades: tuple) -> None:
        self.cerrar()
        if time.monotonic() < self._no_antes:
            return
        conectar = self._conectar
        if conectar is None:
            from websockets.sync.client import connect as conectar
        try:
            ws = self._ws = conectar(self._url, open_timeout=5, close_timeout=2)
            json.loads(ws.recv(timeout=5))
            ws.send(json.dumps({"type": "auth", "access_token": self._token}))
            if json.loads(ws.recv(timeout=5)).get("type") != "auth_ok":
                self._no_antes = time.monotonic() + self.VETO_S
                raise RuntimeError("HA no acepta el token")
            ws.send(json.dumps({"id": 1, "type": "subscribe_entities",
                                "entity_ids": list(entidades)}))
            self._suscritas, self._dicho = entidades, False
        except Exception as e:   # noqa: BLE001 — sin timbre se mira igual, cada pocos segundos
            # Solo el tipo: el texto lleva la dirección de la LAN.
            if not self._dicho:
                self._dicho = True
                logger.warning("Casa, cuando: sin aviso en directo de HA (%s); se mira cada "
                               "pocos segundos", type(e).__name__)
            self.cerrar()
            self._no_antes = max(self._no_antes, time.monotonic() + self.REINTENTO_S)

    def esperar(self, entidades: tuple, segundos: float) -> bool:
        """Espera como mucho `segundos`. True si ha vuelto antes porque algo ha cambiado.

        Al sonar vuelve en el acto; lo que se espacia es la vez siguiente, para que un
        sensor que cambia sin parar no tenga al vigía dando vueltas."""
        self._dormir(max(0.0, min(1.0, self._sono + 1.0 - time.monotonic())))
        fin = time.monotonic() + segundos
        if entidades and (self._ws is None or entidades != self._suscritas):
            self._abrir(entidades)
        try:
            while self._ws is not None and (queda := fin - time.monotonic()) > 0:
                if json.loads(self._ws.recv(timeout=queda)).get("type") == "event":
                    self._vaciar()
                    self._sono = time.monotonic()
                    return True
        except TimeoutError:
            return False
        except Exception:   # noqa: BLE001 — se cortó: la próxima espera lo vuelve a abrir
            self.cerrar()
        self._dormir(max(0.0, fin - time.monotonic()))
        return False

    def _vaciar(self) -> None:
        """Lo que ya esté en cola es del mismo golpe: la pasada lo lee todo de una vez."""
        try:
            for _ in range(500):
                self._ws.recv(timeout=0)
        except TimeoutError:
            pass

    def cerrar(self) -> None:
        ws, self._ws, self._suscritas = self._ws, None, ()
        if ws is not None:
            try:
                ws.close()
            except Exception:   # noqa: BLE001
                pass


def bucle(vigia: Vigia, timbre: Timbre, cada: float) -> None:
    """Hasta que no quede ninguna orden. Con HA caído se espacia y se dice una vez."""
    fallos = 0
    try:
        while True:
            try:
                if not vigia.pasada():
                    return
                if fallos:
                    logger.info("Casa, cuando: Home Assistant vuelve a contestar")
                fallos = 0
            except Exception as e:   # noqa: BLE001
                fallos += 1
                if fallos == 1:
                    logger.warning("Casa, cuando: no se pudo mirar la casa (%s)", type(e).__name__)
            timbre.esperar(vigia.entidades, min(cada * 2 ** min(fallos, 6), 60.0) if fallos else cada)
    finally:
        timbre.cerrar()
