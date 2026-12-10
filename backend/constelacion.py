"""La constelación: la infraestructura de casa como una red viva, a partir de Prometheus.

Lógica pura: recibe lo que contestaron las consultas a Prometheus (las listas `result` de
`/api/v1/query`, ya separadas por nombre) y devuelve los nodos y los enlaces que pinta la
vista J.A.R.V.I.S. (`src/components/jarvis/Constelacion.jsx`). Sin red ni reloj: la hora
llega como argumento y el enganche (consultas, caché, autenticación) está en `main.py`.

Lo que NUNCA sale de aquí: la etiqueta `instance` (lleva IPs de la LAN y de Tailscale), el
`id` de cgroup de cada contenedor ni ningún otro texto de Prometheus que no sea un nombre de
contenedor validado o una `maquina` del catálogo. El repositorio es público y la respuesta
viaja por internet; un nombre que no casa con `NOMBRE_VALIDO` no se enseña.
"""

from __future__ import annotations

import math
import re

MAQUINAS = ("caja", "jacobo")

# Los servicios que se conocen: nombre del contenedor → (máquina, nombre bonito, grupo).
# Los que están aquí y no aparecen en Prometheus salen CAÍDOS; un contenedor que no está
# aquí sale igual (con su nombre tal cual), pero si desaparece no se echa de menos: puede
# ser una prueba que se paró a propósito.
CATALOGO: dict[str, tuple[str, str, str]] = {
    # caja
    "backend":      ("caja", "Backend", "jarvis"),
    "voice-app":    ("caja", "Llamada", "voz"),
    "freeswitch":   ("caja", "Centralita", "voz"),
    "drachtio":     ("caja", "SIP", "voz"),
    "musica":       ("caja", "Música", "voz"),
    "whatsapp":     ("caja", "WhatsApp", "jarvis"),
    "n8n":          ("caja", "n8n", "jarvis"),
    "moodle-mcp":   ("caja", "Moodle", "jarvis"),
    "cloudflared":  ("caja", "Túnel", "red"),
    "nombres-dns":  ("caja", "DNS", "red"),
    "nombres-web":  ("caja", "Proxy", "red"),
    "go2rtc":       ("caja", "Cámaras", "casa"),
    "grafana":      ("caja", "Grafana", "monitor"),
    "prometheus":   ("caja", "Prometheus", "monitor"),
    "pelis-puente": ("caja", "Puente pelis", "pelis"),
    # jacobo
    "qwen":          ("jacobo", "Qwen · P100", "ia"),
    "oido":          ("jacobo", "Oído", "voz"),
    "veloz":         ("jacobo", "Oído veloz", "voz"),
    "voz":           ("jacobo", "Voz", "voz"),
    "huella":        ("jacobo", "Huella", "voz"),
    "vida":          ("jacobo", "Vida", "ia"),
    "cerebro":       ("jacobo", "Cerebro", "ia"),
    "taller":        ("jacobo", "Taller", "ia"),
    "vision":        ("jacobo", "Visión", "ia"),
    "frigate-mando": ("jacobo", "Frigate", "casa"),
    "jellyfin":      ("jacobo", "Jellyfin", "pelis"),
    "cartelera":     ("jacobo", "Cartelera", "pelis"),
    "radarr":        ("jacobo", "Radarr", "pelis"),
    "sonarr":        ("jacobo", "Sonarr", "pelis"),
    "prowlarr":      ("jacobo", "Prowlarr", "pelis"),
    "qbittorrent":   ("jacobo", "qBittorrent", "pelis"),
    "bazarr":        ("jacobo", "Bazarr", "pelis"),
}

# Nombres bonitos de lo que corre y no está en el catálogo: se pinta así, pero si se para
# no se echa de menos (pruebas, entrenos y piezas de la pila de pelis que van y vienen).
NOMBRES: dict[str, tuple[str, str]] = {
    "gluetun":      ("VPN", "pelis"),
    "seerr":        ("Seerr", "pelis"),
    "flaresolverr": ("FlareSolverr", "pelis"),
    "vigia-caja":   ("Vigía de caja", "monitor"),
    "mariadb":      ("MariaDB", "otros"),
    "voz-entreno":  ("Voz · entreno", "voz"),
    "voz-ampliar":  ("Voz · ampliar", "voz"),
}

# Lo que mide y no es un servicio: no se pinta (sería una estrella por cada medidor).
FUERA = {"cadvisor", "node-exporter", "p100-metricas"}

NOMBRE_VALIDO = re.compile(r"^[a-z0-9][a-z0-9_.-]{0,39}$")

