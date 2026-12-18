"""Los vectores del buscador de la vida: buscar por lo que se QUIERE DECIR, no por las palabras.

Lógica pura, sin red ni SQLite: la usa `indice.py` (que guarda los vectores en su tabla) y
`servidor.py` (que los pide al modelo). Ver docs/VIDA.md, «Por significado».

Los vectores son de bge-m3 (1024 dimensiones, multilingüe: castellano, euskera e inglés
mezclados en un mismo chat). Se guardan normalizados y en int8, no en float32: con unos
cincuenta mil documentos son 50 MB en vez de 200, y jacobo tiene 8 GB para todo. La
pérdida es menor que una centésima por componente, muy por debajo de lo que separa un
documento que tiene que ver de uno que no.

La mezcla con la búsqueda por palabras es Reciprocal Rank Fusion: no compara las
puntuaciones (bm25 y un coseno no se pueden sumar) sino los PUESTOS, así que no hay pesos
que afinar y lo que está arriba en las dos listas sube.
"""

import hashlib
import threading

import numpy as np

DIM = 1024
MARCA_RESUMEN = "\n\nResumen: "      # la de indice.py: lo que separa el texto de su resumen
TEXTO_MAX = 2000                     # ~500 tokens: lo que de verdad dice algo de un documento


def _normalizado(v) -> np.ndarray:
    v = np.asarray(v, dtype=np.float32).reshape(-1)
    if v.shape[0] != DIM:
        raise ValueError(f"el vector tiene {v.shape[0]} componentes y no {DIM}")
    norma = float(np.linalg.norm(v))
    if not np.isfinite(norma) or norma == 0.0:
        raise ValueError("vector nulo")
    return v / norma


def cuantizar(v) -> bytes:
    """De floats a los DIM bytes que se guardan (normalizado y en int8)."""
    n = _normalizado(v)
    return np.clip(np.round(n * 127), -127, 127).astype(np.int8).tobytes()


def descuantizar(b: bytes) -> np.ndarray:
    if len(b) != DIM:
        raise ValueError(f"el vector guardado tiene {len(b)} bytes y no {DIM}")
    return np.frombuffer(b, dtype=np.int8).astype(np.float32) / 127.0


class Matriz:
    """Todos los vectores en memoria, en un solo bloque int8: una búsqueda es un producto
    de matriz por vector (milisegundos con cincuenta mil filas), sin índice aproximado que
    mantener. Crece duplicando, y quitar rellena el hueco con la última fila."""

    def __init__(self):
        self._lock = threading.Lock()
        self._m = np.zeros((1024, DIM), dtype=np.int8)
        self.ids = []
        self.pos = {}

    def __len__(self) -> int:
        return len(self.ids)

    def __contains__(self, id_) -> bool:
        return id_ in self.pos

    def poner(self, id_: str, b: bytes) -> None:
        if len(b) != DIM:
            raise ValueError(f"el vector guardado tiene {len(b)} bytes y no {DIM}")
        fila = np.frombuffer(b, dtype=np.int8)
        with self._lock:
            i = self.pos.get(id_)
            if i is None:
                i = len(self.ids)
                if i >= self._m.shape[0]:
                    nueva = np.zeros((self._m.shape[0] * 2, DIM), dtype=np.int8)
                    nueva[:i] = self._m[:i]
                    self._m = nueva
                self.ids.append(id_)
                self.pos[id_] = i
            self._m[i] = fila

    def quitar(self, ids) -> int:
        n = 0
        with self._lock:
            for id_ in ids or []:
                i = self.pos.pop(id_, None)
                if i is None:
                    continue
                ultimo = len(self.ids) - 1
                if i != ultimo:
                    self._m[i] = self._m[ultimo]
                    movido = self.ids[ultimo]
                    self.ids[i] = movido
                    self.pos[movido] = i
                self.ids.pop()
                n += 1
        return n

    def buscar(self, consulta, k: int = 40, permitidos=None) -> list:
        """Los k más parecidos a la consulta: [(id, similitud)], el mejor primero."""
        try:
            q = _normalizado(consulta)
        except ValueError:
            return []
        with self._lock:
            n = len(self.ids)
            if n == 0:
                return []
            sims = (self._m[:n].astype(np.float32) @ q) / 127.0
            ids = list(self.ids)
        if permitidos is not None:
            mascara = np.fromiter((i in permitidos for i in ids), dtype=bool, count=n)
            sims = np.where(mascara, sims, -np.inf)
        k = max(1, min(int(k), n))
        if n > k:
            cand = np.argpartition(-sims, k - 1)[:k]
        else:
            cand = np.arange(n)
        cand = cand[np.argsort(-sims[cand], kind="stable")]
        return [(ids[i], round(float(sims[i]), 4)) for i in cand if np.isfinite(sims[i])]


def fusionar(listas, k: int = 60, limite: int = 10) -> list:
    """Reciprocal Rank Fusion: cada id suma 1/(k + puesto) en cada lista en que sale.
    En empate manda el orden de aparición (primero la primera lista)."""
    puntos, orden = {}, {}
    for lista in listas or []:
        vistos = set()
        for puesto, id_ in enumerate(lista or [], start=1):
            if id_ in vistos:
                continue
            vistos.add(id_)
            puntos[id_] = puntos.get(id_, 0.0) + 1.0 / (k + puesto)
            orden.setdefault(id_, len(orden))
    return sorted(puntos, key=lambda i: (-puntos[i], orden[i]))[:max(0, int(limite))]


def texto_para_vector(doc: dict) -> str:
    """Lo que se convierte en vector: «Título. quien: texto», con el resumen si lo hay."""
    titulo = str(doc.get("titulo") or "").strip()
    quien = str(doc.get("quien") or "").strip()
    texto = str(doc.get("texto") or "").replace(MARCA_RESUMEN, " Resumen: ")
    salida = (f"{titulo}. " if titulo else "") + (f"{quien}: " if quien else "") + " ".join(texto.split())
    return salida.strip()[:TEXTO_MAX]


def huella(texto: str) -> str:
    """Para saber si el vector guardado es del texto de ahora."""
    return hashlib.sha1(texto.encode("utf-8")).hexdigest()[:16]
