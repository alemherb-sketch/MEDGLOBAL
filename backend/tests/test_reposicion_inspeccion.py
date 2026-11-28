"""Las reposiciones hechas en una inspeccion salen del almacen.

Antes el boton «Reponer» descontaba en el momento, por fuera de la
inspeccion: si despues no se guardaba la inspeccion el stock ya habia salido,
y si se eliminaba la inspeccion nunca volvia. Ahora la cantidad repuesta es
parte de la inspeccion y el stock se mueve con ella, igual que la receta de
una atencion.
"""
from uuid import uuid4


def _preparar(client, stock=10):
    gasa = client.post("/medicamentos/", json={
        "nombre": f"GASA {uuid4().hex[:6]}", "presentacion": "SOBRE", "tipo": "INSUMO",
    }).json()
    if stock:
        client.post("/kardex/", json={
            "medicamento_id": gasa["id"], "tipo_movimiento": "INGRESO", "cantidad": stock,
        })
    botiquin = client.post("/botiquines/", json={
        "codigo": f"BOT-REP-{uuid4().hex[:6]}",
        "tipo_equipo": "BOTIQUÍN", "area": "MINA", "equipo": "EMERGENCIA",
    }).json()
    return botiquin, gasa


def _stock(client, medicamento):
    return next(m["stock_actual"] for m in client.get("/medicamentos/").json() if m["id"] == medicamento["id"])


def _movimientos(client, medicamento):
    return client.get(f"/kardex/{medicamento['id']}").json()


def _inspeccion(botiquin, gasa, repuesta):
    return {
        "botiquin_id": botiquin["id"],
        "insumos": [{"medicamento_id": gasa["id"], "cantidad": 5, "estado": "FALTANTE",
                     "cantidad_repuesta": repuesta}],
    }


def test_guardar_la_inspeccion_descuenta_lo_repuesto(client):
    botiquin, gasa = _preparar(client)
    respuesta = client.post("/botiquin_inspecciones/", json=_inspeccion(botiquin, gasa, 3))
    assert respuesta.status_code == 200, respuesta.text
    inspeccion = respuesta.json()

    assert _stock(client, gasa) == 7
    insumo = inspeccion["insumos"][0]
    assert insumo["cantidad_repuesta"] == 3
    assert insumo["reposicion"] == "SI"  # reponer unidades ES una reposicion

    salida = _movimientos(client, gasa)[0]
    assert salida["tipo_movimiento"] == "SALIDA" and salida["cantidad"] == 3
    assert salida["inspeccion_id"] == inspeccion["id"]
    assert inspeccion["codigo"] in salida["observacion"]
    assert botiquin["codigo"] in salida["observacion"]
    assert salida["usuario"] == "tester"


def test_sin_reposicion_no_se_mueve_stock(client):
    botiquin, gasa = _preparar(client)
    client.post("/botiquin_inspecciones/", json=_inspeccion(botiquin, gasa, 0))
    assert _stock(client, gasa) == 10
    assert len(_movimientos(client, gasa)) == 1  # solo el ingreso inicial


def test_sin_stock_suficiente_no_queda_la_inspeccion_a_medias(client):
    botiquin, gasa = _preparar(client, stock=2)
    respuesta = client.post("/botiquin_inspecciones/", json=_inspeccion(botiquin, gasa, 5))
    assert respuesta.status_code == 400
    assert "Stock insuficiente" in respuesta.json()["detail"]
    assert _stock(client, gasa) == 2
    historial = client.get("/botiquin_inspecciones/", params={"botiquin_id": botiquin["id"]}).json()
    assert historial == []


def test_editar_mueve_solo_la_diferencia(client):
    botiquin, gasa = _preparar(client)
    inspeccion = client.post("/botiquin_inspecciones/", json=_inspeccion(botiquin, gasa, 3)).json()

    # Mismo valor: guardar de nuevo no deja nada en el kardex.
    client.put(f"/botiquin_inspecciones/{inspeccion['id']}", json={"insumos": _inspeccion(botiquin, gasa, 3)["insumos"]})
    assert _stock(client, gasa) == 7
    assert len(_movimientos(client, gasa)) == 2

    # Se repuso de mas: sale la diferencia.
    client.put(f"/botiquin_inspecciones/{inspeccion['id']}", json={"insumos": _inspeccion(botiquin, gasa, 5)["insumos"]})
    assert _stock(client, gasa) == 5

    # Se corrigio a la baja: vuelve la diferencia al almacen.
    client.put(f"/botiquin_inspecciones/{inspeccion['id']}", json={"insumos": _inspeccion(botiquin, gasa, 1)["insumos"]})
    assert _stock(client, gasa) == 9
    assert _movimientos(client, gasa)[0]["tipo_movimiento"] == "INGRESO"


def test_eliminar_la_inspeccion_devuelve_lo_repuesto_una_sola_vez(client):
    botiquin, gasa = _preparar(client)
    inspeccion = client.post("/botiquin_inspecciones/", json=_inspeccion(botiquin, gasa, 4)).json()
    assert _stock(client, gasa) == 6

    assert client.delete(f"/botiquin_inspecciones/{inspeccion['id']}").status_code == 200
    assert _stock(client, gasa) == 10
    devolucion = _movimientos(client, gasa)[0]
    assert devolucion["tipo_movimiento"] == "INGRESO"
    assert "Anulación" in devolucion["observacion"]

    # Anular de nuevo no devuelve otra vez.
    assert client.delete(f"/botiquin_inspecciones/{inspeccion['id']}").status_code == 404
    assert _stock(client, gasa) == 10


def test_la_cantidad_a_reponer_no_puede_ser_negativa(client):
    botiquin, gasa = _preparar(client)
    respuesta = client.post("/botiquin_inspecciones/", json=_inspeccion(botiquin, gasa, -3))
    assert respuesta.status_code == 400
    assert _stock(client, gasa) == 10
