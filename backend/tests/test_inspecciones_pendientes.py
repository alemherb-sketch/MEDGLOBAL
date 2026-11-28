"""Regla: cada botiquin activo se inspecciona una vez al mes.

/botiquin_inspecciones/pendientes dice cuales ya se inspeccionaron en el
periodo y cuales faltan, para la alerta de la pantalla de Inspeccion.
"""
from uuid import uuid4

PERIODO = {"desde": "2026-11-01T05:00:00Z", "hasta": "2026-12-01T05:00:00Z"}


def _botiquin(client, **extra):
    datos = {
        "codigo": f"BOT-PEN-{uuid4().hex[:6]}",
        "tipo_equipo": "BOTIQUÍN", "area": "MINA", "equipo": "EMERGENCIA",
        "fecha_creacion": "2026-01-10T15:00:00Z",
    }
    datos.update(extra)
    return client.post("/botiquines/", json=datos).json()


def _inspeccionar(client, botiquin, fecha):
    respuesta = client.post("/botiquin_inspecciones/", json={"botiquin_id": botiquin["id"], "fecha": fecha})
    assert respuesta.status_code == 200, respuesta.text


def _por_id(resumen):
    return {i["id"]: i for i in resumen["items"]}


def test_separa_inspeccionados_de_pendientes(client):
    hecho = _botiquin(client)
    falta = _botiquin(client)
    _inspeccionar(client, hecho, "2026-11-15T15:00:00Z")
    _inspeccionar(client, falta, "2026-10-20T15:00:00Z")  # mes anterior: no cuenta

    resumen = client.get("/botiquin_inspecciones/pendientes", params=PERIODO).json()
    items = _por_id(resumen)
    assert items[hecho["id"]]["estado"] == "INSPECCIONADO"
    assert items[falta["id"]]["estado"] == "PENDIENTE"
    assert items[falta["id"]]["ultima_inspeccion"].startswith("2026-10-20")
    # Lo pendiente encabeza la lista.
    assert resumen["items"][0]["estado"] == "PENDIENTE"


def test_el_mes_es_el_de_peru_no_el_utc(client):
    """El 30/11 a las 22:00 en Peru ya es 01/12 en UTC: cuenta para noviembre."""
    bot = _botiquin(client)
    _inspeccionar(client, bot, "2026-12-01T03:00:00Z")
    resumen = client.get("/botiquin_inspecciones/pendientes", params=PERIODO).json()
    assert _por_id(resumen)[bot["id"]]["estado"] == "INSPECCIONADO"


def test_no_cuentan_los_inactivos_ni_los_creados_despues(client):
    inactivo = _botiquin(client, estado="INACTIVO")
    futuro = _botiquin(client, fecha_creacion="2026-12-15T15:00:00Z")
    resumen = client.get("/botiquin_inspecciones/pendientes", params=PERIODO).json()
    ids = set(_por_id(resumen))
    assert inactivo["id"] not in ids
    assert futuro["id"] not in ids


def test_los_totales_cuadran(client):
    resumen = client.get("/botiquin_inspecciones/pendientes", params=PERIODO).json()
    assert resumen["total"] == len(resumen["items"])
    assert resumen["inspeccionados"] + resumen["pendientes"] == resumen["total"]
    nunca = sum(1 for i in resumen["items"] if i["ultima_inspeccion"] is None)
    assert resumen["nunca_inspeccionados"] == nunca


def test_sin_parametros_usa_el_mes_en_curso(client):
    respuesta = client.get("/botiquin_inspecciones/pendientes")
    assert respuesta.status_code == 200
    assert respuesta.json()["desde"].endswith("05:00:00+00:00")


def test_un_periodo_invertido_se_rechaza(client):
    respuesta = client.get("/botiquin_inspecciones/pendientes",
                           params={"desde": PERIODO["hasta"], "hasta": PERIODO["desde"]})
    assert respuesta.status_code == 400
