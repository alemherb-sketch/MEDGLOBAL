"""Dashboard y reportes.

Todo lo de aca es solo lectura y agrega sobre muchas filas, asi que la regla
es: agrupar en la base cuando se puede, y cuando hay que recorrer en Python
traer las relaciones de una vez (`joinedload`/`selectinload`). Antes varios de
estos endpoints recorrian miles de atenciones leyendo `a.trabajador`,
`a.empresa` y `a.medicamentos` de a una fila: cada acceso era una consulta
nueva y el reporte tardaba mas cuanto mas datos habia.
"""
import re
from collections import Counter, defaultdict
from datetime import timedelta
from typing import Optional

from fastapi import APIRouter, Query
from sqlalchemy import func
from sqlalchemy.orm import joinedload, selectinload

import models
from dependencias import Permiso, RequiereSesion, SesionDB
from servicios.tiempo import instante_utc

router = APIRouter(dependencies=[RequiereSesion])

IGV = 1.18
SIN_DATO = "—"


def _texto_diagnostico(atencion) -> str:
    """CIE-10 actual (`diagnostico_1`) o el texto legado de fichas viejas."""
    return (atencion.diagnostico_1 or atencion.diagnostico or "").strip()


def _columna_diagnostico():
    return func.coalesce(
        func.nullif(models.Atencion.diagnostico_1, ""),
        func.nullif(models.Atencion.diagnostico, ""),
    )


def _filtrar_por_fecha(consulta, columna, desde: Optional[str], hasta: Optional[str]):
    if desde:
        consulta = consulta.filter(func.date(columna) >= desde)
    if hasta:
        consulta = consulta.filter(func.date(columna) <= hasta)
    return consulta


def _lista_de_ids(valor: Optional[str]):
    """Un parametro que acepta varios ids separados por coma."""
    if not valor:
        return []
    return [x.strip() for x in str(valor).split(",") if x and x.strip()]


def _obra_de_la_ficha():
    """Obra de la atencion: la sede guardada en la ficha, o la de planilla.

    El filtro del reporte comparaba solo `trabajador.obra` y ademas exigia
    el texto exacto. Quien tenia la obra vacia, en mayusculas o con espacios
    no entraba en Bravas/Comuna, y Bravas + Comuna no sumaba el total."""
    return func.lower(func.trim(func.coalesce(
        func.nullif(func.trim(models.Atencion.sede_atencion), ""),
        func.nullif(func.trim(models.Trabajador.obra), ""),
        "",
    )))


def _unir_trabajador(consulta):
    return consulta.outerjoin(
        models.Trabajador, models.Atencion.trabajador_id == models.Trabajador.id
    )


def _filtrar_por_obra(consulta, obra: Optional[str]):
    if not (obra or "").strip():
        return consulta
    return _unir_trabajador(consulta).filter(_obra_de_la_ficha() == obra.strip().lower())


def _filtrar_por_lista(consulta, columna, valor: Optional[str], comparacion="exacta"):
    valores = _lista_de_ids(valor)
    if not valores:
        return consulta
    if len(valores) == 1:
        if comparacion == "parcial":
            return consulta.filter(columna.ilike(f"%{valores[0]}%"))
        return consulta.filter(columna == valores[0])
    return consulta.filter(columna.in_(valores))


def _filtrar_tipo_equipo(consulta, db, tipo_equipo: Optional[str]):
    """Filtra por el texto guardado o por el nombre del tipo de botiquín."""
    valores = _lista_de_ids(tipo_equipo)
    if not valores:
        return consulta
    ids_tipo = db.query(models.TipoBotiquin.id).filter(models.TipoBotiquin.nombre.in_(valores))
    return consulta.filter(
        models.Botiquin.tipo_equipo.in_(valores)
        | models.Botiquin.tipo_botiquin_id.in_(ids_tipo)
    )