# Umbrales de «degradado». Calor: lo que ya avisa Grafana (85 °C); la P100, por encima de lo
# que da a plena carga con el ventilador nuevo (~74 °C).
TEMP_ALTA = 85.0
TEMP_ALTA_P100 = 82.0
MEMORIA_ALTA = 0.92
REINICIO_RECIENTE_S = 600


def _num(v) -> float | None:
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return x if math.isfinite(x) else None


def _valor(fila: dict) -> float | None:
    v = fila.get("value")
    return _num(v[1]) if isinstance(v, (list, tuple)) and len(v) == 2 else None


def _por_maquina(filas, etiqueta_extra: str | None = None) -> dict:
    """{maquina: valor} (o {(maquina, extra): valor}), quedándose con el mayor si se repite."""
    salida: dict = {}
    for f in filas or []:
        m = (f.get("metric") or {})
        maq = m.get("maquina")
        if maq not in MAQUINAS:
            continue
        clave = (maq, m.get(etiqueta_extra)) if etiqueta_extra else maq
        v = _valor(f)
        if v is None:
            continue
        salida[clave] = max(v, salida.get(clave, v))
    return salida


def _por_contenedor(filas) -> dict:
    """{(maquina, nombre): valor} solo con nombres válidos."""
    salida: dict = {}
    for f in filas or []:
        m = (f.get("metric") or {})
        maq, nombre = m.get("maquina"), m.get("name") or ""
        if maq not in MAQUINAS or not NOMBRE_VALIDO.match(nombre):
            continue
        v = _valor(f)
        if v is not None:
            salida[(maq, nombre)] = v
    return salida


def _redondeo(x: float | None, n: int = 3) -> float | None:
    return None if x is None else round(x, n)


def _hace(segundos: float) -> str:
    s = int(max(0, segundos))
    if s < 90:
        return f"{s} s"
    if s < 5400:
        return f"{round(s / 60)} min"
    if s < 172800:
        return f"{round(s / 3600)} h"
    return f"{round(s / 86400)} días"


def _actividad(cpu: float | None, extra: float = 0.0) -> float:
    """De 0 a 1, lo deprisa que laten los pulsos. Logarítmica: un contenedor a 0,001 núcleos
    (en reposo) tiene que verse quieto, y uno a 0,5 ya muy vivo; 1 núcleo entero satura."""
    c = max(0.0, cpu or 0.0)
    base = 0.0 if c < 0.0005 else min(1.0, math.log10(c / 0.0005) / math.log10(1.0 / 0.0005))
    return round(max(base, min(1.0, extra)), 3)


