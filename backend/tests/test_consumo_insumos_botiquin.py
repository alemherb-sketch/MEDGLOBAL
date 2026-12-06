"""Reporte de consumo de insumos de botiquin.

Consumo es lo que salio del almacen para reponer un botiquin (kardex), no la
dotacion que revisa cada inspeccion."""
from datetime import datetime
from uuid import uuid4

import models


def _insumo(client, nombre, precio=2.5, stock=20):
    insumo = client.post("/medicamentos/", json={
        "nombre": nombre, "presentacion": "UNIDAD", "tipo": "INSUMO", "costo_unitario": precio,
    }).json()
    client.post("/kardex/", json={
        "medicamento_id": insumo["id"], "tipo_movimiento": "INGRESO", "cantidad": stock,
    })
    return insumo


def _botiquin(client, **datos):
    # La tabla de botiquines no se limpia entre tests y el codigo no puede repetirse.
    respuesta = client.post("/botiquines/", json={
        "codigo": f"BOT-REPORTE-{uuid4().hex[:8]}", "tipo_equipo": "BOTIQUÍN",
        "area": "MINA", "equipo": "EMERGENCIA", **datos,
    })
    assert respuesta.status_code == 200, respuesta.text
    return respuesta.json()


def _renglones(*insumos):
    """Cada renglon: (insumo, dotacion, repuesta)."""
    return [{"medicamento_id": insumo["id"], "cantidad": dotacion, "cantidad_repuesta": repuesta}
            for insumo, dotacion, repuesta in insumos]


def _inspeccionar(client, botiquin, *insumos, **datos):
    respuesta = client.post("/botiquin_inspecciones/", json={
        "botiquin_id": botiquin["id"], "insumos": _renglones(*insumos), **datos,
    })
    assert respuesta.status_code == 200, respuesta.text
    return respuesta.json()


def _reporte(client, **filtros):
    respuesta = client.get("/reportes/consumo-insumos-botiquin", params=filtros)
    assert respuesta.status_code == 200, respuesta.text
    return respuesta.json()


def _cantidades(reporte):
    return {i["nombre"]: i["sub_total_cantidad"] for i in reporte["insumos"]}


def test_revisar_sin_reponer_no_es_consumo(client):
    tijera = _insumo(client, "TIJERA DE TRAUMA")
    for _ in range(3):
        _inspeccionar(client, _botiquin(client), (tijera, 1, 0))

    reporte = _reporte(client)

    assert reporte["insumos"] == []
    assert reporte["totales"]["total"] == 0


def test_cuenta_lo_repuesto_y_dice_en_que_botiquin(client):
    tijera = _insumo(client, "TIJERA DE TRAUMA", precio=32.25)
    repuesto, completo = _botiquin(client), _botiquin(client)
    _inspeccionar(client, repuesto, (tijera, 5, 2), fecha="2026-11-02T15:00:00Z")
    _inspeccionar(client, completo, (tijera, 5, 0), fecha="2026-11-02T16:00:00Z")

    [insumo] = _reporte(client)["insumos"]

    assert insumo["consumos"] == {"2026-11-02": 2}
    assert insumo["botiquines"] == {"2026-11-02": [{"botiquin": repuesto["codigo"], "cantidad": 2}]}
    assert insumo["total_soles"] == 64.5


def test_editar_y_anular_descuentan_lo_devuelto(client):
    gasa = _insumo(client, "GASA ESTERIL")
    inspeccion = _inspeccionar(client, _botiquin(client), (gasa, 5, 3), fecha="2026-11-02T15:00:00Z")

    client.put(f"/botiquin_inspecciones/{inspeccion['id']}",
               json={"insumos": _renglones((gasa, 5, 1))})
    [insumo] = _reporte(client)["insumos"]
    assert insumo["consumos"] == {"2026-11-02": 1}

    client.delete(f"/botiquin_inspecciones/{inspeccion['id']}")
    assert _reporte(client)["insumos"] == []


def test_cuenta_las_salidas_del_boton_reponer_anterior(client, db):
    tijera = _insumo(client, "TIJERA DE TRAUMA")
    # Hay codigos con espacios: se leen enteros del texto del movimiento.
    botiquin = _botiquin(client, codigo=f"B-S-MOV VIP-{uuid4().hex[:6]}")
    salida = client.post(f"/botiquines/{botiquin['id']}/reponer",
                         json={"medicamento_id": tijera["id"], "cantidad": 1})
    assert salida.status_code == 200, salida.text
    db.query(models.Kardex).filter(models.Kardex.id == salida.json()["id"]).update(
        {"fecha": datetime(2026, 11, 19, 18, 24)})
    db.commit()

    reporte = _reporte(client, botiquin_id=botiquin["id"],
                       fecha_inicio="2026-11-19", fecha_fin="2026-11-19")

    [insumo] = reporte["insumos"]
    assert insumo["botiquines"] == {"2026-11-19": [{"botiquin": botiquin["codigo"], "cantidad": 1}]}
    assert _reporte(client, botiquin_id=_botiquin(client)["id"])["insumos"] == []


def test_las_salidas_que_no_son_de_botiquin_no_cuentan(client):
    gasa = _insumo(client, "GASA ESTERIL")
    for movimiento in (
        {"tipo_movimiento": "SALIDA", "cantidad": 2, "observacion": "Ajuste de inventario"},
        {"tipo_movimiento": "SALIDA", "cantidad": 1},
        {"tipo_movimiento": "INGRESO", "cantidad": 5, "observacion": "Compra para reposición botiquines"},
    ):
        respuesta = client.post("/kardex/", json={"medicamento_id": gasa["id"], **movimiento})
        assert respuesta.status_code == 200, respuesta.text

    assert _reporte(client)["insumos"] == []


def test_filtros_por_producto_y_por_empresa(client):
    empresa = client.post("/empresas/", json={"nombre": "LAS BRAVAS", "ruc": "20100000001"}).json()
    gasa, tijera = _insumo(client, "GASA ESTERIL"), _insumo(client, "TIJERA DE TRAUMA")
    suyo, ajeno = _botiquin(client, empresa_id=empresa["id"]), _botiquin(client)
    _inspeccionar(client, suyo, (gasa, 4, 4), (tijera, 1, 1))
    _inspeccionar(client, ajeno, (gasa, 4, 2))
    ambos = {"GASA ESTERIL": 6, "TIJERA DE TRAUMA": 1}

    assert _cantidades(_reporte(client)) == ambos
    assert _cantidades(_reporte(client, empresa_id=empresa["id"])) == {
        "GASA ESTERIL": 4, "TIJERA DE TRAUMA": 1}
    assert _cantidades(_reporte(client, medicamento_id=tijera["id"])) == {"TIJERA DE TRAUMA": 1}
    assert _cantidades(_reporte(client, medicamento_id=f"{gasa['id']},{tijera['id']}")) == ambos
    assert _reporte(client, medicamento_id="no-existe")["insumos"] == []


def test_los_dias_son_los_de_peru(client):
    tijera = _insumo(client, "TIJERA DE TRAUMA")
    # El 02/11 a las 20:00 en Peru ya es 03/11 en UTC.
    _inspeccionar(client, _botiquin(client), (tijera, 1, 1), fecha="2026-11-03T01:00:00Z")

    dia = _reporte(client, fecha_inicio="2026-11-02", fecha_fin="2026-11-02", desfase_utc=-300)

    assert dia["rango_fechas"] == ["2026-11-02"]
    assert _reporte(client, fecha_inicio="2026-11-03", desfase_utc=-300)["insumos"] == []