def _totales_con_igv(total: float) -> dict:
    """El total incluye IGV; se desglosa hacia atras, como en las facturas."""
    total = round(total, 2)
    sub_total = round(total / IGV, 2) if total else 0.0
    return {"sub_total": sub_total, "igv": round(total - sub_total, 2) if total else 0.0, "total": total}


def _atenciones_con_relaciones(db, desde, hasta, filtros_extra=None):
    consulta = (
        db.query(models.Atencion)
        .options(
            joinedload(models.Atencion.trabajador),
            joinedload(models.Atencion.empresa),
            selectinload(models.Atencion.medicamentos).joinedload(models.AtencionMedicamento.medicamento),
        )
        .filter(models.Atencion.is_deleted == False)  # noqa: E712
    )
    for filtro in filtros_extra or []:
        consulta = consulta.filter(filtro)
    return _filtrar_por_fecha(consulta, models.Atencion.fecha, desde, hasta).all()


# --- Indicadores ------------------------------------------------------------

STOCK_BAJO = 10


@router.get("/dashboard/kpis", tags=["dashboard"], dependencies=[Permiso("dashboard", "ver")])
def indicadores(db: SesionDB, fecha_inicio: str = None, fecha_fin: str = None):
    """Cifras de las tarjetas del dashboard.

    El rango de fechas aplica SOLO a las atenciones, que es lo unico que
    ocurre en un periodo. Los otros tres son inventarios del momento: cuantos
    trabajadores hay registrados, cuantos productos tiene el catalogo y
    cuantos estan por debajo del minimo. Filtrarlos por fecha no querria decir
    nada.
    """
    def contar(model):
        return db.query(model).filter(model.is_deleted == False).count()  # noqa: E712

    atenciones = db.query(models.Atencion).filter(models.Atencion.is_deleted == False)  # noqa: E712

    return {
        "total_atenciones": _filtrar_por_fecha(
            atenciones, models.Atencion.fecha, fecha_inicio, fecha_fin
        ).count(),
        "total_trabajadores": contar(models.Trabajador),
        "total_medicamentos": contar(models.Medicamento),
        "medicamentos_stock_bajo": db.query(models.Medicamento).filter(
            models.Medicamento.is_deleted == False,  # noqa: E712
            models.Medicamento.stock_actual < STOCK_BAJO,
        ).count(),
    }


