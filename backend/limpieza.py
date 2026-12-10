"""La limpieza del disco de las pelis: qué se puede borrar y por qué. Lógica pura.

El enganche (leer Jellyfin, Radarr y Sonarr, y borrar lo aprobado) está en la sección
«Pelis: limpieza del disco» de `main.py`; el diseño, en `docs/PELIS.md`. Aquí no hay red
ni reloj: todo entra por parámetro, para poder probarlo con bibliotecas inventadas.

Las reglas que no se negocian:

- **Nunca se propone lo que alguien está usando.** Ni lo que un perfil tiene a medias,
  ni lo que alguno ha marcado como favorito o «me gusta» (lo más parecido a «quiero ver»
  que tiene Jellyfin), ni lo que esté en la lista de protegidas. Basta UN perfil.
- **Visto no basta: visto y no revisto.** Una película entra si algún perfil la ha visto y
  ninguno la ha vuelto a poner en `meses`. Lo que nadie ha visto no se toca: está ahí
  para verse.
- **Cada propuesta dice su porqué**, con quién la vio, cuándo y cuánto ocupa, y se ordena
  por lo que libera.
- **Lo que no se puede borrar por la API, se dice pero no se ofrece.** Una segunda versión
  de la misma película (Radarr solo lleva una) o una carpeta que no está en la biblioteca
  salen con `borrable: False` y lo que hay que hacer a mano.
"""
from __future__ import annotations

from datetime import datetime, timedelta
from typing import Optional

GB = 1_000_000_000

# Cuánto pesa cada resolución al elegir qué versión se queda.
_RANGO_RES = {"2160p": 4, "4k": 4, "1080p": 3, "720p": 2, "576p": 1, "480p": 1}

# Una película de más de esto por hora de metraje es de las que más pesan: se dice.
GB_HORA_PESADA = 12.0

# Estados de la cola que son una descarga rota y no una lenta.
_COLA_ROTA = {"warning", "failed", "failedpending", "importblocked"}


def gb(n_bytes) -> float:
    return round(max(0, int(n_bytes or 0)) / GB, 1)


def _gb_txt(n_bytes) -> str:
    valor = gb(n_bytes)
    return f"{valor:.0f} GB" if valor >= 10 else f"{valor:.1f} GB".replace(".", ",")


def hace_txt(cuando: Optional[datetime], ahora: datetime) -> str:
    """«hace 7 meses», «hace 3 semanas», «hace 5 días», «hoy»."""
    if not cuando:
        return "sin fecha"
    dias = max(0, (ahora - cuando).days)
    if dias >= 60:
        return f"hace {dias // 30} meses"
    if dias >= 14:
        return f"hace {dias // 7} semanas"
    if dias >= 2:
        return f"hace {dias} días"
    return "ayer" if dias == 1 else "hoy"


def _lista_nombres(nombres: list) -> str:
    nombres = sorted(nombres)
    return nombres[0] if len(nombres) == 1 else ", ".join(nombres[:-1]) + " y " + nombres[-1]


def protegida(vistas: dict, *, protegida_por_lista: bool = False) -> str:
    """'' si se puede tocar; si no, por qué (para decirlo). `vistas`: {perfil: datos}."""
    for perfil, v in sorted((vistas or {}).items()):
        if v.get("en_curso"):
            return f"{perfil} la tiene a medias"
        if v.get("favorito"):
            return f"es favorita de {perfil}"
        if v.get("me_gusta"):
            return f"{perfil} la tiene marcada para ver"
    if protegida_por_lista:
        return "está en la lista de las que se quieren ver"
    return ""


def _vista_y_no_revista(vistas: dict, ahora: datetime, meses: int) -> Optional[dict]:
    """{perfiles, ultima} si alguien la vio y nadie la ha vuelto a poner en `meses`; si
    no, None."""
    quienes = [p for p, v in (vistas or {}).items() if v.get("visto")]
    if not quienes:
        return None
    fechas = [v.get("ultima") for v in vistas.values() if v.get("ultima")]
    ultima = max(fechas) if fechas else None
    if ultima and ultima > ahora - timedelta(days=30 * meses):
        return None
    return {"perfiles": quienes, "ultima": ultima}


def _res_txt(res: str) -> str:
    return "4K" if str(res or "").lower() in ("2160p", "4k") else str(res or "")


def _peso(n_bytes, res) -> str:
    """«58 GB en 4K»; sin resolución conocida, solo el tamaño."""
    r = _res_txt(res)
    return f"{_gb_txt(n_bytes)} en {r}" if r else _gb_txt(n_bytes)


