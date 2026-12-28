"""El reloj de una cuenta: cada cinco minutos, `POST /ha/brief-tick` a su backend.

Hace lo mismo que la automatización de Home Assistant en la cuenta principal. Solo
biblioteca estándar. Nunca escribe el token.
"""
import os
import time
import urllib.error
import urllib.request

URL   = os.environ.get("RELOJ_URL", "http://backend:8080/ha/brief-tick")
TOKEN = os.environ["HA_POLL_TOKEN"]
CADA  = int(os.environ.get("RELOJ_CADA_S", "300"))


def tic() -> int:
    """Un tick. Devuelve el código, o 0 si el backend no contesta."""
    peticion = urllib.request.Request(URL, method="POST", data=b"", headers={"X-Auth-Token": TOKEN})
    try:
        with urllib.request.urlopen(peticion, timeout=120) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code
    except OSError:
        return 0


if __name__ == "__main__":
    anterior = None
    while True:
        codigo = tic()
        if codigo != anterior:      # solo los cambios: 288 líneas al día no las lee nadie
            print(f"reloj: {'sin respuesta' if not codigo else codigo}", flush=True)
            anterior = codigo
        # Si aún no ha arrancado, se insiste pronto en vez de perder cinco minutos.
        time.sleep(CADA if codigo else 15)