@router.get("/dashboard/stats", tags=["dashboard"], dependencies=[Permiso("dashboard", "ver")])
def estadisticas(db: SesionDB, fecha_inicio: str = None, fecha_fin: str = None):
    def por_fecha(consulta):
        return _filtrar_por_fecha(consulta, models.Atencion.fecha, fecha_inicio, fecha_fin)

    vigentes = models.Atencion.is_deleted == False  # noqa: E712
    total = func.count(models.Atencion.id)

    diag = _columna_diagnostico()
    enfermedades = por_fecha(
        db.query(diag.label("diagnostico"), total.label("total")).filter(
            vigentes,
            diag.isnot(None),
        )
    ).group_by(diag).order_by(total.desc()).limit(5).all()

    pacientes = por_fecha(
        db.query(models.Trabajador.nombre, models.Trabajador.apellidos, total.label("total"))
        .join(models.Atencion, models.Trabajador.id == models.Atencion.trabajador_id)
        .filter(vigentes)
    ).group_by(models.Trabajador.id).order_by(total.desc()).limit(5).all()

    empresas = por_fecha(
        db.query(models.Empresa.nombre, total.label("total"))
        .join(models.Atencion, models.Empresa.id == models.Atencion.empresa_id)
        .filter(vigentes)
    ).group_by(models.Empresa.id).order_by(total.desc()).limit(5).all()

    unidades = func.sum(models.AtencionMedicamento.cantidad)
    medicamentos = por_fecha(
        db.query(models.Medicamento.nombre, unidades.label("total"))
        .join(models.AtencionMedicamento, models.Medicamento.id == models.AtencionMedicamento.medicamento_id)
        .join(models.Atencion, models.Atencion.id == models.AtencionMedicamento.atencion_id)
        .filter(vigentes)
    ).group_by(models.Medicamento.id).order_by(unidades.desc()).limit(5).all()

    gasto = func.sum(models.AtencionMedicamento.cantidad * models.Medicamento.costo_unitario)
    costos = por_fecha(
        db.query(models.Empresa.nombre, gasto.label("total_costo"))
        .join(models.Atencion, models.Empresa.id == models.Atencion.empresa_id)
        .join(models.AtencionMedicamento, models.Atencion.id == models.AtencionMedicamento.atencion_id)
        .join(models.Medicamento, models.AtencionMedicamento.medicamento_id == models.Medicamento.id)
        .filter(vigentes)
    ).group_by(models.Empresa.id).order_by(gasto.desc()).limit(10).all()

    estados = (
        db.query(models.Empresa.estado, func.count(models.Empresa.id).label("total"))
        .filter(models.Empresa.is_deleted == False)  # noqa: E712
        .group_by(models.Empresa.estado)
        .all()
    )

    # Los 14 dias MAS RECIENTES: se ordena descendente para quedarse con el
    # final de la serie y recien despues se invierte para graficar de izquierda
    # a derecha. Ordenando ascendente, el limite se quedaba con los 14 dias mas
    # ANTIGUOS y el grafico mostraba siempre el arranque del historial.
    dia = func.date(models.Atencion.fecha)
    ultimos_dias = por_fecha(
        db.query(dia.label("dia"), total.label("total")).filter(vigentes)
    ).group_by(dia).order_by(dia.desc()).limit(14).all()

    sistemas = por_fecha(
        db.query(models.SistemaAtencion.nombre, total.label("total"))
        .join(models.Atencion, models.SistemaAtencion.id == models.Atencion.sistema_id)
        .filter(vigentes)
    ).group_by(models.SistemaAtencion.id).order_by(total.desc()).limit(10).all()

    ultimas = (
        por_fecha(
            db.query(models.Atencion)
            .options(joinedload(models.Atencion.trabajador), joinedload(models.Atencion.sistema))
            .filter(vigentes)
        )
        .order_by(models.Atencion.fecha.desc())
        .limit(10)
        .all()
    )

    return {
        "enfermedades": [{"name": str(e.diagnostico), "value": int(e.total)} for e in enfermedades],
        "pacientes": [{"name": f"{p.nombre} {p.apellidos}", "value": int(p.total)} for p in pacientes],
        "empresas": [{"name": str(e.nombre), "value": int(e.total)} for e in empresas],
        "medicamentos": [{"name": str(m.nombre), "value": int(m.total or 0)} for m in medicamentos],
        "costos": [{"name": str(c.nombre), "value": float(c.total_costo or 0)} for c in costos],
        "estado_empresas": [{"name": str(e.estado or "Desconocido"), "value": int(e.total)} for e in estados],
        "atenciones_por_dia": [
            {"name": str(d.dia), "value": int(d.total)} for d in reversed(ultimos_dias)
        ],
        "ultimas_atenciones": [
            {
                "id": a.id,
                "fecha": str(a.fecha.date()) if a.fecha else "",
                "paciente": f"{a.trabajador.nombre} {a.trabajador.apellidos}" if a.trabajador else "N/A",
                "diagnostico": _texto_diagnostico(a) or "",
                "sistema": a.sistema.nombre if a.sistema else "N/A",
            }
            for a in ultimas
        ],
        "sistemas_afectados": [{"name": str(s.nombre), "value": int(s.total)} for s in sistemas],
    }


