"""Reloj de la aplicacion.

`datetime.utcnow()` esta deprecado desde Python 3.12 y se elimina en una
version futura. Su reemplazo directo, `datetime.now(timezone.utc)`, devuelve
un datetime CON tzinfo, y eso no es intercambiable: toda la base guarda
datetimes ingenuos (sin zona) y el protocolo de sincronizacion los compara
entre si (`existing.server_updated_at > since_dt`). Mezclar ingenuos con
conscientes lanza TypeError en tiempo de ejecucion.

Por eso esta funcion produce lo mismo que producia utcnow() -- UTC sin
tzinfo -- pero por la via que no esta deprecada.
"""
from datetime import datetime, timezone

from fastapi import HTTPException


def ahora_utc() -> datetime:
    """Hora UTC actual, sin tzinfo (igual que el viejo datetime.utcnow())."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


def instante_utc(valor, nombre: str = "fecha"):
    """Un instante ISO 8601 que manda el navegador (los filtros de fecha) en el
    formato de la base: UTC sin tzinfo. Los filtros de los listados llegan asi
    y no como «AAAA-MM-DD» porque el dia que importa es el de Peru, no el UTC:
    el navegador manda el inicio de su dia local ya convertido."""
    if not valor:
        return None
    try:
        instante = datetime.fromisoformat(str(valor).strip().replace("Z", "+00:00"))
    except ValueError:
        raise HTTPException(status_code=400, detail=f"Parámetro '{nombre}' inválido: use formato ISO 8601.")
    if instante.tzinfo is not None:
        instante = instante.astimezone(timezone.utc).replace(tzinfo=None)
    return instante