def construir(datos: dict, *, ahora_ts: float, jacobo_durmiendo: bool = False,
              caidos_vigia: set | None = None) -> dict:
    """De las consultas a la constelación.

    `datos`: {nombre_consulta: lista result de Prometheus}; las que falten cuentan como
    vacías. `ahora_ts` en segundos Unix. `jacobo_durmiendo`: si jacobo está apagado a
    propósito (ver «JACOBO DE NOCHE» en main.py), su silencio no es una caída.
    `caidos_vigia`: lo que el vigilante del backend da por caído (`_servicios_caidos`).
    """
    caidos_vigia = caidos_vigia or set()
    up = {}
    for f in datos.get("up") or []:
        m = f.get("metric") or {}
        if m.get("maquina") in MAQUINAS:
            up[(m["maquina"], m.get("job"))] = _valor(f)

    visto     = _por_contenedor(datos.get("visto"))
    salud     = _por_contenedor(datos.get("salud"))
    cpu       = _por_contenedor(datos.get("cpu"))
    memoria   = _por_contenedor(datos.get("memoria"))
    limite    = _por_contenedor(datos.get("limite"))
    arranque  = _por_contenedor(datos.get("arranque"))
    oom       = _por_contenedor(datos.get("oom"))

    cpu_maq   = _por_maquina(datos.get("cpu_maquina"))
    mem_maq   = _por_maquina(datos.get("mem_maquina"))
    temp_maq  = _por_maquina(datos.get("temp_maquina"))
    red_maq   = _por_maquina(datos.get("red_maquina"))
    carga_maq = _por_maquina(datos.get("carga_maquina"))
    tunel     = _por_maquina(datos.get("tunel"))
    latencia  = _por_maquina(datos.get("latencia"))
    p100      = {}
    for nombre in ("p100_arriba", "p100_uso", "p100_watios", "p100_temp", "p100_limite"):
        p100[nombre] = _por_maquina(datos.get(nombre)).get("jacobo")
    p100_mem  = _por_maquina(datos.get("p100_memoria"), "que")
    turnos    = _por_maquina(datos.get("turnos")).get("caja")

    # ── Los dos núcleos ──
    nucleos = []
    for maq in MAQUINAS:
        hay_nodo = up.get((maq, "node"))
        if hay_nodo == 1:
            estado = "arriba"
        elif maq == "jacobo" and jacobo_durmiendo:
            estado = "dormido"
        elif hay_nodo is None and not up:
            estado = "sin_datos"
        else:
            estado = "caido"
        incidencias = []
        t = temp_maq.get(maq)
        mem = mem_maq.get(maq)
        if estado == "arriba":
            if t is not None and t >= TEMP_ALTA:
                estado = "degradado"
                incidencias.append(f"CPU a {round(t)} °C")
            if mem is not None and mem >= MEMORIA_ALTA:
                estado = "degradado"
                incidencias.append(f"Memoria al {round(mem * 100)} %")
            if maq == "caja" and _por_maquina(datos.get("thinkfan")).get("caja") == 0:
                estado = "degradado"
                incidencias.append("thinkfan parado: el ventilador no responde")
        elif estado == "caido":
            incidencias.append("Prometheus no llega a sus medidores")
        if maq == "jacobo" and "jacobo" in caidos_vigia and estado == "arriba":
            estado = "degradado"
            incidencias.append("El vigilante no oye al oído de jacobo")
        nucleos.append({
            "id": maq, "nombre": maq, "estado": estado, "incidencias": incidencias,
            "metricas": {
                "cpu": _redondeo(cpu_maq.get(maq)), "memoria": _redondeo(mem),
                "temperatura": _redondeo(t, 1), "red_bps": _redondeo(red_maq.get(maq), 0),
                "carga": _redondeo(carga_maq.get(maq), 2),
            },
            "actividad": _actividad(None, (cpu_maq.get(maq) or 0.0)),
        })
    estado_maq = {n["id"]: n["estado"] for n in nucleos}

    # ── Los servicios ──
    nombres = set(visto) | {(maq, n) for n, (maq, _, _) in CATALOGO.items()}
    servicios = []
    for maq, nombre in sorted(nombres):
        if nombre in FUERA:
            continue
        cat = CATALOGO.get(nombre)
        if cat and cat[0] != maq:
            continue   # el mismo nombre en la otra máquina: el catálogo manda
        etiqueta, grupo = (cat[1], cat[2]) if cat else NOMBRES.get(nombre, (nombre, "otros"))
        clave = (maq, nombre)
        incidencias = []
        if estado_maq[maq] in ("dormido", "caido", "sin_datos"):
            estado = "dormido" if estado_maq[maq] == "dormido" else "sin_datos"
        elif clave not in visto:
            estado = "caido"
            incidencias.append("El contenedor no aparece: parado o borrado")
        else:
            estado = "arriba"
            if salud.get(clave) == 0:
                estado = "degradado"
                incidencias.append("Su healthcheck falla")
            if (oom.get(clave) or 0) > 0:
                estado = "degradado"
                incidencias.append(f"Se quedó sin memoria {int(oom[clave])} veces en la última hora")
            up_desde = arranque.get(clave)
            if up_desde is not None and up_desde < REINICIO_RECIENTE_S:
                incidencias.append(f"Arrancó hace {_hace(up_desde)}")
            lim, mem = limite.get(clave), memoria.get(clave)
            if lim and mem and lim > 0 and mem / lim >= MEMORIA_ALTA:
                estado = "degradado"
                incidencias.append(f"Al {round(mem / lim * 100)} % de su memoria")
        metricas = {
            "cpu": _redondeo(cpu.get(clave), 4), "memoria_bytes": _redondeo(memoria.get(clave), 0),
            "activo_s": _redondeo(arranque.get(clave), 0),
            "salud": {1: "sana", 0: "enferma"}.get(int(salud[clave])) if clave in salud else None,
        }
        extra = 0.0
        if nombre == "qwen":
            uso, w, t = p100.get("p100_uso"), p100.get("p100_watios"), p100.get("p100_temp")
            metricas.update({
                "gpu_uso": _redondeo(uso), "gpu_watios": _redondeo(w, 1), "gpu_temperatura": _redondeo(t, 1),
                "gpu_limite_watios": _redondeo(p100.get("p100_limite"), 0),
                "gpu_memoria": _redondeo((p100_mem.get(("jacobo", "usada")) or 0)
                                         / p100_mem[("jacobo", "total")], 3)
                if p100_mem.get(("jacobo", "total")) else None,
            })
            extra = max(uso or 0.0, ((w or 0.0) - 40) / 160)
            if estado == "arriba" and p100.get("p100_arriba") == 0:
                estado = "degradado"
                incidencias.append("La P100 no contesta a su medidor")
            if t is not None and t >= TEMP_ALTA_P100 and estado == "arriba":
                estado = "degradado"
                incidencias.append(f"P100 a {round(t)} °C")
        if nombre == "voice-app" and turnos is not None:
            metricas["turnos"] = int(turnos)
        servicios.append({
            "id": f"{maq}/{nombre}", "maquina": maq, "nombre": etiqueta, "grupo": grupo,
            "estado": estado, "incidencias": incidencias, "metricas": metricas,
            "actividad": _actividad(cpu.get(clave), extra),
            # El halo: calor de lo que lo tiene propio (la P100); si no, el de su máquina.
            "temperatura": _redondeo(metricas.get("gpu_temperatura") or temp_maq.get(maq), 1),
        })

    # ── Los enlaces ──
    enlaces = []
    puente = tunel.get("jacobo")
    lat = latencia.get("jacobo")
    enlaces.append({
        "de": "caja", "a": "jacobo", "tipo": "tunel",
        "estado": "arriba" if estado_maq["jacobo"] in ("arriba", "degradado") else estado_maq["jacobo"],
        "bps": _redondeo(puente, 0), "latencia_ms": _redondeo(lat * 1000 if lat is not None else None, 1),
        "actividad": round(min(1.0, math.log10(1 + (puente or 0) / 1000) / 4), 3),
    })
    for s in servicios:
        enlaces.append({"de": s["maquina"], "a": s["id"], "tipo": "servicio",
                        "estado": s["estado"], "actividad": s["actividad"]})

    resumen = {"arriba": 0, "degradado": 0, "caido": 0, "dormido": 0, "sin_datos": 0}
    for s in servicios:
        resumen[s["estado"]] = resumen.get(s["estado"], 0) + 1
    return {"ok": True, "ts": int(ahora_ts), "nucleos": nucleos, "servicios": servicios,
            "enlaces": enlaces, "resumen": resumen}