@router.get("/dashboard/reporte-sistemas", tags=["dashboard"], dependencies=[Permiso("dashboard", "ver")])
def reporte_sistemas(
    db: SesionDB,
    fecha_inicio: str = None,
    fecha_fin: str = None,
    sistema_id: Optional[str] = None,
    empresa_id: Optional[str] = None,
    obra: str = None,
):
    total = func.count(models.Atencion.id)
    consulta = (
        db.query(models.SistemaAtencion.nombre, total.label("total"))
        .join(models.Atencion, models.SistemaAtencion.id == models.Atencion.sistema_id)
        .filter(models.Atencion.is_deleted == False)  # noqa: E712
    )
    consulta = _filtrar_por_fecha(consulta, models.Atencion.fecha, fecha_inicio, fecha_fin)
    if sistema_id:
        consulta = consulta.filter(models.Atencion.sistema_id == sistema_id)
    consulta = _filtrar_por_lista(consulta, models.Atencion.empresa_id, empresa_id)
    consulta = _filtrar_por_obra(consulta, obra)

    filas = consulta.group_by(models.SistemaAtencion.id).order_by(total.desc()).all()

    sin_obra = 0
    if not (obra or "").strip():
        sin_asignar = (
            db.query(func.count(models.Atencion.id))
            .select_from(models.Atencion)
            .filter(models.Atencion.is_deleted == False)  # noqa: E712
            .filter(models.Atencion.sistema_id.isnot(None))
        )
        sin_asignar = _filtrar_por_fecha(sin_asignar, models.Atencion.fecha, fecha_inicio, fecha_fin)
        if sistema_id:
            sin_asignar = sin_asignar.filter(models.Atencion.sistema_id == sistema_id)
        sin_asignar = _filtrar_por_lista(sin_asignar, models.Atencion.empresa_id, empresa_id)
        sin_asignar = _unir_trabajador(sin_asignar).filter(_obra_de_la_ficha() == "")
        sin_obra = int(sin_asignar.scalar() or 0)

    return {
        "total_general": sum(f.total for f in filas),
        "sin_obra": sin_obra,
        "sistemas": [{"name": str(f.nombre), "value": int(f.total)} for f in filas],
    }


# --- Detalle de cada tarjeta del dashboard ----------------------------------

def _detalle_enfermedades(db, desde, hasta):
    agrupado = defaultdict(list)
    for a in _atenciones_con_relaciones(db, desde, hasta):
        nombre = _texto_diagnostico(a)
        if not nombre:
            continue
        trabajador, empresa = a.trabajador, a.empresa
        agrupado[nombre].append({
            "fecha": a.fecha.strftime("%d/%m/%Y") if a.fecha else "",
            "paciente": f"{trabajador.nombre} {trabajador.apellidos}" if trabajador else SIN_DATO,
            "dni": trabajador.dni if trabajador else SIN_DATO,
            "empresa": empresa.nombre if empresa else SIN_DATO,
            "area": (trabajador.area or SIN_DATO) if trabajador else SIN_DATO,
        })
    ordenado = sorted(agrupado.items(), key=lambda par: len(par[1]), reverse=True)
    return [{"name": diag, "total": len(items), "details": items} for diag, items in ordenado][:10]


def _detalle_pacientes(db, desde, hasta):
    agrupado = defaultdict(list)
    datos_paciente = {}
    for a in _atenciones_con_relaciones(db, desde, hasta):
        trabajador = a.trabajador
        if not trabajador:
            continue
        datos_paciente[trabajador.id] = {
            "name": f"{trabajador.nombre} {trabajador.apellidos}",
            "dni": trabajador.dni,
            "cargo": trabajador.cargo or SIN_DATO,
            "area": trabajador.area or SIN_DATO,
        }
        agrupado[trabajador.id].append({
            "fecha": a.fecha.strftime("%d/%m/%Y") if a.fecha else "",
            "diagnostico": _texto_diagnostico(a) or SIN_DATO,
            "empresa": a.empresa.nombre if a.empresa else SIN_DATO,
            "destino": a.destino or SIN_DATO,
        })
    ordenado = sorted(agrupado.items(), key=lambda par: len(par[1]), reverse=True)
    return [
        {**datos_paciente[tid], "total": len(items), "details": items} for tid, items in ordenado
    ][:10]