def _mejor_version(versiones: list) -> int:
    return max(range(len(versiones)),
               key=lambda i: (_RANGO_RES.get(str(versiones[i].get("resolucion")).lower(), 0),
                              bool(versiones[i].get("gestionada")),
                              int(versiones[i].get("bytes") or 0)))


def proponer(pelis: list, temporadas: list, cola: list, huerfanos: list, ahora: datetime, *,
             meses: int = 6, cola_dias: int = 7, protegidas: frozenset = frozenset()) -> dict:
    """Las propuestas de limpieza, de la que más libera a la que menos.

    - `pelis`: {clave, tmdb_id, titulo, bytes, resolucion, minutos, vistas, versiones}.
      `vistas` es {perfil: {visto, ultima, en_curso, favorito, me_gusta}}; `versiones`, las
      que ve Jellyfin ({bytes, resolucion, idioma, gestionada}), si hay más de una.
    - `temporadas`: {clave, tvdb_id, serie, temporada, bytes, resolucion, episodios,
      favorita}, con `episodios` = [{vistas}] de los que tienen fichero.
    - `cola`: {clave, titulo, bytes_bajados, progreso (0-1), estado, desde}.
    - `huerfanos`: {nombre, bytes}: carpetas en disco que no están en la biblioteca.
    - `protegidas`: tmdb_id que no se proponen nunca (la lista de «quiero ver»).

    Devuelve `propuestas` (las borrables primero dentro de su tamaño), `protegidas` (lo
    que se habría propuesto y por qué no) y los totales.
    """
    propuestas, guardadas = [], []

    for p in pelis or []:
        titulo = p.get("titulo") or "(sin título)"
        motivo_no = protegida(p.get("vistas"), protegida_por_lista=p.get("tmdb_id") in protegidas)
        versiones = [v for v in (p.get("versiones") or []) if int(v.get("bytes") or 0) > 0]
        if motivo_no:
            if _vista_y_no_revista(p.get("vistas"), ahora, meses) or len(versiones) > 1:
                guardadas.append({"titulo": titulo, "motivo": motivo_no})
            continue
        visto = _vista_y_no_revista(p.get("vistas"), ahora, meses)
        if visto:
            n = len(visto["perfiles"])
            quien = (f"vista por {_lista_nombres(visto['perfiles'])}" if n <= 3
                     else f"vista por {n} perfiles")
            cuando = (f"la última {hace_txt(visto['ultima'], ahora)}" if visto["ultima"]
                      else "marcada como vista, sin fecha")
            motivo = f"{quien}, {cuando}; {_peso(p.get('bytes'), p.get('resolucion'))}"
            gb_hora = None
            if p.get("minutos"):
                gb_hora = round(gb(p.get("bytes")) / (p["minutos"] / 60), 1)
                if gb_hora >= GB_HORA_PESADA:
                    motivo += f" ({gb_hora:.0f} GB por hora: de lo que más pesa)"
            propuestas.append({"clave": p["clave"], "tipo": "pelicula", "titulo": titulo,
                               "tmdb_id": p.get("tmdb_id"), "bytes": int(p.get("bytes") or 0),
                               "gb_por_hora": gb_hora, "motivo": motivo, "borrable": True})
            continue
        if len(versiones) > 1:
            # La misma película dos veces: se queda la mejor y se ofrecen las otras.
            mejor = _mejor_version(versiones)
            buena = versiones[mejor]
            for i, v in enumerate(versiones):
                if i == mejor:
                    continue
                if v.get("idioma") and v.get("idioma") != buena.get("idioma"):
                    porque = (f"versión en {v['idioma']} ({_res_txt(v.get('resolucion'))}), "
                              f"sustituida por la de {buena.get('idioma') or 'otro idioma'}")
                else:
                    porque = (f"versión en {_res_txt(v.get('resolucion'))} repetida: ya está "
                              f"en {_res_txt(buena.get('resolucion'))}")
                propuestas.append({
                    "clave": f"{p['clave']}:v{i}", "tipo": "version", "titulo": titulo,
                    "bytes": int(v.get("bytes") or 0), "gb_por_hora": None,
                    "motivo": f"{porque}; {_gb_txt(v.get('bytes'))}",
                    # Radarr solo lleva una versión por película: la otra no se borra por su
                    # API, y borrar la de Radarr dejaría de vigilar la película entera.
                    "borrable": False, "a_mano": "Bórrela desde Jellyfin (Borrar medio, esa versión)."})

    for t in temporadas or []:
        nombre = f"{t.get('serie') or '(serie)'}, temporada {t.get('temporada')}"
        episodios = t.get("episodios") or []
        if not episodios:
            continue
        motivo_no = ("es una serie favorita" if t.get("favorita") else
                     next((protegida(e.get("vistas")) for e in episodios
                           if protegida(e.get("vistas"))), ""))
        perfiles = set().union(*[set((e.get("vistas") or {}).keys()) for e in episodios])
        enteras = [pf for pf in perfiles
                   if all((e.get("vistas") or {}).get(pf, {}).get("visto") for e in episodios)]
        fechas = [v.get("ultima") for e in episodios for v in (e.get("vistas") or {}).values()
                  if v.get("ultima")]
        ultima = max(fechas) if fechas else None
        if not enteras or (ultima and ultima > ahora - timedelta(days=30 * meses)):
            continue
        if motivo_no:
            guardadas.append({"titulo": nombre, "motivo": motivo_no.replace(" la ", " una ")})
            continue
        quien = (_lista_nombres(enteras) if len(enteras) <= 3 else f"{len(enteras)} perfiles")
        propuestas.append({
            "clave": t["clave"], "tipo": "temporada", "titulo": nombre,
            "tvdb_id": t.get("tvdb_id"), "temporada": t.get("temporada"),
            "serie": t.get("serie"), "bytes": int(t.get("bytes") or 0), "gb_por_hora": None,
            "motivo": (f"vista entera por {quien}, el último capítulo {hace_txt(ultima, ahora)}; "
                       f"{_peso(t.get('bytes'), t.get('resolucion'))}"),
            "borrable": True})

    for c in cola or []:
        estado = str(c.get("estado") or "").lower()
        desde  = c.get("desde")
        parada = desde and desde < ahora - timedelta(days=cola_dias)
        if not (estado in _COLA_ROTA or (parada and float(c.get("progreso") or 0) < 1)):
            continue
        pct = int(round(float(c.get("progreso") or 0) * 100))
        porque = ("descarga con un problema" if estado in _COLA_ROTA
                  else f"descarga parada al {pct} %")
        propuestas.append({
            "clave": c["clave"], "tipo": "descarga", "titulo": c.get("titulo") or "(descarga)",
            "bytes": int(c.get("bytes_bajados") or 0), "gb_por_hora": None,
            "motivo": f"{porque} desde {hace_txt(desde, ahora)}; "
                      f"{_gb_txt(c.get('bytes_bajados'))} a medias",
            "borrable": True})

    for h in huerfanos or []:
        if int(h.get("bytes") or 0) <= 0:
            continue
        propuestas.append({
            "clave": f"huerfano:{h.get('nombre')}", "tipo": "huerfano",
            "titulo": h.get("nombre") or "(carpeta)", "bytes": int(h.get("bytes") or 0),
            "gb_por_hora": None,
            "motivo": f"carpeta que no está en la biblioteca; {_gb_txt(h.get('bytes'))}",
            "borrable": False, "a_mano": "No es de Radarr ni de Sonarr: hay que borrarla en el disco."})

    propuestas.sort(key=lambda x: (-x["bytes"], -(x.get("gb_por_hora") or 0), x["titulo"]))
    borrables = [x for x in propuestas if x["borrable"]]
    return {
        "propuestas": propuestas,
        "protegidas": guardadas,
        "bytes_borrables": sum(x["bytes"] for x in borrables),
        "bytes_a_mano": sum(x["bytes"] for x in propuestas if not x["borrable"]),
    }