# Las consultas que se lanzan, por nombre. El rango de `rate` es 2 min: Prometheus mira cada
# 30 s y con menos de cuatro muestras la tasa salta a cero entre lecturas.
_RED = 'device!~"lo|veth.*|docker.*|br-.*|tailscale.*"'
CONSULTAS: dict[str, str] = {
    "up":            "up",
    "visto":         'container_last_seen{name!=""}',
    "salud":         'container_health_state{name!=""} >= 0',
    "cpu":           'sum by (maquina, name) (rate(container_cpu_usage_seconds_total{name!=""}[2m]))',
    "memoria":       'sum by (maquina, name) (container_memory_working_set_bytes{name!=""})',
    "limite":        'sum by (maquina, name) (container_spec_memory_limit_bytes{name!=""} > 0)',
    "arranque":      'time() - max by (maquina, name) (container_start_time_seconds{name!=""})',
    "oom":           'sum by (maquina, name) (increase(container_oom_events_total{name!=""}[1h])) > 0',
    "cpu_maquina":   '1 - avg by (maquina) (rate(node_cpu_seconds_total{mode="idle"}[2m]))',
    "mem_maquina":   '1 - sum by (maquina) (node_memory_MemAvailable_bytes) / sum by (maquina) (node_memory_MemTotal_bytes)',
    "temp_maquina":  'max by (maquina) (node_hwmon_temp_celsius{chip=~".*coretemp.*"})',
    "carga_maquina": "max by (maquina) (node_load1)",
    "red_maquina":   f"sum by (maquina) (rate(node_network_receive_bytes_total{{{_RED}}}[2m]) "
                     f"+ rate(node_network_transmit_bytes_total{{{_RED}}}[2m]))",
    "tunel":         'sum by (maquina) (rate(node_network_receive_bytes_total{device="tailscale0"}[2m]) '
                     '+ rate(node_network_transmit_bytes_total{device="tailscale0"}[2m]))',
    "latencia":      'max by (maquina) (scrape_duration_seconds{job="node"})',
    "thinkfan":      "caja_thinkfan_activo",
    "p100_arriba":   "max by (maquina) (p100_arriba)",
    "p100_uso":      "max by (maquina) (p100_uso_ratio)",
    "p100_watios":   "max by (maquina) (p100_potencia_watios)",
    "p100_temp":     "max by (maquina) (p100_temperatura_celsius)",
    "p100_limite":   "max by (maquina) (p100_limite_potencia_watios)",
    "p100_memoria":  "max by (maquina, que) (p100_memoria_bytes)",
    "turnos":        "sum by (maquina) (jarvis_turnos_total)",
}