def _detalle_empresas(db, desde, hasta):
    agrupado = defaultdict(list)
    datos_empresa = {}
    for a in _atenciones_con_relaciones(db, desde, hasta, [models.Atencion.empresa_id.isnot(None)]):
        empresa = a.empresa
        if not empresa:
            continue
        datos_empresa[empresa.id] = {"name": empresa.nombre, "ruc": empresa.ruc}
        trabajador = a.trabajador
        agrupado[empresa.id].append({
            "fecha": a.fecha.strftime("%d/%m/%Y") if a.fecha else "",
            "paciente": f"{trabajador.nombre} {trabajador.apellidos}" if trabajador else SIN_DATO,
            "diagnostico": _texto_diagnostico(a) or SIN_DATO,
            "destino": a.destino or SIN_DATO,
        })
    ordenado = sorted(agrupado.items(), key=lambda par: len(par[1]), reverse=True)
    return [
        {**datos_empresa[eid], "total": len(items), "details": items} for eid, items in ordenado
    ][:10]


def _detalle_medicamentos(db, desde, hasta):
    unidades = func.sum(models.AtencionMedicamento.cantidad)
    consulta = (
        db.query(
            models.Medicamento.nombre,
            models.Medicamento.presentacion,
            models.Medicamento.costo_unitario,
            models.Medicamento.stock_actual,
            unidades.label("total"),
        )
        .join(models.AtencionMedicamento, models.Medicamento.id == models.AtencionMedicamento.medicamento_id)
        .join(models.Atencion, models.Atencion.id == models.AtencionMedicamento.atencion_id)
        .filter(models.Atencion.is_deleted == False)  # noqa: E712
    )
    filas = (
        _filtrar_por_fecha(consulta, models.Atencion.fecha, desde, hasta)
        .group_by(models.Medicamento.id)
        .order_by(unidades.desc())
        .limit(10)
        .all()
    )
    resultado = []
    for f in filas:
        costo = float(f.costo_unitario or 0)
        cantidad = int(f.total or 0)
        resultado.append({
            "name": str(f.nombre),
            "presentacion": str(f.presentacion or SIN_DATO),
            "costo_unitario": costo,
            "stock_actual": int(f.stock_actual or 0),
            "total": cantidad,
            "costo_total": round(costo * cantidad, 2),
        })
    return resultado


def _detalle_costos(db, desde, hasta):
    empresas = {}
    for a in _atenciones_con_relaciones(db, desde, hasta, [models.Atencion.empresa_id.isnot(None)]):
        empresa = a.empresa
        if not empresa:
            continue
        datos = empresas.setdefault(
            empresa.id, {"name": empresa.nombre, "ruc": empresa.ruc or SIN_DATO, "meds": {}}
        )
        for recetado in a.medicamentos:
            medicamento = recetado.medicamento
            if not medicamento:
                continue
            linea = datos["meds"].setdefault(medicamento.id, {
                "medicamento": medicamento.nombre,
                "presentacion": medicamento.presentacion or "",
                "cantidad": 0,
                "costo_unitario": float(medicamento.costo_unitario or 0),
            })
            linea["cantidad"] += recetado.cantidad

    resultado = []
    for datos in empresas.values():
        detalles, total = [], 0.0
        for linea in datos["meds"].values():
            subtotal = linea["cantidad"] * linea["costo_unitario"]
            total += subtotal
            detalles.append({**linea, "subtotal": round(subtotal, 2)})
        resultado.append({
            "name": datos["name"],
            "ruc": datos["ruc"],
            "total": round(total, 2),
            "details": sorted(detalles, key=lambda d: d["subtotal"], reverse=True),
        })
    resultado.sort(key=lambda e: e["total"], reverse=True)
    return resultado[:10]


DETALLES = {
    "enfermedades": _detalle_enfermedades,
    "pacientes": _detalle_pacientes,
    "empresas": _detalle_empresas,
    "medicamentos": _detalle_medicamentos,
    "costos": _detalle_costos,
}


