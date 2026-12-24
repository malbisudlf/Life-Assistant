"""WhatsApps que salen al llegar a un sitio o al salir de él: la lógica, sin red ni ficheros.

«Cuando llegue a casa, manda un WhatsApp al grupo y diles que ya he llegado» (Mikel, por
teléfono, el 2026-12-23; Jarvis no podía). El enganche —la presencia, el puente, el fichero de
caja— está en `backend/main.py`, «Los de al llegar». Aquí, cuándo sale cada uno.

**`armado`** es lo que evita el error que importa: decir «ya he llegado» sin haber llegado. Un
mensaje solo sale si antes se le ha visto en el otro lado (fuera, para uno de llegar). Pedido
de camino, nace armado. Pedido estando ya allí —o cuando el iPhone aún no ha dicho que salió—,
se arma al verle fuera un rato seguido: un parpadeo del GPS no cuenta como haber salido.
"""
ESTABLE_S = 120          # lo que hay que llevar allí: pasar por delante de casa no es llegar
CADUCA_S  = 24 * 3600    # lo que espera uno; un «ya he llegado» de anteayer no es verdad
SALIENDO_S = 300         # uno a medio mandar más tiempo que esto se quedó por el camino
MOMENTOS  = ("llegar", "salir")

_SITIO = {"casa": "casa", "gimnasio": "gimnasio", "uni": "la uni"}


def en_el_sitio(lugar: str, momento: str) -> str:
    """«al llegar a casa», «al salir del gimnasio», «al llegar a la uni»."""
    sitio = _SITIO.get(lugar, lugar)
    if lugar == "gimnasio":
        return "al llegar al gimnasio" if momento == "llegar" else "al salir del gimnasio"
    return f"al {'llegar a' if momento == 'llegar' else 'salir de'} {sitio}"


def _cumple(fila: dict, lugar: str) -> bool:
    return (lugar == fila["lugar"]) is (fila["momento"] == "llegar")


def nuevo(id_: int, chat: str, destino: str, texto: str, lugar: str, momento: str,
          crudo, ahora: float) -> dict:
    """`crudo` = (lugar, desde) de lo último que dijo el móvil, o None si no se sabe."""
    fila = {"id": id_, "chat": chat, "destino": destino, "texto": texto, "lugar": lugar,
            "momento": momento, "creado": ahora, "caduca": ahora + CADUCA_S}
    fila["armado"] = bool(crudo) and not _cumple(fila, crudo[0])
    return fila


def mirar(filas: list, crudo, ahora: float) -> dict:
    """Qué hacer con cada uno: {"salen", "caducan", "perdidos", "quedan", "cambia", "espera"}.

    `espera` son los segundos hasta que valga la pena volver a mirar (None = cuando el móvil
    diga algo nuevo). Los que salen siguen en `quedan`, marcados con `saliendo`: si el backend
    se cae a medio mandar, al volver se sabe que ese no consta, y no se manda dos veces."""
    r = {"salen": [], "caducan": [], "perdidos": [], "quedan": [], "cambia": False, "espera": None}
    for f in filas:
        if f.get("saliendo"):
            if ahora - f["saliendo"] > SALIENDO_S:
                r["perdidos"].append(f)
                r["cambia"] = True
            else:
                r["quedan"].append(f)
            continue
        if ahora >= f["caduca"]:
            r["caducan"].append(f)
            r["cambia"] = True
            continue
        r["quedan"].append(f)
        if not crudo:
            continue
        lugar, desde = crudo
        cumple, lleva = _cumple(f, lugar), ahora - desde
        if cumple is bool(f["armado"]) and lleva < ESTABLE_S:
            falta = ESTABLE_S - lleva
            r["espera"] = falta if r["espera"] is None else min(r["espera"], falta)
        elif not cumple and not f["armado"]:
            f["armado"] = r["cambia"] = True
        elif cumple and f["armado"] and desde > f["creado"]:
            f["saliendo"] = ahora
            r["salen"].append(f)
            r["cambia"] = True
    return r
