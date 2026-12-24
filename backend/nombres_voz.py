"""A quién se refiere un nombre dicho por teléfono: la lógica pura (sin red).

El oído escribe los nombres como le suenan («Eric Goñy» por «Erik Goñi») y la gente los dice
en otro orden que el guardado. Buscar el texto tal cual obligaba a Claude a probar palabra por
palabra, dos o tres búsquedas por turno, y a veces a rendirse con «no lo encuentro» de alguien
que sí estaba (llamadas del 21 de noviembre al 23 de diciembre de 2026).

Dos escalones, y nunca se mezclan: lo que encaja de verdad (todas las palabras, en cualquier
orden y sin tildes) y, solo si no hay nada de eso, lo que más se parece al oído, que se
devuelve marcado para que nadie lo dé por seguro. Ver «Los nombres» en `docs/LLAMADAS_PLUS.md`.
"""
from __future__ import annotations

import re
import unicodedata
from difflib import SequenceMatcher

# Lo que se dice alrededor del nombre y no es el nombre.
_VACIAS = frozenset(
    "a al con de del el en la las lo los mi mis para por que se un una y "
    "chat contacto grupo llama llamado wasap whatsapp".split())
# De aquí para arriba se ofrece como «¿será este?». Medido con los nombres que falló el oído en
# las llamadas reales: el peor que era el bueno, 0,71. Hay falsos a esa altura (Ander/Andrea,
# 0,73): por eso lo parecido nunca se da por seguro.
PARECIDO_MIN = 0.70
# Y desde aquí, si es el único, se puede poner en una pregunta que él contesta («¿Llamo a…?»).
PARECIDO_CLARO = 0.80
# A esta distancia del mejor parecido ya no se ofrece otro.
_MARGEN = 0.08
# Más corto que esto no se adivina: a «Ane» se le parece media agenda.
_LETRAS_MIN = 4


def palabras(texto) -> list:
    """Las palabras del nombre, en minúsculas y sin tildes. Las de relleno sobran, salvo
    que no quede otra («Los de siempre» → «siempre», pero «La Una» se queda entera)."""
    plano = unicodedata.normalize("NFD", str(texto or "").casefold())
    todas = re.findall(r"[a-z0-9]+", "".join(c for c in plano if unicodedata.category(c) != "Mn"))
    return [p for p in todas if p not in _VACIAS] or todas


def sonido(palabra: str) -> str:
    """Cómo suena, en letras: lo que el oído confunde acaba escrito igual."""
    s = palabra
    for de, a in (("ph", "f"), ("tz", "s"), ("ts", "s"), ("tx", "x"), ("ch", "x"), ("sh", "x"),
                  ("ll", "y"), ("qu", "k"), ("ce", "se"), ("ci", "si"), ("ge", "je"), ("gi", "ji"),
                  ("gue", "ge"), ("gui", "gi"), ("h", ""), ("z", "s"), ("c", "k"), ("q", "k"),
                  ("v", "b"), ("w", "u"), ("y", "i")):
        s = s.replace(de, a)
    return re.sub(r"(.)\1+", r"\1", s)


def encaja(pedido: str, nombre: str, principios: bool = False) -> bool:
    """Todas las palabras pedidas están en el nombre, en el orden que sea: iguales o escritas de
    otra forma que suena igual («Eric»). Con `principios`, vale también el comienzo de una
    («Fran» en «Francisco»)."""
    suyas, pedidas = palabras(nombre), palabras(pedido)
    return bool(pedidas) and all(
        any(s == p or (len(p) >= 3 and (sonido(s) == sonido(p) or (principios and s.startswith(p))))
            for s in suyas) for p in pedidas)


def _junta(a: str, b: str) -> float:
    return SequenceMatcher(None, a, b, autojunk=False).ratio() if a and b else 0.0


def parecido(pedido: str, nombre: str) -> float:
    """De 0 a 1, cuánto suena `nombre` a lo pedido. Compara palabra a palabra (en cualquier
    orden) y también todo junto, que es como el oído parte y pega («Ay monte» por «Aimonte»)."""
    a = [sonido(p) for p in palabras(pedido)]
    b = [sonido(p) for p in palabras(nombre)]
    if not a or not b or max(map(len, a)) < _LETRAS_MIN - 1 or len("".join(a)) < _LETRAS_MIN:
        return 0.0
    # Una palabra bastante más corta que la dicha no es ella mal oída («Aimar» no es «Ama»).
    sueltas = sum(len(x) * max((_junta(x, y) for y in b if len(y) >= 0.7 * len(x)), default=0.0)
                  for x in a) / sum(map(len, a))
    # Un nombre de una palabra puede ser el de pila de una ficha con apellidos; varias
    # palabras pedidas que solo casan con una de la ficha, no.
    if len(a) > len(b):
        sueltas *= 0.8
    return round(max(sueltas, _junta("".join(a), "".join(b))), 3)


def trozos(pedido: str, maximo: int = 8) -> list:
    """Fragmentos de tres letras con los que pedir candidatos a quien solo sabe buscar un
    trozo de texto (el puente de WhatsApp): lo mal oído suele acertar alguna sílaba. Van
    alternando las palabras, para que el tope no se lo coma la primera."""
    colas = []
    for p in palabras(pedido):
        formas = dict.fromkeys((p, p.replace("qu", "k").replace("c", "k"), p.replace("k", "c")))
        colas.append([f[i:i + 3] for f in formas for i in range(len(f) - 2)])
    salida = [c[i] for i in range(max(map(len, colas), default=0)) for c in colas if i < len(c)]
    return list(dict.fromkeys(salida))[:maximo]


def elegir(pedido: str, filas: list, nombres=lambda f: [f.get("nombre")]) -> tuple:
    """`(filas, certeza)`, con la mejor primero. Las que encajan de verdad llevan certeza 1.0;
    si no hay ninguna, las que más se parecen, con su parecido. `nombres(fila)` da los nombres
    por los que se la conoce."""
    # Las palabras enteras antes que los principios: «Ama» no son «Ama» y «Amaia».
    seguras = next((s for s in ([f for f in filas if any(encaja(pedido, n, p) for n in nombres(f))]
                                for p in (False, True)) if s), [])
    if seguras:
        # «Ane» con una «Ane» y una «Ane Trabajo»: quien se llama exactamente así va delante.
        exacto = sorted(palabras(pedido))
        return sorted(seguras, key=lambda f: not any(
            sorted(palabras(n)) == exacto for n in nombres(f))), 1.0
    puntos = [(max((parecido(pedido, n) for n in nombres(f)), default=0.0), f) for f in filas]
    mejor = max((p for p, _ in puntos), default=0.0)
    if mejor < PARECIDO_MIN:
        return [], 0.0
    cerca = [x for x in puntos if x[0] >= max(PARECIDO_MIN, mejor - _MARGEN)]
    return [f for _, f in sorted(cerca, key=lambda x: -x[0])], min(mejor, 0.99)