@router.get("/dashboard/report/{report_type}", tags=["dashboard"], dependencies=[Permiso("dashboard", "ver")])
def detalle_de_reporte(report_type: str, db: SesionDB, fecha_inicio: str = None, fecha_fin: str = None):
    generar = DETALLES.get(report_type)
    return generar(db, fecha_inicio, fecha_fin) if generar else []


# --- Reportes de consumo ----------------------------------------------------

@router.get("/reportes/consumo-medicamentos", tags=["reportes"], dependencies=[Permiso("consumo", "ver")])
def consumo_medicamentos(
    db: SesionDB,
    fecha_inicio: str = None,
    fecha_fin: str = None,
    empresa_id: Optional[str] = None,
    obra: str = None,
):
    consulta = (
        db.query(models.AtencionMedicamento, models.Atencion, models.Medicamento)
        .join(models.Atencion, models.Atencion.id == models.AtencionMedicamento.atencion_id)
        .join(models.Medicamento, models.Medicamento.id == models.AtencionMedicamento.medicamento_id)
        .filter(models.Atencion.is_deleted == False)  # noqa: E712
    )
    consulta = _filtrar_por_fecha(consulta, models.Atencion.fecha, fecha_inicio, fecha_fin)
    if empresa_id:
        consulta = consulta.filter(models.Atencion.empresa_id == empresa_id)
    consulta = _filtrar_por_obra(consulta, obra)

    por_medicamento, fechas = {}, set()
    # Se usa el `medicamento` que YA trajo el JOIN. Antes esta linea lo pisaba
    # con `am.medicamento`, que dispara una consulta por cada fila del reporte.
    for recetado, atencion, medicamento in consulta.all():
        if not atencion.fecha:
            continue
        fecha = atencion.fecha.strftime("%Y-%m-%d")
        fechas.add(fecha)
        acumulado = por_medicamento.setdefault(medicamento.id, {
            "id": medicamento.id,
            "codigo": medicamento.codigo or "",
            "nombre": medicamento.nombre or "",
            "presentacion": medicamento.presentacion or "",
            "precio_und": float(medicamento.costo_unitario or 0),
            "consumos": defaultdict(int),
            "sub_total_cantidad": 0,
            "total_soles": 0.0,
        })
        cantidad = recetado.cantidad or 0
        acumulado["consumos"][fecha] += cantidad
        acumulado["sub_total_cantidad"] += cantidad

    lista, total_general = [], 0.0
    for acumulado in por_medicamento.values():
        acumulado["total_soles"] = round(acumulado["sub_total_cantidad"] * acumulado["precio_und"], 2)
        total_general += acumulado["total_soles"]
        acumulado["consumos"] = dict(acumulado["consumos"])
        lista.append(acumulado)

    return {
        "rango_fechas": sorted(fechas),
        "medicamentos": lista,
        "totales": _totales_con_igv(total_general),
    }


# --- Consumo de insumos de botiquin -----------------------------------------
#
# Consumo es lo que SALIO DEL ALMACEN para un botiquin, y la fuente es el
# kardex. El reporte sumaba `BotiquinInspeccionInsumo.cantidad`, que es la
# dotacion (lo que el botiquin debe tener): revisar quince botiquines completos
# figuraba como quince unidades consumidas.

# Salidas de botiquin que no apuntan a una inspeccion: el boton «Reponer»
# anterior solo dejaba este texto. Es la misma regla con la que el Almacen las
# reconoce (origenDe en Almacen.jsx); el `_` cubre la «o» con o sin tilde.
TEXTO_REPOSICION = "%reposici_n bot%"
# «Reposición botiquín BMOV-CIA-13» -> BMOV-CIA-13. El codigo puede llevar
# espacios; lo que sigue a « · » es el numero de inspeccion.
BOTIQUIN_EN_TEXTO = re.compile(r"botiqu[ií]n\s+(.+?)(?:\s+·.*)?$", re.IGNORECASE)