def elegir(propuestas: list, claves: Optional[list]) -> tuple:
    """(las que se borran, las claves pedidas que ya no se pueden). Sin claves, todas las
    borrables. Se elige sobre propuestas RECIÉN calculadas: si entre proponer y aprobar
    alguien ha empezado una película, ya no está y no se borra."""
    borrables = {p["clave"]: p for p in propuestas or [] if p.get("borrable")}
    if not claves:
        return list(borrables.values()), []
    elegidas, perdidas = [], []
    for c in dict.fromkeys(str(x) for x in claves):
        (elegidas.append(borrables[c]) if c in borrables else perdidas.append(c))
    return elegidas, perdidas


def frase(propuestas: list) -> str:
    """«Borrar 3 cosas y liberar 58 GB: «Dune» (23 GB), …». Para el botón y el sí."""
    if not propuestas:
        return "No hay nada que borrar."
    total = sum(p["bytes"] for p in propuestas)
    n = len(propuestas)
    lista = ", ".join(f"«{p['titulo']}» ({_gb_txt(p['bytes'])})" for p in propuestas[:6])
    if n > 6:
        lista += f" y {n - 6} más"
    return (f"Borrar {n} {'cosa' if n == 1 else 'cosas'} con sus ficheros (no hay papelera) "
            f"y liberar {_gb_txt(total)}: {lista}.")
