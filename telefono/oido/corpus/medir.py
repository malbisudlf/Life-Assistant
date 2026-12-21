"""Cuánto falla el oído CON la voz de Mikel, y cuánto material hay ya para afinarlo.

EN jacobo:  python3 medir.py /mnt/media/oido-mikel

Mira las frases que ha repetido («entrena el oído»), que llevan su texto exacto (`texto`) y lo
que se entendió en la llamada (`oido`): el error por palabras (WER), las palabras que peor oye y
los minutos reunidos. Con esa cifra se compara después el oído afinado; sin ella, «va mejor» es
una impresión. Solo biblioteca estándar: no transcribe nada ni usa la GPU.
"""
import json
import re
import sys
import unicodedata
from collections import Counter
from pathlib import Path

MINUTOS_PARA_ENTRENAR = 60


def palabras(texto: str) -> list:
    t = unicodedata.normalize("NFD", str(texto).lower())
    t = "".join(c for c in t if unicodedata.category(c) != "Mn" or c == "\u0303")
    return re.findall(r"\w+", unicodedata.normalize("NFC", t))


def alinear(ref: list, hip: list) -> tuple:
    """(errores, las palabras de `ref` que no se oyeron bien)."""
    n, m = len(ref), len(hip)
    d = [[0] * (m + 1) for _ in range(n + 1)]
    for i in range(n + 1):
        d[i][0] = i
    for j in range(m + 1):
        d[0][j] = j
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            d[i][j] = min(d[i - 1][j] + 1, d[i][j - 1] + 1,
                          d[i - 1][j - 1] + (ref[i - 1] != hip[j - 1]))
    i, j, malas = n, m, []
    while i or j:
        if i and j and d[i][j] == d[i - 1][j - 1] + (ref[i - 1] != hip[j - 1]):
            if ref[i - 1] != hip[j - 1]:
                malas.append(ref[i - 1])
            i, j = i - 1, j - 1
        elif i and d[i][j] == d[i - 1][j] + 1:
            malas.append(ref[i - 1])
            i -= 1
        else:
            j -= 1
    return d[n][m], malas


def medir(carpeta: Path) -> dict:
    segundos, leidas, errores, total = Counter(), 0, 0, 0
    malas, veces = Counter(), Counter()
    for f in sorted(carpeta.glob("*.json")):
        try:
            x = json.loads(f.read_text(encoding="utf-8"))
        except ValueError:
            continue
        if not f.with_suffix(".wav").exists():
            continue
        segundos[x.get("tipo") or "turno"] += float(x.get("segundos") or 0)
        if x.get("tipo") != "leida" or "oido" not in x:
            continue
        ref = palabras(x["texto"])
        e, m = alinear(ref, palabras(x["oido"]))
        leidas, errores, total = leidas + 1, errores + e, total + len(ref)
        malas.update(m)
        veces.update(ref)
    return {"minutos": round(sum(segundos.values()) / 60, 1),
            "por_tipo": {k: round(v / 60, 1) for k, v in segundos.items()},
            "leidas": leidas, "wer": round(errores / total, 4) if total else None,
            "peores": [(p, n, veces[p]) for p, n in malas.most_common(15)]}


def main() -> None:
    r = medir(Path(sys.argv[1] if len(sys.argv) > 1 else "/mnt/media/oido-mikel"))
    print(f"{r['minutos']} min de audio {r['por_tipo']}; faltan "
          f"{max(0, round(MINUTOS_PARA_ENTRENAR - r['minutos'], 1))} para entrenar")
    if r["wer"] is not None:
        print(f"{r['leidas']} frases repetidas: falla el {r['wer'] * 100:.1f} % de las palabras")
        for p, mal, de in r["peores"]:
            print(f"  {p}: {mal} de {de}")


if __name__ == "__main__":
    main()