def _consumos_de_botiquin(db, medicamento_id, desde, hasta, desfase):
    """Un consumo por inspeccion e insumo (o por salida suelta), ya neto.

    De una inspeccion cuenta lo que salio menos lo que volvio al editarla o
    anularla, en la fecha de la inspeccion; una salida suelta cuenta en la fecha
    en que salio. `desde` y `hasta` son dias locales (AAAA-MM-DD)."""
    momento = func.coalesce(models.BotiquinInspeccion.fecha, models.Kardex.fecha)
    consulta = (
        db.query(models.Kardex, models.BotiquinInspeccion, models.Medicamento)
        .join(models.Medicamento, models.Medicamento.id == models.Kardex.medicamento_id)
        .outerjoin(models.BotiquinInspeccion,
                   models.BotiquinInspeccion.id == models.Kardex.inspeccion_id)
        .filter(
            models.Kardex.is_deleted == False,  # noqa: E712
            models.Kardex.inspeccion_id.isnot(None)
            | ((models.Kardex.tipo_movimiento == "SALIDA")
               & models.Kardex.observacion.ilike(TEXTO_REPOSICION)),
        )
    )
    if desde:
        consulta = consulta.filter(momento >= instante_utc(desde, "fecha_inicio") - desfase)
    if hasta:
        fin = instante_utc(hasta, "fecha_fin") + timedelta(days=1)
        consulta = consulta.filter(momento < fin - desfase)
    consulta = _filtrar_por_lista(consulta, models.Medicamento.id, medicamento_id)

    consumos = {}
    for movimiento, inspeccion, medicamento in consulta.order_by(models.Kardex.fecha).all():
        clave = (movimiento.inspeccion_id or movimiento.id, medicamento.id)
        consumo = consumos.setdefault(clave, {
            "medicamento": medicamento,
            "inspeccion": inspeccion,
            "fecha": (inspeccion and inspeccion.fecha) or movimiento.fecha,
            "texto": movimiento.observacion or "",
            "cantidad": 0,
        })
        signo = -1 if movimiento.tipo_movimiento == "INGRESO" else 1
        consumo["cantidad"] += signo * (movimiento.cantidad or 0)
    # Lo repuesto y devuelto por completo (inspeccion anulada) no es consumo.
    return [c for c in consumos.values() if c["cantidad"] > 0 and c["fecha"]]


def _identificador_de_botiquines(db):
    """Devuelve la funcion que dice a que botiquin fue un consumo: el de su
    inspeccion o, en una salida suelta, el codigo escrito en el movimiento."""
    botiquines = db.query(models.Botiquin).all()
    por_id = {b.id: b for b in botiquines}
    # Los vigentes al final para que ganen: dar de baja un botiquin y volver a
    # crearlo deja dos filas con el mismo codigo.
    por_codigo = {
        b.codigo.strip().upper(): b
        for b in sorted(botiquines, key=lambda b: not b.is_deleted) if b.codigo
    }

    def identificar(consumo):
        """(botiquin o None, nombre con el que sale en el reporte)."""
        hallado = BOTIQUIN_EN_TEXTO.search(consumo["texto"])
        escrito = hallado.group(1).strip() if hallado else ""
        if consumo["inspeccion"]:
            botiquin = por_id.get(consumo["inspeccion"].botiquin_id)
        else:
            botiquin = por_codigo.get(escrito.upper()) or por_id.get(escrito)
        if botiquin:
            return botiquin, botiquin.codigo or botiquin.area or "Sin código"
        return None, escrito or "Sin identificar"

    return identificar


def _botiquines_filtrados(db, empresa_id, botiquin_id, area, ubicacion, tipo_equipo, equipo, estado):
    """Ids de los botiquines que cumplen los filtros; None si no se filtra por
    botiquin, para no perder consumos cuyo botiquin no se pudo identificar."""
    if not any((empresa_id, botiquin_id, area, ubicacion, tipo_equipo, equipo, estado)):
        return None
    consulta = db.query(models.Botiquin.id)
    if empresa_id:
        consulta = consulta.filter(models.Botiquin.empresa_id == empresa_id)
    if botiquin_id:
        consulta = consulta.filter(models.Botiquin.id == botiquin_id)
    consulta = _filtrar_por_lista(consulta, models.Botiquin.area, area, comparacion="parcial")
    consulta = _filtrar_por_lista(consulta, models.Botiquin.ubicacion, ubicacion)
    consulta = _filtrar_tipo_equipo(consulta, db, tipo_equipo)
    consulta = _filtrar_por_lista(consulta, models.Botiquin.equipo, equipo)
    if estado:
        consulta = consulta.filter(models.Botiquin.estado == estado)
    return {identificador for (identificador,) in consulta.all()}


@router.get("/reportes/consumo-insumos-botiquin", tags=["reportes"], dependencies=[Permiso("inspecciones", "ver")])
def consumo_insumos_botiquin(
    db: SesionDB,
    fecha_inicio: Optional[str] = None,
    fecha_fin: Optional[str] = None,
    empresa_id: Optional[str] = None,
    botiquin_id: Optional[str] = None,
    area: Optional[str] = None,
    ubicacion: Optional[str] = None,
    tipo_equipo: Optional[str] = None,
    equipo: Optional[str] = None,
    estado: Optional[str] = None,
    medicamento_id: Optional[str] = None,
    desfase_utc: int = Query(0, ge=-840, le=840),
):
    """Insumos que salieron del almacen para reponer botiquines, con su costo.

    `medicamento_id` acepta varios ids separados por coma y deja solo esos
    productos. `desfase_utc` son los minutos de la zona del navegador respecto
    de UTC (Peru: -300): los dias del reporte y de los filtros son locales."""
    desfase = timedelta(minutes=desfase_utc)
    permitidos = _botiquines_filtrados(
        db, empresa_id, botiquin_id, area, ubicacion, tipo_equipo, equipo, estado)
    identificar = _identificador_de_botiquines(db)

    por_insumo, fechas = {}, set()
    for consumo in _consumos_de_botiquin(db, medicamento_id, fecha_inicio, fecha_fin, desfase):
        botiquin, nombre_botiquin = identificar(consumo)
        if permitidos is not None and (not botiquin or botiquin.id not in permitidos):
            continue
        medicamento, cantidad = consumo["medicamento"], consumo["cantidad"]
        fecha = (consumo["fecha"] + desfase).strftime("%Y-%m-%d")
        fechas.add(fecha)
        acumulado = por_insumo.setdefault(medicamento.id, {
            "id": medicamento.id,
            "codigo": medicamento.codigo or "",
            "nombre": medicamento.nombre or "",
            "presentacion": medicamento.presentacion or "",
            "tipo": medicamento.tipo or "",
            "precio_und": float(medicamento.costo_unitario or 0),
            "consumos": defaultdict(int),
            "botiquines": defaultdict(Counter),
            "sub_total_cantidad": 0,
            "total_soles": 0.0,
        })
        acumulado["consumos"][fecha] += cantidad
        acumulado["botiquines"][fecha][nombre_botiquin] += cantidad
        acumulado["sub_total_cantidad"] += cantidad

    lista, total_general = [], 0.0
    for acumulado in por_insumo.values():
        acumulado["total_soles"] = round(acumulado["sub_total_cantidad"] * acumulado["precio_und"], 2)
        total_general += acumulado["total_soles"]
        acumulado["consumos"] = dict(acumulado["consumos"])
        acumulado["botiquines"] = {
            fecha: [{"botiquin": nombre, "cantidad": n} for nombre, n in sorted(por_botiquin.items())]
            for fecha, por_botiquin in acumulado["botiquines"].items()
        }
        lista.append(acumulado)
    lista.sort(key=lambda i: i["total_soles"], reverse=True)

    return {
        "rango_fechas": sorted(fechas),
        "insumos": lista,
        "totales": _totales_con_igv(total_general),
    }
